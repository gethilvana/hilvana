# Changelog

## 0.30.0 · 2026-12-31

The first release since 0.29.18 (7 December 2026). It also carries 0.29.19, which was prepared but never published to npm. New tools: **PDF to Excel**, **Repair PDF**, **blank pages and slanted scans**, and **coloring book interiors for KDP**; the compress tool now shows the size of each level before running; OCR reads tables of figures better. As always, every tool runs on the device: nothing is uploaded.

**PDF to Excel keeps every row on one sheet, and the web lets you choose the decimal mark.** With "Everything on one sheet", a table's first row was dropped as a repeated header whenever it matched the first row of the table before, even on the same page or when it was data: two tables starting with the same row lost one of them (a total of 250 came out as 150). Repeated rows are kept unless adjacent tables on consecutive pages match and both have evidence of a header, without intervening text. In the web, tables-only mode warns and offers no download when no tables are found. The web's PDF to Excel gets a **Separador decimal** / **Decimal mark** choice (the document's, comma or dot), as `--decimal` in the CLI, for figures like 1.200 that could be either.

**PDF to Excel, on the device.** A new tool, **PDF a Excel** / **PDF to Excel** (`#/toexcel`), `hilvana to-excel` and the MCP tool `pdf_to_excel` turn the tables of a PDF into an `.xlsx` workbook. Nothing leaves the device.

- Tables with drawn lines are read as in PDF to Word, with merged cells where text crosses a missing line; tables without lines (three or more aligned columns, also statements with only horizontal rules or striped rows) are found too. A cell with two lines keeps both.
- Figures become real numbers with their format: thousands and decimal marks, currency before or after, percents, and negatives with a sign, parentheses or a trailing minus. The decimal mark is decided for the whole document from figures that leave no doubt (or set with `--decimal`); codes with leading zeros and numbers over 15 digits stay text.
- One sheet per page, or one sheet for everything, where a clearly repeated header in a continuing table is kept once. Text outside tables comes along, one line per row, unless "tables only" is chosen.
- Scanned pages have no tables to read: the web offers to recognize the text first, as PDF to Word does. Not a recipe step (it makes a workbook, not a PDF); the MCP tool returns counts only, never the content. `scripts/no-network-check.mjs` converts a table with the network blocked. Docs: `docs/pdf-a-excel.md`.

**The privacy policy now covers recipe links.** PRIVACY.md (and the site's /privacidad/ and /en/privacy/ pages built from it) says what a shared recipe link carries, what it never carries, that only the `?r=1` marker reaches the server, and what happens when a link is opened.

**Repair damaged PDFs (F-33), in the browser.** A new tool, **Reparar PDF** / **Repair PDF** (`#/repair`), a recipe step, `repair`, and `hilvana repair` recover the pages of a PDF that does not open, and save a clean copy. Nothing leaves the device.

- It rebuilds a broken or missing cross-reference table (classic tables and cross-reference streams), skips junk before the `%PDF-` header, recovers files cut off at the end, rebuilds a broken page tree from the pages it finds, and decodes what it can of a truncated compressed page, closing its text and graphics so the rest still draws.
- It says what it did and what it could not do: pages missing from the file (against the count the file declared), pages left blank because their content was lost, pages only partly recovered, and pages whose size had to be guessed. A healthy PDF comes back as it is, with no copy (`unchanged`).
- What it cannot recover: objects kept inside an object stream that was itself lost (often the case for files cut before their middle), damaged pictures and fonts (kept as they are), encrypted files that are also damaged, and the order of pages found outside the page tree is a guess. A repaired copy of a signed PDF is no longer signed.
- In the web, a PDF that does not open is marked damaged, with a pointer to the new tool, instead of only an error; only that tool takes it.
- The integrated agent's planner does not offer `repair` yet (`PLANNER_LATER_OPS`); recipes, the CLI and MCP take it. The no-network check runs a repair too.

**Compression shows how big each level would make the file, before running.** The compress tool's level list reads, for instance, "Equilibrado: imágenes a 150 ppp · ≈ 1.2 MB (−68 %)", worked out in the browser with the same code that compresses (`estimateCompression` in @hilvana/core; method in `docs/compression.md`). The lossless size is exact; lossy levels are measured on as many images as fit in about 3 seconds, largest first, and scaled to the rest, and the page says whether the sizes are close or an estimate. A file with no photos to reduce says so, and a target below what the maximum level reaches is flagged. `scripts/no-network-check.mjs` runs the estimate with the network blocked.

**Remove blank pages and straighten scans.** A new tool, **Páginas en blanco y escaneos torcidos** / **Blank pages and slanted scans** (`#/scans`), and two recipe steps, `removeBlank` and `deskew`, all on the device.

- `removeBlank` finds empty pages and scans with almost nothing on them: the outer 6 % of the page (page numbers, punch holes), dust and the faint show-through of the back don't count, and neither does an OCR text layer. Dark pages and scans that cannot be read always stay. When it follows the source, the plan lists the pages it will take out (`blankPages`), and the web shows them before anything is removed, so each can be kept.
- `deskew` measures the slant of each page that is one scan, from 0.1° up to 10° by default, and turns the page by that much without recompressing the image. Pages with text or drawings on top, and pages sideways or upside down, are left as they were.
- Both work for any image a scanner saves (JPEG, JPEG 2000, JBIG2, CCITT, Flate), through pdf.js's decoders; nothing leaves the device (`scripts/no-network-check.mjs`). The integrated agent's planner does not offer them yet (`PLANNER_LATER_OPS`); recipes, the CLI and MCP take them.

**Coloring book interiors for Amazon KDP, from drawings.** A new tool, **Libro para colorear (KDP)** / **Coloring book (KDP)** (`#/coloring`), and a new recipe step, `kdpColoring`, turn PNG or JPEG drawings into a print-ready interior, in the browser.

- Each drawing goes on a right-hand page with a blank back by default (`singleSided`), so marker that soaks through doesn't spoil the next one; blank pages are added up to KDP's minimum by default (`padToMinimum`) and always to an even count.
- The gutter follows the final page count, and each drawing is fitted, centred and without stretching, into its page's safe area, with the gutter on the binding side. No text or fonts are added.
- The result is checked as `goals.kdp`, so a drawing below 300 DPI is reported with its pages. Measurements from KDP's help page "Set Trim Size, Bleed, and Margins", checked again on 12 December 2026 (`docs/kdp.md`).
- The KDP guide page (`/interior-libro-kdp/`, `/en/kdp-book-interior/`) links to the new tool, and the tool links back to the guide.
- The integrated agent's planner does not offer `kdpColoring` yet (`PLANNER_LATER_OPS`), so the measured prompt is unchanged; recipes, the CLI and MCP take it.

**Also in this release.**

- **OCR reads columns of figures better.** Hilvana now tells Tesseract that a page is 72 ppi, as native Tesseract sees it, instead of the scan's real resolution, which sometimes made it skip the price columns of a table. On the Spanish bench (60 pages): words 93.6 % → 97.2 %, exact numbers 85.6 % → 92.8 %, same time per page (`docs/ocr-comparativa.md`).
- **KDP interiors with too many blank pages at the end are flagged** by the KDP check (`goals.kdp`).
- **A damaged page that would come out blank is warned about** in Compress, Number pages, Rotate, Remove metadata and Split, instead of being lost silently. Arrange pages can save a one-page file.
- **Web: share a saved recipe by link.** The recipe travels in the link's fragment, which the browser does not send to the server; the link carries steps and options, never file names or a signature image, and recipes with a password, certificate, form data or words to redact are not shared. Opening a link validates and shows the recipe; nothing runs until the person asks.
- **Web assistant ("Ask in words"):** open to everyone; file names are replaced by aliases (`file-1.pdf`) by default (D19); a plan is charged only when the model gives a usable answer; a daily cap on the free pool; planner prompt v3 in production.
- **Site:** pricing and refund pages (Hilvana Pro monthly, USD 5), Colombian consumer minimums in the terms, a page for each main tool in Spanish and English, and a page on how to check that nothing is uploaded, with the network test of 26 December 2026.

## 0.29.19 · 2026-12-08 · not published, shipped in 0.30.0

**A Claude plugin with the server inside, for Anthropic's plugin directory.** The directory refuses a plugin whose command downloads and runs a package (`npx hilvana-mcp`), so each release now also publishes a self-contained plugin to the `plugin` branch.

- **`scripts/plugin-bundle.mjs`** bundles `hilvana-mcp` and everything it imports into readable modules under `server/lib`, none over 5 MiB (the directory refuses larger files; the build fails if one is), started by a small launcher, `server/hilvana-mcp.mjs`. It copies beside it what it reads at run time: the pdf.js and MozJPEG WebAssembly, the fonts, the OCR engine and the Spanish and English models. Licences of everything bundled go in `server/THIRD_PARTY_NOTICES.txt`. Its `.mcp.json` runs `node ${CLAUDE_PLUGIN_ROOT}/server/hilvana-mcp.mjs`, with no network and no install step.
- **`HILVANA_ASSETS`** tells core and office where those files are, instead of looking them up in `node_modules`.
- **The server reads the directory's option names**, `CLAUDE_PLUGIN_OPTION_LANGUAGE` and `CLAUDE_PLUGIN_OPTION_EXTRA_FOLDERS`, and, when started as the plugin, takes the project folder from `CLAUDE_PROJECT_DIR` or its working folder.
- **`scripts/plugin-smoke.mjs`** starts the bundled plugin from a copy with no `node_modules` and uses each kind of tool (list, inspect, Word to PDF, PDF to Word, OCR and compression, KDP check) and a path outside the project, which is refused. CI runs it on Linux, macOS and Windows (`plugin-install`); the release runs it before committing to the `plugin` branch.
- The marketplace on `main` keeps installing with `npx`. `docs/plugin.md` explains both and what to fill in the directory form.

## 0.29.18 · 2026-12-07

From the QA revalidation of PR #101 (7 December 2026).

- **Form fields take names in Latin Extended letters.** "Žofie Dvořáková" was refused with advice to "separate the alphabets": a field is drawn with one font, and the bundled fonts keep basic Latin and Latin Extended in separate files. A new font ships with @hilvana/office, `hilvana-text`: Noto Sans with its Latin, Latin Extended, Vietnamese, Greek and Cyrillic subsets merged (and composite glyphs flattened, which pdf-lib's subsetting needs), built by `scripts/fonts/build-text-font.py` (OFL 1.1, no Reserved Font Name). It comes first in `fallbackTextFonts`, so stamps, watermarks and page numbers use it too. A field mixing Latin and Greek or Cyrillic now works as well.
- **Characters no font has are named as such.** "José 日本" says which characters have no font (`UNSUPPORTED_CHARACTERS`) instead of asking to split the field; `FORM_MIXED_SCRIPTS` remains only when each character exists in some font but no one font has them all.
- **A field that came filled in can be cleared.** The form tool shows such fields empty (the page never reads values out), so leaving one blank keeps its value, now said in its hint; a new "Clear this field" box empties it. In recipes, an empty text (`""`) or an empty list (`[]`) clears a text field, dropdown, list or radio buttons.
- **Copies of PDFs signed elsewhere, or by an earlier Hilvana, warn about the signature line.** Hilvana removes only the line it drew itself (0.29.17); the warning for signed inputs now says that a line written by another tool or an earlier version stays visible although it is no longer a signature.
- **PDF to images: "2 images · resolution asked for: 300 ppi"** when a page hit the size limit, with the per-page note of the resolution it got.

## 0.29.17 · 2026-12-07

The five findings the QA revalidation of 7 December 2026 still reproduced, in its order of priority.

- **Word: characters replaced with "?" are no longer a plain "Done"** (EX-07). The web titles the result "PDF made · some characters became "?"" (also in Merge), and the warning says how many different characters, in which writing systems (Chinese or Japanese, Arabic…), shows eight and says how many more, and asks to check the PDF. CLI and MCP give the same text. Greek and Cyrillic in a font that lacks them (Cambria, set in Caladea) are now drawn with Tinos or Arimo instead of "?".
- **Filled forms name a font the form defines** (EX-09). pdf-lib redraws a filled field with "/Helvetica" in its default appearance but only registers it in the appearance it draws; a reader that redraws the field found no such font (Poppler: "Unknown font tag 'Helvetica'"). The font is now added to the form's resources under that name.
- **A copy that loses the signature loses the "Digitally signed by…" line** (EX-04). The line Hilvana draws with a certificate signature now goes in a marked content stream of its own; any operation that drops the signature (rotate, compress, remove metadata, merge, split…) empties it. Only Hilvana's own lines, from this version on: text or images from other tools are page content and are left alone.
- **The privacy dialog opens at its title** (EX-02). On short screens (390 × 600, 667 × 375, 320 × 640) the browser focused the link at the bottom and the dialog opened scrolled, its title out of view.
- **PDF to images says which pages hit the size limit** (EX-06): "Page 1 is very large: it came out at 6000 × 1667 pixels, about 240 ppi, because of the 6000-pixel limit per side."

## 0.29.16 · 2026-12-07

**Redacting a scan now erases it from the file.** QA report of 7 December 2026 (EX-10, P0): after OCR and redacting a word on a scan, or drawing an area on a scan without OCR, the result said "Checked" and looked right, but the file still held the full original scan. The page stopped drawing it, yet it stayed in the page's resources, readable by anyone who opened the file.

- **Scans stored behind text filters are painted, not dropped.** A scan stored as `[/ASCII85Decode /FlateDecode]` (as ReportLab writes it), or a JPEG inside such filters, could not be edited and was "removed whole": the page went blank except for what was redacted. Now the pixels under each area are erased and the rest of the scan is kept, as with plain JPEG and Flate images.
- **An image removed whole leaves the file**, not only the drawing: its entry in the page's resources goes too, so nothing reaches it any more.
- **The check reads the structure too.** Besides reading the text back, the result is rejected (`REDACTION_INCOMPLETE`, no file) if the redacted page can still reach, drawn or not, any original image an area touched, in its resources, its forms or its annotations.
- **Found text gets a little margin above and below.** On a scan, the OCR layer's box can stop short of the letters in the picture, and their tops showed above the bar.
- The result now says how many images were painted ("the original image is no longer in the file").

Checked with the QA's four synthetic files: both outputs keep the rest of the page, the original image's bytes are not in either file, and the text and pixels under the bar are gone.

Also from the same report:

- **Word offline before its first use** (R13b, EX-01, Chromium and WebKit). The row said "No font files found for carlito" in English, and stayed broken after reconnecting. It now says, in the page's language, that Word's fonts must be downloaded once and to connect; when the connection comes back the row is read again by itself, and a file that already failed is converted anew instead of repeating the old failure. A conversion that would print letters as "?" only because a font could not be fetched offline asks to connect as well.
- **A partial result says so in its title.** In Merge (and every tool that takes several files), when a file on the list was left out the title was "Done" with a note below; it is now "Partial PDF · files from the list are missing", with the same note naming them.
- **The policy pages open offline** (EX-03). Terms, Privacy and Security (both languages) are kept with the app. Another page of the site opened offline (the product page) said nothing and stayed blank, because the service worker served the app's page there; it now shows "Not available offline" with a link back to the tools.
- **Word to PDF: simple HYPERLINK fields are links** (EX-08). `w:fldSimple` with a HYPERLINK instruction came out as plain text, with no warning; it is now a link like the complex form.
- **Protected PDFs made by pypdf open with their password** (EX-05). pypdf 6 writes the permissions unsigned (`/P 4294967292` for -4), and the right password was rejected as wrong. The value is read as the same bits, signed, as the standard writes it; the permissions do not change.

## 0.29.15 · 2026-12-07

Word to PDF closes the gaps the native engine used to warn about. Each was checked page by page against LibreOffice.

- **Footnotes and endnotes.** Footnotes print at the bottom of the page (or column) that cites them, numbered in order, under a short rule; a note too long for the space left continues at the bottom of the next page, as in Word and LibreOffice. Endnotes follow the last paragraph (i, ii, iii by default). `NOTES_SKIPPED` is no longer emitted.
- **A different first page, and odd and even pages.** A section with "different first page" gets its first page's header and footer (blank when it sets none); with "different odd and even pages", even pages get theirs. `FIRST_PAGE_HEADER_IGNORED` is no longer emitted.
- **Columns.** Newspaper columns (two or more, with their spacing) and column breaks: text fills a column, then the next, then the next page. Only columns that change within one page, at a continuous section break, still go in one column with `COLUMNS_IGNORED`.
- **Continuous sections stay on the same page.** A section that starts "continuous" was read from the wrong side of the break, so a document could get a page break where it had none (or none where it had one).
- **Text boxes keep their text.** Modern and VML text boxes, also inside groups of shapes, are laid out after the paragraph that anchors them, with the new warning `TEXTBOX_INLINED` (their frame and position are not kept, so `auto` still uses LibreOffice when it is installed).
- **Links to bookmarks, and headings as bookmarks.** A link to a place in the document (a table of contents, "see section 3") now jumps to its page. Headings (Heading 1 to 9, or any outline level) become the PDF's bookmarks panel, nested by level. `INTERNAL_LINKS_SKIPPED` now only means the bookmark does not exist.
- **Positional tabs** (`w:ptab`), common in headers and footers ("Left · Center · Right"), go to the center and the right edge.
- **Fix: a link whose address had parentheses or non-Latin characters broke the PDF.** Addresses are now percent-encoded and written so that no character can end them early. Found by the benchmark (an Arabic Wikipedia link).
- Benchmark (130 Word files from Apache POI): words of the document present in the PDF went from 91.9 % to 95.4 %, the same as LibreOffice on the same files; one more file converts.

## 0.29.14 · 2026-12-06

- **Node.js 22 or later.** Node 20 reached end of life in April 2026; the packages, the Claude Desktop extension and CI now start at Node 22 (CI runs 22 and 24). `npx` on Node 20 shows npm's engine warning.
- Tests run on Vitest 5.
- Dependabot no longer proposes major versions of `@types/node`: the types follow the oldest Node supported.

## 0.29.13 · 2026-12-06

A pre-launch checklist for apps (privacy, licenses, testing, data, terms, security, consent, monitoring), checked against Hilvana. What it lacked:

- **Privacy, terms and security as pages of the site**: `/privacidad/`, `/terminos/`, `/seguridad/` and their English pages (`/en/privacy/`…), built from `PRIVACY.md`, `TERMS.md` and `SECURITY.md` so there is one text to keep, under the same Content-Security-Policy as the app. The app's footer, the product page, the Claude Code plugin and the Claude Desktop extension link to them instead of GitHub.
- **A visible contact**: jorge@jorgegrajales.dev in the footer, the policy pages and the privacy dialog, for questions, support and data requests.
- **The privacy policy now says** who is responsible (Jorge Grajales, Bogotá), who data is shared with (Cloudflare, Polar, GitHub, in a table), that there are no cookies and what the browser keeps, how errors are counted, and how to delete your data, with the rights under Colombia's Law 1581 of 2012.
- **"Delete this browser's data"**, in "How to check": deletes the language, saved recipes, plan count and license key after a confirmation and, when a key was saved, asks the Worker to forget its fingerprint and count (`DELETE /api/license`). If the Worker cannot be reached, the key stays so it can be tried again.
- **Monitoring without watching anyone**: `GET /api/health` for an outside uptime monitor, and the Worker counts server errors by stable code and day (no request, no address), shown in `/api/stats`. Setup in `docs/monitoreo.md`.
- **Security upkeep**: `SECURITY.md` (how to report a vulnerability), Dependabot for npm and GitHub Actions, and `npm audit` for production dependencies in CI. The audit found `cross-spawn` 7.0.6 (critical, command injection on Windows) under the MCP SDK; updated to 7.1.2. Only the repository's lockfile had it: `npx hilvana-mcp` and the Claude Desktop extension install without it and already got a fixed version, and the server never uses that code.

## 0.29.12 · 2026-12-06

Two details from the AI agent's check of 0.29.11 in production.

- **Prepare for KDP no longer contradicts itself.** When one font only declared and another one used were both missing, the warning said "all visible text uses embedded fonts" next to the error naming the used one. With a used font missing, the warning now only says the page also declares a font it writes nothing with.
- **Organize pages keeps the focus on the page you move.** Moving a page with its arrow buttons and Enter lost the focus when the page reached the start or the end (its button turned disabled), and the next Tab jumped to "Save pages". The focus now stays on the moved page: on the same button, or on the other one at either end. Screen readers hear its new position ("Page 3 is now 1 of 3").

## 0.29.11 · 2026-12-06

Four findings from the AI agent's QA report of 6 December.

- **Internal links and bookmarks survive Organize, Merge, Split and Remove pages.** Copying a page copied the page a link pointed to as a loose object outside the document, so "go to page 2" went nowhere, and bookmarks were dropped. Now every link and bookmark goes to its page in its new position, explicit, named and GoTo destinations alike. A link or bookmark whose page is not in the result is removed, never left broken, and the result says how many ("Internal links removed because their page is not in the result: 1."). A bookmark whose page is gone stays as a heading while its sub-bookmarks stay. Merged files keep each document's bookmarks, one after the other.
- **Compress recompresses JPEGs wrapped in text filters.** A JPEG stored as `[/ASCII85Decode /DCTDecode]` (as ReportLab writes it) or ASCIIHex was skipped: 467.7 → 467.4 KB under "Done", against 374 → 5 KB for the same image stored plainly. The wrapping is now undone first, and both come out the same.
- **Compress says when it barely helped.** Under 5 % smaller, the title is "PDF made · barely smaller" with a note on why, and images left as they were are counted. When nothing gets smaller, the result is "No changes" with no copy, as in Flatten and Sanitize (with a size target, it still says the target was missed). `RunResult.barelyReduced` and the MCP's `barelyReduced` carry it.
- **Word to PDF keeps hyperlinks.** The text came out, the link did not, and nothing said so. Web (`http`, `https`) and e-mail (`mailto`) links, from `w:hyperlink` or a `HYPERLINK` field, are now clickable over exactly their text, one area per line when they wrap. Links to places inside the document and links of other kinds (to files) stay as text, with a warning that says so; addresses are never opened.
- **Prepare for KDP tells a declared font from a used one.** A page that selects a font without embedding it but draws no text with it (an empty text block, as ReportLab writes at the top of every page) was reported as "fonts not embedded, export again", on a file whose visible text was all embedded. It is now a warning that says exactly that. A font that does draw text, directly, in a form or through `TJ` and `'`, is still an error, and content that cannot be read is still counted the cautious way.

## 0.29.10 · 2026-12-05

- **Claude Code plugin** (since #78): install with `/plugin marketplace add gethilvana/hilvana` and `/plugin install hilvana@hilvana`. It bundles the MCP server and the `pdf-recipes` skill, which teaches the agent to inspect, plan, confirm and report what actually happened. This release gets it ready for Anthropic's plugin directory:
  - a README inside the plugin that says what it runs, fetches and sends;
  - the Hilvana icon;
  - a plain pinned command (`npx -y hilvana-mcp@0.29.10`), with the folders and the language passed through the environment.
- **`hilvana-mcp` reads `HILVANA_ROOT`** (one folder, any path, no separator) and **`HILVANA_LANG`** (`es` or `en`). `--root`, bare folders and `HILVANA_ROOTS` work as before.

## 0.29.9 · 2026-12-05

- **PDF to Word keeps two columns of text as columns.** Lines of the left and right columns came out mixed, one after the other, in a single column. Now text set in two columns becomes a two-column section in Word: the left column reads first, then the right one, and Word reflows them as you edit. A title or a footnote that spans both columns stays outside. A list of labels and values in two columns is not mistaken for columns. Found by the AI agent's tests.

## 0.29.8 · 2026-12-05

A broken-file bug found by the AI agent in Fill form, and a second one found while reproducing it.

- **Fill form → "Make it final" no longer leaves references to deleted objects.** With radio buttons whose options repeat the field type (as ReportLab writes them), flattening deleted the buttons but left them listed on the page. The PDF looked right, but Poppler and MuPDF reported two missing objects. The missing references are now removed from the page and the form.
- **Files edited in place by another tool save correctly.** A PDF whose catalog or other objects had a generation number above 0 (left by an incremental save in another tool) came out of most tools unreadable: object streams only allow generation 0, so the references no longer found the catalog. Hilvana now renumbers those objects when it opens the file.

## 0.29.7 · 2026-12-05

Findings from the AI agent's tests of watermarks, stamps and offline use.

- **Text with characters no font has is refused, not changed.** In Watermark and Text stamp, `REVISIÓN 日本語` came out as `REVISIÓN ???` under "Done". Hilvana ships fonts for Latin, Greek, Cyrillic and symbols, not for Chinese, Japanese or Korean. Now no file is made, and the message names the characters: "No file was made: Hilvana has no font for these characters in the text: 日本語. Remove or replace them to continue." The same applies in the CLI, MCP and recipes. Form filling already refused them.
- **OCR offline, before a language was ever used, asks to connect once.** It showed `OCR engine not available (503)`. It now says "Connect to the internet to download the chosen language. After that you can use it offline." (in Spanish or English, as the page is).
- The certificate test now leaves and returns through the menu, as a person does. Two address changes in a row reloaded the page twice and raced each other in WebKit.

## 0.29.6 · 2026-12-04

Edge cases found by the same AI agent.

- **Compress says so when the size target is not reached.** Asked for 0.5 MB, a 1.6 MB vector PDF came back at 1.59 MB with a note saying the target was missed, under the title "Done". The title now reads **"PDF made · did not reach the target size"** ("PDF generado · no alcanzó el tamaño objetivo"), and the file is still offered. The same applies to recipes and batches with a size target. The MCP server's `recipe_run` adds `targetMissed`.
- **Merge gives the same reason for a skipped file in the list and in the result.** A damaged PDF showed "The file is not a valid PDF" in the list and "this tool does not take it" in the result. The result now repeats the list's reason for each skipped file, and says "this tool does not take this kind of file" only when that is the reason.
- **An opened certificate is forgotten even after a quick there-and-back.** Leaving Sign with certificate and coming straight back (two address changes before the page redrew) kept the certificate open. It is now cleared the moment the address leaves the tool. Found by a test that failed intermittently in WebKit.

## 0.29.5 · 2026-12-04

Findings from the same AI agent's tests of Flatten, Sanitize and PDF to Word.

- **Flatten no longer loses or misreports annotations.**
  - A highlight or comment with no appearance of its own (some viewers draw them themselves) was kept editable while the result said "no fields or annotations to flatten". It still stays as it was, because drawing it would lose it, and the result now says how many were left and why.
  - A sticky note was drawn as its icon and its pop-up was removed, so its text could no longer be read. Sticky notes, file attachments and media, whose content only shows when opened, now stay as they are, with their pop-up.
  - When some annotations stay, the title reads **"PDF made · some annotations were left as they were"** instead of "Done".
- **Flatten and Sanitize make no copy when there is nothing to change.** On a digitally signed PDF they warned that the copy would lose the signature and made it anyway. Now the title reads **"No changes"** with no download, in the web app, the CLI (no file written) and the MCP server (`unchanged: true`). A longer recipe, or a batch, still makes copies of the files that changed.
- **PDF to Word offers to recognize scanned pages.** When pages come out as pictures, the result has a **"Recognize text and convert again"** button. It reads those pages on the device, as the OCR tool does, and converts again: the recognized text becomes editable paragraphs, and the scan under it is left out so the text does not come twice.
- **The agent no longer adds "remove metadata" that nobody asked for.** Asked to "compress as much as possible", the model sometimes added it despite the prompt's rule. The step removes information (author, app, dates), so the app now takes it out of the plan unless the request mentions metadata, properties, the author or privacy, and says so. The prompt is unchanged (still version 2).

## 0.29.4 · 2026-12-04

Findings from a wider review by an AI agent, with synthetic test files.

- **Redaction works on PDFs whose content is encoded in a chain** (`[/ASCII85Decode /FlateDecode]`, as ReportLab writes it), plain Helvetica and embedded fonts alike. Before, Hilvana found the phrase but refused to redact ("content Hilvana cannot redact safely yet"), so no file was produced.
  - `decodeStream()` now reads filter chains: Flate and LZW (with PNG predictors), ASCII85, ASCIIHex and RunLength. Compression, OCR text layers and image extraction use it too.
  - The safety rule stays: when Hilvana cannot check that the text is gone, it gives no file. The message now says why and what may work (saving it again with the browser's "Print → Save as PDF").
  - Tests: the decoders against the PDF reference's examples, and redaction of ASCII85 + Flate and ASCIIHex pages, checked with pdf.js. The redaction benchmark gives the same result as before (186 of 194 real PDFs; 8 refused).
- **A result that still misses a goal no longer says "Done".** A KDP interior padded to 24 pages but with fonts that are not embedded said "Done" above the open findings. The title now reads **"PDF made · fixes remain"** ("PDF generado · quedan correcciones") whenever a goal is not met: KDP checks, a size target, batches.
- **The product page opens the app in its own language.** From `/en/about/`, "Open Hilvana" opened the app in Spanish in a browser set to Spanish. Every link from the page now carries `?lang=`. The app takes it as the person's choice and removes it from the address, so the language switch still rules.
- **Product page:**
  - The hero's second button is "See the tools" ("Ver herramientas"), which goes to the tools on the page. The code stays one click away in the footer.
  - Each tool card opens its tool: redact, OCR, sign and recipes.

## 0.29.3 · 2026-12-04

- **A direct link to a tool low in the list now shows it in the list.** Opening `#/compress` or `#/recipes` on a short window showed the tool, but the list stayed at its top, so the chosen tool was out of sight. The list now scrolls to the current tool whenever the tool changes: on a direct link, with the back button, or from the list. A direct link still leaves the focus at the start of the page. Found by the same AI agent after 0.29.2; a new test covers it.

## 0.29.2 · 2026-12-04

Two findings from an AI agent that tested the app in production.

- **A tool picked low in the list opened out of view.** The list of 26 tools is taller than a laptop window, so choosing "Compress" or "My recipes" scrolled the page down, and the tool opened above, out of sight.
  - The list now scrolls on its own when it is taller than the window, so the page no longer moves.
  - Choosing a tool brings the page to the top and moves the focus to the tool's title, and keeps the chosen tool visible inside the list.
- **With the keyboard, "Choose files" took 31 Tabs**, through every tool in the list.
  - A **"Skip to the tool"** link is now the first stop. It shows only when focused, and it moves the focus to the tool's title without changing the tool. "Choose files" is now the third Tab.
  - After choosing a tool from the list with the keyboard, the next Tab goes straight into that tool.
- New tests (`e2e/navigation.spec.ts`) at 1366 × 620 and with the keyboard. Safari skips the Tab test, since it moves Tab between form controls only unless the person turns on "Press Tab to highlight each item".

## 0.29.1 · 2026-12-04

**Product page on a short laptop window.** From 1280px wide, the kit fixed every section at exactly one screen. On a window 600 to 800px tall (a laptop with its browser bars), content taller than the window ran under the next section: the common questions slid under the footer, and the big "Hilvana" in the footer covered its link columns. Sections now keep at least one screen and grow with their content, as they already did below 1280px. The footer's first row never gets shorter than its content, the big name also scales with the window's height, and the KDP window keeps a readable height. A new end-to-end test checks this at 1366 × 620.

## 0.29.0 · 2026-12-04

**A product page** at `/acerca/` (Spanish) and `/en/about/` (English), built with the Taste Skill (tasteskill 2.5) and checked with its finish gate. Until now the site opened straight onto the Merge tool, with nothing that said what Hilvana is. The app stays at `/`, and its footer links to the page in its language.

- **What it shows, in Hilvana's own interface drawn as live HTML:** the Merge window in the hero, the KDP checker with a flagged margin, the three steps (drop, choose options, download and check), redaction, OCR, signing, recipes in the terminal and Claude, privacy figures and common questions.
- **Same privacy rules as the app.** The page carries the app's Content-Security-Policy, loads nothing from another site, and has no inline styles or scripts. It uses the app's own typefaces and colours.
- **Checked.** axe finds no WCAG 2.1 AA violations; Lighthouse scores 100 for accessibility, best practices and SEO, and 90 for performance. New end-to-end tests cover loading, the policy, links and the app's footer link.
- **Findable.** A `sitemap.xml` (with Spanish and English alternates) and a `Sitemap:` line in `robots.txt`. The README links to the site, and the npm pages of `hilvana` and `hilvana-mcp`, the `.mcpb` manifest and the MCP registry entry (`websiteUrl`) point to the English product page.
- The Taste Skill kit is vendored, trimmed to the 45 files the page loads, in `public/kit/` (MIT), and listed in the third-party notices.

## 0.28.0 · 2026-12-04

**Design review of the web**, using four outside design skills (Hallmark, Impeccable, Taste Skill, anti-ui-slop) and Apple's Human Interface Guidelines, then measured with Lighthouse and axe. The app is a tool people work in, so the review held it to "the tool disappears into the task": its identity (the stitched thread, Bricolage and Atkinson Hyperlegible) stays, and the fixes are in how it behaves.

- **Dark appearance.** The site follows the system's light or dark setting.
  - Every colour is now a token; dark mode measured at ink 15.4:1, secondary text 10.3:1, thread 11.2:1 and alert 8.2:1 on the background.
  - Documents stay white in both appearances: thumbnails, page previews, the signature pad and its preview.
  - The browser's address bar colour follows the appearance.
- **The result reads as a result.**
  - Its frame is solid instead of dashed; a dashed line already means "drop files here".
  - When there is one file, "Download" (or "Save or share" on phones) becomes the filled main button.
  - "Save recipe" and "Start over" sit side by side.
- **Phones and tablets.**
  - On a touch screen the drop zone says "Add your files" instead of "Drop your files here", which a phone cannot do.
  - The move and remove buttons on each file are 44 px.
- **Smaller fixes:**
  - "Choose files" is capitalized like every other button.
  - File sizes use tabular figures.
  - Text selection, caret, checkboxes and scrollbars use the palette.
  - A disabled main button is easier to read (4.6:1).
  - Two coloured bars down one side of a box (a chosen saved recipe, the agent's adjusted-plan notice) became full borders with a tint.
  - The pending-file note's amber is a token.
  - `robots.txt` added (Lighthouse SEO).
- **Measured:**
  - Lighthouse on merge, sign, KDP, recipes and the agent page, desktop and mobile, light and dark: 100 for accessibility, best practices and SEO, 99 to 100 for performance.
  - axe (WCAG 2.1 AA) now also runs on every tool in dark mode, with files loaded, plus the result panel and the privacy dialog.
  - A touch-screen test checks the drop-zone wording and the 44 px buttons.

## 0.27.2 · 2026-12-04

Findings from an AI agent that tested production with synthetic PDFs.

- **High priority, a stale download.** After merging A and B, removing B (or reordering the files) and clicking "Download" without running again downloaded the old PDF, still with B's pages.
  - Now the result clears as soon as the files, their order, their status or the options change, so "Download" only ever offers a file made from what is on screen.
  - Changing language keeps the result, except in the stamp, number and watermark tools, whose default texts change with it.
  - Saving a recipe from the result keeps it too.
- **Skipped files are named next to the result.** With two PDFs and a `.txt`, merge said only "Done"; it now adds "2 files were used; notas.txt was skipped because this tool does not take it."
- **"How to check it" is accurate.** It said the page only downloads its fonts. It now says the page downloads its own code (JavaScript and WebAssembly), fonts and the OCR language models, all from its own domain. It also says the "Ask in words" assistant sends the request and the files' structure, never their content, and that offline use works after a first visit.
- **CI fix:** the test that scans the build for other sites' addresses failed since #63. It now allows Polar checkout links and GitHub Sponsors, which are links people click, never fetched.
- Tests (e2e):
  - remove and reorder after a result, then re-run and check the downloaded pages;
  - an option changed after a result;
  - the skipped file named in the result;
  - a language change keeps the result.

## 0.27.1 · 2026-12-04

- **MCP: when to use `pdf_inspect` and when `kdp_check`.** Glama's review noted that both surface overlapping findings, which could make an agent pick the wrong one.
  - `pdf_inspect` now opens by saying it describes any document and does not judge it against a standard, and points to `kdp_check` for KDP interiors.
  - `kdp_check` now opens with "Only for a book interior that will be printed through Amazon KDP", points to `pdf_inspect` for anything else, and says its findings are fixed with a `kdpPrepare` step.
  - The `.mcpb` manifest says the same.
  - A test fixes both cross-references.
- **Cobro conectado al sandbox de Polar** (#63): organization ID and sandbox API in `wrangler.jsonc`, checkout links in `packages/web/.env.production`. Donations go through GitHub Sponsors, because Polar's acceptable use policy does not allow them. Tested live: links, invalid keys, a real free plan, the offers box on desktop and mobile, and `/api/stats`.

## 0.27.0 · 2026-12-03

**Charging for the assistant, ready before it opens** (`docs/cobro.md`, monetization v1.0). Everything that runs on the device stays free, unlimited and without an account.

- **Polar license keys, no accounts.**
  - The person buys on Polar, gets a key by e-mail, and pastes it under "Have a license?" in the assistant.
  - The browser keeps the key and sends it as the `x-hilvana-license` header, never in the body the model reads.
  - **Hilvana Pro** (USD 36 a year or USD 5 a month): up to 500 plans a month (`FAIR_USE_PLANS`), counted by the Worker.
  - **Plan packs** (200 for USD 10): Polar keeps the balance (`limit_usage`), and each plan spends one before the model is called.
- **The Worker keeps only a SHA-256 fingerprint** of each key, its kind and the month's count. Never the key, a name or an e-mail.
- **Checking with Polar:** Pro keys are checked at most once an hour, and keep working for a week if Polar is unreachable.
- **New answers from the Worker:** `402 LICENSE_INVALID`, `402 LICENSE_EMPTY`, `429 FAIR_USE` and `503 LICENSE_CHECK`.
- **`POST /api/license`** checks a pasted key without spending a plan.
- **Two spending pools:**
  - `BUDGET_USD` (free, 10) and `PAID_BUDGET_USD` (paid, 20).
  - Running out of the free pool never stops a customer.
  - Rule: each month, set the paid cap to last month's net income, never below 10.
- **Free quota: 20 plans a month per browser** (was 30). It is still a guide; the free pool is the real lock (D20).
- **Anonymous usage counts:** plans per day, free and paid, with nothing else. `GET /api/stats` shows them with the owner's test key.
- **Web:**
  - When the free plans run out, a box offers Pro and the pack as links to Polar's checkout.
  - With a license, the status reads "Hilvana Pro: 499 plans left this month" or "Plan pack: 183 left", and the license can be removed from the browser.
  - A typo in a key never leaves the page.
  - The links come from `VITE_BUY_PRO`, `VITE_BUY_PRO_MONTHLY`, `VITE_BUY_PACK` and `VITE_DONATE` at build time; unset links are not shown.
  - The footer adds "Terms" and "Support Hilvana".
- **`TERMS.md`** (new). **`PRIVACY.md`** and the web's privacy dialog say what a license sends and what is kept.
- **MCP instructions** (after Glama's review mentioned gaps):
  - The step list now comes from the recipe schema; it was missing sign, fillForm, crop, flatten, sanitize and others. The destructive list now comes from `DESTRUCTIVE_OPS` too.
  - New line on one-step tasks (sanitize, flatten, unlock, compress, OCR, crop…), also in `recipe_run`'s description.
  - New line saying there is deliberately no text extraction (D31), and to use `pdf_to_word` when the person wants to read or edit the text.
- **The assistant stays in test mode** (`AGENT_ENABLED: "test"`). Opening it needs the Polar products and `POLAR_ORG_ID`; steps are in `docs/cobro.md`.
- **Tests:**
  - Worker: Pro with hourly checks, fair use and a week of grace; packs counted by Polar and refused when empty; malformed and unknown keys; separate pools; `/api/license`; owner-only stats.
  - MCP: the instructions.
  - e2e: paste, check, send and remove a license; the free guide stops counting; out of free plans with a pack; an empty pack.

## 0.26.0 · 2026-12-03

**PDF to Word (F-08).** A PDF becomes an editable `.docx`, on the device, in the web, the CLI and the MCP.

- **What it rebuilds:**
  - paragraphs (wrapped lines joined, hyphenated words rejoined, alignment);
  - headings as Word's Heading 1–3, so the navigation pane works;
  - bulleted, numbered and lettered lists with hanging indents;
  - tables with rules: merged cells, per-cell borders and shading;
  - tables without rules: three or more lines whose cells line up in three or more columns;
  - pictures in place (large photos as JPEG, the rest as PNG);
  - font (Carlito → Calibri, Arimo → Arial, Tinos → Times New Roman…), size, bold, italic and color;
  - page size, margins and spacing, one page break per PDF page.
- **Scans:** a page with no text comes out as a picture, and the result says to run OCR first. Damaged pages come out blank and are listed.
- **Web:** "PDF a Word" / "PDF to Word" in Convert, with a page choice.
- **CLI:** `hilvana to-word <file.pdf> [--pages <range>] [-o <out.docx>]`.
- **MCP:** `pdf_to_word` writes the `.docx` inside the allowed folders and returns counts only, never the text. The folder guard now accepts `.docx` outputs for this tool only.
- **Core:** `pdfToWord()` and a small `.docx` writer (`buildDocx`), with no new dependencies (fflate was already there).
- **Fix for Node 20 (and older browsers):** pdf.js moves buffers with `ArrayBuffer.prototype.transferToFixedLength`, which Node 20 lacks. Without it, pdf.js silently stopped reading a page's drawing at the first text, so rules and pictures went missing (also for redaction's image and shape checks). Core now adds it where missing, next to the `Promise.withResolvers` shim. The Node 20 CI caught it.
- **Robustness:** pictures over 40 megapixels are skipped (one pdf.js test file has four 150-megapixel masks), and pdf.js returns pictures as pixels rather than browser bitmaps.
- **Tests:**
  - core: synthetic PDFs with a heading, a wrapped paragraph, color, a list, ruled and unruled tables, a picture, a page choice and a scan;
  - MCP: the tool and the manifest;
  - e2e: download and open the `.docx` without network; the OCR note for scans. This test caught the bitmap problem in the browser.
  - A crash sweep over the 1,089 PDFs of the pdf.js corpus (none crash; encrypted and broken files give `PASSWORD_REQUIRED` or `INVALID_PDF`) and a round trip of 60 Apache POI documents, compared side by side in LibreOffice.
- Docs: `docs/pdf-a-word.md`; the roadmap marks PDF → Word done and the agent as tested live.

## 0.25.1 · 2026-12-03

Polish from testing the integrated agent against the real model (12 plans with gpt-oss-120b).

- **The agent says when it changed the plan.** If the engine rejects the first plan and the model's retry changes it, the plan now opens with: "The assistant adjusted the plan, because the first one did not fit your files. Check that it is still what you asked for:", followed by the engine's objections. The trigger was "merge both and remove page 6" on 5 pages: the retry silently dropped the removal.
- **Page ranges in words**, in every tool's plan, the CLI and the MCP:
  - "1,last" reads "page 1 and the last" ("la página 1 y la última");
  - "3-last" reads "pages 3 to the last";
  - "last-1" reads "the second to last page";
  - "odd" reads "odd pages".
  - New `describePages()`. Expressions it doesn't recognize are shown as written.
- **No "Merge every PDF" line for a single PDF.** The engine's implicit merge does nothing with one PDF, so the plan no longer shows it. The shown numbers now match the recipe's own step numbers. It still shows when there are several files, or when a Word file is converted.

## 0.25.0 · 2026-12-02

**Place the signature where it belongs.** For a lease or any form with a fixed signing line, a corner is not enough.

- **Sign shows the page the signature goes on, with the signature on top.**
  - Drag it to the exact spot; drag its corner to change its size.
  - With the keyboard: arrows move it (faster with Shift), + and − resize it.
  - The spot is read aloud and shown in millimetres from the left and top edges.
  - The preview is the first page the signature goes on. With several pages, it goes in the same spot on each.
  - Picking a corner in "Position" goes back to corners.
- **Recipes: `sign` takes `x` and `y`**, in points from the visible page's left and bottom edges, both or neither. Saved recipes keep the spot, so the next contract of the same model is signed in the same place.
  - The engine places it exactly there, accounting for turned pages and the crop box, as the preview does.
  - With an exact spot, the width is no longer reduced by the 36 pt corner margins.
- **The integrated agent's schema leaves `x` and `y` out:** it never sees the page. Its measured prompt is unchanged (the pinned hash test passes).
- **Tests:**
  - core: the exact spot, including a page turned 90°;
  - recipes: x and y go together;
  - e2e: drag and resize until the PDF has the signature within 5 pt of where it was dropped; keyboard; preview page and multi-page note.

## 0.24.2 · 2026-12-02

Fix: **results could not be saved on iPhone.**

- **What was wrong:** each result was a `<a download>` link to a `blob:` URL. iOS often ignores those, above all when Hilvana is opened from the home screen.
- **Phones and tablets now get "Save or share"**, which opens the system share sheet: "Save to Files", AirDrop, Mail, WhatsApp… It shows when the device has a touch screen and the browser can share files. The ZIP of several results gets it too.
- **"Download" stays next to it**, for browsers where it works. Computers see only "Download", as before.
- **Narrow screens:** the result's buttons get their own row under the file name.

## 0.24.1 · 2026-12-01

Fix: **files stuck on "Reading…" in a tab opened before a deploy.**

- **What happened:**
  - The page loads its engine (the Web Worker) only when the first file is added.
  - The new service worker took over at once and deleted the previous version's cache.
  - A tab still running the old page then asked for an engine file that was in neither the cache nor the site.
  - The page never noticed, so the files said "Reading…" forever.
- **The service worker now keeps the previous version's files** next to the current ones, and drops anything older. It looks in the current version first, so updates still arrive. Cache names carry the build time, so "previous" is well defined.
- **If the engine still cannot start, the page says so** ("Hilvana was updated while this page was open. Reload the page and add the files again."), on every waiting file and job.
- **New tests in `e2e/lifecycle.spec.ts`:**
  - an old tab after a deploy (it failed on the previous code);
  - an engine that cannot load;
  - three deploys in a row, keeping only the previous version.

## 0.24.0 · 2026-12-01

PRD F-12: **Ask in words**, the integrated agent's web interface (`docs/agente-integrado.md`, steps 3 to 6). It ships behind a switch: it shows only when the build sets `VITE_AGENT=true`, or in a browser that holds the Worker's test key.

- **The flow:**
  1. Describe what you want ("merge these, drop the cover, number the pages").
  2. Hilvana asks `/api/plan` for a recipe, sending only the request and, per file, name, kind, pages, size, scanned and protected.
  3. The engine checks the recipe against the real files with `plan()`. If it rejects it, the model gets one retry with the engine's messages.
  4. The plan is shown step by step. Destructive steps are marked and need a tick before running.
  5. It runs in the browser like any tool, and can be saved to My recipes.
- **Questions and limits:**
  - The model can ask a question; the person answers in place.
  - "Unsupported" requests and every Worker error (off, rate limit, monthly cap, stale tab, offline) get a plain message.
- **Privacy (D19, D20):**
  - "Hide file names" sends aliases and maps them back.
  - Passwords for the result are typed on the page and enter the recipe only at run time.
  - A 30-plan monthly guide is counted in the browser; automatic retries don't count.
  - `PRIVACY.md` and the web's privacy dialog say what travels, to whom, and what Cloudflare Workers AI keeps (nothing; no training).
- **Tests:**
  - `e2e/agent.spec.ts` checks each request body: no 32-byte run from either document, no password, only the allowed fields.
  - The flows, plus an axe check of the panel.
  - The e2e network guard now allows `/api/plan` and nothing else.
- **Size:** the agent's code loads only when its tool opens: 34 KB gzipped, apart from the main bundle.
- **Assumption to measure:** the harness measured one turn. Two-turn cases (after a question or a rejected recipe) should join it before the next `PROMPT_VERSION`.

## 0.23.0 · 2026-12-01

PRD gap F-23: **iPhone photos (HEIC) to PDF**, on the web.

- **Images to PDF accepts HEIC** (and AVIF). Photos become JPEG in the page, upright and cropped as the camera meant, before the engine sees them. Nothing leaves the device.
  - Safari decodes HEIC itself.
  - Chrome and Edge use WebCodecs with the system's HEVC decoder (Mac, Windows with HEVC, Android, ChromeOS; on Linux, only with VA-API).
  - Where no decoder exists (Firefox, or Chrome without HEVC), the photo says what to do: open it in Safari, or share it as JPEG.
- **No LGPL code and no bundled HEVC decoder.** Every browser HEIC library bundles libheif and libde265 (LGPL-3.0), and the `heic` Rust crate is AGPL-3.0. Hilvana instead reads the HEIF container with its own MIT code (`packages/web/src/heif.ts`): grids, identity items, crop, rotation, mirror, and a thumbnail marked as primary. The system decoder handles the HEVC tiles. The reader was checked against Nokia's 63 HEIF conformance files: 47 match libheif pixel for pixel, 4 that libheif cannot open read fine, and 12 (sequences, AVC) are refused clearly.
- **CLI and MCP**: a HEIC photo gets `HEIC_NOT_SUPPORTED`, which points to the web or to JPEG, instead of "must be PNG or JPEG". `@hilvana/core` exports `isHeif()`.
- **Web fix**: PNG and JPG files now show their thumbnail in the file list (it was set after the list item appeared and never shown).

## 0.22.0 · 2026-12-01

PRD gap F-09: **rename with patterns**.

- **Output names** (`output.filename`) take new parts besides `{name}` and `{date}`:
  - `{date:YYYYMMDD}`, `{date:YYYY-MM}`…: the date in the chosen format.
  - `{n}` / `{n:3}`: the position in a batch, optionally padded.
  - `{pages}`: the page count.
  - `{part}`: places a split part's range anywhere in the name.
  - `{title}`: the document's title.
  - `{field:<name>}`: a form field's value. It takes the value the recipe filled in, even once the form is flattened, and otherwise the value already in the file.
  
  An empty value takes its separator with it. Unknown parts are refused when planning (`FILENAME_PATTERN`).
- **Privacy (M3)**: `{title}` and `{field:…}` copy document content into the name. They are filled on the device in the CLI and the web. The MCP server refuses them (`CONTENT_IN_NAME`), because there the result's names come back to the model.
- **Web**: Mis recetas has a **File names** field. It overrides the saved recipe's name pattern for one run and lists the parts.
- The integrated agent's schema keeps the output-name description its harness measured (`MEASURED_FILENAME_DESCRIPTION`), so the pinned prompt does not change.
- `@hilvana/core`: `formValues()` reads form values, for use on the device only.

## 0.21.1 · 2026-12-01

Damaged files found by running every operation on the 200 real PDFs of the pdf.js corpus. All 11 operations now finish on all of them. The only exceptions are files that need a password, which say so.

- **Pages whose `/Parent` is not the page tree** (`filled-background.pdf`): pages pointed at the catalog. Every inherited attribute failed ("Parent.ascend is not a function"), so every operation failed, `inspect` included. The page tree is now repaired when a file is opened: each node points back at the node that lists it.
- **An encrypted, damaged file no longer hangs** (`encrypted-attachment.pdf`). When the protection could not be read, opening the file retried forever, and `rotate`, `compress` and every other operation never finished. It now stops at once with `ENCRYPTED`, as `inspect` already did.
- **Pages pdf.js cannot read no longer fail crop and the KDP check** (`issue22011.pdf`, `poppler-90-0-fuzzed.pdf`). They are reported as unmeasured instead. Crop leaves them as they are and says so; the KDP check gives a warning (`KDP_UNMEASURED`) asking to look at them in KDP's previewer.
- **Automatic crop accepts pages already smaller than half an inch** (`issue4402_reduced.pdf`, a 28 pt strip): it trims what it can and keeps the rest. Fixed margins that would eat the page are still refused.

## 0.21.0 · 2026-12-01

PRD gap F-28: **extract images**.

- **@hilvana/core**: `extractImages()` returns the images a PDF embeds, each image once (the first page that shows it), in the pages chosen.
  - JPEG photos come out with their original bytes: no quality loss. Other images are decoded and saved as PNG: gray, RGB, CMYK, indexed colors and 1, 2 or 4-bit images, with transparency when they have a soft mask.
  - Formats decoded with pdf.js: JBIG2, CCITT fax and JPEG 2000 (common in scans and archives), CMYK JPEGs (Adobe stores them inverted), and images with a /Decode array. pdf.js names the object it decoded, so each image is matched exactly. Its WebAssembly decoders load from `node_modules` in Node and from the site's own copy on the web.
  - Images under 32 pixels a side (lines, dots) are left out (`minSize`). Images a page declares but never draws are not reported.
  - Checked on the 200 real PDFs of the pdf.js corpus: 401 images, no crashes. The no-network test runs it, JPEG 2000 included.
- **CLI**: `hilvana extract-images <file.pdf> [--pages] [--min-size 32] [-o <folder>]`. By default the images go to a `<name>-imagenes` folder next to the PDF.
- **Web**: new **Extract images** tool (`#/extract`). Each image is a file with its thumbnail and size, plus a .zip. It says so when a PDF has no images.
- It is not a recipe step or an MCP tool. Its result is images, not a PDF, and the agent must not receive page content.
- `encodePng()` is exported: a small PNG encoder on fflate.

## 0.20.0 · 2026-11-30

PRD gaps F-25, F-26 and F-27: three tools that keep the privacy promise.

- **Crop pages** (`crop` step, `hilvana crop`, web tool «Recortar páginas»).
  - Cuts fixed margins, in millimeters, measured on the page as it is shown (rotated pages included), or trims to what each page draws (`auto`). Form fields and comments count as content.
  - Pages become smaller (MediaBox and CropBox), as in Smallpdf and iLovePDF. No side goes under half an inch, and blank pages are left alone.
  - What falls outside is **hidden, not deleted**. The plan says so and points to redaction.
- **Flatten** (`flatten` step, `hilvana flatten`, web tool «Aplanar formularios»).
  - Form fields and annotations are drawn into the page with their own appearance, then removed: the result looks the same and can no longer be edited.
  - Links stay. Hidden annotations and comment pop-ups go. It needs confirmation.
- **Sanitize** (`sanitize` step, `hilvana sanitize`, web tool «Sanear PDF»).
  - Removes scripts and automatic actions (`/AA`, `/OpenAction`, document JavaScript), embedded files, and links or actions that leave the document (web addresses, other files, programs, form submission).
  - Their objects are deleted from the file, not only unlinked. Links inside the document stay. It needs confirmation.
- **`inspect()` / `pdf_inspect` report active content**: `active: { javascript, attachments, externalLinks }`, counts only, never code, names or addresses. The CLI's `inspect` shows it too.
- **KDP margins** are measured on page content only: pdf.js no longer adds annotation appearances, which it placed at the wrong spot.
- The integrated agent does not offer the new steps yet (`PLANNER_LATER_OPS`), so the prompt the harness measured stays pinned. The no-network test covers all three.

## 0.19.1 · 2026-11-29

Found by preparing a real book interior exported from a web app.

- **KDP: browser headers and footers are now reported** (`KDP_BROWSER_HEADERS`, an error). A PDF printed from Chrome, Edge, Firefox or Safari with "Headers and footers" on carries the date and time, the page title, the page's web address and a counter like "3/21" at its edges. `kdpPrepare` could only shrink them into the margins, so they would have been printed in the book, and the counter would have been wrong once blank pages were added. The check needs two of these signs (address, date with time, a counter matching the page number) at the same page's top or bottom edge, on at least half the pages with text. An author's website or a plain page number in a running footer is not reported. The report names only the kinds of sign found, never the text, so agents still see structure, not content.
- README: the status line no longer says "v0.1".

## 0.19.0 · 2026-11-29

- **Web**: new **PDF to images** tool (`#/toimages`).
  - Saves the chosen pages as JPG or PNG at 72, 150 or 300 ppi, one file each, plus a .zip. It is meant for previews, social posts, a book's Amazon listing, or sending a single page.
  - Pages are drawn in the browser with pdf.js, one at a time, on a white background. The images carry no metadata.
  - Very large pages are limited to 6000 pixels a side.
  - Result rows show each image as its own thumbnail, with its size in pixels.
  - The web's page expressions (`pagesOf`) follow the engine's exactly: a property test compares them over 500 cases.
  - Not in the CLI or MCP: drawing pages in Node needs a native module, and agents must not receive page images.

## 0.18.2 · 2026-11-29

Found by testing the IRS W-9 through the Claude Desktop extension.

- **A filled form keeps its field labels.** Labels read from an XFA template were lost when the XFA part was dropped, so reopening the filled W-9 showed `f1_1[0]` again. They are now kept as each field's standard tooltip (`/TU`), which Acrobat and screen readers show too.
- **Messages and step descriptions name fields by their label:** "El valor para «Últimos 4 dígitos» supera los 4 caracteres…" instead of `"topmostSubform[0].Page1[0].SSN[0].f1_13[0]"`. Field names stay in quotes when a form has no labels.
- "1 campos" now reads "1 campo".

## 0.18.1 · 2026-11-28

Found by testing with a real government form, the IRS W-9 in Spanish (Adobe LiveCycle, XFA).

- **Readable labels for XFA forms.** Their fields are named like `topmostSubform[0].Page1[0].f1_1[0]` and carry no description in the AcroForm. Hilvana now reads each field's tooltip or caption from the XFA template (`xfaLabels()`, new `xfa.ts`) and matches it to the AcroForm name with the same naming XFA uses. On the W-9, all 23 fields get their label, for example "1. Nombre de la entidad/del individuo…" or "Últimos 4 dígitos". This applies on the web, in the CLI and in `pdf_inspect`.
- **Adobe usage rights (`/Perms /UR3`) are no longer reported as a digital signature.** Forms from the IRS and other agencies carry them so the free Reader can save them, and Hilvana warned "this PDF is digitally signed". Filling a form now removes them, as every other operation already did: a changed file would make Reader complain that its extended features are no longer available.
- pdf-lib's "Removing XFA form data" notice is no longer printed when inspecting or filling an XFA form.

## 0.18.0 · 2026-11-28

- **Web**: new **Fill in a form** tool (`#/form`).
  - One input per PDF field, of the kind the field asks for: text (with its limit), multiline text, dropdown, radio buttons, single or multiple list, and check box. Read-only and signature fields are shown but disabled.
  - Only the fields the person changes go into the recipe; the rest keep what the PDF already says, which the page never reads out.
  - The form can be flattened, and the PDF's own field descriptions are used as labels.
  - Like every tool, it runs on the device with no external requests. WCAG 2.1 AA is checked.
- **@hilvana/core**: `FormFieldInfo.label` takes the field's description in the form (`/TU`), the human label when fields are named like "Text1". The CLI shows it in `hilvana form`.

## 0.17.0 · 2026-11-28

- **Forms** (decision D29: a gap that keeps the privacy promise):
  - **@hilvana/core**: `inspect()` now returns `form.fields`: name, type, pages, options, required, read-only, character limit, and whether a field already holds a value. It never returns the values themselves. `fillForm()` fills text fields, check boxes, radio buttons, dropdowns and lists, and can flatten the form. Every value is checked first. Values outside the standard font are drawn with the bundled fonts, and multiline fields with automatic size get a size that fits.
  - **@hilvana/recipes**: new `fillForm` step. `plan` checks each value against the real form and refuses unknown, read-only and signature fields, wrong types, options the form does not offer (matched without case or accents) and text over the limit. It warns about overwritten values, required fields left empty, and XFA forms. Only `flatten` needs confirmation (`isDestructive()`). The integrated agent does not offer the step yet (`PLANNER_LATER_OPS`), so the prompt the harness measured stays pinned.
  - **CLI**: `hilvana form <form.pdf>` lists the fields. With `--values values.json` or `--set field=value`, and optionally `--flatten`, it fills them.
  - **MCP**: `pdf_inspect` describes the form, and `recipe_run` fills it.
  - The no-network test covers forms too.

## 0.16.3 · 2026-11-28

- **No-network test** (decision D32): `packages/recipes/test/no-network.test.ts` runs every capability in a Node process where any socket, DNS lookup, HTTP request or fetch throws (`scripts/deny-net.mjs`). That covers Word to PDF, merge and stamps, image and certificate signatures, MozJPEG compression, OCR with the bundled models, redaction, protection and unlock, split, and KDP. It passes with no connection attempt, so "nothing leaves your machine" is now checked in CI.
- **@hilvana/core**: redaction, text search, text layers and KDP checks accept Node `Buffer`s, as `fs.readFile` returns them. Before, pdf.js refused them. The MCP server and CLI already converted their inputs; library users did not.
- **Positioning** (decisions D29 and D30): Hilvana is described as "verifiable PDF recipes, on your machine", with Amazon KDP as the first named use case. This applies to the README, the npm package, the MCP registry entry (`server.json`), the Claude Desktop extension manifest and `docs/distribucion-mcp.md`.

## 0.16.2 · 2026-11-28

- **@hilvana/office**: math symbols are now actually drawn. In 0.16.1, «≥» was in the PDF's text, so search and copy worked, but it printed as a blank. Noto Sans Math builds ≥ ≤ ± ≈ from composite glyphs, and pdf-lib's font subsetting writes them broken. The package now ships `fonts/hilvana-math-400-normal.woff`, built by `scripts/fonts/build-math-font.py`:
  - Noto Sans Math (OFL-1.1) cut down to mathematical symbols, 120 KB;
  - composite glyphs flattened;
  - glyph data padded so pdf-lib's subsets stay valid.
  
  A test now checks that every embedded glyph has an outline, not only that the text is there. `@fontsource/noto-sans-math` is now only a build-time dependency.

## 0.16.1 · 2026-11-28

Found while testing the Claude Desktop extension on Windows with real files.

- **@hilvana/recipes**: a recipe with one PDF no longer rewrites it in its implicit merge. Later steps see the file you gave, which fixes two notes:
  - Compression reported "could not make the file smaller" on a file that went from 524 KB to 390 KB. The saving had come from the rewrite, before compression ran.
  - `kdpPrepare` removed the bookmarks and metadata without saying so. The note now says "Se quitaron los marcadores y los metadatos."
- **@hilvana/office**: math symbols (≥ ≤ ≠ ≈ ± ∑ →…) are now drawn with Noto Sans Math (OFL-1.1). It is a fallback limited to mathematical symbols, embedded only with the glyphs used. Before, they printed as "?".
- **Word warnings name the characters** that printed as "?", for example «✅» (U+2705), instead of "for example, emoji". New: `missingChars` in `wordToPdf` results and `wordWarning()` in `@hilvana/recipes`.

## 0.16.0 · 2026-11-28

- **hilvana-mcp, distribution** (decision D28, [docs/distribucion-mcp.md](docs/distribucion-mcp.md)):
  - **Claude Desktop extension** (`hilvana-mcp-<version>.mcpb`, MCPB manifest 0.4). Claude Desktop asks which folders Hilvana may use. The extension carries everything, the OCR engine and models included, has no native modules (one bundle for macOS, Windows and Linux) and runs on Claude Desktop's Node.js. Built by `scripts/build-mcpb.mjs` from the same tarballs npm publishes. `scripts/mcpb-smoke.mjs` installs it as Claude Desktop does and runs OCR offline.
  - **Official MCP registry** as `io.github.gethilvana/hilvana` (`server.json`, `mcpName` in the package). It lists both the npm package and the `.mcpb`.
  - The release workflow attaches the `.mcpb` and its SHA-256 to the GitHub release and publishes to the registry with GitHub OIDC. No tokens are stored. `mcp-publisher` is pinned and its Sigstore signature is verified.
  - Folders can be passed as bare arguments (`hilvana-mcp --lang es ~/PDFs ~/Libros`), as bundles and the registry pass them. `--root` still works.
- `PRIVACY.md` covers the extension.

## 0.15.0 · 2026-11-28

- **Web**: new **Prepare for KDP** tool (`#/kdp`, decision D27). It checks a book interior (PDF or Word) against Amazon KDP's print requirements while you choose binding, trim size, ink and bleed, shows each finding with its pages, and downloads the fixed interior, checked again. Defaults to 8.5 × 11" paperback without bleed, black on white. Runs on the device like every tool; no request leaves the page.
- **@hilvana/recipes**: KDP findings name the fix through placeholders. `kdpGoals()` takes `hints` and the engine takes `kdpHints`, so the web says "Prepare for KDP" where the CLI and MCP say `kdpPrepare` and `--fix`. The CLI and MCP wording is reworded slightly (for example "They are fitted with the kdpPrepare step (or --fix in the CLI).").
- **@hilvana/core**: exports `KDP_TRIMS`, the trim sizes KDP offers by binding.

## 0.14.0 · 2026-11-28

- **@hilvana/core**: compression encodes JPEG with **MozJPEG** (WebAssembly, `@jsquash/jpeg`, Apache-2.0), on the device in Node and in the browser. jpeg-js stays as the fallback.
  - Scanned documents now come out far smaller with the same readability. Spanish scans at the balanced level: clean 300 dpi at 18.0 % of the original (was 38 %), phone 200 dpi at 54.1 % (was 100 %), skewed 200 dpi at 33.1 % (was 71 %). OCR word F1 after compressing stays at the original's level: 94.5 % against 94.1 %. Ghostscript `/ebook`: 26.2 %, 101.4 % and 100.7 %.
  - Gray images stay gray, with one-channel JPEGs, instead of becoming color.
  - JPEGs wrapped in Flate (`[/FlateDecode /DCTDecode]`) are now recompressed.
  - The `max` level and the low end of the target-size ladder use higher JPEG quality, so small print stays as readable as before while files are a third smaller.
  - pdf.js corpus median: 83.0 % of the original (was 94.5 %; Ghostscript 52.4 %).
- **Benchmark**: new "Compresión de escaneos" task. It compresses the synthetic scans and reads them again with OCR, so size and legibility are measured together.

- **Integrated agent, server side** (`packages/worker`, not published; `docs/agente-integrado.md`, section 10):
  - `POST /api/plan` on the web's own domain turns a request into a plan with Workers AI. It uses gpt-oss-120b until 80 % of the monthly cap, then gpt-oss-20b, and pauses at the cap. If 120b fails or takes longer than 20 s, it tries 20b once.
  - The monthly total spent lives in a Durable Object and is the only state kept. Without a working counter, the model is never called.
  - Same-origin check, 5 plans per minute per address, size limits, prompt version check, and only planner fields forwarded. Nothing is logged.
  - Off by default (`AGENT_ENABLED`). The `"test"` mode answers only requests with a secret key, and `scripts/agent-smoke.mjs` checks a live deployment with the harness.
- **@hilvana/recipes**: `@hilvana/recipes/planner` subpath export with only the planner contract and schema, small enough for the Worker.

## 0.13.0 · 2026-11-28

- **@hilvana/recipes**: the planner contract of the integrated agent (`docs/agente-integrado.md`), so the web agent and the agent harness share one implementation:
  - `systemPrompt()`, `userMessage()`, `plannerSchema()` and `PROMPT_VERSION` (2): what a model receives. It sees names, kinds, page counts, sizes and whether each input is scanned or protected, never content. Steps that need a secret are left out of the schema.
  - `readAnswer()`, `parseAnswer()`, `unwrap()` and `outcomeOf()`: read the model's answer (recipe, question or unsupported).
  - `aliasInputs()`: replaces file names with aliases for "hide names" (decision D19) and maps them back in the recipe.
  - A test pins the prompt to the version the harness measured, so the prompt cannot change without a new version and a new run.
- **Agent harness** ([docs/agent-benchmark.md](docs/agent-benchmark.md)), the test that picks the integrated agent's model provider (PRD decision D9b):
  - 150 requests in Spanish and English: every step, multi-step requests, file names that carry instructions, cases that need a question, and cases Hilvana cannot do.
  - A grader that checks each answer with `plan()` on stand-in files and compares its meaning, not its spelling. It also fails answers that repeat a password or add steps nobody asked for.
  - Runners for Workers AI, Groq, Anthropic, OpenAI, Mistral, Gemini, OpenRouter and a local Ollama. Results go to `bench/results/agent/`, and the results table updates itself.
  - Prompt v2 closes the contract gaps the first run showed (which inputs have text, where `output` goes, no certificate signatures offered, merge first, protect versus unlock).
  - 40 held-out requests (`bench/agent/holdout.mjs`) that are never used to tune the prompt.
  - Progress is saved after every answer and resumes after a quota limit; partial results are never published; results are kept per prompt version; `--regrade` applies documented grading changes to earlier runs.
  - Results (Workers AI, × 3): with prompt v2, gpt-oss-120b 96.4 % (held-out 95.8 %) and gpt-oss-20b 94.4 % (held-out 94.2 %), up from 90.9 % with v1. Low reasoning effort drops to 86.7 %. PRD decision D9b: 120b as the main model, 20b near the spending cap, Groq as fallback.

## 0.12.0 · 2026-11-26

- **Amazon KDP print books** ([docs/kdp.md](docs/kdp.md)), paperback and hardcover:
  - **@hilvana/core**:
    - `kdpCheck()` reports what KDP would reject, by page. It covers page size (trim plus bleed), page count by binding, trim and ink, margins and gutter by page count (left on odd pages, right on even ones), unembedded fonts, images under 300 DPI at their printed size, transparency, annotations, bookmarks, metadata, encryption and rotated pages.
    - `kdpPrepare()` fixes what can be fixed safely:
      - pages scaled to the trim size without distortion;
      - content moved or scaled into the margins (without bleed);
      - an even page count, and optionally KDP's minimum;
      - annotations, bookmarks and metadata removed.
    - `kdpPageRange()` and `kdpMargins()` expose the specification.
  - **@hilvana/recipes**: new destructive `kdpPrepare` step and `kdp` goal. The result of a `kdpPrepare` step is checked automatically, and `RunResult.kdp` carries the report.
  - **hilvana**: `kdp` command (`--trim`, `--binding`, `--bleed`, `--ink`, `--fix`, `--pad`, `--no-fit`, `--json`); it exits with 1 while KDP would reject the file.
  - **hilvana-mcp**: read-only `kdp_check` tool.
- **Benchmark**: Ghostscript (`/ebook`) joins qpdf as a local reference for compression (decision D15). Hilvana's balanced level reduces far less (median 94.5 % of the original vs 52.4 %), which is now on the roadmap.

## 0.11.0 · 2026-11-26

Fixes for the confirmed findings of the 2026-11-24 audit (response: [docs/qa/auditoria-2026-11-24.md](docs/qa/auditoria-2026-11-24.md)).

- **@hilvana/office**:
  - `engine: 'auto'` also switches to LibreOffice for `MISSING_GLYPHS`, `COLUMNS_IGNORED` and `CONTENT_TALLER_THAN_PAGE` (findings 1, 2 and 4). `CONTENT_LOSS` is exported.
  - Tables without `<w:tblGrid>` take their column widths from the cells' `<w:tcW>` (finding 3).
  - Custom tab stops (left, center, right; decimal as right), inherited through styles and clearable (finding 7).
  - Headers and footers taller than their margin push the body instead of printing over it (finding 8).
  - Each section keeps its own header and footer; a section without them inherits the previous one's, and the first has none (finding 9).
  - Font files are read once per process (finding 20).
- **@hilvana/core**:
  - `stripMetadata` removes XMP metadata streams on pages, images, forms and fonts, not only the document's. `PdfInfo.xmpStreams` counts them and `hasMetadata` includes them (finding 6).
  - `imagesToPdf`: landscape images get landscape A4/Letter pages; JPEG EXIF orientation 3, 6 and 8 is applied (finding 13); damaged images raise `UNSUPPORTED_IMAGE` (finding 16). New `jpegOrientation()`.
- **@hilvana/recipes**: split parts with the same name get " (2)", " (3)" instead of overwriting each other (finding 15).
- **hilvana-mcp**: `pdf_inspect` returns `metadataFields` (which fields are set) instead of their values (finding 5).
- **hilvana**: `inspect` reports XMP metadata blocks. **Web**: *Quitar metadatos* shows XMP blocks.

## 0.10.0 · 2026-11-26

- **@hilvana/core**: `removeProtection(bytes, password?)` returns the document as it is, without encryption or usage restrictions: pages, bookmarks, forms and metadata stay. Signatures lose their cryptographic part, as with every change.
- **@hilvana/recipes**: new `unlock` source step (first step, exactly one PDF). New codes `UNLOCK_ONE_PDF` and the warning `NOT_PROTECTED`.
- **hilvana**: `unlock` command (`--password` or `HILVANA_PDF_PASSWORD` when the file needs one).
- **hilvana-mcp**: saved recipes. Recipe `.json` files in `~/.hilvana/recetas`, or the folder given with `--recipes` / `HILVANA_RECIPES`, are listed with the new `recipe_list` tool and as `hilvana://recipes/{id}` resources, and run with `saved: "<id>"` in `recipe_plan` and `recipe_run`. The folder is only read; passwords in a recipe are never shown and recipes that need one are refused. The password hint now points to the new unlock tools.
- **Web**: new *Quitar contraseña* tool (group *Reducir y proteger*). It takes one PDF, asks for its password in the file row when it needs one, and says when there is nothing to remove.

## 0.9.0 · 2026-11-22

- **Public benchmark** (`npm run bench`, [docs/benchmark.md](docs/benchmark.md)). It runs on 130 Word documents from Apache POI and 200 real-world PDFs from pdf.js, both fetched at pinned commits with SHA-256 checksums. It adds 12 synthetic Spanish statements, invoices and letters scanned under 5 conditions, with their exact text. Native Tesseract, LibreOffice and qpdf serve as local references. It measures OCR, redaction, Word conversion, operations on real PDFs and compression.
- Fixes found by the benchmark, each with a test:
  - **@hilvana/core**: the `email` pattern finds addresses as OCR mangles them ("@" read as "(D", "0", "Q", "O" or dropped). A name term also catches user names and addresses built from it (`ana.perez`, `ana.64`). Page resources stored as a stream, or broken font entries, no longer make operations fail. `PdfInfo.missingPages` reports pages a damaged file declares but cannot be read, and plans warn about it (`MISSING_PAGES`).
  - **@hilvana/office**: the OCR text layer keeps every word, even doubtful ones, so mangled e-mail addresses (confidence near zero) stay searchable and can be redacted. On the benchmark, sensitive data left readable after redacting phone scans went from 8 of 60 to 0. Word documents with no-break spaces or paragraphs with no text no longer fail. Table rows and cells inside content controls are kept.

## 0.8.0 · 2026-11-22

- **@hilvana/office**: OCR on the device, with Tesseract compiled to WebAssembly (`tesseract-wasm`, BSD-2-Clause) and the Spanish and English models (Apache-2.0, from `@tesseract.js-data`). `makeSearchable(bytes)` reads the pages that have no text and adds an invisible text layer, so the PDF looks the same but its text can be searched, copied and redacted. It handles JPEG and Flate scans, 1-bit ones included, and rotated pages. `recognize()` and `placeWords()` support surfaces that render pages themselves. In Node, the engine and models load from the installed packages, with no network.
- **@hilvana/core**: `pagesWithoutText()`, `scannedImages()` (the scans on a page, decoded, with their position) and `addTextLayer()`.
- **@hilvana/recipes**: new `ocr` step (`language`, `force`). A `redact` step after it finds the scan's text and also paints over its pixels.
- **hilvana**: `ocr` command (`--language spa|eng`, `--force`).
- **hilvana-mcp**: the instructions describe the `ocr` step.
- **Web**: new *Reconocer texto (OCR)* tool in *Convertir*. The page draws one page at a time and the worker reads it, so memory stays flat on phones, and every scan format the browser can display is readable. The engine and models (about 4 MB per language) come from the site itself and are cached for offline use. The *Tachar información* search suggests OCR when a scan has no text.

## 0.7.0 · 2026-11-22

- **@hilvana/core**: real redaction. `redact(bytes, { areas })` removes what lies under each area from the file instead of covering it:
  - the glyphs (OCR text layers included), while the text around them keeps its place;
  - the pixels of images, transparency masks included (images it cannot edit are removed whole);
  - shapes inside the area, and the annotations and form values over it;
  - thumbnails and accessibility tags.

  It then draws the boxes and reads the result back. A page that still shows text inside an area gets a stricter pass, and if text is still there it throws `REDACTION_INCOMPLETE` instead of returning the file. `findText(bytes, { terms, patterns })` finds words and numbers (ignoring case, accents and separators in numbers) and emails, card numbers (checked with Luhn), long account or ID numbers (amounts are left alone) and phone numbers, and returns the areas that cover them. Built on a new content-stream reader that keeps byte spans.
- **@hilvana/recipes**: new destructive `redact` step (`terms`, `patterns`, `areas`). Its description does not repeat the text being redacted. New codes `NOTHING_TO_REDACT`, `REDACTION_UNSUPPORTED`, `REDACTION_INCOMPLETE`.
- **hilvana**: `redact` command (`--find`, `--pattern`, `--area page:x,y,w,h`, `--list`).
- **hilvana-mcp**: the instructions describe the `redact` step.
- **Web**: new *Tachar información* tool. It searches as you type, outlines the matches on a large page view where you can draw areas (for scans, photos and signatures), and reports what was removed and checked. The page no longer loads the engine on the main thread: since 0.5.0 it was bundled there by mistake (1.8 MB to 0.5 MB); a test now guards it. Inside the worker, pdf.js uses its modern build.

## 0.6.0 · 2026-11-22

- **@hilvana/recipes**: batches. `planBatch()` and `runBatch()` apply one recipe to each PDF or Word input separately, sharing the other inputs (a signature image). A document that fails does not stop the others; output names are made unique. Recipes that name documents or build from images cannot run as a batch (`BATCH_NAMED_FILES`, `BATCH_FROM_IMAGES`).
- **hilvana**: `run --each` writes one result per document into the `-o` folder, and reports which documents failed (exit code 1).
- **hilvana-mcp**: `each: true` in `recipe_plan` and `recipe_run`.
- **Web**: *Guardar receta* on every result, and a new *Mis recetas* tool (group *Automatizar*) that applies a saved recipe to each file or to all of them merged, asks for the image a signing recipe needs, and imports and exports recipes as `.json`. Recipes are kept only in this browser, without the names of the files they were made with; recipes that need a certificate or a password are never saved.

## 0.5.1 · 2026-11-22

- **@hilvana/core**: signing a PDF that is both protected and already signed (like bank statements that are signed and restricted) no longer drops its earlier signatures. The document is signed as it is, encryption included, so the earlier signatures stay valid and the protection is kept (`CertificateSignResult.protection`); `openPassword` opens one that needs a password. This works around an issue in `@libpdf/core` 0.5 that rewrote objects read from encrypted files, re-encrypting earlier signature values and adding a revision after the new signature. The decryption library's false alarms about signature values no longer reach the console.
- **@hilvana/recipes**: in that case the plan says the protection is kept (`PROTECTION_KEPT`) instead of saying it is removed, and the goals are checked by opening the result with the input's password.
- **hilvana** (`certify`) and **Web** (*Firma digital*): same behavior; the web file row says the protection is kept.

## 0.5.0 · 2026-11-21

- **@hilvana/core**: `protect(bytes, opts)` encrypts with AES-256, with a password to open and/or usage restrictions (print, copy, modify). `signWithCertificate(bytes, opts)` signs with a `.p12`/`.pfx` certificate (RSA or elliptic curve, legacy `.pfx` included), PAdES B-B, entirely on the device: no time-stamping server. It appends the signature without rewriting the file, so earlier signatures stay valid, and draws an optional visible line only on documents with no signatures yet. `readCertificate()` describes who signs, the issuer and the validity. New error codes `INVALID_CERTIFICATE`, `WRONG_CERTIFICATE_PASSWORD`, `CERTIFICATE_EXPIRED`, `CERTIFICATE_NOT_YET_VALID`. Signatures are checked in tests with Poppler's `pdfsig`, an independent validator.
- **@hilvana/recipes**: new last-only steps `protect` and `signDigital`; a recipe can end with at most one of `split`, `protect` and `signDigital` (`FINAL_NOT_LAST`). Certificates are inputs named `.p12`/`.pfx`, with their password in `InputFile.password`. `plan()` opens the certificate and returns `signer`, warns about self-signed certificates and rejects expired ones. A recipe with only `signDigital` on one PDF signs it as is (`SIGNATURES_KEPT`). Results protected with a password are opened with it only to check the goals. New `redactRecipe()` and `SECRET_OPS`.
- **hilvana**: `protect` (`--restrict print,copy,modify`; the new password is asked for, or read from `HILVANA_NEW_PASSWORD`) and `certify` (`--cert`, `--reason`, `--location`, `--invisible`, `--pages`, `--anchor`; the certificate password is asked for, or read from `HILVANA_CERT_PASSWORD`). In `run`, `.p12`/`.pfx` inputs use that password.
- **hilvana-mcp**: refuses recipes that need a secret (`signDigital`, `protect` with a password) with `SECRET_NOT_ALLOWED` and a pointer to the web app and the CLI. Restriction-only `protect` is allowed.
- **Web**: new tools *Firma digital* (choose a certificate, see who signs before signing) and *Proteger con contraseña* (password typed twice, permissions). The certificate, its key and passwords stay in the page's memory and are forgotten when leaving the tool; the recipe shown never contains a password. The group is now *Reducir y proteger*.
- **CI**: installs Poppler so signature checks run (and are required) on Linux.

## 0.4.0 · 2026-11-21

- **@hilvana/core**: new `unlock(bytes, password?)`. PDFs with only usage restrictions (no password to open, like many bank statements) are unlocked automatically by `load()` and `inspect()`; PDFs that need a password open with it. RC4 (40/128), AES-128 and AES-256 are supported, through `@libpdf/core` (MIT), loaded only when a file is encrypted. New error codes `PASSWORD_REQUIRED` and `WRONG_PASSWORD`; `ENCRYPTED` now means an unsupported scheme (for example certificate-based). `PdfInfo.protection` says how the file was protected.
- **@hilvana/recipes**: `InputFile.password`; plans warn when restrictions or a password were removed (`UNLOCKED_PERMISSIONS`, `UNLOCKED_PASSWORD`).
- **hilvana**: `--password` (or `HILVANA_PDF_PASSWORD`, kept out of shell history); `inspect` shows the kind of protection.
- **hilvana-mcp**: opens files with only restrictions. It never takes passwords: when a file needs one, it tells the agent how the person can open it themselves.
- **Web**: protected files open on their own or with a password typed in the file row, in the browser only.

## 0.3.0 · 2026-11-21

- **@hilvana/core**: `inspect()` reports `signatures` (digital signatures in the file). Changed files no longer carry broken signatures: a signature covers exact bytes, so after any change readers would show it as tampered. Its visible appearance stays on the page. New `countSignatures()` and `dropSignatures()`.
- **@hilvana/recipes**: plans and runs warn when an input is digitally signed (`SIGNED_INPUT`, Spanish and English).
- **hilvana**: `inspect` shows the signature count; commands that change a signed PDF warn on stderr.
- **hilvana-mcp**: `pdf_inspect` returns `signatures`; `recipe_plan` and `recipe_run` include the warning.
- **Web**: signed files are flagged in the file list and in the result. New third-party notices file (`THIRD_PARTY_NOTICES.txt`), linked from the footer, with the license of every bundled package, font and pdf.js data file.

## 0.2.0 · 2026-11-21

- **@hilvana/recipes**: new `split` step (last step only) that produces one file per range, or per page. `RunResult.outputs` lists every file; `bytes`/`filename` stay as the first output for existing callers. `Plan.outputCount` predicts how many files a recipe makes.
- **hilvana** (`run`) and **hilvana-mcp** (`recipe_run`): recipes that split write their parts into a folder. The MCP server checks every destination before writing any part.
- **Web**: every tool now runs a recipe and shows it, including Split and Word batches.

- **hilvana**, **hilvana-mcp**: `--version` (and the version the MCP server reports to clients) is read from the package, so it can no longer drift from the release. 0.1.1 reported 0.1.0. (D24)

## 0.1.1 · 2026-11-21

Fixes found by the risk-based QA pass of phase 1 ([docs/qa/fase-1-web.md](docs/qa/fase-1-web.md)).

- **@hilvana/core**
  - Compressing PDFs with images works in browsers (`jpeg-js` needed Node's `Buffer`). (D22)
  - Encrypted PDFs are reported as protected (`ENCRYPTED`) instead of invalid, including permission-only files. (D17)
- **@hilvana/office**
  - Word files can no longer expand without limit in memory ("zip bombs"): only the parts the converter reads are extracted, with per-part and total caps, and parts that hide their real size are refused (`DOCX_TOO_LARGE`, `DOCX_LIMITS`). (D15)
  - Damaged XML inside a .docx is reported as `CORRUPT_DOCX` instead of a raw parser error. (D21)
- **@hilvana/recipes**: messages for `DOCX_TOO_LARGE` and a clearer `ENCRYPTED` message, in Spanish and English.

## 0.1.0 · 2026-11-20

First public release: PDF engine, Word → PDF, recipes, CLI (`hilvana`) and MCP server (`hilvana-mcp`).
