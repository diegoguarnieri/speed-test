"""SQLite access and schema migrations.

The schema version lives in PRAGMA user_version. Each migration is idempotent so
databases created by earlier releases (which had no version) upgrade cleanly.
"""

import sqlite3
from contextlib import closing, contextmanager
from datetime import datetime, timedelta, timezone

RESULTS_TABLE_V1 = """
    CREATE TABLE test_results (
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
        download_threads INTEGER NOT NULL CHECK (download_threads BETWEEN 1 AND 6),
        upload_threads INTEGER NOT NULL CHECK (upload_threads BETWEEN 1 AND 6)
    )
"""
V1_COLUMNS = (
    "id, created_at, download_mbps, upload_mbps, latency_ms, jitter_ms, "
    "downloaded_bytes, uploaded_bytes, download_seconds, upload_seconds, "
    "extended, device_type, download_threads, upload_threads"
)
CLIENT_COLUMNS = ("client_ip", "user_agent", "accept_language", "client_info")
# Fields the open results page may show. Never add client_ip, user_agent,
# accept_language or the raw client_info here.
PUBLIC_RESULT_SQL = """
    SELECT id, created_at, download_mbps, upload_mbps, latency_ms, jitter_ms,
        device_type, extended, json_extract(client_info, '$.platform') AS platform
    FROM test_results
"""
INSERT_COLUMNS = (
    "created_at", "download_mbps", "upload_mbps", "latency_ms", "jitter_ms",
    "downloaded_bytes", "uploaded_bytes", "download_seconds", "upload_seconds",
    "extended", "device_type", "download_threads", "upload_threads",
) + CLIENT_COLUMNS


def _columns(connection):
    return {row[1] for row in connection.execute("PRAGMA table_info(test_results)")}


def _migrate_1_results_table(connection):
    """Create the results table, or bring a pre-versioning table up to v1."""
    row = connection.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'test_results'"
    ).fetchone()
    if row is None:
        connection.execute(RESULTS_TABLE_V1)
    elif "upload_threads BETWEEN 1 AND 4" in (row[0] or ""):
        # The earliest release capped upload streams at 4; rebuild to widen the check.
        download_threads = "download_threads" if "download_threads" in _columns(connection) else "1"
        connection.execute("DROP INDEX IF EXISTS test_results_created_at")
        connection.execute("ALTER TABLE test_results RENAME TO test_results_old")
        connection.execute(RESULTS_TABLE_V1)
        connection.execute(
            f"INSERT INTO test_results ({V1_COLUMNS}) "
            f"SELECT {V1_COLUMNS.replace('download_threads', download_threads)} FROM test_results_old"
        )
        connection.execute("DROP TABLE test_results_old")
    elif "download_threads" not in _columns(connection):
        connection.execute(
            "ALTER TABLE test_results ADD COLUMN download_threads INTEGER NOT NULL DEFAULT 1"
        )
    connection.execute(
        "CREATE INDEX IF NOT EXISTS test_results_created_at ON test_results (created_at DESC)"
    )


def _migrate_2_client_columns(connection):
    """Add client IP, request headers and browser details."""
    existing = _columns(connection)
    for name in CLIENT_COLUMNS:
        if name not in existing:
            connection.execute(f"ALTER TABLE test_results ADD COLUMN {name} TEXT")
    connection.execute(
        "CREATE INDEX IF NOT EXISTS test_results_client_ip ON test_results (client_ip)"
    )


MIGRATIONS = (_migrate_1_results_table, _migrate_2_client_columns)
SCHEMA_VERSION = len(MIGRATIONS)


class Database:
    def __init__(self, path):
        self.path = path

    def connect(self):
        connection = sqlite3.connect(self.path, timeout=5, isolation_level=None)
        connection.execute("PRAGMA busy_timeout = 5000")
        connection.execute("PRAGMA foreign_keys = ON")
        return connection

    @contextmanager
    def transaction(self):
        """A connection inside BEGIN IMMEDIATE ... COMMIT, closed afterwards."""
        with closing(self.connect()) as connection:
            connection.execute("BEGIN IMMEDIATE")
            try:
                yield connection
            except BaseException:
                connection.execute("ROLLBACK")
                raise
            connection.execute("COMMIT")

    def migrate(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as connection:
            connection.execute("PRAGMA journal_mode = WAL")
        with self.transaction() as connection:
            version = connection.execute("PRAGMA user_version").fetchone()[0]
            if version > SCHEMA_VERSION:
                raise RuntimeError(
                    f"Database schema v{version} is newer than this service (v{SCHEMA_VERSION})"
                )
            for migration in MIGRATIONS[version:]:
                migration(connection)
            connection.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")

    def insert_result(self, record, retention_days=0):
        """Insert a validated record and apply retention. Returns the new row id."""
        placeholders = ", ".join("?" for _ in INSERT_COLUMNS)
        with self.transaction() as connection:
            cursor = connection.execute(
                f"INSERT INTO test_results ({', '.join(INSERT_COLUMNS)}) VALUES ({placeholders})",
                [record[name] for name in INSERT_COLUMNS],
            )
            if retention_days > 0:
                cutoff = datetime.now(timezone.utc) - timedelta(days=retention_days)
                connection.execute(
                    "DELETE FROM test_results WHERE created_at < ?",
                    (cutoff.isoformat(timespec="seconds"),),
                )
            return cursor.lastrowid

    def list_results(self, limit, before=None):
        """Newest public result fields, optionally older than result id `before`."""
        sql = PUBLIC_RESULT_SQL
        params = []
        if before is not None:
            sql += " WHERE id < ?"
            params.append(before)
        sql += " ORDER BY id DESC LIMIT ?"
        params.append(limit)
        with closing(self.connect()) as connection:
            connection.row_factory = sqlite3.Row
            rows = connection.execute(sql, params).fetchall()
        return [{**dict(row), "extended": bool(row["extended"])} for row in rows]
