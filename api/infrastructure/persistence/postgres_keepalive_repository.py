from datetime import datetime

import asyncpg

_TOUCH_QUERY = """
INSERT INTO keepalive (id, last_ping) VALUES (1, now())
ON CONFLICT (id) DO UPDATE SET last_ping = EXCLUDED.last_ping
RETURNING last_ping
"""


class PostgresKeepaliveRepository:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self._pool = pool

    async def touch(self) -> datetime:
        async with self._pool.acquire() as conn:
            return await conn.fetchval(_TOUCH_QUERY)
