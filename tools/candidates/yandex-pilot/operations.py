"""Bounded read-only polling of one named Cloud Functions operation."""
import re
import time

OP_ID = re.compile(r"[a-z0-9]{20}")
OPS = "https://operation.api.cloud.yandex.net/operations/"


def wait_one(initial, read, *, delay=time.sleep, attempts=12):
    """read(url) must use authenticated GET, without redirects or retries."""
    op_id = initial.get("id", "")
    if not OP_ID.fullmatch(op_id) or not 1 <= attempts <= 12:
        raise ValueError("invalid operation reference")
    response = initial
    for attempt in range(attempts + 1):
        if response.get("id") != op_id:
            raise RuntimeError("operation identity changed")
        if response.get("done") is True:
            if "error" in response:
                raise RuntimeError("operation failed")
            final = response.get("response")
            if not isinstance(final, dict):
                raise RuntimeError("operation did not return a result")
            return final
        if attempt != attempts:
            delay(2)
            response = read(OPS + op_id)
    raise TimeoutError("operation did not finish in the polling window")
