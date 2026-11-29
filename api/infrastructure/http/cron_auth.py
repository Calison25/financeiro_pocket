import hmac

from fastapi import Depends, Header, HTTPException

from api.infrastructure.config.settings import settings


def get_cron_secret() -> str:
    return settings.cron_secret


def verify_cron_secret(
    authorization: str | None = Header(default=None),
    secret: str = Depends(get_cron_secret),
) -> None:
    expected = f"Bearer {secret}"
    if not secret or not hmac.compare_digest(
        (authorization or "").encode(), expected.encode()
    ):
        raise HTTPException(status_code=401, detail="Não autorizado")
