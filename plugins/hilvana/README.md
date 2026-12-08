# Hilvana for Claude

**Verifiable PDF recipes, on your machine.** Ask Claude to merge, split, reorder or rotate PDFs, compress them to a size, sign, stamp, number or watermark them, redact text for real, make scans searchable, flatten forms, remove scripts and outside links, fill forms, convert Word to PDF and back, or check and prepare an Amazon KDP print interior. Hilvana checks each plan against your real files before it touches anything, runs it on your computer and verifies the result.

Your files never leave your computer, and Claude never sees what they say: only their structure (names, page counts, sizes, whether a page is scanned or a form has fields).

## What's inside

- **The Hilvana MCP server** (`hilvana-mcp`, MIT): tools to list and inspect PDFs, check a KDP interior, plan and run recipes, and convert Word to PDF and PDF to Word.
- **The `pdf-recipes` skill**: teaches Claude to look before planning, keep recipes to what you asked, show the plan, ask before any step that removes information, and tell you what actually happened, including a size it could not reach.

## What it runs, fetches and sends

- **Runs:** `npx -y hilvana-mcp@<version>`, pinned to an exact version, on your computer.
- **Fetches:** the first time, npm downloads that package and its dependencies from the npm registry. The OCR language models come inside the package. After that, nothing is downloaded.
- **Sends:** nothing. The server makes no network requests, has no analytics and keeps no logs. It reads and writes only inside the project folder and the folders you add in the plugin settings, and it never modifies an input file.
- **Never:** it has no tool that returns page text or images, and it never takes passwords. Opening a password-protected file or adding a password is done by you, in the web app or in your own terminal.

## Settings

- **Language:** `es` (default) or `en`, for Hilvana's messages.
- **Other folders:** extra folders Hilvana may use besides the project, separated by `:` (`;` on Windows).

## Links

- Web app, same engine, in the browser: https://pdf.jorgegrajales.dev
- Source and documentation: https://github.com/gethilvana/hilvana
- Privacy: https://github.com/gethilvana/hilvana/blob/main/PRIVACY.md · Terms: https://github.com/gethilvana/hilvana/blob/main/TERMS.md

Made by Jorge Grajales. MIT license.
