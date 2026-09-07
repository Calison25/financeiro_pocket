"""Testes unitários para o DTO CategoryCreate."""
import pytest
from pydantic import ValidationError

from api.application.dtos.category_dto import CategoryCreate


@pytest.mark.parametrize("name", ["", "   "])
def test_nome_vazio_ou_so_espacos_e_rejeitado(name):
    with pytest.raises(ValidationError):
        CategoryCreate(name=name, color="#FFFFFF")


def test_nome_com_espacos_nas_bordas_e_persistido_trimado():
    category = CategoryCreate(name=" Mercado ", color="#FFFFFF")

    assert category.name == "Mercado"
