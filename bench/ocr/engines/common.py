"""Shared plumbing for the Python engine adapters of bench/ocr/run.mjs.

Every adapter is called as `python3 -I <adapter>.py <jobs.json>`. The jobs file holds the engine
settings and a list of {"id", "input", "output"}: read the PDF at `input`, write the page text
(Markdown or plain) to `output`. The adapter prints one JSON line per job on stdout:
{"id", "ms", "pages", "error"?, "usage"?}, and one first line {"engine", "version", "settings"}.
Only the time spent turning one PDF into text is measured; loading models happens before the first
job and is reported once as "load_ms".
"""
import json
import os
import sys
import time


def jobs():
    with open(sys.argv[1], encoding="utf-8") as f:
        spec = json.load(f)
    return spec.get("settings", {}), spec["jobs"]


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def run_all(job_list, convert):
    """convert(job) -> (text, pages, usage|None). Errors are recorded, never fatal."""
    for job in job_list:
        t = time.perf_counter()
        try:
            text, pages, usage = convert(job)
            ms = (time.perf_counter() - t) * 1000
            write(job["output"], text)
            row = {"id": job["id"], "ms": ms, "pages": pages}
            if usage is not None:
                row["usage"] = usage
            emit(row)
        except Exception as e:  # noqa: BLE001 - a failed document is a result, not a crash
            emit({"id": job["id"], "ms": (time.perf_counter() - t) * 1000, "pages": 0, "error": f"{type(e).__name__}: {e}"[:500]})
