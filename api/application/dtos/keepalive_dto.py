from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class KeepaliveResponse(BaseModel):
    status: Literal["ok"]
    last_ping: datetime
