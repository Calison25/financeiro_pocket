"""Fake em memória de SubcategoryRepository compartilhado pelos testes."""
from datetime import datetime, timezone
from uuid import UUID, uuid4

from api.domain.entities.subcategory import Subcategory


def make_subcategory(category_id: UUID, household_id: UUID, **kwargs) -> Subcategory:
    defaults = dict(
        id=uuid4(),
        category_id=category_id,
        household_id=household_id,
        name="Mercado",
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    defaults.update(kwargs)
    return Subcategory(**defaults)


class FakeSubcategoryRepo:
    def __init__(self, subcategories: list[Subcategory] | None = None):
        self._by_id: dict[UUID, Subcategory] = {
            s.id: s for s in (subcategories or [])
        }
        self.created: list[Subcategory] = []

    async def list_by_category(
        self, category_id: UUID, household_id: UUID
    ) -> list[Subcategory]:
        return [
            s
            for s in self._by_id.values()
            if s.category_id == category_id and s.household_id == household_id
        ]

    async def get_by_id(self, subcategory_id: UUID) -> Subcategory | None:
        return self._by_id.get(subcategory_id)

    async def create(self, subcategory: Subcategory) -> Subcategory:
        self.created.append(subcategory)
        self._by_id[subcategory.id] = subcategory
        return subcategory
