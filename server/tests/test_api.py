import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from speedtest_results.api import create_server
from speedtest_results.config import Settings
from speedtest_results.database import Database

from .helpers import result


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        settings = Settings(port=8082, database_path=Path(cls.tmp.name) / "results.sqlite3")
        cls.database = Database(settings.database_path)
        cls.database.migrate()
        cls.server = create_server(Settings(**{**settings.__dict__, "port": 0}), cls.database)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.tmp.cleanup()

    def post(self, body, content_type="application/json", path="/results"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        request = urllib.request.Request(
            self.base + path, data=data, method="POST",
            headers={"Content-Type": content_type, "X-Real-IP": "172.16.3.10"},
        )
        try:
            with urllib.request.urlopen(request) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def test_saves_result(self):
        status, body = self.post(result(client={"platform": "iPhone"}))
        self.assertEqual(status, 201)
        self.assertIn("id", body)

    def test_rejects_invalid_result_with_field_name(self):
        self.assertEqual(self.post(result(device_type="tv")), (400, {"error": "invalid_result", "field": "device_type"}))

    def test_rejects_non_json(self):
        self.assertEqual(self.post(b"x", content_type="text/plain")[0], 415)
        self.assertEqual(self.post(b"{", content_type="application/json")[0], 400)

    def test_rejects_large_body(self):
        self.assertEqual(self.post(b" " * 20000)[0], 413)

    def test_unknown_path(self):
        self.assertEqual(self.post(result(), path="/other")[0], 404)

    def get(self, path):
        try:
            with urllib.request.urlopen(self.base + path) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def test_lists_results_without_private_fields(self):
        self.post(result(client={"platform": "iPhone"}))
        status, body = self.get("/results?limit=1")
        self.assertEqual(status, 200)
        self.assertEqual(len(body["results"]), 1)
        row = body["results"][0]
        for private in ("client_ip", "user_agent", "accept_language", "client_info"):
            self.assertNotIn(private, row)
        self.assertNotIn("172.16.3.10", json.dumps(body))
        self.assertEqual(body["next_before"], row["id"])

    def test_list_rejects_bad_query(self):
        self.assertEqual(self.get("/results?limit=abc"), (400, {"error": "invalid_query", "field": "limit"}))

    def test_health(self):
        with urllib.request.urlopen(self.base + "/health") as response:
            self.assertEqual(json.load(response), {"status": "ok"})


class SettingsTests(unittest.TestCase):
    def test_refuses_non_loopback_host(self):
        with self.assertRaises(ValueError):
            Settings.from_env({"SPEEDTEST_HOST": "0.0.0.0"})

    def test_reads_environment(self):
        settings = Settings.from_env({"SPEEDTEST_PORT": "9000", "SPEEDTEST_RETENTION_DAYS": "30"})
        self.assertEqual((settings.port, settings.retention_days), (9000, 30))


if __name__ == "__main__":
    unittest.main()
