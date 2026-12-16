"""HTTP handler for POST /results, proxied by Nginx from /api/results."""

import json
import sqlite3
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .validation import ValidationError, build_record


class ResultsHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "speedtest-results"
    sys_version = ""

    # Set by create_server().
    database = None
    settings = None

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
        if not 0 <= length <= self.settings.max_body_bytes:
            self.respond(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "invalid_body_size"})
            return

        try:
            record = build_record(json.loads(self.rfile.read(length)), self.headers)
            result_id = self.database.insert_result(record, self.settings.retention_days)
        except (ValidationError, json.JSONDecodeError, UnicodeDecodeError) as error:
            field = str(error) if isinstance(error, ValidationError) else "body"
            self.respond(HTTPStatus.BAD_REQUEST, {"error": "invalid_result", "field": field})
            return
        except sqlite3.Error:
            self.respond(HTTPStatus.SERVICE_UNAVAILABLE, {"error": "database_unavailable"})
            return
        self.respond(HTTPStatus.CREATED, {"id": result_id})

    def do_GET(self):
        if self.path == "/health":
            self.respond(HTTPStatus.OK, {"status": "ok"})
        else:
            self.respond(HTTPStatus.NOT_FOUND, {"error": "not_found"})

    def log_message(self, _format, *_args):
        # Client details go to SQLite only; keep the service journal free of request logs.
        return


def create_server(settings, database):
    handler = type("BoundResultsHandler", (ResultsHandler,), {"settings": settings, "database": database})
    server = ThreadingHTTPServer((settings.host, settings.port), handler)
    server.daemon_threads = True
    return server
