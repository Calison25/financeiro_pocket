from datetime import UTC, datetime
from uuid import UUID, uuid4

from api.application.dtos.subcategory_dto import SubcategoryCreate, SubcategoryResponse
from api.domain.entities.category import Category
from api.domain.entities.subcategory import (
    Subcategory,
    ensure_category_accepts_subcategories,
    find_subcategory_by_normalized_name,
)
from api.domain.exceptions import ConflictError, ForbiddenError, NotFoundError
from api.domain.repositories.category_repository import CategoryRepository
from api.domain.repositories.subcategory_repository import SubcategoryRepository


async def _load_visible_category(
    category_repo: CategoryRepository, category_id: UUID, household_id: UUID
) -> Category:
    category = await category_repo.get_by_id(category_id)
    if category is None:
        raise NotFoundError("Category", str(category_id))
    if not category.is_visible_to(household_id):
        raise ForbiddenError("Acesso negado a este recurso")
    return category


def _to_response(subcategory: Subcategory) -> SubcategoryResponse:
    return SubcategoryResponse.model_validate(subcategory, from_attributes=True)


class ListSubcategoriesUseCase:
    def __init__(
        self,
        category_repo: CategoryRepository,
        subcategory_repo: SubcategoryRepository,
    ):
        self._category_repo = category_repo
        self._subcategory_repo = subcategory_repo

    async def execute(
        self, category_id: UUID, household_id: UUID
    ) -> list[SubcategoryResponse]:
        await _load_visible_category(self._category_repo, category_id, household_id)
        subcategories = await self._subcategory_repo.list_by_category(
            category_id, household_id
        )
        ordered = sorted(subcategories, key=lambda s: s.normalized_name)
        return [_to_response(s) for s in ordered]


class CreateSubcategoryUseCase:
    def __init__(
        self,
        category_repo: CategoryRepository,
        subcategory_repo: SubcategoryRepository,
    ):
        self._category_repo = category_repo
        self._subcategory_repo = subcategory_repo

    async def execute(
        self, category_id: UUID, data: SubcategoryCreate, household_id: UUID
    ) -> SubcategoryResponse:
        category = await _load_visible_category(
            self._category_repo, category_id, household_id
        )
        ensure_category_accepts_subcategories(category)
        await self._ensure_name_is_unique(data.name, category_id, household_id)

        subcategory = Subcategory(
            id=uuid4(),
            category_id=category_id,
            household_id=household_id,
            name=data.name,
            created_at=datetime.now(UTC),
        )
        created = await self._subcategory_repo.create(subcategory)
        return _to_response(created)

    async def _ensure_name_is_unique(
        self, name: str, category_id: UUID, household_id: UUID
    ) -> None:
        siblings = await self._subcategory_repo.list_by_category(
            category_id, household_id
        )
        if find_subcategory_by_normalized_name(name, siblings) is not None:
            raise ConflictError(f"Subcategoria '{name}' já existe")
