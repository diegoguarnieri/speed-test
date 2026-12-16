"""HTTP handler for /results, proxied by Nginx from /api/results.

- POST /results saves a test result.
- GET /results lists the newest results with public fields only.
- GET /health reports that the service is up (not proxied publicly).
"""

import json
import sqlite3
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from .validation import ValidationError, build_record, parse_list_query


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
        url = urlsplit(self.path)
        if url.path == "/health":
            self.respond(HTTPStatus.OK, {"status": "ok"})
        elif url.path == "/results":
            status, payload = list_results(self.database, url.query)
            self.respond(status, payload)
        else:
            self.respond(HTTPStatus.NOT_FOUND, {"error": "not_found"})

    def log_message(self, _format, *_args):
        # Client details go to SQLite only; keep the service journal free of request logs.
        return


def list_results(database, query):
    """Shared by this service and the dev server. Returns (status, payload)."""
    try:
        limit, before = parse_list_query(query)
        results = database.list_results(limit, before)
    except ValidationError as error:
        return HTTPStatus.BAD_REQUEST, {"error": "invalid_query", "field": str(error)}
    except sqlite3.Error:
        return HTTPStatus.SERVICE_UNAVAILABLE, {"error": "database_unavailable"}
    # A full page may have older rows; the client passes this id back as ?before=.
    next_before = results[-1]["id"] if len(results) == limit else None
    return HTTPStatus.OK, {"results": results, "next_before": next_before}


def create_server(settings, database):
    handler = type("BoundResultsHandler", (ResultsHandler,), {"settings": settings, "database": database})
    server = ThreadingHTTPServer((settings.host, settings.port), handler)
    server.daemon_threads = True
    return server
