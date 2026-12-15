"""docling.rs (Rust port of docling, MIT): https://github.com/docling-project/docling.rs

Install: pip install docling-rs, then its models with scripts/install/download_dependencies.sh
(from the project's GitHub releases) and point DOCLING_RS_MODELS_DIR at the .models folder.
Settings: OCR forced on every page (the inputs are scans, so there is no text layer to reuse),
table structure on (docling's default), Markdown export. Nothing leaves the machine.
"""
import time
from importlib.metadata import version

import sys as _sys, os as _os
_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))  # run with -I, which leaves out the script's folder
from common import emit, jobs, run_all

settings, job_list = jobs()
t = time.perf_counter()
from docling_rs import DocumentConverter, InputFormat, PdfFormatOption, PdfPipelineOptions  # noqa: E402

opts = PdfPipelineOptions(do_ocr=True, force_full_page_ocr=True, do_table_structure=True, enable_remote_services=False)
conv = DocumentConverter(format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=opts)})
emit({"engine": "docling-rs", "version": version("docling-rs"),
      "settings": {"do_ocr": True, "force_full_page_ocr": True, "do_table_structure": True, "export": "markdown"},
      "load_ms": (time.perf_counter() - t) * 1000})


def convert(job):
    res = conv.convert(job["input"])
    doc = res.document
    pages = len(getattr(doc, "pages", {}) or {}) or 1
    return doc.export_to_markdown(), pages, None


run_all(job_list, convert)
