"""Testes unitários para DuplicateTransactionUseCase e DuplicateTransactionsUseCase."""
import asyncio
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

import pytest

from api.application.use_cases.transaction_use_cases import (
    DuplicateTransactionUseCase,
    DuplicateTransactionsUseCase,
)
from api.domain.entities.transaction import Transaction
from api.domain.exceptions import ForbiddenError, NotFoundError
from api.domain.value_objects.transaction_type import TransactionType

_HOUSEHOLD_ID = uuid4()
_CARD_ID = uuid4()


def _make_transaction(**kwargs) -> Transaction:
    defaults = dict(
        id=uuid4(),
        card_id=_CARD_ID,
        description="Compra qualquer",
        amount=Decimal("100.00"),
        type=TransactionType.EXPENSE,
        date=date(2025, 3, 15),
        transaction_date=date(2025, 3, 10),
        created_at=datetime(2025, 3, 15, 10, 0, 0, tzinfo=timezone.utc),
    )
    defaults.update(kwargs)
    return Transaction(**defaults)


class _StubCard:
    def __init__(self, card_id: UUID, household_id: UUID):
        self.id = card_id
        self.household_id = household_id


class FakeCardRepo:
    def __init__(self, cards: list[_StubCard] | None = None):
        self._cards = cards if cards is not None else [_StubCard(_CARD_ID, _HOUSEHOLD_ID)]

    async def list_by_household(self, household_id: UUID) -> list[_StubCard]:
        return [c for c in self._cards if c.household_id == household_id]


class FakeTransactionRepo:
    def __init__(self, transactions: list[Transaction] | None = None):
        self._by_id: dict[UUID, Transaction] = {t.id: t for t in (transactions or [])}
        self.created: list[Transaction] = []
        self.create_many_calls: list[list[Transaction]] = []

    async def list_by_ids(self, ids: list[UUID]) -> list[Transaction]:
        found = [self._by_id[i] for i in ids if i in self._by_id]
        return sorted(found, key=lambda t: (t.date, t.created_at), reverse=True)

    async def create(self, transaction: Transaction) -> Transaction:
        self.created.append(transaction)
        self._by_id[transaction.id] = transaction
        return transaction

    async def create_many(self, transactions: list[Transaction]) -> list[Transaction]:
        self.create_many_calls.append(list(transactions))
        for t in transactions:
            self._by_id[t.id] = t
        # Ordem de retorno propositalmente diferente da enviada: o use case
        # deve devolver as cópias na ordem dos ids pedidos.
        return list(reversed(transactions))


# ---------------------------------------------------------------------------
# Duplicar uma transação
# ---------------------------------------------------------------------------


def test_duplicar_aplica_regras_da_copia():
    original = _make_transaction(
        description="Notebook (3/8)",
        amount=Decimal("249.90"),
        category_id=uuid4(),
        is_scheduled=True,
        scheduled_date=date(2025, 3, 15),
        is_realized=True,
        is_recurring=True,
        is_bill=True,
        recurring_transaction_id=uuid4(),
        installment_group_id=uuid4(),
        notes="anotação",
    )
    repo = FakeTransactionRepo([original])
    use_case = DuplicateTransactionUseCase(repo=repo, card_repo=FakeCardRepo())

    copy = asyncio.run(use_case.execute(original.id, _HOUSEHOLD_ID))

    assert copy.id != original.id
    assert copy.description == "Notebook"
    assert copy.is_realized is False
    assert copy.is_recurring is False
    assert copy.recurring_transaction_id is None
    assert copy.installment_group_id is None
    assert copy.created_at > original.created_at
    assert copy.card_id == original.card_id
    assert copy.amount == original.amount
    assert copy.type == original.type
    assert copy.category_id == original.category_id
    assert copy.date == original.date
    assert copy.transaction_date == original.transaction_date
    assert copy.is_scheduled is True
    assert copy.scheduled_date == original.scheduled_date
    assert copy.is_bill is True
    assert copy.notes == "anotação"
    assert len(repo.created) == 1


def test_duplicar_inexistente_levanta_not_found():
    repo = FakeTransactionRepo([])
    use_case = DuplicateTransactionUseCase(repo=repo, card_repo=FakeCardRepo())

    with pytest.raises(NotFoundError):
        asyncio.run(use_case.execute(uuid4(), _HOUSEHOLD_ID))

    assert repo.created == []


# ---------------------------------------------------------------------------
# Duplicar em massa
# ---------------------------------------------------------------------------


def test_duplicar_em_massa_preserva_ordem_dos_ids():
    txs = [
        _make_transaction(description=f"Compra {i}", date=date(2025, 3, i + 1))
        for i in range(4)
    ]
    repo = FakeTransactionRepo(txs)
    use_case = DuplicateTransactionsUseCase(repo=repo, card_repo=FakeCardRepo())
    ids = [t.id for t in txs]

    result = asyncio.run(use_case.execute(ids, _HOUSEHOLD_ID))

    assert result.created == len(ids)
    assert [t.description for t in result.transactions] == [
        f"Compra {i}" for i in range(4)
    ]
    assert all(t.is_realized is False for t in result.transactions)


def test_duplicar_em_massa_com_id_inexistente_nao_escreve():
    tx = _make_transaction()
    repo = FakeTransactionRepo([tx])
    use_case = DuplicateTransactionsUseCase(repo=repo, card_repo=FakeCardRepo())

    with pytest.raises(NotFoundError):
        asyncio.run(use_case.execute([tx.id, uuid4()], _HOUSEHOLD_ID))

    assert repo.create_many_calls == []


def test_duplicar_em_massa_de_outro_household_levanta_forbidden():
    tx = _make_transaction()
    card_repo = FakeCardRepo(cards=[_StubCard(uuid4(), _HOUSEHOLD_ID)])
    repo = FakeTransactionRepo([tx])
    use_case = DuplicateTransactionsUseCase(repo=repo, card_repo=card_repo)

    with pytest.raises(ForbiddenError):
        asyncio.run(use_case.execute([tx.id], _HOUSEHOLD_ID))

    assert repo.create_many_calls == []


def test_classification_da_copia_reflete_o_novo_estado():
    parcela = _make_transaction(
        description="Notebook (3/8)", installment_group_id=uuid4()
    )
    agendada = _make_transaction(
        description="Aluguel", is_scheduled=True, scheduled_date=date(2025, 3, 15)
    )
    repo = FakeTransactionRepo([parcela, agendada])
    use_case = DuplicateTransactionsUseCase(repo=repo, card_repo=FakeCardRepo())

    result = asyncio.run(use_case.execute([parcela.id, agendada.id], _HOUSEHOLD_ID))

    assert [t.classification for t in result.transactions] == ["regular", "scheduled"]
