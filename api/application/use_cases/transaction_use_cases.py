import calendar
import datetime as dt
from datetime import UTC, datetime
from decimal import Decimal, ROUND_HALF_UP
from uuid import UUID, uuid4

from api.application.dtos.transaction_dto import (
    BulkDeleteResponse,
    BulkDuplicateResponse,
    BulkRealizedResponse,
    SeriesUpdateResponse,
    TransactionCreate,
    TransactionResponse,
    TransactionUpdate,
)
from api.domain.entities.category import Category, find_by_normalized_name
from api.domain.entities.subcategory import (
    ensure_subcategory_fits,
    subcategory_after_category_change,
)
from api.domain.entities.transaction import (
    SeriesFields,
    SeriesRef,
    Transaction,
    apply_series_fields,
    competence_start,
    has_installment_suffix,
    series_ref_of,
    strip_installment_suffix,
)
from api.domain.exceptions import DomainException, ForbiddenError, NotFoundError
from api.domain.repositories.card_repository import CardRepository
from api.domain.repositories.category_repository import CategoryRepository
from api.domain.repositories.subcategory_repository import SubcategoryRepository
from api.domain.repositories.transaction_repository import TransactionRepository
from api.domain.value_objects.series_scope import SeriesKind

# Campos que uma edição de série propaga para as demais ocorrências. Os
# demais campos do payload (data, agendamento, realização) ficam restritos à
# ocorrência editada.
_SERIES_FIELD_NAMES = frozenset(SeriesFields.model_fields)

# is_recurring nunca é aplicado por uma edição de série — nem ao alvo, nem
# às demais ocorrências. O vínculo com a série é estabelecido na criação; um
# PUT de série não pode dessincronizá-lo.
_IMMUTABLE_ON_SERIES_UPDATE = frozenset({"is_recurring"})


async def _get_or_create_category_id(
    category_repo: CategoryRepository, name: str, household_id: UUID
) -> UUID:
    """Get-or-create idempotente: reusa a categoria existente cujo nome
    normalizado bate com `name` (defaults + household); só cria uma nova
    quando nenhuma corresponder. Evita duplicidade no fluxo de
    custom_category_name (pill "Outra" do wizard), que não deve bloquear a
    transação do usuário com erro de conflito."""
    existing_categories = await category_repo.list_by_household(household_id)
    existing_category = find_by_normalized_name(name, existing_categories)
    if existing_category is not None:
        return existing_category.id

    new_category = Category(
        id=uuid4(),
        name=name,
        color="#6B7280",
        is_default=False,
        user_id=None,
        household_id=household_id,
    )
    created_category = await category_repo.create(new_category)
    return created_category.id


async def _validated_subcategory_id(
    subcategory_repo: SubcategoryRepository,
    subcategory_id: UUID | None,
    category_id: UUID | None,
    household_id: UUID,
) -> UUID | None:
    """Confere que a subcategoria existe, é do household e da categoria dada."""
    if subcategory_id is None:
        return None
    subcategory = await subcategory_repo.get_by_id(subcategory_id)
    if subcategory is None:
        raise NotFoundError("Subcategory", str(subcategory_id))
    ensure_subcategory_fits(subcategory, category_id, household_id)
    return subcategory_id


async def _resolve_card_change(
    update_data: dict, card_repo: CardRepository, household_id: UUID
) -> None:
    """Valida a troca de meio de pagamento (conta ou cartão) na edição.

    A troca é livre entre contas e cartões do household; `card_id` nulo
    significa "não alterar" e é descartado do payload.
    """
    if "card_id" not in update_data:
        return
    new_card_id = update_data["card_id"]
    if new_card_id is None:
        del update_data["card_id"]
        return
    card = await card_repo.get_by_id(new_card_id)
    if card is None or card.household_id != household_id:
        raise ForbiddenError("Acesso negado a este recurso")


