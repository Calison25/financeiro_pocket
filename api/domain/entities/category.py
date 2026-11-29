from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

OTHER_CATEGORY_NAME = "outros"


class Category(BaseModel):
    id: UUID
    name: str
    icon: str | None = None
    color: str
    is_default: bool = True
    user_id: UUID | None = None
    household_id: UUID | None = None
    created_at: datetime = Field(default_factory=datetime.now)

    @property
    def normalized_name(self) -> str:
        return self.name.strip().casefold()

    @property
    def is_other(self) -> bool:
        return self.normalized_name == OTHER_CATEGORY_NAME

    def is_visible_to(self, household_id: UUID) -> bool:
        return self.is_default or self.household_id == household_id


def find_by_normalized_name(
    name: str, categories: list[Category]
) -> Category | None:
    """Retorna a categoria cujo nome normalizado (strip + casefold) bate com
    `name`, ou None se nenhuma corresponder. Usado para checagem de
    unicidade e para reuso (get-or-create) de categorias por nome."""
    normalized = name.strip().casefold()
    return next(
        (category for category in categories if category.normalized_name == normalized),
        None,
    )
