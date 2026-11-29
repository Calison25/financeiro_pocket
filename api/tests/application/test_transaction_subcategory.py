"""Testes do vínculo opcional de subcategoria nas transações (create, update
e duplicação)."""
import asyncio
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

import pytest

from api.application.dtos.transaction_dto import TransactionCreate, TransactionUpdate
from api.application.use_cases.transaction_use_cases import (
    CreateTransactionUseCase,
    DuplicateTransactionUseCase,
    UpdateTransactionUseCase,
)
from api.domain.entities.category import Category
from api.domain.entities.transaction import Transaction
from api.domain.exceptions import DomainException, ForbiddenError, NotFoundError
from api.domain.value_objects.transaction_type import TransactionType
from api.tests.application.subcategory_fakes import FakeSubcategoryRepo, make_subcategory

_HOUSEHOLD_ID = uuid4()
_CARD_ID = uuid4()
_CATEGORY_ID = uuid4()
_OTHER_CATEGORY_ID = uuid4()


class _StubCard:
    def __init__(self, household_id: UUID):
        self.id = _CARD_ID
        self.household_id = household_id


class FakeCardRepo:
    async def get_by_id(self, card_id: UUID):  # noqa: ARG002
        return _StubCard(_HOUSEHOLD_ID)

    async def list_by_household(self, household_id: UUID):  # noqa: ARG002
        return [_StubCard(_HOUSEHOLD_ID)]


class FakeCategoryRepo:
    def __init__(self):
        self.created: list[Category] = []

    async def list_by_household(self, household_id: UUID):  # noqa: ARG002
        return []

    async def create(self, category: Category) -> Category:
        self.created.append(category)
        return category


class FakeTransactionRepo:
    def __init__(self, transaction: Transaction | None = None):
        self._transaction = transaction
        self.created: list[Transaction] = []
        self.updated: Transaction | None = None

    async def get_by_id(self, transaction_id: UUID):  # noqa: ARG002
        return self._transaction

    async def list_by_ids(self, ids: list[UUID]):  # noqa: ARG002
        return [self._transaction] if self._transaction else []

    async def create(self, transaction: Transaction) -> Transaction:
        self.created = [transaction]
        return transaction

    async def create_many(self, transactions: list[Transaction]) -> list[Transaction]:
        self.created = transactions
        return transactions

    async def update(self, transaction: Transaction) -> Transaction:
        self.updated = transaction
        return transaction


_SUBCATEGORY = make_subcategory(_CATEGORY_ID, _HOUSEHOLD_ID, name="Mercado")
_OTHER_CATEGORY_SUBCATEGORY = make_subcategory(
    _OTHER_CATEGORY_ID, _HOUSEHOLD_ID, name="Farmácia"
)
_OTHER_HOUSEHOLD_SUBCATEGORY = make_subcategory(_CATEGORY_ID, uuid4(), name="Feira")


def _subcategory_repo() -> FakeSubcategoryRepo:
    return FakeSubcategoryRepo(
        [_SUBCATEGORY, _OTHER_CATEGORY_SUBCATEGORY, _OTHER_HOUSEHOLD_SUBCATEGORY]
    )


def _create_data(**kwargs) -> TransactionCreate:
    defaults = dict(
        card_id=_CARD_ID,
        description="Compra",
        amount=Decimal("120.00"),
        type=TransactionType.EXPENSE,
        category_id=_CATEGORY_ID,
        date=date(2026, 9, 15),
    )
    defaults.update(kwargs)
    return TransactionCreate(**defaults)


def _run_create(data: TransactionCreate) -> tuple[list, FakeTransactionRepo]:
    transaction_repo = FakeTransactionRepo()
    use_case = CreateTransactionUseCase(
        transaction_repo=transaction_repo,
        category_repo=FakeCategoryRepo(),
        card_repo=FakeCardRepo(),
        subcategory_repo=_subcategory_repo(),
    )
    return asyncio.run(use_case.execute(data, _HOUSEHOLD_ID)), transaction_repo


def _existing_transaction(**kwargs) -> Transaction:
    defaults = dict(
        id=uuid4(),
        card_id=_CARD_ID,
        description="Compra existente",
        amount=Decimal("50.00"),
        type=TransactionType.EXPENSE,
        category_id=_CATEGORY_ID,
        date=date(2026, 9, 15),
        transaction_date=date(2026, 9, 20),
        created_at=datetime(2026, 9, 15, 10, 0, tzinfo=timezone.utc),
    )
    defaults.update(kwargs)
    return Transaction(**defaults)


def _run_update(tx: Transaction, data: TransactionUpdate):
    use_case = UpdateTransactionUseCase(
        repo=FakeTransactionRepo(transaction=tx),
        card_repo=FakeCardRepo(),
        category_repo=FakeCategoryRepo(),
        subcategory_repo=_subcategory_repo(),
    )
    return asyncio.run(use_case.execute(tx.id, data, _HOUSEHOLD_ID))


# ---------------------------------------------------------------------------
# Create
# ---------------------------------------------------------------------------


def test_create_avulsa_com_subcategoria_valida_grava_e_responde():
    created, _repo = _run_create(_create_data(subcategory_id=_SUBCATEGORY.id))

    assert created[0].subcategory_id == _SUBCATEGORY.id


