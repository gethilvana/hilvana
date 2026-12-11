"""Mistral OCR (paid API): https://docs.mistral.ai/studio/document-processing/basic_ocr

Needs MISTRAL_API_KEY. Model from MISTRAL_OCR_MODEL (default mistral-ocr-latest; the response
names the exact model, and it is recorded). Sends the PDF as a base64 data URI to
POST https://api.mistral.ai/v1/ocr and keeps pages[].markdown, with tables inline (no
table_format), which is what olmOCR-Bench expects. Standard library only.

This adapter uploads the document. bench/ocr/run.mjs only lets it run on the public corpora it
prepares itself (bench/out/ocr), never on other files.
"""
import base64
import json
import os
import time
import urllib.error
import urllib.request

import sys as _sys, os as _os
_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))  # run with -I, which leaves out the script's folder
from common import emit, jobs, run_all

settings, job_list = jobs()
KEY = os.environ.get("MISTRAL_API_KEY")
if not KEY:
    raise SystemExit("MISTRAL_API_KEY is not set")
MODEL = os.environ.get("MISTRAL_OCR_MODEL", "mistral-ocr-latest")
emit({"engine": "mistral", "version": MODEL, "settings": {"model": MODEL, "table_format": None, "include_image_base64": False}, "load_ms": 0})


def post(url, body, tries=4):
    data = json.dumps(body).encode()
    for i in range(tries):
        req = urllib.request.Request(url, data=data, method="POST", headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and i < tries - 1:
                time.sleep(2 ** i * 3)
                continue
            raise RuntimeError(f"HTTP {e.code}: {e.read()[:300].decode('utf-8', 'replace')}") from None


def convert(job):
    with open(job["input"], "rb") as f:
        b64 = base64.b64encode(f.read()).decode()
    res = post("https://api.mistral.ai/v1/ocr", {
        "model": MODEL,
        "document": {"type": "document_url", "document_url": f"data:application/pdf;base64,{b64}"},
        "include_image_base64": False,
    })
    pages = res.get("pages", [])
    usage = dict(res.get("usage_info") or {})
    usage["model"] = res.get("model")
    return "\n\n".join(p.get("markdown", "") for p in pages), len(pages), usage


run_all(job_list, convert)
