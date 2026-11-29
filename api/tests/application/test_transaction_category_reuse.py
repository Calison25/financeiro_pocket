"""Testes do fluxo custom_category_name: reuso (get-or-create) de categoria
existente em vez de criar duplicada, no CreateTransactionUseCase e no
UpdateTransactionUseCase."""
import asyncio
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

from api.application.dtos.transaction_dto import TransactionCreate, TransactionUpdate
from api.application.use_cases.transaction_use_cases import (
    CreateTransactionUseCase,
    UpdateTransactionUseCase,
)
from api.domain.entities.category import Category
from api.domain.entities.transaction import Transaction
from api.domain.value_objects.transaction_type import TransactionType
from api.tests.application.subcategory_fakes import FakeSubcategoryRepo

# ---------------------------------------------------------------------------
# Helpers / Fakes
# ---------------------------------------------------------------------------

_HOUSEHOLD_ID = uuid4()
_CARD_ID = uuid4()


class _StubCard:
    def __init__(self, household_id: UUID):
        self.household_id = household_id


class FakeCardRepo:
    def __init__(self, household_id: UUID = _HOUSEHOLD_ID):
        self._card = _StubCard(household_id)

    async def get_by_id(self, card_id: UUID):  # noqa: ARG002
        return self._card


def _make_category(name: str, **kwargs) -> Category:
    defaults = dict(
        id=uuid4(),
        name=name,
        icon=None,
        color="#FFFFFF",
        is_default=True,
        user_id=None,
        household_id=_HOUSEHOLD_ID,
    )
    defaults.update(kwargs)
    return Category(**defaults)


class FakeCategoryRepo:
    """Repositório em memória para testes."""

    def __init__(self, existing: list[Category] | None = None):
        self._existing = existing or []
        self.created: list[Category] = []
        self.list_by_household_called_with: UUID | None = None

    async def list_all(self, user_id: UUID | None = None) -> list[Category]:  # noqa: ARG002
        return self._existing

    async def list_by_household(self, household_id: UUID) -> list[Category]:
        self.list_by_household_called_with = household_id
        return self._existing

    async def get_by_id(self, category_id: UUID) -> Category | None:  # noqa: ARG002
        return None

    async def create(self, category: Category) -> Category:
        self.created.append(category)
        return category

    async def delete(self, category_id: UUID) -> None:  # noqa: ARG002
        pass


class FakeTransactionRepo:
    def __init__(self, transaction: Transaction | None = None):
        self._transaction = transaction
        self.created: list[Transaction] = []
        self.updated: Transaction | None = None

    async def get_by_id(self, transaction_id: UUID) -> Transaction | None:  # noqa: ARG002
        return self._transaction

    async def create_many(self, transactions: list[Transaction]) -> list[Transaction]:
        self.created = transactions
        return transactions

    async def update(self, transaction: Transaction) -> Transaction:
        self.updated = transaction
        return transaction


def _create_data(**kwargs) -> TransactionCreate:
    defaults = dict(
        card_id=_CARD_ID,
        description="Compra teste",
        amount=Decimal("100.00"),
        type=TransactionType.EXPENSE,
        date=date(2026, 9, 15),
    )
    defaults.update(kwargs)
    return TransactionCreate(**defaults)


def _existing_transaction(**kwargs) -> Transaction:
    defaults = dict(
        id=uuid4(),
        card_id=_CARD_ID,
        description="Compra existente",
        amount=Decimal("50.00"),
        type=TransactionType.EXPENSE,
        date=date(2026, 9, 15),
        transaction_date=date(2026, 9, 20),
        created_at=datetime(2026, 9, 15, 10, 0, 0, tzinfo=timezone.utc),
    )
    defaults.update(kwargs)
    return Transaction(**defaults)


# ---------------------------------------------------------------------------
# CreateTransactionUseCase
# ---------------------------------------------------------------------------


