"""Testes do cron_router: protegido apenas por CRON_SECRET."""
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.application.dtos.keepalive_dto import KeepaliveResponse
from api.infrastructure.http.cron_auth import get_cron_secret
from api.infrastructure.http.cron_dependencies import get_ping_keepalive
from api.infrastructure.http.cron_router import router as cron_router

SECRET = "a" * 32
PING = datetime(2026, 11, 29, 9, 0, tzinfo=timezone.utc)


class FakePingKeepalive:
    def __init__(self) -> None:
        self.calls = 0

    async def execute(self) -> KeepaliveResponse:
        self.calls += 1
        return KeepaliveResponse(status="ok", last_ping=PING)


def _client(secret: str = SECRET) -> tuple[TestClient, FakePingKeepalive]:
    fake = FakePingKeepalive()
    app = FastAPI()
    app.include_router(cron_router, prefix="/api/cron")
    app.dependency_overrides[get_cron_secret] = lambda: secret
    app.dependency_overrides[get_ping_keepalive] = lambda: fake
    return TestClient(app), fake


def test_without_header_returns_401_and_does_not_ping():
    client, fake = _client()

    response = client.get("/api/cron/keepalive")

    assert response.status_code == 401
    assert fake.calls == 0


def test_wrong_bearer_returns_401_and_does_not_ping():
    client, fake = _client()

    response = client.get(
        "/api/cron/keepalive", headers={"Authorization": "Bearer errado"}
    )

    assert response.status_code == 401
    assert fake.calls == 0


def test_correct_bearer_returns_200_and_pings_once():
    client, fake = _client()

    response = client.get(
        "/api/cron/keepalive", headers={"Authorization": f"Bearer {SECRET}"}
    )

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "last_ping": "2026-11-29T09:00:00Z"}
    assert fake.calls == 1


def test_empty_secret_is_fail_closed():
    client, fake = _client(secret="")

    response = client.get("/api/cron/keepalive", headers={"Authorization": "Bearer "})

    assert response.status_code == 401
    assert fake.calls == 0
