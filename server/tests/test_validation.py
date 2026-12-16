import json
import unittest

from speedtest_results.validation import (
    MAX_LIST_LIMIT,
    ValidationError,
    build_record,
    clean_client_info,
    client_ip,
    parse_list_query,
)

from .helpers import result


class BuildRecordTests(unittest.TestCase):
    def test_valid_result_maps_to_columns(self):
        record = build_record(result(), {"X-Real-IP": "172.16.3.10", "User-Agent": "UA"})
        self.assertEqual(record["device_type"], "mobile")
        self.assertEqual(record["extended"], 0)
        self.assertEqual(record["client_ip"], "172.16.3.10")
        self.assertEqual(record["user_agent"], "UA")
        self.assertIsNone(record["client_info"])

    def test_rejects_bad_fields(self):
        cases = {
            "device_type": result(device_type="tablet"),
            "extended": result(extended="no"),
            "upload_threads": result(upload_threads=7),
            "download_threads": result(download_threads=0),
            "download_mbps": result(download_mbps=float("nan")),
            "latency_ms": result(latency_ms=True),
            "downloaded_bytes": result(downloaded_bytes=1.5),
        }
        for field, body in cases.items():
            with self.subTest(field=field), self.assertRaises(ValidationError) as caught:
                build_record(body, {})
            self.assertEqual(str(caught.exception), field)

    def test_latency_may_be_null(self):
        record = build_record(result(latency_ms=None, jitter_ms=None), {})
        self.assertIsNone(record["latency_ms"])


class ClientDataTests(unittest.TestCase):
    def test_ip_comes_only_from_header_and_is_validated(self):
        self.assertEqual(client_ip({"X-Real-IP": " ::1 "}), "::1")
        self.assertIsNone(client_ip({"X-Real-IP": "not-an-ip"}))
        self.assertIsNone(client_ip({}))

    def test_client_info_keeps_only_allowlisted_typed_fields(self):
        cleaned = json.loads(clean_client_info({
            "platform": "iPhone",
            "languages": ["pt-BR", "en", 5],
            "screen_width": 393,
            "cpu_cores": "8",
            "save_data": False,
            "pixel_ratio": True,
            "unknown": "dropped",
        }))
        self.assertEqual(cleaned, {
            "platform": "iPhone",
            "languages": ["pt-BR", "en"],
            "screen_width": 393,
            "save_data": False,
        })

    def test_client_info_must_be_object(self):
        with self.assertRaises(ValidationError):
            clean_client_info(["platform"])

    def test_empty_client_info_is_null(self):
        self.assertIsNone(clean_client_info({"unknown": 1}))


class ListQueryTests(unittest.TestCase):
    def test_defaults_and_values(self):
        self.assertEqual(parse_list_query(""), (50, None))
        self.assertEqual(parse_list_query("limit=10&before=42"), (10, 42))

    def test_limit_is_capped(self):
        self.assertEqual(parse_list_query("limit=100000")[0], MAX_LIST_LIMIT)

    def test_rejects_bad_values(self):
        for query in ("limit=0", "limit=-1", "limit=abc", "before=", "before=1.5", "limit=1&limit=2"):
            with self.subTest(query=query), self.assertRaises(ValidationError):
                parse_list_query(query)


if __name__ == "__main__":
    unittest.main()
