#!/usr/bin/env python3
"""Store anonymous speed-test measurements in a local SQLite database."""

import json
import math
import os
import sqlite3
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


HOST = "127.0.0.1"
PORT = 8082
MAX_BODY_BYTES = 4096
DATABASE_PATH = Path(os.environ.get("SPEEDTEST_DB_PATH", "/var/lib/speed-test/results.sqlite3"))


def open_database():
    connection = sqlite3.connect(DATABASE_PATH, timeout=5)
    connection.execute("PRAGMA busy_timeout = 5000")
    return connection


def initialize_database():
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open_database() as connection:
        connection.execute("PRAGMA journal_mode = WAL")
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS test_results (
                id INTEGER PRIMARY KEY,
                created_at TEXT NOT NULL,
                download_mbps REAL NOT NULL,
                upload_mbps REAL NOT NULL,
                latency_ms REAL,
                jitter_ms REAL,
                downloaded_bytes INTEGER NOT NULL,
                uploaded_bytes INTEGER NOT NULL,
                download_seconds REAL NOT NULL,
                upload_seconds REAL NOT NULL,
                extended INTEGER NOT NULL CHECK (extended IN (0, 1)),
                device_type TEXT NOT NULL CHECK (device_type IN ('mobile', 'desktop')),
                upload_threads INTEGER NOT NULL CHECK (upload_threads BETWEEN 1 AND 4)
            );
            CREATE INDEX IF NOT EXISTS test_results_created_at
                ON test_results (created_at DESC);
            """
        )


def number(data, name, maximum, nullable=False, integer=False):
    value = data.get(name)
    if value is None and nullable:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(name)
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError(name)
    if value < 0 or value > maximum:
        raise ValueError(name)
    if integer and not isinstance(value, int):
        raise ValueError(name)
    return value


def validate_result(data):
    if not isinstance(data, dict):
        raise ValueError("body")

    device_type = data.get("device_type")
    if device_type not in ("mobile", "desktop"):
        raise ValueError("device_type")

    extended = data.get("extended")
    if not isinstance(extended, bool):
        raise ValueError("extended")

    upload_threads = number(data, "upload_threads", 4, integer=True)
    if upload_threads < 1:
        raise ValueError("upload_threads")

    return (
        datetime.now(timezone.utc).isoformat(timespec="seconds"),
        number(data, "download_mbps", 1_000_000),
        number(data, "upload_mbps", 1_000_000),
        number(data, "latency_ms", 600_000, nullable=True),
        number(data, "jitter_ms", 600_000, nullable=True),
        number(data, "downloaded_bytes", 1_000_000_000_000, integer=True),
        number(data, "uploaded_bytes", 1_000_000_000_000, integer=True),
        number(data, "download_seconds", 600),
        number(data, "upload_seconds", 600),
        int(extended),
        device_type,
        upload_threads,
    )


class ResultsHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def respond(self, status, payload):
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/results":
            self.respond(HTTPStatus.NOT_FOUND, {"error": "not_found"})
            return

        if self.headers.get_content_type() != "application/json":
            self.respond(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, {"error": "json_required"})
            return

        try:
            length = int(self.headers.get("Content-Length", "-1"))
        except ValueError:
            length = -1
        if length < 0 or length > MAX_BODY_BYTES:
            self.respond(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "invalid_body_size"})
            return

        try:
            data = json.loads(self.rfile.read(length))
            values = validate_result(data)
            with open_database() as connection:
                cursor = connection.execute(
                    """
                    INSERT INTO test_results (
                        created_at, download_mbps, upload_mbps, latency_ms, jitter_ms,
                        downloaded_bytes, uploaded_bytes, download_seconds, upload_seconds,
                        extended, device_type, upload_threads
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    values,
                )
                result_id = cursor.lastrowid
        except (ValueError, TypeError, json.JSONDecodeError):
            self.respond(HTTPStatus.BAD_REQUEST, {"error": "invalid_result"})
            return
        except sqlite3.Error:
            self.respond(HTTPStatus.SERVICE_UNAVAILABLE, {"error": "database_unavailable"})
            return

        self.respond(HTTPStatus.CREATED, {"id": result_id})

    def log_message(self, _format, *_args):
        # Results collection intentionally writes no access log or client metadata.
        return


if __name__ == "__main__":
    initialize_database()
    ThreadingHTTPServer((HOST, PORT), ResultsHandler).serve_forever()
