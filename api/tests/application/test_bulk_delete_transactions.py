"""Testes unitários para DeleteTransactionsUseCase (POST /bulk/delete)."""
import asyncio
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

import pytest

from api.application.use_cases.transaction_use_cases import DeleteTransactionsUseCase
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
        self.delete_many_calls: list[list[UUID]] = []
        self.group_delete_calls: list[str] = []

    async def list_by_ids(self, ids: list[UUID]) -> list[Transaction]:
        found = [self._by_id[i] for i in ids if i in self._by_id]
        return sorted(found, key=lambda t: (t.date, t.created_at), reverse=True)

    async def delete_many(self, ids: list[UUID], household_id: UUID) -> int:
        self.delete_many_calls.append(list(ids))
        removed = [self._by_id.pop(i) for i in ids if i in self._by_id]
        return len(removed)

    async def delete_installment_group_by_id(self, *_args) -> int:
        self.group_delete_calls.append("delete_installment_group_by_id")
        return 0

    async def delete_by_recurring_id(self, *_args) -> int:
        self.group_delete_calls.append("delete_by_recurring_id")
        return 0

    async def delete_installment_group(self, *_args) -> int:
        self.group_delete_calls.append("delete_installment_group")
        return 0


def _build(transactions: list[Transaction], card_repo: FakeCardRepo | None = None):
    repo = FakeTransactionRepo(transactions)
    use_case = DeleteTransactionsUseCase(repo=repo, card_repo=card_repo or FakeCardRepo())
    return repo, use_case


def test_apaga_exatamente_os_ids_pedidos():
    txs = [_make_transaction() for _ in range(3)]
    repo, use_case = _build(txs)
    ids = [t.id for t in txs]

    result = asyncio.run(use_case.execute(ids, _HOUSEHOLD_ID))

    assert result.deleted == 3
    assert repo.delete_many_calls == [ids]


def test_parcela_nao_expande_para_o_grupo():
    """Uma parcela isolada é apagada sozinha, nunca a série inteira."""
    parcela = _make_transaction(
        description="Notebook (3/8)",
        installment_group_id=uuid4(),
        recurring_transaction_id=uuid4(),
    )
    repo, use_case = _build([parcela])

    result = asyncio.run(use_case.execute([parcela.id], _HOUSEHOLD_ID))

    assert result.deleted == 1
    assert repo.delete_many_calls == [[parcela.id]]
    assert repo.group_delete_calls == []


def test_id_inexistente_levanta_not_found_sem_apagar():
    tx = _make_transaction()
    repo, use_case = _build([tx])

    with pytest.raises(NotFoundError):
        asyncio.run(use_case.execute([tx.id, uuid4()], _HOUSEHOLD_ID))

    assert repo.delete_many_calls == []


def test_outro_household_levanta_forbidden_sem_apagar():
    tx = _make_transaction()
    card_repo = FakeCardRepo(cards=[_StubCard(uuid4(), _HOUSEHOLD_ID)])
    repo, use_case = _build([tx], card_repo=card_repo)

    with pytest.raises(ForbiddenError):
        asyncio.run(use_case.execute([tx.id], _HOUSEHOLD_ID))

    assert repo.delete_many_calls == []


def test_ids_duplicados_sao_deduplicados():
    tx = _make_transaction()
    repo, use_case = _build([tx])

    result = asyncio.run(use_case.execute([tx.id, tx.id], _HOUSEHOLD_ID))

    assert result.deleted == 1
    assert repo.delete_many_calls == [[tx.id]]
