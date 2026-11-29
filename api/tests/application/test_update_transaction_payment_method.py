"""Troca do meio de pagamento (card_id) na edição de transações.

Regra: ao editar, a transação pode migrar livremente entre contas e cartões
do mesmo household (conta→conta, conta→cartão, cartão→conta). Receita em
cartão (estorno) vale também para transações antigas. Em séries, a troca se
propaga conforme o escopo escolhido, como os demais campos de série.
"""
import asyncio
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

import pytest

from api.application.dtos.transaction_dto import TransactionUpdate
from api.application.use_cases.transaction_use_cases import (
    UpdateTransactionGroupUseCase,
    UpdateTransactionUseCase,
)
from api.domain.entities.transaction import Transaction
from api.domain.exceptions import ForbiddenError
from api.domain.value_objects.transaction_type import TransactionType
from api.tests.application.subcategory_fakes import FakeSubcategoryRepo
from api.tests.application.test_transaction_category_reuse import (
    FakeCategoryRepo,
    FakeTransactionRepo,
)
from api.tests.application.test_update_transaction_group import (
    FakeTransactionRepo as FakeSeriesRepo,
)

_HOUSEHOLD_ID = uuid4()
_OTHER_HOUSEHOLD_ID = uuid4()
_ACCOUNT_ID = uuid4()
_OTHER_ACCOUNT_ID = uuid4()
_CREDIT_CARD_ID = uuid4()
_FOREIGN_CARD_ID = uuid4()


class _StubCard:
    def __init__(self, household_id: UUID):
        self.household_id = household_id


class FakeCardRepo:
    """Cartões/contas por id, cada um com seu household."""

    def __init__(self):
        self._cards = {
            _ACCOUNT_ID: _StubCard(_HOUSEHOLD_ID),
            _OTHER_ACCOUNT_ID: _StubCard(_HOUSEHOLD_ID),
            _CREDIT_CARD_ID: _StubCard(_HOUSEHOLD_ID),
            _FOREIGN_CARD_ID: _StubCard(_OTHER_HOUSEHOLD_ID),
        }

    async def get_by_id(self, card_id: UUID):
        return self._cards.get(card_id)


def _transaction(**kwargs) -> Transaction:
    defaults = dict(
        id=uuid4(),
        card_id=_ACCOUNT_ID,
        description="Mercado",
        amount=Decimal("80.00"),
        type=TransactionType.EXPENSE,
        date=date(2026, 9, 15),
        transaction_date=date(2026, 9, 10),
        created_at=datetime(2026, 9, 15, 10, 0, 0, tzinfo=timezone.utc),
    )
    defaults.update(kwargs)
    return Transaction(**defaults)


def _update(tx: Transaction, data: TransactionUpdate) -> FakeTransactionRepo:
    repo = FakeTransactionRepo(transaction=tx)
    use_case = UpdateTransactionUseCase(
        repo=repo,
        card_repo=FakeCardRepo(),
        category_repo=FakeCategoryRepo(),
        subcategory_repo=FakeSubcategoryRepo(),
    )
    asyncio.run(use_case.execute(tx.id, data, _HOUSEHOLD_ID))
    return repo


# ---------------------------------------------------------------------------
# UpdateTransactionUseCase (avulsa)
# ---------------------------------------------------------------------------


def test_edicao_troca_de_conta_para_outra_conta():
    tx = _transaction(card_id=_ACCOUNT_ID)

    repo = _update(tx, TransactionUpdate(card_id=_OTHER_ACCOUNT_ID))

    assert repo.updated.card_id == _OTHER_ACCOUNT_ID


def test_edicao_troca_de_conta_para_cartao_como_estorno():
    tx = _transaction(card_id=_ACCOUNT_ID, type=TransactionType.INCOME)

    repo = _update(tx, TransactionUpdate(card_id=_CREDIT_CARD_ID))

    assert repo.updated.card_id == _CREDIT_CARD_ID
    assert repo.updated.type == TransactionType.INCOME


