from datetime import datetime
from typing import Protocol


class KeepaliveRepository(Protocol):
    async def touch(self) -> datetime: ...
