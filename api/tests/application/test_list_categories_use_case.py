"""Testes unitários para ListCategoriesUseCase."""
import asyncio
from uuid import UUID, uuid4

from api.application.use_cases.category_use_cases import ListCategoriesUseCase
from api.domain.entities.category import Category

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


def test_com_household_id_outros_vai_por_ultimo_e_usa_list_by_household():
    categories = [
        _make_category(name)
        for name in ["Outros", "Alimentação", "Zoológico"]
    ]
    repo = FakeCategoryRepo(existing=categories)
    use_case = ListCategoriesUseCase(repo)

    result = asyncio.run(use_case.execute(_HOUSEHOLD_ID))

    assert [c.name for c in result] == ["Alimentação", "Zoológico", "Outros"]
    assert repo.list_by_household_called_with == _HOUSEHOLD_ID


def test_sem_household_id_outros_vai_por_ultimo_e_usa_list_all():
    categories = [
        _make_category(name)
        for name in ["Outros", "Alimentação", "Zoológico"]
    ]
    repo = FakeCategoryRepo(existing=categories)
    use_case = ListCategoriesUseCase(repo)

    result = asyncio.run(use_case.execute(None))

    assert [c.name for c in result] == ["Alimentação", "Zoológico", "Outros"]
    assert repo.list_all_called is True


def test_lista_sem_outros_permanece_em_ordem_alfabetica():
    categories = [_make_category(name) for name in ["Alimentação", "Zoológico"]]
    repo = FakeCategoryRepo(existing=categories)
    use_case = ListCategoriesUseCase(repo)

    result = asyncio.run(use_case.execute(_HOUSEHOLD_ID))

    assert [c.name for c in result] == ["Alimentação", "Zoológico"]


def test_entrada_desordenada_sai_alfabetica_case_insensitive():
    categories = [_make_category(name) for name in ["zoo", "Alimentação"]]
    repo = FakeCategoryRepo(existing=categories)
    use_case = ListCategoriesUseCase(repo)

    result = asyncio.run(use_case.execute(_HOUSEHOLD_ID))

    assert [c.name for c in result] == ["Alimentação", "zoo"]


def test_contrato_do_dto_expoe_is_other():
    categories = [
        _make_category(name)
        for name in ["Outros", "Alimentação"]
    ]
    repo = FakeCategoryRepo(existing=categories)
    use_case = ListCategoriesUseCase(repo)

    result = asyncio.run(use_case.execute(_HOUSEHOLD_ID))

    assert result[-1].is_other is True
    assert result[0].is_other is False
    assert "is_other" in result[0].model_dump()