async def _resolve_update_data(
    data: TransactionUpdate,
    transaction: Transaction,
    card_repo: CardRepository,
    category_repo: CategoryRepository,
    subcategory_repo: SubcategoryRepository,
    household_id: UUID,
) -> dict:
    """Resolve o payload parcial de edição no dict que será aplicado à transação.

    Só considera os campos realmente enviados (exclude_unset), traduz
    `custom_category_name` em `category_id` via get-or-create e trata
    `transaction_date` como obrigatória: limpar o campo significa voltar ao
    default (dia 1 da competência), nunca ficar NULL. A subcategoria enviada
    é validada contra a categoria efetiva; sem ela, trocar de categoria zera
    a subcategoria antiga.
    """
    update_data = data.model_dump(exclude_unset=True)
    await _resolve_card_change(update_data, card_repo, household_id)
    if update_data.get("transaction_date", ...) is None:
        competence = update_data.get("date") or transaction.date
        update_data["transaction_date"] = competence_start(competence)
    custom_category_name = update_data.pop("custom_category_name", None)
    if custom_category_name and not update_data.get("category_id"):
        update_data["category_id"] = await _get_or_create_category_id(
            category_repo, custom_category_name, household_id
        )
    await _resolve_subcategory(update_data, transaction, subcategory_repo, household_id)
    return update_data


async def _resolve_subcategory(
    update_data: dict,
    transaction: Transaction,
    subcategory_repo: SubcategoryRepository,
    household_id: UUID,
) -> None:
    effective_category_id = update_data.get("category_id", transaction.category_id)
    if "subcategory_id" in update_data:
        update_data["subcategory_id"] = await _validated_subcategory_id(
            subcategory_repo,
            update_data["subcategory_id"],
            effective_category_id,
            household_id,
        )
    elif effective_category_id != transaction.category_id:
        update_data["subcategory_id"] = subcategory_after_category_change(
            transaction.category_id, effective_category_id, transaction.subcategory_id
        )


def classify_transaction(tx: Transaction) -> str:
    if tx.is_scheduled and not tx.is_realized:
        return "scheduled"
    if tx.is_recurring:
        return "recurring"
    if tx.installment_group_id is not None or has_installment_suffix(tx.description):
        return "installment"
    return "regular"


def _to_response(transaction: Transaction) -> TransactionResponse:
    response = TransactionResponse.model_validate(transaction, from_attributes=True)
    response.classification = classify_transaction(transaction)
    return response


async def _load_owned(
    repo: TransactionRepository,
    card_repo: CardRepository,
    ids: list[UUID],
    household_id: UUID,
) -> list[Transaction]:
    """Carrega as transações dos `ids` na ordem pedida (sem duplicatas).

    Valida tudo antes de qualquer escrita: NotFoundError no primeiro id
    inexistente e ForbiddenError se alguma transação pertencer a um cartão
    fora do household — assim as operações em massa são all-or-nothing.
    """
    unique_ids = list(dict.fromkeys(ids))
    found = {t.id: t for t in await repo.list_by_ids(unique_ids)}

    for transaction_id in unique_ids:
        if transaction_id not in found:
            raise NotFoundError("Transaction", str(transaction_id))

    transactions = [found[transaction_id] for transaction_id in unique_ids]
    owned_card_ids = {card.id for card in await card_repo.list_by_household(household_id)}
    if any(t.card_id not in owned_card_ids for t in transactions):
        raise ForbiddenError("Acesso negado a este recurso")

    return transactions


class ListTransactionsUseCase:
    def __init__(self, repo: TransactionRepository, card_repo: CardRepository):
        self._repo = repo
        self._card_repo = card_repo

    async def execute(
        self,
        card_id: UUID | None = None,
        household_id: UUID | None = None,
        date_from: dt.date | None = None,
        date_to: dt.date | None = None,
        category_id: UUID | None = None,
        is_scheduled: bool | None = None,
    ) -> list[TransactionResponse]:
        if card_id is not None:
            if household_id is None:
                raise ForbiddenError("Acesso negado a este recurso")
            card = await self._card_repo.get_by_id(card_id)
            if card is None or card.household_id != household_id:
                raise ForbiddenError("Acesso negado a este recurso")
            transactions = await self._repo.list_by_card(
                card_id,
                date_from=date_from,
                date_to=date_to,
                category_id=category_id,
                is_scheduled=is_scheduled,
            )
        elif household_id is not None:
            transactions = await self._repo.list_by_household(
                household_id,
                date_from=date_from,
                date_to=date_to,
                category_id=category_id,
                is_scheduled=is_scheduled,
            )
        else:
            raise DomainException("card_id ou household_id deve ser informado")

        return [_to_response(t) for t in transactions]


