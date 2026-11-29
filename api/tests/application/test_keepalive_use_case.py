"""Testes unitários para PingKeepaliveUseCase."""
import asyncio
from datetime import datetime, timezone

from api.application.use_cases.keepalive_use_case import PingKeepaliveUseCase


class FakeKeepaliveRepository:
    def __init__(self, timestamp: datetime) -> None:
        self._timestamp = timestamp
        self.touch_calls = 0

    async def touch(self) -> datetime:
        self.touch_calls += 1
        return self._timestamp


def test_execute_returns_ok_with_repository_timestamp_and_touches_once():
    ping = datetime(2026, 11, 29, 9, 0, tzinfo=timezone.utc)
    repo = FakeKeepaliveRepository(ping)

    response = asyncio.run(PingKeepaliveUseCase(repo).execute())

    assert response.status == "ok"
    assert response.last_ping == ping
    assert repo.touch_calls == 1
