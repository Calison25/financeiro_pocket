"""Testes unitários para UpdateTransactionGroupUseCase.

Regra coberta: editar uma ocorrência de uma série (parcelamento ou
recorrência) propaga os campos de série para as demais ocorrências do
escopo, sem nunca tocar em `is_realized`, `date`, `is_scheduled` e
`scheduled_date` das outras ocorrências.
"""
import asyncio
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

import pytest

from api.application.dtos.transaction_dto import TransactionUpdate
from api.application.use_cases.transaction_use_cases import UpdateTransactionGroupUseCase
from api.domain.entities.category import Category
from api.domain.entities.transaction import Transaction, apply_day
from api.domain.exceptions import DomainException, ForbiddenError, NotFoundError
from api.domain.value_objects.transaction_type import TransactionType
from api.tests.application.subcategory_fakes import FakeSubcategoryRepo, make_subcategory

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

_HOUSEHOLD_ID = uuid4()
_CARD_ID = uuid4()


def _make_transaction(**kwargs) -> Transaction:
    """Constrói uma Transaction com valores-padrão, sobrescrevendo via kwargs."""
    defaults = dict(
        id=uuid4(),
        card_id=_CARD_ID,
        description="Compra qualquer",
        amount=Decimal("100.00"),
        type=TransactionType.EXPENSE,
        date=date(2025, 3, 15),
        created_at=datetime(2025, 3, 15, 10, 0, 0, tzinfo=timezone.utc),
        installment_group_id=None,
        recurring_transaction_id=None,
    )
    defaults.update(kwargs)
    return Transaction(**defaults)


def _advance_month(base: date, months: int) -> date:
    total = base.month - 1 + months
    year = base.year + total // 12
    month = total % 12 + 1
    return apply_day(date(year, month, 1), base.day)


def _make_recurring_series(
    count: int,
    recurring_id: UUID,
    *,
    start: date = date(2025, 1, 1),
    real_day: int = 10,
    description: str = "Academia",
    **kwargs,
) -> list[Transaction]:
    """Série recorrente mensal: cada ocorrência tem a data real no mesmo dia."""
    occurrences = []
    for index in range(count):
        competence = _advance_month(start, index)
        occurrences.append(
            _make_transaction(
                description=description,
                date=competence,
                transaction_date=apply_day(competence, real_day),
                is_recurring=True,
                recurring_transaction_id=recurring_id,
                **kwargs,
            )
        )
    return occurrences


def _make_installment_series(
    count: int,
    group_id: UUID,
    *,
    base_description: str = "Notebook",
    start: date = date(2025, 1, 1),
    real_date: date = date(2025, 1, 5),
    **kwargs,
) -> list[Transaction]:
    """Série parcelada: descrição com sufixo "(n/m)" e mesma data real."""
    return [
        _make_transaction(
            description=f"{base_description} ({index + 1}/{count})",
            date=_advance_month(start, index),
            transaction_date=real_date,
            installment_group_id=group_id,
            **kwargs,
        )
        for index in range(count)
    ]


# ---------------------------------------------------------------------------
# Fakes
# ---------------------------------------------------------------------------


class _StubCard:
    """Objeto mínimo que satisfaz o acesso a card.household_id no use case."""

    def __init__(self, household_id: UUID):
        self.household_id = household_id


class FakeCardRepo:
    def __init__(self, household_id: UUID = _HOUSEHOLD_ID):
        self._card = _StubCard(household_id)

    async def get_by_id(self, card_id: UUID):  # noqa: ARG002
        return self._card


class FakeTransactionRepo:
    """Repositório em memória que guarda a série e registra as chamadas."""

    def __init__(self, transactions: list[Transaction] | None = None):
        self._by_id: dict[UUID, Transaction] = {
            t.id: t for t in (transactions or [])
        }
        self.list_calls: list[tuple] = []
        self.update_many_calls: list[list[Transaction]] = []

    def current(self, transaction_id: UUID) -> Transaction:
        return self._by_id[transaction_id]

    async def get_by_id(self, transaction_id: UUID) -> Transaction | None:
        return self._by_id.get(transaction_id)

    async def list_by_installment_group(
        self, installment_group_id: UUID, from_date: date | None = None
    ) -> list[Transaction]:
        self.list_calls.append(("installment", installment_group_id, from_date))
        return self._filter(
            lambda t: t.installment_group_id == installment_group_id, from_date
        )

    async def list_by_recurring_id(
        self, recurring_transaction_id: UUID, from_date: date | None = None
    ) -> list[Transaction]:
        self.list_calls.append(("recurring", recurring_transaction_id, from_date))
        return self._filter(
            lambda t: t.recurring_transaction_id == recurring_transaction_id, from_date
        )

    def _filter(self, predicate, from_date: date | None) -> list[Transaction]:
        return sorted(
            (
                t
                for t in self._by_id.values()
                if predicate(t) and (from_date is None or t.date >= from_date)
            ),
            key=lambda t: t.date,
        )

    async def update_many(
        self, transactions: list[Transaction], household_id: UUID
    ) -> list[Transaction]:  # noqa: ARG002
        self.update_many_calls.append(list(transactions))
        for transaction in transactions:
            self._by_id[transaction.id] = transaction
        return list(transactions)


