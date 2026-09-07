"""Testes unitários para CreateCategoryUseCase."""
import asyncio
from uuid import UUID, uuid4

import pytest

from api.application.dtos.category_dto import CategoryCreate
from api.application.use_cases.category_use_cases import CreateCategoryUseCase
from api.domain.entities.category import Category
from api.domain.exceptions import ConflictError

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

_HOUSEHOLD_ID = uuid4()


def _make_category(name: str, **kwargs) -> Category:
    defaults = dict(
        id=uuid4(),
        name=name,
        icon=None,
        color="#FFFFFF",
        is_default=True,
        user_id=None,
        household_id=None,
    )
    defaults.update(kwargs)
    return Category(**defaults)


def _make_create_dto(name: str) -> CategoryCreate:
    return CategoryCreate(name=name, icon=None, color="#FFFFFF")


# ---------------------------------------------------------------------------
# Fakes
# ---------------------------------------------------------------------------


class FakeCategoryRepo:
    """Repositório em memória para testes."""

    def __init__(self, existing: list[Category] | None = None):
        self._existing = existing or []
        self.created: Category | None = None
        self.list_by_household_called_with: UUID | None = None
        self.list_all_called: bool = False

    async def list_all(self, user_id: UUID | None = None) -> list[Category]:  # noqa: ARG002
        self.list_all_called = True
        return self._existing

    async def list_by_household(self, household_id: UUID) -> list[Category]:
        self.list_by_household_called_with = household_id
        return self._existing

    async def get_by_id(self, category_id: UUID) -> Category | None:  # noqa: ARG002
        return None

    async def create(self, category: Category) -> Category:
        self.created = category
        return category

    async def delete(self, category_id: UUID) -> None:  # noqa: ARG002
        pass


# ---------------------------------------------------------------------------
# Testes
# ---------------------------------------------------------------------------


def test_cria_categoria_quando_nome_e_unico():
    """Caso feliz: nome não colide com nenhuma categoria existente."""
    repo = FakeCategoryRepo(existing=[_make_category("Alimentação")])
    use_case = CreateCategoryUseCase(repo)

    result = asyncio.run(
        use_case.execute(_make_create_dto("Lazer"), _HOUSEHOLD_ID)
    )

    assert result.name == "Lazer"
    assert repo.created is not None
    assert repo.list_by_household_called_with == _HOUSEHOLD_ID


def test_conflito_quando_nome_igual_ignorando_maiusculas_minusculas():
    """'outros' colide com categoria default/household 'Outros'."""
    repo = FakeCategoryRepo(existing=[_make_category("Outros")])
    use_case = CreateCategoryUseCase(repo)

    with pytest.raises(ConflictError):
        asyncio.run(use_case.execute(_make_create_dto("outros"), _HOUSEHOLD_ID))

    assert repo.created is None


def test_conflito_quando_nome_tem_espacos_nas_bordas():
    """' Outros ' colide com categoria existente 'Outros' após trim."""
    repo = FakeCategoryRepo(existing=[_make_category("Outros")])
    use_case = CreateCategoryUseCase(repo)

    with pytest.raises(ConflictError):
        asyncio.run(use_case.execute(_make_create_dto(" Outros "), _HOUSEHOLD_ID))

    assert repo.created is None


def test_sem_household_id_usa_list_all_para_verificar_duplicidade():
    """household_id=None → verificação usa list_all() em vez de list_by_household."""
    repo = FakeCategoryRepo(existing=[_make_category("Outros")])
    use_case = CreateCategoryUseCase(repo)

    with pytest.raises(ConflictError):
        asyncio.run(use_case.execute(_make_create_dto("Outros"), None))

    assert repo.list_all_called is True
    assert repo.list_by_household_called_with is None
