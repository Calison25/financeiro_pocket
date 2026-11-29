from uuid import UUID

import asyncpg

from api.domain.entities.subcategory import Subcategory


class PostgresSubcategoryRepository:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self._pool = pool

    @staticmethod
    def _row_to_subcategory(record: asyncpg.Record) -> Subcategory:
        return Subcategory(**dict(record))

    async def list_by_category(
        self, category_id: UUID, household_id: UUID
    ) -> list[Subcategory]:
        async with self._pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT * FROM subcategories
                WHERE category_id = $1 AND household_id = $2
                ORDER BY lower(btrim(name))
                """,
                category_id,
                household_id,
            )
        return [self._row_to_subcategory(row) for row in rows]

    async def get_by_id(self, subcategory_id: UUID) -> Subcategory | None:
        async with self._pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT * FROM subcategories WHERE id = $1", subcategory_id
            )
        if row is None:
            return None
        return self._row_to_subcategory(row)

    async def create(self, subcategory: Subcategory) -> Subcategory:
        async with self._pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                INSERT INTO subcategories (id, category_id, household_id, name, created_at)
                VALUES ($1, $2, $3, $4, $5)
                RETURNING *
                """,
                subcategory.id,
                subcategory.category_id,
                subcategory.household_id,
                subcategory.name,
                subcategory.created_at,
            )
        return self._row_to_subcategory(row)