class FakeCategoryRepo:
    def __init__(self, categories: list[Category] | None = None):
        self._categories = list(categories or [])
        self.list_calls = 0
        self.created: list[Category] = []

    async def list_by_household(self, household_id: UUID):  # noqa: ARG002
        self.list_calls += 1
        return list(self._categories)

    async def create(self, category: Category) -> Category:
        self.created.append(category)
        self._categories.append(category)
        return category


def _build_use_case(
    transactions: list[Transaction],
    *,
    household_id: UUID = _HOUSEHOLD_ID,
    category_repo: FakeCategoryRepo | None = None,
    subcategory_repo: FakeSubcategoryRepo | None = None,
) -> tuple[UpdateTransactionGroupUseCase, FakeTransactionRepo, FakeCategoryRepo]:
    repo = FakeTransactionRepo(transactions)
    categories = category_repo or FakeCategoryRepo()
    use_case = UpdateTransactionGroupUseCase(
        repo=repo,
        card_repo=FakeCardRepo(household_id),
        category_repo=categories,
        subcategory_repo=subcategory_repo or FakeSubcategoryRepo(),
    )
    return use_case, repo, categories


# ---------------------------------------------------------------------------
# Testes
# ---------------------------------------------------------------------------


def test_scope_all_propaga_para_todas_as_ocorrencias():
    """Caso 1: scope='all' em recorrente de 24 → todas com os campos novos."""
    series = _make_recurring_series(24, uuid4())
    nova_categoria = uuid4()
    use_case, _repo, _categories = _build_use_case(series)
    data = TransactionUpdate(
        description="Academia Nova",
        amount=Decimal("199.90"),
        category_id=nova_categoria,
    )

    result = asyncio.run(
        use_case.execute(series[5].id, data, _HOUSEHOLD_ID, scope="all")
    )

    assert result.updated == 24
    assert len(result.transactions) == 24
    assert all(t.description == "Academia Nova" for t in result.transactions)
    assert all(t.amount == Decimal("199.90") for t in result.transactions)
    assert all(t.category_id == nova_categoria for t in result.transactions)


def test_scope_future_atinge_apenas_ocorrencias_da_competencia_em_diante():
    """Caso 2: scope='future' → só ocorrências com date >= competência do alvo."""
    series = _make_recurring_series(24, uuid4())
    target = series[12]
    use_case, repo, _categories = _build_use_case(series)
    data = TransactionUpdate(description="Academia Nova", amount=Decimal("199.90"))

    result = asyncio.run(
        use_case.execute(target.id, data, _HOUSEHOLD_ID, scope="future")
    )

    assert result.updated == 12
    assert {t.id for t in result.transactions} == {t.id for t in series[12:]}
    for untouched in series[:12]:
        assert repo.current(untouched.id) == untouched
    for changed in series[12:]:
        assert repo.current(changed.id).description == "Academia Nova"
        assert repo.current(changed.id).amount == Decimal("199.90")


def test_is_realized_nunca_muda_em_nenhuma_ocorrencia():
    """Caso 3: realizadas continuam realizadas, pendentes continuam pendentes."""
    series = [
        t.model_copy(update={"is_realized": index < 6})
        for index, t in enumerate(_make_recurring_series(12, uuid4()))
    ]
    use_case, repo, _categories = _build_use_case(series)
    data = TransactionUpdate(description="Academia Nova", amount=Decimal("50.00"))

    result = asyncio.run(
        use_case.execute(series[8].id, data, _HOUSEHOLD_ID, scope="all")
    )

    by_id = {t.id: t for t in result.transactions}
    for original in series:
        assert repo.current(original.id).is_realized == original.is_realized
        assert by_id[original.id].is_realized == original.is_realized