class CreateTransactionUseCase:
    def __init__(
        self,
        transaction_repo: TransactionRepository,
        category_repo: CategoryRepository,
        card_repo: CardRepository,
        subcategory_repo: SubcategoryRepository,
    ):
        self._transaction_repo = transaction_repo
        self._category_repo = category_repo
        self._card_repo = card_repo
        self._subcategory_repo = subcategory_repo

    async def execute(
        self, data: TransactionCreate, household_id: UUID
    ) -> list[TransactionResponse]:
        card = await self._card_repo.get_by_id(data.card_id)
        if card is None or card.household_id != household_id:
            raise ForbiddenError("Acesso negado a este recurso")

        if data.is_recurring and data.installments and data.installments > 1:
            raise DomainException(
                "Recorrência e parcelamento são mutuamente exclusivos"
            )

        creates_new_category = not data.category_id and bool(data.custom_category_name)
        if creates_new_category and data.subcategory_id is not None:
            raise DomainException(
                "Subcategoria não pode ser informada junto com uma categoria nova"
            )

        category_id = data.category_id
        if creates_new_category:
            category_id = await _get_or_create_category_id(
                self._category_repo, data.custom_category_name, household_id
            )
        subcategory_id = await _validated_subcategory_id(
            self._subcategory_repo, data.subcategory_id, category_id, household_id
        )

        if data.is_recurring:
            return await self._create_recurring(data, category_id, subcategory_id)

        return await self._create_installments(data, category_id, subcategory_id)

    async def _create_recurring(
        self,
        data: TransactionCreate,
        category_id: UUID | None,
        subcategory_id: UUID | None,
    ) -> list[TransactionResponse]:
        recurring_id = uuid4()
        now = datetime.now(UTC)
        base_real = self._resolve_base_real(data)

        transactions = [
            Transaction(
                id=uuid4(),
                card_id=data.card_id,
                description=data.description,
                amount=data.amount,
                type=data.type,
                category_id=category_id,
                subcategory_id=subcategory_id,
                date=(tx_date := self._advance_month(data.date, i)),
                transaction_date=self._apply_day(tx_date, base_real.day),
                is_scheduled=data.is_scheduled,
                scheduled_date=tx_date if data.is_scheduled else None,
                is_realized=(not data.is_scheduled) and (not data.is_bill),
                is_recurring=True,
                is_bill=data.is_bill,
                recurring_transaction_id=recurring_id,
                notes=data.notes,
                created_at=now,
            )
            for i in range(24)
        ]

        created = await self._transaction_repo.create_many(transactions)
        return [
            TransactionResponse.model_validate(t, from_attributes=True) for t in created
        ]

    async def _create_installments(
        self,
        data: TransactionCreate,
        category_id: UUID | None,
        subcategory_id: UUID | None,
    ) -> list[TransactionResponse]:
        installments = data.installments or 1
        installment_amount = (data.amount / installments).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        now = datetime.now(UTC)
        group_id = uuid4() if installments > 1 else None

        transactions: list[Transaction] = []
        for i in range(installments):
            tx_date = self._advance_month(data.date, i)
            desc = (
                f"{data.description} ({i + 1}/{installments})"
                if installments > 1
                else data.description
            )
            # A data real da compra acompanha todas as parcelas (comportamento
            # Nubank); sem data real, cada parcela cai no dia 1 da própria competência.
            real_date = data.transaction_date or tx_date.replace(day=1)

            transactions.append(
                Transaction(
                    id=uuid4(),
                    card_id=data.card_id,
                    description=desc,
                    amount=installment_amount,
                    type=data.type,
                    category_id=category_id,
                    subcategory_id=subcategory_id,
                    date=tx_date,
                    transaction_date=real_date,
                    is_scheduled=data.is_scheduled,
                    scheduled_date=tx_date if data.is_scheduled else None,
                    is_realized=(not data.is_scheduled) and (not data.is_bill),
                    is_bill=data.is_bill,
                    installment_group_id=group_id,
                    notes=data.notes,
                    created_at=now,
                )
            )

        created = await self._transaction_repo.create_many(transactions)
        return [
            TransactionResponse.model_validate(t, from_attributes=True) for t in created
        ]

    @staticmethod
    def _resolve_base_real(data: TransactionCreate) -> dt.date:
        return data.transaction_date or data.date.replace(day=1)

    @staticmethod
    def _apply_day(competence: dt.date, day: int) -> dt.date:
        last_day = calendar.monthrange(competence.year, competence.month)[1]
        return competence.replace(day=min(day, last_day))

    @staticmethod
    def _advance_month(base: dt.date, months: int) -> dt.date:
        base_first = base.replace(day=1)
        target_month = base_first.month + months
        target_year = base_first.year + (target_month - 1) // 12
        target_month = ((target_month - 1) % 12) + 1
        try:
            return base.replace(year=target_year, month=target_month)
        except ValueError:
            import calendar
            last_day = calendar.monthrange(target_year, target_month)[1]
            return base.replace(year=target_year, month=target_month, day=last_day)