def test_edicao_troca_de_cartao_para_conta():
    tx = _transaction(card_id=_CREDIT_CARD_ID)

    repo = _update(tx, TransactionUpdate(card_id=_ACCOUNT_ID))

    assert repo.updated.card_id == _ACCOUNT_ID


def test_edicao_sem_card_id_mantem_meio_de_pagamento():
    tx = _transaction(card_id=_CREDIT_CARD_ID)

    repo = _update(tx, TransactionUpdate(description="Outro"))

    assert repo.updated.card_id == _CREDIT_CARD_ID


def test_edicao_com_card_id_nulo_mantem_meio_de_pagamento():
    tx = _transaction(card_id=_CREDIT_CARD_ID)

    repo = _update(tx, TransactionUpdate(card_id=None))

    assert repo.updated.card_id == _CREDIT_CARD_ID


def test_edicao_para_cartao_de_outro_household_e_negada():
    tx = _transaction(card_id=_ACCOUNT_ID)

    with pytest.raises(ForbiddenError):
        _update(tx, TransactionUpdate(card_id=_FOREIGN_CARD_ID))


def test_edicao_para_cartao_inexistente_e_negada():
    tx = _transaction(card_id=_ACCOUNT_ID)

    with pytest.raises(ForbiddenError):
        _update(tx, TransactionUpdate(card_id=uuid4()))


# ---------------------------------------------------------------------------
# UpdateTransactionGroupUseCase (série)
# ---------------------------------------------------------------------------


def _installment_series(count: int) -> list[Transaction]:
    group_id = uuid4()
    return [
        _transaction(
            description=f"Notebook ({index + 1}/{count})",
            date=date(2026, 1 + index, 15),
            installment_group_id=group_id,
        )
        for index in range(count)
    ]


def _update_series(series: list[Transaction], target: Transaction, data, scope: str):
    repo = FakeSeriesRepo(series)
    use_case = UpdateTransactionGroupUseCase(
        repo=repo,
        card_repo=FakeCardRepo(),
        category_repo=FakeCategoryRepo(),
        subcategory_repo=FakeSubcategoryRepo(),
    )
    asyncio.run(use_case.execute(target.id, data, _HOUSEHOLD_ID, scope=scope))
    return repo


def test_serie_scope_all_propaga_troca_de_meio_de_pagamento():
    series = _installment_series(4)

    repo = _update_series(
        series, series[1], TransactionUpdate(card_id=_CREDIT_CARD_ID), "all"
    )

    assert all(repo.current(t.id).card_id == _CREDIT_CARD_ID for t in series)


def test_serie_scope_future_troca_meio_de_pagamento_so_desta_em_diante():
    series = _installment_series(4)

    repo = _update_series(
        series, series[2], TransactionUpdate(card_id=_CREDIT_CARD_ID), "future"
    )

    assert [repo.current(t.id).card_id for t in series] == [
        _ACCOUNT_ID,
        _ACCOUNT_ID,
        _CREDIT_CARD_ID,
        _CREDIT_CARD_ID,
    ]


def test_serie_sem_card_id_mantem_meio_de_pagamento_das_ocorrencias():
    series = _installment_series(3)

    repo = _update_series(series, series[0], TransactionUpdate(notes="x"), "all")

    assert all(repo.current(t.id).card_id == _ACCOUNT_ID for t in series)


def test_serie_para_cartao_de_outro_household_e_negada_sem_escrever():
    series = _installment_series(3)
    repo = FakeSeriesRepo(series)
    use_case = UpdateTransactionGroupUseCase(
        repo=repo,
        card_repo=FakeCardRepo(),
        category_repo=FakeCategoryRepo(),
        subcategory_repo=FakeSubcategoryRepo(),
    )

    with pytest.raises(ForbiddenError):
        asyncio.run(
            use_case.execute(
                series[0].id,
                TransactionUpdate(card_id=_FOREIGN_CARD_ID),
                _HOUSEHOLD_ID,
                scope="all",
            )
        )
    assert repo.update_many_calls == []
