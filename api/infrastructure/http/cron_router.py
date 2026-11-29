from fastapi import APIRouter, Depends

from api.application.dtos.keepalive_dto import KeepaliveResponse
from api.application.use_cases.keepalive_use_case import PingKeepaliveUseCase
from api.infrastructure.http.cron_auth import verify_cron_secret
from api.infrastructure.http.cron_dependencies import get_ping_keepalive

router = APIRouter()


@router.get(
    "/keepalive",
    response_model=KeepaliveResponse,
    dependencies=[Depends(verify_cron_secret)],
)
async def keepalive(
    use_case: PingKeepaliveUseCase = Depends(get_ping_keepalive),
) -> KeepaliveResponse:
    return await use_case.execute()