def test_create_sem_subcategoria_mantem_nulo():
    created, _repo = _run_create(_create_data())

    assert created[0].subcategory_id is None


def test_create_parcelado_grava_subcategoria_em_todas_as_parcelas():
    _created, repo = _run_create(
        _create_data(subcategory_id=_SUBCATEGORY.id, installments=6)
    )

    assert len(repo.created) == 6
    assert {t.subcategory_id for t in repo.created} == {_SUBCATEGORY.id}


def test_create_recorrente_grava_subcategoria_nas_24_ocorrencias():
    _created, repo = _run_create(
        _create_data(subcategory_id=_SUBCATEGORY.id, is_recurring=True)
    )

    assert len(repo.created) == 24
    assert {t.subcategory_id for t in repo.created} == {_SUBCATEGORY.id}


def test_create_com_subcategoria_de_outra_categoria_levanta_domain_exception():
    with pytest.raises(DomainException, match="não pertence à categoria"):
        _run_create(_create_data(subcategory_id=_OTHER_CATEGORY_SUBCATEGORY.id))


def test_create_com_subcategoria_sem_categoria_levanta_domain_exception():
    with pytest.raises(DomainException, match="não pertence à categoria"):
        _run_create(_create_data(category_id=None, subcategory_id=_SUBCATEGORY.id))


def test_create_com_subcategoria_de_outro_household_levanta_forbidden():
    with pytest.raises(ForbiddenError):
        _run_create(_create_data(subcategory_id=_OTHER_HOUSEHOLD_SUBCATEGORY.id))


def test_create_com_subcategoria_inexistente_levanta_not_found():
    with pytest.raises(NotFoundError):
        _run_create(_create_data(subcategory_id=uuid4()))


def test_create_com_custom_category_name_e_subcategoria_levanta_domain_exception():
    with pytest.raises(DomainException):
        _run_create(
            _create_data(
                category_id=None,
                custom_category_name="Nova",
                subcategory_id=_SUBCATEGORY.id,
            )
        )


# ---------------------------------------------------------------------------
# Update
# ---------------------------------------------------------------------------


def test_update_trocando_categoria_sem_subcategoria_zera_subcategoria():
    tx = _existing_transaction(subcategory_id=_SUBCATEGORY.id)

    updated = _run_update(tx, TransactionUpdate(category_id=_OTHER_CATEGORY_ID))

    assert updated.category_id == _OTHER_CATEGORY_ID
    assert updated.subcategory_id is None


def test_update_sem_mexer_em_categoria_preserva_subcategoria():
    tx = _existing_transaction(subcategory_id=_SUBCATEGORY.id)

    updated = _run_update(tx, TransactionUpdate(description="Nova"))

    assert updated.subcategory_id == _SUBCATEGORY.id


def test_update_com_categoria_nova_e_subcategoria_compativel_grava():
    tx = _existing_transaction(subcategory_id=_SUBCATEGORY.id)

    updated = _run_update(
        tx,
        TransactionUpdate(
            category_id=_OTHER_CATEGORY_ID,
            subcategory_id=_OTHER_CATEGORY_SUBCATEGORY.id,
        ),
    )

    assert updated.category_id == _OTHER_CATEGORY_ID
    assert updated.subcategory_id == _OTHER_CATEGORY_SUBCATEGORY.id


def test_update_so_da_subcategoria_valida_contra_categoria_atual():
    tx = _existing_transaction()

    updated = _run_update(tx, TransactionUpdate(subcategory_id=_SUBCATEGORY.id))

    assert updated.subcategory_id == _SUBCATEGORY.id


def test_update_so_da_subcategoria_de_outra_categoria_levanta_domain_exception():
    tx = _existing_transaction()

    with pytest.raises(DomainException, match="não pertence à categoria"):
        _run_update(
            tx, TransactionUpdate(subcategory_id=_OTHER_CATEGORY_SUBCATEGORY.id)
        )


def test_update_com_subcategoria_null_remove_vinculo():
    tx = _existing_transaction(subcategory_id=_SUBCATEGORY.id)

    updated = _run_update(tx, TransactionUpdate(subcategory_id=None))

    assert updated.subcategory_id is None


def test_update_com_subcategoria_de_outro_household_levanta_forbidden():
    tx = _existing_transaction()

    with pytest.raises(ForbiddenError):
        _run_update(
            tx, TransactionUpdate(subcategory_id=_OTHER_HOUSEHOLD_SUBCATEGORY.id)
        )


def test_update_com_subcategoria_inexistente_levanta_not_found():
    tx = _existing_transaction()

    with pytest.raises(NotFoundError):
        _run_update(tx, TransactionUpdate(subcategory_id=uuid4()))


# ---------------------------------------------------------------------------
# Duplicação
# ---------------------------------------------------------------------------


def test_duplicar_mantem_a_subcategoria():
    tx = _existing_transaction(subcategory_id=_SUBCATEGORY.id)
    use_case = DuplicateTransactionUseCase(FakeTransactionRepo(tx), FakeCardRepo())

    copy = asyncio.run(use_case.execute(tx.id, _HOUSEHOLD_ID))

    assert copy.id != tx.id
    assert copy.subcategory_id == _SUBCATEGORY.id
