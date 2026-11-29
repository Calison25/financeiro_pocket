"""Testes unitários para a entidade Subcategory e suas regras de domínio."""
from datetime import datetime, timezone
from uuid import uuid4

import pytest

from api.domain.entities.category import Category
from api.domain.entities.subcategory import (
    Subcategory,
    ensure_category_accepts_subcategories,
    ensure_subcategory_fits,
    find_subcategory_by_normalized_name,
    subcategory_after_category_change,
)
from api.domain.exceptions import DomainException, ForbiddenError

_HOUSEHOLD_ID = uuid4()
_CATEGORY_ID = uuid4()


def _make_subcategory(**kwargs) -> Subcategory:
    defaults = dict(
        id=uuid4(),
        category_id=_CATEGORY_ID,
        household_id=_HOUSEHOLD_ID,
        name="Mercado",
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    defaults.update(kwargs)
    return Subcategory(**defaults)


def _make_category(name: str, **kwargs) -> Category:
    defaults = dict(id=uuid4(), name=name, color="#FFFFFF")
    defaults.update(kwargs)
    return Category(**defaults)


# ---------------------------------------------------------------------------
# Normalização e busca por nome
# ---------------------------------------------------------------------------


def test_normalized_name_aplica_strip_e_casefold():
    assert _make_subcategory(name="  MeRcAdO  ").normalized_name == "mercado"


def test_find_subcategory_by_normalized_name_encontra_ignorando_caixa_e_espacos():
    mercado = _make_subcategory(name="Mercado")
    padaria = _make_subcategory(name="Padaria")

    assert find_subcategory_by_normalized_name(" mercado ", [padaria, mercado]) is mercado


def test_find_subcategory_by_normalized_name_sem_correspondencia_retorna_none():
    assert find_subcategory_by_normalized_name("Feira", [_make_subcategory()]) is None


# ---------------------------------------------------------------------------
# Categoria "Outros"
# ---------------------------------------------------------------------------


def test_categoria_outros_nao_aceita_subcategorias():
    with pytest.raises(DomainException, match="Outros"):
        ensure_category_accepts_subcategories(_make_category("  outros "))


def test_categoria_comum_aceita_subcategorias():
    ensure_category_accepts_subcategories(_make_category("Alimentação"))


# ---------------------------------------------------------------------------
# ensure_subcategory_fits
# ---------------------------------------------------------------------------


def test_subcategory_fits_quando_categoria_e_household_batem():
    ensure_subcategory_fits(_make_subcategory(), _CATEGORY_ID, _HOUSEHOLD_ID)


def test_subcategory_de_outra_categoria_levanta_domain_exception():
    with pytest.raises(DomainException, match="não pertence à categoria"):
        ensure_subcategory_fits(_make_subcategory(), uuid4(), _HOUSEHOLD_ID)


def test_subcategory_sem_categoria_levanta_domain_exception():
    with pytest.raises(DomainException, match="não pertence à categoria"):
        ensure_subcategory_fits(_make_subcategory(), None, _HOUSEHOLD_ID)


def test_subcategory_de_outro_household_levanta_forbidden():
    with pytest.raises(ForbiddenError):
        ensure_subcategory_fits(_make_subcategory(), _CATEGORY_ID, uuid4())


# ---------------------------------------------------------------------------
# subcategory_after_category_change
# ---------------------------------------------------------------------------


def test_subcategoria_e_mantida_quando_categoria_nao_muda():
    subcategory_id = uuid4()

    assert (
        subcategory_after_category_change(_CATEGORY_ID, _CATEGORY_ID, subcategory_id)
        == subcategory_id
    )


def test_subcategoria_e_zerada_quando_categoria_muda():
    assert subcategory_after_category_change(_CATEGORY_ID, uuid4(), uuid4()) is None


def test_subcategoria_e_zerada_quando_categoria_e_removida():
    assert subcategory_after_category_change(_CATEGORY_ID, None, uuid4()) is None


# ---------------------------------------------------------------------------
# Category.is_visible_to
# ---------------------------------------------------------------------------


def test_categoria_default_e_visivel_a_qualquer_household():
    assert _make_category("Saúde", is_default=True, household_id=None).is_visible_to(
        _HOUSEHOLD_ID
    )


def test_categoria_custom_e_visivel_apenas_ao_proprio_household():
    category = _make_category("Pet", is_default=False, household_id=_HOUSEHOLD_ID)

    assert category.is_visible_to(_HOUSEHOLD_ID)
    assert not category.is_visible_to(uuid4())
