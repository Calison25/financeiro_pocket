from fastapi import Request

from api.application.use_cases.keepalive_use_case import PingKeepaliveUseCase
from api.infrastructure.persistence.postgres_keepalive_repository import (
    PostgresKeepaliveRepository,
)


def get_ping_keepalive(request: Request) -> PingKeepaliveUseCase:
    return PingKeepaliveUseCase(PostgresKeepaliveRepository(request.app.state.db_pool))