def test_is_recurring_e_imutavel_mesmo_no_alvo():
    """Caso 3b: payload com is_recurring=False não dessincroniza o vínculo
    da série — nem no alvo, nem nas demais ocorrências."""
    series = _make_recurring_series(12, uuid4())
    target = series[5]
    use_case, repo, _categories = _build_use_case(series)
    data = TransactionUpdate(description="Academia Nova", is_recurring=False)

    result = asyncio.run(use_case.execute(target.id, data, _HOUSEHOLD_ID, scope="all"))

    assert all(t.is_recurring is True for t in result.transactions)
    for original in series:
        assert repo.current(original.id).is_recurring is True


def test_data_e_agendamento_mudam_somente_no_alvo():
    """Caso 4: date, is_scheduled e scheduled_date não se propagam."""
    series = _make_recurring_series(12, uuid4())
    target = series[3]
    use_case, repo, _categories = _build_use_case(series)
    data = TransactionUpdate(
        description="Academia Nova",
        date=date(2027, 7, 1),
        is_scheduled=True,
        scheduled_date=date(2027, 7, 20),
    )

    result = asyncio.run(use_case.execute(target.id, data, _HOUSEHOLD_ID, scope="all"))

    by_id = {t.id: t for t in result.transactions}
    assert by_id[target.id].date == date(2027, 7, 1)
    assert by_id[target.id].is_scheduled is True
    assert by_id[target.id].scheduled_date == date(2027, 7, 20)
    for original in series:
        if original.id == target.id:
            continue
        assert by_id[original.id].date == original.date
        assert by_id[original.id].is_scheduled is False
        assert by_id[original.id].scheduled_date is None
        assert repo.current(original.id).description == "Academia Nova"


def test_parcelamento_mantem_sufixo_proprio_de_cada_parcela():
    """Caso 5: nova descrição base recebe o sufixo "(n/m)" de cada parcela."""
    series = _make_installment_series(8, uuid4(), base_description="Notebook")
    use_case, _repo, _categories = _build_use_case(series)
    data = TransactionUpdate(description="Novo")

    result = asyncio.run(
        use_case.execute(series[0].id, data, _HOUSEHOLD_ID, scope="all")
    )

    by_id = {t.id: t for t in result.transactions}
    assert [by_id[t.id].description for t in series] == [
        f"Novo ({index + 1}/8)" for index in range(8)
    ]


def test_custom_category_name_cria_categoria_uma_unica_vez():
    """Caso 6: get-or-create roda 1x e o mesmo category_id vai para toda a série."""
    series = _make_recurring_series(24, uuid4())
    use_case, _repo, categories = _build_use_case(series)
    data = TransactionUpdate(custom_category_name="Assinaturas")

    result = asyncio.run(
        use_case.execute(series[0].id, data, _HOUSEHOLD_ID, scope="all")
    )

    assert categories.list_calls == 1
    assert len(categories.created) == 1
    novo_id = categories.created[0].id
    assert result.updated == 24
    assert {t.category_id for t in result.transactions} == {novo_id}


def test_recorrencia_aplica_dia_31_com_clamp_por_competencia():
    """Caso 7: dia 31 vira 28 em fevereiro e respeita o último dia de cada mês."""
    series = _make_recurring_series(12, uuid4())
    use_case, _repo, _categories = _build_use_case(series)
    data = TransactionUpdate(transaction_date=date(2025, 1, 31))

    result = asyncio.run(
        use_case.execute(series[0].id, data, _HOUSEHOLD_ID, scope="all")
    )

    by_id = {t.id: t for t in result.transactions}
    assert by_id[series[0].id].transaction_date == date(2025, 1, 31)
    assert by_id[series[1].id].transaction_date == date(2025, 2, 28)
    for original in series:
        assert by_id[original.id].transaction_date == apply_day(original.date, 31)


def test_parcelamento_replica_a_data_real_exata_em_todas_as_parcelas():
    """Caso 8: em parcelamento a data real é a mesma em todas as parcelas."""
    series = _make_installment_series(8, uuid4())
    use_case, _repo, _categories = _build_use_case(series)
    data = TransactionUpdate(transaction_date=date(2025, 3, 7))

    result = asyncio.run(
        use_case.execute(series[4].id, data, _HOUSEHOLD_ID, scope="all")
    )

    assert result.updated == 8
    assert all(t.transaction_date == date(2025, 3, 7) for t in result.transactions)


def test_transacao_sem_serie_levanta_domain_exception():
    """Caso 9: sem vínculo de série, nem a descrição "(2/10)" habilita a edição."""
    avulsa = _make_transaction(description="Compra (2/10)")
    use_case, repo, _categories = _build_use_case([avulsa])
    data = TransactionUpdate(description="Outra")

    with pytest.raises(DomainException, match="não pertence a uma série"):
        asyncio.run(use_case.execute(avulsa.id, data, _HOUSEHOLD_ID, scope="all"))

    assert repo.update_many_calls == []


