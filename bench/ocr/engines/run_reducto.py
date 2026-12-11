"""Reducto Parse (paid API): https://docs.reducto.ai

Needs REDUCTO_API_KEY. Uploads the PDF (POST https://platform.reducto.ai/upload), then parses it
(POST https://platform.reducto.ai/parse) with Reducto's default settings (no agentic mode) and
joins result.chunks[].content (Markdown). REDUCTO_PARSE_OPTIONS can hold extra JSON for the parse
body, recorded as-is. Standard library only.

This adapter uploads the document. bench/ocr/run.mjs only lets it run on the public corpora it
prepares itself (bench/out/ocr), never on other files.
"""
import json
import os
import time
import urllib.error
import urllib.request
import uuid

import sys as _sys, os as _os
_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))  # run with -I, which leaves out the script's folder
from common import emit, jobs, run_all

settings, job_list = jobs()
KEY = os.environ.get("REDUCTO_API_KEY")
if not KEY:
    raise SystemExit("REDUCTO_API_KEY is not set")
BASE = "https://platform.reducto.ai"
EXTRA = json.loads(os.environ.get("REDUCTO_PARSE_OPTIONS") or "{}")
emit({"engine": "reducto", "version": "parse (API default)", "settings": {"parse_options": EXTRA}, "load_ms": 0})


def call(req, tries=4):
    for i in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and i < tries - 1:
                time.sleep(2 ** i * 3)
                continue
            raise RuntimeError(f"HTTP {e.code}: {e.read()[:300].decode('utf-8', 'replace')}") from None


def upload(path):
    boundary = uuid.uuid4().hex
    with open(path, "rb") as f:
        content = f.read()
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"doc.pdf\"\r\n"
            "Content-Type: application/pdf\r\n\r\n").encode() + content + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(f"{BASE}/upload", data=body, method="POST",
                                 headers={"Authorization": f"Bearer {KEY}", "Content-Type": f"multipart/form-data; boundary={boundary}"})
    return call(req)["file_id"]


def convert(job):
    file_id = upload(job["input"])
    body = {"input": file_id, **EXTRA}
    req = urllib.request.Request(f"{BASE}/parse", data=json.dumps(body).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
    res = call(req)
    result = res.get("result") or {}
    if result.get("type") == "url":
        with urllib.request.urlopen(result["url"], timeout=300) as r:
            result = json.loads(r.read())
    chunks = result.get("chunks", [])
    usage = res.get("usage")
    pages = (usage or {}).get("num_pages") or 1
    return "\n\n".join(c.get("content", "") for c in chunks), pages, usage


run_all(job_list, convert)