class UpdateTransactionUseCase:
    def __init__(
        self,
        repo: TransactionRepository,
        card_repo: CardRepository,
        category_repo: CategoryRepository,
        subcategory_repo: SubcategoryRepository,
    ):
        self._repo = repo
        self._card_repo = card_repo
        self._category_repo = category_repo
        self._subcategory_repo = subcategory_repo

    async def execute(
        self, transaction_id: UUID, data: TransactionUpdate, household_id: UUID
    ) -> TransactionResponse:
        transaction = await self._repo.get_by_id(transaction_id)
        if transaction is None:
            raise NotFoundError("Transaction", str(transaction_id))
        card = await self._card_repo.get_by_id(transaction.card_id)
        if card is None or card.household_id != household_id:
            raise ForbiddenError("Acesso negado a este recurso")

        update_data = await _resolve_update_data(
            data,
            transaction,
            self._card_repo,
            self._category_repo,
            self._subcategory_repo,
            household_id,
        )
        updated_txn = transaction.model_copy(update=update_data)
        updated = await self._repo.update(updated_txn)
        return TransactionResponse.model_validate(updated, from_attributes=True)


class DeleteTransactionUseCase:
    def __init__(self, repo: TransactionRepository, card_repo: CardRepository):
        self._repo = repo
        self._card_repo = card_repo

    async def execute(self, transaction_id: UUID, household_id: UUID) -> None:
        transaction = await self._repo.get_by_id(transaction_id)
        if transaction is None:
            raise NotFoundError("Transaction", str(transaction_id))
        card = await self._card_repo.get_by_id(transaction.card_id)
        if card is None or card.household_id != household_id:
            raise ForbiddenError("Acesso negado a este recurso")
        await self._repo.delete(transaction_id)


class DeleteTransactionGroupUseCase:
    def __init__(self, repo: TransactionRepository, card_repo: CardRepository):
        self._repo = repo
        self._card_repo = card_repo

    async def execute(
        self, transaction_id: UUID, household_id: UUID, scope: str
    ) -> None:
        if scope not in ("all", "future"):
            raise DomainException("Escopo inválido. Use 'all' ou 'future'.")

        transaction = await self._repo.get_by_id(transaction_id)
        if transaction is None:
            raise NotFoundError("Transaction", str(transaction_id))
        card = await self._card_repo.get_by_id(transaction.card_id)
        if card is None or card.household_id != household_id:
            raise ForbiddenError("Acesso negado a este recurso")

        # O corte de "desta em diante" é a competência inteira: uma ocorrência
        # do dia 17 também apaga as do dia 1 do mesmo mês.
        from_date = competence_start(transaction.date) if scope == "future" else None

        ref = series_ref_of(transaction)
        if ref is not None and ref.kind is SeriesKind.INSTALLMENT:
            deleted = await self._repo.delete_installment_group_by_id(
                ref.group_id, from_date, household_id=household_id
            )
        elif ref is not None:
            deleted = await self._repo.delete_by_recurring_id(
                ref.group_id, from_date, household_id=household_id
            )
        elif has_installment_suffix(transaction.description):
            base_description = strip_installment_suffix(transaction.description)
            deleted = await self._repo.delete_installment_group(
                transaction.card_id, base_description, from_date
            )
        else:
            raise DomainException("Transação não é recorrente nem parcelada")

        if deleted == 0:
            raise DomainException(
                "Nenhuma transação encontrada para excluir neste grupo."
            )