@pytest.mark.parametrize("scope", ["one", "", "ALL", "lixo"])
def test_scope_invalido_levanta_domain_exception(scope: str):
    """Caso 10: só 'all' e 'future' são escopos aceitos."""
    series = _make_recurring_series(3, uuid4())
    use_case, repo, _categories = _build_use_case(series)
    data = TransactionUpdate(description="Outra")

    with pytest.raises(DomainException, match="Escopo inválido"):
        asyncio.run(use_case.execute(series[0].id, data, _HOUSEHOLD_ID, scope=scope))

    assert repo.update_many_calls == []


def test_not_found_quando_transacao_inexistente():
    """Caso 11a: get_by_id retorna None → NotFoundError."""
    use_case, repo, _categories = _build_use_case([])
    data = TransactionUpdate(description="Outra")

    with pytest.raises(NotFoundError):
        asyncio.run(use_case.execute(uuid4(), data, _HOUSEHOLD_ID, scope="all"))

    assert repo.update_many_calls == []


def test_forbidden_quando_card_e_de_outro_household():
    """Caso 11b: cartão de outro household → ForbiddenError sem nenhuma escrita."""
    series = _make_recurring_series(6, uuid4())
    use_case, repo, _categories = _build_use_case(series, household_id=uuid4())
    data = TransactionUpdate(description="Outra")

    with pytest.raises(ForbiddenError):
        asyncio.run(use_case.execute(series[0].id, data, _HOUSEHOLD_ID, scope="all"))

    assert repo.update_many_calls == []


def test_payload_identico_nao_escreve_nada():
    """Caso 12: nada mudou → updated == 0 e update_many não é chamado."""
    series = _make_recurring_series(12, uuid4())
    use_case, repo, _categories = _build_use_case(series)
    target = series[4]
    data = TransactionUpdate(
        description=target.description,
        amount=target.amount,
        type=target.type,
        category_id=target.category_id,
        notes=target.notes,
        is_bill=target.is_bill,
    )

    result = asyncio.run(use_case.execute(target.id, data, _HOUSEHOLD_ID, scope="all"))

    assert result.updated == 0
    assert len(result.transactions) == 12
    assert repo.update_many_calls == []


def test_escreve_somente_as_ocorrencias_alteradas():
    """A escrita é enxuta: só o diff real vai para o update_many."""
    series = _make_recurring_series(6, uuid4())
    divergente = series[2].model_copy(update={"amount": Decimal("777.00")})
    series[2] = divergente
    use_case, repo, _categories = _build_use_case(series)
    data = TransactionUpdate(amount=Decimal("100.00"))

    result = asyncio.run(
        use_case.execute(series[0].id, data, _HOUSEHOLD_ID, scope="all")
    )

    assert result.updated == 1
    assert [t.id for t in repo.update_many_calls[0]] == [divergente.id]


def test_edicao_de_serie_propaga_a_subcategoria_para_todas_as_ocorrencias():
    category_id = uuid4()
    subcategory = make_subcategory(category_id, _HOUSEHOLD_ID)
    series = _make_installment_series(6, uuid4(), category_id=category_id)
    use_case, repo, _categories = _build_use_case(
        series, subcategory_repo=FakeSubcategoryRepo([subcategory])
    )
    data = TransactionUpdate(subcategory_id=subcategory.id)

    result = asyncio.run(
        use_case.execute(series[2].id, data, _HOUSEHOLD_ID, scope="all")
    )

    assert result.updated == 6
    assert {t.subcategory_id for t in result.transactions} == {subcategory.id}
    for original in series:
        assert repo.current(original.id).subcategory_id == subcategory.id


def test_edicao_de_serie_trocando_categoria_zera_a_subcategoria():
    category_id = uuid4()
    subcategory = make_subcategory(category_id, _HOUSEHOLD_ID)
    series = _make_recurring_series(
        12, uuid4(), category_id=category_id, subcategory_id=subcategory.id
    )
    nova_categoria = uuid4()
    use_case, repo, _categories = _build_use_case(
        series, subcategory_repo=FakeSubcategoryRepo([subcategory])
    )
    data = TransactionUpdate(category_id=nova_categoria)

    result = asyncio.run(
        use_case.execute(series[0].id, data, _HOUSEHOLD_ID, scope="all")
    )

    assert all(t.category_id == nova_categoria for t in result.transactions)
    assert all(t.subcategory_id is None for t in result.transactions)
    for original in series:
        assert repo.current(original.id).subcategory_id is None
