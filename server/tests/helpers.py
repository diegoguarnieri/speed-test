VALID_RESULT = {
    "download_mbps": 900.5,
    "upload_mbps": 300,
    "latency_ms": 4,
    "jitter_ms": 2,
    "downloaded_bytes": 1_000_000,
    "uploaded_bytes": 500_000,
    "download_seconds": 15.0,
    "upload_seconds": 15.2,
    "extended": False,
    "device_type": "mobile",
    "download_threads": 6,
    "upload_threads": 3,
}


def result(**overrides):
    return {**VALID_RESULT, **overrides}
