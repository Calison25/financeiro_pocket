from api.application.dtos.keepalive_dto import KeepaliveResponse
from api.domain.repositories.keepalive_repository import KeepaliveRepository


class PingKeepaliveUseCase:
    def __init__(self, repo: KeepaliveRepository) -> None:
        self._repo = repo

    async def execute(self) -> KeepaliveResponse:
        last_ping = await self._repo.touch()
        return KeepaliveResponse(status="ok", last_ping=last_ping)
