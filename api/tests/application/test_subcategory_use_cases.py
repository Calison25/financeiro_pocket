"""Testes dos use cases de listagem e criação de subcategorias."""
import asyncio
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError

from api.application.dtos.subcategory_dto import SubcategoryCreate
from api.application.use_cases.subcategory_use_cases import (
    CreateSubcategoryUseCase,
    ListSubcategoriesUseCase,
)
from api.domain.entities.category import Category
from api.domain.exceptions import (
    ConflictError,
    DomainException,
    ForbiddenError,
    NotFoundError,
)
from api.tests.application.subcategory_fakes import FakeSubcategoryRepo, make_subcategory

_HOUSEHOLD_ID = uuid4()


def _make_category(name: str = "Alimentação", **kwargs) -> Category:
    defaults = dict(
        id=uuid4(), name=name, color="#FFFFFF", is_default=True, household_id=None
    )
    defaults.update(kwargs)
    return Category(**defaults)


class FakeCategoryRepo:
    def __init__(self, categories: list[Category] | None = None):
        self._by_id = {c.id: c for c in (categories or [])}

    async def get_by_id(self, category_id: UUID) -> Category | None:
        return self._by_id.get(category_id)


def _list(category: Category | None, subcategories=None, category_id=None):
    use_case = ListSubcategoriesUseCase(
        FakeCategoryRepo([category] if category else []),
        FakeSubcategoryRepo(subcategories),
    )
    target_id = category_id or category.id
    return asyncio.run(use_case.execute(target_id, _HOUSEHOLD_ID))


def _create(category: Category | None, name: str, subcategories=None, category_id=None):
    subcategory_repo = FakeSubcategoryRepo(subcategories)
    use_case = CreateSubcategoryUseCase(
        FakeCategoryRepo([category] if category else []), subcategory_repo
    )
    target_id = category_id or category.id
    response = asyncio.run(
        use_case.execute(target_id, SubcategoryCreate(name=name), _HOUSEHOLD_ID)
    )
    return response, subcategory_repo


# ---------------------------------------------------------------------------
# ListSubcategoriesUseCase
# ---------------------------------------------------------------------------


def test_lista_somente_as_subcategorias_da_categoria_e_do_household():
    category = _make_category()
    own = make_subcategory(category.id, _HOUSEHOLD_ID, name="Mercado")
    other_household = make_subcategory(category.id, uuid4(), name="Feira")
    other_category = make_subcategory(uuid4(), _HOUSEHOLD_ID, name="Padaria")

    result = _list(category, [own, other_household, other_category])

    assert [s.id for s in result] == [own.id]


def test_lista_ordenada_por_nome_normalizado():
    category = _make_category()
    subcategories = [
        make_subcategory(category.id, _HOUSEHOLD_ID, name=name)
        for name in ["padaria", "Açougue", "Mercado"]
    ]

    result = _list(category, subcategories)

    assert [s.name for s in result] == ["Açougue", "Mercado", "padaria"]


def test_lista_de_categoria_inexistente_levanta_not_found():
    with pytest.raises(NotFoundError):
        _list(None, category_id=uuid4())


def test_lista_de_categoria_de_outro_household_levanta_forbidden():
    category = _make_category("Pet", is_default=False, household_id=uuid4())

    with pytest.raises(ForbiddenError):
        _list(category)


# ---------------------------------------------------------------------------
# CreateSubcategoryUseCase
# ---------------------------------------------------------------------------


def test_cria_subcategoria_em_categoria_default():
    category = _make_category(is_default=True, household_id=None)

    response, repo = _create(category, "Mercado")

    assert len(repo.created) == 1
    created = repo.created[0]
    assert created.category_id == category.id
    assert created.household_id == _HOUSEHOLD_ID
    assert response.id == created.id
    assert response.category_id == category.id
    assert response.name == "Mercado"


def test_cria_subcategoria_em_categoria_custom_do_household():
    category = _make_category("Pet", is_default=False, household_id=_HOUSEHOLD_ID)

    response, _repo = _create(category, "Ração")

    assert response.name == "Ração"


def test_nome_duplicado_por_normalizacao_levanta_conflict():
    category = _make_category()
    existing = make_subcategory(category.id, _HOUSEHOLD_ID, name="Mercado")

    with pytest.raises(ConflictError):
        _create(category, "  MERCADO ", [existing])


def test_mesmo_nome_em_outro_household_nao_conflita():
    category = _make_category()
    existing = make_subcategory(category.id, uuid4(), name="Mercado")

    response, _repo = _create(category, "Mercado", [existing])

    assert response.name == "Mercado"


def test_criar_em_categoria_de_outro_household_levanta_forbidden():
    category = _make_category("Pet", is_default=False, household_id=uuid4())

    with pytest.raises(ForbiddenError):
        _create(category, "Ração")


def test_criar_em_categoria_inexistente_levanta_not_found():
    with pytest.raises(NotFoundError):
        _create(None, "Mercado", category_id=uuid4())


def test_criar_em_categoria_outros_levanta_domain_exception():
    with pytest.raises(DomainException, match="Outros"):
        _create(_make_category("Outros"), "Qualquer")


# ---------------------------------------------------------------------------
# SubcategoryCreate
# ---------------------------------------------------------------------------


def test_dto_faz_strip_do_nome():
    assert SubcategoryCreate(name="  Mercado  ").name == "Mercado"


@pytest.mark.parametrize("name", ["", "   "])
def test_dto_rejeita_nome_vazio(name: str):
    with pytest.raises(ValidationError):
        SubcategoryCreate(name=name)


def test_dto_rejeita_nome_maior_que_100():
    with pytest.raises(ValidationError):
        SubcategoryCreate(name="x" * 101)
