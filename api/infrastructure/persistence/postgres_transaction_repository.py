from datetime import date
from decimal import Decimal
from uuid import UUID

import asyncpg

from api.domain.entities.transaction import Transaction
from api.domain.value_objects.transaction_type import TransactionType


class PostgresTransactionRepository:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self._pool = pool

    async def list_by_card(
        self,
        card_id: UUID,
        date_from: date | None = None,
        date_to: date | None = None,
        category_id: UUID | None = None,
        is_scheduled: bool | None = None,
    ) -> list[Transaction]:
        query = "SELECT * FROM transactions WHERE card_id = $1"
        params: list = [card_id]
        param_index = 2

        if date_from is not None:
            query += f" AND date >= ${param_index}"
            params.append(date_from)
            param_index += 1

        if date_to is not None:
            query += f" AND date <= ${param_index}"
            params.append(date_to)
            param_index += 1

        if category_id is not None:
            query += f" AND category_id = ${param_index}"
            params.append(category_id)
            param_index += 1

        if is_scheduled is not None:
            query += f" AND is_scheduled = ${param_index}"
            params.append(is_scheduled)
            param_index += 1

        query += " ORDER BY date DESC, created_at DESC"

        async with self._pool.acquire() as conn:
            rows = await conn.fetch(query, *params)
        return [self._row_to_transaction(row) for row in rows]

    async def list_by_user(
        self,
        user_id: UUID,
        date_from: date | None = None,
        date_to: date | None = None,
        category_id: UUID | None = None,
        is_scheduled: bool | None = None,
    ) -> list[Transaction]:
        query = """
            SELECT t.* FROM transactions t
            JOIN cards c ON t.card_id = c.id
            WHERE c.user_id = $1
        """
        params: list = [user_id]
        param_index = 2

        if date_from is not None:
            query += f" AND t.date >= ${param_index}"
            params.append(date_from)
            param_index += 1

        if date_to is not None:
            query += f" AND t.date <= ${param_index}"
            params.append(date_to)
            param_index += 1

        if category_id is not None:
            query += f" AND t.category_id = ${param_index}"
            params.append(category_id)
            param_index += 1

        if is_scheduled is not None:
            query += f" AND t.is_scheduled = ${param_index}"
            params.append(is_scheduled)
            param_index += 1

        query += " ORDER BY t.date DESC, t.created_at DESC"

        async with self._pool.acquire() as conn:
            rows = await conn.fetch(query, *params)
        return [self._row_to_transaction(row) for row in rows]

    async def list_by_household(
        self,
        household_id: UUID,
        date_from: date | None = None,
        date_to: date | None = None,
        category_id: UUID | None = None,
        is_scheduled: bool | None = None,
    ) -> list[Transaction]:
        query = """
            SELECT t.* FROM transactions t
            JOIN cards c ON t.card_id = c.id
            WHERE c.household_id = $1
        """
        params: list = [household_id]
        param_index = 2

        if date_from is not None:
            query += f" AND t.date >= ${param_index}"
            params.append(date_from)
            param_index += 1

        if date_to is not None:
            query += f" AND t.date <= ${param_index}"
            params.append(date_to)
            param_index += 1

        if category_id is not None:
            query += f" AND t.category_id = ${param_index}"
            params.append(category_id)
            param_index += 1

        if is_scheduled is not None:
            query += f" AND t.is_scheduled = ${param_index}"
            params.append(is_scheduled)
            param_index += 1

        query += " ORDER BY t.date DESC, t.created_at DESC"

        async with self._pool.acquire() as conn:
            rows = await conn.fetch(query, *params)
        return [self._row_to_transaction(row) for row in rows]

    async def get_by_id(self, transaction_id: UUID) -> Transaction | None:
        async with self._pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT * FROM transactions WHERE id = $1",
                transaction_id,
            )
        if row is None:
            return None
        return self._row_to_transaction(row)

    async def list_by_ids(self, ids: list[UUID]) -> list[Transaction]:
        if not ids:
            return []
        async with self._pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT * FROM transactions
                WHERE id = ANY($1::uuid[])
                ORDER BY date DESC, created_at DESC
                """,
                ids,
            )
        return [self._row_to_transaction(row) for row in rows]

    async def list_by_installment_group(
        self, installment_group_id: UUID, from_date: date | None = None
    ) -> list[Transaction]:
        async with self._pool.acquire() as conn:
            if from_date is None:
                rows = await conn.fetch(
                    """
                    SELECT * FROM transactions
                    WHERE installment_group_id = $1
                    ORDER BY date ASC
                    """,
                    installment_group_id,
                )
            else:
                rows = await conn.fetch(
                    """
                    SELECT * FROM transactions
                    WHERE installment_group_id = $1 AND date >= $2
                    ORDER BY date ASC
                    """,
                    installment_group_id,
                    from_date,
                )
        return [self._row_to_transaction(row) for row in rows]

    async def list_by_recurring_id(
        self, recurring_transaction_id: UUID, from_date: date | None = None
    ) -> list[Transaction]:
        async with self._pool.acquire() as conn:
            if from_date is None:
                rows = await conn.fetch(
                    """
                    SELECT * FROM transactions
                    WHERE recurring_transaction_id = $1
                    ORDER BY date ASC
                    """,
                    recurring_transaction_id,
                )
            else:
                rows = await conn.fetch(
                    """
                    SELECT * FROM transactions
                    WHERE recurring_transaction_id = $1 AND date >= $2
                    ORDER BY date ASC
                    """,
                    recurring_transaction_id,
                    from_date,
                )
        return [self._row_to_transaction(row) for row in rows]

    async def create(self, transaction: Transaction) -> Transaction:
        async with self._pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                INSERT INTO transactions
                    (id, card_id, description, amount, type, category_id,
                     date, transaction_date, is_scheduled, scheduled_date, is_realized,
                     is_recurring, is_bill, recurring_transaction_id, installment_group_id,
                     notes, created_at, subcategory_id)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
                        $18)
                RETURNING *
                """,
                transaction.id,
                transaction.card_id,
                transaction.description,
                transaction.amount,
                transaction.type.value,
                transaction.category_id,
                transaction.date,
                transaction.transaction_date,
                transaction.is_scheduled,
                transaction.scheduled_date,
                transaction.is_realized,
                transaction.is_recurring,
                transaction.is_bill,
                transaction.recurring_transaction_id,
                transaction.installment_group_id,
                transaction.notes,
                transaction.created_at,
                transaction.subcategory_id,
            )
        return self._row_to_transaction(row)

    async def create_many(self, transactions: list[Transaction]) -> list[Transaction]:
        if not transactions:
            return []

        columns_per_row = 18
        values_sql_parts: list[str] = []
        params: list = []
        for i, tx in enumerate(transactions):
            base = i * columns_per_row
            placeholders = ", ".join(f"${base + j + 1}" for j in range(columns_per_row))
            values_sql_parts.append(f"({placeholders})")
            params.extend([
                tx.id,
                tx.card_id,
                tx.description,
                tx.amount,
                tx.type.value,
                tx.category_id,
                tx.date,
                tx.transaction_date,
                tx.is_scheduled,
                tx.scheduled_date,
                tx.is_realized,
                tx.is_recurring,
                tx.is_bill,
                tx.recurring_transaction_id,
                tx.installment_group_id,
                tx.notes,
                tx.created_at,
                tx.subcategory_id,
            ])

        query = f"""
            INSERT INTO transactions
                (id, card_id, description, amount, type, category_id,
                 date, transaction_date, is_scheduled, scheduled_date, is_realized,
                 is_recurring, is_bill, recurring_transaction_id, installment_group_id,
                 notes, created_at, subcategory_id)
            VALUES {", ".join(values_sql_parts)}
            RETURNING *
        """

        async with self._pool.acquire() as conn:
            rows = await conn.fetch(query, *params)
        return [self._row_to_transaction(row) for row in rows]

    async def update(self, transaction: Transaction) -> Transaction | None:
        async with self._pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                UPDATE transactions
                SET description = $2, amount = $3, type = $4, category_id = $5,
                    date = $6, transaction_date = $7, is_scheduled = $8, scheduled_date = $9,
                    is_realized = $10, notes = $11, is_recurring = $12,
                    is_bill = $13, recurring_transaction_id = $14,
                    installment_group_id = $15, subcategory_id = $16, card_id = $17
                WHERE id = $1
                RETURNING *
                """,
                transaction.id,
                transaction.description,
                transaction.amount,
                transaction.type.value,
                transaction.category_id,
                transaction.date,
                transaction.transaction_date,
                transaction.is_scheduled,
                transaction.scheduled_date,
                transaction.is_realized,
                transaction.notes,
                transaction.is_recurring,
                transaction.is_bill,
                transaction.recurring_transaction_id,
                transaction.installment_group_id,
                transaction.subcategory_id,
                transaction.card_id,
            )
        if row is None:
            return None
        return self._row_to_transaction(row)

    async def update_many(
        self, transactions: list[Transaction], household_id: UUID
    ) -> list[Transaction]:
        """Atualiza os campos editáveis de várias transações em um único
        UPDATE atômico via unnest (inclusive card_id, para a troca de meio de
        pagamento). Não toca em recurring_transaction_id, installment_group_id
        ou created_at — o vínculo com a série é imune por construção. Escopado ao household do chamador (defesa em
        profundidade além da checagem já feita no use case)."""
        if not transactions:
            return []

        ids: list[UUID] = []
        descriptions: list[str] = []
        amounts: list[Decimal] = []
        types: list[str] = []
        category_ids: list[UUID | None] = []
        subcategory_ids: list[UUID | None] = []
        dates: list[date] = []
        transaction_dates: list[date] = []
        is_scheduled_list: list[bool] = []
        scheduled_dates: list[date | None] = []
        is_realized_list: list[bool] = []
        is_recurring_list: list[bool] = []
        is_bill_list: list[bool] = []
        notes_list: list[str | None] = []
        card_ids: list[UUID] = []

        for tx in transactions:
            ids.append(tx.id)
            descriptions.append(tx.description)
            amounts.append(tx.amount)
            types.append(tx.type.value)
            category_ids.append(tx.category_id)
            subcategory_ids.append(tx.subcategory_id)
            dates.append(tx.date)
            transaction_dates.append(tx.transaction_date)
            is_scheduled_list.append(tx.is_scheduled)
            scheduled_dates.append(tx.scheduled_date)
            is_realized_list.append(tx.is_realized)
            is_recurring_list.append(tx.is_recurring)
            is_bill_list.append(tx.is_bill)
            notes_list.append(tx.notes)
            card_ids.append(tx.card_id)

        async with self._pool.acquire() as conn:
            rows = await conn.fetch(
                """
                UPDATE transactions AS t
                SET description = v.description, amount = v.amount, type = v.type,
                    category_id = v.category_id, date = v.date, transaction_date = v.transaction_date,
                    is_scheduled = v.is_scheduled, scheduled_date = v.scheduled_date,
                    is_realized = v.is_realized, is_recurring = v.is_recurring,
                    is_bill = v.is_bill, notes = v.notes, subcategory_id = v.subcategory_id,
                    card_id = v.card_id
                FROM unnest($1::uuid[], $2::text[], $3::numeric[], $4::text[], $5::uuid[],
                            $6::date[], $7::date[], $8::boolean[], $9::date[], $10::boolean[],
                            $11::boolean[], $12::boolean[], $13::text[], $14::uuid[],
                            $16::uuid[])
                     AS v(id, description, amount, type, category_id, date, transaction_date,
                          is_scheduled, scheduled_date, is_realized, is_recurring, is_bill, notes,
                          subcategory_id, card_id)
                WHERE t.id = v.id
                  AND t.card_id IN (SELECT id FROM cards WHERE household_id = $15)
                  AND v.card_id IN (SELECT id FROM cards WHERE household_id = $15)
                RETURNING t.*
                """,
                ids,
                descriptions,
                amounts,
                types,
                category_ids,
                dates,
                transaction_dates,
                is_scheduled_list,
                scheduled_dates,
                is_realized_list,
                is_recurring_list,
                is_bill_list,
                notes_list,
                subcategory_ids,
                household_id,
                card_ids,
            )
        return [self._row_to_transaction(row) for row in rows]

    async def set_realized(
        self, ids: list[UUID], is_realized: bool, household_id: UUID
    ) -> list[Transaction]:
        """Altera somente is_realized; agendamento e recorrência ficam intactos."""
        if not ids:
            return []
        async with self._pool.acquire() as conn:
            rows = await conn.fetch(
                """
                UPDATE transactions
                SET is_realized = $2
                WHERE id = ANY($1::uuid[])
                  AND card_id IN (SELECT id FROM cards WHERE household_id = $3)
                RETURNING *
                """,
                ids,
                is_realized,
                household_id,
            )
        return [self._row_to_transaction(row) for row in rows]

    async def delete_by_recurring_id(
        self,
        recurring_transaction_id: UUID,
        from_date: date | None = None,
        *,
        household_id: UUID,
    ) -> int:
        async with self._pool.acquire() as conn:
            if from_date is None:
                status = await conn.execute(
                    """
                    DELETE FROM transactions
                    WHERE recurring_transaction_id = $1
                      AND card_id IN (SELECT id FROM cards WHERE household_id = $2)
                    """,
                    recurring_transaction_id,
                    household_id,
                )
            else:
                status = await conn.execute(
                    """
                    DELETE FROM transactions
                    WHERE recurring_transaction_id = $1 AND date >= $2
                      AND card_id IN (SELECT id FROM cards WHERE household_id = $3)
                    """,
                    recurring_transaction_id,
                    from_date,
                    household_id,
                )
        return int(status.split()[-1])

    async def delete_installment_group(
        self, card_id: UUID, base_description: str, from_date: date | None = None
    ) -> int:
        async with self._pool.acquire() as conn:
            if from_date is None:
                status = await conn.execute(
                    r"""
                    DELETE FROM transactions
                    WHERE card_id = $1
                      AND description ~ '\(\d+/\d+\)$'
                      AND btrim(regexp_replace(description, '\s*\(\d+/\d+\)$', '')) = $2
                    """,
                    card_id,
                    base_description,
                )
            else:
                status = await conn.execute(
                    r"""
                    DELETE FROM transactions
                    WHERE card_id = $1
                      AND description ~ '\(\d+/\d+\)$'
                      AND btrim(regexp_replace(description, '\s*\(\d+/\d+\)$', '')) = $2
                      AND date >= $3
                    """,
                    card_id,
                    base_description,
                    from_date,
                )
        return int(status.split()[-1])

    async def delete_installment_group_by_id(
        self,
        installment_group_id: UUID,
        from_date: date | None = None,
        *,
        household_id: UUID,
    ) -> int:
        async with self._pool.acquire() as conn:
            if from_date is None:
                status = await conn.execute(
                    """
                    DELETE FROM transactions
                    WHERE installment_group_id = $1
                      AND card_id IN (SELECT id FROM cards WHERE household_id = $2)
                    """,
                    installment_group_id,
                    household_id,
                )
            else:
                status = await conn.execute(
                    """
                    DELETE FROM transactions
                    WHERE installment_group_id = $1 AND date >= $2
                      AND card_id IN (SELECT id FROM cards WHERE household_id = $3)
                    """,
                    installment_group_id,
                    from_date,
                    household_id,
                )
        return int(status.split()[-1])

    async def delete(self, transaction_id: UUID) -> None:
        async with self._pool.acquire() as conn:
            await conn.execute(
                "DELETE FROM transactions WHERE id = $1",
                transaction_id,
            )

    async def delete_many(self, ids: list[UUID], household_id: UUID) -> int:
        """Apaga exatamente os ids informados, sem expandir para a série."""
        if not ids:
            return 0
        async with self._pool.acquire() as conn:
            status = await conn.execute(
                """
                DELETE FROM transactions
                WHERE id = ANY($1::uuid[])
                  AND card_id IN (SELECT id FROM cards WHERE household_id = $2)
                """,
                ids,
                household_id,
            )
        return int(status.split()[-1])

    async def get_balance(self, card_id: UUID) -> dict:
        async with self._pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT
                    COALESCE(SUM(amount) FILTER (WHERE type = 'INCOME' AND is_realized = TRUE), 0) AS total_income,
                    COALESCE(SUM(amount) FILTER (WHERE type = 'EXPENSE' AND is_realized = TRUE), 0) AS total_expenses,
                    COALESCE(SUM(amount) FILTER (WHERE type = 'EXPENSE' AND is_scheduled = TRUE AND is_realized = FALSE), 0) AS scheduled_expenses
                FROM transactions
                WHERE card_id = $1
                """,
                card_id,
            )

        total_income = Decimal(str(row["total_income"]))
        total_expenses = Decimal(str(row["total_expenses"]))
        scheduled_expenses = Decimal(str(row["scheduled_expenses"]))

        return {
            "total_income": total_income,
            "total_expenses": total_expenses,
            "scheduled_expenses": scheduled_expenses,
            "available_balance": total_income - total_expenses - scheduled_expenses,
        }

    def _row_to_transaction(self, record: asyncpg.Record) -> Transaction:
        return Transaction(
            id=record["id"],
            card_id=record["card_id"],
            description=record["description"],
            amount=record["amount"],
            type=TransactionType(record["type"]),
            category_id=record["category_id"],
            subcategory_id=record["subcategory_id"],
            date=record["date"],
            transaction_date=record["transaction_date"],
            is_scheduled=record["is_scheduled"],
            scheduled_date=record["scheduled_date"],
            is_realized=record["is_realized"],
            is_recurring=record["is_recurring"],
            is_bill=record["is_bill"],
            recurring_transaction_id=record["recurring_transaction_id"],
            installment_group_id=record["installment_group_id"],
            notes=record["notes"],
            created_at=record["created_at"],
        )