class UpdateTransactionGroupUseCase:
    """Edita uma ocorrência de série e propaga a edição às demais do escopo.

    A ocorrência editada (alvo) recebe o payload inteiro — inclusive os campos
    que são só dela: `date`, `is_scheduled`, `scheduled_date` e `is_realized`
    (mesma paridade do PUT /{id} avulso). As outras ocorrências recebem
    apenas os campos de série (descrição-base com o sufixo de parcela de cada
    uma, valor, tipo, categoria, subcategoria, notas, is_bill, a data real e o
    meio de pagamento, quando trocado): `is_realized`
    NÃO se propaga a elas — cada uma mantém seu próprio status de realização.
    `is_recurring` é sempre ignorado do payload, no alvo e nas demais: o
    vínculo com a série é estabelecido na criação e uma edição nunca pode
    dessincronizá-lo.

    O escopo "future" corta pela competência do alvo (dia 1 do mês), e não
    pela data exata. A validação acontece toda antes da primeira escrita, e a
    persistência é um único `update_many` com apenas o diff — payload igual ao
    estado atual não escreve nada.
    """

    def __init__(
        self,
        repo: TransactionRepository,
        card_repo: CardRepository,
        category_repo: CategoryRepository,
        subcategory_repo: SubcategoryRepository,
    ):
        self._repo = repo
        self._card_repo = card_repo
        self._category_repo = category_repo
        self._subcategory_repo = subcategory_repo

    async def execute(
        self,
        transaction_id: UUID,
        data: TransactionUpdate,
        household_id: UUID,
        scope: str,
    ) -> SeriesUpdateResponse:
        if scope not in ("all", "future"):
            raise DomainException("Escopo inválido. Use 'all' ou 'future'.")

        transaction = await self._repo.get_by_id(transaction_id)
        if transaction is None:
            raise NotFoundError("Transaction", str(transaction_id))
        card = await self._card_repo.get_by_id(transaction.card_id)
        if card is None or card.household_id != household_id:
            raise ForbiddenError("Acesso negado a este recurso")

        ref = series_ref_of(transaction)
        if ref is None:
            raise DomainException("Transação não pertence a uma série")

        update_data = await _resolve_update_data(
            data,
            transaction,
            self._card_repo,
            self._category_repo,
            self._subcategory_repo,
            household_id,
        )
        fields = _series_fields_from(
            transaction.model_copy(update=update_data),
            card_id=update_data.get("card_id"),
        )
        target = _apply_to_target(transaction, update_data, fields, ref.kind)

        from_date = competence_start(transaction.date) if scope == "future" else None
        occurrences = await self._load_occurrences(ref, from_date)
        if all(t.id != target.id for t in occurrences):
            occurrences = [transaction, *occurrences]

        next_txs = [
            target if t.id == target.id else apply_series_fields(t, fields, ref.kind)
            for t in occurrences
        ]
        original_by_id = {t.id: t for t in occurrences}
        changed = [t for t in next_txs if t != original_by_id[t.id]]

        if changed:
            await self._repo.update_many(changed, household_id)
        return SeriesUpdateResponse(
            updated=len(changed),
            transactions=[_to_response(t) for t in next_txs],
        )

    async def _load_occurrences(
        self, ref: SeriesRef, from_date: dt.date | None
    ) -> list[Transaction]:
        if ref.kind is SeriesKind.INSTALLMENT:
            return await self._repo.list_by_installment_group(ref.group_id, from_date)
        return await self._repo.list_by_recurring_id(ref.group_id, from_date)


