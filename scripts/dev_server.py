#!/usr/bin/env python3
"""Local development server: serves public/ and stands in for the Nginx routes.

    python3 scripts/dev_server.py [--port 8000]

- /upload discards the request body and returns 200, like the Nginx sink.
- POST /api/results stores results through the real service code in a local database
  (./data/results.sqlite3), with X-Real-IP set from the connecting address.
- GET /api/results lists the newest results, as the service does.
- public/speedtest.bin is generated on first run (git-ignored), as in production.

This is for development only; production uses Nginx and systemd (see README.md).
"""

import argparse
import json
import os
import sqlite3
import sys
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
DATA = ROOT / "data"
TEST_FILE = PUBLIC / "speedtest.bin"
TEST_FILE_BYTES = 8 * 1024 * 1024

sys.path.insert(0, str(ROOT / "server"))
from speedtest_results.api import list_results  # noqa: E402
from speedtest_results.database import Database  # noqa: E402
from speedtest_results.validation import ValidationError, build_record  # noqa: E402


class DevHandler(SimpleHTTPRequestHandler):
    database = None

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        remaining = length
        chunks = []
        while remaining > 0:
            chunk = self.rfile.read(min(remaining, 1 << 20))
            if not chunk:
                break
            remaining -= len(chunk)
            chunks.append(chunk)
        return b"".join(chunks)

    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path == "/api/results":
            self.send_json(*list_results(self.database, query))
        else:
            super().do_GET()

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        body = self.read_body()
        if path == "/upload":
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Length", "0")
            self.end_headers()
        elif path == "/api/results":
            headers = {**self.headers, "X-Real-IP": self.client_address[0]}
            try:
                record = build_record(json.loads(body), headers)
                self.send_json(HTTPStatus.CREATED, {"id": self.database.insert_result(record)})
            except (ValidationError, ValueError) as error:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "invalid_result", "field": str(error)})
            except sqlite3.Error:
                self.send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"error": "database_unavailable"})
        else:
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    DATA.mkdir(exist_ok=True)
    if not TEST_FILE.exists() or TEST_FILE.stat().st_size != TEST_FILE_BYTES:
        TEST_FILE.write_bytes(os.urandom(TEST_FILE_BYTES))
    database = Database(DATA / "results.sqlite3")
    database.migrate()

    handler = partial(type("Handler", (DevHandler,), {"database": database}), directory=str(PUBLIC))
    server = ThreadingHTTPServer((args.host, args.port), handler)
    print(f"Serving {PUBLIC} at http://{args.host}:{args.port}/ (results in {DATA / 'results.sqlite3'})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
