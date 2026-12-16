"""Run the results service: python3 -m speedtest_results"""

import signal
import sys
import threading

from .api import create_server
from .config import Settings
from .database import Database


def main():
    settings = Settings.from_env()
    database = Database(settings.database_path)
    database.migrate()
    server = create_server(settings, database)
    # systemd stops the service with SIGTERM; shut down cleanly instead of being killed.
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=server.shutdown).start())
    print(f"Listening on {settings.host}:{settings.port}, database {settings.database_path}", file=sys.stderr)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
