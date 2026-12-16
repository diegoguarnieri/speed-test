import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path

from speedtest_results.database import SCHEMA_VERSION, Database
from speedtest_results.validation import build_record

from .helpers import result

LEGACY_SCHEMA = """
    CREATE TABLE test_results (
        id INTEGER PRIMARY KEY, created_at TEXT NOT NULL,
        download_mbps REAL NOT NULL, upload_mbps REAL NOT NULL, latency_ms REAL, jitter_ms REAL,
        downloaded_bytes INTEGER NOT NULL, uploaded_bytes INTEGER NOT NULL,
        download_seconds REAL NOT NULL, upload_seconds REAL NOT NULL,
        extended INTEGER NOT NULL CHECK (extended IN (0, 1)),
        device_type TEXT NOT NULL CHECK (device_type IN ('mobile', 'desktop')),
        upload_threads INTEGER NOT NULL CHECK (upload_threads BETWEEN 1 AND 4)
    )
"""


class DatabaseTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "results.sqlite3"
        self.database = Database(self.path)

    def tearDown(self):
        self.tmp.cleanup()

    def query(self, sql):
        with closing(sqlite3.connect(self.path)) as connection:
            return connection.execute(sql).fetchall()

    def test_new_database_is_created_at_current_version(self):
        self.database.migrate()
        self.assertEqual(self.query("PRAGMA user_version")[0][0], SCHEMA_VERSION)
        self.database.migrate()  # idempotent

    def test_upgrades_earliest_unversioned_schema(self):
        with closing(sqlite3.connect(self.path)) as connection:
            connection.execute(LEGACY_SCHEMA)
            connection.execute(
                "INSERT INTO test_results VALUES (7, '2026-01-01T00:00:00+00:00', 1, 1, NULL, NULL,"
                " 1, 1, 1, 1, 0, 'desktop', 4)"
            )
            connection.commit()
        self.database.migrate()
        rows = self.query("SELECT id, download_threads, upload_threads, client_ip FROM test_results")
        self.assertEqual(rows, [(7, 1, 4, None)])
        self.database.insert_result(build_record(result(upload_threads=6), {}))

    def test_insert_and_retention(self):
        self.database.migrate()
        old = build_record(result(), {}, now=datetime.now(timezone.utc) - timedelta(days=40))
        self.database.insert_result(old)
        new_id = self.database.insert_result(build_record(result(), {"X-Real-IP": "10.0.0.1"}), retention_days=30)
        self.assertEqual(self.query("SELECT id, client_ip FROM test_results"), [(new_id, "10.0.0.1")])

    def test_list_results_is_newest_first_and_public_only(self):
        self.database.migrate()
        headers = {"X-Real-IP": "10.0.0.1", "User-Agent": "UA", "Accept-Language": "pt-BR"}
        ids = [
            self.database.insert_result(build_record(result(client={"platform": f"P{i}"}), headers))
            for i in range(3)
        ]
        rows = self.database.list_results(limit=2)
        self.assertEqual([row["id"] for row in rows], [ids[2], ids[1]])
        self.assertEqual(rows[0]["platform"], "P2")
        self.assertIs(rows[0]["extended"], False)
        self.assertEqual(set(rows[0]), {
            "id", "created_at", "download_mbps", "upload_mbps", "latency_ms", "jitter_ms",
            "device_type", "extended", "platform",
        })
        self.assertEqual([row["id"] for row in self.database.list_results(10, before=ids[1])], [ids[0]])


if __name__ == "__main__":
    unittest.main()
