"""Testes unitários para a entidade Category."""
from datetime import datetime
from uuid import uuid4

import pytest

from api.domain.entities.category import Category, find_by_normalized_name

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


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
# Testes
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("name", ["Outros", "outros", "OUTROS", " Outros "])
def test_is_other_true_para_variacoes_de_outros(name):
    category = _make_category(name)

    assert category.is_other is True


@pytest.mark.parametrize(
    "name", ["Outro", "Outros gastos", "Alimentação", ""]
)
def test_is_other_false_para_nomes_diferentes_de_outros(name):
    category = _make_category(name)

    assert category.is_other is False


def test_construcao_a_partir_de_dict_com_colunas_da_tabela():
    """Protege o `_row_to_category` do repositório: o dict com as chaves
    exatas da tabela (id, name, icon, color, is_default, user_id,
    household_id, created_at) deve continuar construindo a entidade."""
    row = dict(
        id=uuid4(),
        name="Alimentação",
        icon="utensils",
        color="#FF0000",
        is_default=True,
        user_id=None,
        household_id=uuid4(),
        created_at=datetime.now(),
    )

    category = Category(**row)

    assert category.name == "Alimentação"


# ---------------------------------------------------------------------------
# find_by_normalized_name
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("name", ["Pet", "pet", "PET", "  pet  "])
def test_find_by_normalized_name_encontra_ignorando_caixa_e_espacos(name):
    pet = _make_category("Pet")
    categories = [_make_category("Alimentação"), pet]

    found = find_by_normalized_name(name, categories)

    assert found is pet


def test_find_by_normalized_name_retorna_none_quando_nao_encontra():
    categories = [_make_category("Alimentação"), _make_category("Pet")]

    found = find_by_normalized_name("Viagem", categories)

    assert found is None


def test_find_by_normalized_name_lista_vazia_retorna_none():
    found = find_by_normalized_name("Pet", [])

    assert found is None
