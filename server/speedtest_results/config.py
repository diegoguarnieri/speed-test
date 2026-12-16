"""Runtime settings, read from environment variables."""

import ipaddress
import os
from dataclasses import dataclass
from pathlib import Path

# The project folder: /opt/speed-test when installed, server/ in a checkout.
PROJECT_DIR = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    host: str = "127.0.0.1"
    port: int = 8082
    database_path: Path = PROJECT_DIR / "data" / "results.sqlite3"
    # Delete rows older than this many days on each insert. 0 keeps them indefinitely.
    retention_days: int = 0
    max_body_bytes: int = 16384

    @classmethod
    def from_env(cls, environ=os.environ):
        settings = cls(
            host=environ.get("SPEEDTEST_HOST", cls.host),
            port=int(environ.get("SPEEDTEST_PORT", cls.port)),
            database_path=Path(environ.get("SPEEDTEST_DB_PATH", cls.database_path)),
            retention_days=int(environ.get("SPEEDTEST_RETENTION_DAYS") or 0),
        )
        settings.validate()
        return settings

    def validate(self):
        # The service trusts X-Real-IP from Nginx, so it must never be reachable directly.
        if not ipaddress.ip_address(self.host).is_loopback:
            raise ValueError(f"SPEEDTEST_HOST must be a loopback address, got {self.host!r}")
        if not 0 < self.port < 65536:
            raise ValueError(f"SPEEDTEST_PORT out of range: {self.port}")
        if self.retention_days < 0:
            raise ValueError("SPEEDTEST_RETENTION_DAYS must be 0 or greater")
