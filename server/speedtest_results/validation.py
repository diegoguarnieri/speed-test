"""Validate result payloads from the browser and request headers from Nginx."""

import ipaddress
import json
import math
from datetime import datetime, timezone
from urllib.parse import parse_qs

MAX_CLIENT_INFO_BYTES = 4096
MAX_STREAMS = 6
DEFAULT_LIST_LIMIT = 50
MAX_LIST_LIMIT = 100

# Browser-reported details accepted from the client; anything else is dropped.
# Keep in sync with collectClientInfo() in public/assets/js/lib/device.js.
CLIENT_INFO_FIELDS = {
    "platform": str,
    "language": str,
    "languages": list,
    "timezone": str,
    "timezone_offset_min": float,
    "screen_width": float,
    "screen_height": float,
    "viewport_width": float,
    "viewport_height": float,
    "pixel_ratio": float,
    "color_depth": float,
    "cpu_cores": float,
    "device_memory_gb": float,
    "touch_points": float,
    "connection_type": str,
    "effective_type": str,
    "downlink_mbps": float,
    "rtt_ms": float,
    "save_data": bool,
}


class ValidationError(ValueError):
    """The request body is not a valid result. The message names the field."""


def _number(data, name, maximum, nullable=False, integer=False):
    value = data.get(name)
    if value is None and nullable:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValidationError(name)
    if isinstance(value, float) and not math.isfinite(value):
        raise ValidationError(name)
    if not 0 <= value <= maximum:
        raise ValidationError(name)
    if integer and not isinstance(value, int):
        raise ValidationError(name)
    return value


def clean_text(value, limit):
    """Return printable text trimmed to limit characters, or None."""
    if not isinstance(value, str):
        return None
    value = "".join(ch for ch in value if ch.isprintable()).strip()
    return value[:limit] or None


def client_ip(headers):
    """The client address Nginx forwards in X-Real-IP, or None if missing or invalid."""
    value = (headers.get("X-Real-IP") or "").strip()
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        return None


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def clean_client_info(value):
    """Keep only allowlisted, well-typed fields. Returns compact JSON text or None."""
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ValidationError("client")
    cleaned = {}
    for name, kind in CLIENT_INFO_FIELDS.items():
        item = value.get(name)
        if item is None:
            continue
        if kind is list and isinstance(item, list):
            items = [text for text in (clean_text(v, 35) for v in item[:10]) if text]
            if items:
                cleaned[name] = items
        elif kind is str:
            text = clean_text(item, 120)
            if text:
                cleaned[name] = text
        elif kind is bool and isinstance(item, bool):
            cleaned[name] = item
        elif kind is float and _is_number(item) and abs(item) <= 1_000_000:
            cleaned[name] = item
    if not cleaned:
        return None
    encoded = json.dumps(cleaned, separators=(",", ":"), ensure_ascii=False)
    if len(encoded.encode("utf-8")) > MAX_CLIENT_INFO_BYTES:
        raise ValidationError("client")
    return encoded


def build_record(data, headers, now=None):
    """Validate a decoded JSON body and return the row to insert, keyed by column."""
    if not isinstance(data, dict):
        raise ValidationError("body")
    if data.get("device_type") not in ("mobile", "desktop"):
        raise ValidationError("device_type")
    if not isinstance(data.get("extended"), bool):
        raise ValidationError("extended")
    download_threads = _number(data, "download_threads", MAX_STREAMS, integer=True)
    upload_threads = _number(data, "upload_threads", MAX_STREAMS, integer=True)
    if download_threads < 1:
        raise ValidationError("download_threads")
    if upload_threads < 1:
        raise ValidationError("upload_threads")

    return {
        "created_at": (now or datetime.now(timezone.utc)).isoformat(timespec="seconds"),
        "download_mbps": _number(data, "download_mbps", 1_000_000),
        "upload_mbps": _number(data, "upload_mbps", 1_000_000),
        "latency_ms": _number(data, "latency_ms", 600_000, nullable=True),
        "jitter_ms": _number(data, "jitter_ms", 600_000, nullable=True),
        "downloaded_bytes": _number(data, "downloaded_bytes", 1_000_000_000_000, integer=True),
        "uploaded_bytes": _number(data, "uploaded_bytes", 1_000_000_000_000, integer=True),
        "download_seconds": _number(data, "download_seconds", 600),
        "upload_seconds": _number(data, "upload_seconds", 600),
        "extended": int(data["extended"]),
        "device_type": data["device_type"],
        "download_threads": download_threads,
        "upload_threads": upload_threads,
        "client_ip": client_ip(headers),
        "user_agent": clean_text(headers.get("User-Agent"), 512),
        "accept_language": clean_text(headers.get("Accept-Language"), 256),
        "client_info": clean_client_info(data.get("client")),
    }


def _positive_int(text, name):
    if not text.isdigit() or int(text) < 1:
        raise ValidationError(name)
    return int(text)


def parse_list_query(query):
    """Parse ?limit=&before= for the public results list. Returns (limit, before)."""
    params = parse_qs(query, keep_blank_values=True)
    if any(len(values) > 1 for values in params.values()):
        raise ValidationError("query")
    limit = DEFAULT_LIST_LIMIT
    before = None
    if "limit" in params:
        limit = min(_positive_int(params["limit"][0], "limit"), MAX_LIST_LIMIT)
    if "before" in params:
        before = _positive_int(params["before"][0], "before")
    return limit, before
