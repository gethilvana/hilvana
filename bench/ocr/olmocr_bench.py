"""olmOCR-Bench for the OCR comparison (bench/ocr/run.mjs --corpus olmocr).

olmOCR-Bench (allenai, ODC-BY 1.0, https://huggingface.co/datasets/allenai/olmOCR-bench) checks an
engine's text with small unit tests per page: a sentence is present, a header is absent, two
passages come in the right order, a table cell sits next to another, an equation renders the same.
The score is the share of tests passed, averaged per category.

  python3 bench/ocr/olmocr_bench.py prepare [--per-category 40|all] [--dpi 200]
  node bench/ocr/run.mjs --corpus olmocr --engines ...
  python3 bench/ocr/olmocr_bench.py score

prepare downloads the dataset at a fixed commit, takes a fixed sample of PDFs from each category
(sorted by a hash of the file name, so the sample is the same on every machine), and turns the
tested page of each PDF into a scan: a JPEG at --dpi inside a PDF with no text. Every engine then
reads the same pixels, and none can copy a text layer. The tests are kept as they are, pointed at
page 1 of the new one-page PDF.

score runs olmOCR-Bench's own scorer (the olmocr package, module olmocr.bench.benchmark) over the
engine folders, and keeps its report in bench/results/ocr-olmocr.txt.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
BENCH = os.path.dirname(HERE)
OUT = os.path.join(BENCH, "out", "ocr", "olmocr")
CACHE = os.path.join(BENCH, ".cache", "olmocr-bench")
REPO = "allenai/olmOCR-bench"
API = "https://huggingface.co/api/datasets/" + REPO


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "hilvana-bench"}), timeout=120) as r:
        return r.read()


def fetch(sha, path):
    """A file of the dataset at commit sha, kept in bench/.cache."""
    local = os.path.join(CACHE, sha, path)
    if not os.path.exists(local):
        os.makedirs(os.path.dirname(local), exist_ok=True)
        data = get(f"https://huggingface.co/datasets/{REPO}/resolve/{sha}/{urllib.parse.quote(path)}")
        with open(local + ".part", "wb") as f:
            f.write(data)
        os.replace(local + ".part", local)
    return local


def tree(sha, path):
    files, cursor = [], None
    while True:
        url = f"{API}/tree/{sha}/{urllib.parse.quote(path)}?recursive=true" + (f"&cursor={cursor}" if cursor else "")
        page = json.loads(get(url))
        files += [e["path"] for e in page if e.get("type") == "file"]
        # The API pages long listings; stop when a page comes back short or empty.
        if len(page) < 1000:
            return files
        cursor = page[-1]["path"]


def prepare(args):
    sha = args.revision or json.loads(get(API))["sha"]
    files = tree(sha, "bench_data")
    jsonls = sorted(f for f in files if f.endswith(".jsonl") and f.count("/") == 1)
    if not jsonls:
        raise SystemExit("No test files found under bench_data/ in the dataset.")
    if os.path.isdir(OUT):
        # Keep the engine outputs of an earlier run only if the sample is the same.
        old = json.load(open(os.path.join(OUT, "manifest.json"))) if os.path.exists(os.path.join(OUT, "manifest.json")) else {}
        if old.get("sha") != sha or old.get("perCategory") != args.per_category or old.get("dpi") != args.dpi:
            shutil.rmtree(OUT)
    os.makedirs(os.path.join(OUT, "pdfs"), exist_ok=True)

    pdfs, counts = [], {}
    for jl in jsonls:
        cat = os.path.splitext(os.path.basename(jl))[0]
        tests = [json.loads(line) for line in open(fetch(sha, jl), encoding="utf-8") if line.strip()]
        # One scan per (pdf, page) that has tests.
        pages = sorted({(t["pdf"], int(t.get("page", 1))) for t in tests}, key=lambda p: hashlib.sha256(f"{p[0]}#{p[1]}".encode()).hexdigest())
        if args.per_category != "all":
            pages = pages[: int(args.per_category)]
        keep = set(pages)
        out_tests = []
        for pdf, page in pages:
            stem = os.path.splitext(pdf)[0]
            many = sum(1 for p in keep if p[0] == pdf) > 1
            name = f"{stem}_p{page}.pdf" if many else f"{stem}.pdf"
            target = os.path.join(OUT, "pdfs", name)
            if not os.path.exists(target):
                src = fetch(sha, f"bench_data/pdfs/{pdf}")
                scan(src, page, target, args.dpi)
            pdfs.append(name)
            for t in tests:
                if t["pdf"] == pdf and int(t.get("page", 1)) == page:
                    out_tests.append({**t, "pdf": name, "page": 1})
        with open(os.path.join(OUT, f"{cat}.jsonl"), "w", encoding="utf-8") as f:
            for t in out_tests:
                f.write(json.dumps(t, ensure_ascii=False) + "\n")
        counts[cat] = {"pages": len(pages), "tests": len(out_tests)}
        print(f"{cat}: {len(pages)} pages, {len(out_tests)} tests")

    manifest = {"dataset": REPO, "sha": sha, "license": "ODC-BY 1.0", "perCategory": args.per_category, "dpi": args.dpi, "categories": counts, "pdfs": sorted(set(pdfs))}
    with open(os.path.join(OUT, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    print(f"{len(manifest['pdfs'])} scans in {OUT} (dataset commit {sha[:12]})")


def scan(src, page, target, dpi):
    """Page `page` of src as a JPEG at dpi, alone in a PDF with no text."""
    import img2pdf  # pip install img2pdf

    os.makedirs(os.path.dirname(target), exist_ok=True)
    base = target[:-4]
    subprocess.run(["pdftoppm", "-f", str(page), "-l", str(page), "-r", str(dpi), "-jpeg", "-jpegopt", "quality=92", "-singlefile", src, base], check=True)
    with open(target, "wb") as f:
        f.write(img2pdf.convert(base + ".jpg", layout_fun=img2pdf.get_fixed_dpi_layout_fun((dpi, dpi))))
    os.remove(base + ".jpg")


def score(args):
    if not os.path.exists(os.path.join(OUT, "manifest.json")):
        raise SystemExit("Run `prepare` first.")
    engines = [d for d in sorted(os.listdir(OUT)) if os.path.isdir(os.path.join(OUT, d)) and d != "pdfs"]
    cmd = [sys.executable, "-I", "-m", "olmocr.bench.benchmark", "--dir", OUT]
    if args.candidate:
        cmd += ["--candidate", args.candidate]
    print("Engines:", ", ".join(engines))
    res = subprocess.run(cmd, capture_output=True, text=True)
    report = res.stdout + ("\n" + res.stderr if res.returncode else "")
    os.makedirs(os.path.join(BENCH, "results"), exist_ok=True)
    with open(os.path.join(BENCH, "results", "ocr-olmocr.txt"), "w") as f:
        f.write(report)
    print(report[-6000:])
    if res.returncode:
        raise SystemExit(res.returncode)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("prepare")
    a.add_argument("--per-category", default="40", help="pages per category, or 'all'")
    a.add_argument("--dpi", type=int, default=200)
    a.add_argument("--revision", help="dataset commit (default: the newest)")
    b = sub.add_parser("score")
    b.add_argument("--candidate", help="score one engine only")
    args = p.parse_args()
    prepare(args) if args.cmd == "prepare" else score(args)
