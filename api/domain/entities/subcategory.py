from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from api.domain.entities.category import Category
from api.domain.exceptions import DomainException, ForbiddenError


class Subcategory(BaseModel):
    id: UUID
    category_id: UUID
    household_id: UUID
    name: str
    created_at: datetime = Field(default_factory=datetime.now)

    @property
    def normalized_name(self) -> str:
        return self.name.strip().casefold()


def find_subcategory_by_normalized_name(
    name: str, subcategories: list[Subcategory]
) -> Subcategory | None:
    """Retorna a subcategoria cujo nome normalizado bate com `name`, ou None."""
    normalized = name.strip().casefold()
    return next(
        (sub for sub in subcategories if sub.normalized_name == normalized),
        None,
    )


def ensure_category_accepts_subcategories(category: Category) -> None:
    """A categoria "Outros" é um balde genérico e não possui subcategorias."""
    if category.is_other:
        raise DomainException("Categoria 'Outros' não possui subcategorias")


def ensure_subcategory_fits(
    subcategory: Subcategory, category_id: UUID | None, household_id: UUID
) -> None:
    """Garante que a subcategoria é do household e da categoria da transação."""
    if subcategory.household_id != household_id:
        raise ForbiddenError("Acesso negado a este recurso")
    if category_id is None or subcategory.category_id != category_id:
        raise DomainException("Subcategoria não pertence à categoria")


def subcategory_after_category_change(
    current_category_id: UUID | None,
    new_category_id: UUID | None,
    current_subcategory_id: UUID | None,
) -> UUID | None:
    """Ao trocar de categoria a subcategoria antiga deixa de valer e é zerada."""
    if new_category_id != current_category_id:
        return None
    return current_subcategory_id
