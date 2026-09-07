"""Testes unitários para SetTransactionsRealizedUseCase (PATCH /bulk/realized)."""
import asyncio
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

import pytest

from api.application.use_cases.transaction_use_cases import (
    SetTransactionsRealizedUseCase,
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
    """Repositório em memória que replica a ordenação do Postgres."""

    def __init__(self, transactions: list[Transaction] | None = None):
        self._by_id: dict[UUID, Transaction] = {t.id: t for t in (transactions or [])}
        self.set_realized_calls: list[tuple[list[UUID], bool]] = []

    async def list_by_ids(self, ids: list[UUID]) -> list[Transaction]:
        found = [self._by_id[i] for i in ids if i in self._by_id]
        return sorted(found, key=lambda t: (t.date, t.created_at), reverse=True)

    async def set_realized(
        self, ids: list[UUID], is_realized: bool, household_id: UUID
    ) -> list[Transaction]:
        self.set_realized_calls.append((list(ids), is_realized))
        updated = []
        for transaction_id in ids:
            updated_tx = self._by_id[transaction_id].with_realized(is_realized)
            self._by_id[transaction_id] = updated_tx
            updated.append(updated_tx)
        return updated


def _build(transactions: list[Transaction], card_repo: FakeCardRepo | None = None):
    repo = FakeTransactionRepo(transactions)
    use_case = SetTransactionsRealizedUseCase(
        repo=repo, card_repo=card_repo or FakeCardRepo()
    )
    return repo, use_case


def test_marca_pendentes_como_realizadas():
    txs = [_make_transaction(is_realized=False) for _ in range(3)]
    repo, use_case = _build(txs)
    ids = [t.id for t in txs]

    result = asyncio.run(use_case.execute(ids, True, _HOUSEHOLD_ID))

    assert result.updated == 3
    assert len(result.transactions) == 3
    assert all(t.is_realized for t in result.transactions)


def test_idempotencia_nao_escreve_quando_ja_no_estado_alvo():
    txs = [_make_transaction(is_realized=True) for _ in range(3)]
    repo, use_case = _build(txs)
    ids = [t.id for t in txs]

    result = asyncio.run(use_case.execute(ids, True, _HOUSEHOLD_ID))

    assert result.updated == 0
    assert repo.set_realized_calls == []
    assert len(result.transactions) == 3
    assert all(t.is_realized for t in result.transactions)


def test_estados_mistos_atualiza_somente_os_divergentes():
    ja_realizadas = [_make_transaction(is_realized=True) for _ in range(2)]
    pendentes = [_make_transaction(is_realized=False) for _ in range(3)]
    txs = ja_realizadas + pendentes
    repo, use_case = _build(txs)
    ids = [t.id for t in txs]

    result = asyncio.run(use_case.execute(ids, True, _HOUSEHOLD_ID))

    assert result.updated == 3
    assert len(repo.set_realized_calls) == 1
    enviados, alvo = repo.set_realized_calls[0]
    assert set(enviados) == {t.id for t in pendentes}
    assert alvo is True
    assert [t.id for t in result.transactions] == ids
    assert all(t.is_realized for t in result.transactions)


def test_desrealizar_agendada_preserva_agendamento():
    """Regressão: diferente do RealizeTransactionUseCase, não mexe em is_scheduled."""
    scheduled_date = date(2025, 3, 15)
    tx = _make_transaction(
        is_scheduled=True, scheduled_date=scheduled_date, is_realized=True
    )
    _repo, use_case = _build([tx])

    result = asyncio.run(use_case.execute([tx.id], False, _HOUSEHOLD_ID))

    assert result.updated == 1
    updated = result.transactions[0]
    assert updated.is_realized is False
    assert updated.is_scheduled is True
    assert updated.scheduled_date == scheduled_date


def test_id_inexistente_levanta_not_found_sem_escrever():
    tx = _make_transaction(is_realized=False)
    repo, use_case = _build([tx])

    with pytest.raises(NotFoundError):
        asyncio.run(use_case.execute([tx.id, uuid4()], True, _HOUSEHOLD_ID))

    assert repo.set_realized_calls == []


def test_transacao_de_outro_household_levanta_forbidden_sem_escrever():
    tx = _make_transaction(is_realized=False)
    card_repo = FakeCardRepo(cards=[_StubCard(uuid4(), _HOUSEHOLD_ID)])
    repo, use_case = _build([tx], card_repo=card_repo)

    with pytest.raises(ForbiddenError):
        asyncio.run(use_case.execute([tx.id], True, _HOUSEHOLD_ID))

    assert repo.set_realized_calls == []


def test_ids_duplicados_sao_deduplicados():
    tx = _make_transaction(is_realized=False)
    repo, use_case = _build([tx])

    result = asyncio.run(use_case.execute([tx.id, tx.id, tx.id], True, _HOUSEHOLD_ID))

    assert result.updated == 1
    assert len(result.transactions) == 1
    assert len(repo.set_realized_calls) == 1
    assert repo.set_realized_calls[0][0] == [tx.id]


def test_resposta_traz_classification_preenchida():
    txs = [
        _make_transaction(is_realized=False, description="Notebook (3/8)"),
        _make_transaction(is_realized=False, is_scheduled=True),
        _make_transaction(is_realized=False, is_recurring=True),
    ]
    _repo, use_case = _build(txs)

    result = asyncio.run(
        use_case.execute([t.id for t in txs], False, _HOUSEHOLD_ID)
    )

    assert [t.classification for t in result.transactions] == [
        "installment",
        "scheduled",
        "recurring",
    ]
