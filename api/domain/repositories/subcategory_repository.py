from typing import Protocol
from uuid import UUID

from api.domain.entities.subcategory import Subcategory


class SubcategoryRepository(Protocol):
    async def list_by_category(
        self, category_id: UUID, household_id: UUID
    ) -> list[Subcategory]: ...

    async def get_by_id(self, subcategory_id: UUID) -> Subcategory | None: ...

    async def create(self, subcategory: Subcategory) -> Subcategory: ...