def _apply_to_target(
    transaction: Transaction,
    update_data: dict,
    fields: SeriesFields,
    kind: SeriesKind,
) -> Transaction:
    """Aplica ao alvo os campos exclusivos dele e depois os campos de série.

    Nessa ordem a ocorrência editada recebe a descrição-base com o seu próprio
    sufixo de parcela (que o payload não traz) e, em recorrências, a data real
    já calculada sobre a competência nova. `is_recurring` é descartado do
    payload mesmo aqui — o vínculo com a série nunca é alterado por um update.
    """
    own_update = {
        name: value
        for name, value in update_data.items()
        if name not in _SERIES_FIELD_NAMES and name not in _IMMUTABLE_ON_SERIES_UPDATE
    }
    return apply_series_fields(
        transaction.model_copy(update=own_update), fields, kind
    )


def _series_fields_from(
    transaction: Transaction, card_id: UUID | None = None
) -> SeriesFields:
    """Extrai da transação-alvo já atualizada os campos que a série herda.

    `card_id` só é propagado quando a edição trocou o meio de pagamento; sem
    ele, cada ocorrência mantém o seu.
    """
    return SeriesFields(
        card_id=card_id,
        description=strip_installment_suffix(transaction.description),
        amount=transaction.amount,
        type=transaction.type,
        category_id=transaction.category_id,
        subcategory_id=transaction.subcategory_id,
        notes=transaction.notes,
        is_bill=transaction.is_bill,
        transaction_date=(
            transaction.transaction_date or competence_start(transaction.date)
        ),
    )


class SetTransactionsRealizedUseCase:
    """Marca/desmarca transações como realizadas em massa.

    Altera exclusivamente `is_realized`: agendamento, recorrência e
    parcelamento permanecem intactos. Reenviar o mesmo alvo não escreve nada.
    """

    def __init__(self, repo: TransactionRepository, card_repo: CardRepository):
        self._repo = repo
        self._card_repo = card_repo

    async def execute(
        self, ids: list[UUID], is_realized: bool, household_id: UUID
    ) -> BulkRealizedResponse:
        transactions = await _load_owned(
            self._repo, self._card_repo, ids, household_id
        )
        divergent_ids = [t.id for t in transactions if t.is_realized != is_realized]

        if not divergent_ids:
            return BulkRealizedResponse(
                updated=0, transactions=[_to_response(t) for t in transactions]
            )

        updated = {
            t.id: t
            for t in await self._repo.set_realized(
                divergent_ids, is_realized, household_id
            )
        }
        return BulkRealizedResponse(
            updated=len(divergent_ids),
            transactions=[_to_response(updated.get(t.id, t)) for t in transactions],
        )


class DuplicateTransactionUseCase:
    def __init__(self, repo: TransactionRepository, card_repo: CardRepository):
        self._repo = repo
        self._card_repo = card_repo

    async def execute(
        self, transaction_id: UUID, household_id: UUID
    ) -> TransactionResponse:
        transactions = await _load_owned(
            self._repo, self._card_repo, [transaction_id], household_id
        )
        copy = transactions[0].duplicate_as_pending(uuid4(), datetime.now(UTC))
        created = await self._repo.create(copy)
        return _to_response(created)


class DuplicateTransactionsUseCase:
    def __init__(self, repo: TransactionRepository, card_repo: CardRepository):
        self._repo = repo
        self._card_repo = card_repo

    async def execute(
        self, ids: list[UUID], household_id: UUID
    ) -> BulkDuplicateResponse:
        transactions = await _load_owned(
            self._repo, self._card_repo, ids, household_id
        )
        now = datetime.now(UTC)
        copies = [t.duplicate_as_pending(uuid4(), now) for t in transactions]

        created = {t.id: t for t in await self._repo.create_many(copies)}
        ordered = [created.get(copy.id, copy) for copy in copies]
        return BulkDuplicateResponse(
            created=len(ordered), transactions=[_to_response(t) for t in ordered]
        )


class DeleteTransactionsUseCase:
    """Apaga exatamente as transações informadas, nunca a série a que pertencem."""

    def __init__(self, repo: TransactionRepository, card_repo: CardRepository):
        self._repo = repo
        self._card_repo = card_repo

    async def execute(self, ids: list[UUID], household_id: UUID) -> BulkDeleteResponse:
        transactions = await _load_owned(
            self._repo, self._card_repo, ids, household_id
        )
        deleted = await self._repo.delete_many(
            [t.id for t in transactions], household_id
        )
        return BulkDeleteResponse(deleted=deleted)