def test_create_com_custom_category_name_existente_reutiliza_categoria():
    existing = _make_category("Pet")
    category_repo = FakeCategoryRepo(existing=[existing])
    use_case = CreateTransactionUseCase(
        transaction_repo=FakeTransactionRepo(),
        category_repo=category_repo,
        card_repo=FakeCardRepo(),
        subcategory_repo=FakeSubcategoryRepo(),
    )

    created = asyncio.run(
        use_case.execute(_create_data(custom_category_name="  pet  "), _HOUSEHOLD_ID)
    )

    assert created[0].category_id == existing.id
    assert category_repo.created == []
    assert category_repo.list_by_household_called_with == _HOUSEHOLD_ID


def test_create_com_custom_category_name_inexistente_cria_categoria_normalmente():
    category_repo = FakeCategoryRepo(existing=[])
    use_case = CreateTransactionUseCase(
        transaction_repo=FakeTransactionRepo(),
        category_repo=category_repo,
        card_repo=FakeCardRepo(),
        subcategory_repo=FakeSubcategoryRepo(),
    )

    created = asyncio.run(
        use_case.execute(_create_data(custom_category_name="Viagem"), _HOUSEHOLD_ID)
    )

    assert len(category_repo.created) == 1
    assert category_repo.created[0].name == "Viagem"
    assert created[0].category_id == category_repo.created[0].id


def test_create_sem_custom_category_name_nao_consulta_categorias():
    category_repo = FakeCategoryRepo(existing=[])
    use_case = CreateTransactionUseCase(
        transaction_repo=FakeTransactionRepo(),
        category_repo=category_repo,
        card_repo=FakeCardRepo(),
        subcategory_repo=FakeSubcategoryRepo(),
    )

    created = asyncio.run(use_case.execute(_create_data(), _HOUSEHOLD_ID))

    assert created[0].category_id is None
    assert category_repo.created == []
    assert category_repo.list_by_household_called_with is None


# ---------------------------------------------------------------------------
# UpdateTransactionUseCase
# ---------------------------------------------------------------------------


def test_update_com_custom_category_name_existente_reutiliza_categoria():
    existing = _make_category("Pet")
    tx = _existing_transaction()
    category_repo = FakeCategoryRepo(existing=[existing])
    transaction_repo = FakeTransactionRepo(transaction=tx)
    use_case = UpdateTransactionUseCase(
        repo=transaction_repo,
        card_repo=FakeCardRepo(),
        category_repo=category_repo,
        subcategory_repo=FakeSubcategoryRepo(),
    )

    updated = asyncio.run(
        use_case.execute(
            tx.id, TransactionUpdate(custom_category_name="PET"), _HOUSEHOLD_ID
        )
    )

    assert updated.category_id == existing.id
    assert category_repo.created == []


def test_update_com_custom_category_name_inexistente_cria_categoria():
    tx = _existing_transaction()
    category_repo = FakeCategoryRepo(existing=[])
    transaction_repo = FakeTransactionRepo(transaction=tx)
    use_case = UpdateTransactionUseCase(
        repo=transaction_repo,
        card_repo=FakeCardRepo(),
        category_repo=category_repo,
        subcategory_repo=FakeSubcategoryRepo(),
    )

    updated = asyncio.run(
        use_case.execute(
            tx.id, TransactionUpdate(custom_category_name="Viagem"), _HOUSEHOLD_ID
        )
    )

    assert len(category_repo.created) == 1
    assert updated.category_id == category_repo.created[0].id


def test_update_com_category_id_explicito_ignora_custom_category_name():
    """category_id explícito tem prioridade: não consulta nem cria categoria."""
    existing_category_id = uuid4()
    tx = _existing_transaction()
    category_repo = FakeCategoryRepo(existing=[])
    transaction_repo = FakeTransactionRepo(transaction=tx)
    use_case = UpdateTransactionUseCase(
        repo=transaction_repo,
        card_repo=FakeCardRepo(),
        category_repo=category_repo,
        subcategory_repo=FakeSubcategoryRepo(),
    )

    updated = asyncio.run(
        use_case.execute(
            tx.id,
            TransactionUpdate(
                category_id=existing_category_id, custom_category_name="Viagem"
            ),
            _HOUSEHOLD_ID,
        )
    )

    assert updated.category_id == existing_category_id
    assert category_repo.created == []
    assert category_repo.list_by_household_called_with is None
