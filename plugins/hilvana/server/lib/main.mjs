#!/usr/bin/env node
// Hilvana MCP server, bundled for the Claude plugin. Source: https://github.com/gethilvana/hilvana
// Version 0.30.0. MIT license; bundled libraries are listed in THIRD_PARTY_NOTICES.txt.
import { o as __toESM, r as __exportAll } from "./rolldown-runtime-BozFWXSe.mjs";
import { C as toJSONSchema, S as unknown, b as string, c as array, d as discriminatedUnion, g as object, h as number, l as boolean, o as _enum, p as literal, x as union$1, y as record } from "./vendor-CFjWzU03.mjs";
import path from "node:path";
import { parseArgs } from "node:util";
import { a as StdioServerTransport, i as ResourceTemplate, r as McpServer } from "./vendor-Beq-zP7I.mjs";
import { promises } from "node:fs";
import os from "node:os";
import { createRequire } from "node:module";
import { t as require_cjs } from "./vendor-GOS1hna7.mjs";
import { i as require_fontkit_umd, o as require_lib, r as require_lib$1 } from "./vendor-DXip1pjN.mjs";
import { a as strToU8, c as zipSync, i as strFromU8, l as zlibSync, n as Inflate, o as unzipSync, r as gunzipSync, s as unzlibSync, t as require_jpeg_js } from "./vendor-Cgpte7Rl.mjs";

// packages/mcp/dist/fsguard.js
/**
* Restricts every file the server touches to folders the user authorized.
* Paths are resolved through symlinks before the check, so a link inside an
* allowed folder cannot point outside it.
*/
var FolderGuard = class FolderGuard {
	roots;
	constructor(roots) {
		this.roots = roots;
	}
	static async create(rawRoots) {
		const roots = [];
		for (const r of rawRoots) {
			const expanded = r.startsWith("~") ? path.join(os.homedir(), r.slice(1)) : r;
			const real = await promises.realpath(path.resolve(expanded));
			if (!(await promises.stat(real)).isDirectory()) throw new Error(`Not a folder: ${r}`);
			roots.push(real);
		}
		if (roots.length === 0) throw new Error("At least one allowed folder is required.");
		return new FolderGuard(roots);
	}
	inside(real) {
		return this.roots.some((root) => real === root || real.startsWith(root + path.sep));
	}
	expand(p) {
		const expanded = p.startsWith("~") ? path.join(os.homedir(), p.slice(1)) : p;
		return path.isAbsolute(expanded) ? expanded : path.join(this.roots[0], expanded);
	}
	/** Resolves an existing file for reading. */
	async readable(p) {
		let real;
		try {
			real = await promises.realpath(this.expand(p));
		} catch {
			throw new Error(`File not found: ${p}`);
		}
		if (!this.inside(real)) throw new Error(`Outside the allowed folders: ${p}`);
		if (!(await promises.stat(real)).isFile()) throw new Error(`Not a file: ${p}`);
		return real;
	}
	/** Resolves an existing folder inside the allowed roots (for listing, and for the parts of a split). */
	async folder(p) {
		const real = await promises.realpath(this.expand(p)).catch(() => {
			throw new Error(`Folder not found: ${p}`);
		});
		if (!this.inside(real)) throw new Error(`Outside the allowed folders: ${p}`);
		if (!(await promises.stat(real)).isDirectory()) throw new Error(`Not a folder: ${p}`);
		return real;
	}
	/**
	* Resolves an output path. The parent folder must exist inside an allowed folder,
	* the target must not be one of the inputs, and an existing file is only replaced
	* when `overwrite` is true.
	*/
	async writable(p, opts) {
		const target = this.expand(p);
		const ext = opts.extension ?? ".pdf";
		if (!target.toLowerCase().endsWith(ext)) throw new Error(`The output must be a ${ext} file.`);
		const parent = await promises.realpath(path.dirname(target)).catch(() => {
			throw new Error(`Output folder not found: ${path.dirname(p)}`);
		});
		if (!this.inside(parent)) throw new Error(`Outside the allowed folders: ${p}`);
		const real = path.join(parent, path.basename(target));
		const lst = await promises.lstat(real).catch(() => void 0);
		if (lst?.isSymbolicLink()) throw new Error(`The output is a symbolic link; refusing to write through it: ${p}`);
		if (opts.inputs.includes(real)) throw new Error("Refusing to overwrite an input file. Choose a new output name.");
		if (lst && !opts.overwrite) throw new Error(`The output already exists: ${p}. Choose another name or set overwrite.`);
		return real;
	}
};

// packages/core/dist/errors.js
/** Error with a stable code so every surface (web, CLI, MCP) can localize it. */
var HilvanaError = class extends Error {
	code;
	details;
	constructor(code, details = {}) {
		super(`${code} ${JSON.stringify(details)}`);
		this.name = "HilvanaError";
		this.code = code;
		this.details = details;
	}
};

// packages/core/dist/pages.js
/**
* Parses a 1-based page range expression into sorted, unique, 0-based indices.
*
* Supported syntax (comma-separated): `3`, `2-5`, `last`, `last-2` (the third
* from the end), `4-last`, `odd`, `even`, `all`.
*
* Order is preserved for reordering use cases when `keepOrder` is true.
*/
function parsePageRange(expr, pageCount, keepOrder = false) {
	if (pageCount < 1) throw new HilvanaError("EMPTY_DOCUMENT", { pageCount });
	const out = [];
	const tokens = expr.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
	if (tokens.length === 0) throw new HilvanaError("INVALID_RANGE", { expr });
	const resolve = (tok) => {
		if (tok === "last") return pageCount;
		const m = /^last-(\d+)$/.exec(tok);
		if (m) return pageCount - Number(m[1]);
		if (/^\d+$/.test(tok)) return Number(tok);
		throw new HilvanaError("INVALID_RANGE", { expr });
	};
	for (const tok of tokens) {
		if (tok === "all") {
			for (let i = 1; i <= pageCount; i++) out.push(i);
			continue;
		}
		if (tok === "odd" || tok === "even") {
			for (let i = tok === "odd" ? 1 : 2; i <= pageCount; i += 2) out.push(i);
			continue;
		}
		const range = /^(\d+|last(?:-\d+)?)-(\d+|last(?:-\d+)?)$/.exec(tok);
		if (range && !/^last-\d+$/.test(tok)) {
			const a = resolve(range[1]);
			const b = resolve(range[2]);
			if (a > b) throw new HilvanaError("INVALID_RANGE", { expr });
			for (let i = a; i <= b; i++) out.push(i);
			continue;
		}
		out.push(resolve(tok));
	}
	for (const n of out) if (n < 1 || n > pageCount) throw new HilvanaError("PAGE_OUT_OF_RANGE", {
		page: n,
		pageCount
	});
	const zeroBased = out.map((n) => n - 1);
	return keepOrder ? zeroBased : [...new Set(zeroBased)].sort((a, b) => a - b);
}

// packages/core/dist/links.js
var import_cjs = require_cjs();
const emptyLinkReport = () => ({
	links: 0,
	bookmarks: 0
});
const N = (s) => import_cjs.PDFName.of(s);
/** Named destinations: the catalog's /Dests dictionary (PDF 1.1) and the /Names /Dests name tree. */
function namedDestinations(doc) {
	const names = /* @__PURE__ */ new Map();
	const old = doc.catalog.lookupMaybe(N("Dests"), import_cjs.PDFDict);
	if (old) for (const [key, value] of old.entries()) names.set(key.decodeText(), value);
	const tree = doc.catalog.lookupMaybe(N("Names"), import_cjs.PDFDict)?.lookupMaybe(N("Dests"), import_cjs.PDFDict);
	const seen = /* @__PURE__ */ new Set();
	const walk = (node, depth) => {
		if (!node || depth > 32 || seen.has(node)) return;
		seen.add(node);
		const list = node.lookupMaybe(N("Names"), import_cjs.PDFArray);
		if (list) for (let i = 0; i + 1 < list.size(); i += 2) {
			const key = list.lookup(i);
			if (key instanceof import_cjs.PDFString || key instanceof import_cjs.PDFHexString) names.set(key.decodeText(), list.get(i + 1));
		}
		const kids = node.lookupMaybe(N("Kids"), import_cjs.PDFArray);
		if (kids) for (let i = 0; i < kids.size(); i++) walk(kids.lookupMaybe(i, import_cjs.PDFDict), depth + 1);
	};
	walk(tree, 0);
	return names;
}
var Resolver = class {
	doc;
	named;
	pages;
	constructor(doc) {
		this.doc = doc;
		this.pages = doc.getPages().map((p) => p.ref);
	}
	/** A destination value (array, name or string) to its page and view; undefined if it goes nowhere known. */
	destination(value, depth = 0) {
		if (value === void 0 || depth > 4) return void 0;
		const ctx = this.doc.context;
		if (value instanceof import_cjs.PDFRef) return this.destination(ctx.lookup(value), depth + 1);
		if (value instanceof import_cjs.PDFName || value instanceof import_cjs.PDFString || value instanceof import_cjs.PDFHexString) {
			this.named ??= namedDestinations(this.doc);
			const key = value instanceof import_cjs.PDFName ? value.decodeText() : value.decodeText();
			return this.destination(this.named.get(key), depth + 1);
		}
		if (value instanceof import_cjs.PDFDict) return this.destination(value.get(N("D")), depth + 1);
		if (!(value instanceof import_cjs.PDFArray) || value.size() === 0) return void 0;
		const first = value.get(0);
		let page;
		if (first instanceof import_cjs.PDFRef) page = first;
		else if (first instanceof import_cjs.PDFNumber) page = this.pages[first.asNumber()];
		if (!page) return void 0;
		const view = [];
		for (let i = 1; i < value.size(); i++) {
			const v = value.get(i);
			view.push(v instanceof import_cjs.PDFName || v instanceof import_cjs.PDFNumber || v === import_cjs.PDFNull ? v : import_cjs.PDFNull);
		}
		return {
			page,
			view
		};
	}
	/** Where a link annotation or bookmark goes: its /Dest, or a GoTo action's /D. */
	of(dict) {
		const dest = dict.get(N("Dest"));
		if (dest !== void 0) return this.destination(dest);
		const action = dict.lookupMaybe(N("A"), import_cjs.PDFDict);
		if (action?.get(N("S")) === N("GoTo")) return this.destination(action.get(N("D")));
	}
	/** Whether the dict goes somewhere inside the document (as opposed to a URL or nowhere). */
	isInternal(dict) {
		if (dict.get(N("Dest")) !== void 0) return true;
		return dict.lookupMaybe(N("A"), import_cjs.PDFDict)?.get(N("S")) === N("GoTo");
	}
};
const key = (ref) => ref.toString();
function annotDicts(doc, page) {
	const annots = page.node.lookupMaybe(N("Annots"), import_cjs.PDFArray);
	if (!annots) return [];
	return annots.asArray().map((a) => {
		const d = a instanceof import_cjs.PDFRef ? doc.context.lookup(a) : a;
		return d instanceof import_cjs.PDFDict ? d : void 0;
	});
}
/** Points a link at an explicit destination, replacing a named one or a GoTo action. */
function setDestination(dict, page, view, doc) {
	dict.delete(N("A"));
	dict.set(N("Dest"), doc.context.obj([page, ...view]));
}
function readOutline(doc, resolver) {
	const root = doc.catalog.lookupMaybe(N("Outlines"), import_cjs.PDFDict);
	const seen = /* @__PURE__ */ new Set();
	const read = (first, depth) => {
		const out = [];
		for (let item = first, n = 0; item && n < 1e4 && !seen.has(item) && depth < 64; item = item.lookupMaybe(N("Next"), import_cjs.PDFDict), n++) {
			seen.add(item);
			const title = item.lookup(N("Title"));
			const count = item.lookupMaybe(N("Count"), import_cjs.PDFNumber)?.asNumber() ?? 0;
			const color = item.lookupMaybe(N("C"), import_cjs.PDFArray)?.asArray().map((v) => v instanceof import_cjs.PDFNumber ? v.asNumber() : 0);
			const flags = item.lookupMaybe(N("F"), import_cjs.PDFNumber)?.asNumber();
			out.push({
				title: title instanceof import_cjs.PDFString || title instanceof import_cjs.PDFHexString ? title : import_cjs.PDFString.of(""),
				target: resolver.of(item),
				open: count > 0,
				...color?.length === 3 ? { color } : {},
				...flags ? { flags } : {},
				children: read(item.lookupMaybe(N("First"), import_cjs.PDFDict), depth + 1)
			});
		}
		return out;
	};
	return root ? read(root.lookupMaybe(N("First"), import_cjs.PDFDict), 0) : [];
}
/**
* Writes bookmarks whose pages are in `pageOf`, re-pointed, under a new /Outlines. A bookmark whose page
* is gone is dropped unless it has children that stay (then it stays as a heading). Returns how many
* bookmarks were dropped.
*/
function writeOutline$1(doc, items, pageOf) {
	let dropped = 0;
	const filter = (list) => {
		const kept = [];
		for (const item of list) {
			const children = filter(item.children);
			const page = item.target ? pageOf(item) : void 0;
			if (item.target && !page && !children.length) {
				dropped++;
				continue;
			}
			kept.push({
				item,
				page,
				children
			});
		}
		return kept;
	};
	const tree = filter(items);
	doc.catalog.delete(N("Outlines"));
	if (!tree.length) return dropped;
	const ctx = doc.context;
	const visible = (list) => list.reduce((n, k) => n + 1 + (k.item.open ? visible(k.children) : 0), 0);
	const rootRef = ctx.nextRef();
	const write = (list, parent) => {
		const refs = list.map(() => ctx.nextRef());
		list.forEach((k, i) => {
			const dict = ctx.obj({});
			dict.set(N("Title"), k.item.title);
			dict.set(N("Parent"), parent);
			if (i > 0) dict.set(N("Prev"), refs[i - 1]);
			if (i < list.length - 1) dict.set(N("Next"), refs[i + 1]);
			if (k.page) dict.set(N("Dest"), ctx.obj([k.page, ...k.item.target.view]));
			if (k.item.color) dict.set(N("C"), ctx.obj(k.item.color));
			if (k.item.flags) dict.set(N("F"), import_cjs.PDFNumber.of(k.item.flags));
			if (k.children.length) {
				const { first, last } = write(k.children, refs[i]);
				dict.set(N("First"), first);
				dict.set(N("Last"), last);
				dict.set(N("Count"), import_cjs.PDFNumber.of(k.item.open ? visible(k.children) : -k.children.length));
			}
			ctx.assign(refs[i], dict);
		});
		return {
			first: refs[0],
			last: refs[refs.length - 1]
		};
	};
	const { first, last } = write(tree, rootRef);
	ctx.assign(rootRef, ctx.obj({
		Type: "Outlines",
		First: first,
		Last: last,
		Count: visible(tree)
	}));
	doc.catalog.set(N("Outlines"), rootRef);
	return dropped;
}
/**
* Reads the links on the pages about to be copied and the source's bookmarks, then removes from those
* links (in the loaded source, which is a throwaway copy) everything that names another page, so copying
* does not drag pages along. Call before `copyPages`, then `finishCopy` with the copied pages.
*/
function prepareCopy(src, indices) {
	const resolver = new Resolver(src);
	const links = /* @__PURE__ */ new Map();
	const owners = /* @__PURE__ */ new Map();
	const bookmarks = readOutline(src, resolver);
	const pages = src.getPages();
	for (const i of new Set(indices)) {
		const found = [];
		const own = [];
		annotDicts(src, pages[i]).forEach((dict, index) => {
			if (!dict) return;
			if (dict.get(N("P")) !== void 0) {
				own.push(index);
				dict.delete(N("P"));
			}
			if (!resolver.isInternal(dict)) return;
			found.push({
				index,
				target: resolver.of(dict)
			});
			dict.delete(N("Dest"));
			dict.delete(N("A"));
		});
		if (found.length) links.set(i, found);
		if (own.length) owners.set(i, own);
	}
	const pageMode = src.catalog.lookupMaybe(N("PageMode"), import_cjs.PDFName);
	return {
		resolver,
		links,
		owners,
		bookmarks,
		...pageMode ? { pageMode } : {}
	};
}
/**
* Points the copied links at the copied pages. `copies[k]` is the copy of source page `indices[k]`. A link
* whose page was not copied is removed and counted. Returns the map from source page to its first copy,
* for the bookmarks.
*/
function finishCopy(src, out, plan, indices, copies, report) {
	const srcPages = src.getPages();
	const map = /* @__PURE__ */ new Map();
	indices.forEach((i, k) => {
		const from = key(srcPages[i].ref);
		if (!map.has(from)) map.set(from, copies[k].ref);
	});
	const pageOf = (ref) => map.get(key(ref));
	indices.forEach((i, k) => {
		const copy = copies[k];
		const annots = copy.node.lookupMaybe(N("Annots"), import_cjs.PDFArray);
		if (!annots) return;
		const dicts = annotDicts(out, copy);
		for (const index of plan.owners.get(i) ?? []) dicts[index]?.set(N("P"), copy.ref);
		const remove = [];
		for (const { index, target } of plan.links.get(i) ?? []) {
			const dict = dicts[index];
			const page = target ? pageOf(target.page) : void 0;
			if (dict && page) setDestination(dict, page, target.view, out);
			else remove.push(index);
		}
		for (const index of remove.sort((a, b) => b - a)) annots.remove(index);
		report.links += remove.length;
	});
	return pageOf;
}
/** Writes the bookmarks of one or more sources (merged in order) into `out`. */
function finishBookmarks(out, sources, report) {
	const items = [];
	const lookup = /* @__PURE__ */ new Map();
	const tag = (list, pageOf) => {
		for (const b of list) {
			lookup.set(b, b.target ? pageOf(b.target.page) : void 0);
			tag(b.children, pageOf);
		}
	};
	for (const { plan, pageOf } of sources) {
		tag(plan.bookmarks, pageOf);
		items.push(...plan.bookmarks);
	}
	if (!items.length) return;
	report.bookmarks += writeOutline$1(out, items, (b) => lookup.get(b));
	const mode = sources.find((s) => s.plan.pageMode)?.plan.pageMode;
	if (mode && out.catalog.has(N("Outlines"))) out.catalog.set(N("PageMode"), mode);
}
/**
* After pages were removed from a document in place: removes links that went to a removed page and
* rewrites the bookmarks without the ones whose page is gone. `removed` holds the removed pages' refs.
*/
function pruneAfterRemoval(doc, resolver, removed, report) {
	for (const page of doc.getPages()) {
		const annots = page.node.lookupMaybe(N("Annots"), import_cjs.PDFArray);
		if (!annots) continue;
		const dicts = annotDicts(doc, page);
		for (let i = dicts.length - 1; i >= 0; i--) {
			const dict = dicts[i];
			if (!dict || !resolver.isInternal(dict)) continue;
			const target = resolver.of(dict);
			if (target && removed.has(key(target.page))) {
				annots.remove(i);
				report.links++;
			}
		}
	}
	if (!doc.catalog.has(N("Outlines"))) return;
	const bookmarks = readOutline(doc, resolver);
	report.bookmarks += writeOutline$1(doc, bookmarks, (b) => b.target && !removed.has(key(b.target.page)) ? b.target.page : void 0);
}
function resolverFor(doc) {
	return new Resolver(doc);
}

// packages/core/dist/refs.js
/**
* Gives every object generation 0. A file edited in place by another tool can hold objects of
* generation 1 or more (its catalog, say). Saved with object streams, those objects are packed into a
* stream, where the format allows only generation 0, so the references to them pointed at nothing and
* readers could not even find the catalog. Each such object gets a new number, and every reference to it
* is rewritten. Returns how many objects were renumbered.
*/
function normalizeGenerations(doc) {
	const ctx = doc.context;
	if (ctx.trailerInfo.Encrypt) return 0;
	const moved = /* @__PURE__ */ new Map();
	for (const [ref] of ctx.enumerateIndirectObjects()) if (ref.generationNumber !== 0) moved.set(ref.toString(), ctx.nextRef());
	if (!moved.size) return 0;
	const swap = (o) => o instanceof import_cjs.PDFRef ? moved.get(o.toString()) : void 0;
	const walk = (o) => {
		if (o instanceof import_cjs.PDFStream) return walk(o.dict);
		if (o instanceof import_cjs.PDFDict) for (const [key, value] of o.entries()) {
			const to = swap(value);
			if (to) o.set(key, to);
			else walk(value);
		}
		else if (o instanceof import_cjs.PDFArray) for (let i = 0; i < o.size(); i++) {
			const value = o.get(i);
			const to = swap(value);
			if (to) o.set(i, to);
			else walk(value);
		}
	};
	for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
		walk(obj);
		const to = moved.get(ref.toString());
		if (to) {
			ctx.assign(to, obj);
			ctx.delete(ref);
		}
	}
	const info = ctx.trailerInfo;
	for (const key of ["Root", "Info"]) {
		const to = swap(info[key]);
		if (to) info[key] = to;
	}
	return moved.size;
}
/**
* Removes references to objects that no longer exist from page /Annots and the form's /Fields.
* pdf-lib's form.flatten() deletes the widgets of radio buttons whose kids repeat the field type
* (/FT, as ReportLab writes them) but leaves them listed on the page: readers then report missing
* objects. Returns how many references were removed.
*/
function dropDanglingRefs(doc) {
	const ctx = doc.context;
	let removed = 0;
	const prune = (arr) => {
		if (!arr) return;
		for (let i = arr.size() - 1; i >= 0; i--) {
			const value = arr.get(i);
			if (value instanceof import_cjs.PDFRef && !ctx.lookup(value)) {
				arr.remove(i);
				removed++;
			}
		}
	};
	for (const page of doc.getPages()) {
		const annots = page.node.lookup(import_cjs.PDFName.of("Annots"));
		prune(annots instanceof import_cjs.PDFArray ? annots : void 0);
	}
	const acro = doc.catalog.lookup(import_cjs.PDFName.of("AcroForm"));
	if (acro instanceof import_cjs.PDFDict) {
		const fields = acro.lookup(import_cjs.PDFName.of("Fields"));
		prune(fields instanceof import_cjs.PDFArray ? fields : void 0);
	}
	return removed;
}

// packages/core/dist/text.js
var import_fontkit_umd = /* @__PURE__ */ __toESM(require_fontkit_umd(), 1);
function visualFrame(page) {
	const box = page.getCropBox();
	const r = (Math.round(page.getRotation().angle / 90) * 90 % 360 + 360) % 360;
	const { x: x0, y: y0, width: w, height: h } = box;
	const toPage = (u, v) => {
		switch (r) {
			case 90: return {
				x: x0 + w - v,
				y: y0 + u
			};
			case 180: return {
				x: x0 + w - u,
				y: y0 + h - v
			};
			case 270: return {
				x: x0 + v,
				y: y0 + h - u
			};
			default: return {
				x: x0 + u,
				y: y0 + v
			};
		}
	};
	return {
		width: r % 180 ? h : w,
		height: r % 180 ? w : h,
		rotation: r,
		toPage
	};
}
function winAnsiEncodable(font, text) {
	try {
		font.encodeText(text);
		return true;
	} catch {
		return false;
	}
}
/**
* Prepares the fonts to draw `texts`: the standard Helvetica when it can encode everything (small files),
* otherwise the given fonts with per-character fallback. Characters no font has fail with
* UNSUPPORTED_CHARACTERS, naming them: the file is not made, rather than drawn with "?" in their place.
*/
async function prepareText(doc, texts, opts) {
	const standard = await doc.embedFont(opts.bold ? import_cjs.StandardFonts.HelveticaBold : import_cjs.StandardFonts.Helvetica);
	if (texts.every((t) => winAnsiEncodable(standard, t))) return [{
		font: standard,
		has: (cp) => winAnsiEncodable(standard, String.fromCodePoint(cp))
	}];
	if (!opts.fonts) {
		const chars = [...new Set([...texts.join("")].filter((c) => !winAnsiEncodable(standard, c)))];
		throw new HilvanaError("UNSUPPORTED_CHARACTERS", { chars: chars.join("") });
	}
	const sources = typeof opts.fonts === "function" ? await opts.fonts() : opts.fonts;
	doc.registerFontkit(import_fontkit_umd.default);
	const needed = new Set([...texts.join("")].map((c) => c.codePointAt(0)));
	const faces = [];
	for (const bytes of sources) {
		const kit = import_fontkit_umd.default.create(bytes);
		if (![...needed].some((cp) => kit.hasGlyphForCodePoint(cp)) && faces.length > 0) continue;
		faces.push({
			font: await doc.embedFont(bytes, { subset: true }),
			has: (cp) => kit.hasGlyphForCodePoint(cp)
		});
	}
	faces.push({
		font: standard,
		has: (cp) => winAnsiEncodable(standard, String.fromCodePoint(cp))
	});
	const missing = [.../* @__PURE__ */ new Set([...texts.join("")])].filter((c) => c.codePointAt(0) > 32 && !faces.some((f) => f.has(c.codePointAt(0))));
	if (missing.length) throw new HilvanaError("UNSUPPORTED_CHARACTERS", { chars: missing.join("") });
	return faces;
}
function segment(text, faces) {
	const out = [];
	for (const ch of text) {
		const cp = ch.codePointAt(0);
		const face = faces.find((f) => f.has(cp));
		const font = face?.font ?? faces[faces.length - 1].font;
		const c = face ? ch : "?";
		const last = out[out.length - 1];
		if (last && last.font === font) last.text += c;
		else out.push({
			text: c,
			font
		});
	}
	return out;
}
function textWidth(text, faces, size) {
	return segment(text, faces).reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, size), 0);
}
/**
* Draws text whose baseline starts at visual point (u, v), upright as the page is displayed,
* optionally rotated by `angle` degrees (counterclockwise, as seen).
*/
function drawVisualText(page, frame, text, faces, at) {
	const visualAngle = at.angle ?? 0;
	const pageAngle = visualAngle + frame.rotation;
	const rad = visualAngle * Math.PI / 180;
	let advance = 0;
	for (const run of segment(text, faces)) {
		const p = frame.toPage(at.u + advance * Math.cos(rad), at.v + advance * Math.sin(rad));
		page.drawText(run.text, {
			x: p.x,
			y: p.y,
			size: at.size,
			font: run.font,
			color: at.color,
			opacity: at.opacity ?? 1,
			rotate: (0, import_cjs.degrees)(pageAngle)
		});
		advance += run.font.widthOfTextAtSize(run.text, at.size);
	}
}

// packages/core/dist/jpeg.js
var import_jpeg_js = /* @__PURE__ */ __toESM(require_jpeg_js(), 1);
let moz;
let forceFallback = false;
const isNode$1 = typeof process === "object" && typeof process.versions === "object" && !!process.versions.node;
async function loadMoz() {
	try {
		const mod = await import("./vendor-Beq-zP7I.mjs").then((n) => n.n);
		if (isNode$1) {
			const [{ readFile }, { createRequire }] = await Promise.all([import("node:fs/promises"), import("node:module")]);
			const assets = process.env.HILVANA_ASSETS;
			const wasmPath = assets ? `${assets}/jsquash/mozjpeg_enc.wasm` : createRequire(import.meta.url).resolve("@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm");
			await mod.init(await WebAssembly.compile(await readFile(wasmPath)));
		}
		return mod.default;
	} catch {
		return null;
	}
}
/**
* Encodes 8-bit samples (1 channel gray or 3 channels RGB) as JPEG at `quality` (1–100).
* Gray stays gray with MozJPEG; jpeg-js can only write color, so its gray images come back with 3 components.
*/
async function encodeJpegBest(px, width, height, channels, quality) {
	const rgba = new Uint8ClampedArray(width * height * 4);
	for (let i = 0, n = width * height; i < n; i++) {
		const o = i * 4;
		if (channels === 1) {
			const g = px[i];
			rgba[o] = g;
			rgba[o + 1] = g;
			rgba[o + 2] = g;
		} else {
			rgba[o] = px[i * 3];
			rgba[o + 1] = px[i * 3 + 1];
			rgba[o + 2] = px[i * 3 + 2];
		}
		rgba[o + 3] = 255;
	}
	if (!forceFallback) {
		moz ??= loadMoz();
		const encode = await moz;
		if (encode) try {
			const out = await encode({
				data: rgba,
				width,
				height
			}, {
				quality,
				color_space: channels === 1 ? 1 : 3
			});
			return {
				data: new Uint8Array(out),
				components: channels,
				encoder: "mozjpeg"
			};
		} catch {}
	}
	return {
		data: encodeJpeg(new Uint8Array(rgba.buffer), width, height, quality),
		components: 3,
		encoder: "jpeg-js"
	};
}
/**
* jpeg-js returns a Node Buffer whenever a CommonJS `module` exists, which bundlers define in browsers
* too, where Buffer does not exist (D22). Lend it the one method it calls, only for this synchronous call.
*/
function encodeJpeg(rgba, width, height, quality) {
	const g = globalThis;
	const lend = typeof g.Buffer === "undefined";
	if (lend) g.Buffer = { from: (bytes) => Uint8Array.from(bytes) };
	try {
		return new Uint8Array(import_jpeg_js.default.encode({
			data: rgba,
			width,
			height
		}, quality).data);
	} finally {
		if (lend) delete g.Buffer;
	}
}

// packages/core/dist/compress.js
var compress_exports = /* @__PURE__ */ __exportAll({ compress: () => compress });
/**
* Target resolution and JPEG quality per level. Lossless never touches image pixels.
* Qualities are tuned for MozJPEG so scanned text stays readable: on Spanish scans at 300 dpi, OCR
* word F1 is 99.0 % (balanced), 98.3 % (strong) and 76 % (max) against 98.8 % for the original
* (bench/run.mjs, "compress" task). Max gives up small print for size.
*/
const LEVELS = {
	balanced: {
		dpi: 150,
		quality: 75
	},
	strong: {
		dpi: 110,
		quality: 60
	},
	max: {
		dpi: 72,
		quality: 70
	}
};
/** Finer settings used when aiming for a target size, from gentlest to strongest. Below 100 dpi the
* quality rises again: at low resolution, JPEG artifacts are what make small print unreadable. */
const LADDER = [
	{
		dpi: 150,
		quality: 75
	},
	{
		dpi: 135,
		quality: 70
	},
	{
		dpi: 120,
		quality: 65
	},
	{
		dpi: 110,
		quality: 60
	},
	{
		dpi: 100,
		quality: 60
	},
	{
		dpi: 90,
		quality: 64
	},
	{
		dpi: 80,
		quality: 67
	},
	{
		dpi: 72,
		quality: 70
	}
];
const levelOf = (s) => s.dpi >= 140 ? "balanced" : s.dpi >= 100 ? "strong" : "max";
/**
* Makes a PDF smaller. Text and vectors are never rasterized: only image pixels change
* (downsampled to the level's resolution at their displayed size, and re-encoded), plus lossless
* clean-up: compressing uncompressed streams, dropping unreachable objects and object streams.
* Returns the original bytes if no level makes the file smaller.
*/
async function compress(bytes, opts = {}) {
	const before = bytes.byteLength;
	let result;
	if (opts.targetBytes === void 0) {
		const level = opts.level ?? "balanced";
		result = await compressAt(bytes, level === "lossless" ? null : LEVELS[level]);
	} else {
		const target = opts.targetBytes;
		result = await compressAt(bytes, null);
		if (result.bytes.byteLength > target) {
			let lo = 0, hi = LADDER.length - 1;
			const strongest = await compressAt(bytes, LADDER[hi]);
			result = strongest;
			if (strongest.bytes.byteLength <= target) {
				while (lo < hi) {
					const mid = lo + hi >> 1;
					const attempt = await compressAt(bytes, LADDER[mid]);
					if (attempt.bytes.byteLength <= target) {
						result = attempt;
						hi = mid;
					} else lo = mid + 1;
				}
				if (result.report.settings !== LADDER[lo]) result = await compressAt(bytes, LADDER[lo]);
			}
		}
	}
	if (result.bytes.byteLength >= before) result = {
		bytes,
		report: {
			...result.report,
			level: "none",
			after: before
		}
	};
	if (opts.targetBytes !== void 0) result.report.targetMet = result.bytes.byteLength <= opts.targetBytes;
	return result;
}
async function compressAt(input, settings) {
	const doc = await load(input);
	const images = {
		found: 0,
		recompressed: 0,
		downsampled: 0,
		skipped: 0
	};
	if (settings) {
		const usage = measureImageUsage(doc);
		const fallback = Math.max(...doc.getPages().map((p) => Math.max(p.getWidth(), p.getHeight())), 612);
		const smasks = /* @__PURE__ */ new Set();
		for (const [, obj] of doc.context.enumerateIndirectObjects()) if (obj instanceof import_cjs.PDFRawStream) {
			const sm = obj.dict.get(import_cjs.PDFName.of("SMask"));
			if (sm instanceof import_cjs.PDFRef) smasks.add(sm.toString());
		}
		for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
			if (!(obj instanceof import_cjs.PDFRawStream) || obj.dict.get(import_cjs.PDFName.of("Subtype")) !== import_cjs.PDFName.of("Image")) continue;
			if (smasks.has(ref.toString())) continue;
			images.found++;
			const outcome = await recompressImage(doc, ref, obj, settings, usage.get(ref.toString()) ?? {
				w: fallback,
				h: fallback
			});
			if (outcome === "skipped") images.skipped++;
			else {
				images.recompressed++;
				if (outcome === "downsampled") images.downsampled++;
			}
		}
	}
	deflateUncompressedStreams(doc);
	dropSignatures(doc);
	removeUnreachable(doc);
	const out = await doc.save({ useObjectStreams: true });
	return {
		bytes: out,
		report: {
			level: settings ? levelOf(settings) : "lossless",
			settings: settings ?? void 0,
			before: input.byteLength,
			after: out.byteLength,
			images
		}
	};
}
/** Filters decodeStream undoes: the ones a recompressed image can lose without losing anything. */
const TEXT_AND_LOSSLESS = /* @__PURE__ */ new Set([
	"/FlateDecode",
	"/Fl",
	"/LZWDecode",
	"/LZW",
	"/ASCII85Decode",
	"/A85",
	"/ASCIIHexDecode",
	"/AHx",
	"/RunLengthDecode",
	"/RL"
]);
function filters$1(dict) {
	const f = dict.get(import_cjs.PDFName.of("Filter"));
	if (f instanceof import_cjs.PDFName) return [f.asString()];
	if (f instanceof import_cjs.PDFArray) return f.asArray().map((x) => x instanceof import_cjs.PDFName ? x.asString() : "?");
	return [];
}
/** Decoded bytes of a stream, or undefined when one of its filters is not supported here.
*  Handles chains (ReportLab writes page content as [/ASCII85Decode /FlateDecode]): Flate, LZW, ASCII85,
*  ASCIIHex and RunLength, with PNG predictors on Flate and LZW. Image codecs (DCT, JPX, JBIG2, CCITT) are not. */
function decodeStream(s) {
	return decodeFilters(s, filters$1(s.dict).length);
}
/**
* The JPEG bytes of an image whose last filter is DCTDecode, with any text or lossless filters around
* them undone ([/ASCII85Decode /DCTDecode] as ReportLab writes it). Undefined for any other image.
*/
function jpegBytes(s) {
	const f = filters$1(s.dict);
	if (!f.length || f[f.length - 1] !== "/DCTDecode" && f[f.length - 1] !== "/DCT") return void 0;
	if (!f.slice(0, -1).every((x) => TEXT_AND_LOSSLESS.has(x))) return void 0;
	return decodeFilters(s, f.length - 1);
}
/** True when decodeStream can undo every filter of the stream (raw pixels for an image). */
function decodable(s) {
	return filters$1(s.dict).every((x) => TEXT_AND_LOSSLESS.has(x));
}
/**
* Applies the first `count` filters of a stream's chain. With `count` one less than the chain's length,
* this unwraps what sits around an image codec: [/ASCII85Decode /DCTDecode] gives the JPEG bytes.
*/
function decodeFilters(s, count) {
	const f = filters$1(s.dict);
	if (f.length === 0 || count === 0) return s.contents;
	const p = s.dict.lookup(import_cjs.PDFName.of("DecodeParms"));
	const parmsAt = (i) => {
		if (p instanceof import_cjs.PDFDict) return f.length === 1 ? p : i === 0 ? p : void 0;
		if (p instanceof import_cjs.PDFArray) {
			const x = s.dict.context.lookup(p.get(i));
			return x instanceof import_cjs.PDFDict ? x : void 0;
		}
	};
	let data = s.contents;
	try {
		for (let i = 0; i < count; i++) {
			const name = f[i];
			const parms = parmsAt(i);
			if (name === "/FlateDecode" || name === "/Fl") data = unpredict(unzlibSync(data), parms);
			else if (name === "/LZWDecode" || name === "/LZW") {
				const early = parms?.lookupMaybe(import_cjs.PDFName.of("EarlyChange"), import_cjs.PDFNumber)?.asNumber() ?? 1;
				data = unpredict(lzwDecode(data, early), parms);
			} else if (name === "/ASCII85Decode" || name === "/A85") data = ascii85Decode(data);
			else if (name === "/ASCIIHexDecode" || name === "/AHx") data = asciiHexDecode(data);
			else if (name === "/RunLengthDecode" || name === "/RL") data = runLengthDecode(data);
			else return void 0;
			if (!data) return void 0;
		}
		return data;
	} catch {
		return;
	}
}
function unpredict(raw, parms) {
	const predictor = parms?.lookupMaybe(import_cjs.PDFName.of("Predictor"), import_cjs.PDFNumber)?.asNumber() ?? 1;
	if (predictor === 1) return raw;
	if (predictor < 10) return void 0;
	const colors = parms?.lookupMaybe(import_cjs.PDFName.of("Colors"), import_cjs.PDFNumber)?.asNumber() ?? 1;
	const bpc = parms?.lookupMaybe(import_cjs.PDFName.of("BitsPerComponent"), import_cjs.PDFNumber)?.asNumber() ?? 8;
	const columns = parms?.lookupMaybe(import_cjs.PDFName.of("Columns"), import_cjs.PDFNumber)?.asNumber() ?? 1;
	return unpredictPng(raw, Math.ceil(colors * bpc * columns / 8), Math.max(1, Math.ceil(colors * bpc / 8)));
}
const isWhite$2 = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
/** ASCII85 (PDF 32000-1, 7.4.3): groups of five characters from ! to u, z for four zeros, ending at ~>. */
function ascii85Decode(src) {
	const out = [];
	let group = [];
	for (let i = 0; i < src.length; i++) {
		const c = src[i];
		if (isWhite$2(c)) continue;
		if (c === 126) break;
		if (c === 122 && group.length === 0) {
			out.push(0, 0, 0, 0);
			continue;
		}
		if (c < 33 || c > 117) throw new Error("bad ASCII85");
		group.push(c - 33);
		if (group.length === 5) {
			let v = 0;
			for (const d of group) v = v * 85 + d;
			out.push(v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255);
			group = [];
		}
	}
	if (group.length === 1) throw new Error("bad ASCII85");
	if (group.length > 1) {
		const n = group.length;
		while (group.length < 5) group.push(84);
		let v = 0;
		for (const d of group) v = v * 85 + d;
		const bytes = [
			v >>> 24 & 255,
			v >>> 16 & 255,
			v >>> 8 & 255,
			v & 255
		];
		out.push(...bytes.slice(0, n - 1));
	}
	return Uint8Array.from(out);
}
/** ASCIIHex: pairs of hexadecimal digits, whitespace ignored, ending at >; an odd last digit is followed by 0. */
function asciiHexDecode(src) {
	const out = [];
	let hi = -1;
	for (let i = 0; i < src.length; i++) {
		const c = src[i];
		if (isWhite$2(c)) continue;
		if (c === 62) break;
		const v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
		if (v < 0) throw new Error("bad ASCIIHex");
		if (hi < 0) hi = v;
		else {
			out.push(hi * 16 + v);
			hi = -1;
		}
	}
	if (hi >= 0) out.push(hi * 16);
	return Uint8Array.from(out);
}
/** RunLength: a length byte n, then n+1 literal bytes (n < 128) or one byte repeated 257-n times (n > 128); 128 ends. */
function runLengthDecode(src) {
	const out = [];
	let i = 0;
	while (i < src.length) {
		const n = src[i++];
		if (n === 128) break;
		if (n < 128) for (let k = 0; k <= n && i < src.length; k++) out.push(src[i++]);
		else {
			const b = src[i++];
			for (let k = 0; k < 257 - n; k++) out.push(b);
		}
	}
	return Uint8Array.from(out);
}
/** LZW as PDF uses it: 9 to 12-bit codes, 256 clears, 257 ends; EarlyChange 1 grows the code one entry early. */
function lzwDecode(src, early = 1) {
	const out = [];
	let dict = [];
	const reset = () => {
		dict = [];
		for (let i = 0; i < 256; i++) dict.push([i]);
		dict.push([], []);
	};
	reset();
	let bits = 9, buf = 0, nbuf = 0, prev = null;
	for (let i = 0; i < src.length; i++) {
		buf = buf << 8 | src[i];
		nbuf += 8;
		while (nbuf >= bits) {
			const code = buf >>> nbuf - bits & (1 << bits) - 1;
			nbuf -= bits;
			buf &= (1 << nbuf) - 1;
			if (code === 256) {
				reset();
				bits = 9;
				prev = null;
				continue;
			}
			if (code === 257) return Uint8Array.from(out);
			let entry;
			if (code < dict.length && (code < 256 || code > 257)) entry = dict[code];
			else if (code === dict.length && prev) entry = [...prev, prev[0]];
			else throw new Error("bad LZW");
			out.push(...entry);
			if (prev) dict.push([...prev, entry[0]]);
			prev = entry;
			const size = dict.length + early;
			if (size >= 4096) bits = 12;
			else if (size >= 2048) bits = 12;
			else if (size >= 1024) bits = 11;
			else if (size >= 512) bits = 10;
		}
	}
	return Uint8Array.from(out);
}
/** Reverses PNG row filters (PDF predictors 10–15). */
function unpredictPng(data, rowBytes, bpp) {
	const rows = Math.floor(data.length / (rowBytes + 1));
	const out = new Uint8Array(rows * rowBytes);
	for (let r = 0; r < rows; r++) {
		const type = data[r * (rowBytes + 1)];
		const src = r * (rowBytes + 1) + 1;
		const dst = r * rowBytes;
		for (let i = 0; i < rowBytes; i++) {
			const x = data[src + i];
			const a = i >= bpp ? out[dst + i - bpp] : 0;
			const b = r > 0 ? out[dst - rowBytes + i] : 0;
			const c = r > 0 && i >= bpp ? out[dst - rowBytes + i - bpp] : 0;
			let v;
			switch (type) {
				case 1:
					v = x + a;
					break;
				case 2:
					v = x + b;
					break;
				case 3:
					v = x + (a + b >> 1);
					break;
				case 4: {
					const p = a + b - c;
					const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
					v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
					break;
				}
				default: v = x;
			}
			out[dst + i] = v & 255;
		}
	}
	return out;
}
const multiply = (m, n) => [
	m[0] * n[0] + m[1] * n[2],
	m[0] * n[1] + m[1] * n[3],
	m[2] * n[0] + m[3] * n[2],
	m[2] * n[1] + m[3] * n[3],
	m[4] * n[0] + m[5] * n[2] + n[4],
	m[4] * n[1] + m[5] * n[3] + n[5]
];
/**
* Walks page content streams (and form XObjects) tracking the transformation matrix,
* to know the largest size, in points, at which each image is displayed.
*/
function measureImageUsage(doc) {
	const usage = /* @__PURE__ */ new Map();
	const record = (ref, m) => {
		const w = Math.hypot(m[0], m[1]);
		const h = Math.hypot(m[2], m[3]);
		const prev = usage.get(ref.toString());
		usage.set(ref.toString(), {
			w: Math.max(prev?.w ?? 0, w),
			h: Math.max(prev?.h ?? 0, h)
		});
	};
	const walk = (content, resources, start, depth) => {
		if (depth > 6) return;
		const xobjects = resources?.lookupMaybe(import_cjs.PDFName.of("XObject"), import_cjs.PDFDict);
		const stack = [];
		let ctm = start;
		const operands = [];
		for (const tok of tokenize(content)) {
			if (tok.kind === "operand") {
				operands.push(tok.value);
				continue;
			}
			switch (tok.value) {
				case "q":
					stack.push(ctm);
					break;
				case "Q":
					ctm = stack.pop() ?? start;
					break;
				case "cm": {
					const n = operands.slice(-6).map(Number);
					if (n.length === 6 && n.every(Number.isFinite)) ctm = multiply(n, ctm);
					break;
				}
				case "Do": {
					const name = operands[operands.length - 1];
					const ref = name && xobjects?.get(import_cjs.PDFName.of(name.slice(1)));
					if (ref instanceof import_cjs.PDFRef) {
						const xo = doc.context.lookup(ref);
						if (xo instanceof import_cjs.PDFRawStream) {
							const subtype = xo.dict.get(import_cjs.PDFName.of("Subtype"));
							if (subtype === import_cjs.PDFName.of("Image")) record(ref, ctm);
							else if (subtype === import_cjs.PDFName.of("Form")) {
								const inner = decodeStream(xo);
								const fm = xo.dict.lookupMaybe(import_cjs.PDFName.of("Matrix"), import_cjs.PDFArray)?.asArray().map((x) => x instanceof import_cjs.PDFNumber ? x.asNumber() : 0) ?? [
									1,
									0,
									0,
									1,
									0,
									0
								];
								const res = xo.dict.lookupMaybe(import_cjs.PDFName.of("Resources"), import_cjs.PDFDict) ?? resources;
								if (inner) walk(inner, res, multiply(fm, ctm), depth + 1);
							}
						}
					}
					break;
				}
			}
			operands.length = 0;
		}
	};
	for (const page of doc.getPages()) {
		const contents = page.node.Contents();
		const streams = contents instanceof import_cjs.PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
		const parts = [];
		for (const s of streams) if (s instanceof import_cjs.PDFRawStream) {
			const d = decodeStream(s);
			if (d) parts.push(d);
		}
		const joined = new Uint8Array(parts.reduce((n, p) => n + p.length + 1, 0));
		let o = 0;
		for (const p of parts) {
			joined.set(p, o);
			o += p.length;
			joined[o++] = 10;
		}
		walk(joined, page.node.Resources(), [
			1,
			0,
			0,
			1,
			0,
			0
		], 0);
	}
	return usage;
}
/** Minimal content-stream tokenizer: enough to follow q/Q/cm/Do, skipping strings and inline images. */
function* tokenize(buf) {
	const n = buf.length;
	let i = 0;
	const isWs = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
	const isDelim = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
	while (i < n) {
		const c = buf[i];
		if (isWs(c)) {
			i++;
			continue;
		}
		if (c === 37) {
			while (i < n && buf[i] !== 10 && buf[i] !== 13) i++;
			continue;
		}
		if (c === 40) {
			let depth = 1;
			i++;
			while (i < n && depth > 0) {
				const d = buf[i];
				if (d === 92) i++;
				else if (d === 40) depth++;
				else if (d === 41) depth--;
				i++;
			}
			yield {
				kind: "operand",
				value: "()"
			};
			continue;
		}
		if (c === 60 && buf[i + 1] !== 60) {
			while (i < n && buf[i] !== 62) i++;
			i++;
			yield {
				kind: "operand",
				value: "<>"
			};
			continue;
		}
		if (c === 60 && buf[i + 1] === 60 || c === 62 && buf[i + 1] === 62) {
			i += 2;
			continue;
		}
		if (c === 91 || c === 93 || c === 123 || c === 125) {
			i++;
			continue;
		}
		let j = i + 1;
		while (j < n && !isWs(buf[j]) && !isDelim(buf[j])) j++;
		let word = "";
		for (let k = i; k < j; k++) word += String.fromCharCode(buf[k]);
		i = j;
		if (c === 47) {
			yield {
				kind: "operand",
				value: word
			};
			continue;
		}
		if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
			yield {
				kind: "operand",
				value: word
			};
			continue;
		}
		if (word === "ID") {
			i++;
			while (i < n - 2 && !(isWs(buf[i - 1]) && buf[i] === 69 && buf[i + 1] === 73 && (i + 2 >= n || isWs(buf[i + 2])))) i++;
			i += 2;
			yield {
				kind: "op",
				value: "EI"
			};
			continue;
		}
		yield {
			kind: "op",
			value: word
		};
	}
}
function components(doc, cs) {
	const v = cs instanceof import_cjs.PDFRef ? doc.context.lookup(cs) : cs;
	if (v === import_cjs.PDFName.of("DeviceRGB") || v === import_cjs.PDFName.of("CalRGB")) return 3;
	if (v === import_cjs.PDFName.of("DeviceGray") || v === import_cjs.PDFName.of("CalGray")) return 1;
	if (v instanceof import_cjs.PDFArray && v.get(0) === import_cjs.PDFName.of("ICCBased")) {
		const icc = doc.context.lookup(v.get(1));
		const n = icc instanceof import_cjs.PDFRawStream ? icc.dict.lookupMaybe(import_cjs.PDFName.of("N"), import_cjs.PDFNumber)?.asNumber() : void 0;
		return n === 1 || n === 3 ? n : void 0;
	}
}
/** Area-averaging downscale; channels = samples per pixel. */
function downsample(src, w, h, channels, nw, nh) {
	const out = new Uint8Array(nw * nh * channels);
	const sx = w / nw;
	const sy = h / nh;
	for (let y = 0; y < nh; y++) {
		const y0 = Math.floor(y * sy);
		const y1 = Math.max(y0 + 1, Math.min(h, Math.floor((y + 1) * sy)));
		for (let x = 0; x < nw; x++) {
			const x0 = Math.floor(x * sx);
			const x1 = Math.max(x0 + 1, Math.min(w, Math.floor((x + 1) * sx)));
			const count = (y1 - y0) * (x1 - x0);
			for (let c = 0; c < channels; c++) {
				let sum = 0;
				for (let yy = y0; yy < y1; yy++) {
					let idx = (yy * w + x0) * channels + c;
					for (let xx = x0; xx < x1; xx++, idx += channels) sum += src[idx];
				}
				out[(y * nw + x) * channels + c] = Math.round(sum / count);
			}
		}
	}
	return out;
}
/** Photos have many distinct colors; screenshots, charts and line art have few and compress better losslessly. */
function looksLikePhoto(px, channels) {
	const total = px.length / channels;
	const step = Math.max(1, Math.floor(total / 4096));
	const seen = /* @__PURE__ */ new Set();
	for (let i = 0; i < total; i += step) {
		const o = i * channels;
		seen.add(channels === 1 ? px[o] : px[o] << 16 | px[o + 1] << 8 | px[o + 2]);
		if (seen.size > 600) return true;
	}
	return false;
}
function fromRgba(rgba, channels) {
	const n = rgba.length / 4;
	const out = new Uint8Array(n * channels);
	for (let i = 0; i < n; i++) if (channels === 1) out[i] = rgba[i * 4];
	else {
		out[i * 3] = rgba[i * 4];
		out[i * 3 + 1] = rgba[i * 4 + 1];
		out[i * 3 + 2] = rgba[i * 4 + 2];
	}
	return out;
}
/** The cheap checks that decide whether an image can be recompressed at all, without decoding it. */
function recompressible(doc, img) {
	const d = img.dict;
	const W = d.lookupMaybe(import_cjs.PDFName.of("Width"), import_cjs.PDFNumber)?.asNumber() ?? 0;
	const H = d.lookupMaybe(import_cjs.PDFName.of("Height"), import_cjs.PDFNumber)?.asNumber() ?? 0;
	const bpc = d.lookupMaybe(import_cjs.PDFName.of("BitsPerComponent"), import_cjs.PDFNumber)?.asNumber();
	const f = filters$1(d);
	if (W * H < 4096 || img.contents.length < 16384) return false;
	if (d.get(import_cjs.PDFName.of("ImageMask")) || d.get(import_cjs.PDFName.of("Decode")) || d.get(import_cjs.PDFName.of("Mask"))) return false;
	if (!components(doc, d.get(import_cjs.PDFName.of("ColorSpace"))) || bpc !== 8) return false;
	return f[f.length - 1] === "/DCTDecode" || f.every((x) => TEXT_AND_LOSSLESS.has(x));
}
function decodeImage(doc, img) {
	if (!recompressible(doc, img)) return void 0;
	const d = img.dict;
	const W = d.lookup(import_cjs.PDFName.of("Width"), import_cjs.PDFNumber).asNumber();
	const H = d.lookup(import_cjs.PDFName.of("Height"), import_cjs.PDFNumber).asNumber();
	const ch = components(doc, d.get(import_cjs.PDFName.of("ColorSpace")));
	const f = filters$1(d);
	const isJpeg = f[f.length - 1] === "/DCTDecode";
	let px;
	if (isJpeg) try {
		const jpegBytes = decodeFilters(img, f.length - 1);
		if (!jpegBytes) return void 0;
		const decoded = import_jpeg_js.default.decode(jpegBytes, {
			useTArray: true,
			formatAsRGBA: true,
			maxMemoryUsageInMB: 1024,
			maxResolutionInMP: 200
		});
		if (decoded.width !== W || decoded.height !== H) return void 0;
		px = fromRgba(decoded.data, ch);
	} catch {
		return;
	}
	else {
		px = decodeStream(img);
		if (!px || px.length < W * H * ch) return void 0;
	}
	const smaskRef = d.get(import_cjs.PDFName.of("SMask"));
	let mask;
	const maskOf = () => {
		if (mask !== void 0) return mask ?? void 0;
		mask = null;
		const sm = smaskRef instanceof import_cjs.PDFRef ? doc.context.lookup(smaskRef) : void 0;
		if (!(sm instanceof import_cjs.PDFRawStream)) return void 0;
		const mw = sm.dict.lookupMaybe(import_cjs.PDFName.of("Width"), import_cjs.PDFNumber)?.asNumber();
		const mh = sm.dict.lookupMaybe(import_cjs.PDFName.of("Height"), import_cjs.PDFNumber)?.asNumber();
		const mpx = sm.dict.lookupMaybe(import_cjs.PDFName.of("BitsPerComponent"), import_cjs.PDFNumber)?.asNumber() === 8 && mw === W && mh === H ? decodeStream(sm) : void 0;
		if (mpx && mpx.length >= W * H) mask = mpx;
		return mask ?? void 0;
	};
	return {
		W,
		H,
		ch,
		isJpeg,
		px: px.subarray(0, W * H * ch),
		maskOf,
		smaskRef: smaskRef instanceof import_cjs.PDFRef ? smaskRef : void 0
	};
}
/** Encodes a decoded image for one level, or undefined when the result would not be clearly smaller than `original` bytes. */
async function encodeImage(img, target, displayed, original) {
	const { W, H, ch, isJpeg, px } = img;
	const needW = Math.ceil(displayed.w / 72 * target.dpi);
	const needH = Math.ceil(displayed.h / 72 * target.dpi);
	const scale = Math.min(1, needW / W, needH / H);
	let nw = W, nh = H;
	if (scale < .9) {
		nw = Math.max(1, Math.round(W * scale));
		nh = Math.max(1, Math.round(H * scale));
	}
	let mask;
	if (img.smaskRef && (nw !== W || nh !== H)) {
		const samples = img.maskOf();
		if (!samples) {
			nw = W;
			nh = H;
		} else mask = downsample(samples, W, H, 1, nw, nh);
	}
	const resized = nw !== W || nh !== H ? downsample(px, W, H, ch, nw, nh) : px;
	const sameSize = nw === W && nh === H;
	const jpegOut = isJpeg || looksLikePhoto(resized, ch) ? await encodeJpegBest(resized, nw, nh, ch, target.quality) : void 0;
	const flateData = !isJpeg && !(sameSize && jpegOut === void 0) ? zlibSync(resized, { level: 9 }) : void 0;
	if (!jpegOut && !flateData) return void 0;
	const useJpeg = !!jpegOut && (!flateData || flateData.length > jpegOut.data.length * 1.5);
	const data = useJpeg ? jpegOut.data : flateData;
	if (data.length >= original * .95) return void 0;
	return {
		data,
		filter: useJpeg ? "DCTDecode" : "FlateDecode",
		rgb: useJpeg && jpegOut.components !== ch,
		nw,
		nh,
		mask
	};
}
function maskStream(doc, enc) {
	return doc.context.flateStream(enc.mask, {
		Type: "XObject",
		Subtype: "Image",
		Width: enc.nw,
		Height: enc.nh,
		ColorSpace: "DeviceGray",
		BitsPerComponent: 8
	});
}
async function recompressImage(doc, ref, img, target, displayed) {
	const decoded = decodeImage(doc, img);
	if (!decoded) return "skipped";
	const enc = await encodeImage(decoded, target, displayed, img.contents.length);
	if (!enc) return "skipped";
	const d = img.dict;
	const dict = {
		Type: "XObject",
		Subtype: "Image",
		Width: enc.nw,
		Height: enc.nh,
		BitsPerComponent: 8,
		Filter: enc.filter
	};
	const stream = doc.context.stream(enc.data, dict);
	stream.dict.set(import_cjs.PDFName.of("ColorSpace"), enc.rgb ? import_cjs.PDFName.of("DeviceRGB") : d.get(import_cjs.PDFName.of("ColorSpace")));
	if (decoded.smaskRef) {
		stream.dict.set(import_cjs.PDFName.of("SMask"), decoded.smaskRef);
		if (enc.mask) doc.context.assign(decoded.smaskRef, maskStream(doc, enc));
	}
	const interp = d.get(import_cjs.PDFName.of("Interpolate"));
	if (interp) stream.dict.set(import_cjs.PDFName.of("Interpolate"), interp);
	doc.context.assign(ref, stream);
	return enc.nw !== decoded.W || enc.nh !== decoded.H ? "downsampled" : "recompressed";
}
function deflateUncompressedStreams(doc) {
	for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
		if (!(obj instanceof import_cjs.PDFRawStream)) continue;
		if (filters$1(obj.dict).length > 0 || obj.contents.length < 256) continue;
		if (obj.dict.get(import_cjs.PDFName.of("Type")) === import_cjs.PDFName.of("Metadata")) continue;
		const packed = zlibSync(obj.contents, { level: 9 });
		if (packed.length >= obj.contents.length * .9) continue;
		const s = doc.context.stream(packed, {});
		for (const [k, v] of obj.dict.entries()) if (k !== import_cjs.PDFName.of("Length")) s.dict.set(k, v);
		s.dict.set(import_cjs.PDFName.of("Filter"), import_cjs.PDFName.of("FlateDecode"));
		doc.context.assign(ref, s);
	}
}
/** Deletes objects no longer reachable from the document catalog or info dictionary (e.g. replaced images). */
function removeUnreachable(doc) {
	const ctx = doc.context;
	const seen = /* @__PURE__ */ new Set();
	const queue = [ctx.trailerInfo.Root, ctx.trailerInfo.Info].filter(Boolean);
	while (queue.length) {
		const o = queue.pop();
		if (o instanceof import_cjs.PDFRef) {
			const key = o.toString();
			if (seen.has(key)) continue;
			seen.add(key);
			const v = ctx.lookup(o);
			if (v) queue.push(v);
		} else if (o instanceof import_cjs.PDFDict) for (const [, v] of o.entries()) queue.push(v);
		else if (o instanceof import_cjs.PDFArray) for (const v of o.asArray()) queue.push(v);
		else if (o instanceof import_cjs.PDFStream) queue.push(o.dict);
	}
	for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.toString())) ctx.delete(ref);
}

// packages/core/dist/content.js
/**
* A small reader and writer for PDF content streams (the drawing instructions of a page).
* Each operator keeps the byte span it came from, so a stream can be rewritten by copying the
* operators that do not change and serializing only the ones that do.
*/
const WS = /* @__PURE__ */ new Set([
	0,
	9,
	10,
	12,
	13,
	32
]);
const DELIM = /* @__PURE__ */ new Set([
	40,
	41,
	60,
	62,
	91,
	93,
	123,
	125,
	47,
	37
]);
const isRegular = (c) => !WS.has(c) && !DELIM.has(c);
var ContentSyntaxError = class extends Error {};
/** Parses a content stream into operators. Throws ContentSyntaxError on input it cannot read safely. */
function parseContent(buf) {
	let i = 0;
	const n = buf.length;
	const ops = [];
	let args = [];
	let argStart = -1;
	const skipSpace = () => {
		while (i < n) {
			const c = buf[i];
			if (WS.has(c)) i++;
			else if (c === 37) while (i < n && buf[i] !== 10 && buf[i] !== 13) i++;
			else break;
		}
	};
	const readWord = () => {
		const s = i;
		while (i < n && isRegular(buf[i])) i++;
		return String.fromCharCode(...buf.subarray(s, i));
	};
	const readLiteral = () => {
		i++;
		const out = [];
		let depth = 1;
		while (i < n) {
			const c = buf[i++];
			if (c === 92) {
				const e = buf[i++];
				if (e === void 0) break;
				const map = {
					110: 10,
					114: 13,
					116: 9,
					98: 8,
					102: 12,
					40: 40,
					41: 41,
					92: 92
				};
				if (e in map) out.push(map[e]);
				else if (e >= 48 && e <= 55) {
					let v = e - 48;
					for (let k = 0; k < 2 && i < n && buf[i] >= 48 && buf[i] <= 55; k++) v = v * 8 + (buf[i++] - 48);
					out.push(v & 255);
				} else if (e === 13) {
					if (buf[i] === 10) i++;
				} else if (e !== 10) out.push(e);
				continue;
			}
			if (c === 40) depth++;
			if (c === 41 && --depth === 0) return Uint8Array.from(out);
			out.push(c);
		}
		throw new ContentSyntaxError("unterminated string");
	};
	const readHex = () => {
		i++;
		const digits = [];
		while (i < n && buf[i] !== 62) {
			const c = buf[i++];
			if (WS.has(c)) continue;
			const v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
			if (v < 0) throw new ContentSyntaxError("bad hex string");
			digits.push(v);
		}
		i++;
		if (digits.length % 2) digits.push(0);
		const out = new Uint8Array(digits.length / 2);
		for (let k = 0; k < out.length; k++) out[k] = digits[2 * k] << 4 | digits[2 * k + 1];
		return out;
	};
	const readOperand = () => {
		skipSpace();
		const c = buf[i];
		if (c === 47) {
			i++;
			return {
				type: "name",
				value: readWord()
			};
		}
		if (c === 40) return {
			type: "string",
			value: readLiteral()
		};
		if (c === 60 && buf[i + 1] === 60) {
			i += 2;
			const dict = /* @__PURE__ */ new Map();
			for (;;) {
				skipSpace();
				if (buf[i] === 62 && buf[i + 1] === 62) {
					i += 2;
					break;
				}
				if (i >= n) throw new ContentSyntaxError("unterminated dictionary");
				const key = readOperand();
				if (typeof key === "string" || key.type !== "name") throw new ContentSyntaxError("bad dictionary key");
				const val = readOperand();
				if (typeof val === "string") throw new ContentSyntaxError("bad dictionary value");
				dict.set(key.value, val);
			}
			return {
				type: "dict",
				value: dict
			};
		}
		if (c === 60) return {
			type: "string",
			value: readHex()
		};
		if (c === 91) {
			i++;
			const items = [];
			for (;;) {
				skipSpace();
				if (buf[i] === 93) {
					i++;
					break;
				}
				if (i >= n) throw new ContentSyntaxError("unterminated array");
				const v = readOperand();
				if (typeof v === "string") throw new ContentSyntaxError(`operator ${v} inside an array`);
				items.push(v);
			}
			return {
				type: "array",
				value: items
			};
		}
		if (c === 93 || c === 62 || c === 41 || c === 123 || c === 125) {
			i++;
			throw new ContentSyntaxError("unexpected delimiter");
		}
		const word = readWord();
		if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return {
			type: "number",
			value: Number(word)
		};
		if (word === "true" || word === "false") return {
			type: "bool",
			value: word === "true"
		};
		if (word === "null") return { type: "null" };
		return word;
	};
	while (true) {
		skipSpace();
		if (i >= n) break;
		const start = i;
		const tok = readOperand();
		if (typeof tok !== "string") {
			if (argStart < 0) argStart = start;
			args.push(tok);
			continue;
		}
		if (tok === "") throw new ContentSyntaxError("empty token");
		const opStart = argStart < 0 ? start : argStart;
		if (tok === "BI") {
			const dict = /* @__PURE__ */ new Map();
			for (;;) {
				skipSpace();
				const save = i;
				const key = readOperand();
				if (key === "ID") break;
				if (typeof key === "string" || key.type !== "name") {
					i = save;
					throw new ContentSyntaxError("bad inline image");
				}
				const val = readOperand();
				if (typeof val === "string") throw new ContentSyntaxError("bad inline image value");
				dict.set(key.value, val);
			}
			i++;
			let end = -1;
			for (let k = i; k < n - 1; k++) if (buf[k] === 69 && buf[k + 1] === 73 && WS.has(buf[k - 1]) && (k + 2 >= n || WS.has(buf[k + 2]))) {
				end = k + 2;
				break;
			}
			if (end < 0) throw new ContentSyntaxError("unterminated inline image");
			i = end;
			ops.push({
				op: "BI",
				args: [],
				start: opStart,
				end,
				inline: dict
			});
		} else ops.push({
			op: tok,
			args,
			start: opStart,
			end: i
		});
		args = [];
		argStart = -1;
	}
	if (args.length) throw new ContentSyntaxError("operands without an operator");
	return ops;
}
const num = (v) => Number.isInteger(v) ? String(v) : String(Math.round(v * 1e5) / 1e5);
const hex$1 = (b) => `<${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}>`;
function serializeOperand(o) {
	switch (o.type) {
		case "number": return num(o.value);
		case "name": return `/${o.value}`;
		case "string": return hex$1(o.value);
		case "array": return `[${o.value.map(serializeOperand).join(" ")}]`;
		case "dict": return `<<${[...o.value].map(([k, v]) => `/${k} ${serializeOperand(v)}`).join(" ")}>>`;
		case "bool": return String(o.value);
		case "null": return "null";
	}
}
const serializeOp = (op, args) => args.length ? `${args.map(serializeOperand).join(" ")} ${op}` : op;
/**
* Rebuilds a content stream: operators listed in `replace` are written as given (an empty list
* drops them), and every other operator is copied byte for byte from the source.
*/
function rewriteContent(src, ops, replace, prefix = "", suffix = "") {
	const enc = new TextEncoder();
	const parts = [enc.encode(prefix)];
	for (const op of ops) {
		const r = replace.get(op);
		if (r === void 0) parts.push(src.subarray(op.start, op.end), enc.encode("\n"));
		else if (r.length) parts.push(enc.encode(r.join("\n") + "\n"));
	}
	parts.push(enc.encode(suffix));
	const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
}

// packages/core/dist/redact.js
var import_lib$1 = require_lib();
const IDENTITY = [
	1,
	0,
	0,
	1,
	0,
	0
];
const mul$4 = (m, n) => [
	m[0] * n[0] + m[1] * n[2],
	m[0] * n[1] + m[1] * n[3],
	m[2] * n[0] + m[3] * n[2],
	m[2] * n[1] + m[3] * n[3],
	m[4] * n[0] + m[5] * n[2] + n[4],
	m[4] * n[1] + m[5] * n[3] + n[5]
];
const apply$3 = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function invert(m) {
	const det = m[0] * m[3] - m[1] * m[2];
	if (Math.abs(det) < 1e-12) return void 0;
	return [
		m[3] / det,
		-m[1] / det,
		-m[2] / det,
		m[0] / det,
		(m[2] * m[5] - m[3] * m[4]) / det,
		(m[1] * m[4] - m[0] * m[5]) / det
	];
}
const boxOf$1 = (pts) => ({
	x0: Math.min(...pts.map((p) => p[0])),
	y0: Math.min(...pts.map((p) => p[1])),
	x1: Math.max(...pts.map((p) => p[0])),
	y1: Math.max(...pts.map((p) => p[1]))
});
const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const intersects = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const contains = (outer, inner, tol = 1) => inner.x0 >= outer.x0 - tol && inner.y0 >= outer.y0 - tol && inner.x1 <= outer.x1 + tol && inner.y1 <= outer.y1 + tol;
/** A glyph goes when its center is inside an area or a third of it is covered. */
function glyphHit(g, rects) {
	const cx = (g.x0 + g.x1) / 2, cy = (g.y0 + g.y1) / 2;
	const area = Math.max(1e-6, (g.x1 - g.x0) * (g.y1 - g.y0));
	return rects.some((r) => cx > r.x0 && cx < r.x1 && cy > r.y0 && cy < r.y1 || overlap(g, r) / area >= .34);
}
let standardNames;
function winAnsiName(code) {
	if (!standardNames) {
		standardNames = /* @__PURE__ */ new Map();
		const enc = import_lib$1.Encodings.WinAnsi;
		for (const cp of enc.supportedCodePoints) {
			const { code: c, name } = enc.encodeUnicodeCodePoint(cp);
			if (!standardNames.has(c)) standardNames.set(c, name);
		}
	}
	return standardNames.get(code);
}
const STANDARD = /* @__PURE__ */ new Set([
	"Courier",
	"Courier-Bold",
	"Courier-Oblique",
	"Courier-BoldOblique",
	"Helvetica",
	"Helvetica-Bold",
	"Helvetica-Oblique",
	"Helvetica-BoldOblique",
	"Times-Roman",
	"Times-Bold",
	"Times-Italic",
	"Times-BoldItalic",
	"Symbol",
	"ZapfDingbats"
]);
const ALIASES = {
	Arial: "Helvetica",
	"Arial,Bold": "Helvetica-Bold",
	TimesNewRoman: "Times-Roman",
	CourierNew: "Courier"
};
function fontInfo(doc, font) {
	const fallback = {
		twoByte: false,
		vertical: false,
		width: () => 600,
		ascent: 800,
		descent: -200
	};
	if (!font) return fallback;
	const lookupNum = (d, k) => d?.lookupMaybe(import_cjs.PDFName.of(k), import_cjs.PDFNumber)?.asNumber();
	const subtype = font.lookupMaybe(import_cjs.PDFName.of("Subtype"), import_cjs.PDFName)?.asString();
	const metrics = (descriptor) => {
		const a = lookupNum(descriptor, "Ascent");
		const d = lookupNum(descriptor, "Descent");
		return {
			ascent: a && a > 0 ? a : 800,
			descent: d && d < 0 ? d : -200
		};
	};
	if (subtype === "/Type0") {
		const enc = font.lookup(import_cjs.PDFName.of("Encoding"));
		const encName = enc instanceof import_cjs.PDFName ? enc.asString() : "";
		const descendant = font.lookupMaybe(import_cjs.PDFName.of("DescendantFonts"), import_cjs.PDFArray)?.lookup(0, import_cjs.PDFDict);
		const dw = lookupNum(descendant, "DW") ?? 1e3;
		const widths = /* @__PURE__ */ new Map();
		const w = descendant?.lookupMaybe(import_cjs.PDFName.of("W"), import_cjs.PDFArray);
		if (w) {
			const items = w.asArray().map((x) => doc.context.lookup(x));
			for (let k = 0; k < items.length;) {
				const first = items[k];
				const second = items[k + 1];
				if (!(first instanceof import_cjs.PDFNumber)) break;
				if (second instanceof import_cjs.PDFArray) {
					second.asArray().forEach((v, j) => {
						const n = doc.context.lookup(v);
						if (n instanceof import_cjs.PDFNumber) widths.set(first.asNumber() + j, n.asNumber());
					});
					k += 2;
				} else {
					const last = second instanceof import_cjs.PDFNumber ? second.asNumber() : first.asNumber();
					const value = items[k + 2] instanceof import_cjs.PDFNumber ? items[k + 2].asNumber() : dw;
					for (let c = first.asNumber(); c <= last && c - first.asNumber() < 65536; c++) widths.set(c, value);
					k += 3;
				}
			}
		}
		return {
			twoByte: true,
			vertical: encName.endsWith("-V"),
			width: (c) => widths.get(c) ?? dw,
			...metrics(descendant?.lookupMaybe(import_cjs.PDFName.of("FontDescriptor"), import_cjs.PDFDict))
		};
	}
	const descriptor = font.lookupMaybe(import_cjs.PDFName.of("FontDescriptor"), import_cjs.PDFDict);
	const first = lookupNum(font, "FirstChar") ?? 0;
	const list = font.lookupMaybe(import_cjs.PDFName.of("Widths"), import_cjs.PDFArray)?.asArray().map((x) => {
		const n = doc.context.lookup(x);
		return n instanceof import_cjs.PDFNumber ? n.asNumber() : 0;
	});
	const missing = lookupNum(descriptor, "MissingWidth");
	let scale = 1;
	let m = metrics(descriptor);
	if (subtype === "/Type3") {
		const fm = font.lookupMaybe(import_cjs.PDFName.of("FontMatrix"), import_cjs.PDFArray)?.asArray().map((x) => doc.context.lookup(x).asNumber());
		scale = (fm?.[0] ?? .001) * 1e3;
		const bb = font.lookupMaybe(import_cjs.PDFName.of("FontBBox"), import_cjs.PDFArray)?.asArray().map((x) => doc.context.lookup(x).asNumber());
		if (bb && fm) m = {
			ascent: Math.max(bb[3] * fm[3] * 1e3, 100),
			descent: Math.min(bb[1] * fm[3] * 1e3, 0)
		};
	}
	let standard;
	const base = font.lookupMaybe(import_cjs.PDFName.of("BaseFont"), import_cjs.PDFName)?.asString().slice(1).replace(/^[A-Z]{6}\+/, "");
	if (!list && base) {
		const name = STANDARD.has(base) ? base : ALIASES[base];
		if (name) standard = import_lib$1.Font.load(name);
	}
	return {
		twoByte: false,
		vertical: false,
		width: (c) => {
			const fromList = list?.[c - first];
			if (fromList !== void 0) return fromList * scale;
			if (standard) {
				const glyph = winAnsiName(c);
				const w = glyph ? standard.getWidthOfGlyph(glyph) : void 0;
				if (typeof w === "number") return w;
			}
			return missing ?? 600;
		},
		...m
	};
}
/** A new stream with the given bytes and every entry of `dict` (but its length). */
function streamWith(doc, bytes, dict, flate = false) {
	const s = flate ? doc.context.flateStream(bytes, {}) : doc.context.stream(bytes, {});
	for (const [k, v] of dict.entries()) {
		if (k === import_cjs.PDFName.of("Length") || flate && (k === import_cjs.PDFName.of("Filter") || k === import_cjs.PDFName.of("DecodeParms"))) continue;
		s.dict.set(k, v);
	}
	return s;
}
/** Paints the boxes into an image (and its transparency mask). Undefined when the format is not editable here. */
function paintImage(doc, img, boxes) {
	const dict = img.dict;
	const W = dict.lookupMaybe(import_cjs.PDFName.of("Width"), import_cjs.PDFNumber)?.asNumber() ?? 0;
	const H = dict.lookupMaybe(import_cjs.PDFName.of("Height"), import_cjs.PDFNumber)?.asNumber() ?? 0;
	const bpc = dict.lookupMaybe(import_cjs.PDFName.of("BitsPerComponent"), import_cjs.PDFNumber)?.asNumber() ?? 8;
	if (!W || !H) return void 0;
	const clip = (b) => ({
		x0: Math.max(0, Math.floor(b.x0)),
		y0: Math.max(0, Math.floor(b.y0)),
		x1: Math.min(W, Math.ceil(b.x1)),
		y1: Math.min(H, Math.ceil(b.y1))
	});
	const copy = () => {
		const d = dict.clone(doc.context);
		for (const k of [
			"Filter",
			"DecodeParms",
			"Length"
		]) d.delete(import_cjs.PDFName.of(k));
		return d;
	};
	let out;
	const jpg = jpegBytes(img);
	if (jpg && bpc === 8) {
		const n = components(doc, dict.get(import_cjs.PDFName.of("ColorSpace")));
		if (n !== 1 && n !== 3) return void 0;
		let px;
		try {
			px = import_jpeg_js.default.decode(jpg, {
				useTArray: true,
				formatAsRGBA: true,
				maxMemoryUsageInMB: 1024,
				maxResolutionInMP: 200
			});
		} catch {
			return;
		}
		for (const b of boxes.map(clip)) for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) {
			const o = (y * px.width + x) * 4;
			px.data[o] = px.data[o + 1] = px.data[o + 2] = 0;
		}
		const d = copy();
		d.set(import_cjs.PDFName.of("Filter"), import_cjs.PDFName.of("DCTDecode"));
		d.set(import_cjs.PDFName.of("ColorSpace"), import_cjs.PDFName.of("DeviceRGB"));
		d.delete(import_cjs.PDFName.of("Decode"));
		out = streamWith(doc, encodeJpeg(px.data, px.width, px.height, 92), d);
	} else if (!jpg && decodable(img)) {
		const raw = decodeStream(img);
		if (!raw) return void 0;
		const isMask = String(dict.get(import_cjs.PDFName.of("ImageMask"))) === "true";
		const cs = dict.get(import_cjs.PDFName.of("ColorSpace"));
		const csv = cs instanceof import_cjs.PDFRef ? doc.context.lookup(cs) : cs;
		const n = isMask ? 1 : csv instanceof import_cjs.PDFArray && csv.get(0) === import_cjs.PDFName.of("Indexed") ? 1 : csv === import_cjs.PDFName.of("DeviceCMYK") ? 4 : components(doc, cs);
		if (!n || bpc !== 8 && bpc !== 1) return void 0;
		const px = new Uint8Array(raw);
		const rowBytes = Math.ceil(W * n * bpc / 8);
		if (px.length < rowBytes * H) return void 0;
		for (const b of boxes.map(clip)) for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) if (bpc === 8) px.fill(0, y * rowBytes + x * n, y * rowBytes + x * n + n);
		else px[y * rowBytes + (x >> 3)] &= ~(128 >> (x & 7));
		const d = copy();
		d.set(import_cjs.PDFName.of("Filter"), import_cjs.PDFName.of("FlateDecode"));
		out = streamWith(doc, zlibSync(px), d);
	} else return;
	const smaskRef = dict.get(import_cjs.PDFName.of("SMask"));
	const smask = smaskRef instanceof import_cjs.PDFRef ? doc.context.lookup(smaskRef) : void 0;
	if (smask instanceof import_cjs.PDFRawStream) {
		const mw = smask.dict.lookupMaybe(import_cjs.PDFName.of("Width"), import_cjs.PDFNumber)?.asNumber() ?? W;
		const mh = smask.dict.lookupMaybe(import_cjs.PDFName.of("Height"), import_cjs.PDFNumber)?.asNumber() ?? H;
		const raw = decodeStream(smask);
		if (!raw || (smask.dict.lookupMaybe(import_cjs.PDFName.of("BitsPerComponent"), import_cjs.PDFNumber)?.asNumber() ?? 8) !== 8) out.dict.delete(import_cjs.PDFName.of("SMask"));
		else {
			const m = new Uint8Array(raw);
			const sx = mw / W, sy = mh / H;
			for (const b of boxes.map(clip)) for (let y = Math.floor(b.y0 * sy); y < Math.ceil(b.y1 * sy); y++) m.fill(255, y * mw + Math.floor(b.x0 * sx), y * mw + Math.ceil(b.x1 * sx));
			const md = smask.dict.clone(doc.context);
			for (const k of [
				"Filter",
				"DecodeParms",
				"Length"
			]) md.delete(import_cjs.PDFName.of(k));
			md.set(import_cjs.PDFName.of("Filter"), import_cjs.PDFName.of("FlateDecode"));
			out.dict.set(import_cjs.PDFName.of("SMask"), doc.context.register(streamWith(doc, zlibSync(m), md)));
		}
	}
	if (dict.get(import_cjs.PDFName.of("Mask")) instanceof import_cjs.PDFRef) out.dict.delete(import_cjs.PDFName.of("Mask"));
	return out;
}
/**
* Redacts one content stream (a page, or a form it draws). Returns the new stream bytes and the
* resources it needs, or undefined when nothing under the areas was found.
*/
function redactStream(scope, src, resources, start, depth) {
	const { doc, rects, counters } = scope;
	let ops;
	try {
		ops = parseContent(src);
	} catch (err) {
		if (err instanceof ContentSyntaxError) throw new HilvanaError("REDACTION_UNSUPPORTED", { reason: err.message });
		throw err;
	}
	const replace = /* @__PURE__ */ new Map();
	let res = resources;
	let resCloned = false;
	const ownResources = () => {
		if (!resCloned) {
			res = (res ?? doc.context.obj({})).clone(doc.context);
			const xo = res.lookupMaybe(import_cjs.PDFName.of("XObject"), import_cjs.PDFDict);
			if (xo) res.set(import_cjs.PDFName.of("XObject"), xo.clone(doc.context));
			resCloned = true;
		}
		return res;
	};
	const xobjects = () => res?.lookupMaybe(import_cjs.PDFName.of("XObject"), import_cjs.PDFDict);
	const pending = /* @__PURE__ */ new Map();
	let gs = {
		ctm: start,
		tc: 0,
		tw: 0,
		tz: 100,
		tl: 0,
		ts: 0,
		size: 0
	};
	const stack = [];
	let tm = IDENTITY;
	let tlm = IDENTITY;
	let path = [];
	const num = (o) => o?.type === "number" ? o.value : 0;
	const fontOf = () => {
		const f = gs.font;
		if (!f) return fontInfo(doc, void 0);
		let info = scope.fonts.get(f);
		if (!info) scope.fonts.set(f, info = fontInfo(doc, f));
		return info;
	};
	/** Walks a string's glyphs from the current text matrix; returns which codes to keep. */
	const show = (bytes, collect) => {
		const font = fontOf();
		const th = gs.tz / 100;
		const step = font.twoByte ? 2 : 1;
		for (let k = 0; k + step <= bytes.length; k += step) {
			const code = step === 2 ? bytes[k] << 8 | bytes[k + 1] : bytes[k];
			const w0 = font.width(code) / 1e3;
			const space = step === 1 && code === 32 ? gs.tw : 0;
			const advance = (w0 * gs.size + gs.tc + space) * th;
			const m = mul$4(tm, gs.ctm);
			const gw = Math.max(w0 * gs.size, gs.size * .05) * th;
			const y0 = font.descent / 1e3 * gs.size + gs.ts;
			const y1 = font.ascent / 1e3 * gs.size + gs.ts;
			const box = font.vertical ? boxOf$1([
				apply$3(m, -gs.size / 2, 0),
				apply$3(m, gs.size / 2, 0),
				apply$3(m, -gs.size / 2, -gs.size),
				apply$3(m, gs.size / 2, -gs.size)
			]) : boxOf$1([
				apply$3(m, 0, y0),
				apply$3(m, gw, y0),
				apply$3(m, 0, y1),
				apply$3(m, gw, y1)
			]);
			collect(bytes.subarray(k, k + step), advance, glyphHit(box, rects));
			tm = font.vertical ? mul$4([
				1,
				0,
				0,
				1,
				0,
				-(gs.size + gs.tc + space)
			], tm) : mul$4([
				1,
				0,
				0,
				1,
				advance,
				0
			], tm);
		}
	};
	/** Rewrites a text-showing operator without the glyphs under the areas. */
	const showOp = (op, items, before) => {
		const out = [];
		let removed = 0;
		let kept = 0;
		let total = 0;
		const th = gs.tz / 100 || 1;
		const units = (advance) => gs.size ? -(advance / th) * 1e3 / gs.size : 0;
		const pushNum = (v) => {
			const last = out[out.length - 1];
			if (last?.type === "number") last.value += v;
			else out.push({
				type: "number",
				value: v
			});
		};
		for (const it of items) if (it.type === "number") {
			tm = fontOf().vertical ? mul$4([
				1,
				0,
				0,
				1,
				0,
				-(it.value / 1e3) * gs.size
			], tm) : mul$4([
				1,
				0,
				0,
				1,
				-(it.value / 1e3) * gs.size * th,
				0
			], tm);
			pushNum(it.value);
			total += it.value;
		} else if (it.type === "string") {
			let buf = [];
			const flush = () => {
				if (buf.length) {
					out.push({
						type: "string",
						value: Uint8Array.from(buf)
					});
					buf = [];
				}
			};
			show(it.value, (code, advance, hit) => {
				total += units(advance);
				if (hit) {
					removed++;
					flush();
					pushNum(units(advance));
				} else {
					kept++;
					buf.push(...code);
				}
			});
			flush();
		}
		if (!removed) return;
		if (scope.strict) {
			counters.glyphs += removed + kept;
			replace.set(op, [...before, serializeOp("TJ", [{
				type: "array",
				value: [{
					type: "number",
					value: total
				}]
			}])]);
			return;
		}
		counters.glyphs += removed;
		replace.set(op, [...before, serializeOp("TJ", [{
			type: "array",
			value: out
		}])]);
	};
	for (const op of ops) {
		const a = op.args;
		switch (op.op) {
			case "q":
				stack.push({ ...gs });
				break;
			case "Q":
				gs = stack.pop() ?? gs;
				break;
			case "cm":
				if (a.length === 6) gs.ctm = mul$4(a.map(num), gs.ctm);
				break;
			case "BT":
				tm = tlm = IDENTITY;
				break;
			case "Tf": {
				const name = a[0]?.type === "name" ? a[0].value : "";
				try {
					gs.font = res?.lookupMaybe(import_cjs.PDFName.of("Font"), import_cjs.PDFDict)?.lookupMaybe(import_cjs.PDFName.of(name), import_cjs.PDFDict);
				} catch {
					gs.font = void 0;
				}
				gs.size = num(a[1]);
				break;
			}
			case "Tc":
				gs.tc = num(a[0]);
				break;
			case "Tw":
				gs.tw = num(a[0]);
				break;
			case "Tz":
				gs.tz = num(a[0]);
				break;
			case "TL":
				gs.tl = num(a[0]);
				break;
			case "Ts":
				gs.ts = num(a[0]);
				break;
			case "Td":
				tm = tlm = mul$4([
					1,
					0,
					0,
					1,
					num(a[0]),
					num(a[1])
				], tlm);
				break;
			case "TD":
				gs.tl = -num(a[1]);
				tm = tlm = mul$4([
					1,
					0,
					0,
					1,
					num(a[0]),
					num(a[1])
				], tlm);
				break;
			case "Tm":
				if (a.length === 6) tm = tlm = a.map(num);
				break;
			case "T*":
				tm = tlm = mul$4([
					1,
					0,
					0,
					1,
					0,
					-gs.tl
				], tlm);
				break;
			case "Tj":
				if (a[0]?.type === "string") showOp(op, [a[0]], []);
				break;
			case "TJ":
				if (a[0]?.type === "array") showOp(op, a[0].value, []);
				break;
			case "'":
				tm = tlm = mul$4([
					1,
					0,
					0,
					1,
					0,
					-gs.tl
				], tlm);
				if (a[0]?.type === "string") showOp(op, [a[0]], ["T*"]);
				break;
			case "\"":
				gs.tw = num(a[0]);
				gs.tc = num(a[1]);
				tm = tlm = mul$4([
					1,
					0,
					0,
					1,
					0,
					-gs.tl
				], tlm);
				if (a[2]?.type === "string") showOp(op, [a[2]], [
					`${a[0] && a[0].type === "number" ? a[0].value : 0} Tw`,
					`${a[1] && a[1].type === "number" ? a[1].value : 0} Tc`,
					"T*"
				]);
				break;
			case "m":
			case "l":
				path.push(apply$3(gs.ctm, num(a[0]), num(a[1])));
				break;
			case "c":
				path.push(apply$3(gs.ctm, num(a[0]), num(a[1])), apply$3(gs.ctm, num(a[2]), num(a[3])), apply$3(gs.ctm, num(a[4]), num(a[5])));
				break;
			case "v":
			case "y":
				path.push(apply$3(gs.ctm, num(a[0]), num(a[1])), apply$3(gs.ctm, num(a[2]), num(a[3])));
				break;
			case "re": {
				const [x, y, w, h] = a.map(num);
				path.push(apply$3(gs.ctm, x, y), apply$3(gs.ctm, x + w, y), apply$3(gs.ctm, x, y + h), apply$3(gs.ctm, x + w, y + h));
				break;
			}
			case "S":
			case "s":
			case "f":
			case "F":
			case "f*":
			case "B":
			case "B*":
			case "b":
			case "b*":
				if (path.length) {
					const b = boxOf$1(path);
					if (rects.some((r) => contains(r, b))) {
						replace.set(op, ["n"]);
						counters.shapes++;
					}
				}
				path = [];
				break;
			case "n":
				path = [];
				break;
			case "BI": {
				const box = boxOf$1([
					apply$3(gs.ctm, 0, 0),
					apply$3(gs.ctm, 1, 0),
					apply$3(gs.ctm, 0, 1),
					apply$3(gs.ctm, 1, 1)
				]);
				if (rects.some((r) => intersects(r, box))) {
					replace.set(op, []);
					counters.imagesRemoved++;
				}
				break;
			}
			case "Do": {
				const name = a[0]?.type === "name" ? a[0].value : "";
				let ref;
				try {
					ref = xobjects()?.get(import_cjs.PDFName.of(name));
				} catch {
					ref = void 0;
				}
				const xo = ref instanceof import_cjs.PDFRef ? doc.context.lookup(ref) : void 0;
				if (!(xo instanceof import_cjs.PDFRawStream) || !(ref instanceof import_cjs.PDFRef)) break;
				const subtype = xo.dict.get(import_cjs.PDFName.of("Subtype"));
				if (subtype === import_cjs.PDFName.of("Image")) {
					const box = boxOf$1([
						apply$3(gs.ctm, 0, 0),
						apply$3(gs.ctm, 1, 0),
						apply$3(gs.ctm, 0, 1),
						apply$3(gs.ctm, 1, 1)
					]);
					const hits = rects.filter((r) => intersects(r, box));
					if (!hits.length) break;
					const inv = invert(gs.ctm);
					const W = xo.dict.lookupMaybe(import_cjs.PDFName.of("Width"), import_cjs.PDFNumber)?.asNumber() ?? 1;
					const H = xo.dict.lookupMaybe(import_cjs.PDFName.of("Height"), import_cjs.PDFNumber)?.asNumber() ?? 1;
					if (!inv) break;
					const boxes = hits.map((r) => {
						const pts = [
							apply$3(inv, r.x0, r.y0),
							apply$3(inv, r.x1, r.y0),
							apply$3(inv, r.x0, r.y1),
							apply$3(inv, r.x1, r.y1)
						];
						const u = boxOf$1(pts);
						return {
							x0: u.x0 * W,
							x1: u.x1 * W,
							y0: (1 - u.y1) * H,
							y1: (1 - u.y0) * H
						};
					});
					const p = pending.get(name) ?? {
						ref,
						stream: xo,
						boxes: []
					};
					p.boxes.push(...boxes);
					pending.set(name, p);
					op.image = name;
				} else if (subtype === import_cjs.PDFName.of("Form") && depth < 8) {
					const inner = decodeStream(xo);
					if (!inner) throw new HilvanaError("REDACTION_UNSUPPORTED", { reason: "form with an unsupported filter" });
					const fm = xo.dict.lookupMaybe(import_cjs.PDFName.of("Matrix"), import_cjs.PDFArray)?.asArray().map((x) => doc.context.lookup(x).asNumber()) ?? IDENTITY;
					const done = redactStream(scope, inner, xo.dict.lookupMaybe(import_cjs.PDFName.of("Resources"), import_cjs.PDFDict) ?? res, mul$4(fm, gs.ctm), depth + 1);
					if (!done) break;
					const d = xo.dict.clone(doc.context);
					for (const k of [
						"Filter",
						"DecodeParms",
						"Length"
					]) d.delete(import_cjs.PDFName.of(k));
					if (done.resources) d.set(import_cjs.PDFName.of("Resources"), done.resources);
					const copyRef = doc.context.register(streamWith(doc, done.bytes, d, true));
					ownResources().lookup(import_cjs.PDFName.of("XObject"), import_cjs.PDFDict).set(import_cjs.PDFName.of(name), copyRef);
				}
				break;
			}
		}
	}
	for (const [name, p] of pending) {
		const painted = paintImage(doc, p.stream, p.boxes);
		if (painted) {
			ownResources().lookup(import_cjs.PDFName.of("XObject"), import_cjs.PDFDict).set(import_cjs.PDFName.of(name), doc.context.register(painted));
			counters.imagesPainted++;
		} else {
			for (const op of ops) if (op.op === "Do" && op.args[0]?.type === "name" && op.args[0].value === name) replace.set(op, []);
			ownResources().lookup(import_cjs.PDFName.of("XObject"), import_cjs.PDFDict).delete(import_cjs.PDFName.of(name));
			counters.imagesRemoved++;
		}
		scope.touched.add(p.ref);
	}
	if (!replace.size && !resCloned) return void 0;
	return {
		bytes: rewriteContent(src, ops, replace),
		resources: resCloned ? res : void 0
	};
}
function pageContent(doc, node) {
	const contents = node.lookup(import_cjs.PDFName.of("Contents"));
	const streams = contents instanceof import_cjs.PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : contents ? [contents] : [];
	const parts = [];
	for (const s of streams) {
		if (!(s instanceof import_cjs.PDFRawStream)) continue;
		const d = decodeStream(s);
		if (!d) throw new HilvanaError("REDACTION_UNSUPPORTED", { reason: "page content with an unsupported filter" });
		parts.push(d);
	}
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length + 1, 0));
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
		out[o++] = 10;
	}
	return out;
}
function parseColor(hex = "#000000") {
	const h = hex.replace("#", "");
	return [
		0,
		2,
		4
	].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
const toBox = (a) => ({
	x0: Math.min(a.x, a.x + a.width),
	x1: Math.max(a.x, a.x + a.width),
	y0: Math.min(a.y, a.y + a.height),
	y1: Math.max(a.y, a.y + a.height)
});
async function redactOnce(bytes, opts, strict) {
	const doc = await load(bytes);
	const pages = doc.getPages();
	const counters = {
		glyphs: 0,
		imagesPainted: 0,
		imagesRemoved: 0,
		shapes: 0
	};
	let annotations = 0;
	const byPage = /* @__PURE__ */ new Map();
	for (const a of opts.areas) {
		if (!Number.isInteger(a.page) || a.page < 1 || a.page > pages.length) throw new HilvanaError("PAGE_OUT_OF_RANGE", {
			page: a.page,
			pageCount: pages.length
		});
		if (![
			a.x,
			a.y,
			a.width,
			a.height
		].every(Number.isFinite) || a.width === 0 || a.height === 0) throw new HilvanaError("INVALID_ARGUMENT", { area: a });
		byPage.set(a.page, [...byPage.get(a.page) ?? [], toBox(a)]);
	}
	const fonts = /* @__PURE__ */ new Map();
	const touched = /* @__PURE__ */ new Set();
	const [r, g, b] = parseColor(opts.color);
	for (const [n, rects] of byPage) {
		const node = pages[n - 1].node;
		const src = pageContent(doc, node);
		const done = redactStream({
			doc,
			rects,
			counters,
			strict: strict.has(n),
			fonts,
			touched
		}, src, node.Resources(), IDENTITY, 0);
		const fill = `\nq ${r} ${g} ${b} rg ${rects.map((x) => `${x.x0} ${x.y0} ${x.x1 - x.x0} ${x.y1 - x.y0} re`).join(" ")} f Q\n`;
		const body = done ? done.bytes : src;
		const enc = new TextEncoder();
		const head = enc.encode("q\n"), tail = enc.encode(`\nQ${fill}`);
		const content = new Uint8Array(head.length + body.length + tail.length);
		content.set(head);
		content.set(body, head.length);
		content.set(tail, head.length + body.length);
		node.set(import_cjs.PDFName.of("Contents"), doc.context.register(doc.context.flateStream(content)));
		if (done?.resources) node.set(import_cjs.PDFName.of("Resources"), done.resources);
		node.delete(import_cjs.PDFName.of("Thumb"));
		node.delete(import_cjs.PDFName.of("PieceInfo"));
		const annots = node.lookupMaybe(import_cjs.PDFName.of("Annots"), import_cjs.PDFArray);
		if (annots) {
			const keep = [];
			for (const ref of annots.asArray()) {
				const an = doc.context.lookup(ref);
				const rect = an instanceof import_cjs.PDFDict ? an.lookupMaybe(import_cjs.PDFName.of("Rect"), import_cjs.PDFArray)?.asArray().map((x) => doc.context.lookup(x).asNumber()) : void 0;
				if (an instanceof import_cjs.PDFDict && rect && rect.length === 4 && rects.some((x) => intersects(x, {
					x0: Math.min(rect[0], rect[2]),
					y0: Math.min(rect[1], rect[3]),
					x1: Math.max(rect[0], rect[2]),
					y1: Math.max(rect[1], rect[3])
				}))) {
					annotations++;
					(an.has(import_cjs.PDFName.of("T")) ? an : an.lookupMaybe(import_cjs.PDFName.of("Parent"), import_cjs.PDFDict))?.delete(import_cjs.PDFName.of("V"));
					an.delete(import_cjs.PDFName.of("AP"));
					continue;
				}
				keep.push(ref);
			}
			if (keep.length !== annots.size()) node.set(import_cjs.PDFName.of("Annots"), doc.context.obj(keep));
		}
	}
	const catalog = doc.catalog;
	const structureRemoved = catalog.has(import_cjs.PDFName.of("StructTreeRoot"));
	catalog.delete(import_cjs.PDFName.of("StructTreeRoot"));
	catalog.delete(import_cjs.PDFName.of("MarkInfo"));
	dropSignatures(doc);
	removeUnreachable(doc);
	for (const n of byPage.keys()) if (reachableFrom(doc, pages[n - 1].node.Resources(), pages[n - 1].node.get(import_cjs.PDFName.of("Annots")), touched)) throw new HilvanaError("REDACTION_INCOMPLETE", {
		pages: String(n),
		reason: "an image under an area is still in the file"
	});
	return {
		bytes: await doc.save({ useObjectStreams: true }),
		report: {
			areas: opts.areas.length,
			pages: [...byPage.keys()].sort((x, y) => x - y),
			...counters,
			annotations,
			structureRemoved,
			strictPass: strict.size > 0
		}
	};
}
/** True when one of `targets` can be reached from a page's resources (inherited ones included) or annotations. */
function reachableFrom(doc, resources, annots, targets) {
	if (!targets.size) return false;
	const seen = /* @__PURE__ */ new Set();
	const walk = (o) => {
		if (!o || seen.has(o)) return false;
		seen.add(o);
		if (o instanceof import_cjs.PDFRef) {
			if (targets.has(o)) return true;
			return walk(doc.context.lookup(o));
		}
		if (o instanceof import_cjs.PDFArray) return o.asArray().some(walk);
		const dict = o instanceof import_cjs.PDFDict ? o : o instanceof import_cjs.PDFRawStream ? o.dict : void 0;
		if (!dict) return false;
		for (const [k, v] of dict.entries()) {
			if (k === import_cjs.PDFName.of("Parent") || k === import_cjs.PDFName.of("P")) continue;
			if (walk(v)) return true;
		}
		return false;
	};
	return walk(resources) || walk(annots);
}
/**
* Text that is still readable inside an area, per page (as a reader would extract it).
* Used to check the result: it must be empty.
*/
async function textInAreas(bytes, areas) {
	const task = (await openPdfJs()).getDocument({
		data: new Uint8Array(bytes),
		verbosity: 0,
		useSystemFonts: false
	});
	const left = /* @__PURE__ */ new Map();
	try {
		const doc = await task.promise;
		const byPage = /* @__PURE__ */ new Map();
		for (const a of areas) byPage.set(a.page, [...byPage.get(a.page) ?? [], toBox(a)]);
		for (const [n, rects] of byPage) {
			const content = await (await doc.getPage(n)).getTextContent();
			let found = "";
			for (const it of content.items) {
				if (!it.str || !it.transform) continue;
				for (const c of charBoxes(it)) {
					if (!c.ch.trim()) continue;
					const cx = (c.box.x0 + c.box.x1) / 2, cy = (c.box.y0 + c.box.y1) / 2;
					if (rects.some((r) => cx > r.x0 + .5 && cx < r.x1 - .5 && cy > r.y0 + .5 && cy < r.y1 - .5)) found += c.ch;
				}
			}
			if (found) left.set(n, found);
		}
	} finally {
		await task.destroy();
	}
	return left;
}
/**
* Removes everything under the areas and covers them. The result is checked by extracting its
* text again; pages that still show text inside an area get a stricter pass (whole text runs that
* touch the area are removed). Throws REDACTION_INCOMPLETE rather than return a file that leaks.
*/
async function redact(bytes, opts) {
	if (!opts.areas.length) throw new HilvanaError("INVALID_ARGUMENT", { redact: "no areas" });
	let res = await redactOnce(bytes, opts, /* @__PURE__ */ new Set());
	let left = await textInAreas(res.bytes, opts.areas);
	if (left.size) {
		res = await redactOnce(bytes, opts, new Set(left.keys()));
		left = await textInAreas(res.bytes, opts.areas);
		if (left.size) throw new HilvanaError("REDACTION_INCOMPLETE", { pages: [...left.keys()].join(", ") });
	}
	return res;
}
const PATTERNS = {
	email: /[\p{L}\p{N}._%+-]+(?:@|(?<=[._\d][\p{L}\p{N}._-]*)(?<!\.(?:com|co|net|org|edu|gov|io|es|mx|ar|cl|pe|ec|us|info))(?:(?:\(d|©|q|0)\s?|\s[o0]\s|\s)(?=[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:com|co|net|org|edu|gov|io|es|mx|ar|cl|pe|ec|us|info)\b))[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu,
	card: /\b(?:\d[ -]?){12,18}\d\b/g,
	phone: /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\b\d{3}[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/g,
	number: /(?<![\d$])(?<!\$\s)\b\d(?:[\d.\- ]?\d){5,}\b(?![.,]\d{2}\b)/g
};
function luhn(digits) {
	let sum = 0;
	for (let i = 0; i < digits.length; i++) {
		let d = Number(digits[digits.length - 1 - i]);
		if (i % 2) {
			d *= 2;
			if (d > 9) d -= 9;
		}
		sum += d;
	}
	return sum % 10 === 0;
}
const fold = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function termRegex(term) {
	const t = fold(term.trim());
	if (!t) return void 0;
	if (/^[\d\s.\-]+$/.test(t)) {
		const digits = t.replace(/\D/g, "");
		if (!digits) return void 0;
		return new RegExp(`(?<!\\d)${digits.split("").join("[\\s.\\-]?")}(?!\\d)`, "g");
	}
	return new RegExp(t.split(/\s+/).map(escape).join("\\s+"), "gu");
}
/**
* For a name ("Ana María Pérez"), the user names and addresses built from it, like "ana.perez",
* "maria_64" or a mangled "ana.perez(dcorreo.co": a word of the name (4 letters or more) joined to
* a dot, underscore, digit or "@". The name word alone elsewhere is left to the term itself.
*/
function handleRegex(term) {
	const words = fold(term).split(/\s+/).filter((w) => /^\p{L}{4,}$/u.test(w));
	if (words.length < 2) return void 0;
	return new RegExp(`(?<![\\p{L}\\p{N}._-])(?:${words.map(escape).join("|")})(?=[\\p{L}\\p{N}]*[._\\d@])[\\p{L}\\p{N}._%+@()©-]*`, "gu");
}
let helvetica;
function relativeWidth(ch) {
	helvetica ??= import_lib$1.Font.load("Helvetica");
	const cp = ch.codePointAt(0);
	const enc = import_lib$1.Encodings.WinAnsi;
	if (enc.canEncodeUnicodeCodePoint(cp)) {
		const w = helvetica.getWidthOfGlyph(enc.encodeUnicodeCodePoint(cp).name);
		if (typeof w === "number" && w > 0) return w;
	}
	return 556;
}
function charBoxes(it) {
	const str = it.str ?? "";
	const [a, b, c, d, e, f] = it.transform;
	const chars = [...str];
	const total = chars.reduce((s, ch) => s + relativeWidth(ch), 0) || 1;
	const width = it.width ?? 0;
	const size = Math.hypot(c, d) || it.height || 10;
	const dir = Math.hypot(a, b) ? [a / Math.hypot(a, b), b / Math.hypot(a, b)] : [1, 0];
	const up = [-dir[1], dir[0]];
	let along = 0;
	return chars.map((ch) => {
		const w = relativeWidth(ch) / total * width;
		const p = (s, t) => [e + dir[0] * s + up[0] * t, f + dir[1] * s + up[1] * t];
		const box = boxOf$1([
			p(along, -.22 * size),
			p(along + w, -.22 * size),
			p(along, .9 * size),
			p(along + w, .9 * size)
		]);
		along += w;
		return {
			ch,
			box
		};
	});
}
/** pdf.js 6 uses Promise.withResolvers, which Node.js only has from version 22. */
function ensurePromiseWithResolvers() {
	const AB = ArrayBuffer.prototype;
	for (const name of ["transfer", "transferToFixedLength"]) {
		if (typeof AB[name] === "function") continue;
		AB[name] = function(length) {
			const size = length ?? this.byteLength;
			if (size === this.byteLength && typeof structuredClone === "function") return structuredClone(this, { transfer: [this] });
			const out = new ArrayBuffer(size);
			new Uint8Array(out).set(new Uint8Array(this, 0, Math.min(size, this.byteLength)));
			return out;
		};
	}
	const P = Promise;
	if (typeof P.withResolvers === "function") return;
	P.withResolvers = function withResolvers() {
		let resolve;
		let reject;
		return {
			promise: new Promise((res, rej) => {
				resolve = res;
				reject = rej;
			}),
			resolve,
			reject
		};
	};
}
async function openPdfJs() {
	ensurePromiseWithResolvers();
	const g = globalThis;
	if (!g.pdfjsWorker) g.pdfjsWorker = await import("./vendor-CVFFmsVA.mjs");
	return import("./vendor-Dq1Cv6n6.mjs");
}
/**
* Finds words, numbers and common personal data in a PDF's text and returns the areas that cover
* them, ready for redact(). Scanned pages without a text layer have nothing to find.
*/
async function findText(bytes, query) {
	const regexes = [];
	for (const t of query.terms ?? []) {
		const re = termRegex(t);
		if (re) regexes.push({ re });
		const handle = handleRegex(t);
		if (handle) regexes.push({ re: handle });
	}
	for (const p of query.patterns ?? []) regexes.push({
		re: new RegExp(PATTERNS[p].source, PATTERNS[p].flags),
		check: p === "card" ? (s) => luhn(s.replace(/\D/g, "")) : void 0
	});
	if (!regexes.length) return [];
	const task = (await openPdfJs()).getDocument({
		data: new Uint8Array(bytes),
		verbosity: 0,
		useSystemFonts: false
	});
	const matches = [];
	try {
		const doc = await task.promise;
		for (let n = 1; n <= doc.numPages; n++) {
			const content = await (await doc.getPage(n)).getTextContent();
			let text = "";
			const boxes = [];
			const items = content.items.filter((it) => it.transform);
			items.forEach((it, i) => {
				for (const c of charBoxes(it)) {
					const folded = fold(c.ch);
					for (const ch of folded.length ? folded : " ") {
						text += ch;
						boxes.push(c.box);
					}
				}
				const next = items[i + 1];
				if (it.hasEOL || !next) {
					text += "\n";
					boxes.push(void 0);
				} else {
					const sameLine = Math.abs((next.transform[5] ?? 0) - (it.transform[5] ?? 0)) < (it.height || 10) * .5;
					const gap = (next.transform[4] ?? 0) - ((it.transform[4] ?? 0) + (it.width ?? 0));
					if (!sameLine) {
						text += "\n";
						boxes.push(void 0);
					} else if (gap > (it.height || 10) * .15) {
						text += " ";
						boxes.push(void 0);
					}
				}
			});
			for (const { re, check } of regexes) for (const m of text.matchAll(re)) {
				if (check && !check(m[0])) continue;
				const span = boxes.slice(m.index, m.index + m[0].length);
				const lines = [];
				for (const bx of span) {
					if (!bx) continue;
					const line = lines.find((l) => Math.abs((l.y0 + l.y1) / 2 - (bx.y0 + bx.y1) / 2) < (bx.y1 - bx.y0) * .5);
					if (line) {
						line.x0 = Math.min(line.x0, bx.x0);
						line.x1 = Math.max(line.x1, bx.x1);
						line.y0 = Math.min(line.y0, bx.y0);
						line.y1 = Math.max(line.y1, bx.y1);
					} else lines.push({ ...bx });
				}
				if (!lines.length) continue;
				matches.push({
					page: n,
					text: m[0],
					areas: lines.map((l) => {
						const h = l.y1 - l.y0;
						return {
							page: n,
							x: l.x0 - .5,
							y: l.y0 - h * .05,
							width: l.x1 - l.x0 + 1,
							height: h * 1.2
						};
					})
				});
			}
		}
	} finally {
		await task.destroy();
	}
	return matches;
}

// packages/core/dist/kdp.js
/**
* Amazon KDP print interiors: what KDP checks on a manuscript PDF (trim size and bleed, page count,
* margins and gutter, embedded fonts, image resolution, transparency, and non-printing content), and
* the corrections that can be made safely. Specifications from KDP's help pages ("Set Trim Size,
* Bleed, and Margins", "Paperback Submission Guidelines"), checked on 2026-11-26.
*
* Geometry is read with pdf.js; nothing leaves the device and no page text is returned.
*/
const PAPERBACK_TRIMS = [
	"5x8",
	"5.06x7.81",
	"5.25x8",
	"5.5x8.5",
	"6x9",
	"6.14x9.21",
	"6.69x9.61",
	"7x10",
	"7.44x9.69",
	"7.5x9.25",
	"8x10",
	"8.25x6",
	"8.25x8.25",
	"8.25x11",
	"8.5x8.5",
	"8.5x11",
	"8.27x11.69"
];
const HARDCOVER_TRIMS = [
	"5.5x8.5",
	"6x9",
	"6.14x9.21",
	"7x10",
	"8.25x11"
];
/** Margin tiers: up to this page count, this gutter (inches). */
const GUTTER = [
	[150, .375],
	[300, .5],
	[500, .625],
	[700, .75],
	[1e400, .875]
];
const BLEED_W = .125;
const BLEED_H = .25;
/** Page sizes may be rounded by the exporting program (Word writes 0.13" for 0.125"): 1.5 pt of slack. */
const SIZE_TOLERANCE = 1.5;
const MIN_DPI = 300;
const MAX_TRAILING_BLANK_PAGES = 10;
function trimOf(spec) {
	if (typeof spec.trim !== "string") return {
		...spec.trim,
		label: `${spec.trim.width}x${spec.trim.height}`,
		custom: true
	};
	const m = /^\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:in|")?\s*$/i.exec(spec.trim);
	if (!m) throw new HilvanaError("KDP_TRIM_UNSUPPORTED", { trim: spec.trim });
	const width = Number(m[1]);
	const height = Number(m[2]);
	const label = `${width}x${height}`;
	return {
		width,
		height,
		label,
		custom: !(spec.binding === "hardcover" ? HARDCOVER_TRIMS : PAPERBACK_TRIMS).includes(label)
	};
}
/** Minimum and maximum page counts for a binding, trim and ink (KDP's trim size table). */
function kdpPageRange(spec) {
	const t = trimOf(spec);
	const ink = spec.ink ?? "black-white";
	if (spec.binding === "hardcover") {
		if (t.custom || ink === "black-groundwood" || ink === "standard-color") return void 0;
		return {
			min: 75,
			max: 550
		};
	}
	if (t.custom && (t.width < 4 || t.width > 8.5 || t.height < 6 || t.height > 11.69)) return void 0;
	const a4 = t.label === "8.27x11.69";
	const w85 = t.width === 8.5;
	const w825 = t.width === 8.25;
	const pick = (base, wide825, wide85, aFour) => a4 ? aFour : w85 ? wide85 : w825 ? wide825 : base;
	switch (ink) {
		case "black-white": return {
			min: 24,
			max: pick(828, 800, 590, 780)
		};
		case "black-cream": return {
			min: 24,
			max: pick(776, 750, 550, 730)
		};
		case "black-groundwood": return {
			min: 24,
			max: pick(812, 784, 578, 764)
		};
		case "standard-color": return a4 ? void 0 : {
			min: 72,
			max: 600
		};
		case "premium-color": return {
			min: 24,
			max: pick(828, 800, 590, 590)
		};
	}
}
/** The margins KDP requires for a page count, in inches. Outside, top and bottom are measured from the page edge. */
function kdpMargins(pageCount, bleed) {
	const inside = GUTTER.find(([upTo]) => pageCount <= upTo)[1];
	const edge = bleed ? .375 : .25;
	return {
		inside,
		outside: edge,
		top: edge,
		bottom: edge
	};
}
const mul$3 = (m, n) => [
	m[0] * n[0] + m[1] * n[2],
	m[0] * n[1] + m[1] * n[3],
	m[2] * n[0] + m[3] * n[2],
	m[2] * n[1] + m[3] * n[3],
	m[4] * n[0] + m[5] * n[2] + n[4],
	m[4] * n[1] + m[5] * n[3] + n[5]
];
const apply$2 = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function boxThrough(m, b) {
	const pts = [
		apply$2(m, b[0], b[1]),
		apply$2(m, b[2], b[1]),
		apply$2(m, b[0], b[3]),
		apply$2(m, b[2], b[3])
	];
	return [
		Math.min(...pts.map((p) => p[0])),
		Math.min(...pts.map((p) => p[1])),
		Math.max(...pts.map((p) => p[0])),
		Math.max(...pts.map((p) => p[1]))
	];
}
/** How far from the top or bottom edge a browser prints its header and footer: about half an inch. */
const EDGE_BAND = .6 * 72;
const URL_RE = /(?:https?:\/\/|file:\/\/|\blocalhost[:/]|\bwww\.[a-z0-9-]|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/\S)/i;
const DATETIME_RE = /\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},?\s+\d{1,2}:\d{2}/;
const COUNTER_RE = /^\s*(\d+)\s*(?:\/|de|of|sur|von|di)\s*(\d+)\s*$/i;
/**
* Which signs of a browser's print header and footer a page carries: a web address, a date with a
* time, or a counter like "3/21" or "3 de 21" that matches the page number. Chrome, Edge, Firefox and
* Safari all print some of these at the edges when "Headers and footers" is on.
*/
function browserSigns(edgeText, pageNumber) {
	const signs = /* @__PURE__ */ new Set();
	const joined = edgeText.join(" ");
	if (URL_RE.test(joined)) signs.add("url");
	if (DATETIME_RE.test(joined)) signs.add("datetime");
	for (const t of edgeText) {
		const m = COUNTER_RE.exec(t);
		if (m && Number(m[1]) === pageNumber && Number(m[2]) >= pageNumber) signs.add("counter");
	}
	return signs;
}
/**
* What each page draws, as boxes: text, vector art and images (with their resolution at the size they
* are printed). Clipping is not applied, so content hidden by a clip still counts.
*/
/**
* A box that covers most of the page: as a plain fill, it is a background (often white), not content
* near the edge. 90 % rather than 100 %, so a background scaled into the margins by kdpPrepare still counts as one.
*/
const covers = (b, w, h) => b[2] - b[0] >= w * .9 && b[3] - b[1] >= h * .9;
/**
* One entry per page, or undefined for a page pdf.js could not read (a damaged content stream, or a
* file pdf.js cannot open at all while pdf-lib can). Callers treat those pages as unmeasured.
*/
async function pageGeometry(bytes) {
	const pdfjs = await openPdfJs();
	const task = pdfjs.getDocument({
		data: new Uint8Array(bytes),
		verbosity: 0,
		useSystemFonts: false
	});
	const out = [];
	let doc;
	try {
		doc = await task.promise;
	} catch {
		await task.destroy();
		return out;
	}
	const OPS = pdfjs.OPS;
	try {
		for (let n = 1; n <= doc.numPages; n++) try {
			const page = await doc.getPage(n);
			const [vx0, vy0, vx1, vy1] = page.view;
			const origin = [
				1,
				0,
				0,
				1,
				-vx0,
				-vy0
			];
			const g = {
				width: vx1 - vx0,
				height: vy1 - vy0,
				rotation: page.rotate,
				text: [],
				art: [],
				images: [],
				edgeText: [],
				originX: vx0,
				originY: vy0
			};
			const ol = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
			let ctm = [
				1,
				0,
				0,
				1,
				0,
				0
			];
			const stack = [];
			const imageAt = (pxW, pxH) => {
				const box = boxThrough(mul$3(ctm, origin), [
					0,
					0,
					1,
					1
				]);
				const wIn = Math.hypot(ctm[0], ctm[1]) / 72;
				const hIn = Math.hypot(ctm[2], ctm[3]) / 72;
				if (wIn > 0 && hIn > 0) g.images.push({
					box,
					dpi: Math.min(pxW / wIn, pxH / hIn)
				});
				else g.art.push(box);
			};
			for (let i = 0; i < ol.fnArray.length; i++) {
				const fn = ol.fnArray[i];
				const args = ol.argsArray[i];
				if (fn === OPS.save) stack.push(ctm);
				else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
				else if (fn === OPS.transform) ctm = mul$3(args, ctm);
				else if (fn === OPS.paintFormXObjectBegin) {
					stack.push(ctm);
					const matrix = args[0];
					if (matrix) ctm = mul$3(Array.from(matrix), ctm);
				} else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
				else if (fn === OPS.constructPath) {
					const paint = Number(args[0]);
					const mm = args[2];
					if (paint === OPS.endPath || !mm || !Number.isFinite(mm[0]) || mm[0] > mm[2]) continue;
					const box = boxThrough(mul$3(ctm, origin), [
						mm[0],
						mm[1],
						mm[2],
						mm[3]
					]);
					if ((paint === OPS.fill || paint === OPS.eoFill) && covers(box, g.width, g.height)) continue;
					g.art.push(box);
				} else if (fn === OPS.paintImageXObject || fn === OPS.paintImageXObjectRepeat) imageAt(Number(args[1]) || 0, Number(args[2]) || 0);
				else if (fn === OPS.paintInlineImageXObject) {
					const img = args[0];
					imageAt(img?.width ?? 0, img?.height ?? 0);
				} else if (fn === OPS.paintImageMaskXObject || fn === OPS.paintSolidColorImageMask) g.art.push(boxThrough(mul$3(ctm, origin), [
					0,
					0,
					1,
					1
				]));
			}
			const text = await page.getTextContent();
			for (const it of text.items) {
				if (!("str" in it) || !it.str.trim()) continue;
				const [a, b, , , e, f] = it.transform;
				const angle = Math.atan2(b, a);
				const w = it.width;
				const h = it.height || Math.hypot(a, b);
				const cos = Math.cos(angle), sin = Math.sin(angle);
				const corners = [
					[0, -.25 * h],
					[w, -.25 * h],
					[0, h],
					[w, h]
				].map(([u, v]) => [e + u * cos - v * sin - vx0, f + u * sin + v * cos - vy0]);
				const box = [
					Math.min(...corners.map((c) => c[0])),
					Math.min(...corners.map((c) => c[1])),
					Math.max(...corners.map((c) => c[0])),
					Math.max(...corners.map((c) => c[1]))
				];
				g.text.push(box);
				if (box[3] <= EDGE_BAND || box[1] >= g.height - EDGE_BAND) g.edgeText.push(it.str);
			}
			page.cleanup();
			out.push(g);
		} catch {
			out[n - 1] = void 0;
		}
	} finally {
		await task.destroy();
	}
	return out;
}
/** The area content must stay inside, in points, for a page (page 1 is a right-hand page: gutter on the left). */
function safeBox(pageNumber, width, height, m) {
	const recto = pageNumber % 2 === 1;
	const left = (recto ? m.inside : m.outside) * 72;
	const right = (recto ? m.outside : m.inside) * 72;
	return [
		left,
		m.bottom * 72,
		width - right,
		height - m.top * 72
	];
}
function union(boxes) {
	if (!boxes.length) return void 0;
	return [
		Math.min(...boxes.map((b) => b[0])),
		Math.min(...boxes.map((b) => b[1])),
		Math.max(...boxes.map((b) => b[2])),
		Math.max(...boxes.map((b) => b[3]))
	];
}
/** The content box a page must keep inside its margins: text always; art and images only without bleed. */
function contentBox(g, bleed) {
	return union((bleed ? g.text : [
		...g.text,
		...g.art,
		...g.images.map((i) => i.box)
	]).filter((b) => b[2] > b[0] && b[3] > b[1]));
}
/**
* What each page draws (text, vector art and images), as one box in the page's own coordinates (the
* same space as its MediaBox), undefined for a page with nothing on it, or null for a page pdf.js could not read. Read with pdf.js, on the
* device; no text is returned. Full-page background fills do not count as content.
*/
async function contentBoxes(bytes, pageCount) {
	const geometry = await pageGeometry(bytes);
	const n = Math.max(pageCount ?? 0, geometry.length);
	return Array.from({ length: n }, (_, i) => geometry[i]).map((g) => {
		if (!g) return null;
		const b = contentBox(g, false);
		return b ? [
			b[0] + g.originX,
			b[1] + g.originY,
			b[2] + g.originX,
			b[3] + g.originY
		] : void 0;
	});
}
const outside = (b, s) => b[0] < s[0] - .5 || b[1] < s[1] - .5 || b[2] > s[2] + .5 || b[3] > s[3] + .5;
/**
* Fonts that are not embedded (KDP needs every font embedded). Type 3 fonts are drawn by the file itself.
* `used`: fonts some text is drawn with, on the pages listed. `declared`: fonts a page lists in its
* resources but draws no text with (a font selected for an empty text block, say): nothing prints in them,
* so they are reported apart, as a warning. A page whose drawing instructions cannot be read counts every
* font it lists as used, as before.
*/
function unembeddedFonts(doc) {
	const used = /* @__PURE__ */ new Map();
	const declared = /* @__PURE__ */ new Map();
	const lookup = (o, type) => {
		const v = o instanceof import_cjs.PDFRef ? doc.context.lookup(o) : o;
		return v instanceof type ? v : void 0;
	};
	const embedded = (font) => {
		const subtype = font.get(import_cjs.PDFName.of("Subtype"));
		if (subtype === import_cjs.PDFName.of("Type3")) return true;
		if (subtype === import_cjs.PDFName.of("Type0")) {
			const kids = lookup(font.get(import_cjs.PDFName.of("DescendantFonts")), import_cjs.PDFArray);
			const kid = kids ? lookup(kids.get(0), import_cjs.PDFDict) : void 0;
			return kid ? embedded(kid) : false;
		}
		const desc = lookup(font.get(import_cjs.PDFName.of("FontDescriptor")), import_cjs.PDFDict);
		return !!desc && [
			"FontFile",
			"FontFile2",
			"FontFile3"
		].some((k) => desc.has(import_cjs.PDFName.of(k)));
	};
	const note = (map, font, page) => {
		const name = String(font.get(import_cjs.PDFName.of("BaseFont")) ?? "(sin nombre)").replace(/^\//, "");
		const pages = map.get(name) ?? [];
		if (!pages.includes(page)) pages.push(page);
		map.set(name, pages);
	};
	const visit = (resources, page, drawn, seen) => {
		if (!resources || seen.has(resources)) return;
		seen.add(resources);
		const fonts = lookup(resources.get(import_cjs.PDFName.of("Font")), import_cjs.PDFDict);
		for (const [, ref] of fonts?.entries() ?? []) {
			const font = lookup(ref, import_cjs.PDFDict);
			if (!font || embedded(font)) continue;
			note(!drawn || drawn.has(font) ? used : declared, font, page);
		}
		const xobjects = lookup(resources.get(import_cjs.PDFName.of("XObject")), import_cjs.PDFDict);
		for (const [, ref] of xobjects?.entries() ?? []) {
			const x = lookup(ref, import_cjs.PDFStream);
			if (x?.dict.get(import_cjs.PDFName.of("Subtype")) === import_cjs.PDFName.of("Form")) visit(lookup(x.dict.get(import_cjs.PDFName.of("Resources")), import_cjs.PDFDict), page, drawn, seen);
		}
	};
	doc.getPages().forEach((p, i) => {
		const resources = p.node.Resources();
		const drawn = p.node.Annots()?.size() ? void 0 : fontsDrawnWith(doc, p.node.Contents(), resources);
		visit(resources, i + 1, drawn, /* @__PURE__ */ new Set());
	});
	return {
		used,
		declared
	};
}
/**
* The font dictionaries a page's content draws text with: those selected (Tf) when a text-showing
* operator (Tj, TJ, ' or ") shows at least one character, following forms (Do) and q/Q. Undefined
* when the content cannot be read.
*/
function fontsDrawnWith(doc, contents, resources) {
	const ctx = doc.context;
	const resolve = (o) => o instanceof import_cjs.PDFRef ? ctx.lookup(o) : o;
	const decode = (o) => {
		const v = resolve(o);
		return v instanceof import_cjs.PDFRawStream ? decodeStream(v) : void 0;
	};
	const drawn = /* @__PURE__ */ new Set();
	const forms = /* @__PURE__ */ new Set();
	const run = (bytes, res, start, depth) => {
		let ops;
		try {
			ops = parseContent(bytes);
		} catch {
			return false;
		}
		const fontsOf = resolve(res?.get(import_cjs.PDFName.of("Font")));
		const xobjects = resolve(res?.get(import_cjs.PDFName.of("XObject")));
		let font = start;
		const stack = [];
		const shows = (a) => !!a && (a.type === "string" && a.value.length > 0 || a.type === "array" && a.value.some(shows));
		for (const op of ops) switch (op.op) {
			case "q":
				stack.push(font);
				break;
			case "Q":
				font = stack.length ? stack.pop() : font;
				break;
			case "Tf": {
				const name = op.args[0];
				const f = name?.type === "name" && fontsOf instanceof import_cjs.PDFDict ? resolve(fontsOf.get(import_cjs.PDFName.of(name.value))) : void 0;
				font = f instanceof import_cjs.PDFDict ? f : void 0;
				break;
			}
			case "Tj":
			case "'":
			case "\"":
			case "TJ":
				if (font && shows(op.args[op.args.length - 1])) drawn.add(font);
				break;
			case "Do": {
				const name = op.args[0];
				const x = name?.type === "name" && xobjects instanceof import_cjs.PDFDict ? resolve(xobjects.get(import_cjs.PDFName.of(name.value))) : void 0;
				if (!(x instanceof import_cjs.PDFRawStream) || x.dict.get(import_cjs.PDFName.of("Subtype")) !== import_cjs.PDFName.of("Form") || forms.has(x) || depth > 16) break;
				forms.add(x);
				const body = decodeStream(x);
				const own = resolve(x.dict.get(import_cjs.PDFName.of("Resources")));
				if (!body || !run(body, own instanceof import_cjs.PDFDict ? own : res, font, depth + 1)) return false;
				break;
			}
		}
		return true;
	};
	const list = resolve(contents);
	const parts = list instanceof import_cjs.PDFArray ? list.asArray() : list ? [list] : [];
	const chunks = [];
	for (const part of parts) {
		const bytes = decode(part);
		if (!bytes) return void 0;
		chunks.push(bytes, new Uint8Array([10]));
	}
	const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
	let at = 0;
	for (const c of chunks) {
		all.set(c, at);
		at += c.length;
	}
	return run(all, resources, void 0, 0) ? drawn : void 0;
}
/** Pages that use transparency (soft masks, or fill or stroke opacity below 1). KDP asks for it flattened. */
function transparentPages(doc) {
	const pages = [];
	const lookup = (o, type) => {
		const v = o instanceof import_cjs.PDFRef ? doc.context.lookup(o) : o;
		return v instanceof type ? v : void 0;
	};
	const uses = (resources, seen) => {
		if (!resources || seen.has(resources)) return false;
		seen.add(resources);
		const gs = lookup(resources.get(import_cjs.PDFName.of("ExtGState")), import_cjs.PDFDict);
		for (const [, ref] of gs?.entries() ?? []) {
			const s = lookup(ref, import_cjs.PDFDict);
			if (!s) continue;
			for (const k of ["ca", "CA"]) {
				const v = s.get(import_cjs.PDFName.of(k));
				if (v instanceof import_cjs.PDFNumber && v.asNumber() < 1) return true;
			}
			const mask = s.get(import_cjs.PDFName.of("SMask"));
			if (mask && mask !== import_cjs.PDFName.of("None")) return true;
		}
		const xobjects = lookup(resources.get(import_cjs.PDFName.of("XObject")), import_cjs.PDFDict);
		for (const [, ref] of xobjects?.entries() ?? []) {
			const x = lookup(ref, import_cjs.PDFStream);
			if (!x) continue;
			if (x.dict.get(import_cjs.PDFName.of("Subtype")) === import_cjs.PDFName.of("Image") && x.dict.has(import_cjs.PDFName.of("SMask"))) return true;
			if (x.dict.get(import_cjs.PDFName.of("Subtype")) === import_cjs.PDFName.of("Form") && uses(lookup(x.dict.get(import_cjs.PDFName.of("Resources")), import_cjs.PDFDict), seen)) return true;
		}
		return false;
	};
	doc.getPages().forEach((p, i) => {
		if (uses(p.node.Resources(), /* @__PURE__ */ new Set())) pages.push(i + 1);
	});
	return pages;
}
/** Checks a print interior against KDP's requirements. Returns structure only, never page text. */
async function kdpCheck(bytes, spec) {
	const trim = trimOf(spec);
	const range = kdpPageRange(spec);
	const bleed = !!spec.bleed;
	const pageSize = {
		width: trim.width + (bleed ? BLEED_W : 0),
		height: trim.height + (bleed ? BLEED_H : 0)
	};
	const doc = await load(bytes);
	const pageCount = doc.getPageCount();
	const margins = kdpMargins(Math.max(pageCount, 24), bleed);
	const issues = [];
	const add = (code, severity, pages, details) => issues.push({
		code,
		severity,
		...pages?.length ? { pages } : {},
		...details ? { details } : {}
	});
	if (!range) add((spec.binding === "hardcover" ? !trim.custom : trim.width >= 4 && trim.width <= 8.5 && trim.height >= 6 && trim.height <= 11.69) ? "KDP_INK_UNSUPPORTED" : "KDP_TRIM_UNSUPPORTED", "error", void 0, {
		binding: spec.binding,
		trim: trim.label,
		ink: spec.ink ?? "black-white"
	});
	const pr = range ?? {
		min: spec.binding === "hardcover" ? 75 : 24,
		max: spec.binding === "hardcover" ? 550 : 828
	};
	if (pageCount < pr.min) add("KDP_PAGE_COUNT_LOW", "error", void 0, {
		count: pageCount,
		min: pr.min
	});
	if (pageCount > pr.max) add("KDP_PAGE_COUNT_HIGH", "error", void 0, {
		count: pageCount,
		max: pr.max
	});
	if (pageCount % 2 === 1) add("KDP_PAGE_COUNT_ODD", "warning", void 0, { count: pageCount });
	const pages = doc.getPages();
	const contentsKey = import_cjs.PDFName.of("Contents");
	let trailingStart = pageCount;
	while (trailingStart > 0) {
		const { node } = pages[trailingStart - 1];
		if (node.Annots()?.size()) break;
		if (node.has(contentsKey)) {
			const contents = node.Contents();
			if (!(contents instanceof import_cjs.PDFArray) || contents.size() !== 0) break;
		}
		trailingStart--;
	}
	const trailing = pageCount - trailingStart;
	if (trailing > MAX_TRAILING_BLANK_PAGES) add("KDP_TRAILING_BLANK_PAGES", "error", Array.from({ length: trailing }, (_, i) => trailingStart + i + 1), {
		count: trailing,
		max: MAX_TRAILING_BLANK_PAGES
	});
	const geometry = await pageGeometry(bytes);
	const wrongSize = [];
	const rotated = [];
	const crossing = [];
	const lowDpi = [];
	const unmeasured = [];
	let minDpi = 1e400;
	for (let i = 0; i < pageCount; i++) if (!geometry[i]) unmeasured.push(i + 1);
	geometry.forEach((g, i) => {
		if (!g) return;
		const n = i + 1;
		if (g.rotation % 180 !== 0) rotated.push(n);
		const sized = Math.abs(g.width - pageSize.width * 72) <= SIZE_TOLERANCE && Math.abs(g.height - pageSize.height * 72) <= SIZE_TOLERANCE;
		if (!sized) wrongSize.push(n);
		const content = sized ? contentBox(g, bleed) : void 0;
		if (content && outside(content, safeBox(n, g.width, g.height, margins))) crossing.push(n);
		for (const img of g.images) {
			const wIn = (img.box[2] - img.box[0]) / 72;
			const hIn = (img.box[3] - img.box[1]) / 72;
			if (wIn < .25 || hIn < .25) continue;
			if (img.dpi < 299.5) {
				if (!lowDpi.includes(n)) lowDpi.push(n);
				minDpi = Math.min(minDpi, img.dpi);
			}
		}
	});
	if (wrongSize.length) add("KDP_PAGE_SIZE", "error", wrongSize, {
		width: pageSize.width,
		height: pageSize.height
	});
	if (rotated.length) add("KDP_PAGE_ROTATED", "error", rotated);
	if (crossing.length) add("KDP_MARGINS", "error", crossing, {
		inside: margins.inside,
		outside: margins.outside
	});
	if (lowDpi.length) add("KDP_LOW_RESOLUTION", "error", lowDpi, {
		dpi: Math.round(minDpi),
		min: MIN_DPI
	});
	if (unmeasured.length) add("KDP_UNMEASURED", "warning", unmeasured);
	const withText = geometry.filter((g) => g?.text.length).length;
	const printed = [];
	const kinds = /* @__PURE__ */ new Set();
	geometry.forEach((g, i) => {
		if (!g) return;
		const signs = browserSigns(g.edgeText, i + 1);
		if (signs.size >= 2) {
			printed.push(i + 1);
			signs.forEach((k) => kinds.add(k));
		}
	});
	if (printed.length && printed.length * 2 >= withText) add("KDP_BROWSER_HEADERS", "error", printed, { signs: [...kinds].sort().join(",") });
	const fonts = unembeddedFonts(doc);
	const pagesOf = (m) => [...new Set([...m.values()].flat())].sort((a, b) => a - b);
	if (fonts.used.size) add("KDP_FONTS_NOT_EMBEDDED", "error", pagesOf(fonts.used), { fonts: [...fonts.used.keys()].join(", ") });
	if (fonts.declared.size) add("KDP_FONTS_DECLARED", "warning", pagesOf(fonts.declared), { fonts: [...fonts.declared.keys()].join(", ") });
	const transparent = transparentPages(doc);
	if (transparent.length) add("KDP_TRANSPARENCY", "warning", transparent);
	const annotated = doc.getPages().map((p, i) => (p.node.Annots()?.size() ?? 0) > 0 ? i + 1 : 0).filter(Boolean);
	if (annotated.length) add("KDP_ANNOTATIONS", "error", annotated);
	if (doc.catalog.has(import_cjs.PDFName.of("Outlines"))) add("KDP_BOOKMARKS", "error");
	const info = await inspect(bytes);
	if (info.encrypted) add("KDP_ENCRYPTED", "error");
	if (info.hasMetadata) add("KDP_METADATA", "warning");
	return {
		ok: !issues.some((x) => x.severity === "error"),
		issues,
		pageCount,
		pageSize,
		margins,
		pageRange: pr
	};
}
/**
* Corrects what can be corrected safely for KDP: pages scaled to the trim size (centered, never
* stretched), content scaled into the margins (books without bleed), an even page count (and, if
* asked, KDP's minimum) with blank pages at the end, and annotations, bookmarks and metadata removed.
* What cannot be fixed here (fonts that are not embedded, low-resolution images, transparency) is left
* for kdpCheck() to report.
*/
async function kdpPrepare(bytes, spec, opts = {}) {
	const trim = trimOf(spec);
	const bleed = !!spec.bleed;
	const W = (trim.width + (bleed ? BLEED_W : 0)) * 72;
	const H = (trim.height + (bleed ? BLEED_H : 0)) * 72;
	const report = {
		resized: [],
		fitted: [],
		added: 0,
		annotationsRemoved: 0,
		bookmarksRemoved: false,
		metadataRemoved: false
	};
	if ((await inspect(bytes)).hasMetadata) {
		bytes = await stripMetadata(bytes);
		report.metadataRemoved = true;
	}
	const doc = await load(bytes);
	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		if (annots?.size()) {
			report.annotationsRemoved += annots.size();
			page.node.delete(import_cjs.PDFName.of("Annots"));
		}
	}
	if (doc.catalog.has(import_cjs.PDFName.of("Outlines"))) {
		doc.catalog.delete(import_cjs.PDFName.of("Outlines"));
		if (doc.catalog.get(import_cjs.PDFName.of("PageMode")) === import_cjs.PDFName.of("UseOutlines")) doc.catalog.delete(import_cjs.PDFName.of("PageMode"));
		report.bookmarksRemoved = true;
	}
	doc.getPages().forEach((page, i) => {
		if (page.getRotation().angle % 180 !== 0) return;
		const box = page.getMediaBox();
		if (Math.abs(box.width - W) <= SIZE_TOLERANCE && Math.abs(box.height - H) <= SIZE_TOLERANCE && box.x === 0 && box.y === 0) return;
		const s = Math.min(W / box.width, H / box.height);
		page.translateContent(-box.x, -box.y);
		page.scaleContent(s, s);
		page.translateContent((W - box.width * s) / 2, (H - box.height * s) / 2);
		page.setMediaBox(0, 0, W, H);
		for (const k of [
			"CropBox",
			"BleedBox",
			"TrimBox",
			"ArtBox"
		]) page.node.delete(import_cjs.PDFName.of(k));
		report.resized.push(i + 1);
	});
	const range = kdpPageRange(spec);
	let target = doc.getPageCount();
	if (opts.padToMinimum && range && target < range.min) target = range.min;
	if (target % 2 === 1) target += 1;
	while (doc.getPageCount() < target) {
		doc.addPage([W, H]);
		report.added++;
	}
	let out = await doc.save({ useObjectStreams: true });
	if ((opts.fitMargins ?? true) && !bleed) {
		const geometry = await pageGeometry(out);
		const margins = kdpMargins(Math.max(geometry.length, 24), false);
		const fitted = await import_cjs.PDFDocument.load(out, { updateMetadata: false });
		let changed = false;
		geometry.forEach((g, i) => {
			if (!g) return;
			const n = i + 1;
			const c = contentBox(g, false);
			const safe = safeBox(n, g.width, g.height, margins);
			if (!c || !outside(c, safe) || g.rotation % 180 !== 0) return;
			const s = Math.min((safe[2] - safe[0]) / (c[2] - c[0]), (safe[3] - safe[1]) / (c[3] - c[1]), 1);
			const place = (lo, hi, slo, shi, size) => size <= shi - slo + .01 ? Math.min(Math.max(lo, slo), shi - size) : slo + (shi - slo - size) / 2;
			const tx = place(c[0], c[2], safe[0], safe[2], (c[2] - c[0]) * s) - s * c[0];
			const ty = place(c[1], c[3], safe[1], safe[3], (c[3] - c[1]) * s) - s * c[1];
			const page = fitted.getPage(i);
			page.scaleContent(s, s);
			page.translateContent(tx, ty);
			report.fitted.push({
				page: n,
				scale: Math.round(s * 1e3) / 1e3
			});
			changed = true;
		});
		if (changed) out = await fitted.save({ useObjectStreams: true });
	}
	return {
		bytes: out,
		report
	};
}
/**
* Builds a coloring book interior for KDP from drawings (PNG or JPEG): every page at the trim size
* (plus bleed when set), each drawing scaled to fill the area inside KDP's margins for the final page count
* and centered there, an even page count, and blank pages up to KDP's minimum when asked. The result
* carries no text, fonts, annotations or metadata. Check it with kdpCheck: low resolution and too many
* trailing blank pages are reported there, not refused here.
*/
async function kdpColoringBook(images, spec, opts = {}) {
	if (images.length === 0) throw new HilvanaError("NO_INPUTS");
	const trim = trimOf(spec);
	const bleed = !!spec.bleed;
	const W = (trim.width + (bleed ? BLEED_W : 0)) * 72;
	const H = (trim.height + (bleed ? BLEED_H : 0)) * 72;
	const singleSided = opts.singleSided ?? true;
	const range = kdpPageRange(spec);
	const drawings = images.map((_, i) => singleSided ? 2 * i + 1 : i + 1);
	const used = singleSided ? 2 * images.length : images.length;
	let pageCount = used;
	if ((opts.padToMinimum ?? true) && range && pageCount < range.min) pageCount = range.min;
	if (pageCount % 2 === 1) pageCount += 1;
	const margins = kdpMargins(pageCount, bleed);
	const doc = await import_cjs.PDFDocument.create({ updateMetadata: false });
	let minDpi = 1e400;
	const pages = Array.from({ length: pageCount }, () => doc.addPage([W, H]));
	for (let i = 0; i < images.length; i++) {
		const img = await embedPlacedImage(doc, images[i]);
		const n = drawings[i];
		const [x0, y0, x1, y1] = safeBox(n, W, H, margins);
		const scale = Math.min((x1 - x0) / img.width, (y1 - y0) / img.height);
		drawPlacedImage(pages[n - 1], img, x0 + (x1 - x0 - img.width * scale) / 2, y0 + (y1 - y0 - img.height * scale) / 2, scale);
		minDpi = Math.min(minDpi, 72 / scale);
	}
	return {
		bytes: await doc.save({ useObjectStreams: true }),
		report: {
			drawings,
			added: pageCount - used,
			pageCount,
			margins,
			minDpi: Math.floor(minDpi)
		}
	};
}

// packages/core/dist/cleanup.js
/**
* Page-level cleanup: crop pages, flatten forms and annotations into the page, and sanitize a file
* (scripts, attachments, external links). Everything runs on the device with pdf-lib; crop's automatic
* mode reads where pages draw with pdf.js (see contentBoxes in kdp.ts).
*/
async function saveDoc(doc) {
	dropSignatures(doc);
	return doc.save({ useObjectStreams: true });
}
/** Smallest page side crop leaves, in points (half an inch). */
const MIN_CROPPED_SIDE = 36;
/**
* Crops pages: the page size becomes the new area (MediaBox and CropBox), as Smallpdf and iLovePDF do.
* What falls outside is hidden, not deleted: it stays in the file. Redaction is what deletes content.
*/
async function crop(bytes, opts) {
	const m = opts.margins;
	if (!!opts.auto === !!m) throw new HilvanaError("INVALID_ARGUMENT", { crop: "margins or auto, one of them" });
	if (m && Object.values(m).some((v) => v !== void 0 && (!Number.isFinite(v) || v < 0))) throw new HilvanaError("INVALID_ARGUMENT", { margins: JSON.stringify(m) });
	const doc = await load(bytes);
	const targets = parsePageRange(opts.pages ?? "all", doc.getPageCount());
	const boxes = opts.auto ? await contentBoxes(bytes, doc.getPageCount()) : [];
	const pad = opts.padding ?? 9;
	const report = {
		cropped: [],
		blank: [],
		unmeasured: []
	};
	for (const i of targets) {
		const page = doc.getPage(i);
		const b = page.getCropBox();
		const base = [
			b.x,
			b.y,
			b.x + b.width,
			b.y + b.height
		];
		let next;
		if (opts.auto) {
			if (boxes[i] === null) {
				report.unmeasured.push(i + 1);
				continue;
			}
			const c = unite(boxes[i] ?? void 0, ...annotationRects(doc, page));
			if (!c) {
				report.blank.push(i + 1);
				continue;
			}
			next = [
				Math.max(base[0], c[0] - pad),
				Math.max(base[1], c[1] - pad),
				Math.min(base[2], c[2] + pad),
				Math.min(base[3], c[3] + pad)
			];
			next = atLeast(next, base, 36);
		} else {
			const side = boxSides(page.getRotation().angle, m);
			next = [
				base[0] + side.left,
				base[1] + side.bottom,
				base[2] - side.right,
				base[3] - side.top
			];
		}
		if (!opts.auto && (next[2] - next[0] < 36 || next[3] - next[1] < 36)) throw new HilvanaError("CROP_TOO_SMALL", { page: i + 1 });
		if (next.every((v, k) => Math.abs(v - base[k]) < .01)) continue;
		const [x0, y0, x1, y1] = next;
		page.setMediaBox(x0, y0, x1 - x0, y1 - y0);
		page.setCropBox(x0, y0, x1 - x0, y1 - y0);
		for (const key of [
			"TrimBox",
			"BleedBox",
			"ArtBox"
		]) if (page.node.has(import_cjs.PDFName.of(key))) page.node.set(import_cjs.PDFName.of(key), doc.context.obj([
			x0,
			y0,
			x1,
			y1
		]));
		report.cropped.push(i + 1);
	}
	return {
		bytes: await saveDoc(doc),
		report
	};
}
function unite(...rects) {
	const rs = rects.filter((r) => !!r && r[2] > r[0] && r[3] > r[1]);
	if (!rs.length) return void 0;
	return [
		Math.min(...rs.map((r) => r[0])),
		Math.min(...rs.map((r) => r[1])),
		Math.max(...rs.map((r) => r[2])),
		Math.max(...rs.map((r) => r[3]))
	];
}
/** Grows a box around its center to at least `min` points a side, without leaving `bounds`. */
function atLeast(r, bounds, min) {
	const grow = (lo, hi, blo, bhi) => {
		if (hi - lo >= min || bhi - blo <= min) return hi - lo >= min ? [lo, hi] : [blo, bhi];
		const mid = (lo + hi) / 2;
		let a = mid - min / 2, b = mid + min / 2;
		if (a < blo) {
			b += blo - a;
			a = blo;
		}
		if (b > bhi) {
			a -= b - bhi;
			b = bhi;
		}
		return [a, b];
	};
	const [x0, x1] = grow(r[0], r[2], bounds[0], bounds[2]);
	const [y0, y1] = grow(r[1], r[3], bounds[1], bounds[3]);
	return [
		x0,
		y0,
		x1,
		y1
	];
}
/** Rectangles of a page's visible annotations (fields, comments, stamps), pop-ups and hidden ones aside. */
function annotationRects(doc, page) {
	const annots = page.node.Annots();
	const out = [];
	for (let k = 0; k < (annots?.size() ?? 0); k++) {
		const a = doc.context.lookup(annots.get(k));
		if (!(a instanceof import_cjs.PDFDict) || a.lookup(import_cjs.PDFName.of("Subtype"))?.toString() === "/Popup") continue;
		if ((a.lookup(import_cjs.PDFName.of("F"))?.asNumber() ?? 0) & 34) continue;
		const r = a.lookup(import_cjs.PDFName.of("Rect"));
		if (!(r instanceof import_cjs.PDFArray) || r.size() < 4) continue;
		const v = r.asArray().map((x) => doc.context.lookup(x).asNumber?.() ?? 0);
		out.push([
			Math.min(v[0], v[2]),
			Math.min(v[1], v[3]),
			Math.max(v[0], v[2]),
			Math.max(v[1], v[3])
		]);
	}
	return out;
}
/** Margins given on the page as shown, mapped to the sides of the page as stored (before /Rotate). */
function boxSides(angle, m) {
	const t = m.top ?? 0, r = m.right ?? 0, b = m.bottom ?? 0, l = m.left ?? 0;
	switch ((Math.round(angle / 90) * 90 % 360 + 360) % 360) {
		case 90: return {
			left: t,
			top: r,
			right: b,
			bottom: l
		};
		case 180: return {
			left: r,
			top: b,
			right: l,
			bottom: t
		};
		case 270: return {
			right: t,
			bottom: r,
			left: b,
			top: l
		};
		default: return {
			left: l,
			top: t,
			right: r,
			bottom: b
		};
	}
}
/** Annotations whose content is not on the page but opens from an icon: drawing the icon would lose it. */
const OPENS_ON_CLICK = /* @__PURE__ */ new Set([
	"/Text",
	"/FileAttachment",
	"/Sound",
	"/Movie",
	"/Screen",
	"/RichMedia",
	"/3D"
]);
/**
* Draws form fields and annotations into the page with their own appearance, then removes them, so
* the result looks the same but can no longer be edited. Links stay, since they draw nothing. Annotations
* without an appearance cannot be drawn faithfully: they are removed only when hidden or a pop-up.
*/
async function flatten(bytes, opts = {}) {
	const forms = opts.forms ?? true;
	const annotations = opts.annotations ?? true;
	const doc = await load(bytes);
	const report = {
		fields: 0,
		annotations: 0,
		removed: 0,
		kept: {
			noAppearance: 0,
			notes: 0
		}
	};
	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		if (!annots) continue;
		const keep = [];
		const kept = /* @__PURE__ */ new Set();
		const popups = [];
		for (let k = 0; k < annots.size(); k++) {
			const raw = annots.get(k);
			const a = doc.context.lookup(raw);
			if (!(a instanceof import_cjs.PDFDict)) continue;
			const subtype = a.lookup(import_cjs.PDFName.of("Subtype"))?.toString();
			const isWidget = subtype === "/Widget";
			if (subtype === "/Link" || (isWidget ? !forms : !annotations)) {
				keep.push(raw);
				kept.add(a);
				continue;
			}
			const flags = a.lookup(import_cjs.PDFName.of("F"))?.asNumber() ?? 0;
			if (subtype === "/Popup") {
				popups.push({
					raw,
					a
				});
				continue;
			}
			if (flags & 34) {
				report.removed++;
				continue;
			}
			if (!isWidget && OPENS_ON_CLICK.has(subtype ?? "")) {
				keep.push(raw);
				kept.add(a);
				report.kept.notes++;
				continue;
			}
			const appearance = appearanceOf(doc, a);
			if (!appearance) {
				if (isWidget) report.removed++;
				else {
					keep.push(raw);
					kept.add(a);
					report.kept.noAppearance++;
				}
				continue;
			}
			drawAppearance(doc, page, a, appearance);
			if (isWidget) report.fields++;
			else report.annotations++;
		}
		for (const { raw, a } of popups) {
			const parent = a.lookup(import_cjs.PDFName.of("Parent"));
			if (parent instanceof import_cjs.PDFDict && kept.has(parent)) keep.push(raw);
			else report.removed++;
		}
		if (keep.length) page.node.set(import_cjs.PDFName.of("Annots"), doc.context.obj(keep));
		else page.node.delete(import_cjs.PDFName.of("Annots"));
	}
	if (forms) doc.catalog.delete(import_cjs.PDFName.of("AcroForm"));
	return {
		bytes: await saveDoc(doc),
		report
	};
}
/** The normal appearance stream of an annotation, picking the current state (/AS) when it has several. */
function appearanceOf(doc, a) {
	const ap = a.lookup(import_cjs.PDFName.of("AP"));
	if (!(ap instanceof import_cjs.PDFDict)) return void 0;
	const nRaw = ap.get(import_cjs.PDFName.of("N"));
	const n = doc.context.lookup(nRaw);
	if (n instanceof import_cjs.PDFStream) return nRaw instanceof import_cjs.PDFRef ? nRaw : n;
	if (n instanceof import_cjs.PDFDict) {
		const as = a.lookup(import_cjs.PDFName.of("AS"));
		if (!(as instanceof import_cjs.PDFName)) return void 0;
		const sRaw = n.get(as);
		const s = doc.context.lookup(sRaw);
		if (s instanceof import_cjs.PDFStream) return sRaw instanceof import_cjs.PDFRef ? sRaw : s;
	}
}
/** Paints an appearance stream at the annotation's rectangle, as PDF 32000 §12.5.5 places it. */
function drawAppearance(doc, page, a, appearance) {
	const stream = appearance instanceof import_cjs.PDFRef ? doc.context.lookup(appearance) : appearance;
	const nums = (key, dict) => {
		const v = dict.lookup(import_cjs.PDFName.of(key));
		return v instanceof import_cjs.PDFArray ? v.asArray().map((x) => doc.context.lookup(x)?.asNumber?.() ?? 0) : void 0;
	};
	const rect = nums("Rect", a);
	const bbox = nums("BBox", stream.dict);
	if (!rect || rect.length < 4 || !bbox || bbox.length < 4) return;
	const mtx = nums("Matrix", stream.dict) ?? [
		1,
		0,
		0,
		1,
		0,
		0
	];
	const corners = [
		[bbox[0], bbox[1]],
		[bbox[2], bbox[1]],
		[bbox[0], bbox[3]],
		[bbox[2], bbox[3]]
	].map(([x, y]) => [mtx[0] * x + mtx[2] * y + mtx[4], mtx[1] * x + mtx[3] * y + mtx[5]]);
	const bx0 = Math.min(...corners.map((c) => c[0])), bx1 = Math.max(...corners.map((c) => c[0]));
	const by0 = Math.min(...corners.map((c) => c[1])), by1 = Math.max(...corners.map((c) => c[1]));
	const [rx0, ry0, rx1, ry1] = [
		Math.min(rect[0], rect[2]),
		Math.min(rect[1], rect[3]),
		Math.max(rect[0], rect[2]),
		Math.max(rect[1], rect[3])
	];
	if (bx1 - bx0 <= 0 || by1 - by0 <= 0) return;
	const sx = (rx1 - rx0) / (bx1 - bx0);
	const sy = (ry1 - ry0) / (by1 - by0);
	stream.dict.set(import_cjs.PDFName.of("Type"), import_cjs.PDFName.of("XObject"));
	stream.dict.set(import_cjs.PDFName.of("Subtype"), import_cjs.PDFName.of("Form"));
	const ref = appearance instanceof import_cjs.PDFRef ? appearance : doc.context.register(appearance);
	const name = page.node.newXObject("Flat", ref);
	page.pushOperators((0, import_cjs.pushGraphicsState)(), (0, import_cjs.concatTransformationMatrix)(sx, 0, 0, sy, rx0 - bx0 * sx, ry0 - by0 * sy), (0, import_cjs.drawObject)(name), (0, import_cjs.popGraphicsState)());
}
const SCRIPT_ACTIONS = /* @__PURE__ */ new Set([
	"/JavaScript",
	"/Rendition",
	"/RichMediaExecute"
]);
const OUTSIDE_ACTIONS = /* @__PURE__ */ new Set([
	"/URI",
	"/Launch",
	"/GoToR",
	"/GoToE",
	"/SubmitForm",
	"/ImportData"
]);
/**
* Removes what can act on its own or reach outside the document: scripts and automatic actions,
* embedded files, and links or actions that open web addresses, other files or programs. Removed
* objects are deleted from the file, not only unlinked. What the page shows does not change.
*/
async function sanitize(bytes, opts = {}) {
	const js = opts.javascript ?? true;
	const files = opts.attachments ?? true;
	const links = opts.links ?? true;
	const doc = await load(bytes);
	const ctx = doc.context;
	const report = {
		javascript: 0,
		attachments: 0,
		links: 0
	};
	const actionKind = (o) => {
		const d = ctx.lookup(o);
		return d instanceof import_cjs.PDFDict ? d.lookup(import_cjs.PDFName.of("S"))?.toString() : void 0;
	};
	const dangerous = (o) => {
		const s = actionKind(o);
		return !!s && (js && SCRIPT_ACTIONS.has(s) || links && OUTSIDE_ACTIONS.has(s));
	};
	const removed = [];
	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		if (!annots) continue;
		const keep = [];
		for (let k = 0; k < annots.size(); k++) {
			const raw = annots.get(k);
			const a = ctx.lookup(raw);
			if (!(a instanceof import_cjs.PDFDict)) {
				keep.push(raw);
				continue;
			}
			const subtype = a.lookup(import_cjs.PDFName.of("Subtype"))?.toString();
			if (files && subtype === "/FileAttachment" || links && subtype === "/Link" && OUTSIDE_ACTIONS.has(actionKind(a.get(import_cjs.PDFName.of("A"))) ?? "")) {
				if (subtype === "/Link") report.links++;
				else report.attachments++;
				if (raw instanceof import_cjs.PDFRef) removed.push(raw);
				continue;
			}
			keep.push(raw);
		}
		if (keep.length) page.node.set(import_cjs.PDFName.of("Annots"), ctx.obj(keep));
		else page.node.delete(import_cjs.PDFName.of("Annots"));
	}
	for (const ref of removed) ctx.delete(ref);
	for (const [, obj] of ctx.enumerateIndirectObjects()) {
		const dicts = obj instanceof import_cjs.PDFDict ? [obj] : obj instanceof import_cjs.PDFStream ? [obj.dict] : [];
		for (const d of dicts) scrubDict(d);
	}
	function scrubDict(d, depth = 0) {
		if (depth > 4) return;
		if (js && d.has(import_cjs.PDFName.of("AA"))) {
			d.delete(import_cjs.PDFName.of("AA"));
			report.javascript++;
		}
		for (const key of ["A", "OpenAction"]) {
			const v = d.get(import_cjs.PDFName.of(key));
			if (v && dangerous(v)) {
				const s = actionKind(v);
				d.delete(import_cjs.PDFName.of(key));
				if (SCRIPT_ACTIONS.has(s)) report.javascript++;
				else report.links++;
			}
		}
		for (const [, v] of d.entries()) if (v instanceof import_cjs.PDFDict) scrubDict(v, depth + 1);
	}
	const names = doc.catalog.lookupMaybe(import_cjs.PDFName.of("Names"), import_cjs.PDFDict);
	if (js && names?.has(import_cjs.PDFName.of("JavaScript"))) {
		names.delete(import_cjs.PDFName.of("JavaScript"));
		report.javascript++;
	}
	if (files && names?.has(import_cjs.PDFName.of("EmbeddedFiles"))) names.delete(import_cjs.PDFName.of("EmbeddedFiles"));
	if (files) doc.catalog.delete(import_cjs.PDFName.of("AF"));
	const drop = [];
	for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
		const dict = obj instanceof import_cjs.PDFDict ? obj : obj instanceof import_cjs.PDFStream ? obj.dict : void 0;
		if (!dict) continue;
		const type = dict.lookup(import_cjs.PDFName.of("Type"))?.toString();
		const s = dict.lookup(import_cjs.PDFName.of("S"))?.toString();
		if (files && (type === "/EmbeddedFile" || type === "/Filespec" && dict.has(import_cjs.PDFName.of("EF")))) {
			if (type === "/EmbeddedFile") report.attachments++;
			drop.push(ref);
		} else if (js && s && SCRIPT_ACTIONS.has(s)) {
			const code = dict.get(import_cjs.PDFName.of("JS"));
			if (code instanceof import_cjs.PDFRef) drop.push(code);
			drop.push(ref);
		}
	}
	for (const ref of drop) ctx.delete(ref);
	return {
		bytes: await saveDoc(doc),
		report
	};
}
/**
* What a file carries that sanitize() removes, without changing it: for inspect(). Counts only;
* no script code, file name or address is returned.
*/
function activeContent(doc) {
	const ctx = doc.context;
	let javascript = !!doc.catalog.lookupMaybe(import_cjs.PDFName.of("Names"), import_cjs.PDFDict)?.has(import_cjs.PDFName.of("JavaScript"));
	let attachments = 0;
	let externalLinks = 0;
	for (const [, obj] of ctx.enumerateIndirectObjects()) {
		const dict = obj instanceof import_cjs.PDFDict ? obj : obj instanceof import_cjs.PDFStream ? obj.dict : void 0;
		if (!dict) continue;
		const type = dict.lookup(import_cjs.PDFName.of("Type"))?.toString();
		const s = dict.lookup(import_cjs.PDFName.of("S"))?.toString();
		if (type === "/EmbeddedFile") attachments++;
		if (s && SCRIPT_ACTIONS.has(s)) javascript = true;
		if (dict.has(import_cjs.PDFName.of("AA"))) javascript = true;
	}
	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		for (let k = 0; k < (annots?.size() ?? 0); k++) {
			const a = ctx.lookup(annots.get(k));
			if (!(a instanceof import_cjs.PDFDict) || a.lookup(import_cjs.PDFName.of("Subtype"))?.toString() !== "/Link") continue;
			const act = ctx.lookup(a.get(import_cjs.PDFName.of("A")));
			const s = act instanceof import_cjs.PDFDict ? act.lookup(import_cjs.PDFName.of("S"))?.toString() : void 0;
			if (s && OUTSIDE_ACTIONS.has(s)) externalLinks++;
		}
	}
	return {
		javascript,
		attachments,
		externalLinks
	};
}

// packages/core/dist/xfa.js
/**
* Field labels from an XFA template (forms made with Adobe LiveCycle Designer, like the IRS and many
* government forms). Their AcroForm fields are named "topmostSubform[0].Page1[0].f1_1[0]" and carry no
* description; the human text lives in the template, as each field's tooltip or caption.
*
* This walks the template the way XFA's naming (SOM) does: named subforms, exclusion groups, areas and
* fields add "name[index]" to the path, where index counts earlier siblings with the same name in the
* nearest named container; unnamed containers are transparent. Only labels are read, never data.
*/
const CONTAINERS = /* @__PURE__ */ new Set([
	"subform",
	"subformSet",
	"exclGroup",
	"area",
	"field",
	"pageSet",
	"pageArea"
]);
const LABEL_TAGS = /* @__PURE__ */ new Set([
	"toolTip",
	"speak",
	"caption"
]);
function decode(s) {
	return s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
function attr$1(attrs, name) {
	const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attrs);
	return m ? decode(m[2] ?? m[3] ?? "") : void 0;
}
function tidy(text) {
	const t = text.replace(/\s+/g, " ").trim();
	if (t.length <= 160) return t;
	const cut = t.slice(0, 160);
	return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 120))}…`;
}
/** Maps each field's full SOM name (as its AcroForm twin is named) to its tooltip, spoken text or caption. */
function xfaLabels(template) {
	const labels = /* @__PURE__ */ new Map();
	const stack = [{
		tag: "#root",
		path: "",
		counts: /* @__PURE__ */ new Map(),
		named: true
	}];
	let field;
	let labelTag;
	let labelDepth = 0;
	let depth = 0;
	const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
	for (let m = token.exec(template); m; m = token.exec(template)) {
		const [, cdata, closing, rawTag, attrs = "", selfClosing, text] = m;
		if (text !== void 0 || cdata !== void 0) {
			if (field && labelTag) field.texts[labelTag] = (field.texts[labelTag] ?? "") + " " + decode(text ?? cdata ?? "");
			continue;
		}
		if (!rawTag) continue;
		const tag = rawTag.includes(":") ? rawTag.slice(rawTag.indexOf(":") + 1) : rawTag;
		if (closing) {
			depth--;
			if (labelTag && depth < labelDepth) labelTag = void 0;
			if (CONTAINERS.has(tag) && stack.length > 1 && stack[stack.length - 1].tag === tag) {
				const frame = stack.pop();
				if (field && tag === "field" && frame.path === field.path) {
					const label = tidy(field.texts.toolTip ?? "") || tidy(field.texts.speak ?? "") || tidy(field.texts.caption ?? "");
					if (label) labels.set(field.path, label);
					field = void 0;
				}
			}
			continue;
		}
		if (!selfClosing) depth++;
		if (LABEL_TAGS.has(tag) && field && !labelTag && !selfClosing) {
			labelTag = tag;
			labelDepth = depth;
		}
		if (!CONTAINERS.has(tag)) continue;
		const parent = stack[stack.length - 1];
		const name = attr$1(attrs, "name") ?? (tag === "pageSet" ? "#pageSet" : void 0);
		let frame;
		if (name) {
			const index = parent.counts.get(name) ?? 0;
			parent.counts.set(name, index + 1);
			frame = {
				tag,
				path: `${parent.path ? parent.path + "." : ""}${name}[${index}]`,
				counts: /* @__PURE__ */ new Map(),
				named: true
			};
		} else frame = {
			tag,
			path: parent.path,
			counts: parent.counts,
			named: false
		};
		if (selfClosing) continue;
		stack.push(frame);
		if (tag === "field" && name) field = {
			path: frame.path,
			texts: {},
			depth
		};
	}
	return labels;
}

// packages/core/dist/forms.js
/**
* PDF forms (AcroForm): what fields a document has, and filling them in.
*
* Privacy: formFields() describes structure only (names, types, options, whether a field is required
* or already filled), never the values typed into the document. That is what agents and the web see.
*/
const TRUE = /* @__PURE__ */ new Set([
	"true",
	"yes",
	"y",
	"sí",
	"si",
	"s",
	"x",
	"on",
	"1",
	"checked",
	"marcado",
	"marcar"
]);
const FALSE = /* @__PURE__ */ new Set([
	"false",
	"no",
	"n",
	"off",
	"0",
	"",
	"unchecked",
	"desmarcado",
	"desmarcar"
]);
function typeOf(f) {
	if (f instanceof import_cjs.PDFTextField) return "text";
	if (f instanceof import_cjs.PDFCheckBox) return "checkbox";
	if (f instanceof import_cjs.PDFRadioGroup) return "radio";
	if (f instanceof import_cjs.PDFDropdown) return "dropdown";
	if (f instanceof import_cjs.PDFOptionList) return "list";
	if (f instanceof import_cjs.PDFSignature) return "signature";
}
function hasXfa(doc) {
	return doc.catalog.getAcroForm()?.dict.has(import_cjs.PDFName.of("XFA")) ?? false;
}
/** The XFA template (Adobe LiveCycle), when the form carries one: it holds the fields' captions and tooltips. */
function xfaTemplate(doc) {
	const xfa = doc.catalog.getAcroForm()?.dict.lookup(import_cjs.PDFName.of("XFA"));
	try {
		let stream;
		if (xfa instanceof import_cjs.PDFArray) for (let i = 0; i + 1 < xfa.size(); i += 2) {
			const key = xfa.lookup(i);
			if ((key instanceof import_cjs.PDFString || key instanceof import_cjs.PDFHexString) && key.decodeText() === "template") stream = xfa.lookup(i + 1);
		}
		else stream = xfa;
		if (!(stream instanceof import_cjs.PDFRawStream)) return void 0;
		return new TextDecoder().decode((0, import_cjs.decodePDFRawStream)(stream).decode());
	} catch {
		return;
	}
}
/** Labels from the XFA template, read before the XFA part is dropped. */
const labelCache = /* @__PURE__ */ new WeakMap();
/** The document's form, read once. undefined when the document has no form fields. */
function formOf(doc) {
	if (!doc.catalog.getAcroForm()) return void 0;
	if (hasXfa(doc)) {
		const xml = xfaTemplate(doc);
		labelCache.set(doc, xml ? xfaLabels(xml) : /* @__PURE__ */ new Map());
		doc.catalog.getAcroForm().dict.delete(import_cjs.PDFName.of("XFA"));
	}
	const form = doc.getForm();
	return form.getFields().length ? form : void 0;
}
function pagesOf(doc, f) {
	const refs = doc.getPages().map((p) => p.ref);
	const out = /* @__PURE__ */ new Set();
	for (const w of f.acroField.getWidgets()) {
		const p = w.P();
		const i = p ? refs.findIndex((r) => r === p) : -1;
		if (i >= 0) out.add(i + 1);
		else doc.getPages().forEach((page, n) => {
			if (page.node.Annots()?.asArray().some((a) => doc.context.lookup(a) === w.dict)) out.add(n + 1);
		});
	}
	return [...out].sort((a, b) => a - b);
}
/** Describes a loaded document's form fields, without their values. */
function describeForm(doc) {
	const xfa = hasXfa(doc);
	const form = formOf(doc);
	if (!form) return void 0;
	const fields = [];
	for (const f of form.getFields()) {
		const type = typeOf(f);
		if (!type) continue;
		const info = {
			name: f.getName(),
			type,
			pages: pagesOf(doc, f),
			required: f.isRequired(),
			readOnly: f.isReadOnly(),
			hasValue: false
		};
		const tu = f.acroField.dict.lookup(import_cjs.PDFName.of("TU"));
		const label = (tu instanceof import_cjs.PDFString || tu instanceof import_cjs.PDFHexString ? tu.decodeText().trim() : "") || labelCache.get(doc)?.get(info.name) || "";
		if (label && label !== info.name) info.label = label.slice(0, 200);
		if (f instanceof import_cjs.PDFTextField) {
			info.hasValue = !!f.getText();
			const max = f.getMaxLength();
			if (max !== void 0) info.maxLength = max;
			if (f.isMultiline()) info.multiline = true;
		} else if (f instanceof import_cjs.PDFCheckBox) info.hasValue = f.isChecked();
		else if (f instanceof import_cjs.PDFRadioGroup) {
			info.options = f.getOptions();
			info.hasValue = f.getSelected() !== void 0;
		} else if (f instanceof import_cjs.PDFDropdown) {
			info.options = f.getOptions();
			info.hasValue = f.getSelected().length > 0;
			if (f.isEditable()) info.editable = true;
		} else if (f instanceof import_cjs.PDFOptionList) {
			info.options = f.getOptions();
			info.hasValue = f.getSelected().length > 0;
			if (f.isMultiselect()) info.multiple = true;
		} else if (f instanceof import_cjs.PDFSignature) info.hasValue = !!f.acroField.dict.get(import_cjs.PDFName.of("V"));
		fields.push(info);
	}
	return fields.length ? {
		fields,
		xfa
	} : void 0;
}
/**
* The text of each form field (text, choice, the chosen option or "Sí/Yes" for a checked box), by name.
* For use on the device only, e.g. naming output files: unlike describeForm, it returns content, so no
* surface sends it to a model.
*/
async function formValues(bytes) {
	const form = formOf(await import_cjs.PDFDocument.load(bytes, {
		updateMetadata: false,
		ignoreEncryption: true
	}));
	const out = {};
	if (!form) return out;
	for (const f of form.getFields()) {
		let v;
		if (f instanceof import_cjs.PDFTextField) v = f.getText();
		else if (f instanceof import_cjs.PDFDropdown || f instanceof import_cjs.PDFOptionList) v = f.getSelected().join(", ");
		else if (f instanceof import_cjs.PDFRadioGroup) v = f.getSelected();
		else if (f instanceof import_cjs.PDFCheckBox) v = f.isChecked() ? "X" : "";
		if (v) out[f.getName()] = v;
	}
	return out;
}
/** Why a value does not fit a field, as a stable code with details; undefined when it fits. */
function checkFormValue(field, value) {
	const d = { field: field.name };
	if (field.type === "signature") return {
		code: "FORM_SIGNATURE_FIELD",
		details: d
	};
	if (field.readOnly) return {
		code: "FORM_READ_ONLY",
		details: d
	};
	switch (field.type) {
		case "text":
			if (typeof value !== "string") return {
				code: "FORM_VALUE_TYPE",
				details: {
					...d,
					expected: "text"
				}
			};
			if (field.maxLength !== void 0 && [...value].length > field.maxLength) return {
				code: "FORM_TOO_LONG",
				details: {
					...d,
					max: field.maxLength
				}
			};
			if (!field.multiline && /[\r\n]/.test(value)) return {
				code: "FORM_NOT_MULTILINE",
				details: d
			};
			return;
		case "checkbox":
			if (typeof value === "boolean") return void 0;
			if (typeof value === "string" && (TRUE.has(value.trim().toLowerCase()) || FALSE.has(value.trim().toLowerCase()))) return void 0;
			return {
				code: "FORM_VALUE_TYPE",
				details: {
					...d,
					expected: "true/false"
				}
			};
		case "radio":
		case "dropdown":
		case "list": {
			const values = Array.isArray(value) ? value : typeof value === "string" ? [value] : void 0;
			if (!values) return {
				code: "FORM_VALUE_TYPE",
				details: {
					...d,
					expected: "option"
				}
			};
			if (isClear(value)) return void 0;
			if (values.length > 1 && !field.multiple) return {
				code: "FORM_ONE_OPTION",
				details: d
			};
			if (field.editable) return void 0;
			const bad = values.find((v) => !matchOption(field.options ?? [], v));
			return bad === void 0 ? void 0 : {
				code: "FORM_UNKNOWN_OPTION",
				details: {
					...d,
					value: bad,
					options: (field.options ?? []).join(", ")
				}
			};
		}
	}
}
/** An empty text or an empty list: clears a field that already has a value. */
const isClear = (value) => value === "" || Array.isArray(value) && (value.length === 0 || value.length === 1 && value[0] === "");
/** Options match exactly, or ignoring case and accents ("si" matches "Sí"). */
function matchOption(options, value) {
	if (options.includes(value)) return value;
	const norm = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
	return options.find((o) => norm(o) === norm(value));
}
function winAnsi(font, text) {
	try {
		font.encodeText(text);
		return true;
	} catch {
		return false;
	}
}
/**
* Fills form fields by name and returns a new PDF. Values are checked first (unknown fields, wrong
* types, options the form does not offer, text over the field's limit): nothing is written unless
* every value fits. With `flatten`, the filled form becomes part of the page and can no longer be edited.
*/
async function fillForm(bytes, values, opts = {}) {
	const doc = await import_cjs.PDFDocument.load(bytes, { updateMetadata: false });
	normalizeGenerations(doc);
	const xfa = hasXfa(doc);
	const info = describeForm(doc);
	if (!info) throw new HilvanaError("FORM_NO_FIELDS");
	const byName = new Map(info.fields.map((f) => [f.name, f]));
	for (const [name, value] of Object.entries(values)) {
		const field = byName.get(name);
		if (!field) throw new HilvanaError("FORM_UNKNOWN_FIELD", {
			field: name,
			fields: info.fields.map((f) => f.name).slice(0, 30).join(", ")
		});
		const problem = checkFormValue(field, value);
		if (problem) throw new HilvanaError(problem.code, problem.details);
	}
	const form = doc.getForm();
	const helvetica = await doc.embedFont(import_cjs.StandardFonts.Helvetica);
	let fallback;
	const fontFor = async (value) => {
		const text = value.replace(/[\r\n\t]/g, "");
		if (winAnsi(helvetica, text)) return helvetica;
		if (!opts.fonts) throw new HilvanaError("UNSUPPORTED_CHARACTERS", { chars: [...new Set([...text].filter((c) => !winAnsi(helvetica, c)))].join("") });
		if (!fallback) {
			doc.registerFontkit(import_fontkit_umd.default);
			const sources = typeof opts.fonts === "function" ? await opts.fonts() : opts.fonts;
			fallback = [];
			for (const src of sources) {
				const kit = import_fontkit_umd.default.create(src);
				fallback.push({
					font: await doc.embedFont(src, { subset: true }),
					has: (cp) => kit.hasGlyphForCodePoint(cp)
				});
			}
		}
		const cps = [...text].map((c) => c.codePointAt(0)).filter((cp) => cp > 32);
		const face = fallback.find((f) => cps.every((cp) => f.has(cp)));
		if (face) return face.font;
		const none = [...new Set([...text].filter((c) => c.codePointAt(0) > 32 && !fallback.some((f) => f.has(c.codePointAt(0)))))];
		if (none.length) throw new HilvanaError("UNSUPPORTED_CHARACTERS", { chars: none.join("") });
		const best = fallback.reduce((a, f) => cps.filter((cp) => f.has(cp)).length > cps.filter((cp) => a.has(cp)).length ? f : a, fallback[0]);
		throw new HilvanaError("FORM_MIXED_SCRIPTS", { chars: [...new Set([...text].filter((c) => c.codePointAt(0) > 32 && !best?.has(c.codePointAt(0))))].join("") });
	};
	for (const field of info.fields) {
		const acro = form.getField(field.name).acroField.dict;
		if (field.label && !acro.has(import_cjs.PDFName.of("TU"))) acro.set(import_cjs.PDFName.of("TU"), import_cjs.PDFHexString.fromText(field.label));
	}
	const filled = [];
	for (const [name, value] of Object.entries(values)) {
		const f = form.getField(name);
		if (f instanceof import_cjs.PDFTextField) {
			const text = value;
			f.setText(text);
			const da = f.acroField.getDefaultAppearance() ?? "";
			if (f.isMultiline() && /(^|\s)0(\.0+)?\s+Tf/.test(da)) f.setFontSize(10);
			f.updateAppearances(await fontFor(text));
		} else if (f instanceof import_cjs.PDFCheckBox) {
			if (typeof value === "boolean" ? value : TRUE.has(String(value).trim().toLowerCase())) f.check();
			else f.uncheck();
		} else if (isClear(value) && (f instanceof import_cjs.PDFRadioGroup || f instanceof import_cjs.PDFDropdown || f instanceof import_cjs.PDFOptionList)) {
			f.clear();
			if (!(f instanceof import_cjs.PDFRadioGroup)) f.updateAppearances(await fontFor(""));
		} else if (f instanceof import_cjs.PDFRadioGroup) f.select(matchOption(f.getOptions(), String(Array.isArray(value) ? value[0] : value)));
		else if (f instanceof import_cjs.PDFDropdown) {
			const v = String(Array.isArray(value) ? value[0] : value);
			f.select(matchOption(f.getOptions(), v) ?? v);
			f.updateAppearances(await fontFor(v));
		} else if (f instanceof import_cjs.PDFOptionList) {
			const vs = (Array.isArray(value) ? value : [String(value)]).map((v) => matchOption(f.getOptions(), v));
			f.select(vs);
			f.updateAppearances(await fontFor(f.getOptions().join("")));
		}
		filled.push(name);
	}
	if (opts.flatten) {
		form.flatten();
		dropDanglingRefs(doc);
	} else registerDaFonts(doc, filled.map((n) => form.getField(n)));
	dropSignatures(doc);
	return {
		bytes: await doc.save({
			updateFieldAppearances: true,
			useObjectStreams: true
		}),
		report: {
			filled,
			flattened: !!opts.flatten,
			xfaRemoved: xfa
		}
	};
}
/**
* pdf-lib writes the font of a field it redraws into the field's default appearance (/DA), as
* "/Helvetica 10 Tf", but registers it only in the appearance it drew, not in the form's resources
* (/AcroForm /DR). A reader that redraws the field (NeedAppearances, or the user editing it) then
* finds no such font: Poppler reports "Unknown font tag" (QA, 7 December 2026, EX-09). The font is
* added to /DR under the same name.
*/
function registerDaFonts(doc, fields) {
	const acroForm = doc.catalog.lookupMaybe(import_cjs.PDFName.of("AcroForm"), import_cjs.PDFDict);
	if (!acroForm) return;
	for (const field of fields) {
		const da = field.acroField.dict.lookupMaybe(import_cjs.PDFName.of("DA"), import_cjs.PDFString, import_cjs.PDFHexString)?.decodeText();
		const name = da && /\/([^\s/]+)\s+[\d.]+\s+Tf/.exec(da)?.[1];
		if (!name) continue;
		let dr = acroForm.lookupMaybe(import_cjs.PDFName.of("DR"), import_cjs.PDFDict);
		let fonts = dr?.lookupMaybe(import_cjs.PDFName.of("Font"), import_cjs.PDFDict);
		if (fonts?.has(import_cjs.PDFName.of(name))) continue;
		for (const widget of field.acroField.getWidgets()) {
			const ap = widget.dict.lookupMaybe(import_cjs.PDFName.of("AP"), import_cjs.PDFDict)?.get(import_cjs.PDFName.of("N"));
			const stream = ap ? doc.context.lookup(ap) : void 0;
			const font = (stream instanceof import_cjs.PDFStream ? stream.dict.lookupMaybe(import_cjs.PDFName.of("Resources"), import_cjs.PDFDict) : void 0)?.lookupMaybe(import_cjs.PDFName.of("Font"), import_cjs.PDFDict)?.get(import_cjs.PDFName.of(name));
			if (!font) continue;
			if (!dr) {
				dr = doc.context.obj({});
				acroForm.set(import_cjs.PDFName.of("DR"), dr);
			}
			if (!fonts) {
				fonts = doc.context.obj({});
				dr.set(import_cjs.PDFName.of("Font"), fonts);
			}
			fonts.set(import_cjs.PDFName.of(name), font);
			break;
		}
	}
}

// packages/core/dist/unlock.js
const ENCRYPT = new TextEncoder().encode("/Encrypt");
/**
* The decryption library logs a warning for every string it cannot decrypt. Signature values are
* never encrypted (the PDF standard says so), so signed encrypted files would flood the console
* with false alarms. Those messages, and only those, are dropped while `fn` runs.
*/
async function quietDecryption(fn) {
	const { warn, error } = console;
	const filter = (log) => (...args) => {
		if (typeof args[0] === "string" && args[0].startsWith("Failed to decrypt object")) return;
		log(...args);
	};
	console.warn = filter(warn);
	console.error = filter(error);
	try {
		return await fn();
	} finally {
		console.warn = warn;
		console.error = error;
	}
}
/** Cheap pre-check: an encrypted PDF names its /Encrypt dictionary in the trailer. */
function mentionsEncrypt(bytes) {
	outer: for (let i = 0; i <= bytes.length - ENCRYPT.length; i++) {
		for (let j = 0; j < ENCRYPT.length; j++) if (bytes[i + j] !== ENCRYPT[j]) continue outer;
		return true;
	}
	return false;
}
/**
* Names the protection scheme from the /Encrypt dictionary, read straight from the bytes: that
* dictionary is never encrypted or compressed. (Parsing with pdf-lib first would print warnings
* for every encrypted object.) Undefined when it cannot be found; the decryption library decides then.
*/
function securityFilter(bytes) {
	const text = new TextDecoder("latin1").decode(bytes);
	const refs = [...text.matchAll(/\/Encrypt\s+(\d+)\s+(\d+)\s+R/g)];
	let dict;
	const ref = refs.at(-1);
	if (ref) {
		const start = text.search(new RegExp(`(^|[^0-9])${ref[1]}\\s+${ref[2]}\\s+obj\\b`));
		if (start >= 0) dict = text.slice(start, text.indexOf("endobj", start));
	} else dict = /\/Encrypt\s*<<([\s\S]*?)>>/.exec(text)?.[1];
	return dict ? /\/Filter\s*\/([^\s/<>[\]()]+)/.exec(dict)?.[1] : void 0;
}
/**
* The PDF standard writes the permissions (/P) as a signed 32-bit integer, so restrictions make it
* negative. Some tools (pypdf 6) write the same bits unsigned (4294967292 for -4), and the decryption
* library then rejects the right password (QA, 7 December 2026, EX-05). Rewrites such a value in the
* /Encrypt dictionary to the signed one, padded with spaces so every byte offset stays the same.
* Undefined when there is nothing to rewrite.
*/
function signedPermissions(bytes) {
	const text = new TextDecoder("latin1").decode(bytes);
	let out;
	for (const f of text.matchAll(/\/Filter\s*\/Standard\b/g)) {
		const from = Math.max(text.lastIndexOf(" obj", f.index), text.lastIndexOf("/Encrypt", f.index), 0);
		const ends = [text.indexOf("endobj", f.index), text.indexOf("trailer", f.index)].filter((i) => i >= 0);
		const to = ends.length ? Math.min(...ends) : text.length;
		const p = /\/P\s+(\d{10})(?![\d.])/.exec(text.slice(from, to));
		if (!p) continue;
		const value = Number(p[1]);
		if (value <= 0x7fffffff || value > 0xffffffff) continue;
		const signed = String(value - 4294967296).padEnd(p[1].length, " ");
		const at = from + p.index + p[0].length - p[1].length;
		out ??= bytes.slice();
		for (let i = 0; i < signed.length; i++) out[at + i] = signed.charCodeAt(i);
	}
	return out;
}
/**
* Removes a PDF's encryption, locally. Files protected only with usage restrictions (they open
* without a password, as many bank statements do) need no password. Files that need a password
* to open are only unlocked with that password.
*
* Throws PASSWORD_REQUIRED when a password is needed and none was given, WRONG_PASSWORD when the
* given one does not open the file, and ENCRYPTED for protection schemes other than passwords
* (for example certificate-based encryption), which are not supported.
*
* The decryption library is loaded only when a file is actually encrypted.
*/
async function unlock(bytes, password = "") {
	if (!mentionsEncrypt(bytes)) return {
		bytes,
		protection: "none"
	};
	const filter = securityFilter(bytes);
	if (filter && filter !== "Standard") throw new HilvanaError("ENCRYPTED", { filter });
	const { PDF } = await import("./vendor-Beq-zP7I.mjs").then((n) => n.t);
	bytes = signedPermissions(bytes) ?? bytes;
	const open = async (pw) => {
		try {
			const pdf = await quietDecryption(() => PDF.load(bytes, { credentials: pw }));
			return pdf.isAuthenticated ? pdf : void 0;
		} catch {
			return;
		}
	};
	const free = await open("");
	const pdf = free ?? (password ? await open(password) : void 0);
	if (!pdf) {
		if (!filter) return {
			bytes,
			protection: "none"
		};
		throw new HilvanaError(password ? "WRONG_PASSWORD" : "PASSWORD_REQUIRED");
	}
	if (!pdf.isEncrypted) return {
		bytes,
		protection: "none"
	};
	pdf.removeProtection({ ignorePermissions: true });
	return {
		bytes: await quietDecryption(() => pdf.save()),
		protection: free ? "permissions" : "password"
	};
}

// packages/core/dist/operations.js
function isSignatureDict(obj) {
	if (!(obj instanceof import_cjs.PDFDict)) return false;
	const type = obj.get(import_cjs.PDFName.of("Type"));
	const typed = type === import_cjs.PDFName.of("Sig") || type === import_cjs.PDFName.of("DocTimeStamp");
	return obj.has(import_cjs.PDFName.of("ByteRange")) && obj.has(import_cjs.PDFName.of("Contents")) && (typed || obj.has(import_cjs.PDFName.of("SubFilter")));
}
/**
* Usage-rights signatures (catalog /Perms /UR or /UR3): Adobe's "Reader extensions", which forms such as
* the IRS's carry so the free Reader lets people save them. They sign the software's permissions, not
* the document's content, so they are not counted as anyone's signature. Any change invalidates them,
* and dropSignatures() removes them with the rest.
*/
function usageRightsSignatures(doc) {
	const perms = doc.catalog.lookupMaybe(import_cjs.PDFName.of("Perms"), import_cjs.PDFDict);
	const out = /* @__PURE__ */ new Set();
	for (const key of ["UR", "UR3"]) {
		const sig = perms?.lookup(import_cjs.PDFName.of(key));
		if (sig) out.add(sig);
	}
	return out;
}
/** Counts digital signatures: signature dictionaries (the signed /ByteRange and /Contents), stored on their own or inline. Usage rights are not signatures of the document. */
function countSignatures(doc) {
	const usage = usageRightsSignatures(doc);
	let n = 0;
	for (const [, obj] of doc.context.enumerateIndirectObjects()) {
		if (usage.has(obj)) continue;
		if (isSignatureDict(obj)) n++;
		else if (obj instanceof import_cjs.PDFDict && isSignatureDict(obj.get(import_cjs.PDFName.of("V")))) n++;
	}
	return n;
}
/**
* Removes digital signatures before a changed file is saved. A signature covers exact bytes; after any
* change it can only show as broken, which readers present as tampering. The signature's visible
* appearance stays on the page; only the cryptographic part goes. Surfaces warn about this beforehand.
*/
function dropSignatures(doc) {
	const sigRefs = /* @__PURE__ */ new Set();
	const refs = [];
	for (const [ref, obj] of doc.context.enumerateIndirectObjects()) if (isSignatureDict(obj)) {
		sigRefs.add(ref.toString());
		refs.push(ref);
	}
	let dropped = refs.length;
	for (const [, obj] of doc.context.enumerateIndirectObjects()) {
		if (!(obj instanceof import_cjs.PDFDict)) continue;
		const v = obj.get(import_cjs.PDFName.of("V"));
		if (v instanceof import_cjs.PDFRef && sigRefs.has(v.toString()) || isSignatureDict(v)) {
			if (!(v instanceof import_cjs.PDFRef)) dropped++;
			obj.delete(import_cjs.PDFName.of("V"));
		}
	}
	for (const [ref, obj] of doc.context.enumerateIndirectObjects()) if (obj instanceof import_cjs.PDFStream && obj.dict.get(CAPTION_KEY)) doc.context.assign(ref, doc.context.stream(/* @__PURE__ */ new Uint8Array(0)));
	if (dropped === 0) return 0;
	for (const ref of refs) doc.context.delete(ref);
	doc.catalog.delete(import_cjs.PDFName.of("Perms"));
	doc.catalog.lookupMaybe(import_cjs.PDFName.of("AcroForm"), import_cjs.PDFDict)?.delete(import_cjs.PDFName.of("SigFlags"));
	return dropped;
}
/** Fails with INVALID_PDF unless the document has a readable page tree. */
/**
* Repairs page resources that real-world files sometimes get wrong (found by the public
* benchmark): a /Resources that is a stream instead of a dictionary, or not an object at all.
* Every operation reads the resources, so without this they would all fail.
*/
function repairResources(doc) {
	for (const page of doc.getPages()) {
		let node = page.node;
		let raw;
		for (let depth = 0; node && depth < 32 && raw === void 0; depth++) {
			raw = node.get(import_cjs.PDFName.of("Resources"));
			node = node.lookupMaybe(import_cjs.PDFName.of("Parent"), import_cjs.PDFDict);
		}
		if (raw === void 0) continue;
		const value = raw instanceof import_cjs.PDFRef ? doc.context.lookup(raw) : raw;
		if (value instanceof import_cjs.PDFDict) continue;
		let fixed = doc.context.obj({});
		if (value instanceof import_cjs.PDFRawStream) {
			fixed = value.dict.clone(doc.context);
			for (const k of [
				"Length",
				"Filter",
				"DecodeParms"
			]) fixed.delete(import_cjs.PDFName.of(k));
		}
		page.node.set(import_cjs.PDFName.of("Resources"), fixed);
	}
}
/**
* Points every node of the page tree back at the node that lists it in /Kids. Some files (found by the
* public benchmark) give pages a /Parent that is the catalog or another page: every inherited
* attribute (size, rotation, resources) then fails to read.
*/
function repairParents(doc) {
	const root = doc.catalog.get(import_cjs.PDFName.of("Pages"));
	if (!(root instanceof import_cjs.PDFRef)) return;
	const seen = /* @__PURE__ */ new Set();
	const walk = (ref, depth) => {
		if (depth > 64 || seen.has(String(ref))) return;
		seen.add(String(ref));
		const node = doc.context.lookup(ref);
		if (!(node instanceof import_cjs.PDFDict)) return;
		const kids = node.lookupMaybe(import_cjs.PDFName.of("Kids"), import_cjs.PDFArray);
		for (let i = 0; i < (kids?.size() ?? 0); i++) {
			const kid = kids.get(i);
			if (!(kid instanceof import_cjs.PDFRef)) continue;
			const child = doc.context.lookup(kid);
			if (!(child instanceof import_cjs.PDFDict)) continue;
			const parent = child.get(import_cjs.PDFName.of("Parent"));
			if (!(parent instanceof import_cjs.PDFRef) || parent.objectNumber !== ref.objectNumber || parent.generationNumber !== ref.generationNumber) child.set(import_cjs.PDFName.of("Parent"), ref);
			walk(kid, depth + 1);
		}
	};
	walk(root, 0);
}
function assertStructure(doc) {
	try {
		if (!doc.catalog || doc.getPageCount() < 1) throw new Error("no pages");
		repairParents(doc);
		doc.getPages();
		repairResources(doc);
	} catch (err) {
		throw new HilvanaError("INVALID_PDF", { reason: String(err?.message ?? err).slice(0, 200) });
	}
}
async function load(bytes) {
	let doc;
	try {
		doc = await import_cjs.PDFDocument.load(bytes, { updateMetadata: false });
	} catch (err) {
		const message = String(err?.message ?? err);
		if (/encrypt/i.test(message)) {
			const open = await unlock(bytes);
			if (open.protection === "none") throw new HilvanaError("ENCRYPTED");
			return load(open.bytes);
		}
		throw new HilvanaError("INVALID_PDF", { reason: message.slice(0, 200) });
	}
	assertStructure(doc);
	normalizeGenerations(doc);
	return doc;
}
/** Saves without injecting a producer/creator fingerprint. */
async function save(doc, opts = {}) {
	dropSignatures(doc);
	return doc.save({ useObjectStreams: opts.objectStreams ?? true });
}
/**
* Reads structural information only. It never returns page text or images,
* so it is safe to share with a planning model.
*/
async function inspect(bytes) {
	const { bytes: open, protection } = await unlock(bytes);
	if (protection !== "none") return {
		...await inspect(open),
		byteLength: bytes.byteLength,
		encrypted: true,
		protection
	};
	let doc;
	try {
		doc = await import_cjs.PDFDocument.load(bytes, {
			updateMetadata: false,
			ignoreEncryption: true
		});
	} catch (err) {
		throw new HilvanaError("INVALID_PDF", { reason: String(err?.message ?? err).slice(0, 200) });
	}
	if (doc.isEncrypted) throw new HilvanaError("ENCRYPTED");
	assertStructure(doc);
	const metadata = {
		title: doc.getTitle(),
		author: doc.getAuthor(),
		subject: doc.getSubject(),
		keywords: doc.getKeywords(),
		creator: doc.getCreator(),
		producer: doc.getProducer()
	};
	const clean = Object.fromEntries(Object.entries(metadata).filter(([, v]) => v !== void 0 && v !== ""));
	const form = describeForm(doc);
	return {
		pageCount: doc.getPageCount(),
		byteLength: bytes.byteLength,
		pages: doc.getPages().map((p) => ({
			width: p.getWidth(),
			height: p.getHeight(),
			rotation: p.getRotation().angle
		})),
		metadata: clean,
		xmpStreams: metadataRefs(doc).streams.length,
		hasMetadata: Object.keys(clean).length > 0 || metadataRefs(doc).streams.length > 0,
		signatures: countSignatures(doc),
		encrypted: false,
		protection: "none",
		...missingPages(doc),
		active: activeContent(doc),
		...form ? { form } : {}
	};
}
/**
* Every XMP metadata stream in the file and every dictionary that points at one. PDF allows them
* on the catalog, on pages, and on images, forms and fonts, not only on the document.
*/
function metadataRefs(doc) {
	const streams = /* @__PURE__ */ new Set();
	const holders = [];
	for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
		const dict = obj instanceof import_cjs.PDFDict ? obj : obj instanceof import_cjs.PDFStream ? obj.dict : void 0;
		if (!dict) continue;
		if (obj instanceof import_cjs.PDFStream && dict.get(import_cjs.PDFName.of("Type")) === import_cjs.PDFName.of("Metadata")) streams.add(ref);
		const m = dict.get(import_cjs.PDFName.of("Metadata"));
		if (m) {
			holders.push(dict);
			if (m instanceof import_cjs.PDFRef) streams.add(m);
		}
	}
	return {
		streams: [...streams],
		holders
	};
}
function missingPages(doc) {
	try {
		const declared = doc.catalog.lookupMaybe(import_cjs.PDFName.of("Pages"), import_cjs.PDFDict)?.lookupMaybe(import_cjs.PDFName.of("Count"), import_cjs.PDFNumber)?.asNumber();
		const missing = declared !== void 0 ? declared - doc.getPageCount() : 0;
		return missing > 0 && missing < 1e5 ? { missingPages: missing } : {};
	} catch {
		return {};
	}
}
/**
* Copying pages keeps form widgets but drops them from the document's form (pdf-lib copies pages,
* not the AcroForm). Re-register the copied fields so they stay fillable; when documents share a
* field name, later copies get a suffix so values do not get linked by accident.
*/
function carryFormFields(src, out, pages, usedNames) {
	const fields = [];
	for (const page of pages) {
		const annots = page.node.Annots();
		if (!annots) continue;
		for (let i = 0; i < annots.size(); i++) {
			const ref = annots.get(i);
			if (!(ref instanceof import_cjs.PDFRef)) continue;
			let node = out.context.lookup(ref, import_cjs.PDFDict);
			if (node.get(import_cjs.PDFName.of("Subtype")) !== import_cjs.PDFName.of("Widget")) continue;
			let top = ref;
			for (let guard = 0; guard < 32; guard++) {
				const parent = node.get(import_cjs.PDFName.of("Parent"));
				if (!(parent instanceof import_cjs.PDFRef)) break;
				top = parent;
				node = out.context.lookup(parent, import_cjs.PDFDict);
			}
			if (!node.get(import_cjs.PDFName.of("T")) || fields.some((f) => f === top || f.toString() === top.toString())) continue;
			fields.push(top);
		}
	}
	if (fields.length === 0) return;
	const srcForm = src.catalog.lookupMaybe(import_cjs.PDFName.of("AcroForm"), import_cjs.PDFDict);
	let form = out.catalog.lookupMaybe(import_cjs.PDFName.of("AcroForm"), import_cjs.PDFDict);
	if (!form) {
		form = out.context.obj({ Fields: [] });
		out.catalog.set(import_cjs.PDFName.of("AcroForm"), out.context.register(form));
		for (const key of [
			"DR",
			"DA",
			"NeedAppearances"
		]) {
			const v = srcForm?.get(import_cjs.PDFName.of(key));
			if (v !== void 0) form.set(import_cjs.PDFName.of(key), v instanceof import_cjs.PDFRef ? out.context.register(src.context.lookup(v).clone(out.context)) : v);
		}
	}
	const list = form.lookup(import_cjs.PDFName.of("Fields"), import_cjs.PDFArray);
	for (const ref of fields) {
		const node = out.context.lookup(ref, import_cjs.PDFDict);
		const t = node.get(import_cjs.PDFName.of("T"));
		const name = t instanceof import_cjs.PDFString || t instanceof import_cjs.PDFHexString ? t.decodeText() : "";
		let unique = name;
		for (let k = 2; usedNames.has(unique); k++) unique = `${name}_${k}`;
		if (unique !== name) node.set(import_cjs.PDFName.of("T"), import_cjs.PDFHexString.fromText(unique));
		usedNames.add(unique);
		list.push(ref);
	}
}
/**
* Concatenates documents in the given order. Internal links and bookmarks keep pointing at their pages
* (in their new positions); each document's bookmarks follow one another.
*/
async function merge(inputs, report = emptyLinkReport()) {
	if (inputs.length === 0) throw new HilvanaError("NO_INPUTS");
	const out = await import_cjs.PDFDocument.create({ updateMetadata: false });
	const names = /* @__PURE__ */ new Set();
	const outlines = [];
	for (const bytes of inputs) {
		const src = await load(bytes);
		const indices = src.getPageIndices();
		const plan = prepareCopy(src, indices);
		const copied = await out.copyPages(src, indices);
		copied.forEach((p) => out.addPage(p));
		outlines.push({
			plan,
			pageOf: finishCopy(src, out, plan, indices, copied, report)
		});
		carryFormFields(src, out, copied, names);
	}
	finishBookmarks(out, outlines, report);
	return save(out);
}
/**
* The document as it is, without encryption: opens it (with `password` when it needs one) and saves
* it again with nothing else changed. Pages, bookmarks, forms and metadata stay. Digital signatures
* cannot survive the rewrite, so their cryptographic part is dropped and their visible image kept.
*/
async function removeProtection(bytes, password = "") {
	const open = await unlock(bytes, password);
	return {
		bytes: await save(await load(open.bytes)),
		protection: open.protection
	};
}
/**
* Keeps only the selected pages, in the order given by the expression (e.g. "3,1-2"). Internal links and
* bookmarks go to their pages in the new order; those whose page was left out are removed and counted
* in `report`.
*/
async function selectPages(bytes, range, report = emptyLinkReport()) {
	const src = await load(bytes);
	const indices = parsePageRange(range, src.getPageCount(), true);
	const out = await import_cjs.PDFDocument.create({ updateMetadata: false });
	const plan = prepareCopy(src, indices);
	const copied = await out.copyPages(src, indices);
	copied.forEach((p) => out.addPage(p));
	const pageOf = finishCopy(src, out, plan, indices, copied, report);
	finishBookmarks(out, [{
		plan,
		pageOf
	}], report);
	carryFormFields(src, out, copied, /* @__PURE__ */ new Set());
	copyMetadata(src, out);
	return save(out);
}
/**
* Removes the selected pages. Refuses to produce an empty document. Links and bookmarks that went to a
* removed page are removed too and counted in `report`.
*/
async function removePages(bytes, range, report = emptyLinkReport()) {
	const doc = await load(bytes);
	const indices = parsePageRange(range, doc.getPageCount());
	if (indices.length >= doc.getPageCount()) throw new HilvanaError("WOULD_REMOVE_ALL_PAGES");
	const resolver = resolverFor(doc);
	const removed = new Set(indices.map((i) => doc.getPage(i).ref.toString()));
	for (const i of [...indices].sort((a, b) => b - a)) doc.removePage(i);
	pruneAfterRemoval(doc, resolver, removed, report);
	return save(doc);
}
/** Splits into several documents, one per range expression. `report` adds up what every part lost. */
async function split$1(bytes, ranges, report = emptyLinkReport()) {
	if (ranges.length === 0) throw new HilvanaError("INVALID_ARGUMENT", { ranges });
	const reports = ranges.map(() => emptyLinkReport());
	const parts = await Promise.all(ranges.map((r, i) => selectPages(bytes, r, reports[i])));
	for (const r of reports) {
		report.links += r.links;
		report.bookmarks += r.bookmarks;
	}
	return parts;
}
/** Splits into one document per page. */
async function burst(bytes, report = emptyLinkReport()) {
	const info = await inspect(bytes);
	return split$1(bytes, Array.from({ length: info.pageCount }, (_, i) => String(i + 1)), report);
}
/** Rotates pages clockwise by a multiple of 90 degrees, relative to their current rotation. */
async function rotate(bytes, angle, range = "all") {
	if (![
		90,
		180,
		270,
		-90
	].includes(angle)) throw new HilvanaError("INVALID_ARGUMENT", { angle });
	const doc = await load(bytes);
	for (const i of parsePageRange(range, doc.getPageCount())) {
		const page = doc.getPage(i);
		page.setRotation((0, import_cjs.degrees)((page.getRotation().angle + angle + 360) % 360));
	}
	return save(doc);
}
/** Bottom-left corner (in the visual frame) of a w×h box placed per `p`. */
function position(frame, w, h, p) {
	if (p.x !== void 0 && p.y !== void 0) return {
		u: p.x,
		v: p.y
	};
	const m = p.margin ?? 36;
	const W = frame.width;
	const H = frame.height;
	switch (p.anchor ?? "bottom-right") {
		case "top-left": return {
			u: m,
			v: H - m - h
		};
		case "top-right": return {
			u: W - m - w,
			v: H - m - h
		};
		case "top-center": return {
			u: (W - w) / 2,
			v: H - m - h
		};
		case "bottom-left": return {
			u: m,
			v: m
		};
		case "bottom-center": return {
			u: (W - w) / 2,
			v: m
		};
		case "center": return {
			u: (W - w) / 2,
			v: (H - h) / 2
		};
		default: return {
			u: W - m - w,
			v: m
		};
	}
}
/** Key that marks a content stream holding only the visible line of a signature made by Hilvana. */
const CAPTION_KEY = import_cjs.PDFName.of("HilvanaSignatureCaption");
function hex(color = "#000000") {
	const m = /^#?([0-9a-f]{6})$/i.exec(color);
	if (!m) throw new HilvanaError("INVALID_ARGUMENT", { color });
	const n = parseInt(m[1], 16);
	return (0, import_cjs.rgb)((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
}
/** Adds text (a date, a name, a reference number) to the selected pages. */
async function stampText(bytes, stamp) {
	if (!stamp.text) throw new HilvanaError("INVALID_ARGUMENT", { text: stamp.text });
	const doc = await load(bytes);
	const faces = await prepareText(doc, [stamp.text], { fonts: stamp.fonts });
	const size = stamp.size ?? 10;
	const color = hex(stamp.color);
	const w = textWidth(stamp.text, faces, size);
	for (const i of parsePageRange(stamp.pages ?? "all", doc.getPageCount())) {
		const page = doc.getPage(i);
		const frame = visualFrame(page);
		const { u, v } = position(frame, w, size, stamp);
		drawVisualText(page, frame, stamp.text, faces, {
			u,
			v,
			size,
			color,
			opacity: stamp.opacity
		});
		if (stamp.signatureCaption) {
			const ref = page.contentStreamRef;
			const stream = ref && doc.context.lookup(ref);
			if (stream instanceof import_cjs.PDFStream) stream.dict.set(CAPTION_KEY, doc.context.obj(true));
		}
	}
	if (stamp.signatureCaption) return doc.save({ useObjectStreams: true });
	return save(doc);
}
const HEIF_BRANDS = /* @__PURE__ */ new Set([
	"heic",
	"heix",
	"heim",
	"heis",
	"hevc",
	"hevx",
	"mif1",
	"msf1",
	"mif2",
	"avif",
	"avis"
]);
/**
* True for HEIF photos (HEIC from iPhones, AVIF). Only the ftyp box is read. The engine does not
* decode them: that needs an HEVC decoder, which the web takes from the browser.
*/
function isHeif(bytes) {
	if (bytes.length < 16 || bytes[4] !== 102 || bytes[5] !== 116 || bytes[6] !== 121 || bytes[7] !== 112) return false;
	const size = Math.min((bytes[0] << 24 >>> 0) + (bytes[1] << 16 | bytes[2] << 8 | bytes[3]), bytes.length);
	const brand = (p) => String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
	if (HEIF_BRANDS.has(brand(8))) return true;
	for (let p = 16; p + 4 <= size; p += 4) if (HEIF_BRANDS.has(brand(p))) return true;
	return false;
}
function imageKind(bytes) {
	if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return "png";
	if (bytes[0] === 255 && bytes[1] === 216) return "jpg";
	throw new HilvanaError(isHeif(bytes) ? "HEIC_NOT_SUPPORTED" : "UNSUPPORTED_IMAGE");
}
/** Embeds a PNG or JPEG, turning a damaged one into UNSUPPORTED_IMAGE instead of a raw parser error. */
async function embedImage(doc, bytes) {
	try {
		return imageKind(bytes) === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
	} catch (err) {
		if (err instanceof HilvanaError) throw err;
		throw new HilvanaError("UNSUPPORTED_IMAGE", { reason: String(err?.message ?? err).slice(0, 120) });
	}
}
/**
* The EXIF orientation of a JPEG (1 = as stored), read from its APP1 segment. Phones store photos
* sideways and set this tag so viewers turn them. Undefined when there is none.
*/
function jpegOrientation(bytes) {
	if (bytes[0] !== 255 || bytes[1] !== 216) return void 0;
	let i = 2;
	while (i + 4 <= bytes.length && bytes[i] === 255) {
		const marker = bytes[i + 1];
		const len = bytes[i + 2] << 8 | bytes[i + 3];
		if (marker === 218 || len < 2) return void 0;
		if (marker === 225 && bytes[i + 4] === 69 && bytes[i + 5] === 120 && bytes[i + 6] === 105 && bytes[i + 7] === 102) {
			const t = i + 10;
			const le = bytes[t] === 73;
			const u16 = (o) => le ? bytes[o] | bytes[o + 1] << 8 : bytes[o] << 8 | bytes[o + 1];
			const u32 = (o) => le ? u16(o) + u16(o + 2) * 65536 : u16(o) * 65536 + u16(o + 2);
			if (t + 8 > bytes.length) return void 0;
			const ifd = t + u32(t + 4);
			if (ifd + 2 > bytes.length) return void 0;
			const count = u16(ifd);
			for (let e = 0; e < count; e++) {
				const at = ifd + 2 + e * 12;
				if (at + 12 > bytes.length) return void 0;
				if (u16(at) === 274) {
					const v = u16(at + 8);
					return v >= 1 && v <= 8 ? v : void 0;
				}
			}
			return;
		}
		i += 2 + len;
	}
}
/** Places an image such as a handwritten signature. Defaults to the last page, bottom-right. */
async function stampImage(bytes, stamp) {
	const doc = await load(bytes);
	const img = await embedImage(doc, stamp.image);
	for (const i of parsePageRange(stamp.pages ?? "last", doc.getPageCount())) {
		const page = doc.getPage(i);
		const frame = visualFrame(page);
		const exact = stamp.x !== void 0 && stamp.y !== void 0;
		const width = Math.min(stamp.width ?? 150, frame.width - 2 * (exact ? 0 : stamp.margin ?? 36));
		const height = img.height / img.width * width;
		const { u, v } = position(frame, width, height, stamp);
		const p = frame.toPage(u, v);
		page.drawImage(img, {
			x: p.x,
			y: p.y,
			width,
			height,
			opacity: stamp.opacity ?? 1,
			rotate: (0, import_cjs.degrees)(frame.rotation)
		});
	}
	return save(doc);
}
/** Diagonal text watermark across the selected pages. */
async function watermark(bytes, text, opts = {}) {
	if (!text) throw new HilvanaError("INVALID_ARGUMENT", { text });
	const doc = await load(bytes);
	const faces = await prepareText(doc, [text], {
		bold: true,
		fonts: opts.fonts
	});
	const color = hex(opts.color ?? "#888888");
	for (const i of parsePageRange(opts.pages ?? "all", doc.getPageCount())) {
		const page = doc.getPage(i);
		const frame = visualFrame(page);
		const diagonal = Math.hypot(frame.width, frame.height);
		const size = Math.min(.7 * diagonal / textWidth(text, faces, 1), Math.min(frame.width, frame.height) / 4);
		const w = textWidth(text, faces, size);
		const angle = Math.atan2(frame.height, frame.width) * 180 / Math.PI;
		const a = angle * Math.PI / 180;
		const u = frame.width / 2 - w / 2 * Math.cos(a) + size / 3 * Math.sin(a);
		const v = frame.height / 2 - w / 2 * Math.sin(a) - size / 3 * Math.cos(a);
		drawVisualText(page, frame, text, faces, {
			u,
			v,
			size,
			color,
			opacity: opts.opacity ?? .2,
			angle
		});
	}
	return save(doc);
}
/** Adds page numbers. `format` accepts {n} and {total}, e.g. "Página {n} de {total}". */
async function numberPages(bytes, opts = {}) {
	const doc = await load(bytes);
	const total = doc.getPageCount();
	const format = opts.format ?? "{n} / {total}";
	const label = (n) => format.replace("{n}", String(n)).replace("{total}", String(total));
	const indices = parsePageRange(opts.pages ?? "all", total);
	const faces = await prepareText(doc, indices.map((i) => label(i + 1)), { fonts: opts.fonts });
	const size = opts.size ?? 9;
	for (const i of indices) {
		const page = doc.getPage(i);
		const frame = visualFrame(page);
		const text = label(i + 1);
		const { u, v } = position(frame, textWidth(text, faces, size), size, {
			anchor: opts.anchor ?? "bottom-center",
			margin: 24
		});
		drawVisualText(page, frame, text, faces, {
			u,
			v,
			size,
			color: (0, import_cjs.rgb)(.3, .3, .3)
		});
	}
	return save(doc);
}
function copyMetadata(from, to) {
	const t = from.getTitle();
	if (t) to.setTitle(t);
	const a = from.getAuthor();
	if (a) to.setAuthor(a);
	const s = from.getSubject();
	if (s) to.setSubject(s);
}
/** Removes identifying document metadata (title, author, subject, keywords, creator, producer, dates). */
async function stripMetadata(bytes) {
	const doc = await load(bytes);
	const info = doc.context.lookup(doc.context.trailerInfo.Info);
	if (info instanceof import_cjs.PDFDict) for (const key of info.keys()) info.delete(key);
	doc.catalog.delete(import_cjs.PDFName.of("Metadata"));
	const { streams, holders } = metadataRefs(doc);
	for (const dict of holders) dict.delete(import_cjs.PDFName.of("Metadata"));
	for (const ref of streams) doc.context.delete(ref);
	return save(doc);
}
async function setMetadata(bytes, meta) {
	const doc = await load(bytes);
	if (meta.title !== void 0) doc.setTitle(meta.title);
	if (meta.author !== void 0) doc.setAuthor(meta.author);
	if (meta.subject !== void 0) doc.setSubject(meta.subject);
	if (meta.keywords !== void 0) doc.setKeywords(meta.keywords);
	return save(doc);
}
/** Lossless optimization: compresses uncompressed streams, drops unreachable objects, uses object streams. */
async function optimize(bytes) {
	const { compress } = await Promise.resolve().then(() => compress_exports);
	return (await compress(bytes, { level: "lossless" })).bytes;
}
/** Embeds an image for drawing with drawPlacedImage(). Raises UNSUPPORTED_IMAGE or HEIC_NOT_SUPPORTED for other formats. */
async function embedPlacedImage(doc, bytes) {
	const image = await embedImage(doc, bytes);
	const turn = {
		3: 180,
		6: 90,
		8: 270
	}[jpegOrientation(bytes) ?? 1] ?? 0;
	const sideways = turn === 90 || turn === 270;
	return {
		image,
		turn,
		width: sideways ? image.height : image.width,
		height: sideways ? image.width : image.height
	};
}
/** Draws an embedded image as shown, its shown box at (x, y) and `scale` points per pixel. */
function drawPlacedImage(page, p, x, y, scale) {
	const bw = p.width * scale;
	const bh = p.height * scale;
	const w = p.image.width * scale;
	const h = p.image.height * scale;
	if (p.turn === 90) page.drawImage(p.image, {
		x,
		y: y + bh,
		width: w,
		height: h,
		rotate: (0, import_cjs.degrees)(-90)
	});
	else if (p.turn === 270) page.drawImage(p.image, {
		x: x + bw,
		y,
		width: w,
		height: h,
		rotate: (0, import_cjs.degrees)(90)
	});
	else if (p.turn === 180) page.drawImage(p.image, {
		x: x + bw,
		y: y + bh,
		width: w,
		height: h,
		rotate: (0, import_cjs.degrees)(180)
	});
	else page.drawImage(p.image, {
		x,
		y,
		width: w,
		height: h
	});
}
/** Builds a PDF with one image per page, each page sized to the image (or to A4/Letter with fit). */
async function imagesToPdf(images, opts = {}) {
	if (images.length === 0) throw new HilvanaError("NO_INPUTS");
	const doc = await import_cjs.PDFDocument.create({ updateMetadata: false });
	const sizes = {
		a4: [595.28, 841.89],
		letter: [612, 792]
	};
	for (const bytes of images) {
		const img = await embedPlacedImage(doc, bytes);
		let W, H, scale;
		if ((opts.pageSize ?? "image") === "image") [W, H, scale] = [
			img.width,
			img.height,
			1
		];
		else {
			const [a, b] = sizes[opts.pageSize];
			[W, H] = img.width > img.height ? [b, a] : [a, b];
			const m = opts.margin ?? 36;
			scale = Math.min((W - 2 * m) / img.width, (H - 2 * m) / img.height, 1);
		}
		drawPlacedImage(doc.addPage([W, H]), img, (W - img.width * scale) / 2, (H - img.height * scale) / 2, scale);
	}
	return save(doc);
}

// packages/core/dist/security.js
/**
* Encrypts a PDF with AES-256. With `password`, the result needs it to open; restrictions
* (no printing, copying or changes) are honored by PDF readers. The input is never modified.
*/
async function protect(bytes, opts) {
	const restricted = opts.allowPrint === false || opts.allowCopy === false || opts.allowModify === false;
	if (!opts.password && !restricted) throw new HilvanaError("INVALID_ARGUMENT", { protect: "nothing to protect" });
	let open = (await unlock(bytes)).bytes;
	const doc = await load(open);
	if (dropSignatures(doc) > 0) open = await doc.save({ useObjectStreams: true });
	const { PDF } = await import("./vendor-Beq-zP7I.mjs").then((n) => n.t);
	const pdf = await PDF.load(open);
	const modify = opts.allowModify ?? true;
	pdf.setProtection({
		userPassword: opts.password ?? "",
		...opts.ownerPassword ? { ownerPassword: opts.ownerPassword } : {},
		algorithm: "AES-256",
		permissions: {
			print: opts.allowPrint ?? true,
			printHighQuality: opts.allowPrint ?? true,
			copy: opts.allowCopy ?? true,
			accessibility: true,
			modify,
			annotate: modify,
			fillForms: modify,
			assemble: modify
		}
	});
	return pdf.save();
}
function der(buf, at) {
	const tag = buf[at];
	let len = buf[at + 1];
	let start = at + 2;
	if (len & 128) {
		const n = len & 127;
		len = 0;
		for (let i = 0; i < n; i++) len = len * 256 + buf[start + i];
		start += n;
	}
	return {
		tag,
		start,
		end: start + len,
		next: start + len
	};
}
function children(buf, node) {
	const out = [];
	for (let at = node.start; at < node.end;) {
		const c = der(buf, at);
		out.push(c);
		at = c.next;
	}
	return out;
}
function derString(buf, node) {
	const bytes = buf.subarray(node.start, node.end);
	if (node.tag === 30) {
		let s = "";
		for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(bytes[i] << 8 | bytes[i + 1]);
		return s;
	}
	return new TextDecoder(node.tag === 12 ? "utf-8" : "latin1").decode(bytes);
}
function commonName(buf, name) {
	let cn = "";
	let org = "";
	for (const rdn of children(buf, name)) for (const attr of children(buf, rdn)) {
		const [oid, value] = children(buf, attr);
		if (!oid || !value) continue;
		const id = Array.from(buf.subarray(oid.start, oid.end)).join(".");
		if (id === "85.4.3") cn = derString(buf, value);
		if (id === "85.4.10") org = derString(buf, value);
	}
	return cn || org;
}
function derTime(buf, node) {
	const s = new TextDecoder("latin1").decode(buf.subarray(node.start, node.end));
	const full = node.tag === 23 ? (Number(s.slice(0, 2)) < 50 ? "20" : "19") + s : s;
	return new Date(Date.UTC(+full.slice(0, 4), +full.slice(4, 6) - 1, +full.slice(6, 8), +full.slice(8, 10), +full.slice(10, 12), +(full.slice(12, 14) || 0)));
}
/** Reads name, issuer and validity from an X.509 certificate (DER). */
function describeCertificate(cert) {
	try {
		const tbs = children(cert, children(cert, der(cert, 0))[0]);
		const [, , issuer, validity, subject] = tbs[0].tag === 160 ? tbs.slice(1) : tbs;
		const [from, to] = children(cert, validity);
		const issuerName = commonName(cert, issuer);
		const subjectName = commonName(cert, subject);
		const same = cert.subarray(issuer.start, issuer.end).join() === cert.subarray(subject.start, subject.end).join();
		return {
			name: subjectName,
			issuer: issuerName,
			validFrom: derTime(cert, from),
			validTo: derTime(cert, to),
			selfSigned: same
		};
	} catch {
		throw new HilvanaError("INVALID_CERTIFICATE");
	}
}
async function loadSigner(p12, password) {
	const { P12Signer } = await import("./vendor-Beq-zP7I.mjs").then((n) => n.t);
	try {
		return await P12Signer.create(p12, password);
	} catch (err) {
		const message = String(err?.message ?? err);
		if (/integrity|mac|password|decrypt/i.test(message)) throw new HilvanaError("WRONG_CERTIFICATE_PASSWORD");
		throw new HilvanaError("INVALID_CERTIFICATE", { reason: message.slice(0, 160) });
	}
}
/** Opens a .p12/.pfx file and describes its certificate, to show the person who will sign. */
async function readCertificate(p12, password) {
	return describeCertificate((await loadSigner(p12, password)).certificate);
}
/**
* Works around @libpdf/core 0.5: objects read from an encrypted file come back marked as changed,
* so an incremental save writes them again. For a signature dictionary that re-encrypts its value
* (which the PDF standard keeps unencrypted) and breaks the signature. Here every object read from
* the file starts clean; only what signing really changes is written in the new revision.
*/
function keepReadObjectsUnchanged(pdf, PdfDict, PdfArray, PdfRef) {
	const registry = pdf.ctx?.registry;
	if (!registry?.resolver || !registry.setResolver || !registry.getLoadedObjects) throw new HilvanaError("ENCRYPTED", { reason: "signing an encrypted, signed PDF is not supported by this version" });
	const clean = (obj) => {
		if (!(obj instanceof PdfDict) && !(obj instanceof PdfArray)) return;
		obj.clearDirty?.();
		for (const item of obj) {
			const value = Array.isArray(item) && obj instanceof PdfDict ? item[1] : item;
			if (!(value instanceof PdfRef)) clean(value);
		}
	};
	for (const obj of registry.getLoadedObjects().values()) clean(obj);
	const read = registry.resolver;
	registry.setResolver((ref) => {
		const obj = read(ref);
		clean(obj);
		return obj;
	});
	const doc = pdf;
	const reload = doc.reload?.bind(pdf);
	if (reload) doc.reload = async (bytes) => {
		await reload(bytes);
		keepReadObjectsUnchanged(pdf, PdfDict, PdfArray, PdfRef);
	};
}
/**
* Signs a PDF with a digital certificate (PAdES B-B, ETSI.CAdES.detached), entirely on this device:
* the private key never leaves it, and no time-stamping server is contacted.
*
* Existing signatures stay valid: the new one is appended without rewriting the file. That is why
* the visible line is only drawn on documents that have no signatures yet.
*/
async function signWithCertificate(bytes, opts) {
	const signer = await loadSigner(opts.certificate, opts.password);
	const info = describeCertificate(signer.certificate);
	const now = opts.now ?? /* @__PURE__ */ new Date();
	if (now < info.validFrom) throw new HilvanaError("CERTIFICATE_NOT_YET_VALID", { from: info.validFrom.toISOString().slice(0, 10) });
	if (now > info.validTo) throw new HilvanaError("CERTIFICATE_EXPIRED", { to: info.validTo.toISOString().slice(0, 10) });
	const opened = await unlock(bytes, opts.openPassword);
	let base = opened.bytes;
	const previous = countSignatures(await load(base));
	const { PDF, PdfDict, PdfArray, PdfRef } = await import("./vendor-Beq-zP7I.mjs").then((n) => n.t);
	if (previous > 0 && opened.protection !== "none") {
		const pdf = await quietDecryption(() => PDF.load(bytes, { credentials: opts.openPassword ?? "" }));
		keepReadObjectsUnchanged(pdf, PdfDict, PdfArray, PdfRef);
		return {
			bytes: (await quietDecryption(() => pdf.sign({
				signer,
				reason: opts.reason,
				location: opts.location,
				signingTime: now,
				level: "B-B"
			}))).bytes,
			signer: info,
			visible: false,
			previousSignatures: previous,
			protection: opened.protection
		};
	}
	const drawVisible = !!opts.visible && previous === 0;
	if (drawVisible && opts.visible) {
		const v = opts.visible;
		base = await stampText(base, {
			text: v.text,
			pages: v.pages ?? "last",
			anchor: v.anchor ?? "bottom-right",
			size: v.size ?? 8,
			color: "#1c2f6b",
			fonts: v.fonts,
			signatureCaption: true
		});
	}
	return {
		bytes: (await (await PDF.load(base)).sign({
			signer,
			reason: opts.reason,
			location: opts.location,
			signingTime: now,
			level: "B-B"
		})).bytes,
		signer: info,
		visible: drawVisible,
		previousSignatures: previous,
		protection: "none"
	};
}

// packages/core/dist/textlayer.js
const pixelToPage = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** Pages (1-based) whose text a reader would extract is shorter than `minChars`. */
async function pagesWithoutText(bytes, minChars = 10) {
	const task = (await openPdfJs()).getDocument({
		data: new Uint8Array(bytes),
		verbosity: 0,
		useSystemFonts: false
	});
	const out = [];
	try {
		const doc = await task.promise;
		for (let n = 1; n <= doc.numPages; n++) if ((await (await doc.getPage(n)).getTextContent()).items.reduce((s, it) => s + (it.str ?? "").replace(/\s/g, "").length, 0) < minChars) out.push(n);
	} finally {
		await task.destroy();
	}
	return out;
}
const mul$2 = (m, n) => [
	m[0] * n[0] + m[1] * n[2],
	m[0] * n[1] + m[1] * n[3],
	m[2] * n[0] + m[3] * n[2],
	m[2] * n[1] + m[3] * n[3],
	m[4] * n[0] + m[5] * n[2] + n[4],
	m[4] * n[1] + m[5] * n[3] + n[5]
];
/** Decodes an image XObject to RGBA, or undefined when its format is not supported here. */
function decodeRgba(doc, img) {
	const d = img.dict;
	const W = d.lookupMaybe(import_cjs.PDFName.of("Width"), import_cjs.PDFNumber)?.asNumber() ?? 0;
	const H = d.lookupMaybe(import_cjs.PDFName.of("Height"), import_cjs.PDFNumber)?.asNumber() ?? 0;
	const bpc = d.lookupMaybe(import_cjs.PDFName.of("BitsPerComponent"), import_cjs.PDFNumber)?.asNumber() ?? 8;
	if (!W || !H || W * H > 6e7) return void 0;
	const filter = d.get(import_cjs.PDFName.of("Filter"));
	const f = filter instanceof import_cjs.PDFArray ? filter.asArray().map((x) => x.asString()) : filter instanceof import_cjs.PDFName ? [filter.asString()] : [];
	const out = new Uint8ClampedArray(W * H * 4);
	if (f.length === 1 && f[0] === "/DCTDecode") try {
		const px = import_jpeg_js.default.decode(img.contents, {
			useTArray: true,
			formatAsRGBA: true,
			maxMemoryUsageInMB: 1024,
			maxResolutionInMP: 200
		});
		if (px.width !== W || px.height !== H) return {
			data: new Uint8ClampedArray(px.data),
			width: px.width,
			height: px.height
		};
		out.set(px.data);
		return {
			data: out,
			width: W,
			height: H
		};
	} catch {
		return;
	}
	if (f.length > 1 || f.length === 1 && f[0] !== "/FlateDecode") return void 0;
	const raw = decodeStream(img);
	if (!raw) return void 0;
	const mask = String(d.get(import_cjs.PDFName.of("ImageMask"))) === "true";
	const n = mask ? 1 : components(doc, d.get(import_cjs.PDFName.of("ColorSpace")));
	if (!n || bpc !== 8 && bpc !== 1) return void 0;
	const rowBytes = Math.ceil(W * n * bpc / 8);
	if (raw.length < rowBytes * H) return void 0;
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
		const o = (y * W + x) * 4;
		let r, g, b;
		if (bpc === 1) {
			const bit = raw[y * rowBytes + (x >> 3)] >> 7 - (x & 7) & 1;
			r = g = b = mask ? bit ? 255 : 0 : bit * 255;
		} else if (n === 1) r = g = b = raw[y * rowBytes + x];
		else {
			const i = y * rowBytes + x * 3;
			r = raw[i];
			g = raw[i + 1];
			b = raw[i + 2];
		}
		out[o] = r;
		out[o + 1] = g;
		out[o + 2] = b;
		out[o + 3] = 255;
	}
	return {
		data: out,
		width: W,
		height: H
	};
}
/**
* The images on a page large enough to be a scan (a quarter of the page or more), decoded, with
* the mapping from their pixels to the page. `unsupported` counts large images in formats that
* cannot be decoded here (CCITT, JBIG2, JPEG 2000): render the page instead to read those.
*/
async function scannedImages(bytes, page) {
	const doc = await load(bytes);
	const p = doc.getPage(page - 1);
	const node = p.node;
	const { width, height } = p.getSize();
	const contents = node.lookup(import_cjs.PDFName.of("Contents"));
	const streams = contents instanceof import_cjs.PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : contents ? [contents] : [];
	const parts = [];
	for (const s of streams) if (s instanceof import_cjs.PDFRawStream) {
		const dd = decodeStream(s);
		if (dd) parts.push(dd);
	}
	const src = new Uint8Array(parts.reduce((a, b) => a + b.length + 1, 0));
	let o = 0;
	for (const part of parts) {
		src.set(part, o);
		o += part.length;
		src[o++] = 10;
	}
	const images = [];
	let unsupported = 0;
	const walk = (content, res, start, depth) => {
		let ops;
		try {
			ops = parseContent(content);
		} catch {
			return;
		}
		let ctm = start;
		const stack = [];
		for (const op of ops) {
			const num = (i) => op.args[i]?.type === "number" ? op.args[i].value : 0;
			if (op.op === "q") stack.push(ctm);
			else if (op.op === "Q") ctm = stack.pop() ?? start;
			else if (op.op === "cm" && op.args.length === 6) ctm = mul$2([
				0,
				1,
				2,
				3,
				4,
				5
			].map(num), ctm);
			else if (op.op === "Do" && op.args[0]?.type === "name") {
				const ref = res?.lookupMaybe(import_cjs.PDFName.of("XObject"), import_cjs.PDFDict)?.get(import_cjs.PDFName.of(op.args[0].value));
				const xo = ref instanceof import_cjs.PDFRef ? doc.context.lookup(ref) : void 0;
				if (!(xo instanceof import_cjs.PDFRawStream)) continue;
				const sub = xo.dict.get(import_cjs.PDFName.of("Subtype"));
				if (sub === import_cjs.PDFName.of("Image")) {
					if (Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]) < width * height * .25) continue;
					const img = decodeRgba(doc, xo);
					if (!img) {
						unsupported++;
						continue;
					}
					const unit = [
						1 / img.width,
						0,
						0,
						-1 / img.height,
						0,
						1
					];
					images.push({
						image: img,
						toPage: mul$2(unit, ctm)
					});
				} else if (sub === import_cjs.PDFName.of("Form") && depth < 6) {
					const inner = decodeStream(xo);
					const fm = xo.dict.lookupMaybe(import_cjs.PDFName.of("Matrix"), import_cjs.PDFArray)?.asArray().map((x) => doc.context.lookup(x).asNumber()) ?? [
						1,
						0,
						0,
						1,
						0,
						0
					];
					if (inner) walk(inner, xo.dict.lookupMaybe(import_cjs.PDFName.of("Resources"), import_cjs.PDFDict) ?? res, mul$2(fm, ctm), depth + 1);
				}
			}
		}
	};
	walk(src, node.Resources(), [
		1,
		0,
		0,
		1,
		0,
		0
	], 0);
	return {
		images,
		unsupported
	};
}
/** Characters the standard font cannot draw are replaced; the layer is invisible anyway. */
function encodable(font, text) {
	let out = "";
	for (const ch of text) try {
		font.encodeText(ch);
		out += ch;
	} catch {
		out += ch.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\x20-\x7e]/g, "?");
	}
	return out;
}
/**
* Adds an invisible text layer (render mode 3, like scanners do) with the recognized words, so
* the pages can be searched, selected and copied. The page looks exactly the same.
*/
async function addTextLayer(bytes, pages) {
	const doc = await load(bytes);
	const font = await doc.embedFont(import_cjs.StandardFonts.Helvetica);
	const fontKey = "HilvanaOCR";
	for (const { page, words } of pages) {
		if (!words.length) continue;
		const p = doc.getPage(page - 1);
		const lines = [
			"q",
			"BT",
			"3 Tr"
		];
		for (const w of words) {
			const text = encodable(font, w.text);
			if (!text.trim()) continue;
			const [[x0, y0], [x1, y1], [x2, y2]] = w.quad;
			const len = Math.hypot(x1 - x0, y1 - y0);
			const tall = Math.hypot(x2 - x0, y2 - y0);
			if (len < .5 || tall < .5) continue;
			const dir = [(x1 - x0) / len, (y1 - y0) / len];
			const up = [(x2 - x0) / tall, (y2 - y0) / tall];
			const size = tall * .82;
			const natural = font.widthOfTextAtSize(text, size);
			const tz = natural > 0 ? 100 * len / natural : 100;
			const e = x0 + up[0] * tall * .16, f = y0 + up[1] * tall * .16;
			const r = (v) => Math.round(v * 1e3) / 1e3;
			lines.push(`/${fontKey} ${r(size)} Tf`, `${r(tz)} Tz`, `${r(dir[0])} ${r(dir[1])} ${r(up[0])} ${r(up[1])} ${r(e)} ${r(f)} Tm`, `${font.encodeText(text).toString()} Tj`);
		}
		lines.push("ET", "Q");
		const res = p.node.Resources() ?? doc.context.obj({});
		const fonts = res.lookupMaybe(import_cjs.PDFName.of("Font"), import_cjs.PDFDict) ?? doc.context.obj({});
		fonts.set(import_cjs.PDFName.of(fontKey), font.ref);
		res.set(import_cjs.PDFName.of("Font"), fonts);
		p.node.set(import_cjs.PDFName.of("Resources"), res);
		const stream = doc.context.register(doc.context.flateStream(lines.join("\n")));
		const before = doc.context.register(doc.context.flateStream("q"));
		const after = doc.context.register(doc.context.flateStream("Q"));
		const existing = p.node.get(import_cjs.PDFName.of("Contents"));
		const resolved = existing instanceof import_cjs.PDFRef ? doc.context.lookup(existing) : existing;
		const list = resolved instanceof import_cjs.PDFArray ? resolved.asArray() : existing instanceof import_cjs.PDFRef ? [existing] : [];
		p.node.set(import_cjs.PDFName.of("Contents"), doc.context.obj([
			before,
			...list,
			after,
			stream
		]));
	}
	return doc.save({ useObjectStreams: true });
}

// packages/core/dist/png.js
/** A small PNG encoder (8 bits per channel, no filtering beyond "none"), on fflate's zlib. */
const CRC = (() => {
	const t = /* @__PURE__ */ new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1;
		t[n] = c >>> 0;
	}
	return t;
})();
function crc32(parts) {
	let c = 0xffffffff;
	for (const p of parts) for (let i = 0; i < p.length; i++) c = CRC[(c ^ p[i]) & 255] ^ c >>> 8;
	return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
	const out = new Uint8Array(12 + data.length);
	const v = new DataView(out.buffer);
	v.setUint32(0, data.length);
	const t = new TextEncoder().encode(type);
	out.set(t, 4);
	out.set(data, 8);
	v.setUint32(8 + data.length, crc32([t, data]));
	return out;
}
/**
* Encodes pixels as PNG. `channels`: 1 gray, 2 gray + alpha, 3 RGB, 4 RGBA; `data` holds
* width × height × channels bytes, row by row.
*/
function encodePng(width, height, channels, data) {
	const row = width * channels;
	const raw = new Uint8Array((row + 1) * height);
	for (let y = 0; y < height; y++) raw.set(data.subarray(y * row, y * row + row), y * (row + 1) + 1);
	const ihdr = /* @__PURE__ */ new Uint8Array(13);
	const v = new DataView(ihdr.buffer);
	v.setUint32(0, width);
	v.setUint32(4, height);
	ihdr[8] = 8;
	ihdr[9] = {
		1: 0,
		2: 4,
		3: 2,
		4: 6
	}[channels];
	const parts = [
		new Uint8Array([
			137,
			80,
			78,
			71,
			13,
			10,
			26,
			10
		]),
		chunk("IHDR", ihdr),
		chunk("IDAT", zlibSync(raw, { level: 6 })),
		chunk("IEND", /* @__PURE__ */ new Uint8Array())
	];
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
}

// packages/core/dist/images.js
/**
* Extracts the images a PDF embeds, on the device. JPEG photos come out with their original bytes
* (no quality loss); other images are decoded and saved as PNG, with transparency when they have a
* soft mask. Formats pdf-lib cannot decode here (JBIG2, CCITT fax, JPEG 2000, LZW…) are read with pdf.js.
*/
const isNode = typeof process === "object" && typeof process.versions === "object" && !!process.versions.node;
/** Folder of pdf.js's WebAssembly decoders: the one given, or in Node the copy in node_modules. */
async function pdfjsWasm(given) {
	if (given || !isNode) return given;
	try {
		if (process.env.HILVANA_ASSETS) return `${process.env.HILVANA_ASSETS}/pdfjs/wasm/`;
		const [{ createRequire }, { dirname }] = await Promise.all([import("node:module"), import("node:path")]);
		return `${dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"))}/wasm/`;
	} catch {
		return;
	}
}

// packages/core/dist/ink.js
/**
* Pixel measurements for scanned pages: how much ink a page carries (to tell a blank page from one
* with content) and how far its lines of text lean (to straighten it). Plain arithmetic on gray
* pixels, with no dependencies, so it runs the same in the browser, in Node and in a Worker.
*/
/**
* Converts decoded pixels (1 gray channel, RGB or RGBA) to gray, averaging blocks of pixels so the
* longer side is at most `maxSide`. Transparent pixels count as white paper.
*/
function toGray(data, width, height, channels, maxSide) {
	const f = Math.max(1, Math.ceil(Math.max(width, height) / Math.max(1, maxSide)));
	const w = Math.max(1, Math.floor(width / f)), h = Math.max(1, Math.floor(height / f));
	const out = new Uint8Array(w * h);
	const n = f * f;
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
		let sum = 0;
		for (let dy = 0; dy < f; dy++) {
			let i = ((y * f + dy) * width + x * f) * channels;
			for (let dx = 0; dx < f; dx++, i += channels) if (channels === 1) sum += data[i];
			else {
				const v = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1e3;
				sum += channels === 4 ? 255 - (255 - v) * data[i + 3] / 255 : v;
			}
		}
		out[y * w + x] = Math.round(sum / n);
	}
	return {
		data: out,
		width: w,
		height: h
	};
}
/** The gray value below which a fraction `p` of the pixels inside the box fall. */
function percentile(g, box, p) {
	const hist = /* @__PURE__ */ new Uint32Array(256);
	let total = 0;
	for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) {
		hist[g.data[y * g.width + x]]++;
		total++;
	}
	let seen = 0;
	for (let v = 0; v < 256; v++) {
		seen += hist[v];
		if (seen >= total * p) return v;
	}
	return 255;
}
const inner = (g, margin) => {
	const mx = Math.round(g.width * margin), my = Math.round(g.height * margin);
	return {
		x0: mx,
		y0: my,
		x1: Math.max(mx + 1, g.width - mx),
		y1: Math.max(my + 1, g.height - my)
	};
};
/**
* The darkness that counts as ink: well below the paper (its 90th percentile, so specks and text do not
* shift it), and at most halfway to the darkest pixels. Faint show-through from the back of the sheet and
* scanner noise stay above it. Undefined for dark paper, where ink cannot be told apart.
*/
function inkLevel(g, box) {
	const paper = percentile(g, box, .9);
	if (paper < 140) return void 0;
	const dark = percentile(g, box, .02);
	return Math.min(paper - 80, Math.round((paper + dark) / 2));
}
/**
* Share of the page (inside its margins) covered by ink, from 0 to 1. Dust (marks smaller than
* `minSpeck` pixels) does not count. A page on dark paper, or a dark photograph, counts as full (1):
* its ink cannot be measured against the paper, and it is certainly not blank.
*/
function inkRatio(g, opts = {}) {
	const box = inner(g, opts.margin ?? .06);
	const level = inkLevel(g, box);
	if (level === void 0) return 1;
	const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
	const ink = new Uint8Array(bw * bh);
	for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) ink[y * bw + x] = g.data[(y + box.y0) * g.width + x + box.x0] <= level ? 1 : 0;
	const min = opts.minSpeck ?? 4;
	const stack = [];
	let kept = 0;
	for (let start = 0; start < ink.length; start++) {
		if (ink[start] !== 1) continue;
		ink[start] = 2;
		stack.push(start);
		let size = 0;
		while (stack.length) {
			const i = stack.pop();
			size++;
			const x = i % bw;
			if (x > 0 && ink[i - 1] === 1) {
				ink[i - 1] = 2;
				stack.push(i - 1);
			}
			if (x < bw - 1 && ink[i + 1] === 1) {
				ink[i + 1] = 2;
				stack.push(i + 1);
			}
			if (i >= bw && ink[i - bw] === 1) {
				ink[i - bw] = 2;
				stack.push(i - bw);
			}
			if (i + bw < ink.length && ink[i + bw] === 1) {
				ink[i + bw] = 2;
				stack.push(i + bw);
			}
		}
		if (size >= min) kept += size;
	}
	return kept / (bw * bh);
}
/** Below this, the lines found are too weak to trust (a photograph, a drawing, a near-empty page). */
const MIN_SKEW_CONFIDENCE = 1.5;
/**
* How far the lines of text (or table rules) of a scanned page lean, by projection profiles: at the
* right angle, ink piles up into narrow bands. Looks within ±`maxDegrees` of the image's rows and of its
* columns (a page scanned sideways). Undefined when there is too little ink, the lines are too weak, or
* the best angle is at the edge of the search (the page leans more than that, or is not text).
*/
function estimateSkew(g, maxDegrees = 10) {
	const box = inner(g, .03);
	const level = inkLevel(g, box);
	if (level === void 0) return void 0;
	const xs = [], ys = [];
	for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) if (g.data[y * g.width + x] <= level) {
		xs.push(x);
		ys.push(y);
	}
	if (xs.length < 300) return void 0;
	const step = Math.max(1, Math.floor(xs.length / 8e4));
	const px = [], py = [];
	for (let i = 0; i < xs.length; i += step) {
		px.push(xs[i]);
		py.push(ys[i]);
	}
	const span = Math.ceil(Math.hypot(g.width, g.height)) * 2 + 2;
	const bins = new Float64Array(span);
	const score = (u, v, deg) => {
		const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
		bins.fill(0);
		for (let i = 0; i < u.length; i++) bins[Math.round(v[i] * c - u[i] * s) + (span >> 1)]++;
		let sum = 0;
		for (let i = 0; i < span; i++) sum += bins[i] * bins[i];
		return sum;
	};
	const search = (u, v) => {
		const coarse = [];
		for (let deg = -maxDegrees; deg <= maxDegrees + 1e-9; deg += .5) coarse.push({
			deg,
			s: score(u, v, deg)
		});
		const best = coarse.reduce((a, b) => b.s > a.s ? b : a);
		const mean = coarse.reduce((a, b) => a + b.s, 0) / coarse.length;
		let fine = best;
		for (let deg = best.deg - .5; deg <= best.deg + .5 + 1e-9; deg += .05) {
			const s = score(u, v, deg);
			if (s > fine.s) fine = {
				deg,
				s
			};
		}
		return {
			deg: fine.deg,
			confidence: fine.s / mean,
			edge: Math.abs(best.deg) > maxDegrees - .25
		};
	};
	const rows = search(px, py);
	const cols = search(py, px);
	const pick = rows.confidence >= cols.confidence ? rows : cols;
	if (pick.edge || pick.confidence < 1.5) return void 0;
	const a = pick.deg * Math.PI / 180;
	const [dx, dy] = pick === rows ? [Math.cos(a), Math.sin(a)] : [Math.sin(a), Math.cos(a)];
	return {
		dx,
		dy,
		degrees: Math.round(pick.deg * 100) / 100,
		confidence: pick.confidence
	};
}

// packages/core/dist/scans.js
/**
* Scanned documents: find blank pages (to remove them) and straighten pages scanned at a slant. Pages are
* read with pdf.js, on the device: what they draw (visible text, vector art, images) and, for scans, the
* decoded image itself, whatever its format (JPEG, PNG, CCITT fax, JBIG2, JPEG 2000). Nothing leaves the
* device. Text in invisible mode (an OCR layer) is not content: a blank scan with an OCR layer is still blank.
*/
const mul$1 = (m, n) => [
	m[0] * n[0] + m[1] * n[2],
	m[0] * n[1] + m[1] * n[3],
	m[2] * n[0] + m[3] * n[2],
	m[2] * n[1] + m[3] * n[3],
	m[4] * n[0] + m[5] * n[2] + n[4],
	m[4] * n[1] + m[5] * n[3] + n[5]
];
/** An image covering at least this share of the page is a scan; smaller ones are pictures (content). */
const SCAN_SHARE = .25;
/** Scans are measured at most this many pixels on their longer side (about 150 dpi on a letter page). */
const WORK_SIDE = 1600;
/** Default most ink a blank page may carry, as a percentage of its area inside the margins. */
const DEFAULT_MAX_INK = .005;
const isWhite$1 = (rgb) => !!rgb && rgb.every((v) => v >= 240);
function rgbOf(args) {
	const a = args[0];
	if (typeof a === "string" && /^#[0-9a-f]{6}$/i.test(a)) return [
		0,
		2,
		4
	].map((k) => parseInt(a.slice(1 + k, 3 + k), 16));
	const v = args.length >= 3 ? args : a && typeof a === "object" && "length" in a ? Array.from(a) : [];
	if (v.length < 3 || v.slice(0, 3).some((x) => typeof x !== "number")) return void 0;
	const scale = v.slice(0, 3).some((x) => x > 1) ? 1 : 255;
	return [
		v[0] * scale,
		v[1] * scale,
		v[2] * scale
	];
}
/**
* Reads the pages in `targets` (1-based) one at a time and hands each to `visit`: decoded scans are let
* go after each page, so a long scanned book does not fill the memory.
*/
async function eachPage(bytes, targets, wasmUrl, visit) {
	const pdfjs = await openPdfJs();
	const wasm = await pdfjsWasm(wasmUrl);
	const task = pdfjs.getDocument({
		data: new Uint8Array(bytes),
		verbosity: 0,
		useSystemFonts: false,
		isOffscreenCanvasSupported: false,
		isImageDecoderSupported: false,
		...wasm ? { wasmUrl: wasm } : {}
	});
	let doc;
	try {
		doc = await task.promise;
	} catch {}
	try {
		const OPS = pdfjs.OPS;
		const showOps = /* @__PURE__ */ new Set([
			OPS.showText,
			OPS.showSpacedText,
			OPS.nextLineShowText,
			OPS.nextLineSetSpacingShowText
		]);
		const maskOps = /* @__PURE__ */ new Set([
			OPS.paintImageMaskXObject,
			OPS.paintImageMaskXObjectGroup,
			OPS.paintImageMaskXObjectRepeat,
			OPS.paintSolidColorImageMask,
			OPS.shadingFill
		]);
		for (const n of targets) {
			const marks = {
				page: n,
				failed: false,
				glyphs: 0,
				art: 0,
				pictures: 0,
				scans: [],
				undecoded: 0
			};
			if (!doc) {
				marks.failed = true;
				visit(marks);
				continue;
			}
			try {
				const page = await doc.getPage(n);
				const [vx0, vy0, vx1, vy1] = page.view;
				const pageW = vx1 - vx0, pageH = vy1 - vy0;
				const ol = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
				let state = {
					ctm: [
						1,
						0,
						0,
						1,
						0,
						0
					],
					mode: 0,
					fill: [
						0,
						0,
						0
					]
				};
				const stack = [];
				const wanted = [];
				const image = (ctm, id) => {
					if (Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]) / (pageW * pageH) < SCAN_SHARE || !id) marks.pictures++;
					else wanted.push({
						id,
						ctm
					});
				};
				for (let i = 0; i < ol.fnArray.length; i++) {
					const fn = ol.fnArray[i];
					const args = ol.argsArray[i] ?? [];
					if (fn === OPS.save) stack.push({ ...state });
					else if (fn === OPS.restore) state = stack.pop() ?? state;
					else if (fn === OPS.transform) state.ctm = mul$1(Array.from(args).slice(0, 6), state.ctm);
					else if (fn === OPS.paintFormXObjectBegin) {
						stack.push({ ...state });
						const m = args[0];
						if (m) state.ctm = mul$1(Array.from(m).slice(0, 6), state.ctm);
					} else if (fn === OPS.paintFormXObjectEnd) state = stack.pop() ?? state;
					else if (fn === OPS.setTextRenderingMode) state.mode = Number(args[0]) || 0;
					else if (fn === OPS.setFillRGBColor) state.fill = rgbOf(args);
					else if (fn === OPS.setFillGray) {
						const g = Number(args[0]);
						state.fill = Number.isFinite(g) ? [
							g * 255,
							g * 255,
							g * 255
						] : void 0;
					} else if (fn === OPS.setFillColor || fn === OPS.setFillColorN || fn === OPS.setFillCMYKColor) state.fill = void 0;
					else if (showOps.has(fn)) {
						if (state.mode === 3 || state.mode === 7) continue;
						const glyphs = fn === OPS.nextLineSetSpacingShowText ? args[2] : args[0];
						for (const g of glyphs ?? []) if (g && typeof g === "object" && !g.isSpace) marks.glyphs++;
					} else if (fn === OPS.constructPath) {
						const paint = Number(args[0]);
						const mm = args[2];
						if (paint === OPS.endPath || !mm || !Number.isFinite(mm[0]) || mm[0] > mm[2]) continue;
						if ((paint === OPS.fill || paint === OPS.eoFill) && isWhite$1(state.fill)) {
							const c = state.ctm;
							if (Math.abs(mm[2] - mm[0]) * Math.hypot(c[0], c[1]) * (Math.abs(mm[3] - mm[1]) * Math.hypot(c[2], c[3])) >= pageW * pageH * .5) continue;
						}
						marks.art++;
					} else if (fn === OPS.paintImageXObject || fn === OPS.paintImageXObjectRepeat) image(state.ctm, typeof args[0] === "string" ? args[0] : void 0);
					else if (fn === OPS.paintInlineImageXObject || fn === OPS.paintInlineImageXObjectGroup) marks.pictures++;
					else if (maskOps.has(fn)) marks.art++;
				}
				for (const w of wanted) {
					const objs = w.id.startsWith("g_") ? page.commonObjs : page.objs;
					const img = await new Promise((resolve) => {
						const timer = setTimeout(() => resolve(void 0), 3e4);
						try {
							objs.get(w.id, (o) => {
								clearTimeout(timer);
								resolve(o);
							});
						} catch {
							clearTimeout(timer);
							resolve(void 0);
						}
					});
					if (!img?.data || !img.width || !img.height) {
						marks.undecoded++;
						continue;
					}
					let px = img.data;
					let ch = img.kind === 3 ? 4 : 3;
					if (img.kind === 1) {
						const rowBytes = img.width + 7 >> 3;
						const bits = new Uint8Array(img.width * img.height);
						for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) bits[y * img.width + x] = img.data[y * rowBytes + (x >> 3)] >> 7 - (x & 7) & 1 ? 255 : 0;
						px = bits;
						ch = 1;
					}
					const gray = toGray(px, img.width, img.height, ch, WORK_SIDE);
					const toPage = mul$1([
						1 / gray.width,
						0,
						0,
						-1 / gray.height,
						0,
						1
					], w.ctm);
					const inches = Math.hypot(w.ctm[0], w.ctm[1]) / 72;
					marks.scans.push({
						gray,
						toPage,
						dpi: inches > 0 ? gray.width / inches : 150
					});
				}
				page.cleanup();
			} catch {
				marks.failed = true;
			}
			visit(marks);
		}
	} finally {
		await task.destroy();
	}
}
/**
* Finds the blank pages of a document: pages that draw nothing (no visible text, drawing, picture or
* annotation; a white background does not count), and scans whose ink, once dust, page edges and
* show-through are left out, stays under `maxInk`. A scan with a few words or a page number in its body
* is not blank; a page number in the bottom margin alone does not count as ink.
*/
async function findBlankPages(bytes, opts = {}) {
	const maxInk = opts.maxInk ?? .005;
	if (!Number.isFinite(maxInk) || maxInk < 0 || maxInk > 100) throw new HilvanaError("INVALID_ARGUMENT", { maxInk });
	const doc = await load(bytes);
	const targets = parsePageRange(opts.pages ?? "all", doc.getPageCount()).map((i) => i + 1);
	const report = {
		blank: [],
		unmeasured: [],
		checked: targets.length
	};
	await eachPage(bytes, targets, opts.wasmUrl, (m) => {
		if (m.failed) {
			report.unmeasured.push(m.page);
			return;
		}
		if (m.glyphs || m.art || m.pictures || annotationRects(doc, doc.getPage(m.page - 1)).length) return;
		if (m.undecoded) {
			report.unmeasured.push(m.page);
			return;
		}
		if (!m.scans.length) {
			report.blank.push({
				page: m.page,
				kind: "empty",
				ink: 0
			});
			return;
		}
		const ink = Math.max(...m.scans.map((s) => inkRatio(s.gray, { minSpeck: Math.max(4, Math.round((.5 / 25.4 * s.dpi) ** 2)) }))) * 100;
		if (ink <= maxInk) report.blank.push({
			page: m.page,
			kind: "scan",
			ink: Math.round(ink * 1e4) / 1e4
		});
	});
	return report;
}
/** Below this, a slant cannot be seen. */
const MIN_ANGLE = .1;
/**
* Straightens pages scanned at a slant. Only pages that are one scan (an image over the page, with at
* most an invisible OCR layer) are touched: the slant of their lines of text is measured on the image,
* and the page's content is turned around its center to make them level. Nothing is resampled: the
* scan keeps its pixels and quality, and an OCR layer turns with it. The corners that turn past the
* page edge are hidden; the ones that turn in show the page's background.
*/
async function deskew(bytes, opts = {}) {
	const maxAngle = opts.maxAngle ?? 10;
	if (!Number.isFinite(maxAngle) || maxAngle < 1 || maxAngle > 20) throw new HilvanaError("INVALID_ARGUMENT", { maxAngle });
	const doc = await load(bytes);
	const targets = parsePageRange(opts.pages ?? "all", doc.getPageCount()).map((i) => i + 1);
	const report = {
		straightened: [],
		level: [],
		skipped: [],
		unmeasured: []
	};
	const turns = [];
	await eachPage(bytes, targets, opts.wasmUrl, (m) => {
		if (m.failed) {
			report.unmeasured.push(m.page);
			return;
		}
		if (m.glyphs || m.art || m.pictures || m.scans.length + m.undecoded !== 1) {
			report.skipped.push(m.page);
			return;
		}
		if (m.undecoded) {
			report.unmeasured.push(m.page);
			return;
		}
		const scan = m.scans[0];
		const skew = estimateSkew(scan.gray, maxAngle);
		if (!skew) {
			report.skipped.push(m.page);
			return;
		}
		const t = scan.toPage;
		const phi = Math.atan2(t[1] * skew.dx + t[3] * skew.dy, t[0] * skew.dx + t[2] * skew.dy) * 180 / Math.PI;
		const off = phi - 90 * Math.round(phi / 90);
		if (Math.abs(off) < MIN_ANGLE) {
			report.level.push(m.page);
			return;
		}
		if (Math.abs(off) > maxAngle) {
			report.skipped.push(m.page);
			return;
		}
		turns.push({
			page: m.page,
			degrees: Math.round(-off * 100) / 100
		});
	});
	if (!turns.length) return {
		bytes,
		report
	};
	for (const { page: n, degrees } of turns) {
		const page = doc.getPage(n - 1);
		const box = page.getCropBox();
		const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
		const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
		const tx = cx - c * cx + s * cy, ty = cy - s * cx - c * cy;
		const r = (v) => Math.round(v * 1e6) / 1e6;
		const before = doc.context.register(doc.context.flateStream(`q ${r(c)} ${r(s)} ${r(-s)} ${r(c)} ${r(tx)} ${r(ty)} cm`));
		const after = doc.context.register(doc.context.flateStream("Q"));
		const existing = page.node.get(import_cjs.PDFName.of("Contents"));
		const resolved = existing instanceof import_cjs.PDFRef ? doc.context.lookup(existing) : existing;
		const list = resolved instanceof import_cjs.PDFArray ? resolved.asArray() : existing instanceof import_cjs.PDFRef ? [existing] : [];
		page.node.set(import_cjs.PDFName.of("Contents"), doc.context.obj([
			before,
			...list,
			after
		]));
		report.straightened.push({
			page: n,
			degrees
		});
	}
	dropSignatures(doc);
	return {
		bytes: await doc.save({ useObjectStreams: true }),
		report
	};
}

// packages/core/dist/docx-writer.js
/**
* A small Word (.docx) writer: paragraphs with runs, tables with merged cells, inline pictures, one
* page size and margins. Enough for what PDF → Word rebuilds (toword.ts), written by hand on fflate
* so the browser worker carries no extra library. Lengths are in points unless the name says so.
*/
const tw = (pt) => Math.round(pt * 20);
const emu = (pt) => Math.round(pt * 12700);
const esc$1 = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clean$3 = (s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "");
function runXml(r) {
	const props = [
		r.font ? `<w:rFonts w:ascii="${esc$1(r.font)}" w:hAnsi="${esc$1(r.font)}" w:cs="${esc$1(r.font)}" w:eastAsia="${esc$1(r.font)}"/>` : "",
		r.bold ? "<w:b/><w:bCs/>" : r.bold === false ? "<w:b w:val=\"0\"/><w:bCs w:val=\"0\"/>" : "",
		r.italic ? "<w:i/><w:iCs/>" : "",
		r.color && r.color !== "000000" ? `<w:color w:val="${r.color}"/>` : "",
		r.size ? `<w:sz w:val="${Math.round(r.size * 2)}"/><w:szCs w:val="${Math.round(r.size * 2)}"/>` : ""
	].join("");
	const body = clean$3(r.text).split(/(\t|\n)/).filter((p) => p !== "").map((p) => p === "	" ? "<w:tab/>" : p === "\n" ? "<w:br/>" : `<w:t xml:space="preserve">${esc$1(p)}</w:t>`).join("");
	return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}${body}</w:r>`;
}
function pPr(p) {
	const ind = p.indentLeft || p.indentFirstLine ? `<w:ind w:left="${tw(p.indentLeft ?? 0)}"${p.indentFirstLine && p.indentFirstLine > 0 ? ` w:firstLine="${tw(p.indentFirstLine)}"` : ""}${p.indentFirstLine && p.indentFirstLine < 0 ? ` w:hanging="${tw(-p.indentFirstLine)}"` : ""}/>` : "";
	const line = p.exactLine ? ` w:line="${Math.max(tw(1), tw(p.exactLine))}" w:lineRule="exact"` : p.lineSpacing ? ` w:line="${Math.round(p.lineSpacing * 240)}" w:lineRule="auto"` : "";
	const spacing = `<w:spacing w:before="${tw(p.spaceBefore ?? 0)}" w:after="${tw(p.spaceAfter ?? 0)}"${line}/>`;
	return `<w:pPr>${p.style ? `<w:pStyle w:val="${p.style}"/>` : ""}${p.keepNext ? "<w:keepNext/>" : ""}${p.pageBreakBefore ? "<w:pageBreakBefore/>" : ""}${p.tabs?.length ? `<w:tabs>${p.tabs.map((t) => `<w:tab w:val="left" w:pos="${tw(t)}"/>`).join("")}</w:tabs>` : ""}${spacing}${ind}${p.align && p.align !== "left" ? `<w:jc w:val="${p.align}"/>` : ""}</w:pPr>`;
}
function buildDocx(doc) {
	const media = [];
	let pictureId = 0;
	const imageXml = (img) => {
		const rid = `rIdImg${media.length + 1}`;
		const name = `image${media.length + 1}.${img.format === "jpeg" ? "jpeg" : "png"}`;
		media.push({
			name,
			data: img.data,
			rid
		});
		const id = ++pictureId;
		const cx = emu(img.width), cy = emu(img.height);
		return `<w:p>${pPr({
			align: img.align,
			indentLeft: img.indentLeft,
			spaceBefore: img.spaceBefore,
			pageBreakBefore: img.pageBreakBefore
		})}<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Imagen ${id}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
	};
	const paragraphXml = (p) => `<w:p>${pPr({
		...p,
		keepNext: p.style?.startsWith("Heading")
	})}${p.runs.map(runXml).join("")}</w:p>`;
	const { page } = doc;
	const margins = `<w:pgSz w:w="${tw(page.width)}" w:h="${tw(page.height)}"${page.width > page.height ? " w:orient=\"landscape\"" : ""}/><w:pgMar w:top="${tw(page.margins.top)}" w:right="${tw(page.margins.right)}" w:bottom="${tw(page.margins.bottom)}" w:left="${tw(page.margins.left)}" w:header="${tw(Math.min(36, page.margins.top / 2))}" w:footer="${tw(Math.min(36, page.margins.bottom / 2))}" w:gutter="0"/>`;
	const usesColumns = doc.blocks.some((b) => b.type === "columns");
	const sectPr = (cols = "") => `<w:sectPr>${usesColumns ? "<w:type w:val=\"continuous\"/>" : ""}${margins}${cols}</w:sectPr>`;
	const hair = (inner, opts = {}) => `<w:p><w:pPr>${opts.pageBreakBefore ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${inner.startsWith("<w:sectPr") ? inner : ""}</w:pPr>${inner.startsWith("<w:r>") ? inner : ""}</w:p>`;
	const blockXml = (b) => {
		if (b.type === "paragraph") return paragraphXml(b);
		if (b.type === "image") return imageXml(b);
		if (b.type === "columns") {
			const cols = `<w:cols w:num="${b.widths.length}" w:equalWidth="0">${b.widths.map((w, i) => `<w:col w:w="${tw(w)}"${i < b.gaps.length ? ` w:space="${tw(b.gaps[i])}"` : ""}/>`).join("")}</w:cols>`;
			const inside = b.columns.map((c) => c.map((x) => blockXml(x)).join("")).join(hair("<w:r><w:br w:type=\"column\"/></w:r>"));
			return hair(sectPr(), { pageBreakBefore: b.pageBreakBefore }) + inside + hair(sectPr(cols));
		}
		const total = b.columns.reduce((a, c) => a + c, 0);
		const border = b.borders === false ? "nil" : "single";
		const borders = [
			"top",
			"left",
			"bottom",
			"right",
			"insideH",
			"insideV"
		].map((s) => `<w:${s} w:val="${border}" w:sz="4" w:space="0" w:color="000000"/>`).join("");
		const rows = b.rows.map((row) => {
			let col = 0;
			const cells = row.cells.map((cell) => {
				const span = cell.span ?? 1;
				const width = b.columns.slice(col, col + span).reduce((a, c) => a + c, 0);
				col += span;
				const blocks = cell.blocks.length ? cell.blocks : [{
					type: "paragraph",
					runs: []
				}];
				const edge = (side, on) => `<w:${side} w:val="${on ? "single" : "nil"}"${on ? " w:sz=\"4\" w:space=\"0\" w:color=\"000000\"" : ""}/>`;
				const cb = cell.borders ? `<w:tcBorders>${edge("top", cell.borders.top)}${edge("left", cell.borders.left)}${edge("bottom", cell.borders.bottom)}${edge("right", cell.borders.right)}</w:tcBorders>` : "";
				return `<w:tc><w:tcPr>${`<w:tcW w:w="${tw(width)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ""}${cell.vMerge ? `<w:vMerge${cell.vMerge === "start" ? " w:val=\"restart\"" : ""}/>` : ""}${cb}${cell.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${cell.fill}"/>` : ""}`}</w:tcPr>${blocks.map((x) => blockXml(x)).join("")}</w:tc>`;
			}).join("");
			return `<w:tr>${row.height ? `<w:trPr><w:trHeight w:val="${tw(row.height)}"/></w:trPr>` : ""}${cells}</w:tr>`;
		}).join("");
		const tbl = `<w:tbl><w:tblPr><w:tblW w:w="${tw(total)}" w:type="dxa"/>${b.indentLeft ? `<w:tblInd w:w="${tw(b.indentLeft)}" w:type="dxa"/>` : ""}<w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="72" w:type="dxa"/><w:right w:w="72" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr><w:tblGrid>${b.columns.map((c) => `<w:gridCol w:w="${tw(c)}"/>`).join("")}</w:tblGrid>${rows}</w:tbl>`;
		return (b.pageBreakBefore ? paragraphXml({
			type: "paragraph",
			runs: [],
			pageBreakBefore: true
		}) : "") + tbl;
	};
	const body = doc.blocks.map(blockXml).join("");
	const sect = sectPr();
	const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}${doc.blocks.length && doc.blocks[doc.blocks.length - 1].type === "table" ? "<w:p/>" : ""}${sect}</w:body></w:document>`;
	const font = esc$1(doc.defaultFont ?? "Calibri");
	const size = Math.round((doc.defaultSize ?? 11) * 2);
	const heading = (id, name, outline, scale) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${outline}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${Math.round(size * scale)}"/></w:rPr></w:style>`;
	const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}" w:eastAsia="${font}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:lang w:val="es-ES"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading("Heading1", "heading 1", 0, 1.6)}${heading("Heading2", "heading 2", 1, 1.35)}${heading("Heading3", "heading 3", 2, 1.15)}<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
	const rels = media.map((m) => `<Relationship Id="${m.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.name}"/>`).join("");
	const now = (/* @__PURE__ */ new Date()).toISOString().replace(/\.\d{3}Z$/, "Z");
	const files = {
		"[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`),
		"_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`),
		"word/document.xml": strToU8(documentXml),
		"word/styles.xml": strToU8(stylesXml),
		"word/_rels/document.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${rels}</Relationships>`),
		"docProps/core.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${doc.title ? `<dc:title>${esc$1(clean$3(doc.title))}</dc:title>` : ""}<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`),
		"docProps/app.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Hilvana</Application></Properties>`)
	};
	for (const m of media) files[`word/media/${m.name}`] = m.data;
	return zipSync(files, { level: 6 });
}

// packages/core/dist/toword.js
/**
* PDF → Word (PRD F-08). Rebuilds an editable document from what a PDF draws:
*
* - text, from pdf.js, grouped into lines and lines into paragraphs, keeping font, size, bold and
*   italic, alignment, indents and spacing; larger lines become headings and lines that start with
*   a bullet or a number become list items;
* - tables, from the lines and boxes drawn on the page: horizontal and vertical rules that cross
*   make a grid, and a missing rule merges cells;
* - pictures, where they are drawn, as inline images.
*
* Everything runs on the device; nothing is sent anywhere. Scanned pages have no text to rebuild:
* they come out as a picture of the page, and the report lists them so the caller can suggest OCR.
*/
/** Metric-compatible fonts that PDFs embed in place of the Office ones, and PDF base fonts. */
const FONT_NAMES = [
	[/^carlito/i, "Calibri"],
	[/^caladea/i, "Cambria"],
	[/^arimo/i, "Arial"],
	[/^tinos/i, "Times New Roman"],
	[/^cousine/i, "Courier New"],
	[/^liberation ?sans/i, "Arial"],
	[/^liberation ?serif/i, "Times New Roman"],
	[/^liberation ?mono/i, "Courier New"],
	[/^helvetica/i, "Arial"],
	[/^arial/i, "Arial"],
	[/^times/i, "Times New Roman"],
	[/^courier/i, "Courier New"],
	[/^calibri/i, "Calibri"],
	[/^cambria/i, "Cambria"],
	[/^georgia/i, "Georgia"],
	[/^verdana/i, "Verdana"],
	[/^tahoma/i, "Tahoma"],
	[/^garamond/i, "Garamond"],
	[/^segoe ?ui/i, "Segoe UI"],
	[/^dejavu ?sans ?mono/i, "DejaVu Sans Mono"],
	[/^dejavu ?sans/i, "DejaVu Sans"],
	[/^dejavu ?serif/i, "DejaVu Serif"],
	[/^roboto/i, "Roboto"],
	[/^open ?sans/i, "Open Sans"],
	[/^noto ?sans/i, "Noto Sans"],
	[/^noto ?serif/i, "Noto Serif"]
];
/** "ABCDEF+TimesNewRomanPS-BoldItalicMT" → Times New Roman, bold, italic. */
function fontOf(raw, fallbackFamily) {
	const name = (raw ?? "").replace(/^[A-Z]{6}\+/, "").replace(/-\d+$/, "");
	const bold = /bold|black|heavy|semibold|demibold|demi\b|,b\b/i.test(name);
	const italic = /italic|oblique|,i\b|-it\b/i.test(name);
	const base = name.split(/[-,]/)[0].replace(/(PS|MT|PSMT|Std|Pro|LT)$/g, "").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
	const known = FONT_NAMES.find(([re]) => re.test(base));
	return {
		family: known ? known[1] : base && !/^g_d\d/.test(base) && !/^[A-Z]{1,2}\d*$/.test(base) ? base : fallbackFamily === "serif" ? "Times New Roman" : fallbackFamily === "monospace" ? "Courier New" : "Calibri",
		bold,
		italic
	};
}
const mul = (m, n) => [
	m[0] * n[0] + m[2] * n[1],
	m[1] * n[0] + m[3] * n[1],
	m[0] * n[2] + m[2] * n[3],
	m[1] * n[2] + m[3] * n[3],
	m[0] * n[4] + m[2] * n[5] + m[4],
	m[1] * n[4] + m[3] * n[5] + m[5]
];
const apply$1 = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
async function readPage$1(pdfjs, page) {
	const viewport = page.getViewport({ scale: 1 });
	const view = viewport.transform;
	const ops = await page.getOperatorList();
	const content = await page.getTextContent();
	const OPS = pdfjs.OPS;
	const items = [];
	for (const it of content.items) {
		if (typeof it.str !== "string" || it.str === "") continue;
		const t = mul(view, it.transform);
		const size = Math.hypot(t[2], t[3]);
		if (!(size > .5)) continue;
		let raw;
		try {
			raw = page.commonObjs.get(it.fontName)?.name;
		} catch {}
		items.push({
			text: it.str,
			x: t[4],
			y: t[5],
			w: it.width * (size / Math.hypot(it.transform[2], it.transform[3]) || 1),
			size,
			font: fontOf(raw, content.styles?.[it.fontName]?.fontFamily)
		});
	}
	const h = [], v = [], pics = [], fills = [];
	const stack = [];
	let ctm = [
		1,
		0,
		0,
		1,
		0,
		0
	];
	let fill = "000000";
	const drawn = [];
	const TEXT_OPS = /* @__PURE__ */ new Set([
		OPS.showText,
		OPS.showSpacedText,
		OPS.nextLineShowText,
		OPS.nextLineSetSpacingShowText
	]);
	const fillStack = [];
	const addEdge = (a, b) => {
		const dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]);
		if (dy < 1 && dx >= 3) h.push({
			x1: Math.min(a[0], b[0]),
			x2: Math.max(a[0], b[0]),
			y1: (a[1] + b[1]) / 2,
			y2: (a[1] + b[1]) / 2
		});
		else if (dx < 1 && dy >= 3) v.push({
			y1: Math.min(a[1], b[1]),
			y2: Math.max(a[1], b[1]),
			x1: (a[0] + b[0]) / 2,
			x2: (a[0] + b[0]) / 2
		});
	};
	for (let i = 0; i < ops.fnArray.length; i++) {
		const fn = ops.fnArray[i], args = ops.argsArray[i];
		if (fn === OPS.save) {
			stack.push(ctm);
			fillStack.push(fill);
		} else if (fn === OPS.restore) {
			ctm = stack.pop() ?? [
				1,
				0,
				0,
				1,
				0,
				0
			];
			fill = fillStack.pop() ?? "000000";
		} else if (fn === OPS.transform) ctm = mul(ctm, args);
		else if (fn === OPS.setFillRGBColor) fill = typeof args?.[0] === "string" ? args[0].replace("#", "") : fill;
		else if (TEXT_OPS.has(fn)) {
			const glyphs = fn === OPS.nextLineSetSpacingShowText ? args?.[2] : args?.[0];
			if (Array.isArray(glyphs)) {
				for (const g of glyphs) if (g && typeof g === "object" && typeof g.unicode === "string") {
					for (const ch of g.unicode) if (!/\s/.test(ch)) drawn.push({
						ch,
						color: fill
					});
				}
			}
		} else if (fn === OPS.constructPath) {
			const paint = args[0];
			const data = args[1]?.[0];
			if (!data || paint === OPS.endPath) continue;
			const m = mul(view, ctm);
			const subpaths = [];
			let cur = [];
			let curved = false;
			for (let k = 0; k < data.length;) {
				const op = data[k];
				if (op === 0) {
					if (cur.length) subpaths.push(cur);
					cur = [apply$1(m, data[k + 1], data[k + 2])];
					k += 3;
				} else if (op === 1) {
					cur.push(apply$1(m, data[k + 1], data[k + 2]));
					k += 3;
				} else if (op === 2) {
					curved = true;
					cur.push(apply$1(m, data[k + 5], data[k + 6]));
					k += 7;
				} else if (op === 3) {
					curved = true;
					cur.push(apply$1(m, data[k + 3], data[k + 4]));
					k += 5;
				} else {
					if (cur.length) cur.push(cur[0]);
					k += 1;
				}
			}
			if (cur.length) subpaths.push(cur);
			if (curved) continue;
			const filled = paint === OPS.fill || paint === OPS.eoFill || paint === OPS.fillStroke || paint === OPS.eoFillStroke || paint === OPS.closeFillStroke || paint === OPS.closeEOFillStroke;
			const stroked = paint !== OPS.fill && paint !== OPS.eoFill;
			for (const sp of subpaths) {
				const xs = sp.map((p) => p[0]), ys = sp.map((p) => p[1]);
				const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
				if (filled && (y1 - y0 < 2.5 || x1 - x0 < 2.5)) {
					if (y1 - y0 < 2.5 && x1 - x0 >= 3) h.push({
						x1: x0,
						x2: x1,
						y1: (y0 + y1) / 2,
						y2: (y0 + y1) / 2
					});
					else if (x1 - x0 < 2.5 && y1 - y0 >= 3) v.push({
						y1: y0,
						y2: y1,
						x1: (x0 + x1) / 2,
						x2: (x0 + x1) / 2
					});
					continue;
				}
				if (filled && !stroked && x1 - x0 > 4 && y1 - y0 > 4 && fill !== "ffffff" && fill !== "FFFFFF") fills.push({
					x: x0,
					y: y0,
					w: x1 - x0,
					h: y1 - y0,
					color: fill
				});
				if (stroked) for (let k = 1; k < sp.length; k++) addEdge(sp[k - 1], sp[k]);
			}
		} else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageXObjectRepeat) {
			const m = mul(view, ctm);
			const corners = [
				apply$1(m, 0, 0),
				apply$1(m, 1, 0),
				apply$1(m, 0, 1),
				apply$1(m, 1, 1)
			];
			const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
			const box = {
				x: Math.min(...xs),
				y: Math.min(...ys),
				w: Math.max(...xs) - Math.min(...xs),
				h: Math.max(...ys) - Math.min(...ys)
			};
			if (box.w < 8 || box.h < 8) continue;
			const img = fn === OPS.paintInlineImageXObject ? args[0] : await objectOf(page, args[0]);
			const pic = img && encodePicture(img);
			if (pic) pics.push({
				...box,
				...pic
			});
		}
	}
	let k = 0;
	for (const it of items) {
		const chars = [...it.text.replace(/\s/g, "")];
		if (!chars.length) continue;
		let at = k;
		if (drawn[at]?.ch !== chars[0]) {
			const ahead = drawn.slice(k, k + 200).findIndex((d, j) => d.ch === chars[0] && (chars.length < 2 || drawn[k + j + 1]?.ch === chars[1]));
			if (ahead < 0) continue;
			at = k + ahead;
		}
		const c = drawn[at].color.toLowerCase();
		if (c && c !== "000000") it.color = c.toUpperCase();
		k = at + chars.length;
	}
	return {
		width: viewport.width,
		height: viewport.height,
		items,
		h,
		v,
		pics,
		fills
	};
}
function objectOf(page, id) {
	const store = id.startsWith("g_") ? page.commonObjs : page.objs;
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(null), 1e4);
		const done = (v) => {
			clearTimeout(timer);
			resolve(v);
		};
		try {
			store.get(id, done);
		} catch {
			done(null);
		}
	});
}
/** pdf.js decodes pictures to pixels; photos go back to JPEG, the rest to PNG. */
function encodePicture(img) {
	const { width, height } = img;
	const data = img.data;
	if (!width || !height || !data) return null;
	if (width * height > 4e7) return null;
	const channels = data.length / (width * height);
	if (img.kind === 1 || !Number.isInteger(channels)) {
		const rowBytes = Math.ceil(width / 8);
		if (data.length < rowBytes * height) return null;
		const gray = new Uint8Array(width * height);
		for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) gray[y * width + x] = data[y * rowBytes + (x >> 3)] >> 7 - (x & 7) & 1 ? 255 : 0;
		return {
			data: encodePng(width, height, 1, gray),
			format: "png"
		};
	}
	const px = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
	if (channels === 3 && width * height > 25e4) {
		const rgba = new Uint8Array(width * height * 4);
		for (let i = 0, j = 0; i < px.length; i += 3, j += 4) {
			rgba[j] = px[i];
			rgba[j + 1] = px[i + 1];
			rgba[j + 2] = px[i + 2];
			rgba[j + 3] = 255;
		}
		return {
			data: encodeJpeg(rgba, width, height, 85),
			format: "jpeg"
		};
	}
	if (channels < 1 || channels > 4) return null;
	return {
		data: encodePng(width, height, channels, px),
		format: "png"
	};
}
const isSpace = (s) => /^\s+$/.test(s);
function buildLines(items) {
	const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
	const lines = [];
	for (const it of sorted) {
		const line = lines.find((l) => Math.abs(l.baseline - it.y) < Math.min(l.size, it.size) * .45 && !l.items.some((o) => it.x < o.x + o.w - 1 && o.x < it.x + it.w - 1 && !isSpace(o.text) && !isSpace(it.text)));
		if (line) {
			line.items.push(it);
			line.left = Math.min(line.left, it.x);
			line.right = Math.max(line.right, it.x + it.w);
			if (!isSpace(it.text) && it.size > line.size) {
				line.size = it.size;
				line.baseline = it.y;
			}
		} else lines.push({
			items: [it],
			left: it.x,
			right: it.x + it.w,
			baseline: it.y,
			top: 0,
			bottom: 0,
			size: it.size
		});
	}
	for (const l of lines) {
		l.items.sort((a, b) => a.x - b.x);
		const solid = l.items.filter((i) => !isSpace(i.text));
		if (solid.length) {
			l.left = solid[0].x;
			l.right = Math.max(...solid.map((i) => i.x + i.w));
		}
		l.top = l.baseline - l.size * .85;
		l.bottom = l.baseline + l.size * .25;
	}
	return lines.filter((l) => l.items.some((i) => !isSpace(i.text))).sort((a, b) => a.baseline - b.baseline || a.left - b.left);
}
/** The runs of a line: neighbors with the same look merge; gaps become spaces or tabs. */
function lineRuns(line, regionLeft) {
	const runs = [];
	const tabs = [];
	let prevEnd;
	for (const it of line.items) {
		let text = it.text;
		if (prevEnd !== void 0) {
			const gap = it.x - prevEnd;
			const last = runs[runs.length - 1]?.text ?? "";
			if (gap > it.size * 2.2) {
				text = "	" + text.replace(/^\s+/, "");
				tabs.push(Math.max(0, it.x - regionLeft));
			} else if (gap > it.size * .18 && !/\s$/.test(last) && !/^\s/.test(text)) text = " " + text;
		}
		prevEnd = it.x + it.w;
		const look = {
			font: it.font.family,
			size: round1(it.size),
			bold: it.font.bold || void 0,
			italic: it.font.italic || void 0,
			color: it.color
		};
		const prev = runs[runs.length - 1];
		if (prev && prev.font === look.font && prev.size === look.size && prev.bold === look.bold && prev.italic === look.italic && prev.color === look.color) prev.text += text;
		else runs.push({
			text,
			...look
		});
	}
	if (runs.length) runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\s+$/, "");
	if (runs.length) runs[0].text = runs[0].text.replace(/^\s+/, "");
	return {
		runs: runs.filter((r) => r.text !== ""),
		tabs
	};
}
const round1 = (n) => Math.round(n * 2) / 2;
const lineText = (l) => l.items.map((i) => i.text).join("").trim();
const LIST_MARK = /^(?:[•●○■□▪▫◦‣∙·\-–—*➢➤►▶✓✔]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|\(?[ivxlcIVXLC]{1,5}[.)])$/;
function paragraphs(lines, region, bodySize) {
	const blocks = [];
	let headings = 0, lists = 0;
	const width = region.right - region.left;
	const groups = [];
	const listInfo = (l) => {
		const first = l.items.find((i) => !isSpace(i.text));
		if (!first) return void 0;
		const token = first.text.trim().split(/\s+/)[0];
		if (!LIST_MARK.test(token)) return void 0;
		const rest = first.text.trim().slice(token.length);
		const next = l.items.find((i) => i.x > first.x + .5 && !isSpace(i.text));
		const textX = rest.trim() ? first.x + first.w * (first.text.indexOf(rest.trim()) / Math.max(1, first.text.length)) : next ? next.x : void 0;
		if (textX === void 0 || textX - first.x > bodySize * 4) return void 0;
		return {
			markerX: first.x,
			textX
		};
	};
	for (const l of lines) {
		const prev = groups[groups.length - 1];
		const last = prev?.lines[prev.lines.length - 1];
		const list = listInfo(l);
		let join = false;
		if (prev && last && !list) {
			const step = l.baseline - last.baseline;
			const sameSize = Math.abs(l.size - last.size) < .8;
			const lastBold = last.items.every((i) => i.font.bold || isSpace(i.text));
			const thisBold = l.items.every((i) => i.font.bold || isSpace(i.text));
			const lastFull = last.right > region.right - Math.max(l.size * 3, width * .12);
			const centeredPair = Math.abs((last.left + last.right) / 2 - (region.left + region.right) / 2) < l.size && Math.abs((l.left + l.right) / 2 - (region.left + region.right) / 2) < l.size && last.left > region.left + l.size * 2 && last.right - last.left > width * .6;
			const hangingContinues = prev.list ? Math.abs(l.left - prev.list.textX) < l.size * .8 : true;
			const indentOk = prev.lines.length === 1 ? l.left <= last.left + l.size * .5 : Math.abs(l.left - last.left) < l.size * .8;
			join = sameSize && lastBold === thisBold && step > 0 && step < l.size * 1.75 && (lastFull || centeredPair) && hangingContinues && (prev.list ? true : indentOk || centeredPair);
		}
		if (join) prev.lines.push(l);
		else groups.push({
			lines: [l],
			list
		});
	}
	let prevBottom;
	for (const g of groups) {
		const first = g.lines[0];
		const size = Math.max(...g.lines.map((l) => l.size));
		const lefts = g.lines.map((l) => l.left);
		const minLeft = Math.min(...lefts);
		const rest = g.lines.length > 1 ? Math.min(...lefts.slice(1)) : minLeft;
		const runs = [];
		const tabs = [];
		g.lines.forEach((l, i) => {
			const r = lineRuns(l, region.left);
			tabs.push(...r.tabs);
			if (i > 0 && runs.length && r.runs.length) {
				const tail = runs[runs.length - 1];
				if (/[a-záéíóúñü]-$/i.test(tail.text) && /^[a-záéíóúñü]/.test(r.runs[0].text)) tail.text = tail.text.slice(0, -1);
				else tail.text += " ";
			}
			for (const run of r.runs) {
				const prevRun = runs[runs.length - 1];
				if (prevRun && prevRun.font === run.font && prevRun.size === run.size && prevRun.bold === run.bold && prevRun.italic === run.italic && prevRun.color === run.color) prevRun.text += run.text;
				else runs.push(run);
			}
		});
		if (!runs.length) continue;
		const text = g.lines.map(lineText).join(" ");
		const allBold = g.lines.every((l) => l.items.every((i) => i.font.bold || isSpace(i.text)));
		const center = (region.left + region.right) / 2;
		const mids = g.lines.map((l) => (l.left + l.right) / 2);
		let align = "left";
		if (mids.every((m) => Math.abs(m - center) < size * 1.2) && minLeft > region.left + size * 2) align = "center";
		else if (g.lines.every((l) => l.right > region.right - size * .8) && minLeft > region.left + width * .3) align = "right";
		else if (g.lines.length > 2 && g.lines.slice(0, -1).every((l) => Math.abs(l.right - Math.max(...g.lines.map((x) => x.right))) < size * .6)) align = "both";
		const p = {
			type: "paragraph",
			runs,
			top: first.top,
			bottom: g.lines[g.lines.length - 1].bottom,
			size
		};
		if (align !== "left") p.align = align;
		if (align !== "center" && align !== "right") {
			if (g.list) {
				p.indentLeft = Math.max(0, g.list.textX - region.left);
				p.indentFirstLine = -(g.list.textX - g.list.markerX);
				const mark = runs[0];
				const m = /^(\S+)\s*/.exec(mark.text);
				if (m) mark.text = `${m[1]}\t${mark.text.slice(m[0].length)}`;
				p.tabs = [p.indentLeft];
				p.style = "ListParagraph";
				lists++;
			} else {
				const left = (g.lines.length > 1 ? rest : minLeft) - region.left;
				if (left > 2) p.indentLeft = round1(left);
				if (g.lines.length > 1 && first.left - rest > 2) p.indentFirstLine = round1(first.left - rest);
			}
		}
		if (tabs.length && !p.tabs) p.tabs = [...new Set(tabs.map(round1))].sort((a, b) => a - b);
		if (!g.list && g.lines.length <= 3 && text.length < 160) {
			if (size >= bodySize * 1.55) p.style = "Heading1";
			else if (size >= bodySize * 1.25) p.style = "Heading2";
			else if (allBold && size >= bodySize * 1.08 && g.lines.length === 1) p.style = "Heading3";
			if (p.style?.startsWith("Heading")) {
				headings++;
				for (const r of runs) r.bold = r.bold ?? false;
			}
		}
		if (prevBottom !== void 0) p.spaceBefore = Math.max(0, round1(first.top - prevBottom - size * .2));
		if (g.lines.length > 1) {
			const steps = g.lines.slice(1).map((l, i) => l.baseline - g.lines[i].baseline);
			const avg = steps.reduce((a, b) => a + b, 0) / steps.length;
			p.lineSpacing = Math.min(3, Math.max(.8, Math.round(avg / (size * 1.17) * 20) / 20));
		}
		prevBottom = p.bottom;
		blocks.push(p);
	}
	return {
		blocks,
		headings,
		lists
	};
}
function cluster(values, tol) {
	const sorted = [...values].sort((a, b) => a - b);
	const out = [];
	for (const v of sorted) {
		const last = out[out.length - 1];
		if (last && v - last[last.length - 1] <= tol) last.push(v);
		else out.push([v]);
	}
	return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}
/** Groups rules that touch into grids: each grid with at least two columns or two rows is a table. */
function findGrids(h, v) {
	const tol = 2.5;
	const segs = [...h.map((s) => ({
		s,
		kind: "h"
	})), ...v.map((s) => ({
		s,
		kind: "v"
	}))];
	const parent = segs.map((_, i) => i);
	const find = (i) => parent[i] === i ? i : parent[i] = find(parent[i]);
	const touches = (a, b) => a.x1 - tol <= b.x2 && b.x1 - tol <= a.x2 && a.y1 - tol <= b.y2 && b.y1 - tol <= a.y2;
	for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) if (touches(segs[i].s, segs[j].s)) parent[find(i)] = find(j);
	const groups = /* @__PURE__ */ new Map();
	segs.forEach((s, i) => {
		const r = find(i);
		groups.set(r, [...groups.get(r) ?? [], s]);
	});
	const grids = [];
	for (const g of groups.values()) {
		const gh = g.filter((x) => x.kind === "h").map((x) => x.s), gv = g.filter((x) => x.kind === "v").map((x) => x.s);
		if (gh.length < 2 || gv.length < 2) continue;
		const xs = cluster(gv.map((s) => s.x1), tol), ys = cluster(gh.map((s) => s.y1), tol);
		if (xs.length < 2 || ys.length < 2 || xs.length < 3 && ys.length < 3) continue;
		const box = {
			x0: Math.min(...gh.map((s) => s.x1)),
			x1: Math.max(...gh.map((s) => s.x2)),
			y0: Math.min(...gv.map((s) => s.y1)),
			y1: Math.max(...gv.map((s) => s.y2))
		};
		if (box.x1 - box.x0 < 20 || box.y1 - box.y0 < 8) continue;
		grids.push({
			xs,
			ys,
			h: gh,
			v: gv,
			box
		});
	}
	return grids;
}
/** Is there a rule along this stretch? Covered for at least 60 % of it. */
function ruled(segs, vertical, at, from, to) {
	const tol = 2.5;
	let covered = 0;
	for (const s of segs) {
		const pos = vertical ? s.x1 : s.y1;
		if (Math.abs(pos - at) > tol) continue;
		const a = vertical ? s.y1 : s.x1, b = vertical ? s.y2 : s.x2;
		covered += Math.max(0, Math.min(b, to) - Math.max(a, from));
	}
	return covered >= (to - from) * .6;
}
/**
* Rows with no rule between them: when two or more columns have text on the same lines inside one
* band, each line is its own row (figures in a statement). A cell whose text wraps keeps its band.
*/
function splitRows(grid, items) {
	const { xs, ys } = grid;
	const out = [ys[0]];
	for (let r = 0; r < ys.length - 1; r++) {
		const y0 = ys[r], y1 = ys[r + 1];
		const band = items.filter((it) => !isSpace(it.text) && it.x + it.w / 2 > xs[0] && it.x + it.w / 2 < xs[xs.length - 1] && it.y - it.size * .3 > y0 && it.y - it.size * .3 < y1);
		const baselines = xs.slice(0, -1).map((x, c) => band.filter((it) => it.x + it.w / 2 > x && it.x + it.w / 2 < xs[c + 1])).map((col) => cluster(col.map((it) => it.y), 2));
		const shared = cluster(band.map((it) => it.y), 2).filter((b) => baselines.filter((bs) => bs.some((x) => Math.abs(x - b) < 2)).length >= 2);
		const multi = baselines.filter((bs) => bs.length >= 2).length;
		if (shared.length >= 2 && multi >= 2) {
			const size = Math.max(...band.map((it) => it.size));
			const lines = cluster(band.map((it) => it.y), 2);
			for (let k = 1; k < lines.length; k++) {
				const cut = (lines[k - 1] + .3 * size + lines[k] - .9 * size) / 2;
				if (cut > y0 + 1 && cut < y1 - 1) out.push(cut);
			}
		}
		out.push(y1);
	}
	return out;
}
function buildTable(grid, page, bodySize, marginLeft) {
	const xs = grid.xs;
	const ys = splitRows(grid, page.items);
	const rows = ys.length - 1, cols = xs.length - 1;
	const used = /* @__PURE__ */ new Set();
	const usedPics = /* @__PURE__ */ new Set();
	let count = 0;
	const owner = Array.from({ length: rows }, () => Array.from({ length: cols }, () => [-1, -1]));
	for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
		if (owner[r][c][0] !== -1) continue;
		let span = 1;
		const crosses = (x0, x1, y0, y1) => page.items.some((it) => !isSpace(it.text) && it.x < x1 - 1 && it.x + it.w > x0 + 1 && it.y - it.size * .3 > y0 && it.y - it.size * .3 < y1);
		while (c + span < cols && !ruled(grid.v, true, xs[c + span], ys[r], ys[r + 1]) && crosses(xs[c + span] - 2, xs[c + span] + 2, ys[r], ys[r + 1])) span++;
		let down = 1;
		const original = (y) => grid.ys.some((g) => Math.abs(g - y) < .5);
		while (r + down < rows && original(ys[r + down]) && !ruled(grid.h, false, ys[r + down], xs[c], xs[c + span]) && crosses(xs[c], xs[c + span], ys[r + down] - 2, ys[r + down] + 2)) down++;
		for (let rr = r; rr < r + down; rr++) for (let cc = c; cc < c + span; cc++) owner[rr][cc] = [r, c];
	}
	const tableRows = [];
	for (let r = 0; r < rows; r++) {
		const cells = [];
		for (let c = 0; c < cols;) {
			const [or, oc] = owner[r][c];
			let span = 1;
			while (c + span < cols && owner[r][c + span][0] === or && owner[r][c + span][1] === oc) span++;
			let bottomRow = or;
			while (bottomRow + 1 < rows && owner[bottomRow + 1][oc][0] === or && owner[bottomRow + 1][oc][1] === oc) bottomRow++;
			const cell = {
				blocks: [],
				span: span > 1 ? span : void 0
			};
			{
				const x0 = xs[c], x1 = xs[c + span], y0 = ys[r], y1 = ys[r + 1];
				cell.borders = {
					top: ruled(grid.h, false, y0, x0, x1),
					bottom: ruled(grid.h, false, y1, x0, x1),
					left: ruled(grid.v, true, x0, y0, y1),
					right: ruled(grid.v, true, x1, y0, y1)
				};
			}
			if (bottomRow > or) cell.vMerge = r === or ? "start" : "continue";
			if (r === or) {
				const x0 = xs[oc], x1 = xs[c + span], y0 = ys[or], y1 = ys[bottomRow + 1];
				const inside = page.items.filter((it) => {
					const cx = it.x + it.w / 2, cy = it.y - it.size * .3;
					return cx > x0 && cx < x1 && cy > y0 && cy < y1;
				});
				inside.forEach((it) => used.add(it));
				const region = {
					left: x0 + 3,
					right: x1 - 3
				};
				const built = paragraphs(buildLines(inside), region, bodySize);
				count += built.blocks.length;
				const pics = page.pics.filter((p) => p.x + p.w / 2 > x0 && p.x + p.w / 2 < x1 && p.y + p.h / 2 > y0 && p.y + p.h / 2 < y1);
				pics.forEach((p) => usedPics.add(p));
				cell.blocks = [...built.blocks.map(({ top, bottom: _b, size: _s, ...p }) => ({
					top,
					block: {
						...p,
						style: p.style?.startsWith("Heading") ? void 0 : p.style
					}
				})), ...pics.map((p) => ({
					top: p.y,
					block: {
						type: "image",
						data: p.data,
						format: p.format,
						width: Math.min(p.w, x1 - x0 - 6),
						height: p.h * (Math.min(p.w, x1 - x0 - 6) / p.w)
					}
				}))].sort((a, b) => a.top - b.top).map((x) => x.block);
				const shade = page.fills.find((f) => f.x <= x0 + 2 && f.x + f.w >= x1 - 2 && f.y <= y0 + 2 && f.y + f.h >= y1 - 2);
				if (shade) cell.fill = shade.color.toUpperCase();
			}
			cells.push(cell);
			c += span;
		}
		tableRows.push({
			cells,
			height: ys[r + 1] - ys[r]
		});
	}
	return {
		table: {
			type: "table",
			columns: xs.slice(1).map((x, i) => x - xs[i]),
			rows: tableRows,
			indentLeft: Math.max(0, xs[0] - marginLeft) || void 0
		},
		used,
		usedPics,
		paragraphs: count
	};
}
/** Pieces of a line separated by gaps wider than a word space: the cells of a table without rules. */
function lineCells(l) {
	const cells = [];
	for (const it of l.items) {
		if (isSpace(it.text)) {
			cells[cells.length - 1]?.items.push(it);
			continue;
		}
		const last = cells[cells.length - 1];
		if (last && it.x - last.x1 < it.size * .6) {
			last.items.push(it);
			last.x1 = Math.max(last.x1, it.x + it.w);
		} else cells.push({
			x0: it.x,
			x1: it.x + it.w,
			items: [it]
		});
	}
	return cells;
}
/**
* Tables drawn without rules: runs of at least three lines that split into three or more cells,
* whose cells line up in columns (no ink crosses a column gap).
*/
function ruleless(lines, marginLeft) {
	const out = [];
	const cellsOf = new Map(lines.map((l) => [l, lineCells(l)]));
	let i = 0;
	while (i < lines.length) {
		if (cellsOf.get(lines[i]).length < 3) {
			i++;
			continue;
		}
		let j = i + 1;
		while (j < lines.length) {
			const a = lines[j - 1], b = lines[j];
			if (b.baseline - a.baseline > Math.max(a.size, b.size) * 2.6 || cellsOf.get(b).length < 2) break;
			j++;
		}
		const run = lines.slice(i, j);
		const wide = run.filter((l) => cellsOf.get(l).length >= 3).length;
		if (run.length >= 3 && wide >= 3) {
			const spans = run.flatMap((l) => cellsOf.get(l).map((c) => [c.x0, c.x1])).sort((a, b) => a[0] - b[0]);
			const cols = [];
			for (const sp of spans) {
				const last = cols[cols.length - 1];
				if (last && sp[0] < last[1] + 1) last[1] = Math.max(last[1], sp[1]);
				else cols.push([...sp]);
			}
			const fits = run.every((l) => cellsOf.get(l).length >= Math.min(3, cols.length) || cellsOf.get(l).length >= cols.length / 3);
			if (cols.length >= 3 && fits) {
				const bounds = cols.map((c, k) => k === 0 ? c[0] - 2 : (cols[k - 1][1] + c[0]) / 2);
				bounds.push(cols[cols.length - 1][1] + 2);
				const columns = bounds.slice(1).map((b, k) => Math.max(12, b - bounds[k]) + 7.2);
				const spread = (v) => v.length ? Math.max(...v) - Math.min(...v) : 0;
				const align = cols.map((_, k) => {
					const cs = run.flatMap((l) => cellsOf.get(l).filter((c) => c.x0 >= bounds[k] && c.x1 <= bounds[k + 1]));
					const l = spread(cs.map((c) => c.x0)), r = spread(cs.map((c) => c.x1)), m = spread(cs.map((c) => (c.x0 + c.x1) / 2));
					return r < l - 1 && r <= m ? "right" : m < l - 1 ? "center" : void 0;
				});
				const rows = run.map((l, r) => {
					const step = r + 1 < run.length ? run[r + 1].baseline - l.baseline : r > 0 ? l.baseline - run[r - 1].baseline : void 0;
					return {
						cells: cols.map((_, k) => {
							const its = cellsOf.get(l).filter((c) => (c.x0 + c.x1) / 2 >= bounds[k] && (c.x0 + c.x1) / 2 < bounds[k + 1]).flatMap((c) => c.items);
							if (!its.length) return {
								blocks: [{
									type: "paragraph",
									runs: []
								}],
								borders: {
									top: false,
									right: false,
									bottom: false,
									left: false
								}
							};
							const sub = {
								...l,
								items: its,
								left: its[0].x,
								right: Math.max(...its.map((x) => x.x + x.w))
							};
							return {
								blocks: [{
									type: "paragraph",
									runs: lineRuns(sub, sub.left).runs.map((r) => ({
										...r,
										text: r.text.replace(/\t/g, " ")
									})),
									align: align[k]
								}],
								borders: {
									top: false,
									right: false,
									bottom: false,
									left: false
								}
							};
						}),
						height: step ? round1(step) : void 0
					};
				});
				out.push({
					table: {
						type: "table",
						columns,
						rows,
						indentLeft: Math.max(0, bounds[0] - 3.6 - marginLeft) || void 0,
						borders: false
					},
					top: run[0].top,
					bottom: run[run.length - 1].bottom,
					lines: run
				});
				i = j;
				continue;
			}
		}
		i++;
	}
	return out;
}
/**
* Two columns of text: a run of lines that a common vertical gap (the gutter) splits, with text
* filling both sides. Lines on one side only (a paragraph's short last line) belong to the run too;
* a line that crosses the gutter (a title over both columns) ends it. A two-column list of labels and
* values is not columns: there the left side is short, so each side must fill most of its width.
*/
function findColumns(lines, region) {
	const width = region.right - region.left;
	if (lines.length < 6) return [];
	const cellsOf = new Map(lines.map((l) => [l, lineCells(l)]));
	let best = {
		x: 0,
		split: 0
	};
	for (let x = region.left + width * .3; x <= region.left + width * .7; x += 1) {
		let split = 0;
		for (const l of lines) {
			const cs = cellsOf.get(l);
			if (cs.findIndex((c, k) => k > 0 && cs[k - 1].x1 < x - 4 && c.x0 > x + 4) > 0) split++;
		}
		if (split > best.split) best = {
			x,
			split
		};
	}
	if (best.split < 3) return [];
	const x = best.x;
	const crosses = (l) => cellsOf.get(l).some((c) => c.x0 < x - 2 && c.x1 > x + 2);
	const out = [];
	let i = 0;
	while (i < lines.length) {
		if (crosses(lines[i])) {
			i++;
			continue;
		}
		let j = i;
		while (j < lines.length && !crosses(lines[j])) j++;
		const run = lines.slice(i, j);
		i = j;
		const left = run.flatMap((l) => l.items.filter((it) => !isSpace(it.text) && it.x + it.w / 2 < x));
		const right = run.flatMap((l) => l.items.filter((it) => !isSpace(it.text) && it.x + it.w / 2 >= x));
		const leftLines = run.filter((l) => l.items.some((it) => left.includes(it)));
		const rightLines = run.filter((l) => l.items.some((it) => right.includes(it)));
		if (leftLines.length < 4 || rightLines.length < 4) continue;
		const gL = Math.max(...left.map((it) => it.x + it.w)), gR = Math.min(...right.map((it) => it.x));
		if (gR - gL < 6) continue;
		const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
		const leftWidth = median(leftLines.map((l) => Math.max(...l.items.filter((it) => left.includes(it)).map((it) => it.x + it.w)) - region.left));
		const rightWidth = median(rightLines.map((l) => Math.max(...l.items.filter((it) => right.includes(it)).map((it) => it.x + it.w)) - gR));
		if (leftWidth < (gL - region.left) * .7 || rightWidth < (region.right - gR) * .6) continue;
		out.push({
			lines: run,
			gutter: [gL, gR]
		});
	}
	return out;
}
/** A line's items on one side of x, as a line of their own. */
function side(l, x, leftSide) {
	const items = l.items.filter((it) => it.x + it.w / 2 < x === leftSide);
	const solid = items.filter((it) => !isSpace(it.text));
	if (!solid.length) return void 0;
	return {
		...l,
		items,
		left: solid[0].x,
		right: Math.max(...solid.map((it) => it.x + it.w))
	};
}
/** Vertical space between blocks, measured on the page, as the page layout below does. */
function spaceOut(blocks, top, bodySize) {
	let prev = top;
	return blocks.map(({ top: t, bottom, size, ...p }) => {
		const out = {
			...p,
			spaceBefore: Math.max(0, round1(t - prev - (size ?? bodySize) * .2))
		};
		prev = Math.max(prev, bottom);
		return out;
	});
}
/** @internal Opens the PDF with pdf.js and reads the pages asked for; shared by PDF → Word and PDF → Excel. */
async function readDocument(bytes, opts = {}) {
	ensurePromiseWithResolvers();
	const pdfjs = await openPdfJs();
	const task = pdfjs.getDocument({
		data: new Uint8Array(bytes),
		verbosity: 0,
		fontExtraProperties: true,
		maxImageSize: 4e7,
		isOffscreenCanvasSupported: false,
		isImageDecoderSupported: false,
		...opts.wasmUrl ? { wasmUrl: opts.wasmUrl } : {}
	});
	let doc;
	try {
		doc = await task.promise;
	} catch (err) {
		await task.destroy();
		if (err?.name === "PasswordException") throw new HilvanaError("PASSWORD_REQUIRED");
		throw new HilvanaError("INVALID_PDF", { reason: String(err?.message ?? err).slice(0, 200) });
	}
	try {
		const numbers = typeof opts.pages === "string" ? parsePageRange(opts.pages, doc.numPages).map((i) => i + 1) : (opts.pages?.length ? opts.pages : Array.from({ length: doc.numPages }, (_, i) => i + 1)).filter((n) => n >= 1 && n <= doc.numPages);
		const pages = [];
		const unreadable = [];
		for (const n of numbers) {
			let page;
			try {
				page = await doc.getPage(n);
				pages.push(await readPage$1(pdfjs, page));
			} catch {
				unreadable.push(n);
				const [x0 = 0, y0 = 0, x1 = 612, y1 = 792] = page?.view ?? [];
				pages.push({
					width: Math.abs(x1 - x0) || 612,
					height: Math.abs(y1 - y0) || 792,
					items: [],
					h: [],
					v: [],
					pics: [],
					fills: []
				});
			} finally {
				page?.cleanup();
			}
		}
		if (numbers.length && unreadable.length === numbers.length) throw new HilvanaError("INVALID_PDF", { reason: "no page could be read" });
		pages.forEach((p, index) => {
			if (!opts.recognizedPages?.includes(numbers[index]) || !p.items.length) return;
			const sizes = p.items.map((i) => i.size).sort((a, b) => a - b);
			const median = sizes[Math.floor(sizes.length / 2)];
			for (const it of p.items) if (Math.abs(it.size - median) <= median * .15) it.size = median;
		});
		const bySize = /* @__PURE__ */ new Map();
		for (const p of pages) for (const it of p.items) bySize.set(round1(it.size), (bySize.get(round1(it.size)) ?? 0) + it.text.length);
		const bodySize = [...bySize.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11;
		const byFont = /* @__PURE__ */ new Map();
		for (const p of pages) for (const it of p.items) byFont.set(it.font.family, (byFont.get(it.font.family) ?? 0) + it.text.length);
		const bodyFont = [...byFont.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Calibri";
		const edges = pages.flatMap((p) => [...p.items.filter((i) => !isSpace(i.text)).map((i) => ({
			l: i.x,
			r: i.x + i.w,
			t: i.y - i.size,
			b: i.y + i.size * .3,
			W: p.width,
			H: p.height
		})), ...p.pics.map((i) => ({
			l: i.x,
			r: i.x + i.w,
			t: i.y,
			b: i.y + i.h,
			W: p.width,
			H: p.height
		}))]);
		const clamp = (v) => Math.min(108, Math.max(18, v));
		return {
			pages,
			numbers,
			unreadable,
			bodySize,
			bodyFont,
			margins: edges.length ? {
				left: clamp(Math.min(...edges.map((e) => e.l)) - 2),
				right: clamp(Math.min(...edges.map((e) => e.W - e.r)) - 2),
				top: clamp(Math.min(...edges.map((e) => e.t)) - 2),
				bottom: clamp(Math.min(...edges.map((e) => e.H - e.b)) - 2)
			} : {
				left: 72,
				right: 72,
				top: 72,
				bottom: 72
			}
		};
	} finally {
		await task.destroy();
	}
}
async function pdfToWord(bytes, opts = {}) {
	const { pages, numbers, unreadable, bodySize, bodyFont, margins } = await readDocument(bytes, opts);
	{
		const first = pages[0] ?? {
			width: 612,
			height: 792
		};
		const report = {
			pages: pages.length,
			paragraphs: 0,
			headings: 0,
			listItems: 0,
			tables: 0,
			images: 0,
			columns: 0,
			scannedPages: [],
			unreadablePages: unreadable
		};
		const blocks = [];
		pages.forEach((page, index) => {
			const region = {
				left: margins.left,
				right: page.width - margins.right
			};
			const placed = [];
			const usedItems = /* @__PURE__ */ new Set();
			const usedPics = /* @__PURE__ */ new Set();
			for (const grid of findGrids(page.h, page.v)) {
				const t = buildTable(grid, page, bodySize, margins.left);
				if (t.table.rows.length * t.table.columns.length < 2 || t.used.size === 0 && t.usedPics.size === 0 && t.table.rows.length * t.table.columns.length < 4) continue;
				t.used.forEach((i) => usedItems.add(i));
				t.usedPics.forEach((p) => usedPics.add(p));
				placed.push({
					top: grid.box.y0,
					bottom: grid.box.y1,
					block: t.table
				});
				report.tables++;
				report.paragraphs += t.paragraphs;
				report.images += t.usedPics.size;
			}
			let freeLines = buildLines(page.items.filter((i) => !usedItems.has(i)));
			for (const t of ruleless(freeLines, margins.left)) {
				placed.push({
					top: t.top,
					bottom: t.bottom,
					block: t.table
				});
				report.tables++;
				report.paragraphs += t.lines.length;
				const gone = new Set(t.lines);
				freeLines = freeLines.filter((l) => !gone.has(l));
			}
			for (const band of findColumns(freeLines, region)) {
				const [gL, gR] = band.gutter;
				const mid = (gL + gR) / 2;
				const leftRegion = {
					left: region.left,
					right: gL
				};
				const rightRegion = {
					left: gR,
					right: region.right
				};
				const lefts = band.lines.map((l) => side(l, mid, true)).filter((l) => !!l);
				const rights = band.lines.map((l) => side(l, mid, false)).filter((l) => !!l);
				const a = paragraphs(lefts, leftRegion, bodySize), b = paragraphs(rights, rightRegion, bodySize);
				const top = Math.min(...band.lines.map((l) => l.top)), bottom = Math.max(...band.lines.map((l) => l.bottom));
				const total = region.right - region.left;
				const w1 = round1(gL - region.left), gap = round1(gR - gL);
				placed.push({
					top,
					bottom,
					block: {
						type: "columns",
						widths: [w1, round1(total - w1 - gap)],
						gaps: [gap],
						columns: [spaceOut(a.blocks, top, bodySize), spaceOut(b.blocks, top, bodySize)]
					}
				});
				report.headings += a.headings + b.headings;
				report.listItems += a.lists + b.lists;
				report.paragraphs += a.blocks.length + b.blocks.length;
				report.columns++;
				const gone = new Set(band.lines);
				freeLines = freeLines.filter((l) => !gone.has(l));
			}
			const built = paragraphs(freeLines, region, bodySize);
			report.headings += built.headings;
			report.listItems += built.lists;
			report.paragraphs += built.blocks.length;
			for (const { top, bottom, size, ...p } of built.blocks) placed.push({
				top,
				bottom,
				size,
				block: p
			});
			const recognized = !!opts.recognizedPages?.includes(numbers[index]) && page.items.some((i) => !isSpace(i.text));
			for (const pic of page.pics) {
				if (usedPics.has(pic)) continue;
				if (recognized && pic.w * pic.h > page.width * page.height * .5) continue;
				const maxW = region.right - region.left;
				const w = Math.min(pic.w, maxW), hgt = pic.h * (w / pic.w);
				const mid = pic.x + pic.w / 2;
				const align = Math.abs(mid - (region.left + region.right) / 2) < 12 && pic.w < maxW - 24 ? "center" : void 0;
				placed.push({
					top: pic.y,
					bottom: pic.y + Math.min(hgt, page.height - margins.top - margins.bottom),
					block: {
						type: "image",
						data: pic.data,
						format: pic.format,
						width: w,
						height: Math.min(hgt, page.height - margins.top - margins.bottom),
						align,
						indentLeft: align ? void 0 : Math.max(0, pic.x - region.left) || void 0
					}
				});
				report.images++;
			}
			const big = page.pics.some((p) => p.w * p.h > page.width * page.height * .5);
			if (!page.items.some((i) => !isSpace(i.text)) && big) report.scannedPages.push(numbers[index]);
			placed.sort((a, b) => a.top - b.top);
			const spaced = [];
			let prevBottom = margins.top;
			for (const pl of placed) {
				const gap = pl.top - prevBottom;
				const b = pl.block;
				if (b.type === "paragraph") b.spaceBefore = Math.max(0, round1(gap - (pl.size ?? bodySize) * .2));
				else if (b.type === "image") b.spaceBefore = Math.max(0, round1(gap));
				else if (b.type === "columns") {
					const f = b.columns[0]?.[0];
					if (f) f.spaceBefore = Math.max(0, round1(gap));
				} else if (gap > 3) spaced.push({
					top: prevBottom,
					block: {
						type: "paragraph",
						runs: [],
						exactLine: round1(gap)
					}
				});
				spaced.push(pl);
				prevBottom = Math.max(prevBottom, pl.bottom ?? pl.top);
			}
			placed.splice(0, placed.length, ...spaced);
			if (index > 0) {
				const head = placed[0]?.block;
				if (head) head.pageBreakBefore = true;
				else placed.push({
					top: 0,
					block: {
						type: "paragraph",
						runs: [],
						pageBreakBefore: true
					}
				});
			}
			blocks.push(...placed.map((p) => p.block));
		});
		return {
			bytes: buildDocx({
				page: {
					width: first.width,
					height: first.height,
					margins
				},
				blocks,
				defaultFont: bodyFont,
				defaultSize: bodySize,
				title: opts.title
			}),
			report
		};
	}
}

// packages/core/dist/xlsx-writer.js
/**
* A small Excel (.xlsx) writer: sheets of text and number cells, bold, wrapped text, number formats,
* merged cells and column widths. Enough for what PDF → Excel rebuilds (toexcel.ts), written by hand
* on fflate like the Word writer, so the browser worker carries no extra library.
*
* Text is always written as text (shared strings), never as a formula: a cell that reads "=SUM(A1)"
* in the PDF stays those characters in the workbook.
*/
/** XML 1.0 allows tab, newline and carriage return among control characters; the rest, and lone surrogates, would break the file. */
function clean$2(s) {
	let out = "";
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		if (c >= 55296 && c <= 56319) {
			const d = s.charCodeAt(i + 1);
			if (d >= 56320 && d <= 57343) {
				out += s[i] + s[i + 1];
				i++;
			}
			continue;
		}
		if (c >= 56320 && c <= 57343 || c === 65534 || c === 65535 || c < 32 && c !== 9 && c !== 10 && c !== 13) continue;
		out += s[i];
	}
	return out;
}
const esc = (s) => clean$2(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Column letters: 0 → A, 25 → Z, 26 → AA. */
function columnName(index) {
	let n = index + 1, out = "";
	while (n > 0) {
		const r = (n - 1) % 26;
		out = String.fromCharCode(65 + r) + out;
		n = Math.floor((n - 1) / 26);
	}
	return out;
}
const ref = (row, col) => `${columnName(col)}${row + 1}`;
/** Excel's limits: 31 characters, none of []:*?/\, not empty, not "History", unique ignoring case. */
function sheetNames(wanted) {
	const taken = /* @__PURE__ */ new Set();
	return wanted.map((w, i) => {
		let base = w.replace(/[[\]:*?/\\]/g, " ").replace(/^'+|'+$/g, "").replace(/\s+/g, " ").trim().slice(0, 31) || `Sheet${i + 1}`;
		if (base.toLowerCase() === "history") base = `${base} 1`;
		let name = base, k = 2;
		while (taken.has(name.toLowerCase())) {
			const tail = ` (${k++})`;
			name = base.slice(0, 31 - tail.length) + tail;
		}
		taken.add(name.toLowerCase());
		return name;
	});
}
const MAX_TEXT = 32767;
/** Formats every spreadsheet app already knows by number (ECMA-376, 18.8.30). */
const BUILTIN_FORMATS = {
	"0": 1,
	"0.00": 2,
	"#,##0": 3,
	"#,##0.00": 4,
	"0%": 9,
	"0.00%": 10
};
function buildXlsx(book) {
	const sheets = book.sheets.length ? book.sheets : [{
		name: "Sheet1",
		rows: []
	}];
	const names = sheetNames(sheets.map((s) => s.name));
	const strings = [];
	const stringIndex = /* @__PURE__ */ new Map();
	const formats = [];
	const styles = [{
		bold: false,
		fmt: 0,
		wrap: false
	}];
	const styleIndex = /* @__PURE__ */ new Map([["0|0||0", 0]]);
	const styleOf = (c, wrap) => {
		let fmt = 0;
		if (typeof c.value === "number" && c.format) {
			const builtin = BUILTIN_FORMATS[c.format];
			const at = formats.indexOf(c.format);
			fmt = builtin ?? 164 + (at >= 0 ? at : formats.push(c.format) - 1);
		}
		const key = `${c.bold ? 1 : 0}|${fmt}|${c.align ?? ""}|${wrap ? 1 : 0}`;
		let i = styleIndex.get(key);
		if (i === void 0) {
			i = styles.push({
				bold: !!c.bold,
				fmt,
				align: c.align,
				wrap
			}) - 1;
			styleIndex.set(key, i);
		}
		return i;
	};
	const files = {};
	sheets.forEach((sheet, si) => {
		const rowsXml = [];
		const width = [];
		sheet.rows.forEach((row, r) => {
			const cells = [];
			row.forEach((c, col) => {
				if (!c || c.value === "") return;
				if (typeof c.value === "number") {
					if (!Number.isFinite(c.value)) return;
					width[col] = Math.max(width[col] ?? 0, String(c.value).length + 2);
					cells.push(`<c r="${ref(r, col)}" s="${styleOf(c, false)}"><v>${c.value}</v></c>`);
					return;
				}
				const text = clean$2(String(c.value)).slice(0, MAX_TEXT);
				const wrap = text.includes("\n");
				let idx = stringIndex.get(text);
				if (idx === void 0) {
					idx = strings.push(text) - 1;
					stringIndex.set(text, idx);
				}
				const longest = Math.max(...text.split("\n").map((l) => l.length));
				width[col] = Math.max(width[col] ?? 0, longest + 1);
				const s = styleOf(c, wrap);
				cells.push(`<c r="${ref(r, col)}"${s ? ` s="${s}"` : ""} t="s"><v>${idx}</v></c>`);
			});
			if (cells.length) rowsXml.push(`<row r="${r + 1}">${cells.join("")}</row>`);
		});
		const cols = (sheet.widths ?? width).map((w, i) => w ? `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(8, w)).toFixed(1)}" customWidth="1"/>` : "").join("");
		const merges = (sheet.merges ?? []).filter((m) => m.rows > 1 || m.cols > 1);
		files[`xl/worksheets/sheet${si + 1}.xml`] = strToU8("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\">" + (cols ? `<cols>${cols}</cols>` : "") + `<sheetData>${rowsXml.join("")}</sheetData>` + (merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${ref(m.row, m.col)}:${ref(m.row + m.rows - 1, m.col + m.cols - 1)}"/>`).join("")}</mergeCells>` : "") + "<pageMargins left=\"0.7\" right=\"0.7\" top=\"0.75\" bottom=\"0.75\" header=\"0.3\" footer=\"0.3\"/></worksheet>");
	});
	files["xl/sharedStrings.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">` + strings.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join("") + "</sst>");
	files["xl/styles.xml"] = strToU8("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">" + (formats.length ? `<numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join("")}</numFmts>` : "") + `<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${styles.length}">${styles.map((s) => {
		const attrs = `numFmtId="${s.fmt}" fontId="${s.bold ? 1 : 0}" fillId="0" borderId="0" xfId="0"${s.fmt ? " applyNumberFormat=\"1\"" : ""}${s.bold ? " applyFont=\"1\"" : ""}`;
		const align = s.align || s.wrap ? `<alignment${s.align ? ` horizontal="${s.align}"` : ""}${s.wrap ? " wrapText=\"1\" vertical=\"top\"" : ""}/>` : "";
		return align ? `<xf ${attrs} applyAlignment="1">${align}</xf>` : `<xf ${attrs}/>`;
	}).join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
	files["xl/workbook.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`);
	files["xl/_rels/workbook.xml.rels"] = strToU8("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" + names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") + `<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${names.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`);
	files["_rels/.rels"] = strToU8("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/></Relationships>");
	files["docProps/core.xml"] = strToU8("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\">" + (book.title ? `<dc:title>${esc(book.title)}</dc:title>` : "") + "<dc:creator>Hilvana</dc:creator></cp:coreProperties>");
	files["[Content_Types].xml"] = strToU8("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>" + names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") + "<Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/><Override PartName=\"/xl/sharedStrings.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/></Types>");
	return zipSync(files, { level: 6 });
}

// packages/core/dist/toexcel.js
const CURRENCY_BEFORE = /^(US\$|COP\s?\$|MX\$|R\$|S\/\.?|[$€£¥₡₲]|COP|USD|EUR|MXN|PEN|CLP|ARS)\s?/i;
const CURRENCY_AFTER = /\s?([$€£]|COP|USD|EUR|MXN|PEN|CLP|ARS)$/i;
/** The parts of something that looks like a figure ("$ (1.234,56)", "-12 %", "3,5"), or undefined. */
function figureParts(raw) {
	let s = raw.trim().replace(/[   ]/g, " ");
	if (!s || s.length > 40 || !/\d/.test(s)) return void 0;
	let negative = false, parens = false, percent = false;
	let currency;
	const sign = () => {
		const m = /^[-−–]\s?/.exec(s);
		if (m) {
			negative = !negative;
			s = s.slice(m[0].length);
		} else if (/^\+\s?/.test(s)) s = s.replace(/^\+\s?/, "");
	};
	sign();
	if (/^\(.*\)$/.test(s)) {
		negative = !negative;
		parens = true;
		s = s.slice(1, -1).trim();
	}
	let m = CURRENCY_BEFORE.exec(s);
	if (m) {
		currency = {
			symbol: m[1],
			after: false
		};
		s = s.slice(m[0].length);
		sign();
	}
	if (/^\(.*\)$/.test(s)) {
		negative = !negative;
		parens = true;
		s = s.slice(1, -1).trim();
	}
	if (/\s?%$/.test(s)) {
		percent = true;
		s = s.replace(/\s?%$/, "");
	}
	m = CURRENCY_AFTER.exec(s);
	if (m && !currency) {
		currency = {
			symbol: m[1],
			after: true
		};
		s = s.slice(0, -m[0].length);
	}
	if (/[-−]$/.test(s)) {
		negative = !negative;
		s = s.slice(0, -1);
	}
	if (!/^\d[\d., ']*$/.test(s) || !/\d$/.test(s) || /[., ']{2}/.test(s)) return void 0;
	return {
		digits: s,
		negative,
		parens,
		percent,
		currency
	};
}
/** Which mark a figure's digits say is the decimal one, if they say. */
function decimalVote(digits) {
	const commas = (digits.match(/,/g) ?? []).length, dots = (digits.match(/\./g) ?? []).length;
	if (commas && dots) return digits.lastIndexOf(",") > digits.lastIndexOf(".") ? "," : ".";
	const mark = commas ? "," : dots ? "." : void 0;
	if (!mark) return void 0;
	if (commas + dots > 1) return mark === "," ? "." : ",";
	return digits.length - digits.indexOf(mark) - 1 === 3 ? void 0 : mark;
}
/** The value of a figure and the Excel format that shows it the same way, or undefined for text. */
function parseFigure(raw, decimal) {
	const f = figureParts(raw);
	if (!f) return void 0;
	const group = decimal === "," ? /[. ']/ : decimal === "." ? /[, ']/ : /[ ']/;
	let int = f.digits, frac = "";
	if (decimal && int.includes(decimal)) {
		const at = int.lastIndexOf(decimal);
		frac = int.slice(at + 1);
		int = int.slice(0, at);
		if (!/^\d+$/.test(frac) || int.includes(decimal) || int === "") return void 0;
	}
	const groups = int.split(group);
	if (/[.,]/.test(groups.join(""))) return void 0;
	const seps = int.replace(/\d/g, "");
	if (groups.length > 1 && (new Set(seps).size > 1 || !/^\d{1,3}$/.test(groups[0]) || groups.slice(1).some((g) => !/^\d{3}$/.test(g)))) return void 0;
	const whole = groups.join("");
	if (whole.length > 1 && whole.startsWith("0") && groups.length === 1 && !frac) return void 0;
	if (whole.length + frac.length > 15) return void 0;
	let value = Number(`${whole}.${frac || "0"}`);
	if (!Number.isFinite(value)) return void 0;
	if (f.negative) value = -value;
	let format = (groups.length > 1 ? "#,##0" : "0") + (frac ? "." + "0".repeat(frac.length) : "");
	if (f.percent) {
		value = Number((value / 100).toPrecision(15));
		format += "%";
	}
	if (f.currency) format = f.currency.after ? `${format} "${f.currency.symbol}"` : `"${f.currency.symbol}"${/^[A-Z]/i.test(f.currency.symbol) ? " " : ""}${format}`;
	if (f.parens) format = `${format};(${format})`;
	return {
		value,
		format: format === "0" ? "0" : format
	};
}
const paragraphText = (p) => p.runs.map((r) => r.text).join("").replace(/\t/g, " ");
function cellOf(blocks) {
	const paras = blocks.filter((b) => b.type === "paragraph");
	const text = paras.map(paragraphText).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
	if (!text) return void 0;
	const runs = paras.flatMap((p) => p.runs).filter((r) => r.text.trim());
	const align = paras.find((p) => p.align)?.align;
	return {
		text,
		bold: runs.length > 0 && runs.every((r) => r.bold),
		align: align === "center" || align === "right" ? align : void 0
	};
}
/** A Word table as a grid of cells, with its merged cells. */
function tableRows(t) {
	const starts = t.rows.map((row) => {
		let c = 0;
		return row.cells.map((cell) => {
			const at = c;
			c += cell.span ?? 1;
			return at;
		});
	});
	const rows = t.rows.map(() => []);
	const merges = [];
	t.rows.forEach((row, r) => row.cells.forEach((cell, k) => {
		if (cell.vMerge === "continue") return;
		const col = starts[r][k];
		const cols = cell.span ?? 1;
		let down = 1;
		if (cell.vMerge === "start") while (r + down < t.rows.length) {
			const below = t.rows[r + down].cells.findIndex((_, j) => starts[r + down][j] === col);
			if (below < 0 || t.rows[r + down].cells[below].vMerge !== "continue") break;
			down++;
		}
		rows[r][col] = cellOf(cell.blocks);
		if (cols > 1 || down > 1) merges.push({
			row: r,
			col,
			rows: down,
			cols
		});
	}));
	const width = Math.max(0, ...starts.map((s, r) => s.length ? s[s.length - 1] + (t.rows[r].cells[s.length - 1].span ?? 1) : 0));
	const used = Array.from({ length: width }, (_, c) => rows.some((row) => row[c]) || merges.some((m) => m.col <= c && c < m.col + m.cols && m.cols > 1));
	if (used.every(Boolean)) return {
		rows,
		merges
	};
	const map = [];
	let n = 0;
	used.forEach((u, c) => {
		map[c] = n;
		if (u) n++;
	});
	return {
		rows: rows.map((row) => {
			const out = [];
			row.forEach((cell, c) => {
				if (used[c]) out[map[c]] = cell;
			});
			return out;
		}),
		merges: merges.map((m) => {
			const end = m.col + m.cols;
			const cols = used.slice(m.col, end).filter(Boolean).length;
			return {
				...m,
				col: map[m.col],
				cols: Math.max(1, cols)
			};
		}).filter((m) => m.rows > 1 || m.cols > 1)
	};
}
/** A line of text as cells: wide gaps (where Word would put a tab) separate them. */
function lineRow(l) {
	const { runs } = lineRuns(l, l.left);
	const bold = runs.length > 0 && runs.every((r) => r.bold || !r.text.trim());
	return runs.map((r) => r.text).join("").split("	").map((t) => t.replace(/\s+/g, " ").trim()).map((text) => text ? {
		text,
		bold
	} : void 0);
}
const rowKey = (row) => row.map((c) => c?.text.toLowerCase() ?? "").join("");
/** Distinguish header-like rows from identical text data at a page boundary. */
function headerSignals(rows, merges, decimal) {
	const first = rows[0] ?? [];
	const labels = first.filter((c) => !!c && !!c.text.trim());
	const body = rows.slice(1).filter((row) => row.some(Boolean));
	if (!labels.length || !body.length || labels.some((c) => figureParts(c.text)) || merges.some((m) => m.row === 0)) return void 0;
	const bold = labels.every((c) => c.bold) && body.some((r) => r.some((c) => c && !c.bold));
	const numericColumns = [];
	if (body.length >= 2) first.forEach((c, i) => {
		if (c && body.every((row) => {
			const value = row[i];
			return value && parseFigure(value.text, decimal);
		})) numericColumns.push(i);
	});
	return bold || numericColumns.length ? {
		bold,
		numericColumns
	} : void 0;
}
async function pdfToExcel(bytes, opts = {}) {
	const { pages, numbers, unreadable, bodySize, margins } = await readDocument(bytes, opts);
	const lang = opts.lang ?? "es";
	const withText = opts.text !== false;
	const report = {
		pages: pages.length,
		sheets: 0,
		tables: 0,
		rows: 0,
		numbers: 0,
		merged: 0,
		textLines: 0,
		repeatedHeaders: 0,
		decimal: null,
		scannedPages: [],
		unreadablePages: unreadable,
		emptyPages: []
	};
	const perPage = pages.map((page, index) => {
		const blocks = [];
		const used = /* @__PURE__ */ new Set();
		for (const grid of findGrids(page.h, page.v)) {
			const t = buildTable(grid, page, bodySize, margins.left);
			if (t.table.rows.length * t.table.columns.length < 2 || t.used.size === 0 && t.table.rows.length * t.table.columns.length < 4) continue;
			t.used.forEach((i) => used.add(i));
			const { rows, merges } = tableRows(t.table);
			if (!rows.some((r) => r.some(Boolean))) continue;
			blocks.push({
				top: grid.box.y0,
				kind: "table",
				rows,
				merges
			});
		}
		let free = buildLines(page.items.filter((i) => !used.has(i)));
		for (const t of ruleless(free, margins.left)) {
			const { rows, merges } = tableRows(t.table);
			blocks.push({
				top: t.top,
				kind: "table",
				rows,
				merges
			});
			const gone = new Set(t.lines);
			free = free.filter((l) => !gone.has(l));
		}
		for (const l of free) blocks.push({
			top: l.top,
			kind: "line",
			rows: [lineRow(l)],
			merges: []
		});
		const big = page.pics.some((p) => p.w * p.h > page.width * page.height * .5);
		if (!page.items.some((i) => !isSpace(i.text)) && big) report.scannedPages.push(numbers[index]);
		return blocks.sort((a, b) => a.top - b.top);
	});
	const all = perPage.flat().filter((b) => withText || b.kind === "table").flatMap((b) => b.rows.flat()).filter((c) => !!c);
	let decimal = opts.decimal === "," || opts.decimal === "." ? opts.decimal : null;
	if (!decimal) {
		let comma = 0, dot = 0, groupDot = 0, groupComma = 0;
		for (const c of all) {
			const f = figureParts(c.text);
			if (!f) continue;
			const v = decimalVote(f.digits);
			if (v === ",") comma++;
			else if (v === ".") dot++;
			else if (/^\d{1,3}\.\d{3}$/.test(f.digits)) groupDot++;
			else if (/^\d{1,3},\d{3}$/.test(f.digits)) groupComma++;
		}
		if (!comma && !dot) [comma, dot] = [groupDot, groupComma];
		decimal = comma > dot ? "," : dot > comma ? "." : null;
	}
	report.decimal = decimal;
	const toNumbers = opts.numbers !== false;
	const label = lang === "es" ? "Página" : "Page";
	const sheets = [];
	let current;
	let lastTable;
	let lastWasTable = false;
	const start = (name) => {
		current = {
			name,
			rows: [],
			merges: []
		};
		sheets.push(current);
		lastTable = void 0;
		lastWasTable = false;
	};
	if (opts.sheets === "single") start(opts.title || (lang === "es" ? "Tablas" : "Tables"));
	perPage.forEach((blocks, index) => {
		if (!blocks.some((b) => withText || b.kind === "table")) {
			report.emptyPages.push(numbers[index]);
			lastTable = void 0;
			return;
		}
		if (opts.sheets !== "single") start(`${label} ${numbers[index]}`);
		const sheet = current;
		for (const b of blocks) {
			let rows = b.rows, merges = b.merges;
			if (b.kind === "table") {
				report.tables++;
				if (opts.sheets === "single") {
					const page = numbers[index];
					const cols = Math.max(...rows.map((r) => r.length));
					const key = rowKey(rows[0] ?? []);
					const header = headerSignals(rows, merges, decimal);
					const previous = lastTable;
					if (header && previous && previous.page + 1 === page && previous.cols === cols && previous.key === key && (header.bold && previous.header.bold || header.numericColumns.some((col) => previous.header.numericColumns.includes(col)))) {
						rows = rows.slice(1);
						merges = merges.map((m) => ({
							...m,
							row: m.row - 1
						}));
						report.repeatedHeaders++;
					}
					lastTable = header ? {
						key,
						cols,
						page,
						header
					} : void 0;
				}
				if (sheet.rows.length && !(lastWasTable && rows !== b.rows)) sheet.rows.push([]);
			} else {
				lastTable = void 0;
				if (!withText) continue;
				if (lastWasTable) sheet.rows.push([]);
				report.textLines++;
			}
			const at = sheet.rows.length;
			for (const row of rows) sheet.rows.push(row.map((c) => {
				if (!c) return void 0;
				const fig = toNumbers ? parseFigure(c.text, decimal) : void 0;
				if (fig) {
					report.numbers++;
					return {
						value: fig.value,
						format: fig.format,
						bold: c.bold || void 0
					};
				}
				return {
					value: c.text,
					bold: c.bold || void 0,
					align: c.align
				};
			}));
			sheet.merges.push(...merges.map((m) => ({
				...m,
				row: m.row + at
			})));
			lastWasTable = b.kind === "table";
		}
	});
	for (const s of sheets) {
		report.rows += s.rows.filter((r) => r.some(Boolean)).length;
		report.merged += s.merges?.length ?? 0;
	}
	const book = sheets.filter((s) => s.rows.length);
	report.sheets = book.length;
	return {
		bytes: buildXlsx({
			sheets: book.length ? book : [{
				name: lang === "es" ? "Hoja1" : "Sheet1",
				rows: []
			}],
			title: opts.title
		}),
		report
	};
}

// packages/core/dist/repair.js
/**
* Repairs damaged PDFs locally: a broken or missing cross-reference table, a missing trailer, a file
* cut short (an interrupted download or copy), junk before the header, a broken page tree, content
* that no longer decompresses whole, and references to objects that are gone. The file is read
* object by object, the way a reader recovers it, and saved again as a clean, consistent copy.
*
* It says honestly what it recovered and what it could not: pages lost or left blank, pages whose
* content was cut short, and a guessed page size. A file with nothing to repair comes back unchanged.
*/
const latin1 = (bytes, start = 0, end = bytes.length) => {
	let out = "";
	for (let i = start; i < end; i += 32768) out += String.fromCharCode(...bytes.subarray(i, Math.min(end, i + 32768)));
	return out;
};
const isWhite = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
/** The offset a PDFObjectParser has reached (pdf-lib keeps its byte stream protected). */
const parserOffset = (p) => p.bytes.offset();
/** Decompresses Flate data, whole if it can, else as far as it goes. */
function inflateAsFarAsPossible(data) {
	try {
		return {
			out: unzlibSync(data),
			whole: true
		};
	} catch {}
	const body = data.length >= 2 && (data[0] & 15) === 8 && (data[0] << 8 | data[1]) % 31 === 0 ? data.subarray(2) : data;
	const parts = [];
	const inf = new Inflate((chunk) => parts.push(chunk.slice()));
	try {
		for (let i = 0; i < body.length; i += 4096) inf.push(body.subarray(i, Math.min(body.length, i + 4096)), false);
	} catch {}
	const size = parts.reduce((n, p) => n + p.length, 0);
	const out = new Uint8Array(size);
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return {
		out,
		whole: false
	};
}
function filters(dict) {
	const f = dict.get(import_cjs.PDFName.of("Filter"));
	if (f instanceof import_cjs.PDFName) return [f.decodeText()];
	if (f instanceof import_cjs.PDFArray) return f.asArray().map((x) => x instanceof import_cjs.PDFName ? x.decodeText() : "?");
	return [];
}
/**
* Reads every "N G obj" in the file, in order, as a reader recovering a damaged file does. Objects
* defined later (incremental updates) replace earlier ones with the same number.
*/
function scanObjects(bytes, ctx) {
	const text = latin1(bytes);
	const header = /(?<![0-9])(\d{1,10})[ \t\r\n\f\0]+(\d{1,5})[ \t\r\n\f\0]+obj\b/g;
	const starts = [];
	for (let m; m = header.exec(text);) starts.push({
		num: Number(m[1]),
		gen: Number(m[2]),
		pos: m.index,
		body: m.index + m[0].length
	});
	const found = /* @__PURE__ */ new Map();
	let unreadable = 0;
	let consumed = 0;
	for (let k = 0; k < starts.length; k++) {
		const s = starts[k];
		if (s.pos < consumed) continue;
		const next = starts.slice(k + 1).find((t) => t.pos >= s.body)?.pos ?? bytes.length;
		let obj;
		let cut = false;
		try {
			const parser = import_cjs.PDFObjectParser.forBytes(bytes.subarray(s.body), ctx);
			obj = parser.parseObject();
			consumed = s.body + parserOffset(parser);
		} catch {
			const salvaged = salvage(bytes.subarray(s.body, next), ctx);
			if (salvaged) {
				obj = salvaged;
				cut = true;
				consumed = next;
			}
		}
		if (!obj) {
			unreadable++;
			continue;
		}
		const prev = found.get(s.num);
		if (!prev || prev.pos <= s.pos) found.set(s.num, {
			gen: s.gen,
			obj,
			pos: s.pos,
			...cut ? { cut } : {}
		});
	}
	return {
		found,
		unreadable,
		text
	};
}
/** A stream whose data was cut short or has no "endstream": its dictionary and the bytes that remain. */
function salvage(slice, ctx) {
	const text = latin1(slice);
	const at = text.search(/>>\s*stream(\r\n|\n|\r)/);
	if (at < 0) return void 0;
	let dict;
	try {
		dict = import_cjs.PDFObjectParser.forBytes(slice.subarray(0, text.indexOf("stream", at)), ctx).parseObject();
	} catch {
		return;
	}
	if (!(dict instanceof import_cjs.PDFDict)) return void 0;
	const m = /stream(\r\n|\n|\r)/.exec(text.slice(at));
	const dataStart = at + m.index + m[0].length;
	let end = text.indexOf("endstream", dataStart);
	if (end < 0) {
		end = slice.length;
		const obj = text.lastIndexOf("endobj");
		if (obj > dataStart) end = obj;
	}
	while (end > dataStart && isWhite(slice[end - 1])) end--;
	return import_cjs.PDFRawStream.of(dict, slice.slice(dataStart, end));
}
/** The objects packed in an object stream (as far as it decompresses). */
function unpackObjectStream(stream, ctx) {
	const fs = filters(stream.dict);
	let data = stream.contents;
	let damaged = false;
	if (fs.length === 1 && fs[0] === "FlateDecode") {
		const res = inflateAsFarAsPossible(data);
		data = res.out;
		damaged = !res.whole;
	} else if (fs.length) return {
		objs: [],
		damaged: true,
		unreadable: 0
	};
	const n = stream.dict.lookupMaybe(import_cjs.PDFName.of("N"), import_cjs.PDFNumber)?.asNumber() ?? 0;
	const first = stream.dict.lookupMaybe(import_cjs.PDFName.of("First"), import_cjs.PDFNumber)?.asNumber() ?? 0;
	const nums = latin1(data, 0, Math.min(first, data.length)).trim().split(/\s+/).map(Number);
	const objs = [];
	let unreadable = 0;
	for (let i = 0; i < n && 2 * i + 1 < nums.length; i++) {
		const num = nums[2 * i];
		const off = first + nums[2 * i + 1];
		if (!Number.isFinite(num) || !Number.isFinite(off) || off >= data.length) {
			unreadable++;
			continue;
		}
		try {
			objs.push([num, import_cjs.PDFObjectParser.forBytes(data.subarray(off), ctx).parseObject()]);
		} catch {
			unreadable++;
		}
	}
	return {
		objs,
		damaged,
		unreadable
	};
}
/** Does the cross-reference data at the last startxref describe this file? */
function xrefIsSound(bytes, text, ctx) {
	const objectAt = (off, num) => {
		const m = /^\s*(\d+)\s+(\d+)\s+obj\b/.exec(text.slice(off, off + 40));
		return !!m && Number(m[1]) === num;
	};
	const sx = text.lastIndexOf("startxref");
	if (sx < 0) return false;
	let offset = Number(/^startxref\s+(\d+)/.exec(text.slice(sx, sx + 40))?.[1] ?? NaN);
	const seen = /* @__PURE__ */ new Set();
	for (let hops = 0; Number.isFinite(offset) && hops < 32; hops++) {
		if (offset < 0 || offset >= bytes.length || seen.has(offset)) return false;
		seen.add(offset);
		let prev;
		if (/^\s*xref\b/.test(text.slice(offset, offset + 16))) {
			let at = text.indexOf("xref", offset) + 4;
			const sub = /\s*(\d+)\s+(\d+)\s*(?:\r\n|\n|\r)/y;
			for (;;) {
				sub.lastIndex = at;
				const m = sub.exec(text);
				if (!m) break;
				let num = Number(m[1]);
				const count = Number(m[2]);
				at = sub.lastIndex;
				for (let i = 0; i < count; i++, num++) {
					const e = /^\s*(\d{10}) (\d{5}) ([nf])/.exec(text.slice(at, at + 24));
					if (!e) return false;
					at += 20;
					if (e[3] === "n" && Number(e[1]) !== 0 && !objectAt(Number(e[1]), num)) return false;
				}
			}
			const t = text.indexOf("trailer", at);
			if (t < 0) return false;
			try {
				const trailer = import_cjs.PDFObjectParser.forBytes(bytes.subarray(t + 7), ctx).parseObject();
				if (!(trailer instanceof import_cjs.PDFDict)) return false;
				prev = trailer.lookupMaybe(import_cjs.PDFName.of("Prev"), import_cjs.PDFNumber)?.asNumber();
			} catch {
				return false;
			}
		} else {
			const m = /^\s*(\d+)\s+(\d+)\s+obj\b/.exec(text.slice(offset, offset + 40));
			if (!m) return false;
			let stream;
			try {
				stream = import_cjs.PDFObjectParser.forBytes(bytes.subarray(offset + m[0].length), ctx).parseObject();
			} catch {
				return false;
			}
			if (!(stream instanceof import_cjs.PDFRawStream) || stream.dict.get(import_cjs.PDFName.of("Type")) !== import_cjs.PDFName.of("XRef")) return false;
			const fs = filters(stream.dict);
			if (fs.length > 1 || fs.length === 1 && fs[0] !== "FlateDecode") return true;
			let data;
			try {
				data = fs.length ? unzlibSync(stream.contents) : stream.contents;
			} catch {
				return false;
			}
			const w = stream.dict.lookupMaybe(import_cjs.PDFName.of("W"), import_cjs.PDFArray)?.asArray().map((x) => x instanceof import_cjs.PDFNumber ? x.asNumber() : 0);
			if (!w || w.length !== 3) return false;
			const size = stream.dict.lookupMaybe(import_cjs.PDFName.of("Size"), import_cjs.PDFNumber)?.asNumber() ?? 0;
			const index = stream.dict.lookupMaybe(import_cjs.PDFName.of("Index"), import_cjs.PDFArray)?.asArray().map((x) => x instanceof import_cjs.PDFNumber ? x.asNumber() : 0) ?? [0, size];
			const rowLen = w[0] + w[1] + w[2];
			if ((stream.dict.lookupMaybe(import_cjs.PDFName.of("DecodeParms"), import_cjs.PDFDict)?.lookupMaybe(import_cjs.PDFName.of("Predictor"), import_cjs.PDFNumber)?.asNumber() ?? 1) >= 10) data = undoPng(data, rowLen);
			let row = 0;
			const field = (start, len, dflt) => {
				if (!len) return dflt;
				let v = 0;
				for (let i = 0; i < len; i++) v = v * 256 + (data[start + i] ?? 0);
				return v;
			};
			for (let s = 0; s + 1 < index.length; s += 2) for (let i = 0; i < index[s + 1]; i++, row++) {
				const at = row * rowLen;
				if (at + rowLen > data.length) return false;
				const type = field(at, w[0], 1);
				const off = field(at + w[0], w[1], 0);
				if (type === 1 && off !== 0 && !objectAt(off, index[s] + i)) return false;
			}
			prev = stream.dict.lookupMaybe(import_cjs.PDFName.of("Prev"), import_cjs.PDFNumber)?.asNumber();
		}
		if (prev === void 0) return true;
		offset = prev;
	}
	return false;
}
/** Undoes the PNG "Up" style predictors used on cross-reference stream rows. */
function undoPng(data, cols) {
	const rows = Math.floor(data.length / (cols + 1));
	const out = new Uint8Array(rows * cols);
	for (let r = 0; r < rows; r++) {
		const type = data[r * (cols + 1)];
		for (let c = 0; c < cols; c++) {
			const raw = data[r * (cols + 1) + 1 + c];
			const up = r ? out[(r - 1) * cols + c] : 0;
			const left = c ? out[r * cols + c - 1] : 0;
			const upLeft = r && c ? out[(r - 1) * cols + c - 1] : 0;
			let v = raw;
			if (type === 1) v = raw + left;
			else if (type === 2) v = raw + up;
			else if (type === 3) v = raw + (left + up >> 1);
			else if (type === 4) {
				const p = left + up - upLeft;
				const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
				v = raw + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
			}
			out[r * cols + c] = v & 255;
		}
	}
	return out;
}
/** Cuts damaged page content back to its last whole operator and closes what it left open. */
function closeContent(data) {
	let end = data.length;
	while (end > 0 && !isWhite(data[end - 1])) end--;
	const tokens = latin1(data, 0, end).split(/\s+/);
	let q = 0, bt = 0;
	for (const t of tokens) if (t === "q") q++;
	else if (t === "Q") q = Math.max(0, q - 1);
	else if (t === "BT") bt++;
	else if (t === "ET") bt = Math.max(0, bt - 1);
	const tail = "\n" + "ET\n".repeat(bt) + "Q\n".repeat(q);
	const out = new Uint8Array(end + tail.length);
	out.set(data.subarray(0, end));
	for (let i = 0; i < tail.length; i++) out[end + i] = tail.charCodeAt(i);
	return out;
}
const LETTER = [
	0,
	0,
	612,
	792
];
function boxOf(o, ctx) {
	const v = o instanceof import_cjs.PDFRef ? ctx.lookup(o) : o;
	if (!(v instanceof import_cjs.PDFArray) || v.size() !== 4) return void 0;
	const nums = v.asArray().map((x) => {
		const y = x instanceof import_cjs.PDFRef ? ctx.lookup(x) : x;
		return y instanceof import_cjs.PDFNumber ? y.asNumber() : NaN;
	});
	if (nums.some((n) => !Number.isFinite(n))) return void 0;
	if (Math.abs(nums[2] - nums[0]) < 1 || Math.abs(nums[3] - nums[1]) < 1) return void 0;
	return nums;
}
/**
* Repairs a damaged PDF. Encrypted files are opened first (with `password` when they need one).
* Throws UNREPAIRABLE when no page can be recovered.
*/
async function repair(input, opts = {}) {
	try {
		return await repairUnchecked(input, opts);
	} catch (err) {
		if (err instanceof HilvanaError) throw err;
		throw new HilvanaError("UNREPAIRABLE", { reason: String(err?.message ?? err).slice(0, 200) });
	}
}
async function repairUnchecked(input, opts) {
	let bytes = input;
	let protection = "none";
	try {
		const open = await unlock(input, opts.password ?? "");
		bytes = open.bytes;
		protection = open.protection;
	} catch (err) {
		if (err instanceof HilvanaError && err.code !== "INVALID_PDF") throw err;
		if (/\/Encrypt\b/.test(latin1(input, Math.max(0, input.length - 65536)))) throw new HilvanaError("UNREPAIRABLE", { reason: "encrypted" });
	}
	const problems = /* @__PURE__ */ new Set();
	const head = latin1(bytes, 0, Math.min(bytes.length, 1024));
	const pdfAt = head.indexOf("%PDF-");
	if (pdfAt !== 0) problems.add("header");
	const version = /%PDF-(\d)\.(\d)/.exec(head);
	const tail = latin1(bytes, Math.max(0, bytes.length - 2048));
	if (!/%%EOF\s*$/.test(tail.slice(-64)) && !/%%EOF/.test(tail)) problems.add("truncated");
	const ctx = import_cjs.PDFContext.create();
	const { found, unreadable: unreadableTop, text } = scanObjects(bytes, ctx);
	if (problems.has("truncated") || !/startxref/.test(tail) || pdfAt === 0 && !xrefIsSound(bytes, text, ctx)) problems.add("xref");
	let unreadable = unreadableTop;
	let damagedStreams = 0;
	const cutStreams = /* @__PURE__ */ new Set();
	const objects = /* @__PURE__ */ new Map();
	const put = (num, f) => {
		const prev = objects.get(num);
		if (!prev || prev.pos <= f.pos) objects.set(num, f);
	};
	const trailers = [];
	for (const [num, f] of found) {
		if (f.obj instanceof import_cjs.PDFRawStream) {
			const type = f.obj.dict.get(import_cjs.PDFName.of("Type"));
			if (type === import_cjs.PDFName.of("ObjStm")) {
				const res = unpackObjectStream(f.obj, ctx);
				if (res.damaged || f.cut) damagedStreams++;
				unreadable += res.unreadable;
				for (const [n, o] of res.objs) put(n, {
					gen: 0,
					obj: o,
					pos: f.pos
				});
				continue;
			}
			if (type === import_cjs.PDFName.of("XRef")) {
				trailers.push({
					dict: f.obj.dict,
					pos: f.pos
				});
				continue;
			}
			if (f.cut) cutStreams.add(f.obj);
		}
		put(num, f);
	}
	for (const m of text.matchAll(/trailer\s*<</g)) try {
		const d = import_cjs.PDFObjectParser.forBytes(bytes.subarray(m.index + 7), ctx).parseObject();
		if (d instanceof import_cjs.PDFDict) trailers.push({
			dict: d,
			pos: m.index
		});
	} catch {}
	trailers.sort((a, b) => a.pos - b.pos);
	for (const [num, f] of objects) ctx.assign(import_cjs.PDFRef.of(num, f.gen), f.obj);
	const byNum = (ref) => {
		const f = objects.get(ref.objectNumber);
		return f ? import_cjs.PDFRef.of(ref.objectNumber, f.gen) : void 0;
	};
	const deref = (o) => {
		if (!(o instanceof import_cjs.PDFRef)) return o;
		const r = byNum(o);
		return r ? ctx.lookup(r) : void 0;
	};
	const isCatalog = (o) => o instanceof import_cjs.PDFDict && (o.get(import_cjs.PDFName.of("Type")) === import_cjs.PDFName.of("Catalog") || o.has(import_cjs.PDFName.of("Pages")));
	let rootRef;
	let infoRef;
	for (const t of [...trailers].reverse()) {
		const r = t.dict.get(import_cjs.PDFName.of("Root"));
		if (!rootRef && r instanceof import_cjs.PDFRef && isCatalog(deref(r))) rootRef = byNum(r);
		const i = t.dict.get(import_cjs.PDFName.of("Info"));
		if (!infoRef && i instanceof import_cjs.PDFRef && deref(i) instanceof import_cjs.PDFDict) infoRef = byNum(i);
	}
	if (!rootRef) {
		problems.add("trailer");
		let best;
		for (const [num, f] of objects) if (f.obj instanceof import_cjs.PDFDict && f.obj.get(import_cjs.PDFName.of("Type")) === import_cjs.PDFName.of("Catalog") && (!best || f.pos >= best.pos)) {
			best = f;
			rootRef = import_cjs.PDFRef.of(num, f.gen);
		}
	}
	let catalog = rootRef ? ctx.lookup(rootRef) : void 0;
	if (!catalog) {
		problems.add("catalog");
		catalog = ctx.obj({ Type: "Catalog" });
		rootRef = ctx.register(catalog);
	}
	const missing = /* @__PURE__ */ new Set();
	const INHERITED = [
		"Resources",
		"MediaBox",
		"CropBox",
		"Rotate"
	];
	const pages = [];
	const seen = /* @__PURE__ */ new Set();
	let broken = false;
	let declared;
	const rootPages = catalog.get(import_cjs.PDFName.of("Pages"));
	const walk = (ref, inherited, depth) => {
		if (!(ref instanceof import_cjs.PDFRef)) {
			broken = true;
			return;
		}
		const real = byNum(ref);
		const node = real && ctx.lookup(real);
		if (!real) missing.add(ref.objectNumber);
		if (!real || !(node instanceof import_cjs.PDFDict) || depth > 64) {
			broken = true;
			return;
		}
		if (seen.has(real.objectNumber)) return;
		seen.add(real.objectNumber);
		const here = new Map(inherited);
		for (const key of INHERITED) {
			const v = node.get(import_cjs.PDFName.of(key));
			if (v !== void 0) here.set(key, v);
		}
		const type = node.get(import_cjs.PDFName.of("Type"));
		const kids = node.get(import_cjs.PDFName.of("Kids"));
		if (type === import_cjs.PDFName.of("Page") || type !== import_cjs.PDFName.of("Pages") && !kids) {
			pages.push({
				ref: real,
				dict: node,
				inherited: here
			});
			return;
		}
		const arr = deref(kids);
		if (!(arr instanceof import_cjs.PDFArray)) {
			broken = true;
			return;
		}
		for (const kid of arr.asArray()) walk(kid, here, depth + 1);
	};
	if (rootPages !== void 0) {
		const root = deref(rootPages);
		if (root instanceof import_cjs.PDFDict) declared = deref(root.get(import_cjs.PDFName.of("Count"))) instanceof import_cjs.PDFNumber ? deref(root.get(import_cjs.PDFName.of("Count"))).asNumber() : void 0;
		walk(rootPages, /* @__PURE__ */ new Map(), 0);
	} else broken = true;
	if (declared !== void 0 && (declared < 0 || declared > 1e6)) declared = void 0;
	let added = 0;
	if (broken || declared !== void 0 && declared > pages.length) {
		const orphans = [...objects.entries()].filter(([num, f]) => !seen.has(num) && f.obj instanceof import_cjs.PDFDict && f.obj.get(import_cjs.PDFName.of("Type")) === import_cjs.PDFName.of("Page")).sort((a, b) => a[0] - b[0]);
		for (const [num, f] of orphans) {
			const inherited = /* @__PURE__ */ new Map();
			let parent = deref(f.obj.get(import_cjs.PDFName.of("Parent")));
			for (let d = 0; parent instanceof import_cjs.PDFDict && d < 32; d++) {
				for (const key of INHERITED) if (!inherited.has(key) && parent.get(import_cjs.PDFName.of(key)) !== void 0) inherited.set(key, parent.get(import_cjs.PDFName.of(key)));
				parent = deref(parent.get(import_cjs.PDFName.of("Parent")));
			}
			pages.push({
				ref: import_cjs.PDFRef.of(num, f.gen),
				dict: f.obj,
				inherited
			});
			added++;
		}
		if (broken || added) problems.add("pageTree");
	}
	if (!pages.length) throw new HilvanaError("UNREPAIRABLE", { reason: "no pages" });
	const sizes = /* @__PURE__ */ new Map();
	for (const p of pages) {
		const box = boxOf(p.dict.get(import_cjs.PDFName.of("MediaBox")) ?? p.inherited.get("MediaBox"), ctx);
		if (box) sizes.set(box.join(" "), (sizes.get(box.join(" ")) ?? 0) + 1);
	}
	const usual = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]?.split(" ").map(Number) ?? LETTER;
	const treeRef = ctx.nextRef();
	const kids = [];
	const guessedSize = [];
	const blankPages = [];
	const partialPages = [];
	const contentStreams = /* @__PURE__ */ new Map();
	pages.forEach((p, i) => {
		const n = i + 1;
		for (const key of INHERITED) if (p.dict.get(import_cjs.PDFName.of(key)) === void 0 && p.inherited.has(key)) p.dict.set(import_cjs.PDFName.of(key), p.inherited.get(key));
		p.dict.set(import_cjs.PDFName.of("Type"), import_cjs.PDFName.of("Page"));
		p.dict.set(import_cjs.PDFName.of("Parent"), treeRef);
		if (!boxOf(p.dict.get(import_cjs.PDFName.of("MediaBox")), ctx)) {
			p.dict.set(import_cjs.PDFName.of("MediaBox"), ctx.obj(usual));
			guessedSize.push(n);
			problems.add("pageTree");
		}
		const crop = p.dict.get(import_cjs.PDFName.of("CropBox"));
		if (crop !== void 0 && !boxOf(crop, ctx)) p.dict.delete(import_cjs.PDFName.of("CropBox"));
		const rotate = deref(p.dict.get(import_cjs.PDFName.of("Rotate")));
		if (rotate !== void 0 && !(rotate instanceof import_cjs.PDFNumber && rotate.asNumber() % 90 === 0)) p.dict.delete(import_cjs.PDFName.of("Rotate"));
		if (!(deref(p.dict.get(import_cjs.PDFName.of("Resources"))) instanceof import_cjs.PDFDict)) p.dict.set(import_cjs.PDFName.of("Resources"), ctx.obj({}));
		const raw = p.dict.get(import_cjs.PDFName.of("Contents"));
		if (raw !== void 0) {
			const list = raw instanceof import_cjs.PDFArray ? raw.asArray() : deref(raw) instanceof import_cjs.PDFArray ? deref(raw).asArray() : [raw];
			const kept = [];
			let lost = 0;
			for (const c of list) {
				const r = c instanceof import_cjs.PDFRef ? byNum(c) : void 0;
				const s = r && ctx.lookup(r);
				if (r && s instanceof import_cjs.PDFStream) {
					kept.push(r);
					if (s instanceof import_cjs.PDFRawStream) contentStreams.set(s, [...contentStreams.get(s) ?? [], n]);
				} else {
					lost++;
					if (c instanceof import_cjs.PDFRef) missing.add(c.objectNumber);
				}
			}
			if (!kept.length) {
				p.dict.delete(import_cjs.PDFName.of("Contents"));
				blankPages.push(n);
			} else {
				p.dict.set(import_cjs.PDFName.of("Contents"), kept.length === 1 ? kept[0] : ctx.obj(kept));
				if (lost) partialPages.push(n);
			}
		}
		kids.push(p.ref);
	});
	ctx.assign(treeRef, ctx.obj({
		Type: "Pages",
		Kids: kids,
		Count: pages.length
	}));
	catalog.set(import_cjs.PDFName.of("Pages"), treeRef);
	catalog.set(import_cjs.PDFName.of("Type"), import_cjs.PDFName.of("Catalog"));
	for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
		if (!(obj instanceof import_cjs.PDFRawStream)) continue;
		const fs = filters(obj.dict);
		const isContent = contentStreams.has(obj);
		const cut = cutStreams.has(obj);
		if (fs.length === 1 && fs[0] === "FlateDecode") {
			let whole = true;
			let out;
			try {
				out = unzlibSync(obj.contents);
			} catch {
				out = inflateAsFarAsPossible(obj.contents).out;
				whole = false;
			}
			if (whole && !cut) continue;
			damagedStreams++;
			if (!isContent) continue;
			for (const n of contentStreams.get(obj)) if (!partialPages.includes(n)) partialPages.push(n);
			const fixed = import_cjs.PDFRawStream.of(obj.dict, zlibSync(closeContent(out)));
			ctx.assign(ref, fixed);
		} else if (cut) {
			damagedStreams++;
			if (isContent && !fs.length) {
				for (const n of contentStreams.get(obj)) if (!partialPages.includes(n)) partialPages.push(n);
				ctx.assign(ref, import_cjs.PDFRawStream.of(obj.dict, closeContent(obj.contents)));
			}
		}
	}
	const reached = /* @__PURE__ */ new Set();
	const fix = (o) => {
		if (o instanceof import_cjs.PDFRef) {
			const r = byNum(o) ?? (ctx.lookup(o) !== void 0 ? o : void 0);
			if (!r) {
				missing.add(o.objectNumber);
				return;
			}
			if (!reached.has(r.toString())) {
				reached.add(r.toString());
				const target = ctx.lookup(r);
				if (target) sweep(target);
			}
			return r;
		}
		sweep(o);
		return o;
	};
	const sweep = (o) => {
		if (o instanceof import_cjs.PDFStream) return sweep(o.dict);
		if (o instanceof import_cjs.PDFDict) for (const [key, value] of o.entries()) {
			const to = fix(value);
			if (to === void 0) o.delete(key);
			else if (to !== value) o.set(key, to);
		}
		else if (o instanceof import_cjs.PDFArray) for (let i = 0; i < o.size(); i++) {
			const value = o.get(i);
			const to = fix(value);
			if (to === void 0) o.remove(i--);
			else if (to !== value) o.set(i, to);
		}
	};
	fix(rootRef);
	if (infoRef) fix(infoRef);
	for (const [ref] of ctx.enumerateIndirectObjects()) if (!reached.has(ref.toString())) ctx.delete(ref);
	ctx.trailerInfo.Root = rootRef;
	if (infoRef && reached.has(infoRef.toString())) ctx.trailerInfo.Info = infoRef;
	if (version) ctx.header = import_cjs.PDFHeader.forVersion(Number(version[1]), Number(version[2]));
	if (unreadable) problems.add("objects");
	if (damagedStreams) problems.add("streams");
	if (missing.size) problems.add("missingObjects");
	if (!problems.size) {
		try {
			const info = await inspect(bytes);
			if (!info.missingPages) return {
				bytes: input,
				report: {
					repaired: false,
					problems: [],
					pages: info.pageCount,
					lostPages: 0,
					addedPages: 0,
					blankPages: [],
					partialPages: [],
					guessedSize: [],
					unreadableObjects: 0,
					damagedStreams: 0,
					missingObjects: 0,
					protection
				}
			};
		} catch {}
		problems.add("pageTree");
	}
	const written = await import_cjs.PDFWriter.forContext(ctx, 50).serializeToBuffer();
	let doc;
	try {
		doc = await load(written);
	} catch (err) {
		throw new HilvanaError("UNREPAIRABLE", { reason: String(err?.message ?? err).slice(0, 200) });
	}
	const out = await doc.save({
		useObjectStreams: true,
		addDefaultPage: false
	});
	const count = doc.getPageCount();
	blankPages.sort((a, b) => a - b);
	partialPages.sort((a, b) => a - b);
	return {
		bytes: out,
		report: {
			repaired: true,
			problems: [...problems],
			pages: count,
			...declared !== void 0 ? { declaredPages: declared } : {},
			lostPages: declared !== void 0 ? Math.max(0, declared - count) : 0,
			addedPages: added,
			blankPages,
			partialPages: partialPages.filter((n) => !blankPages.includes(n)),
			guessedSize,
			unreadableObjects: unreadable,
			damagedStreams,
			missingObjects: missing.size,
			protection
		}
	};
}

// packages/core/dist/content-health.js
/**
* Pages that come out blank because their drawing instructions are gone. A rewrite keeps the page
* and copies any stream that is still there (a reader shows what it can of a damaged one). A page
* that points at a content object the file no longer has has nothing to copy, so it comes out blank:
* the same pages Repair PDF reports. Structural only: page numbers, never the text.
*/
/** 1-based page numbers whose content is declared but no longer in the file. */
async function unreadableContentPages(bytes) {
	let doc;
	try {
		doc = await import_cjs.PDFDocument.load(bytes, {
			updateMetadata: false,
			ignoreEncryption: true
		});
	} catch {
		return [];
	}
	const bad = [];
	doc.getPages().forEach((page, index) => {
		if (contentMissing(doc, page.node.get(import_cjs.PDFName.of("Contents")))) bad.push(index + 1);
	});
	return bad;
}
/**
* True when the page names content that does not resolve to a stream. A page with no Contents entry
* is blank on purpose. A stream that is still there, even if part of it is damaged, is not: copying
* it keeps whatever a reader can show.
*/
function contentMissing(doc, entry) {
	if (entry === void 0) return false;
	const resolved = entry instanceof import_cjs.PDFRef ? doc.context.lookup(entry) : entry;
	if (resolved === void 0) return true;
	const pieces = resolved instanceof import_cjs.PDFArray ? resolved.asArray() : [resolved];
	if (!pieces.length) return true;
	for (const piece of pieces) if (!((piece instanceof import_cjs.PDFRef ? doc.context.lookup(piece) : piece) instanceof import_cjs.PDFRawStream)) return true;
	return false;
}

// packages/office/dist/fonts.js
/** Last-resort fonts for symbols no text font has (✓ ✗ ☐ ★ ● → ≥ ≠ ∞ …), in fallback order. */
const SYMBOL_FILES = [
	["noto-sans-symbols-2", "noto-sans-symbols-2-symbols-400-normal.woff"],
	["noto-sans-symbols-2", "noto-sans-symbols-2-math-400-normal.woff"],
	["hilvana-math", "hilvana-math-400-normal.woff"]
];
/**
* The math font (Noto Sans Math cut down to mathematical symbols, with composite glyphs flattened, by
* scripts/fonts/build-math-font.py) only stands in for these characters. Keep the ranges in step with that script.
*/
const MATH_ONLY = (c) => c >= 8592 && c <= 9215 || c >= 10176 && c <= 10239 || c >= 10496 && c <= 11263 || c >= 119808 && c <= 120831 || c === 177 || c === 215 || c === 247;
const usableFrom = (family) => family === "hilvana-math" ? MATH_ONLY : () => true;
/**
* Subsets each family actually ships (Fontsource). Caladea is Latin only; Carlito has no Hebrew.
* Asking the browser for the others is a 404, even though a missing file is then skipped
* (QA, 15 December 2026, HIL-04).
*/
const FAMILY_SUBSETS = {
	caladea: ["latin", "latin-ext"],
	carlito: [
		"latin",
		"latin-ext",
		"greek",
		"greek-ext",
		"cyrillic",
		"cyrillic-ext",
		"vietnamese"
	],
	arimo: [
		"latin",
		"latin-ext",
		"greek",
		"greek-ext",
		"cyrillic",
		"cyrillic-ext",
		"vietnamese",
		"hebrew"
	],
	tinos: [
		"latin",
		"latin-ext",
		"greek",
		"greek-ext",
		"cyrillic",
		"cyrillic-ext",
		"vietnamese",
		"hebrew"
	],
	cousine: [
		"latin",
		"latin-ext",
		"greek",
		"greek-ext",
		"cyrillic",
		"cyrillic-ext",
		"vietnamese",
		"hebrew"
	]
};
function subsetsFor(family) {
	return FAMILY_SUBSETS[family] ?? [];
}
function familyFor(name) {
	const n = name.toLowerCase();
	if (/courier|consolas|mono|code|lucida console|menlo/.test(n)) return "cousine";
	if (/cambria|georgia|garamond|book antiqua|palatino|constantia/.test(n)) return "caladea";
	if (/times|serif|baskerville|minion/.test(n)) return "tinos";
	if (/arial|helvetica|verdana|tahoma|trebuchet|liberation sans|roboto|open sans|segoe/.test(n)) return "arimo";
	return "carlito";
}
/** Font files already read in this process: every conversion embeds the same few, so each is read once. */
const nodeFontCache = /* @__PURE__ */ new Map();
/** Default loader for Node: reads the files from the installed @fontsource packages (once per process). */
const nodeFontLoader = (family, file) => {
	const key = `${family}/${file}`;
	let p = nodeFontCache.get(key);
	if (!p) nodeFontCache.set(key, p = readFontFile(family, file));
	return p;
};
async function readFontFile(family, file) {
	const { createRequire } = await import("node:module");
	const { readFile } = await import("node:fs/promises");
	const path = await import("node:path");
	const require = createRequire(import.meta.url);
	try {
		const { fileURLToPath } = await import("node:url");
		const assets = process.env.HILVANA_ASSETS;
		const dir = assets ? path.join(assets, "fonts", family) : family === "hilvana-math" || family === "hilvana-text" ? fileURLToPath(new URL("../fonts/", import.meta.url)) : path.join(path.dirname(require.resolve(`@fontsource/${family}/package.json`)), "files");
		return new Uint8Array(await readFile(path.join(dir, file)));
	} catch {
		return;
	}
}
/** Embeds only the font files and glyphs a document needs, with per-character fallback across subsets. */
var FontManager = class {
	doc;
	loader;
	faces = /* @__PURE__ */ new Map();
	/** Characters no embedded font could draw; they print as "?". */
	missingChars = /* @__PURE__ */ new Set();
	get missingGlyphs() {
		return this.missingChars.size > 0;
	}
	constructor(doc, loader) {
		this.doc = doc;
		this.loader = loader;
		doc.registerFontkit(import_fontkit_umd.default);
	}
	key(style) {
		return `${familyFor(style.font)}-${style.bold ? 700 : 400}-${style.italic ? "italic" : "normal"}`;
	}
	/** Loads every font needed for the given (style, text) pairs. Call before layout. */
	async prepare(uses) {
		const byKey = /* @__PURE__ */ new Map();
		for (const u of uses) {
			const k = this.key(u.style);
			const entry = byKey.get(k) ?? {
				style: u.style,
				chars: /* @__PURE__ */ new Set()
			};
			for (const ch of u.text) entry.chars.add(ch.codePointAt(0));
			byKey.set(k, entry);
		}
		for (const [k, { style, chars }] of byKey) {
			if (this.faces.has(k)) continue;
			const family = familyFor(style.font);
			const weight = style.bold ? 700 : 400;
			const italic = style.italic ? "italic" : "normal";
			const faces = [];
			const pending = new Set([...chars].filter((c) => c > 32));
			for (const subset of subsetsFor(family)) {
				if (faces.length > 0 && pending.size === 0) break;
				const bytes = await this.loader(family, `${family}-${subset}-${weight}-${italic}.woff`);
				if (!bytes) continue;
				const kit = import_fontkit_umd.default.create(bytes);
				const covers = [...pending].filter((c) => kit.hasGlyphForCodePoint(c));
				if (faces.length > 0 && covers.length === 0) continue;
				const pdf = await this.doc.embedFont(bytes, { subset: true });
				faces.push({
					pdf,
					kit
				});
				covers.forEach((c) => pending.delete(c));
			}
			if (faces.length === 0) throw new Error(`No font files found for ${family}. Is @fontsource/${family} installed?`);
			const borrow = family === "caladea" || family === "tinos" ? "tinos" : "arimo";
			if (pending.size && borrow !== family) for (const subset of [
				"greek",
				"greek-ext",
				"cyrillic",
				"cyrillic-ext",
				"vietnamese",
				"latin-ext"
			].filter((s) => subsetsFor(borrow).includes(s))) {
				if (pending.size === 0) break;
				const bytes = await this.loader(borrow, `${borrow}-${subset}-${weight}-${italic}.woff`);
				if (!bytes) continue;
				const kit = import_fontkit_umd.default.create(bytes);
				const covers = [...pending].filter((c) => kit.hasGlyphForCodePoint(c));
				if (covers.length === 0) continue;
				faces.push({
					pdf: await this.doc.embedFont(bytes, { subset: true }),
					kit
				});
				covers.forEach((c) => pending.delete(c));
			}
			for (const [symbolFamily, file] of SYMBOL_FILES) {
				if (pending.size === 0) break;
				const bytes = await this.loader(symbolFamily, file);
				if (!bytes) continue;
				const kit = import_fontkit_umd.default.create(bytes);
				const usable = usableFrom(symbolFamily);
				const covers = [...pending].filter((c) => usable(c) && kit.hasGlyphForCodePoint(c));
				if (covers.length === 0) continue;
				faces.push({
					pdf: await this.doc.embedFont(bytes, { subset: true }),
					kit,
					...symbolFamily === "hilvana-math" ? { only: usable } : {}
				});
				covers.forEach((c) => pending.delete(c));
			}
			pending.forEach((c) => this.missingChars.add(c));
			this.faces.set(k, faces);
		}
	}
	facesFor(style) {
		const f = this.faces.get(this.key(style));
		if (!f) throw new Error(`Font not prepared: ${this.key(style)}`);
		return f;
	}
	metrics(style) {
		const k = this.facesFor(style)[0].kit;
		return {
			ascent: k.ascent / k.unitsPerEm,
			descent: Math.abs(k.descent) / k.unitsPerEm,
			lineGap: k.lineGap / k.unitsPerEm
		};
	}
	/** Splits text into runs drawable with a single embedded font; unknown characters become "?". */
	segment(text, style) {
		const faces = this.facesFor(style);
		const out = [];
		for (const ch of text) {
			const cp = ch.codePointAt(0);
			let face = faces.find((f) => (!f.only || f.only(cp)) && f.kit.hasGlyphForCodePoint(cp));
			let c = ch;
			if (!face) {
				face = faces[0];
				c = cp === 160 ? " " : "?";
			}
			const last = out[out.length - 1];
			if (last && last.font === face.pdf) last.text += c;
			else out.push({
				text: c,
				font: face.pdf
			});
		}
		return out;
	}
};
/**
* Fonts for stamping text with characters outside the standard PDF fonts (✓, Greek, Cyrillic, Vietnamese),
* in fallback order. For @hilvana/core text operations (`fonts` option).
*/
async function fallbackTextFonts(loader = nodeFontLoader) {
	const out = [];
	const text = await loader("hilvana-text", "hilvana-text-400-normal.woff");
	if (text) out.push(text);
	for (const subset of [
		"latin",
		"latin-ext",
		"greek",
		"cyrillic",
		"vietnamese"
	]) {
		const bytes = await loader("carlito", `carlito-${subset}-400-normal.woff`);
		if (bytes) out.push(bytes);
	}
	for (const [symbolFamily, file] of SYMBOL_FILES.filter(([f]) => f !== "hilvana-math")) {
		const bytes = await loader(symbolFamily, file);
		if (bytes) out.push(bytes);
	}
	return out;
}

// packages/office/dist/layout.js
const color$1 = (hex) => {
	const n = parseInt(hex && /^[0-9a-f]{6}$/i.test(hex) ? hex : "000000", 16);
	return (0, import_cjs.rgb)((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
};
/** Space between the body and the footnotes, with the separator line in its middle. */
const NOTE_GAP = 10;
/** Style for lines that have no text of their own (Word's default). */
const FALLBACK_STYLE = {
	font: "Calibri",
	size: 11,
	bold: false,
	italic: false,
	underline: false,
	strike: false,
	color: "000000",
	caps: false
};
var LayoutEngine = class {
	doc;
	fonts;
	model;
	images = /* @__PURE__ */ new Map();
	warnings = /* @__PURE__ */ new Set();
	/** Only body text records bookmarks and outline entries (headers repeat on every page). */
	recording = false;
	dests = /* @__PURE__ */ new Map();
	outline = [];
	outlined = /* @__PURE__ */ new Set();
	internalLinks = [];
	constructor(doc, fonts, model) {
		this.doc = doc;
		this.fonts = fonts;
		this.model = model;
	}
	async prepare() {
		const uses = [];
		const imgs = [];
		const visit = (blocks) => {
			for (const b of blocks ?? []) if (b.type === "paragraph") {
				if (b.label) uses.push({
					style: b.label.style,
					text: b.label.text
				});
				for (const i of b.inlines) if (i.kind === "text") uses.push({
					style: i.style,
					text: i.text.includes("") ? "0123456789" : i.text
				});
				else if (i.kind === "image") imgs.push(i);
				else if (i.kind === "note") visit(i.blocks);
				else if (i.kind !== "anchor") uses.push({
					style: i.style,
					text: " "
				});
			} else if (b.type === "table") for (const r of b.rows) for (const c of r.cells) visit(c.blocks);
		};
		visit(this.model.blocks);
		visit(this.model.header);
		visit(this.model.footer);
		const seen = /* @__PURE__ */ new Set([this.model.header, this.model.footer]);
		const once = (b) => {
			if (!seen.has(b)) {
				seen.add(b);
				visit(b);
			}
		};
		for (const sec of this.model.sections) for (const hf of [
			sec,
			sec.first,
			sec.even
		]) {
			once(hf?.header);
			once(hf?.footer);
		}
		for (const note of this.model.endnotes ?? []) visit(note);
		uses.push({
			style: FALLBACK_STYLE,
			text: " "
		});
		await this.fonts.prepare(uses);
		for (const img of imgs) {
			if (this.images.has(img.bytes)) continue;
			try {
				this.images.set(img.bytes, img.format === "png" ? await this.doc.embedPng(img.bytes) : await this.doc.embedJpg(img.bytes));
			} catch {
				this.warnings.add("UNSUPPORTED_IMAGE_FORMAT");
			}
		}
	}
	textAtoms(text, style, out) {
		const size = style.vertAlign ? style.size * .65 : style.size;
		for (const token of text.split(/(\s+)/)) {
			if (!token) continue;
			const space = /^\s+$/.test(token);
			const t = space ? token.replace(/\s/g, " ") : token;
			const segs = this.fonts.segment(t, style);
			const width = segs.reduce((w, s) => w + s.font.widthOfTextAtSize(s.text, size), 0);
			out.push({
				t: "text",
				segs,
				style,
				size,
				width,
				space
			});
		}
	}
	atoms(p, fields) {
		const out = [];
		for (const i of p.inlines) if (i.kind === "text") {
			let text = i.text;
			if (text.includes("")) text = text.replace(/\u0001(PAGE|NUMPAGES)\u0001/g, (_, f) => {
				const v = f === "PAGE" ? fields.page : fields.total;
				if (v === void 0) this.warnings.add("PAGE_FIELD_IN_BODY");
				return v === void 0 ? "" : String(v);
			});
			this.textAtoms(text, i.style, out);
		} else if (i.kind === "tab") out.push({
			t: "tab",
			style: i.style,
			...i.align ? { align: i.align } : {}
		});
		else if (i.kind === "break") out.push({
			t: "break",
			page: i.style.size === -1,
			column: i.style.size === -2,
			style: i.style
		});
		else if (i.kind === "note") out.push({
			t: "note",
			blocks: i.blocks
		});
		else if (i.kind === "anchor") out.push({
			t: "anchor",
			name: i.name
		});
		else if (this.images.has(i.bytes)) out.push({
			t: "image",
			image: i,
			width: i.width,
			height: i.height
		});
		return out;
	}
	lineMetrics(line, p, fallback) {
		let ascent = 0, descent = 0, gap = 0;
		const consider = (style) => {
			const m = this.fonts.metrics(style);
			ascent = Math.max(ascent, m.ascent * style.size);
			descent = Math.max(descent, m.descent * style.size);
			gap = Math.max(gap, m.lineGap * style.size);
		};
		for (const it of line.items) if (it.kind === "text") consider(it.style);
		else ascent = Math.max(ascent, it.height);
		if (ascent === 0) consider(line.label && !line.items.length ? line.label.style : fallback);
		const natural = ascent + descent + gap;
		const rule = p.style.line;
		let height;
		let baseline;
		if (rule.rule === "auto") {
			height = natural * rule.value;
			baseline = ascent + (height - natural);
		} else if (rule.rule === "exact") {
			height = rule.value;
			baseline = Math.max(0, height - descent - gap);
		} else {
			height = Math.max(rule.value, natural);
			baseline = height - descent - gap;
		}
		Object.assign(line, {
			ascent,
			descent,
			gap,
			height,
			baseline
		});
	}
	layoutParagraph(p, width, fields) {
		const s = p.style;
		const atoms = this.atoms(p, fields);
		const fallback = p.inlines.find((i) => i.kind === "text")?.style ?? p.label?.style ?? FALLBACK_STYLE;
		const lines = [];
		const tab = this.model.defaultTab || 36;
		const newLine = (first) => {
			const start = first ? s.indentLeft + s.firstLine : s.indentLeft;
			return {
				items: [],
				width: 0,
				start,
				avail: Math.max(10, width - s.indentRight - start),
				ascent: 0,
				descent: 0,
				gap: 0,
				height: 0,
				baseline: 0,
				forcedEnd: false,
				pageBreakAfter: false,
				columnBreakAfter: false,
				notes: [],
				anchors: []
			};
		};
		let line = newLine(true);
		if (p.label) {
			const segs = this.fonts.segment(p.label.text, p.label.style);
			const lw = segs.reduce((w, sg) => w + sg.font.widthOfTextAtSize(sg.text, p.label.style.size), 0);
			line.label = {
				segs,
				style: p.label.style,
				x: 0
			};
			const offset = Math.max(s.indentLeft, line.start + lw + 3) - line.start;
			line.width = offset;
		}
		let pendingSpaces = [];
		const finish = (forced, pageBreak = false, columnBreak = false) => {
			while (line.items.length && line.items[line.items.length - 1].kind === "text" && line.items[line.items.length - 1].space) {
				const sp = line.items.pop();
				line.width -= sp.width;
			}
			line.forcedEnd = forced;
			line.pageBreakAfter = pageBreak;
			line.columnBreakAfter = columnBreak;
			this.lineMetrics(line, p, fallback);
			lines.push(line);
			line = newLine(false);
			pendingSpaces = [];
		};
		const place = (a) => {
			if (a.t === "text") {
				line.items.push({
					kind: "text",
					segs: a.segs,
					style: a.style,
					size: a.size,
					x: line.width,
					width: a.width,
					space: a.space
				});
				line.width += a.width;
			} else if (a.t === "image") {
				line.items.push({
					kind: "image",
					image: a.image,
					x: line.width,
					width: a.width,
					height: a.height
				});
				line.width += a.width;
			}
		};
		let i = 0;
		while (i < atoms.length) {
			const a = atoms[i];
			if (a.t === "break") {
				finish(true, a.page, a.column);
				i++;
				continue;
			}
			if (a.t === "note") {
				line.notes.push(a.blocks);
				i++;
				continue;
			}
			if (a.t === "anchor") {
				line.anchors.push(a.name);
				i++;
				continue;
			}
			if (a.t === "tab") {
				const pos = line.start + line.width;
				let w = 0;
				const stop = a.align ? {
					pos: a.align === "center" ? width / 2 : a.align === "right" ? width : 0,
					align: a.align
				} : s.tabs?.find((t) => t.pos > pos + .5);
				if (stop) {
					let follow = 0;
					for (let j = i + 1; j < atoms.length; j++) {
						const b = atoms[j];
						if (b.t === "tab" || b.t === "break") break;
						if (b.t === "text" || b.t === "image") follow += b.width;
					}
					w = (stop.align === "right" ? stop.pos - follow : stop.align === "center" ? stop.pos - follow / 2 : stop.pos) - pos;
				}
				if (a.align) w = Math.max(0, w);
				else if (w < 2) {
					const next = (Math.floor((pos - s.indentLeft) / tab + 1e-6) + 1) * tab + s.indentLeft;
					w = Math.max(next - pos, 2);
				}
				if (line.width + w > line.avail && line.items.length) finish(false);
				line.items.push({
					kind: "text",
					segs: [],
					style: a.style,
					size: a.style.size,
					x: line.width,
					width: w,
					space: false
				});
				line.width += w;
				pendingSpaces = [];
				i++;
				continue;
			}
			if (a.t === "text" && a.space) {
				pendingSpaces.push(a);
				i++;
				continue;
			}
			const word = [];
			while (i < atoms.length) {
				const b = atoms[i];
				if (b.t === "text" && !b.space || b.t === "image") {
					word.push(b);
					i++;
				} else break;
			}
			for (const w of word) if (w.t === "image" && w.width > line.avail) {
				const k = line.avail / w.width;
				w.width *= k;
				w.height *= k;
			}
			const spaceW = pendingSpaces.reduce((acc, sp) => acc + sp.width, 0);
			const wordW = word.reduce((acc, w) => acc + w.width, 0);
			if (line.items.length > 0 && line.width + spaceW + wordW > line.avail) finish(false);
			else pendingSpaces.forEach(place);
			pendingSpaces = [];
			if (wordW > line.avail && word.length) for (const w of word) {
				if (w.t !== "text") {
					const ww = w.t === "image" ? w.width : 0;
					if (line.width + ww > line.avail && line.items.length) finish(false);
					place(w);
					continue;
				}
				for (const seg of w.segs) for (const ch of seg.text) {
					const cw = seg.font.widthOfTextAtSize(ch, w.size);
					if (line.width + cw > line.avail && line.items.length) finish(false);
					place({
						...w,
						segs: [{
							text: ch,
							font: seg.font
						}],
						width: cw
					});
				}
			}
			else word.forEach(place);
		}
		finish(true);
		return lines;
	}
	drawLine(page, line, p, x0, top, width, first) {
		const s = p.style;
		if (this.recording) {
			for (const name of line.anchors) if (!this.dests.has(name)) this.dests.set(name, {
				page,
				x: x0,
				y: top
			});
			if (first && s.outline !== void 0 && !this.outlined.has(p)) {
				this.outlined.add(p);
				const title = p.inlines.map((i) => i.kind === "text" ? i.text : i.kind === "tab" || i.kind === "break" ? " " : "").join("").replace(/\u0001\w+\u0001/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
				if (title) this.outline.push({
					level: s.outline,
					title: p.label ? `${p.label.text} ${title}` : title,
					page,
					y: top
				});
			}
		}
		let offset = 0;
		let extraPerSpace = 0;
		const free = line.avail - line.width;
		if (s.align === "center") offset = free / 2;
		else if (s.align === "right") offset = free;
		else if (s.align === "justify" && !line.forcedEnd) {
			const spaces = line.items.filter((it) => it.kind === "text" && it.space).length;
			if (spaces > 0 && free > 0) extraPerSpace = free / spaces;
		}
		if (s.shading) page.drawRectangle({
			x: x0 + s.indentLeft,
			y: top - line.height,
			width: width - s.indentLeft - s.indentRight,
			height: line.height,
			color: color$1(s.shading)
		});
		const baseY = top - line.baseline;
		if (line.label) {
			let lx = x0 + line.start;
			for (const sg of line.label.segs) {
				page.drawText(sg.text, {
					x: lx,
					y: baseY,
					size: line.label.style.size,
					font: sg.font,
					color: color$1(line.label.style.color)
				});
				lx += sg.font.widthOfTextAtSize(sg.text, line.label.style.size);
			}
		}
		let shift = 0;
		const links = [];
		for (const it of line.items) {
			const x = x0 + line.start + offset + it.x + shift;
			if (it.kind !== "image" && it.style.link && it.width > 0) {
				const m = this.fonts.metrics(it.style);
				const w = it.width + (it.space ? extraPerSpace : 0);
				const last = links[links.length - 1];
				const top = baseY + m.ascent * it.style.size;
				const bottom = baseY - m.descent * it.style.size;
				if (last && last.url === it.style.link && x - last.x2 < it.style.size) {
					last.x2 = x + w;
					last.top = Math.max(last.top, top);
					last.bottom = Math.min(last.bottom, bottom);
				} else links.push({
					url: it.style.link,
					x1: x,
					x2: x + w,
					top,
					bottom
				});
			}
			if (it.kind === "image") {
				const img = this.images.get(it.image.bytes);
				if (img) page.drawImage(img, {
					x,
					y: baseY,
					width: it.width,
					height: it.height
				});
				continue;
			}
			const w = it.width + (it.space ? extraPerSpace : 0);
			if (it.space) shift += extraPerSpace;
			const st = it.style;
			const rise = st.vertAlign === "superscript" ? st.size * .33 : st.vertAlign === "subscript" ? -st.size * .14 : 0;
			if (st.highlight) {
				const m = this.fonts.metrics(st);
				page.drawRectangle({
					x,
					y: baseY - m.descent * st.size,
					width: w,
					height: (m.ascent + m.descent) * st.size,
					color: color$1(st.highlight)
				});
			}
			let tx = x;
			if (!it.space) for (const sg of it.segs) {
				if (sg.text) page.drawText(sg.text, {
					x: tx,
					y: baseY + rise,
					size: it.size,
					font: sg.font,
					color: color$1(st.color)
				});
				tx += sg.font.widthOfTextAtSize(sg.text, it.size);
			}
			if (st.underline && it.width > 0) page.drawLine({
				start: {
					x,
					y: baseY - st.size * .12
				},
				end: {
					x: x + w,
					y: baseY - st.size * .12
				},
				thickness: Math.max(.5, st.size * .05),
				color: color$1(st.color)
			});
			if (st.strike && it.width > 0) page.drawLine({
				start: {
					x,
					y: baseY + st.size * .28
				},
				end: {
					x: x + w,
					y: baseY + st.size * .28
				},
				thickness: Math.max(.5, st.size * .05),
				color: color$1(st.color)
			});
		}
		for (const l of links) if (l.url.startsWith("#")) this.internalLinks.push({
			page,
			name: l.url.slice(1),
			rect: [
				l.x1,
				l.bottom,
				l.x2,
				l.top
			]
		});
		else addLink(page, l.url, [
			l.x1,
			l.bottom,
			l.x2,
			l.top
		]);
	}
	paragraphSlices(p, width, fields, prev, next) {
		const s = p.style;
		const lines = this.layoutParagraph(p, width, fields);
		const slices = [];
		const sameStyleAsPrev = s.contextualSpacing && prev?.type === "paragraph" && prev.style.styleId === s.styleId;
		const sameStyleAsNext = s.contextualSpacing && next?.type === "paragraph" && next.style.styleId === s.styleId;
		if (s.spaceBefore > 0 && !sameStyleAsPrev) slices.push({
			height: s.spaceBefore,
			draw: () => {},
			spacer: true
		});
		lines.forEach((line, idx) => {
			slices.push({
				height: line.height,
				draw: (page, x, top) => this.drawLine(page, line, p, x, top, width, idx === 0),
				breakBefore: idx === 0 && s.pageBreakBefore,
				keepWithNext: s.keepNext || idx < lines.length - 1 && lines.length <= 3,
				...line.notes.length ? { notes: line.notes } : {}
			});
			if (line.pageBreakAfter) slices.push({
				height: 0,
				draw: () => {},
				pageBreak: true
			});
			if (line.columnBreakAfter) slices.push({
				height: 0,
				draw: () => {},
				columnBreak: true
			});
		});
		if (s.borderBottom) {
			const bb = s.borderBottom;
			slices.push({
				height: bb.width + 2,
				draw: (page, x, top) => page.drawLine({
					start: {
						x: x + s.indentLeft,
						y: top - 1
					},
					end: {
						x: x + width - s.indentRight,
						y: top - 1
					},
					thickness: bb.width,
					color: color$1(bb.color)
				})
			});
		}
		if (s.spaceAfter > 0 && !sameStyleAsNext) slices.push({
			height: s.spaceAfter,
			draw: () => {},
			spacer: true
		});
		return slices;
	}
	tableSlices(t, width, fields) {
		let cols = t.columns.length ? [...t.columns] : [];
		const gridCount = Math.max(cols.length, ...t.rows.map((r) => r.cells.reduce((n, c) => n + c.span, 0)));
		if (cols.length < gridCount) {
			const rest = Math.max(0, width - cols.reduce((a, b) => a + b, 0));
			const add = gridCount - cols.length;
			cols = [...cols, ...Array(add).fill(rest / add || width / gridCount)];
		}
		const total = cols.reduce((a, b) => a + b, 0) || width;
		const avail = width - t.indent;
		if (total > avail) cols = cols.map((c) => c * avail / total);
		const xs = cols.reduce((acc, c) => [...acc, acc[acc.length - 1] + c], [0]);
		const pad = t.cellPadding;
		return t.rows.map((row, rowIndex) => {
			let gi = 0;
			const cells = row.cells.map((cell) => {
				const x = xs[gi] ?? 0;
				const w = (xs[Math.min(gi + cell.span, xs.length - 1)] ?? width) - x;
				gi += cell.span;
				const content = cell.vMerge === "continue" ? [] : this.measureBlocks(cell.blocks, Math.max(10, w - pad.left - pad.right), fields);
				return {
					cell,
					x,
					w,
					content,
					h: content.reduce((a, s) => a + s.height, 0),
					gridIndex: gi - cell.span
				};
			});
			const height = Math.max(row.minHeight, ...cells.map((c) => c.h + pad.top + pad.bottom), 6);
			const next = t.rows[rowIndex + 1];
			const notes = cells.flatMap((c) => c.content.flatMap((sl) => sl.notes ?? []));
			return {
				height,
				...notes.length ? { notes } : {},
				header: row.header,
				keepWithNext: row.header,
				draw: (page, x0, top) => {
					const left = x0 + t.indent;
					for (const c of cells) if (c.cell.shading) page.drawRectangle({
						x: left + c.x,
						y: top - height,
						width: c.w,
						height,
						color: color$1(c.cell.shading)
					});
					for (const c of cells) {
						let y = top - pad.top;
						if (c.cell.vAlign === "center") y -= (height - pad.top - pad.bottom - c.h) / 2;
						else if (c.cell.vAlign === "bottom") y -= height - pad.top - pad.bottom - c.h;
						for (const s of c.content) {
							s.draw(page, left + c.x + pad.left, y);
							y -= s.height;
						}
					}
					const tableEdge = t.borders ? {
						width: .5,
						color: t.borderColor
					} : null;
					for (const c of cells) {
						const xL = left + c.x;
						const xR = xL + c.w;
						const continuesBelow = !!next?.cells.find((n, idx) => {
							let g = 0;
							for (let k = 0; k < idx; k++) g += next.cells[k].span;
							return g === c.gridIndex && n.vMerge === "continue";
						});
						const side = (k) => {
							const own = c.cell.borders?.[k];
							return own === void 0 ? tableEdge : own;
						};
						const line = (b, x1, y1, x2, y2) => {
							if (b) page.drawLine({
								start: {
									x: x1,
									y: y1
								},
								end: {
									x: x2,
									y: y2
								},
								thickness: b.width,
								color: color$1(b.color)
							});
						};
						if (c.cell.vMerge !== "continue") line(side("top"), xL, top, xR, top);
						if (!continuesBelow) line(side("bottom"), xL, top - height, xR, top - height);
						line(side("left"), xL, top, xL, top - height);
						line(side("right"), xR, top, xR, top - height);
					}
				}
			};
		}).map((slice, i, all) => {
			if (!slice.header) {
				const headers = all.slice(0, all.findIndex((x) => !x.header));
				if (headers.length && i >= headers.length) return {
					...slice,
					repeat: headers
				};
			}
			return slice;
		});
	}
	measureBlocks(blocks, width, fields = {}) {
		const out = [];
		let prev;
		blocks.forEach((b, idx) => {
			if (b.type === "paragraph") out.push(...this.paragraphSlices(b, width, fields, prev, blocks[idx + 1]));
			else if (b.type === "table") out.push(...this.tableSlices(b, width, fields));
			else out.push({
				height: 0,
				draw: () => {},
				pageBreak: true
			});
			prev = b;
		});
		return out;
	}
	/** Measured footnotes, without the space after their last paragraph. */
	noteSlices(notes, width) {
		return notes.flatMap((n) => this.measureBlocks(n, width).filter((sl, i, arr) => !(sl.spacer && i === arr.length - 1)));
	}
	/** The header and footer of a page: the first page's, an even page's, or the section's. */
	headerFooter(section, firstOfSection, pageNumber) {
		if (firstOfSection && section.first) return section.first;
		if (pageNumber % 2 === 0 && section.even) return section.even;
		return "header" in section || "footer" in section ? section : this.model;
	}
	/** Lays out the whole document into new pages of `doc` and returns the page count. */
	render() {
		const pages = [];
		const sections = this.model.sections;
		sections.forEach((section, sectionIndex) => {
			const setup = section.page;
			const contentWidth = setup.width - setup.margin.left - setup.margin.right;
			const cols = setup.columns && setup.columns.count > 1 ? setup.columns : {
				count: 1,
				space: 0
			};
			const colWidth = Math.max(36, (contentWidth - cols.space * (cols.count - 1)) / cols.count);
			const extent = (blocks) => blocks ? this.measureBlocks(blocks, contentWidth, {
				page: 1,
				total: 1
			}).filter((sl, i, arr) => !(sl.spacer && i === arr.length - 1)).reduce((a, sl) => a + sl.height, 0) : 0;
			const variants = [
				this.headerFooter(section, false, 1),
				section.first,
				section.even
			].filter((v) => !!v);
			const top = Math.min(setup.height - setup.margin.top, setup.height - this.model.headerDistance - Math.max(...variants.map((v) => extent(v.header))));
			const bottom = Math.max(setup.margin.bottom, this.model.footerDistance + Math.max(...variants.map((v) => extent(v.footer))));
			const slices = this.measureBlocks(section.blocks, colWidth);
			if (sectionIndex === sections.length - 1 && this.model.endnotes?.length) {
				slices.push({
					height: 20,
					draw: (pg, x, t) => pg.drawLine({
						start: {
							x,
							y: t - NOTE_GAP
						},
						end: {
							x: x + Math.min(144, colWidth),
							y: t - NOTE_GAP
						},
						thickness: .5,
						color: (0, import_cjs.rgb)(0, 0, 0)
					})
				});
				slices.push(...this.noteSlices(this.model.endnotes, colWidth));
			}
			let page;
			let col = 0;
			let y = top;
			let areaNotes = [];
			let notesHeight = 0;
			let carry = [];
			const colX = () => setup.margin.left + col * (colWidth + cols.space);
			const limit = () => bottom + (areaNotes.length ? notesHeight + NOTE_GAP : 0);
			const flushNotes = () => {
				if (!areaNotes.length) return;
				const x = colX();
				const lineY = bottom + notesHeight + NOTE_GAP / 2;
				page.drawLine({
					start: {
						x,
						y: lineY
					},
					end: {
						x: x + Math.min(144, colWidth),
						y: lineY
					},
					thickness: .5,
					color: (0, import_cjs.rgb)(0, 0, 0)
				});
				let ny = bottom + notesHeight;
				for (const n of areaNotes) {
					n.draw(page, x, ny);
					ny -= n.height;
				}
				areaNotes = [];
				notesHeight = 0;
			};
			const takeCarry = () => {
				areaNotes = carry;
				notesHeight = carry.reduce((a, n) => a + n.height, 0);
				carry = [];
			};
			const newPage = () => {
				if (page) flushNotes();
				page = this.doc.addPage([setup.width, setup.height]);
				pages.push({
					page,
					section,
					first: !pages.some((p) => p.section === section)
				});
				col = 0;
				y = top;
				takeCarry();
			};
			const advance = () => {
				if (col < cols.count - 1) {
					flushNotes();
					col++;
					y = top;
					takeCarry();
				} else newPage();
			};
			newPage();
			const atTop = () => y === top;
			const drawSlice = (s) => {
				if (s.height > top - bottom) this.warnings.add("CONTENT_TALLER_THAN_PAGE");
				s.draw(page, colX(), y);
				y -= s.height;
			};
			this.recording = true;
			for (let k = 0; k < slices.length; k++) {
				const s = slices[k];
				if (s.pageBreak) {
					if (!(atTop() && col === 0)) newPage();
					continue;
				}
				if (s.columnBreak) {
					if (cols.count > 1) advance();
					else if (!atTop()) newPage();
					continue;
				}
				if (s.breakBefore && !atTop()) newPage();
				if (s.spacer && atTop()) continue;
				let broke = false;
				if (s.keepWithNext && !atTop()) {
					let need = s.height;
					for (let j = k + 1; j < slices.length && j < k + 6; j++) {
						const n = slices[j];
						need += n.height;
						if (!n.spacer && !n.keepWithNext) break;
					}
					if (y - need < limit() && need < top - bottom) {
						advance();
						broke = true;
					}
				}
				let notes = s.notes ? this.noteSlices(s.notes, colWidth) : [];
				const fitting = () => {
					const room = y - s.height - limit() - (areaNotes.length ? 0 : NOTE_GAP) + .01;
					let k = 0;
					for (let h = 0; k < notes.length && h + notes[k].height <= room; k++) h += notes[k].height;
					return k;
				};
				if (!atTop() && (y - s.height < limit() - .01 || notes.length && fitting() === 0)) {
					advance();
					broke = true;
					if (s.spacer) continue;
				}
				if (notes.length) {
					const k = fitting();
					carry.push(...notes.slice(k));
					notes = notes.slice(0, k);
				}
				if (broke && s.repeat) s.repeat.forEach(drawSlice);
				drawSlice(s);
				if (notes.length) {
					areaNotes.push(...notes);
					notesHeight += notes.reduce((a, n) => a + n.height, 0);
				}
			}
			flushNotes();
			if (carry.length) {
				newPage();
				flushNotes();
			}
			this.recording = false;
		});
		const total = pages.length;
		pages.forEach(({ page: pg, section, first }, idx) => {
			const setup = section.page;
			const contentWidth = setup.width - setup.margin.left - setup.margin.right;
			const fields = {
				page: idx + 1,
				total
			};
			const { header, footer } = this.headerFooter(section, first, idx + 1);
			if (header) {
				let hy = setup.height - this.model.headerDistance;
				for (const s of this.measureBlocks(header, contentWidth, fields)) {
					s.draw(pg, setup.margin.left, hy);
					hy -= s.height;
				}
			}
			if (footer) {
				const fs = this.measureBlocks(footer, contentWidth, fields).filter((s, i, arr) => !(s.spacer && i === arr.length - 1));
				let fy = this.model.footerDistance + fs.reduce((a, s) => a + s.height, 0);
				for (const s of fs) {
					s.draw(pg, setup.margin.left, fy);
					fy -= s.height;
				}
			}
		});
		for (const l of this.internalLinks) {
			const dest = this.dests.get(l.name) ?? (l.name === "_top" && pages[0] ? {
				page: pages[0].page,
				x: 0,
				y: pages[0].page.getHeight()
			} : void 0);
			if (dest) addGoTo(l.page, dest.page.ref, dest.y, l.rect);
			else this.warnings.add("INTERNAL_LINKS_SKIPPED");
		}
		if (this.outline.length) writeOutline(this.doc, this.outline);
		return total;
	}
};
/**
* A URI as the PDF stores it: 7-bit ASCII, so other characters are percent-encoded (UTF-8), and written as a
* hex string, so parentheses and backslashes in the address cannot break the file.
*/
function uriString(url) {
	let ascii = "";
	for (const ch of url) ascii += /[\x21-\x7e]/.test(ch) ? ch : encodeURIComponent(ch);
	return import_cjs.PDFHexString.of([...ascii].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join(""));
}
/** A link annotation that opens `url`, over `rect` (x1, y1, x2, y2), with no visible border. */
function addLink(page, url, rect) {
	const ctx = page.doc.context;
	const annot = ctx.register(ctx.obj({
		Type: "Annot",
		Subtype: "Link",
		Rect: rect,
		Border: [
			0,
			0,
			0
		],
		P: page.ref,
		A: {
			Type: "Action",
			S: "URI",
			URI: uriString(url)
		}
	}));
	const annots = page.node.lookupMaybe(import_cjs.PDFName.of("Annots"), import_cjs.PDFArray);
	if (annots) annots.push(annot);
	else page.node.set(import_cjs.PDFName.of("Annots"), ctx.obj([annot]));
}
/** A link annotation that jumps to a place in this PDF: the top of `y` on the page `target`. */
function addGoTo(page, target, y, rect) {
	const ctx = page.doc.context;
	const annot = ctx.register(ctx.obj({
		Type: "Annot",
		Subtype: "Link",
		Rect: rect,
		Border: [
			0,
			0,
			0
		],
		P: page.ref,
		Dest: [
			target,
			"XYZ",
			null,
			y,
			null
		]
	}));
	const annots = page.node.lookupMaybe(import_cjs.PDFName.of("Annots"), import_cjs.PDFArray);
	if (annots) annots.push(annot);
	else page.node.set(import_cjs.PDFName.of("Annots"), ctx.obj([annot]));
}
/**
* The PDF's bookmarks panel, from the document's headings: each entry nests under the nearest heading of a
* higher level before it, and opens at its heading.
*/
function writeOutline(doc, entries) {
	const ctx = doc.context;
	const root = {
		ref: ctx.nextRef(),
		level: -1,
		title: "",
		page: entries[0].page,
		y: 0,
		children: []
	};
	const stack = [root];
	for (const e of entries) {
		while (stack.length > 1 && stack[stack.length - 1].level >= e.level) stack.pop();
		const parent = stack[stack.length - 1];
		const node = {
			...e,
			ref: ctx.nextRef(),
			children: [],
			parent
		};
		parent.children.push(node);
		stack.push(node);
	}
	const count = (n) => n.children.reduce((a, c) => a + 1 + count(c), 0);
	const write = (n) => {
		n.children.forEach((c, i) => {
			const dict = ctx.obj({
				Title: import_cjs.PDFHexString.fromText(c.title),
				Parent: n.ref,
				Dest: [
					c.page.ref,
					"XYZ",
					null,
					c.y,
					null
				]
			});
			if (i > 0) dict.set(import_cjs.PDFName.of("Prev"), n.children[i - 1].ref);
			if (i < n.children.length - 1) dict.set(import_cjs.PDFName.of("Next"), n.children[i + 1].ref);
			if (c.children.length) {
				dict.set(import_cjs.PDFName.of("First"), c.children[0].ref);
				dict.set(import_cjs.PDFName.of("Last"), c.children[c.children.length - 1].ref);
				dict.set(import_cjs.PDFName.of("Count"), ctx.obj(count(c)));
			}
			ctx.assign(c.ref, dict);
			write(c);
		});
	};
	write(root);
	ctx.assign(root.ref, ctx.obj({
		Type: "Outlines",
		First: root.children[0].ref,
		Last: root.children[root.children.length - 1].ref,
		Count: count(root)
	}));
	doc.catalog.set(import_cjs.PDFName.of("Outlines"), root.ref);
}

// packages/office/dist/parse.js
var import_lib = require_lib$1();
const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
function parseXml(text) {
	return new import_lib.DOMParser({ onError: () => void 0 }).parseFromString(text, "text/xml");
}
function kids(el, name) {
	if (!el) return [];
	const out = [];
	for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && (!name || n.localName === name)) out.push(n);
	return out;
}
const kid = (el, name) => kids(el, name)[0];
function attr(el, name) {
	if (!el) return void 0;
	const v = el.getAttributeNS(W_NS, name) || el.getAttribute(`w:${name}`) || el.getAttribute(name);
	return v === null || v === "" ? void 0 : v;
}
function rAttr(el, name) {
	if (!el) return void 0;
	return el.getAttributeNS(R_NS, name) || el.getAttribute(`r:${name}`) || void 0;
}
/** First descendant with this local name (depth-first). */
/**
* Children named `name`, looking through the wrappers Word puts around rows and cells: content
* controls (sdt → sdtContent) and custom XML, nested to any depth.
*/
function unwrapped(el, name) {
	const out = [];
	for (const c of kids(el)) if (c.localName === name) out.push(c);
	else if (c.localName === "sdt") out.push(...unwrapped(kid(c, "sdtContent"), name));
	else if (c.localName === "customXml") out.push(...unwrapped(c, name));
	return out;
}
function find(el, name) {
	if (!el) return void 0;
	for (const c of kids(el)) {
		if (c.localName === name) return c;
		const deep = find(c, name);
		if (deep) return deep;
	}
}
/** Toggle properties: <w:b/> is on; w:val="0"/"false"/"none" is off. */
function toggle(el) {
	if (!el) return void 0;
	const v = attr(el, "val");
	return !(v === "0" || v === "false" || v === "off" || v === "none");
}
const twip = (v) => v === void 0 ? void 0 : Number(v) / 20;
const HIGHLIGHT = {
	yellow: "FFFF00",
	green: "00FF00",
	cyan: "00FFFF",
	magenta: "FF00FF",
	blue: "0000FF",
	red: "FF0000",
	darkBlue: "000080",
	darkCyan: "008080",
	darkGreen: "008000",
	darkMagenta: "800080",
	darkRed: "800000",
	darkYellow: "808000",
	darkGray: "808080",
	lightGray: "C0C0C0",
	black: "000000",
	white: "FFFFFF"
};
function readRPr(rPr) {
	const p = {};
	if (!rPr) return p;
	const fonts = kid(rPr, "rFonts");
	if (fonts) {
		const name = attr(fonts, "ascii") ?? attr(fonts, "hAnsi");
		const theme = attr(fonts, "asciiTheme") ?? attr(fonts, "hAnsiTheme");
		if (name) p.font = name;
		else if (theme) p.fontTheme = theme.startsWith("major") ? "major" : "minor";
	}
	const sz = attr(kid(rPr, "sz"), "val");
	if (sz) p.size = Number(sz) / 2;
	const b = toggle(kid(rPr, "b"));
	if (b !== void 0) p.bold = b;
	const i = toggle(kid(rPr, "i"));
	if (i !== void 0) p.italic = i;
	const u = kid(rPr, "u");
	if (u) p.underline = attr(u, "val") !== "none";
	const s = toggle(kid(rPr, "strike")) ?? toggle(kid(rPr, "dstrike"));
	if (s !== void 0) p.strike = s;
	const caps = toggle(kid(rPr, "caps")) ?? toggle(kid(rPr, "smallCaps"));
	if (caps !== void 0) p.caps = caps;
	const color = attr(kid(rPr, "color"), "val");
	if (color && /^[0-9a-f]{6}$/i.test(color)) p.color = color.toUpperCase();
	else if (color === "auto") p.color = "auto";
	const hl = attr(kid(rPr, "highlight"), "val");
	if (hl && HIGHLIGHT[hl]) p.highlight = HIGHLIGHT[hl];
	const shd = attr(kid(rPr, "shd"), "fill");
	if (shd && /^[0-9a-f]{6}$/i.test(shd) && !p.highlight) p.highlight = shd.toUpperCase();
	const va = attr(kid(rPr, "vertAlign"), "val");
	if (va === "superscript" || va === "subscript") p.vertAlign = va;
	const rs = attr(kid(rPr, "rStyle"), "val");
	if (rs) p.charStyle = rs;
	if (toggle(kid(rPr, "vanish"))) p.size = 0;
	return p;
}
function readPPr(pPr) {
	const p = {};
	if (!pPr) return p;
	const jc = attr(kid(pPr, "jc"), "val");
	if (jc) p.align = jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : jc === "both" || jc === "distribute" ? "justify" : "left";
	const sp = kid(pPr, "spacing");
	if (sp) {
		const before = twip(attr(sp, "before"));
		if (before !== void 0) p.spaceBefore = before;
		const after = twip(attr(sp, "after"));
		if (after !== void 0) p.spaceAfter = after;
		if (attr(sp, "beforeAutospacing") === "1") p.spaceBefore = 14;
		if (attr(sp, "afterAutospacing") === "1") p.spaceAfter = 14;
		const line = attr(sp, "line");
		if (line) {
			const rule = attr(sp, "lineRule") ?? "auto";
			p.line = rule === "auto" ? {
				rule: "auto",
				value: Number(line) / 240
			} : {
				rule: rule === "exact" ? "exact" : "atLeast",
				value: Number(line) / 20
			};
		}
	}
	const ind = kid(pPr, "ind");
	if (ind) {
		const left = twip(attr(ind, "left") ?? attr(ind, "start"));
		if (left !== void 0) p.indentLeft = left;
		const right = twip(attr(ind, "right") ?? attr(ind, "end"));
		if (right !== void 0) p.indentRight = right;
		const first = twip(attr(ind, "firstLine"));
		if (first !== void 0) p.firstLine = first;
		const hanging = twip(attr(ind, "hanging"));
		if (hanging !== void 0) p.firstLine = -hanging;
	}
	const tabs = kids(kid(pPr, "tabs"), "tab").map((t) => ({
		pos: twip(attr(t, "pos")) ?? NaN,
		val: attr(t, "val") ?? "left"
	})).filter((t) => Number.isFinite(t.pos));
	if (tabs.length) p.tabs = tabs;
	const pb = toggle(kid(pPr, "pageBreakBefore"));
	if (pb !== void 0) p.pageBreakBefore = pb;
	const kn = toggle(kid(pPr, "keepNext"));
	if (kn !== void 0) p.keepNext = kn;
	const cs = toggle(kid(pPr, "contextualSpacing"));
	if (cs !== void 0) p.contextualSpacing = cs;
	const numPr = kid(pPr, "numPr");
	if (numPr) {
		const numId = attr(kid(numPr, "numId"), "val");
		if (numId !== void 0) p.numId = numId;
		const ilvl = attr(kid(numPr, "ilvl"), "val");
		if (ilvl !== void 0) p.ilvl = Number(ilvl);
	}
	const shd = attr(kid(pPr, "shd"), "fill");
	if (shd && /^[0-9a-f]{6}$/i.test(shd)) p.shading = shd.toUpperCase();
	const bottom = kid(kid(pPr, "pBdr"), "bottom");
	if (bottom && attr(bottom, "val") !== "none" && attr(bottom, "val") !== "nil") {
		const c = attr(bottom, "color");
		p.borderBottom = {
			width: Number(attr(bottom, "sz") ?? 4) / 8,
			color: c && c !== "auto" ? c : "000000"
		};
	}
	const ps = attr(kid(pPr, "pStyle"), "val");
	if (ps) p.styleId = ps;
	const ol = attr(kid(pPr, "outlineLvl"), "val");
	if (ol !== void 0 && /^\d$/.test(ol)) p.outline = Number(ol);
	return p;
}
const clean$1 = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== void 0));
var Context = class {
	files;
	styles = /* @__PURE__ */ new Map();
	defaultParaStyle;
	docRPr = {};
	docPPr = {};
	theme = {
		major: "Calibri Light",
		minor: "Calibri"
	};
	abstract = /* @__PURE__ */ new Map();
	nums = /* @__PURE__ */ new Map();
	counters = /* @__PURE__ */ new Map();
	defaultTab = 36;
	/** Word compatibility mode: 15 = Word 2013+. Older modes shift tables left by their cell padding. */
	compatMode = 14;
	/** Paragraph/run properties from the enclosing table's style, applied to cell paragraphs in the default style. */
	cellStyle = null;
	warnings = /* @__PURE__ */ new Set();
	/** Complex field state across runs: inside the instruction part, or showing a PAGE/NUMPAGES result. */
	field = null;
	/** The address of the w:hyperlink being read, if any. */
	link;
	/** Headers and footers differ on odd and even pages (settings.xml). */
	evenAndOdd = false;
	footnoteFmt = "decimal";
	endnoteFmt = "lowerRoman";
	/** Footnote and endnote bodies by id, with the part they live in (for their images and links). */
	notes = {
		footnote: void 0,
		endnote: void 0
	};
	noteCount = {
		footnote: 0,
		endnote: 0
	};
	/** The mark of the note being read: its w:footnoteRef prints it. */
	noteMark = null;
	endnotes = [];
	/** Text box content found in the paragraph being read; it goes right after that paragraph. */
	floating = [];
	constructor(files) {
		this.files = files;
	}
	text(path) {
		const f = this.files[path];
		return f ? strFromU8(f) : void 0;
	}
	styleChain(id) {
		const chain = [];
		const seen = /* @__PURE__ */ new Set();
		while (id && !seen.has(id)) {
			seen.add(id);
			const s = this.styles.get(id);
			if (!s) break;
			chain.unshift(s);
			id = s.basedOn;
		}
		return chain;
	}
	resolveFont(p) {
		if (p.font) return p.font;
		if (p.fontTheme) return this.theme[p.fontTheme];
	}
};
function loadStyles(ctx) {
	const theme = ctx.text("word/theme/theme1.xml");
	if (theme) {
		const doc = parseXml(theme).documentElement;
		const major = attr(kid(find(doc, "majorFont"), "latin"), "typeface");
		const minor = attr(kid(find(doc, "minorFont"), "latin"), "typeface");
		if (major) ctx.theme.major = major;
		if (minor) ctx.theme.minor = minor;
	}
	const settings = ctx.text("word/settings.xml");
	if (settings) {
		const root = parseXml(settings).documentElement;
		const tab = attr(find(root, "defaultTabStop"), "val");
		if (tab) ctx.defaultTab = Number(tab) / 20 || 36;
		ctx.evenAndOdd = !!toggle(kid(root, "evenAndOddHeaders"));
		ctx.footnoteFmt = attr(kid(kid(root, "footnotePr"), "numFmt"), "val") ?? ctx.footnoteFmt;
		ctx.endnoteFmt = attr(kid(kid(root, "endnotePr"), "numFmt"), "val") ?? ctx.endnoteFmt;
		for (const cs of kids(find(root, "compat"), "compatSetting")) if (attr(cs, "name") === "compatibilityMode") ctx.compatMode = Number(attr(cs, "val") ?? 15);
	}
	const stylesXml = ctx.text("word/styles.xml");
	if (stylesXml) {
		const root = parseXml(stylesXml).documentElement;
		const defaults = kid(root, "docDefaults");
		ctx.docRPr = readRPr(kid(kid(defaults, "rPrDefault"), "rPr"));
		ctx.docPPr = readPPr(kid(kid(defaults, "pPrDefault"), "pPr"));
		for (const s of kids(root, "style")) {
			const id = attr(s, "styleId");
			if (!id) continue;
			const type = attr(s, "type") ?? "paragraph";
			const def = {
				type,
				name: attr(kid(s, "name"), "val"),
				basedOn: attr(kid(s, "basedOn"), "val"),
				ppr: readPPr(kid(s, "pPr")),
				rpr: readRPr(kid(s, "rPr"))
			};
			const tblBorders = kid(kid(s, "tblPr"), "tblBorders");
			if (tblBorders) def.borders = readBorders(tblBorders);
			ctx.styles.set(id, def);
			if (type === "paragraph" && attr(s, "default") === "1") ctx.defaultParaStyle = id;
		}
	}
	const numbering = ctx.text("word/numbering.xml");
	if (numbering) {
		const root = parseXml(numbering).documentElement;
		for (const a of kids(root, "abstractNum")) {
			const levels = /* @__PURE__ */ new Map();
			for (const l of kids(a, "lvl")) levels.set(Number(attr(l, "ilvl") ?? 0), {
				start: Number(attr(kid(l, "start"), "val") ?? 1),
				fmt: attr(kid(l, "numFmt"), "val") ?? "decimal",
				text: attr(kid(l, "lvlText"), "val") ?? "",
				ppr: readPPr(kid(l, "pPr")),
				rpr: readRPr(kid(l, "rPr"))
			});
			ctx.abstract.set(attr(a, "abstractNumId") ?? "", levels);
		}
		for (const n of kids(root, "num")) {
			const overrides = /* @__PURE__ */ new Map();
			for (const o of kids(n, "lvlOverride")) {
				const start = attr(kid(o, "startOverride"), "val");
				if (start !== void 0) overrides.set(Number(attr(o, "ilvl") ?? 0), Number(start));
			}
			ctx.nums.set(attr(n, "numId") ?? "", {
				abstractId: attr(kid(n, "abstractNumId"), "val") ?? "",
				overrides
			});
		}
	}
}
function readBorders(el) {
	let on = false;
	let color = "000000";
	for (const b of kids(el)) {
		const v = attr(b, "val");
		if (v && v !== "nil" && v !== "none") {
			on = true;
			const c = attr(b, "color");
			if (c && c !== "auto") color = c;
		}
	}
	return {
		on,
		color
	};
}
function roman(n) {
	const map = [
		[1e3, "m"],
		[900, "cm"],
		[500, "d"],
		[400, "cd"],
		[100, "c"],
		[90, "xc"],
		[50, "l"],
		[40, "xl"],
		[10, "x"],
		[9, "ix"],
		[5, "v"],
		[4, "iv"],
		[1, "i"]
	];
	let out = "";
	for (const [v, s] of map) while (n >= v) {
		out += s;
		n -= v;
	}
	return out;
}
function letters(n) {
	let s = "";
	while (n > 0) {
		n--;
		s = String.fromCharCode(97 + n % 26) + s;
		n = Math.floor(n / 26);
	}
	return s;
}
function formatNumber(n, fmt) {
	switch (fmt) {
		case "lowerLetter": return letters(n);
		case "upperLetter": return letters(n).toUpperCase();
		case "lowerRoman": return roman(n);
		case "upperRoman": return roman(n).toUpperCase();
		case "decimalZero": return n < 10 ? `0${n}` : String(n);
		case "none": return "";
		default: return String(n);
	}
}
/** Word bullets often use private-use characters from the Symbol/Wingdings fonts. */
function bulletText(text) {
	return [...text].map((c) => {
		const cp = c.codePointAt(0);
		if (cp >= 61440 && cp <= 61695) return cp === 61551 ? "○" : cp === 61607 || cp === 61550 ? "▪" : "•";
		if (cp === 9679) return "•";
		return c;
	}).join("");
}
function listLabel(ctx, numId, ilvl) {
	const num = ctx.nums.get(numId);
	if (!num || numId === "0") return void 0;
	const levels = ctx.abstract.get(num.abstractId);
	const level = levels?.get(ilvl);
	if (!levels || !level) return void 0;
	const counters = ctx.counters.get(numId) ?? [];
	const startOf = (l) => num.overrides.get(l) ?? levels.get(l)?.start ?? 1;
	counters[ilvl] = counters[ilvl] === void 0 ? startOf(ilvl) : counters[ilvl] + 1;
	for (let l = ilvl + 1; l < 9; l++) counters[l] = void 0;
	ctx.counters.set(numId, counters);
	if (level.fmt === "bullet") return {
		text: bulletText(level.text),
		level
	};
	return {
		text: level.text.replace(/%(\d)/g, (_, d) => {
			const l = Number(d) - 1;
			return formatNumber(counters[l] ?? startOf(l), levels.get(l)?.fmt ?? "decimal");
		}),
		level
	};
}
/** Links that become clickable in the PDF: the web and e-mail. Anything else (file:, javascript:) stays plain text. */
const LINK_SCHEME = /^(https?:\/\/|mailto:)/i;
function loadPart(ctx, partPath) {
	const dir = partPath.slice(0, partPath.lastIndexOf("/"));
	const relsPath = `${dir}/_rels/${partPath.slice(dir.length + 1)}.rels`;
	const rels = /* @__PURE__ */ new Map();
	const links = /* @__PURE__ */ new Map();
	const xml = ctx.text(relsPath);
	if (xml) for (const r of kids(parseXml(xml).documentElement, "Relationship")) {
		const id = r.getAttribute("Id");
		const target = r.getAttribute("Target");
		if (!id || !target) continue;
		if (r.getAttribute("TargetMode") === "External") {
			if (/\/hyperlink$/.test(r.getAttribute("Type") ?? "")) links.set(id, target);
			continue;
		}
		rels.set(id, target.startsWith("/") ? target.slice(1) : normalize(`${dir}/${target}`));
	}
	return {
		path: partPath,
		rels,
		links
	};
}
/** The address a hyperlink keeps in the PDF, or undefined (with a warning) when it cannot be one. */
function linkTarget(ctx, url, anchor) {
	if (url && LINK_SCHEME.test(url.trim())) return url.trim();
	if (url) ctx.warnings.add("LINK_SCHEME_SKIPPED");
	else if (anchor) return `#${anchor}`;
}
function normalize(p) {
	const out = [];
	for (const seg of p.split("/")) if (seg === "..") out.pop();
	else if (seg !== "." && seg !== "") out.push(seg);
	return out.join("/");
}
function paragraphStyle(ctx, pp, styleId) {
	const chain = ctx.styleChain(styleId ?? ctx.defaultParaStyle);
	const merged = { ...clean$1(ctx.docPPr) };
	let runBase = { ...clean$1(ctx.docRPr) };
	for (const s of chain) {
		Object.assign(merged, clean$1(s.ppr));
		runBase = {
			...runBase,
			...clean$1(s.rpr)
		};
		if (s.rpr.font) delete runBase.fontTheme;
	}
	const effectiveStyle = styleId ?? ctx.defaultParaStyle;
	if (ctx.cellStyle && (effectiveStyle === ctx.defaultParaStyle || effectiveStyle === void 0)) {
		Object.assign(merged, clean$1(ctx.cellStyle.ppr));
		runBase = {
			...runBase,
			...clean$1(ctx.cellStyle.rpr)
		};
	}
	Object.assign(merged, clean$1(pp));
	const stops = /* @__PURE__ */ new Map();
	const levels = [
		ctx.docPPr,
		...chain.map((s) => s.ppr),
		...ctx.cellStyle && (effectiveStyle === ctx.defaultParaStyle || effectiveStyle === void 0) ? [ctx.cellStyle.ppr] : [],
		pp
	];
	for (const level of levels) for (const t of level.tabs ?? []) {
		const key = Math.round(t.pos * 20);
		if (t.val === "clear") stops.delete(key);
		else if (t.val !== "bar" && t.val !== "num") stops.set(key, t.val === "center" ? "center" : t.val === "right" || t.val === "end" || t.val === "decimal" ? "right" : "left");
	}
	const tabs = [...stops.entries()].sort((a, b) => a[0] - b[0]).map(([k, align]) => ({
		pos: k / 20,
		align
	}));
	return {
		style: {
			align: merged.align ?? "left",
			spaceBefore: merged.spaceBefore ?? 0,
			spaceAfter: merged.spaceAfter ?? 0,
			line: merged.line ?? {
				rule: "auto",
				value: 1
			},
			indentLeft: merged.indentLeft ?? 0,
			indentRight: merged.indentRight ?? 0,
			firstLine: merged.firstLine ?? 0,
			pageBreakBefore: merged.pageBreakBefore ?? false,
			keepNext: merged.keepNext ?? false,
			contextualSpacing: merged.contextualSpacing ?? false,
			styleId: styleId ?? ctx.defaultParaStyle,
			...outlineLevel(ctx, merged, styleId) !== void 0 ? { outline: outlineLevel(ctx, merged, styleId) } : {},
			shading: merged.shading,
			borderBottom: merged.borderBottom,
			...tabs.length ? { tabs } : {}
		},
		runBase
	};
}
/** Outline level from w:outlineLvl (9 is body text), else from a built-in "heading N" style name. */
function outlineLevel(ctx, merged, styleId) {
	if (merged.outline !== void 0) return merged.outline < 9 ? merged.outline : void 0;
	for (const s of ctx.styleChain(styleId).reverse()) {
		const m = /^heading ([1-9])$/i.exec(s.name ?? "");
		if (m) return Number(m[1]) - 1;
	}
}
function finalizeRun(ctx, base, direct) {
	let props = { ...base };
	const charStyle = direct.charStyle;
	for (const s of ctx.styleChain(charStyle)) {
		props = {
			...props,
			...clean$1(s.rpr)
		};
		if (s.rpr.font) delete props.fontTheme;
	}
	props = {
		...props,
		...clean$1(direct)
	};
	if (direct.font) delete props.fontTheme;
	const font = ctx.resolveFont(props) ?? "Times New Roman";
	const autoColor = !props.color || props.color === "auto";
	return {
		font,
		size: props.size ?? 10,
		bold: props.bold ?? false,
		italic: props.italic ?? false,
		underline: props.underline ?? false,
		strike: props.strike ?? false,
		color: autoColor ? "000000" : props.color,
		autoColor,
		highlight: props.highlight,
		vertAlign: props.vertAlign,
		caps: props.caps ?? false
	};
}
function readImage(ctx, part, drawing) {
	const extent = find(drawing, "extent");
	const blip = find(drawing, "blip");
	readTextBoxes(ctx, part, drawing);
	if (!blip) return void 0;
	if (kid(drawing, "anchor")) ctx.warnings.add("FLOATING_IMAGE_INLINED");
	const target = part.rels.get(rAttr(blip, "embed") ?? "");
	const bytes = target ? ctx.files[target] : void 0;
	if (!bytes) return void 0;
	const format = bytes[0] === 137 && bytes[1] === 80 ? "png" : bytes[0] === 255 && bytes[1] === 216 ? "jpg" : void 0;
	if (!format) {
		ctx.warnings.add("UNSUPPORTED_IMAGE_FORMAT");
		return;
	}
	const cx = Number(extent?.getAttribute("cx") ?? 0) / 12700;
	const cy = Number(extent?.getAttribute("cy") ?? 0) / 12700;
	if (!cx || !cy) return void 0;
	return {
		kind: "image",
		bytes,
		format,
		width: cx,
		height: cy
	};
}
/** Text boxes keep their text: it is laid out after the paragraph that anchors them, in reading order. */
function readTextBoxes(ctx, part, shape) {
	const boxes = [];
	const walk = (el) => {
		for (const c of kids(el)) if (c.localName === "txbxContent") boxes.push(c);
		else walk(c);
	};
	walk(shape);
	if (!boxes.length) return;
	for (const box of boxes) {
		const outer = {
			field: ctx.field,
			link: ctx.link,
			cell: ctx.cellStyle,
			floating: ctx.floating
		};
		ctx.field = null;
		ctx.link = void 0;
		ctx.cellStyle = null;
		ctx.floating = [];
		const blocks = readBlocks(ctx, part, box);
		const nested = ctx.floating;
		Object.assign(ctx, {
			field: outer.field,
			link: outer.link,
			cellStyle: outer.cell,
			floating: outer.floating
		});
		ctx.floating.push(...blocks, ...nested);
	}
	ctx.warnings.add("TEXTBOX_INLINED");
}
/** The mark of the next footnote or endnote, and its content laid out from the notes part. */
function readNote(ctx, kind, id, custom) {
	const n = ++ctx.noteCount[kind];
	const mark = custom ? "" : formatNumber(n, kind === "footnote" ? ctx.footnoteFmt : ctx.endnoteFmt);
	const notes = ctx.notes[kind];
	const el = id !== void 0 ? notes?.byId.get(id) : void 0;
	if (!notes || !el) return { mark };
	const outer = {
		field: ctx.field,
		link: ctx.link,
		cell: ctx.cellStyle,
		floating: ctx.floating,
		mark: ctx.noteMark
	};
	ctx.field = null;
	ctx.link = void 0;
	ctx.cellStyle = null;
	ctx.floating = [];
	ctx.noteMark = mark;
	const blocks = readBlocks(ctx, notes.part, el);
	Object.assign(ctx, {
		field: outer.field,
		link: outer.link,
		cellStyle: outer.cell,
		floating: outer.floating,
		noteMark: outer.mark
	});
	return {
		mark,
		blocks
	};
}
function readRunContent(ctx, part, r, base, out) {
	const style = finalizeRun(ctx, base, readRPr(kid(r, "rPr")));
	const link = ctx.field?.phase === "result" ? ctx.field.link ?? ctx.link : ctx.link;
	if (link) style.link = link;
	if (style.size === 0) return;
	const push = (text) => {
		if (ctx.field?.phase === "instr") return;
		if (ctx.field?.phase === "result" && ctx.field.dynamic) return;
		if (!text) return;
		if (style.caps) text = text.toUpperCase();
		const last = out[out.length - 1];
		if (last?.kind === "text" && last.style === style) last.text += text;
		else out.push({
			kind: "text",
			text,
			style
		});
	};
	for (const c of kids(r)) switch (c.localName) {
		case "t":
			push(c.textContent ?? "");
			break;
		case "tab":
			if (!ctx.field || ctx.field.phase === "result") out.push({
				kind: "tab",
				style
			});
			break;
		case "ptab": {
			const align = attr(c, "alignment");
			if (!ctx.field || ctx.field.phase === "result") out.push({
				kind: "tab",
				style,
				align: align === "center" || align === "right" ? align : "left"
			});
			break;
		}
		case "br": {
			const type = attr(c, "type");
			if (type === "page") out.push({
				kind: "break",
				style: {
					...style,
					size: -1
				}
			});
			else if (type === "column") out.push({
				kind: "break",
				style: {
					...style,
					size: -2
				}
			});
			else out.push({
				kind: "break",
				style
			});
			break;
		}
		case "cr":
			out.push({
				kind: "break",
				style
			});
			break;
		case "noBreakHyphen":
			push("-");
			break;
		case "softHyphen": break;
		case "sym":
			push("•");
			break;
		case "fldChar": {
			const t = attr(c, "fldCharType");
			if (t === "begin") ctx.field = {
				phase: "instr",
				instr: ""
			};
			else if (t === "separate" && ctx.field) {
				ctx.field.phase = "result";
				const instr = ctx.field.instr.trim().split(/\s+/)[0]?.toUpperCase();
				if (instr === "PAGE" || instr === "NUMPAGES") {
					ctx.field.dynamic = instr;
					out.push({
						kind: "text",
						text: `\u0001${instr}\u0001`,
						style
					});
				} else if (instr === "HYPERLINK") {
					const args = ctx.field.instr.trim().slice(9);
					const anchor = /\\l\s+"([^"]*)"/i.exec(args)?.[1];
					const url = /^\s*"([^"]+)"/.exec(args.replace(/\\l\s+"[^"]*"/i, ""))?.[1];
					ctx.field.link = linkTarget(ctx, url, anchor);
				}
			} else if (t === "end") ctx.field = null;
			break;
		}
		case "instrText":
			if (ctx.field) ctx.field.instr += c.textContent ?? "";
			break;
		case "drawing": {
			const img = readImage(ctx, part, c);
			if (img) out.push(img);
			break;
		}
		case "pict": {
			const before = ctx.floating.length;
			readTextBoxes(ctx, part, c);
			if (ctx.floating.length === before) ctx.warnings.add("LEGACY_SHAPE_SKIPPED");
			break;
		}
		case "footnoteReference":
		case "endnoteReference": {
			if (ctx.noteMark !== null) break;
			const kind = c.localName === "footnoteReference" ? "footnote" : "endnote";
			const note = readNote(ctx, kind, attr(c, "id"), toggle(kid(c, "customMarkFollows")) ?? attr(c, "customMarkFollows") === "1");
			const markStyle = style.vertAlign ? style : {
				...style,
				vertAlign: "superscript"
			};
			if (note.mark) out.push({
				kind: "text",
				text: note.mark,
				style: markStyle
			});
			if (note.blocks) {
				if (kind === "footnote") out.push({
					kind: "note",
					blocks: note.blocks
				});
				else ctx.endnotes.push(note.blocks);
			}
			break;
		}
		case "footnoteRef":
		case "endnoteRef":
			if (ctx.noteMark) out.push({
				kind: "text",
				text: ctx.noteMark,
				style: style.vertAlign ? style : {
					...style,
					vertAlign: "superscript"
				}
			});
			break;
		case "AlternateContent": {
			const choice = kid(c, "Choice") ?? kid(c, "Fallback");
			const drawing = choice && find(choice, "drawing");
			if (drawing) {
				const img = readImage(ctx, part, drawing);
				if (img) out.push(img);
			}
			break;
		}
	}
}
function readInlines(ctx, part, container, base, out) {
	for (const c of kids(container)) switch (c.localName) {
		case "r":
			readRunContent(ctx, part, c, base, out);
			break;
		case "hyperlink": {
			const outer = ctx.link;
			const id = rAttr(c, "id");
			ctx.link = linkTarget(ctx, id ? part.links.get(id) : void 0, attr(c, "anchor")) ?? outer;
			readInlines(ctx, part, c, base, out);
			ctx.link = outer;
			break;
		}
		case "ins":
		case "smartTag":
		case "customXml":
		case "dir":
		case "bdo":
			readInlines(ctx, part, c, base, out);
			break;
		case "sdt":
			readInlines(ctx, part, kid(c, "sdtContent") ?? c, base, out);
			break;
		case "fldSimple": {
			const instr = (attr(c, "instr") ?? "").trim().split(/\s+/)[0]?.toUpperCase();
			if (instr === "PAGE" || instr === "NUMPAGES") {
				const r = find(c, "r");
				out.push({
					kind: "text",
					text: `\u0001${instr}\u0001`,
					style: finalizeRun(ctx, base, readRPr(kid(r, "rPr")))
				});
			} else if (instr === "HYPERLINK") {
				const full = (attr(c, "instr") ?? "").trim().slice(9);
				const anchor = /\\l\s+"([^"]*)"/i.exec(full)?.[1];
				const url = /^\s*"([^"]+)"/.exec(full.replace(/\\l\s+"[^"]*"/i, ""))?.[1] ?? /^\s*(\S+)/.exec(full.replace(/\\l\s+"[^"]*"/i, ""))?.[1];
				const outer = ctx.link;
				ctx.link = linkTarget(ctx, url, anchor) ?? outer;
				readInlines(ctx, part, c, base, out);
				ctx.link = outer;
			} else readInlines(ctx, part, c, base, out);
			break;
		}
		case "bookmarkStart": {
			const name = attr(c, "name");
			if (name && name !== "_GoBack") out.push({
				kind: "anchor",
				name
			});
			break;
		}
	}
}
function readParagraph(ctx, part, p) {
	const pPr = kid(p, "pPr");
	const direct = readPPr(pPr);
	const styleId = direct.styleId;
	let numId = direct.numId;
	let ilvl = direct.ilvl;
	if (numId === void 0) {
		for (const s of ctx.styleChain(styleId ?? ctx.defaultParaStyle)) if (s.ppr.numId !== void 0) {
			numId = s.ppr.numId;
			ilvl = s.ppr.ilvl ?? ilvl;
		}
	}
	const label = numId !== void 0 ? listLabel(ctx, numId, ilvl ?? 0) : void 0;
	const { style, runBase } = paragraphStyle(ctx, {
		...clean$1(label?.level.ppr ?? {}),
		...clean$1(direct)
	}, styleId);
	if (label && direct.indentLeft === void 0 && label.level.ppr.indentLeft !== void 0) {
		style.indentLeft = label.level.ppr.indentLeft;
		style.firstLine = label.level.ppr.firstLine ?? style.firstLine;
	}
	const paraMark = readRPr(kid(pPr, "rPr"));
	const inlines = [];
	readInlines(ctx, part, p, runBase, inlines);
	const para = {
		type: "paragraph",
		style,
		inlines
	};
	if (label?.text) {
		const st = finalizeRun(ctx, {
			...runBase,
			...clean$1(paraMark),
			...clean$1(label.level.rpr)
		}, {});
		if (label.level.fmt === "bullet") {
			const fromSymbolFont = /symbol|wingdings/i.test(label.level.rpr.font ?? "");
			st.font = ctx.resolveFont(runBase) ?? ctx.theme.minor;
			if (fromSymbolFont && label.text === "•") st.size *= 1.3;
		}
		para.label = {
			text: label.text,
			style: st
		};
	}
	if (inlines.length === 0) para.inlines.push({
		kind: "text",
		text: "",
		style: finalizeRun(ctx, runBase, paraMark)
	});
	return para;
}
function isDark(hex) {
	const n = parseInt(hex, 16);
	const [r, g, b] = [
		n >> 16 & 255,
		n >> 8 & 255,
		n & 255
	];
	return .299 * r + .587 * g + .114 * b < 128;
}
/** Word draws "automatic" text color as white on dark shading. */
function whitenAuto(blocks) {
	for (const b of blocks) {
		if (b.type !== "paragraph") continue;
		for (const i of b.inlines) if ("style" in i && i.style.autoColor) i.style = {
			...i.style,
			color: "FFFFFF"
		};
		if (b.label?.style.autoColor) b.label.style = {
			...b.label.style,
			color: "FFFFFF"
		};
	}
}
function readTable(ctx, part, tbl) {
	const tblPr = kid(tbl, "tblPr");
	const styleId = attr(kid(tblPr, "tblStyle"), "val");
	let borders = {
		on: false,
		color: "000000"
	};
	const tableStyle = {
		ppr: {},
		rpr: {}
	};
	for (const s of ctx.styleChain(styleId)) {
		if (s.borders) borders = s.borders;
		Object.assign(tableStyle.ppr, clean$1(s.ppr));
		Object.assign(tableStyle.rpr, clean$1(s.rpr));
	}
	const outerCellStyle = ctx.cellStyle;
	ctx.cellStyle = tableStyle;
	const direct = kid(tblPr, "tblBorders");
	if (direct) borders = readBorders(direct);
	let columns = kids(kid(tbl, "tblGrid"), "gridCol").map((g) => twip(attr(g, "w")) ?? 0);
	const cellWidths = [];
	const mar = kid(tblPr, "tblCellMar");
	const pad = (side, alt, d) => twip(attr(kid(mar, side) ?? kid(mar, alt), "w")) ?? d;
	const rows = [];
	for (const tr of unwrapped(tbl, "tr")) {
		const trPr = kid(tr, "trPr");
		const cells = [];
		for (const cell of unwrapped(tr, "tc")) {
			const tcPr = kid(cell, "tcPr");
			const vm = kid(tcPr, "vMerge");
			const shading = attr(kid(tcPr, "shd"), "fill");
			const cellBlocks = readBlocks(ctx, part, cell);
			const tcBorders = kid(tcPr, "tcBorders");
			let cellBorders;
			if (tcBorders) {
				cellBorders = {};
				for (const side of [
					"top",
					"right",
					"bottom",
					"left"
				]) {
					const el = kid(tcBorders, side) ?? kid(tcBorders, side === "left" ? "start" : side === "right" ? "end" : side);
					if (!el) continue;
					const v = attr(el, "val");
					const c = attr(el, "color");
					cellBorders[side] = !v || v === "nil" || v === "none" ? null : {
						width: Math.max(.25, Number(attr(el, "sz") ?? 4) / 8),
						color: c && c !== "auto" ? c : "000000"
					};
				}
			}
			if (shading && /^[0-9a-f]{6}$/i.test(shading) && isDark(shading)) whitenAuto(cellBlocks);
			const span = Number(attr(kid(tcPr, "gridSpan"), "val") ?? 1);
			const tcW = kid(tcPr, "tcW");
			const grid = cells.reduce((n, c) => n + c.span, 0);
			if (span === 1 && attr(tcW, "type") === "dxa") {
				const w = twip(attr(tcW, "w"));
				if (w && w > 0) cellWidths[grid] = Math.max(cellWidths[grid] ?? 0, w);
			}
			cells.push({
				blocks: cellBlocks,
				span,
				vMerge: vm ? attr(vm, "val") === "restart" ? "restart" : "continue" : void 0,
				shading: shading && /^[0-9a-f]{6}$/i.test(shading) ? shading.toUpperCase() : void 0,
				vAlign: attr(kid(tcPr, "vAlign"), "val") ?? "top",
				borders: cellBorders
			});
		}
		rows.push({
			cells,
			minHeight: twip(attr(kid(trPr, "trHeight"), "val")) ?? 0,
			header: !!toggle(kid(trPr, "tblHeader"))
		});
	}
	ctx.cellStyle = outerCellStyle;
	const gridCount = Math.max(0, ...rows.map((r) => r.cells.reduce((n, c) => n + c.span, 0)));
	if (columns.length < gridCount) {
		const derived = Array.from({ length: gridCount }, (_, i) => columns[i] || cellWidths[i]);
		if (derived.every((w) => w !== void 0 && w > 0)) columns = derived;
	}
	return {
		type: "table",
		columns,
		rows,
		borders: borders.on,
		borderColor: borders.color,
		indent: (twip(attr(kid(tblPr, "tblInd"), "w")) ?? 0) - (ctx.compatMode < 15 ? pad("left", "start", 5.4) : 0),
		cellPadding: {
			top: pad("top", "top", 0),
			bottom: pad("bottom", "bottom", 0),
			left: pad("left", "start", 5.4),
			right: pad("right", "end", 5.4)
		}
	};
}
/** The default header and footer a section's properties point to. */
function hfRefs(sect) {
	const ref = (kind, type) => {
		const r = kids(sect, `${kind}Reference`).find((x) => (attr(x, "type") ?? "default") === type);
		return r ? rAttr(r, "id") : void 0;
	};
	return {
		header: ref("header", "default"),
		footer: ref("footer", "default"),
		firstHeader: ref("header", "first"),
		firstFooter: ref("footer", "first"),
		evenHeader: ref("header", "even"),
		evenFooter: ref("footer", "even"),
		titlePg: !!toggle(kid(sect, "titlePg"))
	};
}
/** Columns of a section, or undefined for one. */
function readCols(sect) {
	const cols = kid(sect, "cols");
	const count = Math.min(Number(attr(cols, "num") ?? 1) || 1, 10);
	if (count < 2) return void 0;
	return {
		count,
		space: twip(attr(cols, "space")) ?? 36
	};
}
/** A section as written in the document: its setup, header and footer references, and how it starts. */
function sectionOf(sect) {
	const { width, height, margin } = readPage(sect);
	const columns = readCols(sect);
	return {
		page: {
			width,
			height,
			margin,
			...columns ? { columns } : {}
		},
		refs: hfRefs(sect),
		continuous: attr(kid(sect, "type"), "val") === "continuous"
	};
}
function readBlocks(ctx, part, container) {
	const blocks = [];
	for (const c of kids(container)) if (c.localName === "p") {
		const outer = ctx.floating;
		ctx.floating = [];
		blocks.push(readParagraph(ctx, part, c));
		blocks.push(...ctx.floating);
		ctx.floating = outer;
		const sect = kid(kid(c, "pPr"), "sectPr");
		if (sect) {
			const own = sectionOf(sect);
			blocks.push({
				type: "pageBreak",
				section: own.page,
				hfRefs: own.refs,
				startsContinuous: own.continuous
			});
		}
	} else if (c.localName === "tbl") blocks.push(readTable(ctx, part, c));
	else if (c.localName === "sdt") blocks.push(...readBlocks(ctx, part, kid(c, "sdtContent") ?? c));
	else if (c.localName === "customXml") blocks.push(...readBlocks(ctx, part, c));
	return blocks;
}
function readPage(sect) {
	const pgSz = kid(sect, "pgSz");
	const pgMar = kid(sect, "pgMar");
	const w = twip(attr(pgSz, "w")) ?? 612;
	const h = twip(attr(pgSz, "h")) ?? 792;
	const landscape = attr(pgSz, "orient") === "landscape";
	return {
		width: landscape ? Math.max(w, h) : w,
		height: landscape ? Math.min(w, h) : h,
		margin: {
			top: Math.abs(twip(attr(pgMar, "top")) ?? 72),
			right: twip(attr(pgMar, "right")) ?? 72,
			bottom: Math.abs(twip(attr(pgMar, "bottom")) ?? 72),
			left: (twip(attr(pgMar, "left")) ?? 72) + (twip(attr(pgMar, "gutter")) ?? 0)
		},
		header: twip(attr(pgMar, "header")) ?? 36,
		footer: twip(attr(pgMar, "footer")) ?? 36
	};
}
/** Ceilings for what a .docx may expand to in memory. Real documents stay far below them. */
const DOCX_LIMITS = {
	partBytes: 67108864,
	totalBytes: 268435456,
	entries: 5e3
};
var DocxError = class extends Error {
	code;
	constructor(code, message) {
		super(message ?? code);
		this.code = code;
		this.name = "DocxError";
	}
};
/** True when the bytes look like a Word .docx package. */
function isDocx(bytes) {
	if (!(bytes[0] === 80 && bytes[1] === 75 && bytes[2] === 3 && bytes[3] === 4)) return false;
	try {
		let found = false;
		unzipSync(bytes, { filter: (f) => {
			if (f.name === "word/document.xml") found = true;
			return false;
		} });
		return found;
	} catch {
		return false;
	}
}
function parseDocx(bytes) {
	if (bytes[0] === 208 && bytes[1] === 207 && bytes[2] === 17 && bytes[3] === 224) throw new DocxError("ENCRYPTED_DOCX");
	let files;
	let total = 0;
	let count = 0;
	let tooLarge;
	const take = (f) => {
		if (f.size > f.originalSize * 1.01 + 1024) tooLarge ??= `${f.name} hides its real size`;
		total += f.originalSize;
		if (f.originalSize > DOCX_LIMITS.partBytes) tooLarge ??= `${f.name} declares ${f.originalSize} bytes`;
		if (total > DOCX_LIMITS.totalBytes) tooLarge ??= `content declares ${total} bytes`;
		return !tooLarge;
	};
	try {
		files = unzipSync(bytes, { filter: (f) => {
			if (++count > DOCX_LIMITS.entries) tooLarge ??= "too many parts";
			if (!/^word\/.*\.(xml|rels)$/.test(f.name)) return false;
			return take(f);
		} });
		const referenced = /* @__PURE__ */ new Set();
		for (const [name, data] of Object.entries(files)) {
			if (!name.endsWith(".rels")) continue;
			const dir = name.replace(/_rels\/[^/]+\.rels$/, "");
			for (const m of strFromU8(data).matchAll(/Target="([^"]+)"/g)) {
				const target = m[1];
				if (/^[a-z]+:/i.test(target)) continue;
				referenced.add(normalize(target.startsWith("/") ? target.slice(1) : dir + target));
			}
		}
		if (!tooLarge && referenced.size) Object.assign(files, unzipSync(bytes, { filter: (f) => !(f.name in files) && referenced.has(f.name) && take(f) }));
	} catch (err) {
		throw new DocxError("CORRUPT_DOCX", String(err.message));
	}
	if (tooLarge) throw new DocxError("DOCX_TOO_LARGE", tooLarge);
	if (!files["word/document.xml"]) throw new DocxError("NOT_DOCX");
	try {
		return readDocx(files);
	} catch (err) {
		if (err instanceof DocxError) throw err;
		throw new DocxError("CORRUPT_DOCX", String(err?.message ?? err).slice(0, 200));
	}
}
function readDocx(files) {
	const ctx = new Context(files);
	loadStyles(ctx);
	const docPart = loadPart(ctx, "word/document.xml");
	for (const kind of ["footnote", "endnote"]) {
		const path = `word/${kind}s.xml`;
		const xml = ctx.text(path);
		if (!xml) continue;
		const byId = /* @__PURE__ */ new Map();
		for (const n of kids(parseXml(xml).documentElement, kind)) {
			const type = attr(n, "type");
			if (type && type !== "normal") continue;
			const id = attr(n, "id");
			if (id !== void 0) byId.set(id, n);
		}
		ctx.notes[kind] = {
			part: loadPart(ctx, path),
			byId
		};
	}
	const body = kid(parseXml(ctx.text(docPart.path)).documentElement, "body");
	if (!body) throw new DocxError("CORRUPT_DOCX", "missing body");
	const blocks = readBlocks(ctx, docPart, body);
	const sect = kid(body, "sectPr");
	const page = readPage(sect);
	const written = [];
	let current = [];
	for (const b of blocks) if (b.type === "pageBreak" && b.section) {
		written.push({
			page: b.section,
			refs: b.hfRefs ?? {},
			continuous: !!b.startsContinuous,
			blocks: current
		});
		current = [];
	} else current.push(b);
	written.push({
		...sectionOf(sect),
		blocks: current
	});
	const sections = [];
	const refs = [];
	let colCounts = [];
	const closeCols = () => {
		const last = sections.at(-1);
		if (last && new Set(colCounts).size > 1) {
			ctx.warnings.add("COLUMNS_IGNORED");
			delete last.page.columns;
		}
	};
	written.forEach((w, i) => {
		if (i > 0 && w.continuous) {
			const into = sections.at(-1);
			into.blocks.push(...w.blocks);
			into.page = { ...w.page };
			refs[refs.length - 1] = {
				...w.refs,
				...clean$1(refs.at(-1))
			};
		} else {
			closeCols();
			colCounts = [];
			sections.push({
				page: { ...w.page },
				blocks: w.blocks
			});
			refs.push(w.refs);
		}
		if (w.blocks.some((b) => b.type !== "paragraph" || b.inlines.some((x) => x.kind !== "text" || x.text.trim()))) colCounts.push(w.page.columns?.count ?? 1);
	});
	closeCols();
	const parts = /* @__PURE__ */ new Map();
	const readHfById = (id) => {
		if (!id) return void 0;
		if (!parts.has(id)) parts.set(id, readHfPart(id));
		return parts.get(id);
	};
	const readHfPart = (id) => {
		const target = docPart.rels.get(id);
		const xml = target ? ctx.text(target) : void 0;
		if (!target || !xml) return void 0;
		ctx.field = null;
		ctx.link = void 0;
		const part = loadPart(ctx, target);
		const content = readBlocks(ctx, part, parseXml(xml).documentElement);
		return content.some((b) => b.type !== "paragraph" || b.inlines.some((i) => i.kind === "text" ? !!i.text.trim() : i.kind !== "anchor" && i.kind !== "note")) ? content : void 0;
	};
	const inherited = {};
	const keys = [
		"header",
		"footer",
		"firstHeader",
		"firstFooter",
		"evenHeader",
		"evenFooter"
	];
	sections.forEach((section, i) => {
		for (const k of keys) inherited[k] = refs[i][k] ?? inherited[k];
		section.header = readHfById(inherited.header);
		section.footer = readHfById(inherited.footer);
		if (refs[i].titlePg) section.first = {
			header: readHfById(inherited.firstHeader),
			footer: readHfById(inherited.firstFooter)
		};
		if (ctx.evenAndOdd) section.even = {
			header: readHfById(inherited.evenHeader),
			footer: readHfById(inherited.evenFooter)
		};
	});
	return {
		page: {
			width: page.width,
			height: page.height,
			margin: page.margin
		},
		blocks,
		sections,
		defaultTab: ctx.defaultTab,
		warnings: [...ctx.warnings],
		...ctx.endnotes.length ? { endnotes: ctx.endnotes } : {},
		header: sections.at(-1).header,
		footer: sections.at(-1).footer,
		headerDistance: page.header,
		footerDistance: page.footer
	};
}

// packages/office/dist/word.js
function scriptOf(cp) {
	if (cp >= 880 && cp <= 1023 || cp >= 7936 && cp <= 8191) return "greek";
	if (cp >= 1024 && cp <= 1327 || cp >= 11744 && cp <= 11775 || cp >= 42560 && cp <= 42655) return "cyrillic";
	if (cp >= 1424 && cp <= 1535 || cp >= 64285 && cp <= 64335) return "hebrew";
	if (cp >= 1536 && cp <= 1791 || cp >= 1872 && cp <= 1919 || cp >= 2208 && cp <= 2303 || cp >= 64336 && cp <= 65023 || cp >= 65136 && cp <= 65279) return "arabic";
	if (cp >= 44032 && cp <= 55215 || cp >= 4352 && cp <= 4607 || cp >= 12592 && cp <= 12687) return "korean";
	if (cp >= 11904 && cp <= 40959 || cp >= 63744 && cp <= 64255 || cp >= 65280 && cp <= 65519 || cp >= 131072 && cp <= 201551) return "cjk";
	if (cp >= 3584 && cp <= 3711) return "thai";
	if (cp >= 2304 && cp <= 3583) return "indic";
	if (cp >= 126976 && cp <= 129791 || cp >= 9728 && cp <= 10175) return "emoji";
	return "other";
}
/**
* Converts a .docx to PDF entirely in-process (no network, no external programs).
* Text is real and selectable; fonts are embedded and subset.
* Covers paragraphs, styles, lists, tables, inline images, page/section breaks, columns, headers and footers with page
* numbers (also on the first page and on even pages), footnotes and endnotes, links and bookmarks (headings become
* the PDF's outline).
*/
async function wordToPdf(docx, opts = {}) {
	const model = parseDocx(docx);
	const doc = await import_cjs.PDFDocument.create({ updateMetadata: false });
	const fonts = new FontManager(doc, opts.fonts ?? nodeFontLoader);
	const engine = new LayoutEngine(doc, fonts, model);
	await engine.prepare();
	const pageCount = engine.render();
	const warnings = /* @__PURE__ */ new Set([...model.warnings, ...engine.warnings]);
	if (fonts.missingGlyphs) warnings.add("MISSING_GLYPHS");
	const missingChars = [...fonts.missingChars].slice(0, 20).map((c) => String.fromCodePoint(c));
	const missing = fonts.missingGlyphs ? {
		count: fonts.missingChars.size,
		scripts: [...new Set([...fonts.missingChars].map(scriptOf))]
	} : void 0;
	return {
		pdf: await doc.save({ useObjectStreams: true }),
		pageCount,
		warnings: [...warnings],
		engine: "native",
		...missingChars.length ? { missingChars } : {},
		...missing ? { missing } : {}
	};
}

// packages/office/dist/convert.js
/**
* Warnings that mean the native engine left content out or changed what it says (not just approximated
* its look): characters drawn as "?", columns run together, or a table row cut at the page bottom.
*/
const CONTENT_LOSS = [
	"TEXTBOX_SKIPPED",
	"TEXTBOX_INLINED",
	"LEGACY_SHAPE_SKIPPED",
	"NOTES_SKIPPED",
	"UNSUPPORTED_IMAGE_FORMAT",
	"FLOATING_IMAGE_INLINED",
	"MISSING_GLYPHS",
	"COLUMNS_IGNORED",
	"CONTENT_TALLER_THAN_PAGE",
	"INTERNAL_LINKS_SKIPPED",
	"LINK_SCHEME_SKIPPED"
];
/**
* Word → PDF with engine selection, for Node surfaces (CLI, MCP):
* - native: built-in engine, fast and dependency-free.
* - libreoffice: a local LibreOffice install, for maximum fidelity.
* - auto: native, unless it had to drop content and LibreOffice is installed.
* Both engines run on this machine; nothing is uploaded.
*/
async function convertWord(docx, opts = {}) {
	const engine = opts.engine ?? "auto";
	if (engine === "libreoffice") return viaLibreOffice(docx);
	const native = await wordToPdf(docx, opts);
	if (engine === "native" || !native.warnings.some((w) => CONTENT_LOSS.includes(w))) return native;
	const { findLibreOffice } = await import("./libreoffice-Cg6upL2s.mjs");
	if (!await findLibreOffice()) return native;
	try {
		return await viaLibreOffice(docx);
	} catch {
		return native;
	}
}
async function viaLibreOffice(docx) {
	const { libreOfficeToPdf } = await import("./libreoffice-Cg6upL2s.mjs");
	const pdf = await libreOfficeToPdf(docx);
	return {
		pdf,
		pageCount: (await import_cjs.PDFDocument.load(pdf, { updateMetadata: false })).getPageCount(),
		warnings: [],
		engine: "libreoffice"
	};
}

// packages/office/dist/ocr.js
const nodeOcrAssets = {
	async wasm(simd) {
		const { readFile } = await import("node:fs/promises");
		const { createRequire } = await import("node:module");
		const path = await import("node:path");
		const assets = process.env.HILVANA_ASSETS;
		const dir = assets ? path.join(assets, "tesseract") : path.dirname(createRequire(import.meta.url).resolve("tesseract-wasm"));
		return new Uint8Array(await readFile(path.join(dir, simd ? "tesseract-core.wasm" : "tesseract-core-fallback.wasm")));
	},
	async model(lang) {
		const { readFile } = await import("node:fs/promises");
		const { createRequire } = await import("node:module");
		const path = await import("node:path");
		const assets = process.env.HILVANA_ASSETS;
		if (assets) return new Uint8Array(await readFile(path.join(assets, "tessdata", `${lang}.traineddata.gz`)));
		const pkg = createRequire(import.meta.url).resolve(`@tesseract.js-data/${lang}/package.json`);
		return new Uint8Array(await readFile(path.join(path.dirname(pkg), "4.0.0_best_int", `${lang}.traineddata.gz`)));
	}
};
const engines = /* @__PURE__ */ new Map();
function engineFor(lang, assets) {
	let e = engines.get(lang);
	if (!e) {
		e = (async () => {
			const lib = await import("./vendor-Cjma1TNb.mjs").then((n) => n.t);
			const engine = await lib.createOCREngine({ wasmBinary: await assets.wasm(lib.supportsFastBuild()) });
			const model = await assets.model(lang);
			engine.loadModel(model[0] === 31 && model[1] === 139 ? gunzipSync(model) : model);
			return engine;
		})();
		engines.set(lang, e);
		e.catch(() => engines.delete(lang));
	}
	return e;
}
/**
* The resolution Tesseract is told the image has, whatever it really is. Tesseract sizes parts of
* its page layout analysis by the resolution. Told the real one (150 to 600 ppi for a scan), it can
* take the columns of amounts in a table for something other than text: on an invoice of the
* benchmark scanned at 150 ppi, both price columns came out missing or as stray letters. At 72 ppi it
* reads them, as the Tesseract command does with images that say 72 ppi or nothing (the gap the
* benchmark found against it). On the benchmark's Spanish scans this reads 3 to 4 points more words
* and about 7 more numbers at 150 to 600 ppi, the same at 100 ppi, and was never worse on average.
* See docs/ocr-comparativa.md.
*/
const OCR_DECLARED_DPI = 72;
/**
* Recognizes the words in an image. `dpi`, the image's real resolution, is no longer passed to
* Tesseract (see {@link OCR_DECLARED_DPI}); it is kept so callers need not change.
*/
async function recognize(image, opts = {}) {
	const engine = await engineFor(opts.lang ?? "spa", opts.assets ?? nodeOcrAssets);
	engine.setVariable("user_defined_dpi", String(OCR_DECLARED_DPI));
	engine.loadImage(image);
	try {
		return engine.getTextBoxes("word").filter((w) => w.text.trim()).map((w) => ({
			text: w.text.trim(),
			confidence: w.confidence,
			...w.rect
		}));
	} finally {
		engine.clearImage();
	}
}
/**
* Turns words found in an image into words on the page. Every word is kept by default, even the
* doubtful ones: a mangled e-mail address often scores near zero, and leaving it out of the text
* layer would hide it from search, and so from redaction. The layer is invisible either way.
*/
function placeWords(words, toPage, minConfidence = 0) {
	const kept = words.filter((w) => w.confidence >= minConfidence);
	return {
		words: kept.map((w) => ({
			text: w.text,
			quad: [
				pixelToPage(toPage, w.left, w.bottom),
				pixelToPage(toPage, w.right, w.bottom),
				pixelToPage(toPage, w.left, w.top)
			]
		})),
		confidences: kept.map((w) => w.confidence)
	};
}
/**
* Makes scanned pages searchable: reads each page without text and adds an invisible layer
* with the words, so the PDF looks the same but its text can be found, selected and copied
* (and redacted).
*/
async function makeSearchable(bytes, opts = {}) {
	const lang = opts.lang ?? "spa";
	const total = (await inspect(bytes)).pageCount;
	const todo = opts.force ? Array.from({ length: total }, (_, i) => i + 1) : await pagesWithoutText(bytes);
	const layers = [];
	const confidences = [];
	const unreadable = [];
	let done = 0;
	for (const page of todo) {
		let found = await opts.pageWords?.(page);
		if (!found) {
			const { images, unsupported } = await scannedImages(bytes, page);
			if (!images.length && unsupported) unreadable.push(page);
			found = {
				words: [],
				confidences: []
			};
			for (const { image, toPage } of images) {
				const [ax, ay] = pixelToPage(toPage, 0, 0);
				const [bx, by] = pixelToPage(toPage, image.width, 0);
				const dpi = image.width / Math.max(1, Math.hypot(bx - ax, by - ay)) * 72;
				const placed = placeWords(await recognize(image, {
					lang,
					assets: opts.assets,
					dpi
				}), toPage);
				found.words.push(...placed.words);
				found.confidences.push(...placed.confidences);
			}
		}
		if (found.words.length) layers.push({
			page,
			words: found.words
		});
		confidences.push(...found.confidences);
		opts.onPage?.(++done, todo.length);
	}
	return {
		bytes: layers.length ? await addTextLayer(bytes, layers) : bytes,
		report: {
			pages: layers.map((l) => l.page),
			words: layers.reduce((n, l) => n + l.words.length, 0),
			confidence: confidences.length ? confidences.reduce((a, b) => a + b, 0) / confidences.length : 0,
			alreadyText: total - todo.length,
			unreadable
		}
	};
}

// packages/recipes/dist/schema.js
const pages = string().min(1).describe("Page range, 1-based: \"1-3,5\", \"last\", \"last-1\", \"4-last\", \"odd\", \"even\", \"all\".");
const anchor = _enum([
	"top-left",
	"top-right",
	"top-center",
	"bottom-left",
	"bottom-right",
	"bottom-center",
	"center"
]);
const color = string().regex(/^#?[0-9a-fA-F]{6}$/).describe("Hex color, e.g. \"#1f3864\".");
/** Source steps create the working document. If a recipe starts with any other step, all PDF inputs are merged first. */
const MergeStep = object({
	op: literal("merge"),
	files: array(string()).min(1).optional().describe("Input names to merge, in order. Defaults to every PDF input in the order given.")
}).strict();
/** Source step for a single PDF: the document as it is, without its protection. */
const UnlockStep = object({ op: literal("unlock") }).strict().describe("First step, one PDF input: the document as it is, without encryption or usage restrictions. Files that need a password are opened with the password given with that input on the person's device, never in the recipe.");
/** Source step for a single damaged PDF: a repaired, clean copy of it. */
const RepairStep = object({ op: literal("repair") }).strict().describe("First step, one PDF input: repairs a damaged PDF (broken cross-reference table, missing trailer, a file cut short, a broken page tree, content that no longer decompresses whole) and continues with the clean copy. The run reports what was recovered and what was lost. A file with nothing to repair stays as it is.");
const FromImagesStep = object({
	op: literal("fromImages"),
	files: array(string()).min(1).optional().describe("Image input names (PNG/JPEG). Defaults to every image input."),
	pageSize: _enum([
		"image",
		"a4",
		"letter"
	]).optional()
}).strict();
const SelectStep = object({
	op: literal("select"),
	pages
}).strict().describe("Keep only these pages, in this order. Drops the rest.");
const RemoveStep = object({
	op: literal("remove"),
	pages
}).strict().describe("Delete these pages.");
const RotateStep = object({
	op: literal("rotate"),
	angle: union$1([
		literal(90),
		literal(180),
		literal(270),
		literal(-90)
	]),
	pages: pages.optional()
}).strict();
const StampTextStep = object({
	op: literal("stampText"),
	text: string().min(1).describe("Text to add. \"{date}\" is replaced by today's date (YYYY-MM-DD)."),
	pages: pages.optional(),
	anchor: anchor.optional(),
	size: number().positive().max(200).optional(),
	color: color.optional()
}).strict();
const SignStep = object({
	op: literal("sign"),
	image: string().describe("Name of the image input with the signature (PNG with transparency works best)."),
	pages: pages.optional().describe("Defaults to \"last\"."),
	anchor: anchor.optional(),
	width: number().positive().max(600).optional(),
	x: number().min(0).max(14400).optional().describe("Exact position: points from the left edge of the visible page to the signature's left side. Use with y; overrides anchor."),
	y: number().min(0).max(14400).optional().describe("Exact position: points from the bottom edge of the visible page to the signature's bottom. Use with x; overrides anchor.")
}).strict().refine((s) => s.x === void 0 === (s.y === void 0), {
	message: "x and y go together",
	path: ["x"]
});
const WatermarkStep = object({
	op: literal("watermark"),
	text: string().min(1),
	pages: pages.optional(),
	opacity: number().min(.05).max(1).optional(),
	color: color.optional()
}).strict();
const NumberPagesStep = object({
	op: literal("numberPages"),
	format: string().optional().describe("Supports {n} and {total}, e.g. \"Página {n} de {total}\"."),
	anchor: anchor.optional(),
	pages: pages.optional()
}).strict();
const StripMetadataStep = object({ op: literal("stripMetadata") }).strict();
const SetMetadataStep = object({
	op: literal("setMetadata"),
	title: string().optional(),
	author: string().optional(),
	subject: string().optional()
}).strict();
const OptimizeStep = object({ op: literal("optimize") }).strict().describe("Lossless optimization (same as compress with level \"lossless\").");
const CompressStep = object({
	op: literal("compress"),
	level: _enum([
		"lossless",
		"balanced",
		"strong",
		"max"
	]).optional().describe("lossless: no image changes. balanced: images at 150 dpi (default). strong: 110 dpi. max: 72 dpi. Text and vectors are never rasterized."),
	targetBytes: number().int().positive().optional().describe("Try stronger levels until the file is at most this size. Defaults to goals.maxBytes when no level is given.")
}).strict();
const SplitStep = object({
	op: literal("split"),
	ranges: array(pages).min(1).max(500).optional().describe("One output file per range, in order (e.g. [\"1-3\", \"4-last\"]). Omit for one file per page.")
}).strict().describe("Last step only: splits the document into several output files.");
const OcrStep = object({
	op: literal("ocr"),
	language: _enum(["spa", "eng"]).optional().describe("Language of the scans: spa (Spanish, default) or eng (English)."),
	force: boolean().optional().describe("Also read pages that already have text. By default only pages without text are read.")
}).strict().describe("OCR on this device: adds an invisible text layer to scanned pages so they can be searched, copied and redacted. The pages look the same.");
const RedactStep = object({
	op: literal("redact"),
	terms: array(string().min(1).max(200)).max(200).optional().describe("Words or numbers to remove wherever they appear. Numbers match with or without spaces, dots or dashes. Case and accents are ignored."),
	patterns: array(_enum([
		"email",
		"card",
		"number",
		"phone"
	])).max(4).optional().describe("Kinds of personal data to find: email addresses, card numbers (checked with Luhn), numbers of 6 or more digits (accounts, IDs; amounts with decimals are left alone), phone numbers."),
	areas: array(object({
		page: number().int().positive(),
		x: number(),
		y: number(),
		width: number(),
		height: number()
	}).strict()).max(500).optional().describe("Rectangles to remove, in PDF points from the bottom-left corner of the page. Use them for scanned pages, photos and signatures.")
}).strict().describe("Real redaction: removes the text, image pixels and shapes under each match or area from the file, then covers them with black boxes. The result is checked by reading its text again.");
const ProtectStep = object({
	op: literal("protect"),
	password: string().min(1).max(128).optional().describe("Password needed to open the result. Secret: never send it through an AI model; people type it on their own device."),
	allowPrint: boolean().optional().describe("Defaults to true."),
	allowCopy: boolean().optional().describe("Allow copying text and images. Defaults to true."),
	allowModify: boolean().optional().describe("Allow changes, annotations, form filling and page assembly. Defaults to true.")
}).strict().describe("Last step only: encrypts the result (AES-256) with a password and/or usage restrictions.");
const SignDigitalStep = object({
	op: literal("signDigital"),
	certificate: string().describe("Name of the .p12/.pfx input with the certificate. Its password is given with that input, never in the recipe."),
	reason: string().max(200).optional(),
	location: string().max(200).optional(),
	visible: boolean().optional().describe("Write a line \"Digitally signed by …\" on the page. Defaults to true; skipped when the document already has signatures, so they stay valid."),
	pages: pages.optional().describe("Where the visible line goes. Defaults to \"last\"."),
	anchor: anchor.optional().describe("Defaults to \"bottom-right\".")
}).strict().describe("Last step only: signs the result with a digital certificate (PAdES B-B). The private key never leaves the device.");
/** An Amazon KDP print book: binding, trim size, bleed and ink. */
const KdpSpec = object({
	binding: _enum(["paperback", "hardcover"]).describe("paperback (tapa blanda) or hardcover (tapa dura)."),
	trim: string().regex(/^\s*\d+(\.\d+)?\s*[x×]\s*\d+(\.\d+)?\s*$/i).describe("Trim size in inches, width x height: \"8.5x11\", \"6x9\". Paperbacks also take custom sizes."),
	bleed: boolean().optional().describe("True when anything prints to the page edge. Defaults to false."),
	ink: _enum([
		"black-white",
		"black-cream",
		"black-groundwood",
		"standard-color",
		"premium-color"
	]).optional().describe("Ink and paper. Defaults to black-white.")
}).strict();
const KdpPrepareStep = KdpSpec.extend({
	op: literal("kdpPrepare"),
	fitMargins: boolean().optional().describe("Scale content that crosses the margins into the safe area (books without bleed). Defaults to true."),
	padToMinimum: boolean().optional().describe("Add blank pages at the end up to KDP's minimum page count. Defaults to false.")
}).strict().describe("Prepares an Amazon KDP print interior: pages scaled to the trim size, content inside the margins, an even page count, and annotations, bookmarks and metadata removed. The result is then checked as goals.kdp.");
const KdpColoringStep = KdpSpec.extend({
	op: literal("kdpColoring"),
	files: array(string()).min(1).optional().describe("Image input names (PNG/JPEG), one drawing per page, in order. Defaults to every image input."),
	singleSided: boolean().optional().describe("Each drawing on a right-hand page with a blank back, so markers that soak through don't spoil the next drawing. Defaults to true."),
	padToMinimum: boolean().optional().describe("Add blank pages at the end up to KDP's minimum page count. Defaults to true.")
}).strict().describe("First step: builds an Amazon KDP coloring book interior from drawings: pages at the trim size, each drawing fitted inside KDP's margins for the final page count, an even page count. The result is then checked as goals.kdp.");
const FillFormStep = object({
	op: literal("fillForm"),
	values: record(string().min(1).max(300), union$1([
		string().max(1e4),
		boolean(),
		array(string().max(1e3)).min(1).max(100)
	])).refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= 500, "between 1 and 500 fields").describe("Field name → value. Text fields take text; check boxes take true or false; radio buttons and dropdowns take one of their options; lists take an option or several. An empty text (\"\") or an empty list ([]) clears a field that already has a value. Field names, types and options come from pdf_inspect (form.fields)."),
	flatten: boolean().optional().describe("Merge the filled form into the page so it can no longer be edited. Defaults to false. Flattening removes the fields, so it needs confirmation.")
}).strict().describe("Fills the PDF form (AcroForm) of the one input document. Every value is checked against the real form before anything is written: unknown fields, read-only fields, wrong types, options the form does not offer and text over the field limit are refused.");
const mm = number().min(0).max(500);
const CropStep = object({
	op: literal("crop"),
	margins: object({
		top: mm.optional(),
		right: mm.optional(),
		bottom: mm.optional(),
		left: mm.optional()
	}).strict().optional().describe("Millimeters to cut from each side of the page as it is shown (after rotation)."),
	auto: literal(true).optional().describe("Cut each page to what it draws (trims blank borders). Use margins or auto, not both."),
	padding: number().min(0).max(50).optional().describe("With auto: millimeters kept around the content. Defaults to 3."),
	pages: pages.optional()
}).strict().describe("Crops pages: the page becomes smaller. What falls outside is hidden but stays in the file; to delete content, use redact.");
const RemoveBlankStep = object({
	op: literal("removeBlank"),
	maxInk: number().min(0).max(5).optional().describe("Most ink a scanned page may carry and still count as blank, as a percentage of its area inside the margins. Defaults to 0.005: dust, page edges and show-through from the back of the sheet never count, a single word does. Raise it (0.05, 0.5) to also drop pages with a stray mark or only a page number."),
	pages: pages.optional().describe("Pages to look at. Defaults to all.")
}).strict().describe("Removes blank pages: pages that draw nothing, and scans with (almost) no ink. Read on the device; scans pdf.js cannot decode are kept. To see which pages would go first, run recipe_plan with the file: the result lists them.");
const DeskewStep = object({
	op: literal("deskew"),
	maxAngle: number().min(1).max(20).optional().describe("Largest slant corrected, in degrees. Defaults to 10."),
	pages: pages.optional()
}).strict().describe("Straightens pages scanned at a slant, measured on their lines of text. Only pages that are a single scan change (an OCR layer turns with them); the scan keeps its pixels and quality. Pages scanned sideways or upside down are not turned: use rotate. Put it before ocr.");
const FlattenStep = object({
	op: literal("flatten"),
	forms: boolean().optional().describe("Draw form fields into the page and remove the form. Defaults to true."),
	annotations: boolean().optional().describe("Draw comments, highlights, stamps and drawings into the page and remove them as annotations. Defaults to true. Links stay.")
}).strict().describe("Makes forms and annotations part of the page, so they look the same but can no longer be edited.");
const SanitizeStep = object({
	op: literal("sanitize"),
	javascript: boolean().optional().describe("Remove scripts and automatic actions. Defaults to true."),
	attachments: boolean().optional().describe("Remove embedded files. Defaults to true."),
	links: boolean().optional().describe("Remove links and actions that leave the document (web addresses, other files, programs, form submission). Defaults to true; links inside the document stay.")
}).strict().describe("Removes what can act on its own or reach outside the document. What the pages show does not change. pdf_inspect reports what a file carries in \"active\".");
const Step = discriminatedUnion("op", [
	MergeStep,
	UnlockStep,
	RepairStep,
	FromImagesStep,
	SelectStep,
	RemoveStep,
	RotateStep,
	StampTextStep,
	SignStep,
	WatermarkStep,
	NumberPagesStep,
	StripMetadataStep,
	SetMetadataStep,
	OptimizeStep,
	CompressStep,
	SplitStep,
	OcrStep,
	RedactStep,
	ProtectStep,
	SignDigitalStep,
	KdpPrepareStep,
	KdpColoringStep,
	FillFormStep,
	CropStep,
	FlattenStep,
	SanitizeStep,
	RemoveBlankStep,
	DeskewStep
]);
const Goals = object({
	maxBytes: number().int().positive().optional().describe("The result must be at most this many bytes."),
	pageCount: number().int().positive().optional().describe("The result must have exactly this many pages."),
	maxPages: number().int().positive().optional(),
	noMetadata: boolean().optional().describe("The result must carry no identifying metadata."),
	kdp: KdpSpec.optional().describe("The result must meet Amazon KDP's requirements for this print book (trim size, page count, margins, fonts, image resolution). A kdpPrepare step checks this by itself.")
}).strict();
const FILENAME_DESCRIPTION = "Output name pattern. {name}: first input without extension. {date}: today as YYYY-MM-DD, or {date:YYYYMMDD}, {date:YYYY-MM}… {n}: position in a batch (run --each), {n:3} pads to 3 digits. {pages}: page count. {part}: the range or page of a final split part (without it, each part adds \"-<range>\" before .pdf). {title}: the document title. {field:<name>}: a form field value. {title} and {field:…} are filled on the device and refused where an AI model would see the result names (MCP).";
const Recipe = object({
	version: literal(1),
	name: string().max(120).optional(),
	description: string().max(1e3).optional(),
	steps: array(Step).min(1).max(50),
	output: object({ filename: string().max(200).optional().describe(FILENAME_DESCRIPTION) }).strict().optional(),
	goals: Goals.optional()
}).strict();
/** JSON Schema for agents and editors. */
const recipeJsonSchema = () => toJSONSchema(Recipe);
/** Steps that drop content or overwrite information; running them requires explicit confirmation. */
const DESTRUCTIVE_OPS = /* @__PURE__ */ new Set([
	"select",
	"remove",
	"removeBlank",
	"stripMetadata",
	"setMetadata",
	"redact",
	"kdpPrepare",
	"flatten",
	"sanitize"
]);
/** Whether a step drops content or overwrites information: the ops above, and filling a form when it flattens it. */
function isDestructive(step) {
	return DESTRUCTIVE_OPS.has(step.op) || step.op === "fillForm" && step.flatten === true;
}
/** Steps that produce the final file(s); a recipe can end with at most one of them. */
const FINAL_OPS = /* @__PURE__ */ new Set([
	"split",
	"protect",
	"signDigital"
]);
/** A copy of the recipe that is safe to show or share: passwords are replaced. */
function redactRecipe(recipe) {
	return {
		...recipe,
		steps: recipe.steps.map((s) => s.op === "protect" && "password" in s && s.password ? {
			...s,
			password: "••••••"
		} : s)
	};
}

// packages/recipes/dist/i18n.js
const messages = {
	es: {
		EMPTY_DOCUMENT: "El documento no tiene páginas.",
		INVALID_RANGE: "El rango de páginas \"{expr}\" no es válido.",
		PAGE_OUT_OF_RANGE: "La página {page} no existe; el documento tiene {pageCount}.",
		NO_INPUTS: "No hay archivos de entrada.",
		ENCRYPTED: "Este PDF usa una protección que Hilvana no puede abrir (por ejemplo, con certificado). Ábrelo en tu lector de PDF y guárdalo o imprímelo como PDF sin protección.",
		PASSWORD_REQUIRED: "Este PDF necesita una contraseña para abrirse.",
		WRONG_PASSWORD: "La contraseña no abre este PDF.",
		UNLOCKED_PERMISSIONS: "\"{name}\" tenía restricciones de uso (por ejemplo, no permitir cambios). El resultado se guarda sin ellas: hazlo solo con documentos que tengas derecho a modificar.",
		UNLOCKED_PASSWORD: "\"{name}\" se abrió con su contraseña. El resultado se guarda sin contraseña.",
		INVALID_PDF: "El archivo no es un PDF válido.",
		UNSUPPORTED_IMAGE: "La imagen debe ser PNG o JPEG.",
		WOULD_REMOVE_ALL_PAGES: "La operación eliminaría todas las páginas.",
		INVALID_ARGUMENT: "Hay un parámetro inválido.",
		UNSUPPORTED_CHARACTERS: "No se generó el archivo: Hilvana no tiene una fuente para estos caracteres del texto: {chars}. Quítalos o cámbialos para continuar.",
		SCHEMA: "La receta no cumple el formato: {issues}",
		UNKNOWN_INPUT: "La receta usa \"{name}\", pero no hay un archivo con ese nombre.",
		NOT_AN_IMAGE: "\"{name}\" debe ser una imagen PNG o JPEG.",
		HEIC_NOT_SUPPORTED: "Es una foto HEIC (iPhone). La web de Hilvana la convierte en tu navegador; aquí, compártela antes como JPEG.",
		NOT_A_PDF: "\"{name}\" debe ser un PDF o un documento de Word (.docx).",
		NOT_DOCX: "\"{name}\" no es un documento de Word (.docx).",
		ENCRYPTED_DOCX: "\"{name}\" está protegido con contraseña; ábrelo en Word y guárdalo sin contraseña.",
		DOCX_TOO_LARGE: "\"{name}\" se expande a un tamaño excesivo al abrirlo; no se procesó para proteger tu equipo.",
		CORRUPT_DOCX: "\"{name}\" está dañado o no se puede leer.",
		"step.convertWord": "Convertir {file} de Word a PDF",
		"step.mergeAllDocs": "Unir todos los documentos (PDF y Word) en el orden recibido",
		"word.TEXTBOX_SKIPPED": "se omitieron cuadros de texto",
		"word.TEXTBOX_INLINED": "el texto de los cuadros de texto se puso después del párrafo que los ancla",
		"word.FLOATING_IMAGE_INLINED": "las imágenes flotantes se ubicaron en línea con el texto",
		"word.UNSUPPORTED_IMAGE_FORMAT": "se omitieron imágenes en un formato no compatible (EMF/WMF/SVG)",
		"word.LEGACY_SHAPE_SKIPPED": "se omitieron formas antiguas (VML)",
		"word.NOTES_SKIPPED": "se omitieron las notas al pie",
		"word.FIRST_PAGE_HEADER_IGNORED": "se usó el encabezado general también en la primera página",
		"word.PAGE_FIELD_IN_BODY": "un número de página dentro del texto quedó vacío",
		"word.CONTENT_TALLER_THAN_PAGE": "hay contenido más alto que la página",
		"word.someChars": "algunos símbolos o emojis",
		"word.MISSING_GLYPHS": "estos caracteres no están en las fuentes incluidas y se reemplazaron por \"?\": {chars}",
		"word.MISSING_GLYPHS_DETAIL": "{count} caracteres distintos ({scripts}) no están en las fuentes incluidas y se reemplazaron por \"?\". Revisa el PDF antes de usarlo. Por ejemplo: {chars}{more}",
		"word.more": " y {count} más",
		"script.greek": "griego",
		"script.cyrillic": "cirílico",
		"script.hebrew": "hebreo",
		"script.arabic": "árabe",
		"script.cjk": "chino o japonés",
		"script.korean": "coreano",
		"script.thai": "tailandés",
		"script.indic": "alfabetos de la India",
		"script.emoji": "emojis",
		"script.other": "otros símbolos",
		"word.COLUMNS_IGNORED": "las columnas que cambian dentro de una misma página se pusieron en una sola",
		"word.INTERNAL_LINKS_SKIPPED": "los enlaces a un marcador que el documento no tiene quedaron como texto sin enlace",
		"word.LINK_SCHEME_SKIPPED": "los enlaces que no son web ni correo (por ejemplo, a archivos) quedaron como texto sin enlace",
		NO_PDF_INPUTS: "La receta necesita al menos un PDF de entrada.",
		UNLOCK_ONE_PDF: "Quitar la protección funciona con un solo PDF a la vez.",
		NOT_PROTECTED: "\"{name}\" no tiene contraseña ni restricciones: el resultado es el mismo documento.",
		SOURCE_NOT_FIRST: "El paso {index} crea un documento nuevo; solo puede ir de primero.",
		SIGNED_INPUT: "\"{name}\" está firmado digitalmente. El resultado es un archivo nuevo y no conserva esa firma. Si la página muestra una leyenda de firma escrita por otra herramienta o por una versión anterior de Hilvana (como «Firmado digitalmente por…»), la copia la seguirá mostrando aunque ya no sea una firma: guarda y comparte el original firmado.",
		SPLIT_NOT_LAST: "El paso {index} divide el documento en varios archivos; solo puede ir de último.",
		CONFIRMATION_REQUIRED: "La receta tiene pasos que eliminan contenido o información ({steps}). Confírmala para ejecutarla.",
		INVALID_CERTIFICATE: "El certificado no se puede leer. Debe ser un archivo .p12 o .pfx con la clave privada.",
		WRONG_CERTIFICATE_PASSWORD: "La contraseña no abre el certificado.",
		CERTIFICATE_EXPIRED: "El certificado venció el {to}. Firma con un certificado vigente.",
		CERTIFICATE_NOT_YET_VALID: "El certificado solo es válido desde el {from}.",
		NOT_A_CERTIFICATE: "\"{name}\" debe ser un certificado .p12 o .pfx.",
		CERTIFICATE_PASSWORD_REQUIRED: "Escribe la contraseña del certificado \"{name}\".",
		NOTHING_TO_PROTECT: "El paso {index} no protege nada: pon una contraseña o quita algún permiso.",
		FINAL_NOT_LAST: "El paso {index} produce el archivo final; solo puede ir de último.",
		SELF_SIGNED_CERTIFICATE: "El certificado de \"{name}\" es autofirmado: la firma es íntegra, pero los lectores de PDF no la reconocerán como de una entidad de confianza.",
		SIGNATURES_KEPT: "\"{name}\" ya tiene firmas; se agrega una nueva sin modificar el documento, así las anteriores siguen válidas y no se escribe la línea visible.",
		MISSING_PAGES: "\"{name}\" está dañado: declara {count} página(s) más de las que se pudieron leer. El resultado tendrá solo las páginas legibles.",
		DAMAGED_CONTENT: "\"{name}\": las páginas {pages} están dañadas y salen en blanco. «Reparar PDF» dice qué se perdió.",
		BATCH_NAMED_FILES: "Para aplicar la receta a cada archivo, el paso {index} no puede nombrar archivos: quita \"files\".",
		BATCH_FROM_IMAGES: "El paso {index} crea un PDF con imágenes; esa receta no se puede aplicar archivo por archivo.",
		"batch.done": "{ok} de {total} archivos procesados.",
		PROTECTION_KEPT: "\"{name}\" está protegido y firmado: se firma tal cual, así que conserva su protección y sus firmas siguen válidas.",
		"step.protectPassword": "Proteger con contraseña (AES-256)",
		"step.protectRestrict": "Restringir el uso: {list}",
		"step.protectBoth": "Proteger con contraseña (AES-256) y restringir el uso: {list}",
		"step.signDigital": "Firmar digitalmente con el certificado \"{certificate}\"",
		"restrict.print": "sin imprimir",
		"restrict.copy": "sin copiar",
		"restrict.modify": "sin modificar",
		"visible.signed": "Firmado digitalmente por {name} · {date}",
		"note.signed": "Firmado por {name} (emitido por {issuer}; válido hasta {to}).",
		"note.signedInvisible": "La firma no tiene marca visible: se ve en el panel de firmas del lector de PDF.",
		"note.protected": "Para abrir el resultado se necesita la contraseña. Si la olvidas, no hay forma de recuperarla.",
		NOTHING_TO_REDACT: "El paso {index} no dice qué tachar: agrega textos, tipos de datos o áreas.",
		REDACTION_UNSUPPORTED: "Este PDF tiene contenido que Hilvana todavía no puede tachar con seguridad, así que no se entregó un archivo: un tachado sin comprobar podría dejar el texto debajo. Puede funcionar volver a guardarlo con «Imprimir → Guardar como PDF» del navegador y tacharlo de nuevo.",
		REDACTION_INCOMPLETE: "No se pudo comprobar que lo tachado desapareciera del archivo (páginas {pages}), así que no se entregó el resultado. Puede funcionar volver a guardarlo con «Imprimir → Guardar como PDF» del navegador y tacharlo de nuevo.",
		"step.redact": "Tachar de verdad: {what}",
		"redact.terms": "{count} textos",
		"redact.term": "1 texto",
		"redact.areas": "{count} áreas",
		"redact.area": "1 área",
		"redact.email": "correos",
		"redact.card": "números de tarjeta",
		"redact.number": "números de cuenta o identificación",
		"redact.phone": "teléfonos",
		"note.redact": "Tachado: {matches} coincidencias y {areas} áreas dibujadas, en las páginas {pages}. Lo que había debajo se eliminó del archivo.",
		"note.redactChecked": "Verificado: al leer el resultado, ya no hay texto dentro de las zonas tachadas.",
		"note.redactImagesPainted": "En {count} imágenes (un escaneo, por ejemplo) se borraron los píxeles bajo las zonas y la imagen original ya no está en el archivo; el resto de cada imagen se conserva.",
		"note.redactNothing": "No se encontró nada que tachar; el documento quedó igual.",
		"note.redactImagesRemoved": "{count} imágenes en un formato que no se puede editar se quitaron completas del archivo.",
		"note.redactStructure": "Se quitaron las etiquetas de accesibilidad, porque podían repetir el texto tachado.",
		"step.ocr": "Reconocer el texto de las páginas escaneadas (OCR en {language})",
		"step.ocrForce": "Reconocer el texto de todas las páginas (OCR en {language})",
		"lang.spa": "español",
		"lang.eng": "inglés",
		"note.ocr": "OCR: páginas {pages}, {words} palabras, confianza media {confidence} %. Ahora el texto se puede buscar, copiar y tachar.",
		"note.ocrCheck": "El OCR puede equivocarse: revisa las cifras y los nombres importantes.",
		"note.ocrNone": "Todas las páginas ya tenían texto; no hizo falta OCR.",
		"note.ocrUnreadable": "Las páginas {pages} son escaneos en un formato que aquí no se puede leer; en la web sí se pueden.",
		"step.merge": "Unir {files}",
		"step.unlock": "Quitar la contraseña y las restricciones del PDF, sin cambiar nada más",
		"step.mergeAll": "Unir todos los PDF en el orden recibido",
		"step.fromImages": "Crear un PDF con las imágenes {files}",
		"step.fromImagesAll": "Crear un PDF con todas las imágenes",
		"step.select": "Conservar solo {pages}",
		"step.remove": "Eliminar {pages}",
		"step.rotate": "Girar {angle}° {pages}",
		"step.stampText": "Escribir \"{text}\" en {pages}",
		"step.sign": "Firmar con \"{image}\" en {pages}",
		"step.watermark": "Agregar la marca de agua \"{text}\"",
		"step.numberPages": "Numerar las páginas",
		"step.stripMetadata": "Borrar los metadatos (autor, título, herramientas)",
		"step.setMetadata": "Cambiar los metadatos del documento",
		"step.optimize": "Optimizar la estructura del archivo",
		"step.compress": "Comprimir (nivel {level})",
		"step.compressTarget": "Comprimir hasta {target} como máximo",
		"step.splitEach": "Dividir en un archivo por página",
		"step.splitRanges": "Dividir en {count} archivos: {ranges}",
		"level.lossless": "sin pérdida",
		"level.balanced": "equilibrado",
		"level.strong": "fuerte",
		"level.max": "máximo",
		"level.none": "sin cambios",
		"note.compress": "Compresión: {before} → {after} (nivel {level}; {images} imágenes optimizadas)",
		"note.compressNone": "La compresión no logró reducir el archivo; se dejó igual.",
		"note.compressBarely": "El archivo casi no se redujo: no tenía imágenes que se pudieran achicar a este nivel. El texto y los gráficos vectoriales no se tocan.",
		"note.compressImagesKept": "Imágenes que quedaron como estaban: {count}. Son pequeñas, ya están a la resolución del nivel o usan un formato que aquí no se recomprime (JPEG 2000, JBIG2 o CCITT).",
		"note.targetMissed": "No se alcanzó {target}: lo más pequeño posible sin rasterizar el texto fue {after}.",
		"goal.maxBytes": "Pesa como máximo {expected}",
		"goal.pageCount": "Tiene exactamente {expected} páginas",
		"goal.maxPages": "Tiene como máximo {expected} páginas",
		"goal.noMetadata": "No contiene metadatos identificables",
		destructive: "(borra contenido o información; requiere confirmación)",
		"pages.all": "todas las páginas",
		"pages.last": "la última página",
		"pages.one": "la página {p}",
		"step.fillForm": "Llenar el formulario ({n}: {fields})",
		"step.fillFormFlatten": "Llenar el formulario ({n}: {fields}) y aplanarlo para que no se pueda editar",
		"form.fields1": "1 campo",
		"form.fieldsN": "{count} campos",
		"note.formFilled": "Se llenaron {count} campos del formulario.",
		"note.formFilled1": "Se llenó 1 campo del formulario.",
		"note.formFlattened1": "Se llenó 1 campo y el formulario quedó aplanado: ya no se puede editar.",
		"note.formFlattened": "Se llenaron {count} campos y el formulario quedó aplanado: ya no se puede editar.",
		"note.formXfaRemoved": "El formulario traía además una versión XFA (de Adobe LiveCycle); se llenó la versión estándar y se quitó la XFA.",
		FORM_ONE_DOCUMENT: "Para llenar un formulario, la receta debe recibir un solo documento: al unir varios se pierden los campos.",
		FORM_NO_FIELDS: "\"{name}\" no tiene campos de formulario para llenar.",
		FORM_UNKNOWN_FIELD: "El formulario no tiene un campo {field}. Campos: {fields}.",
		FORM_SIGNATURE_FIELD: "El campo {field} es para firma digital: se firma con el paso signDigital, no se llena.",
		FORM_READ_ONLY: "El campo {field} es de solo lectura.",
		FORM_VALUE_TYPE: "El valor para {field} no es del tipo correcto (se espera {expected}).",
		FORM_TOO_LONG: "El valor para {field} supera los {max} caracteres que admite el campo.",
		FORM_NOT_MULTILINE: "El campo {field} es de una sola línea: el valor no puede tener saltos de línea.",
		FORM_ONE_OPTION: "El campo {field} admite una sola opción.",
		FORM_UNKNOWN_OPTION: "El campo {field} no ofrece la opción \"{value}\". Opciones: {options}.",
		FORM_OVERWRITES: "Estos campos ya tenían un valor y se reemplazará en el resultado: {fields}.",
		FILENAME_PATTERN: "El nombre de salida usa partes que Hilvana no conoce: {tokens}. Se pueden usar {name}, {date} (o {date:YYYY-MM}), {n} (o {n:3}), {pages}, {part}, {title} y {field:campo}.",
		CROP_MODE: "Para recortar, indica márgenes mayores que cero o recorta automáticamente los bordes en blanco (una de las dos cosas).",
		CROP_TOO_SMALL: "La página {page} quedaría demasiado pequeña con esos márgenes (menos de 1,27 cm por lado).",
		OCR_ASSETS_UNAVAILABLE: "Conéctate a internet para descargar el idioma elegido. Después podrás usarlo sin conexión.",
		WORD_FONTS_UNAVAILABLE: "Para convertir Word sin conexión, antes hay que descargar sus fuentes una vez. Conéctate a internet: se volverá a intentar solo. Después funcionará sin conexión.",
		CROP_HIDES: "Recortar oculta lo que queda fuera, pero no lo borra del archivo. Para borrar contenido de verdad, usa «Tachar».",
		BLANK_PAGES: "Se quitarán las páginas {list}: están en blanco.",
		BLANK_PAGES1: "Se quitará la página {list}: está en blanco.",
		BLANK_PAGES_NONE: "No hay páginas en blanco: el documento quedará igual.",
		BLANK_PAGES_UNMEASURED: "Páginas {list}: no se pudo leer su imagen, así que se quedan.",
		BLANK_PAGES_LATER: "Las páginas en blanco se buscarán al aplicar este paso; el resultado dirá cuáles se quitaron.",
		"step.cropAuto": "Recortar los bordes en blanco en {pages}",
		"step.cropMargins": "Recortar {margins} en {pages}",
		"side.top": "arriba",
		"side.right": "a la derecha",
		"side.bottom": "abajo",
		"side.left": "a la izquierda",
		"step.flatten": "Aplanar formularios y anotaciones para que no se puedan editar",
		"step.flattenForms": "Aplanar el formulario para que no se pueda editar",
		"step.flattenAnnotations": "Aplanar las anotaciones para que no se puedan editar",
		"step.sanitize": "Sanear: quitar {what}",
		"sanitize.what.javascript": "scripts y acciones automáticas",
		"sanitize.what.attachments": "archivos adjuntos",
		"sanitize.what.links": "enlaces externos",
		"sanitize.javascript": "{count} scripts o acciones automáticas",
		"sanitize.attachments": "{count} archivos adjuntos",
		"sanitize.links": "{count} enlaces externos",
		"note.crop": "Se recortaron las páginas {list}.",
		"note.cropNothing": "Ninguna página cambió: no había nada que recortar.",
		"step.removeBlank": "Quitar las páginas en blanco",
		"step.removeBlankIn": "Quitar las páginas en blanco ({pages})",
		"step.deskew": "Enderezar las páginas escaneadas torcidas",
		"step.deskewIn": "Enderezar las páginas escaneadas torcidas ({pages})",
		"note.blankRemoved": "Se quitaron las páginas en blanco {list}.",
		"note.blankRemoved1": "Se quitó la página en blanco {list}.",
		"note.blankNone": "No había páginas en blanco.",
		"note.blankUnmeasured": "Páginas {list}: no se pudo leer su imagen, así que se quedaron.",
		"note.deskew": "Se enderezaron {list}.",
		"note.deskewPage": "la página {page} ({degrees}°)",
		"note.deskewNothing": "Ninguna página estaba torcida.",
		"note.deskewNoScans": "No había páginas escaneadas que enderezar: solo se enderezan páginas que son una imagen escaneada.",
		"note.deskewSkipped": "Páginas {list}: no son solo un escaneo (tienen texto o dibujos encima) y quedaron como estaban.",
		"note.deskewUnmeasured": "Páginas {list}: no se pudo medir su inclinación y quedaron como estaban.",
		"note.cropBlank": "Páginas {list}: están en blanco y quedaron como estaban.",
		"note.cropUnmeasured": "Páginas {list}: no se pudo medir su contenido (parecen dañadas) y quedaron como estaban.",
		"note.flatten": "Se aplanaron {fields} campos y {annotations} anotaciones: se ven igual, pero ya no se pueden editar.",
		"note.flattenNothing": "No había campos ni anotaciones que aplanar.",
		"note.linksRemoved": "Enlaces internos quitados porque su página no está en el resultado: {count}. Los demás van a su página en la nueva posición.",
		"note.bookmarksRemoved": "Marcadores quitados porque su página no está en el resultado: {count}.",
		"note.flattenKeptNotes": "{count} notas adhesivas o adjuntos quedaron igual: su contenido solo se ve al abrirlos, y aplanarlos lo perdería.",
		"note.flattenKeptNoAppearance": "{count} anotaciones quedaron igual y se pueden seguir editando: no traen su propia apariencia, así que Hilvana no puede dibujarlas tal como las ves.",
		"note.unchanged": "No se generó una copia, porque no había nada que cambiar.",
		"note.sanitize": "Se quitaron {what}.",
		"step.repair": "Reparar el PDF dañado y seguir con una copia limpia",
		REPAIR_ONE_PDF: "Reparar funciona con un solo PDF a la vez.",
		UNREPAIRABLE: "No se pudo recuperar ninguna página de este PDF: está demasiado dañado.",
		DAMAGED_PDF: "\"{name}\" está dañado y no se abre. «Reparar PDF» puede recuperar sus páginas.",
		"repair.none": "\"{name}\" no tenía nada que reparar: se usa tal como está.",
		"repair.done": "Se reparó \"{name}\" ({what}). Quedan {pages} página(s).",
		"repair.lost": "\"{name}\": faltan {count} de sus {declared} página(s); no se encontraron en el archivo.",
		"repair.blank": "\"{name}\": el contenido de la(s) página(s) {pages} se perdió; quedan en blanco.",
		"repair.partial": "\"{name}\": de la(s) página(s) {pages} solo se recuperó una parte; revísalas.",
		"repair.added": "\"{name}\": {count} página(s) que estaban fuera del índice del documento se añadieron al final; puede que su orden no sea el original.",
		"repair.size": "\"{name}\": la(s) página(s) {pages} perdieron su tamaño; se les dio el de las demás páginas.",
		"repair.streams": "\"{name}\": {count} imagen(es), fuente(s) u otros elementos internos estaban dañados; se conservó lo que se pudo leer.",
		"problem.header": "datos extraños antes del inicio",
		"problem.xref": "tabla de referencias rota",
		"problem.trailer": "faltaba el cierre del archivo",
		"problem.truncated": "archivo cortado",
		"problem.objects": "objetos ilegibles",
		"problem.streams": "contenido comprimido dañado",
		"problem.missingObjects": "referencias a partes que faltan",
		"problem.catalog": "faltaba el catálogo del documento",
		"problem.pageTree": "índice de páginas roto",
		"note.sanitizeNothing": "El archivo no tenía scripts, adjuntos ni enlaces externos.",
		"note.extract": "Se extrajeron {count} imágenes.",
		"note.extract1": "Se extrajo 1 imagen.",
		"note.extractSmall": "{count} imágenes muy pequeñas (líneas, puntos) se dejaron fuera; usa --min-size para incluirlas.",
		"note.extractUnreadable": "{count} imágenes no se pudieron leer.",
		"note.extractSmallWeb": "{count} imágenes muy pequeñas (líneas, puntos) se dejaron fuera.",
		"note.toWord": "Documento de Word con {paragraphs} párrafos, {tables} tablas y {images} imágenes. Revisa el diseño: las tablas sin bordes y los textos en columnas pueden quedar distintos.",
		"note.toWordScanned": "Las páginas {pages} son escaneos sin texto: salen como imagen. Pásalas antes por «Reconocer texto (OCR)» para poder editarlas.",
		"note.toWordScannedWeb": "Las páginas {pages} son escaneos sin texto: salen como imagen. Usa «Reconocer texto y volver a convertir» para poder editarlas.",
		"note.toWordStillScanned": "En las páginas {pages} no se reconoció texto: siguen saliendo como imagen.",
		"note.toWordUnreadable": "Las páginas {pages} están dañadas y salen en blanco.",
		"note.toExcel": "Libro de Excel listo. Hojas: {sheets} · tablas: {tables} · cifras convertidas en números: {numbers}. Revisa las tablas sin bordes y las celdas combinadas: pueden quedar distintas.",
		"note.toExcelDecimal": "Leí las cifras con «{mark}» como separador decimal, como en {example}.",
		"note.toExcelNoTables": "No encontré tablas: cada línea de texto va en una fila.",
		"note.toExcelTablesOnlyEmpty": "No se encontraron tablas. Activa «Incluir el texto fuera de las tablas» para convertir el texto disponible.",
		"note.toExcelHeaders": "Encabezados repetidos que quité, de tablas que siguen de una página a otra: {count}.",
		"note.toExcelScanned": "Las páginas {pages} son escaneos sin texto y quedan fuera. Pásalas antes por «Reconocer texto (OCR)».",
		"note.toExcelScannedWeb": "Las páginas {pages} son escaneos sin texto y quedan fuera. Usa «Reconocer texto y volver a convertir».",
		"note.toExcelStillScanned": "En las páginas {pages} no se reconoció texto: siguen fuera.",
		"note.toExcelUnreadable": "Las páginas {pages} están dañadas y quedan fuera.",
		"note.extractNone": "Este PDF no tiene imágenes que extraer en esas páginas. Si es un escaneo hecho de texto, usa «PDF a imágenes».",
		FORM_XFA: "El formulario tiene una versión XFA (de Adobe LiveCycle). Se llena la versión estándar y la XFA se quita del resultado.",
		FORM_REQUIRED_EMPTY: "Campos obligatorios que quedarán vacíos: {fields}.",
		FORM_MIXED_SCRIPTS: "Cada campo se dibuja con una sola fuente, y ninguna de las incluidas tiene a la vez todos sus caracteres. Faltan: {chars}. Separa los alfabetos en campos distintos.",
		"step.kdpPrepare": "Preparar el interior para KDP ({book}): tamaño de corte, márgenes, número par de páginas, sin anotaciones, marcadores ni metadatos",
		"step.kdpColoring": "Armar el interior de un libro para colorear para KDP ({book}) con las imágenes {files}: {sides}, dentro de los márgenes",
		"step.kdpColoringAll": "Armar el interior de un libro para colorear para KDP ({book}) con todas las imágenes: {sides}, dentro de los márgenes",
		"kdp.sides.single": "cada dibujo en una página derecha con el reverso en blanco",
		"kdp.sides.double": "un dibujo en cada página",
		"note.kdpColoring": "{count} dibujos en {pages} páginas, ajustados a los márgenes de KDP (medianil {inside}\", exteriores {outside}\").",
		"note.kdpColoring1": "Un dibujo en {pages} páginas, ajustado a los márgenes de KDP (medianil {inside}\", exteriores {outside}\").",
		"goal.kdp": "Cumple los requisitos de KDP para {book}",
		"goal.kdpOk": "Cumple los requisitos de KDP para {book}",
		"kdp.book": "{binding} {trim}\" {bleed}",
		"kdp.binding.paperback": "tapa blanda",
		"kdp.binding.hardcover": "tapa dura",
		"kdp.withBleed": "con sangrado",
		"kdp.noBleed": "sin sangrado",
		"kdp.ink.black-white": "tinta negra en papel blanco",
		"kdp.ink.black-cream": "tinta negra en papel crema",
		"kdp.ink.black-groundwood": "tinta negra en papel de pulpa mecánica",
		"kdp.ink.standard-color": "color estándar",
		"kdp.ink.premium-color": "color premium",
		KDP_UNSUPPORTED: "KDP no imprime {binding} de {trim}\" con {ink}.",
		KDP_TRIM_UNSUPPORTED: "El tamaño de corte \"{trim}\" no es válido para KDP.",
		"kdp.KDP_TRIM_UNSUPPORTED": "KDP no ofrece {binding} en {trim}\".",
		"kdp.KDP_INK_UNSUPPORTED": "KDP no ofrece {binding} de {trim}\" con esa tinta y papel ({ink}).",
		"kdp.KDP_PAGE_SIZE": "Páginas {list}: el tamaño debe ser {width} × {height}\". Se ajustan con {fix}.",
		"kdp.KDP_PAGE_ROTATED": "Páginas {list}: están giradas; KDP necesita las páginas derechas. Gíralas antes de preparar el libro.",
		"kdp.KDP_PAGE_COUNT_LOW": "Tiene {count} páginas y KDP pide al menos {min}. Se pueden completar con páginas en blanco: {pad}.",
		"kdp.KDP_PAGE_COUNT_HIGH": "Tiene {count} páginas y KDP admite como máximo {max} para este formato.",
		"kdp.KDP_PAGE_COUNT_ODD": "Tiene {count} páginas: KDP agrega una en blanco al final para que sean pares.",
		"kdp.KDP_TRAILING_BLANK_PAGES": "El PDF termina con {count} páginas en blanco seguidas; KDP permite hasta {max}. Agrega dibujos o contenido antes de subirlo.",
		"kdp.KDP_MARGINS": "Páginas {list}: hay contenido fuera de los márgenes (medianil {inside}\", exteriores {outside}\"). Sin sangrado, se ajusta con {fix}.",
		"kdp.KDP_FONTS_NOT_EMBEDDED": "Páginas {list}: fuentes sin incrustar ({fonts}). Expórtalo de nuevo con las fuentes incrustadas.",
		"kdp.KDP_FONTS_DECLARED": "Páginas {list}: declaran una fuente sin incrustar ({fonts}) con la que no escriben nada; todo el texto visible usa fuentes incrustadas. Si la revisión de KDP la señala, exporta de nuevo con todas las fuentes incrustadas.",
		"kdp.KDP_FONTS_DECLARED_ONLY": "Páginas {list}: además declaran una fuente sin incrustar ({fonts}) con la que no escriben nada. Al exportar de nuevo, incrusta todas las fuentes.",
		"kdp.KDP_LOW_RESOLUTION": "Páginas {list}: imágenes por debajo de {min} DPI (la más baja, {dpi} DPI). Usa imágenes de mayor resolución.",
		"kdp.KDP_TRANSPARENCY": "Páginas {list}: usan transparencias. KDP recomienda aplanarlas al exportar.",
		"kdp.KDP_ENCRYPTED": "El archivo está protegido; KDP no acepta archivos bloqueados.",
		"kdp.KDP_ANNOTATIONS": "Páginas {list}: tienen anotaciones o comentarios. Se quitan con {fix}.",
		"kdp.KDP_BOOKMARKS": "Tiene marcadores; KDP pide quitarlos. Se quitan con {fix}.",
		"kdp.KDP_METADATA": "Tiene metadatos; KDP pide no incluirlos. Se quitan con {fix}.",
		"kdp.KDP_UNMEASURED": "Páginas {list}: no se pudo medir su contenido (el archivo parece dañado), así que sus márgenes y la resolución de sus imágenes no se revisaron. Mira esas páginas en la vista previa de KDP.",
		"kdp.KDP_BROWSER_HEADERS": "Páginas {list}: parece impreso desde el navegador con encabezados y pies (fecha, dirección web o «n/N» en los bordes). Saldrían impresos en el libro y aquí no se pueden quitar: imprime de nuevo con «Encabezados y pies de página» desactivado.",
		"kdp.hint.fix": "el paso kdpPrepare (o --fix en la CLI)",
		"kdp.hint.pad": "padToMinimum en kdpPrepare (o --fix --pad en la CLI)",
		"kdp.removed.annotations": "{count} anotaciones",
		"kdp.removed.bookmarks": "los marcadores",
		"kdp.removed.metadata": "los metadatos",
		"note.kdpResized": "{count} páginas se ajustaron al tamaño de corte de {trim}\", sin deformarlas.",
		"note.kdpScaled": "Páginas {list}: el contenido se redujo para quedar dentro de los márgenes (hasta {percent} %). Revísalas.",
		"note.kdpMoved": "Páginas {list}: el contenido se movió, sin cambiar su tamaño, para quedar dentro de los márgenes.",
		"note.kdpAdded": "Se agregaron {count} páginas en blanco al final.",
		"note.kdpAdded1": "Se agregó una página en blanco al final.",
		"note.kdpRemoved": "Se quitaron {what}.",
		"list.and": " y ",
		"pages.many": "las páginas {p}"
	},
	en: {
		EMPTY_DOCUMENT: "The document has no pages.",
		INVALID_RANGE: "The page range \"{expr}\" is not valid.",
		PAGE_OUT_OF_RANGE: "Page {page} does not exist; the document has {pageCount}.",
		NO_INPUTS: "There are no input files.",
		ENCRYPTED: "This PDF uses a protection Hilvana cannot open (for example, a certificate). Open it in your PDF reader and save or print it as an unprotected PDF.",
		PASSWORD_REQUIRED: "This PDF needs a password to open.",
		WRONG_PASSWORD: "The password does not open this PDF.",
		UNLOCKED_PERMISSIONS: "\"{name}\" had usage restrictions (for example, no changes allowed). The result is saved without them: only do this with documents you have the right to modify.",
		UNLOCKED_PASSWORD: "\"{name}\" was opened with its password. The result is saved without a password.",
		INVALID_PDF: "The file is not a valid PDF.",
		UNSUPPORTED_IMAGE: "The image must be PNG or JPEG.",
		WOULD_REMOVE_ALL_PAGES: "The operation would remove every page.",
		INVALID_ARGUMENT: "A parameter is invalid.",
		UNSUPPORTED_CHARACTERS: "No file was made: Hilvana has no font for these characters in the text: {chars}. Remove or replace them to continue.",
		SCHEMA: "The recipe does not match the format: {issues}",
		UNKNOWN_INPUT: "The recipe uses \"{name}\", but there is no file with that name.",
		NOT_AN_IMAGE: "\"{name}\" must be a PNG or JPEG image.",
		HEIC_NOT_SUPPORTED: "This is a HEIC photo (iPhone). Hilvana on the web converts it in your browser; here, share it as JPEG first.",
		NOT_A_PDF: "\"{name}\" must be a PDF or a Word document (.docx).",
		NOT_DOCX: "\"{name}\" is not a Word document (.docx).",
		ENCRYPTED_DOCX: "\"{name}\" is password protected; open it in Word and save it without a password.",
		DOCX_TOO_LARGE: "\"{name}\" expands to an excessive size when opened; it was not processed, to protect your device.",
		CORRUPT_DOCX: "\"{name}\" is damaged or cannot be read.",
		"step.convertWord": "Convert {file} from Word to PDF",
		"step.mergeAllDocs": "Merge every document (PDF and Word) in the order received",
		"word.TEXTBOX_SKIPPED": "text boxes were skipped",
		"word.TEXTBOX_INLINED": "text box text was placed after the paragraph that anchors it",
		"word.FLOATING_IMAGE_INLINED": "floating images were placed inline with the text",
		"word.UNSUPPORTED_IMAGE_FORMAT": "images in an unsupported format (EMF/WMF/SVG) were skipped",
		"word.LEGACY_SHAPE_SKIPPED": "legacy (VML) shapes were skipped",
		"word.NOTES_SKIPPED": "footnotes were skipped",
		"word.FIRST_PAGE_HEADER_IGNORED": "the default header was also used on the first page",
		"word.PAGE_FIELD_IN_BODY": "a page number inside the body was left empty",
		"word.CONTENT_TALLER_THAN_PAGE": "some content is taller than the page",
		"word.someChars": "some symbols or emoji",
		"word.MISSING_GLYPHS": "these characters are not in the bundled fonts and were replaced with \"?\": {chars}",
		"word.MISSING_GLYPHS_DETAIL": "{count} different characters ({scripts}) are not in the bundled fonts and were replaced with \"?\". Check the PDF before using it. For example: {chars}{more}",
		"word.more": " and {count} more",
		"script.greek": "Greek",
		"script.cyrillic": "Cyrillic",
		"script.hebrew": "Hebrew",
		"script.arabic": "Arabic",
		"script.cjk": "Chinese or Japanese",
		"script.korean": "Korean",
		"script.thai": "Thai",
		"script.indic": "Indian scripts",
		"script.emoji": "emoji",
		"script.other": "other symbols",
		"word.COLUMNS_IGNORED": "columns that change within a page were set in a single column",
		"word.INTERNAL_LINKS_SKIPPED": "links to a bookmark the document does not have became plain text",
		"word.LINK_SCHEME_SKIPPED": "links that are not web or e-mail addresses (to files, say) became plain text",
		NO_PDF_INPUTS: "The recipe needs at least one PDF input.",
		UNLOCK_ONE_PDF: "Removing protection works on one PDF at a time.",
		NOT_PROTECTED: "\"{name}\" has no password or restrictions: the result is the same document.",
		SOURCE_NOT_FIRST: "Step {index} creates a new document; it can only come first.",
		SIGNED_INPUT: "\"{name}\" is digitally signed. The result is a new file and does not keep that signature. If the page shows a signature line written by another tool or an earlier version of Hilvana (such as \"Digitally signed by…\"), the copy will still show it although it is no longer a signature: keep and share the signed original.",
		SPLIT_NOT_LAST: "Step {index} splits the document into several files; it can only come last.",
		CONFIRMATION_REQUIRED: "The recipe has steps that remove content or information ({steps}). Confirm it to run it.",
		INVALID_CERTIFICATE: "The certificate cannot be read. It must be a .p12 or .pfx file with the private key.",
		WRONG_CERTIFICATE_PASSWORD: "The password does not open the certificate.",
		CERTIFICATE_EXPIRED: "The certificate expired on {to}. Sign with a valid certificate.",
		CERTIFICATE_NOT_YET_VALID: "The certificate is only valid from {from}.",
		NOT_A_CERTIFICATE: "\"{name}\" must be a .p12 or .pfx certificate.",
		CERTIFICATE_PASSWORD_REQUIRED: "Type the password for the certificate \"{name}\".",
		NOTHING_TO_PROTECT: "Step {index} protects nothing: set a password or remove a permission.",
		FINAL_NOT_LAST: "Step {index} produces the final file; it can only come last.",
		SELF_SIGNED_CERTIFICATE: "The certificate in \"{name}\" is self-signed: the signature is intact, but PDF readers will not recognize it as from a trusted authority.",
		SIGNATURES_KEPT: "\"{name}\" already has signatures; a new one is added without changing the document, so the earlier ones stay valid and no visible line is written.",
		MISSING_PAGES: "\"{name}\" is damaged: it declares {count} more page(s) than could be read. The result will have only the readable pages.",
		DAMAGED_CONTENT: "\"{name}\": pages {pages} are damaged and come out blank. “Repair PDF” says what was lost.",
		BATCH_NAMED_FILES: "To apply the recipe to each file, step {index} cannot name files: remove \"files\".",
		BATCH_FROM_IMAGES: "Step {index} builds a PDF from images; that recipe cannot be applied file by file.",
		"batch.done": "{ok} of {total} files processed.",
		PROTECTION_KEPT: "\"{name}\" is protected and signed: it is signed as it is, so it keeps its protection and its signatures stay valid.",
		"step.protectPassword": "Protect with a password (AES-256)",
		"step.protectRestrict": "Restrict use: {list}",
		"step.protectBoth": "Protect with a password (AES-256) and restrict use: {list}",
		"step.signDigital": "Sign digitally with the certificate \"{certificate}\"",
		"restrict.print": "no printing",
		"restrict.copy": "no copying",
		"restrict.modify": "no changes",
		"visible.signed": "Digitally signed by {name} · {date}",
		"note.signed": "Signed by {name} (issued by {issuer}; valid until {to}).",
		"note.signedInvisible": "The signature has no visible mark: it shows in the PDF reader's signature panel.",
		"note.protected": "Opening the result needs the password. If you forget it, there is no way to recover it.",
		NOTHING_TO_REDACT: "Step {index} does not say what to redact: add text, kinds of data or areas.",
		REDACTION_UNSUPPORTED: "This PDF has content Hilvana cannot redact safely yet, so no file was produced: an unchecked redaction could leave the text underneath. Saving it again with the browser's \"Print → Save as PDF\" and redacting that copy may work.",
		REDACTION_INCOMPLETE: "Could not confirm that what was redacted is gone from the file (pages {pages}), so no result was produced. Saving it again with the browser's \"Print → Save as PDF\" and redacting that copy may work.",
		"step.redact": "Redact for real: {what}",
		"redact.terms": "{count} texts",
		"redact.term": "1 text",
		"redact.areas": "{count} areas",
		"redact.area": "1 area",
		"redact.email": "email addresses",
		"redact.card": "card numbers",
		"redact.number": "account or ID numbers",
		"redact.phone": "phone numbers",
		"note.redact": "Redacted: {matches} matches and {areas} drawn areas, on pages {pages}. What was underneath was removed from the file.",
		"note.redactChecked": "Checked: reading the result back, there is no text left inside the redacted areas.",
		"note.redactImagesPainted": "In {count} images (a scan, say) the pixels under the areas were erased and the original image is no longer in the file; the rest of each image is kept.",
		"note.redactNothing": "Nothing to redact was found; the document is unchanged.",
		"note.redactImagesRemoved": "{count} images in a format that cannot be edited were removed from the file whole.",
		"note.redactStructure": "The accessibility tags were removed, since they could repeat the redacted text.",
		"step.ocr": "Recognize the text of scanned pages (OCR in {language})",
		"step.ocrForce": "Recognize the text of every page (OCR in {language})",
		"lang.spa": "Spanish",
		"lang.eng": "English",
		"note.ocr": "OCR: pages {pages}, {words} words, mean confidence {confidence} %. The text can now be searched, copied and redacted.",
		"note.ocrCheck": "OCR can make mistakes: check important figures and names.",
		"note.ocrNone": "Every page already had text; no OCR was needed.",
		"note.ocrUnreadable": "Pages {list} are scans in a format that cannot be read here; the web app can read them.",
		"step.merge": "Merge {files}",
		"step.unlock": "Remove the password and restrictions from the PDF, changing nothing else",
		"step.mergeAll": "Merge every PDF in the order received",
		"step.fromImages": "Build a PDF from the images {files}",
		"step.fromImagesAll": "Build a PDF from every image",
		"step.select": "Keep only {pages}",
		"step.remove": "Remove {pages}",
		"step.rotate": "Rotate {pages} by {angle}°",
		"step.stampText": "Write \"{text}\" on {pages}",
		"step.sign": "Sign with \"{image}\" on {pages}",
		"step.watermark": "Add the watermark \"{text}\"",
		"step.numberPages": "Number the pages",
		"step.stripMetadata": "Remove metadata (author, title, tools)",
		"step.setMetadata": "Change the document metadata",
		"step.optimize": "Optimize the file structure",
		"step.compress": "Compress ({level} level)",
		"step.compressTarget": "Compress to at most {target}",
		"step.splitEach": "Split into one file per page",
		"step.splitRanges": "Split into {count} files: {ranges}",
		"level.lossless": "lossless",
		"level.balanced": "balanced",
		"level.strong": "strong",
		"level.max": "maximum",
		"level.none": "unchanged",
		"note.compress": "Compression: {before} → {after} ({level} level; {images} images optimized)",
		"note.compressNone": "Compression could not make the file smaller; it was left as is.",
		"note.compressBarely": "The file barely got smaller: it had no images that could be reduced at this level. Text and vector graphics are never touched.",
		"note.compressImagesKept": "Images left as they were: {count}. They are small, already at the level's resolution, or in a format not recompressed here (JPEG 2000, JBIG2 or CCITT).",
		"note.targetMissed": "{target} was not reached: the smallest possible without rasterizing text was {after}.",
		"goal.maxBytes": "Is at most {expected}",
		"goal.pageCount": "Has exactly {expected} pages",
		"goal.maxPages": "Has at most {expected} pages",
		"goal.noMetadata": "Contains no identifying metadata",
		destructive: "(removes content or information; needs confirmation)",
		"pages.all": "all pages",
		"pages.last": "the last page",
		"pages.one": "page {p}",
		"step.fillForm": "Fill in the form ({n}: {fields})",
		"step.fillFormFlatten": "Fill in the form ({n}: {fields}) and flatten it so it can no longer be edited",
		"form.fields1": "1 field",
		"form.fieldsN": "{count} fields",
		"note.formFilled": "Filled in {count} form fields.",
		"note.formFilled1": "Filled in 1 form field.",
		"note.formFlattened1": "Filled in 1 field and flattened the form: it can no longer be edited.",
		"note.formFlattened": "Filled in {count} fields and flattened the form: it can no longer be edited.",
		"note.formXfaRemoved": "The form also carried an XFA version (from Adobe LiveCycle); the standard version was filled and the XFA part removed.",
		FORM_ONE_DOCUMENT: "To fill in a form, the recipe must take one document: joining several drops their fields.",
		FORM_NO_FIELDS: "\"{name}\" has no form fields to fill in.",
		FORM_UNKNOWN_FIELD: "The form has no field {field}. Fields: {fields}.",
		FORM_SIGNATURE_FIELD: "Field {field} is for a digital signature: sign it with the signDigital step instead.",
		FORM_READ_ONLY: "Field {field} is read-only.",
		FORM_VALUE_TYPE: "The value for {field} has the wrong type ({expected} expected).",
		FORM_TOO_LONG: "The value for {field} is longer than the {max} characters the field allows.",
		FORM_NOT_MULTILINE: "Field {field} is a single line: the value cannot contain line breaks.",
		FORM_ONE_OPTION: "Field {field} takes one option only.",
		FORM_UNKNOWN_OPTION: "Field {field} does not offer \"{value}\". Options: {options}.",
		FORM_OVERWRITES: "These fields already had a value, which the result replaces: {fields}.",
		FILENAME_PATTERN: "The output name uses parts Hilvana does not know: {tokens}. You can use {name}, {date} (or {date:YYYY-MM}), {n} (or {n:3}), {pages}, {part}, {title} and {field:name}.",
		CROP_MODE: "To crop, give margins above zero or trim the blank borders automatically (one or the other).",
		CROP_TOO_SMALL: "Page {page} would be too small with those margins (under half an inch a side).",
		OCR_ASSETS_UNAVAILABLE: "Connect to the internet to download the chosen language. After that you can use it offline.",
		WORD_FONTS_UNAVAILABLE: "To convert Word offline, its fonts must be downloaded once first. Connect to the internet: it will try again by itself. After that it works offline.",
		CROP_HIDES: "Cropping hides what falls outside, but does not delete it from the file. To really delete content, use \"Redact\".",
		BLANK_PAGES: "Pages {list} will be removed: they are blank.",
		BLANK_PAGES1: "Page {list} will be removed: it is blank.",
		BLANK_PAGES_NONE: "There are no blank pages: the document will stay the same.",
		BLANK_PAGES_UNMEASURED: "Pages {list}: their image could not be read, so they stay.",
		BLANK_PAGES_LATER: "Blank pages are looked for when this step runs; the result says which ones were removed.",
		"step.cropAuto": "Trim blank borders on {pages}",
		"step.cropMargins": "Crop {margins} on {pages}",
		"side.top": "from the top",
		"side.right": "from the right",
		"side.bottom": "from the bottom",
		"side.left": "from the left",
		"step.flatten": "Flatten forms and annotations so they can no longer be edited",
		"step.flattenForms": "Flatten the form so it can no longer be edited",
		"step.flattenAnnotations": "Flatten the annotations so they can no longer be edited",
		"step.sanitize": "Sanitize: remove {what}",
		"sanitize.what.javascript": "scripts and automatic actions",
		"sanitize.what.attachments": "attached files",
		"sanitize.what.links": "external links",
		"sanitize.javascript": "{count} scripts or automatic actions",
		"sanitize.attachments": "{count} attached files",
		"sanitize.links": "{count} external links",
		"note.crop": "Cropped pages {list}.",
		"note.cropNothing": "No page changed: there was nothing to crop.",
		"step.removeBlank": "Remove the blank pages",
		"step.removeBlankIn": "Remove the blank pages ({pages})",
		"step.deskew": "Straighten the slanted scanned pages",
		"step.deskewIn": "Straighten the slanted scanned pages ({pages})",
		"note.blankRemoved": "Removed blank pages {list}.",
		"note.blankRemoved1": "Removed blank page {list}.",
		"note.blankNone": "There were no blank pages.",
		"note.blankUnmeasured": "Pages {list}: their image could not be read, so they stayed.",
		"note.deskew": "Straightened {list}.",
		"note.deskewPage": "page {page} ({degrees}°)",
		"note.deskewNothing": "No page was slanted.",
		"note.deskewNoScans": "There were no scanned pages to straighten: only pages that are a scanned image are straightened.",
		"note.deskewSkipped": "Pages {list}: they are not just a scan (they have text or drawings on top) and were left as they were.",
		"note.deskewUnmeasured": "Pages {list}: their slant could not be measured and they were left as they were.",
		"note.cropBlank": "Pages {list}: they are blank and were left as they were.",
		"note.cropUnmeasured": "Pages {list}: their content could not be measured (they look damaged) and they were left as they were.",
		"note.flatten": "Flattened {fields} fields and {annotations} annotations: they look the same but can no longer be edited.",
		"note.flattenNothing": "There were no fields or annotations to flatten.",
		"note.linksRemoved": "Internal links removed because their page is not in the result: {count}. The others go to their page in its new position.",
		"note.bookmarksRemoved": "Bookmarks removed because their page is not in the result: {count}.",
		"note.flattenKeptNotes": "{count} sticky notes or attachments were left as they were: their content only shows when opened, and flattening would lose it.",
		"note.flattenKeptNoAppearance": "{count} annotations were left as they were and can still be edited: they carry no appearance of their own, so Hilvana cannot draw them as you see them.",
		"note.unchanged": "No copy was made, because there was nothing to change.",
		"note.sanitize": "Removed {what}.",
		"step.repair": "Repair the damaged PDF and continue with a clean copy",
		REPAIR_ONE_PDF: "Repairing works on one PDF at a time.",
		UNREPAIRABLE: "Not a single page of this PDF could be recovered: it is too damaged.",
		DAMAGED_PDF: "\"{name}\" is damaged and does not open. “Repair PDF” can recover its pages.",
		"repair.none": "\"{name}\" had nothing to repair: it is used as it is.",
		"repair.done": "Repaired \"{name}\" ({what}). It has {pages} page(s).",
		"repair.lost": "\"{name}\": {count} of its {declared} page(s) are missing; they could not be found in the file.",
		"repair.blank": "\"{name}\": the content of page(s) {pages} was lost; they come out blank.",
		"repair.partial": "\"{name}\": only part of page(s) {pages} could be recovered; check them.",
		"repair.added": "\"{name}\": {count} page(s) that were outside the document's page index were added at the end; their order may not be the original one.",
		"repair.size": "\"{name}\": page(s) {pages} lost their size; they were given the size of the other pages.",
		"repair.streams": "\"{name}\": {count} image(s), font(s) or other internal parts were damaged; what could be read was kept.",
		"problem.header": "junk before the start",
		"problem.xref": "broken cross-reference table",
		"problem.trailer": "missing end of file",
		"problem.truncated": "file cut short",
		"problem.objects": "unreadable objects",
		"problem.streams": "damaged compressed content",
		"problem.missingObjects": "references to missing parts",
		"problem.catalog": "missing document catalog",
		"problem.pageTree": "broken page index",
		"note.sanitizeNothing": "The file had no scripts, attachments or external links.",
		"note.extract": "Extracted {count} images.",
		"note.extract1": "Extracted 1 image.",
		"note.extractSmall": "{count} very small images (lines, dots) were left out; use --min-size to include them.",
		"note.extractUnreadable": "{count} images could not be read.",
		"note.extractSmallWeb": "{count} very small images (lines, dots) were left out.",
		"note.toWord": "Word document with {paragraphs} paragraphs, {tables} tables and {images} pictures. Check the layout: tables without borders and text in columns may come out different.",
		"note.toWordScanned": "Pages {pages} are scans with no text: they come out as a picture. Run \"Recognize text (OCR)\" first to edit them.",
		"note.toWordScannedWeb": "Pages {pages} are scans with no text: they come out as a picture. Use \"Recognize text and convert again\" to edit them.",
		"note.toWordStillScanned": "No text was recognized on pages {pages}: they still come out as a picture.",
		"note.toWordUnreadable": "Pages {pages} are damaged and come out blank.",
		"note.toExcel": "Excel workbook ready. Sheets: {sheets} · tables: {tables} · figures turned into numbers: {numbers}. Check tables without borders and merged cells: they may come out different.",
		"note.toExcelDecimal": "Figures were read with \"{mark}\" as the decimal mark, as in {example}.",
		"note.toExcelNoTables": "No tables were found: each line of text goes in a row.",
		"note.toExcelTablesOnlyEmpty": "No tables were found. Turn on “Include the text outside tables” to convert any available text.",
		"note.toExcelHeaders": "Repeated headers left out, of tables that run from one page to the next: {count}.",
		"note.toExcelScanned": "Pages {pages} are scans with no text and are left out. Run \"Recognize text (OCR)\" first.",
		"note.toExcelScannedWeb": "Pages {pages} are scans with no text and are left out. Use \"Recognize text and convert again\".",
		"note.toExcelStillScanned": "No text was recognized on pages {pages}: they are still left out.",
		"note.toExcelUnreadable": "Pages {pages} are damaged and are left out.",
		"note.extractNone": "This PDF has no images to extract on those pages. For a page made of text, use \"PDF to images\".",
		FORM_XFA: "The form has an XFA version (from Adobe LiveCycle). The standard version is filled, and the XFA part is removed from the result.",
		FORM_REQUIRED_EMPTY: "Required fields that will stay empty: {fields}.",
		FORM_MIXED_SCRIPTS: "Each field is drawn with one font, and none of the bundled ones has all of its characters. Missing: {chars}. Put each alphabet in its own field.",
		"step.kdpPrepare": "Prepare the KDP interior ({book}): trim size, margins, even page count, no annotations, bookmarks or metadata",
		"step.kdpColoring": "Build a KDP coloring book interior ({book}) from the images {files}: {sides}, inside the margins",
		"step.kdpColoringAll": "Build a KDP coloring book interior ({book}) from every image: {sides}, inside the margins",
		"kdp.sides.single": "each drawing on a right-hand page with a blank back",
		"kdp.sides.double": "one drawing on every page",
		"note.kdpColoring": "{count} drawings on {pages} pages, fitted to KDP's margins (gutter {inside}\", outside {outside}\").",
		"note.kdpColoring1": "One drawing on {pages} pages, fitted to KDP's margins (gutter {inside}\", outside {outside}\").",
		"goal.kdp": "Meets KDP requirements for {book}",
		"goal.kdpOk": "Meets KDP requirements for {book}",
		"kdp.book": "{trim}\" {binding}, {bleed}",
		"kdp.binding.paperback": "paperback",
		"kdp.binding.hardcover": "hardcover",
		"kdp.withBleed": "with bleed",
		"kdp.noBleed": "no bleed",
		"kdp.ink.black-white": "black ink on white paper",
		"kdp.ink.black-cream": "black ink on cream paper",
		"kdp.ink.black-groundwood": "black ink on groundwood paper",
		"kdp.ink.standard-color": "standard color",
		"kdp.ink.premium-color": "premium color",
		KDP_UNSUPPORTED: "KDP does not print {trim}\" {binding} books with {ink}.",
		KDP_TRIM_UNSUPPORTED: "The trim size \"{trim}\" is not valid for KDP.",
		"kdp.KDP_TRIM_UNSUPPORTED": "KDP does not offer {binding} books in {trim}\".",
		"kdp.KDP_INK_UNSUPPORTED": "KDP does not offer {trim}\" {binding} books with that ink and paper ({ink}).",
		"kdp.KDP_PAGE_SIZE": "Pages {list}: the page size must be {width} × {height}\". They are fitted with {fix}.",
		"kdp.KDP_PAGE_ROTATED": "Pages {list}: they are rotated; KDP needs upright pages. Turn them before preparing the book.",
		"kdp.KDP_PAGE_COUNT_LOW": "It has {count} pages and KDP needs at least {min}. Blank pages can be added with {pad}.",
		"kdp.KDP_PAGE_COUNT_HIGH": "It has {count} pages and KDP allows at most {max} for this format.",
		"kdp.KDP_PAGE_COUNT_ODD": "It has {count} pages: KDP adds a blank one at the end to make them even.",
		"kdp.KDP_TRAILING_BLANK_PAGES": "The PDF ends with {count} consecutive blank pages; KDP allows up to {max}. Add drawings or content before uploading.",
		"kdp.KDP_MARGINS": "Pages {list}: content crosses the margins (gutter {inside}\", outside {outside}\"). Without bleed, it is fitted with {fix}.",
		"kdp.KDP_FONTS_NOT_EMBEDDED": "Pages {list}: fonts not embedded ({fonts}). Export it again with fonts embedded.",
		"kdp.KDP_FONTS_DECLARED": "Pages {list}: they declare a font that is not embedded ({fonts}) but write nothing with it; all visible text uses embedded fonts. If KDP's review flags it, export again with all fonts embedded.",
		"kdp.KDP_FONTS_DECLARED_ONLY": "Pages {list}: they also declare a font that is not embedded ({fonts}) but write nothing with it. When exporting again, embed every font.",
		"kdp.KDP_LOW_RESOLUTION": "Pages {list}: images below {min} DPI (lowest {dpi} DPI). Use higher-resolution images.",
		"kdp.KDP_TRANSPARENCY": "Pages {list}: they use transparency. KDP recommends flattening it when exporting.",
		"kdp.KDP_ENCRYPTED": "The file is protected; KDP does not accept locked files.",
		"kdp.KDP_ANNOTATIONS": "Pages {list}: they have annotations or comments. They are removed with {fix}.",
		"kdp.KDP_BOOKMARKS": "It has bookmarks; KDP asks to remove them. They are removed with {fix}.",
		"kdp.KDP_METADATA": "It has metadata; KDP asks to leave it out. It is removed with {fix}.",
		"kdp.KDP_UNMEASURED": "Pages {list}: their content could not be measured (the file looks damaged), so their margins and image resolution were not checked. Look at those pages in KDP's previewer.",
		"kdp.KDP_BROWSER_HEADERS": "Pages {list}: it looks printed from a browser with headers and footers (a date, a web address or \"n/N\" at the edges). They would be printed in the book and cannot be removed here: print it again with \"Headers and footers\" turned off.",
		"kdp.hint.fix": "the kdpPrepare step (or --fix in the CLI)",
		"kdp.hint.pad": "padToMinimum in kdpPrepare (or --fix --pad in the CLI)",
		"kdp.removed.annotations": "{count} annotations",
		"kdp.removed.bookmarks": "the bookmarks",
		"kdp.removed.metadata": "the metadata",
		"note.kdpResized": "{count} pages were fitted to the {trim}\" trim size, without distorting them.",
		"note.kdpScaled": "Pages {list}: content was scaled down to stay inside the margins (down to {percent}%). Check them.",
		"note.kdpMoved": "Pages {list}: content was moved, at the same size, to stay inside the margins.",
		"note.kdpAdded": "{count} blank pages were added at the end.",
		"note.kdpAdded1": "A blank page was added at the end.",
		"note.kdpRemoved": "Removed {what}.",
		"list.and": " and ",
		"pages.many": "pages {p}"
	}
};
function t(lang, key, vars = {}) {
	return (messages[lang][key] ?? messages.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] === void 0 ? `{${k}}` : String(vars[k]));
}
/** «Short label» for a form field when the form gives one, else its name in quotes. */
function formFieldName(name, label) {
	if (!label) return `"${name}"`;
	return `«${(label.length <= 48 ? label : `${label.slice(0, 48).replace(/\s+\S*$/, "")}…`).replace(/[.:]$/, "")}»`;
}
/** "Fill in the form (3 fields: …)", naming the fields as `display` says. */
function describeFillForm(step, lang, display) {
	const names = Object.keys(step.values);
	const fields = names.slice(0, 4).map(display).join(", ") + (names.length > 4 ? "…" : "");
	const n = t(lang, names.length === 1 ? "form.fields1" : "form.fieldsN", { count: names.length });
	return t(lang, step.flatten ? "step.fillFormFlatten" : "step.fillForm", {
		n,
		fields
	});
}
/**
* A Word conversion warning. For characters printed as "?", it says how many, in which writing systems,
* and shows a few, saying how many more there are (QA, 7 December 2026, EX-07).
*/
function wordWarning(lang, code, missingChars, missing) {
	const shown = missing ? missingChars?.slice(0, 8) : missingChars;
	const chars = shown?.length ? shown.map((c) => `«${c}» (U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")})`).join(", ") : t(lang, "word.someChars");
	if (code === "MISSING_GLYPHS" && missing) {
		const scripts = missing.scripts.map((s) => t(lang, `script.${s}`)).join(", ");
		const rest = missing.count - (shown?.length ?? 0);
		return t(lang, "word.MISSING_GLYPHS_DETAIL", {
			count: missing.count,
			scripts,
			chars,
			more: rest > 0 ? t(lang, "word.more", { count: rest }) : ""
		});
	}
	return t(lang, `word.${code}`, { chars });
}
function formatBytes(n) {
	if (n < 1024) return `${n} B`;
	if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
	return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
/** "tapa blanda 8.5x11" sin sangrado" / "8.5x11" paperback, no bleed". */
function kdpBook(spec, lang) {
	return t(lang, "kdp.book", {
		binding: t(lang, `kdp.binding.${spec.binding}`),
		trim: spec.trim.replace(/\s+/g, ""),
		bleed: t(lang, spec.bleed ? "kdp.withBleed" : "kdp.noBleed")
	});
}
/**
* A page expression in words: "1,last" → "la página 1 y la última", "3-last" → "las páginas 3 a la
* última", "last-1" → "la penúltima página". Expressions it doesn't recognize are shown as written.
*/
function describePages(expr, lang) {
	const es = lang === "es";
	const tokens = expr.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
	const fromEnd = (k) => es ? k === 0 ? "la última" : k === 1 ? "la penúltima" : k === 2 ? "la antepenúltima" : `la ${k + 1}.ª desde el final` : k === 0 ? "the last" : k === 1 ? "the second to last" : k === 2 ? "the third to last" : `the ${ordinal(k + 1)} from the end`;
	const point = (x) => {
		if (/^\d+$/.test(x)) return { n: Number(x) };
		if (x === "last") return { words: fromEnd(0) };
		const m = /^last-(\d+)$/.exec(x);
		if (m) return { words: fromEnd(Number(m[1])) };
		return {};
	};
	const items = [];
	for (const tok of tokens) {
		if (tok === "all") return t(lang, "pages.all");
		if (tok === "odd" || tok === "even") {
			items.push({
				kind: "word",
				text: es ? tok === "odd" ? "las impares" : "las pares" : tok === "odd" ? "the odd ones" : "the even ones"
			});
			continue;
		}
		const range = /^(\d+|last(?:-\d+)?)-(\d+|last(?:-\d+)?)$/.exec(tok);
		if (range && !/^last-\d+$/.test(tok)) {
			const end = (p) => p.words ?? String(p.n);
			items.push({
				kind: "range",
				text: `${end(point(range[1]))} ${es ? "a" : "to"} ${end(point(range[2]))}`
			});
			continue;
		}
		const p = point(tok);
		if (p.n !== void 0) items.push({
			kind: "num",
			text: String(p.n)
		});
		else if (p.words) items.push({
			kind: "word",
			text: p.words
		});
		else return t(lang, /^\d+$/.test(expr.trim()) ? "pages.one" : "pages.many", { p: expr.trim() });
	}
	const join = (list) => list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} ${es ? "y" : "and"} ${list[list.length - 1]}`;
	const text = join(items.map((i) => i.text));
	const nums = items.filter((i) => i.kind === "num").length;
	const ranges = items.filter((i) => i.kind === "range").length;
	if (!nums && !ranges) {
		if (items.length > 1) return text;
		const tok = tokens[0];
		if (tok === "odd" || tok === "even") return es ? `las páginas ${tok === "odd" ? "impares" : "pares"}` : `${tok} pages`;
		return `${text} ${es ? "página" : "page"}`;
	}
	const one = nums === 1 && !ranges;
	return `${es ? one ? "la página" : "las páginas" : one ? "page" : "pages"} ${text}`;
}
function ordinal(n) {
	return `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : {
		1: "st",
		2: "nd",
		3: "rd"
	}[n % 10] ?? "th"}`;
}
/** What repair() recovered and what it lost, in plain language: one line each. */
function describeRepair(lang, name, report) {
	if (!report.repaired) return [t(lang, "repair.none", { name })];
	const list = (xs) => xs.length > 1 ? `${xs.slice(0, -1).join(", ")}${t(lang, "list.and")}${xs.at(-1)}` : xs[0] ?? "";
	const pages = (ns) => list(ns.map(String));
	const out = [t(lang, "repair.done", {
		name,
		what: list(report.problems.map((p) => t(lang, `problem.${p}`))),
		pages: report.pages
	})];
	if (report.lostPages) out.push(t(lang, "repair.lost", {
		name,
		count: report.lostPages,
		declared: report.declaredPages ?? report.pages + report.lostPages
	}));
	if (report.blankPages.length) out.push(t(lang, "repair.blank", {
		name,
		pages: pages(report.blankPages)
	}));
	if (report.partialPages.length) out.push(t(lang, "repair.partial", {
		name,
		pages: pages(report.partialPages)
	}));
	if (report.addedPages) out.push(t(lang, "repair.added", {
		name,
		count: report.addedPages
	}));
	if (report.guessedSize.length) out.push(t(lang, "repair.size", {
		name,
		pages: pages(report.guessedSize)
	}));
	const other = report.damagedStreams - report.partialPages.length;
	if (other > 0) out.push(t(lang, "repair.streams", {
		name,
		count: other
	}));
	return out;
}
function describeStep(step, lang) {
	const pages = (p, fallback) => describePages(p ?? fallback, lang);
	switch (step.op) {
		case "merge": return step.files ? t(lang, "step.merge", { files: step.files.join(", ") }) : t(lang, "step.mergeAll");
		case "unlock": return t(lang, "step.unlock");
		case "repair": return t(lang, "step.repair");
		case "fromImages": return step.files ? t(lang, "step.fromImages", { files: step.files.join(", ") }) : t(lang, "step.fromImagesAll");
		case "select": return t(lang, "step.select", { pages: pages(step.pages, "all") });
		case "remove": return t(lang, "step.remove", { pages: pages(step.pages, "all") });
		case "rotate": return t(lang, "step.rotate", {
			angle: step.angle,
			pages: pages(step.pages, "all")
		});
		case "stampText": return t(lang, "step.stampText", {
			text: step.text,
			pages: pages(step.pages, "all")
		});
		case "sign": return t(lang, "step.sign", {
			image: step.image,
			pages: pages(step.pages, "last")
		});
		case "watermark": return t(lang, "step.watermark", { text: step.text });
		case "numberPages": return t(lang, "step.numberPages");
		case "stripMetadata": return t(lang, "step.stripMetadata");
		case "setMetadata": return t(lang, "step.setMetadata");
		case "optimize": return t(lang, "step.optimize");
		case "compress": return step.targetBytes !== void 0 ? t(lang, "step.compressTarget", { target: formatBytes(step.targetBytes) }) : t(lang, "step.compress", { level: t(lang, `level.${step.level ?? "balanced"}`) });
		case "split": return step.ranges ? t(lang, "step.splitRanges", {
			count: step.ranges.length,
			ranges: step.ranges.join("; ")
		}) : t(lang, "step.splitEach");
		case "protect": {
			const list = [
				"print",
				"copy",
				"modify"
			].filter((k) => step[`allow${k[0].toUpperCase()}${k.slice(1)}`] === false).map((k) => t(lang, `restrict.${k}`)).join(", ");
			if (step.password && list) return t(lang, "step.protectBoth", { list });
			return step.password ? t(lang, "step.protectPassword") : t(lang, "step.protectRestrict", { list });
		}
		case "signDigital": return t(lang, "step.signDigital", { certificate: step.certificate });
		case "ocr": return t(lang, step.force ? "step.ocrForce" : "step.ocr", { language: t(lang, `lang.${step.language ?? "spa"}`) });
		case "kdpPrepare": return t(lang, "step.kdpPrepare", { book: kdpBook(step, lang) });
		case "kdpColoring": {
			const sides = t(lang, step.singleSided ?? true ? "kdp.sides.single" : "kdp.sides.double");
			return step.files ? t(lang, "step.kdpColoring", {
				book: kdpBook(step, lang),
				files: step.files.join(", "),
				sides
			}) : t(lang, "step.kdpColoringAll", {
				book: kdpBook(step, lang),
				sides
			});
		}
		case "fillForm": return describeFillForm(step, lang, (name) => name);
		case "removeBlank": return step.pages ? t(lang, "step.removeBlankIn", { pages: pages(step.pages, "all") }) : t(lang, "step.removeBlank");
		case "deskew": return step.pages ? t(lang, "step.deskewIn", { pages: pages(step.pages, "all") }) : t(lang, "step.deskew");
		case "crop": {
			const where = pages(step.pages, "all");
			if (step.auto) return t(lang, "step.cropAuto", { pages: where });
			return t(lang, "step.cropMargins", {
				margins: [
					"top",
					"right",
					"bottom",
					"left"
				].filter((k) => (step.margins?.[k] ?? 0) > 0).map((k) => `${step.margins[k]} mm ${t(lang, `side.${k}`)}`).join(", "),
				pages: where
			});
		}
		case "flatten": {
			const forms = step.forms !== false, annots = step.annotations !== false;
			return t(lang, forms && annots ? "step.flatten" : forms ? "step.flattenForms" : "step.flattenAnnotations");
		}
		case "sanitize": {
			const what = [
				"javascript",
				"attachments",
				"links"
			].filter((k) => step[k] !== false).map((k) => t(lang, `sanitize.what.${k}`));
			return t(lang, "step.sanitize", { what: what.length > 1 ? `${what.slice(0, -1).join(", ")}${t(lang, "list.and")}${what.at(-1)}` : what[0] ?? "—" });
		}
		case "redact": {
			const what = [];
			const nt = step.terms?.length ?? 0;
			if (nt) what.push(nt === 1 ? t(lang, "redact.term") : t(lang, "redact.terms", { count: nt }));
			for (const p of step.patterns ?? []) what.push(t(lang, `redact.${p}`));
			const na = step.areas?.length ?? 0;
			if (na) what.push(na === 1 ? t(lang, "redact.area") : t(lang, "redact.areas", { count: na }));
			return t(lang, "step.redact", { what: what.join(", ") || "—" });
		}
	}
}
/** Today's date as YYYY-MM-DD in the user's local time zone. */
function localDate(d = /* @__PURE__ */ new Date()) {
	const pad = (n) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// packages/recipes/dist/filename.js
/**
* Output names with patterns (PRD F-09): the input's name, dates, a counter for batches, the page
* count, the part of a split, and, on the device, the document's title or a form field's value.
*/
/** Tokens a filename pattern may use. */
const FILENAME_TOKENS = [
	"name",
	"date",
	"n",
	"pages",
	"part",
	"title",
	"field"
];
/** Tokens whose value comes from the document's content: never shown to an AI model (pillar M3). */
const CONTENT_TOKENS = ["title", "field"];
const TOKEN = /\{(\w+)(?::([^{}]*))?\}/g;
/** Tokens a pattern uses that Hilvana does not know, and malformed ones ("{n:x}", "{field}" without a name). */
function filenameProblems(pattern) {
	const bad = [];
	for (const m of pattern.matchAll(TOKEN)) {
		const [whole, token, arg] = m;
		if (!FILENAME_TOKENS.includes(token)) bad.push(whole);
		else if (token === "n" && arg !== void 0 && !/^\d{1,2}$/.test(arg)) bad.push(whole);
		else if (token === "field" && !arg?.trim()) bad.push(whole);
		else if (token === "date" && arg !== void 0 && !/^[YMD\-_. ]+$/.test(arg)) bad.push(whole);
		else if (token !== "n" && token !== "field" && token !== "date" && arg !== void 0) bad.push(whole);
	}
	return bad;
}
/** Which content tokens ({title}, {field:…}) a pattern uses. */
function contentTokens(pattern) {
	return [...pattern.matchAll(TOKEN)].filter((m) => CONTENT_TOKENS.includes(m[1])).map((m) => m[0]);
}
function formatDate(d, fmt = "YYYY-MM-DD") {
	const pad = (n) => String(n).padStart(2, "0");
	return fmt.replace("YYYY", String(d.getFullYear())).replace("YY", String(d.getFullYear()).slice(-2)).replace("MM", pad(d.getMonth() + 1)).replace("DD", pad(d.getDate()));
}
/**
* Fills a pattern. Empty values (no title, an empty field) leave no doubled separators behind:
* "{name}-{title}" with no title gives "{name}".
*/
function fillFilename(pattern, ctx) {
	const EMPTY = "\0";
	const or = (v) => v || EMPTY;
	return pattern.replace(TOKEN, (whole, token, arg) => {
		switch (token) {
			case "name": return or(ctx.name);
			case "date": return formatDate(ctx.now ?? /* @__PURE__ */ new Date(), arg);
			case "n": return String(ctx.n).padStart(Number(arg ?? 0), "0");
			case "pages": return String(ctx.pages);
			case "part": return or(ctx.part ?? "");
			case "title": return or(clean(ctx.title ?? ""));
			case "field": return or(clean(ctx.field?.(arg.trim()) ?? ""));
			default: return whole;
		}
	}).replace(/[-_ ]+\u0000/g, "").replace(/\u0000[-_ ]*/g, "").replace(/^[-_ ]+|[-_ ]+(?=\.pdf$|$)/gi, "");
}
/** A value fit for a file name: one line, no path separators, not too long. */
function clean(v) {
	return v.replace(/[\r\n\t]+/g, " ").replace(/[\\/]+/g, "-").trim().slice(0, 80);
}

// packages/recipes/dist/engine.js
const CERTIFICATE_NAME = /\.(p12|pfx)$/i;
const defaultWord = (docx) => wordToPdf(docx);
const conversions = /* @__PURE__ */ new WeakMap();
function convertOnce(convert, bytes) {
	let byBytes = conversions.get(convert);
	if (!byBytes) conversions.set(convert, byBytes = /* @__PURE__ */ new WeakMap());
	let p = byBytes.get(bytes);
	if (!p) byBytes.set(bytes, p = convert(bytes));
	return p;
}
const unlocked = /* @__PURE__ */ new WeakMap();
function unlockOnce(bytes, password = "") {
	let byPassword = unlocked.get(bytes);
	if (!byPassword) unlocked.set(bytes, byPassword = /* @__PURE__ */ new Map());
	let p = byPassword.get(password);
	if (!p) byPassword.set(password, p = unlock(bytes, password));
	return p;
}
/**
* Replaces protected PDFs with their unlocked copies. Files with only usage restrictions open on
* their own; files that need a password open with the one given for them. Says what was removed.
*/
async function unlockInputs(files, lang) {
	const out = [];
	const warnings = [];
	const protections = /* @__PURE__ */ new Map();
	const issues = [];
	const failed = /* @__PURE__ */ new Set();
	for (const f of files) {
		if (kindOf(f.bytes) !== "pdf") {
			out.push(f);
			continue;
		}
		try {
			const res = await unlockOnce(f.bytes, f.password);
			protections.set(f.name, res.protection);
			if (res.protection === "permissions") warnings.push(t(lang, "UNLOCKED_PERMISSIONS", { name: f.name }));
			if (res.protection === "password") warnings.push(t(lang, "UNLOCKED_PASSWORD", { name: f.name }));
			out.push({
				name: f.name,
				bytes: res.bytes,
				password: f.password
			});
		} catch (err) {
			failed.add(f.name);
			const issue = issueFromError(err, lang);
			issues.push({
				...issue,
				message: `"${f.name}": ${issue.message}`
			});
			out.push(f);
		}
	}
	return {
		files: out,
		warnings,
		issues,
		failed,
		protections
	};
}
const repaired = /* @__PURE__ */ new WeakMap();
function repairOnce(bytes) {
	let p = repaired.get(bytes);
	if (!p) repaired.set(bytes, p = repair(bytes));
	return p;
}
/** Inputs that repair() gave back unchanged: there was nothing to repair. */
const nothingToRepair = /* @__PURE__ */ new WeakSet();
/**
* Replaces each (already unlocked) PDF with its repaired copy, for recipes that start with `repair`.
* Says what was recovered and what was lost.
*/
async function repairInputs(files, lang, skip) {
	const out = [];
	const warnings = [];
	const issues = [];
	const failed = /* @__PURE__ */ new Set();
	for (const f of files) {
		if (kindOf(f.bytes) !== "pdf" && !looksLikeDamagedPdf(f.bytes)) {
			out.push(f);
			continue;
		}
		if (skip.has(f.name)) {
			out.push(f);
			continue;
		}
		try {
			const res = await repairOnce(f.bytes);
			if (!res.report.repaired) nothingToRepair.add(res.bytes);
			warnings.push(...describeRepair(lang, f.name, res.report));
			out.push({
				name: f.name,
				bytes: res.bytes,
				password: f.password
			});
		} catch (err) {
			failed.add(f.name);
			const issue = issueFromError(err, lang);
			issues.push({
				...issue,
				message: `"${f.name}": ${issue.message}`
			});
			out.push(f);
		}
	}
	return {
		files: out,
		warnings,
		issues,
		failed
	};
}
/** A file that may be a PDF with junk before its header (kindOf() only looks at the first bytes). */
function looksLikeDamagedPdf(bytes) {
	const head = bytes.subarray(0, 1024);
	for (let i = 0; i + 4 < head.length; i++) if (head[i] === 37 && head[i + 1] === 80 && head[i + 2] === 68 && head[i + 3] === 70 && head[i + 4] === 45) return true;
	return false;
}
/** What kind of file an input is. Certificates have no magic number, so they are told by their name. */
function kindOfFile(f) {
	const kind = kindOf(f.bytes);
	return kind === "other" && CERTIFICATE_NAME.test(f.name) ? "certificate" : kind;
}
/**
* A recipe made only of `signDigital` on one PDF signs that file as it is, so the signatures it
* already has stay valid. Any other recipe builds a new file first.
*/
function signsInPlace(recipe, docNames, kinds) {
	return recipe.steps.length === 1 && recipe.steps[0].op === "signDigital" && docNames.length === 1 && kinds.get(docNames[0]) === "pdf";
}
const certificates = /* @__PURE__ */ new WeakMap();
function readCertificateOnce(bytes, password) {
	let byPassword = certificates.get(bytes);
	if (!byPassword) certificates.set(bytes, byPassword = /* @__PURE__ */ new Map());
	let p = byPassword.get(password);
	if (!p) {
		byPassword.set(password, p = readCertificate(bytes, password));
		p.catch(() => byPassword.delete(password));
	}
	return p;
}
function kindOf(bytes) {
	if (bytes[0] === 37 && bytes[1] === 80 && bytes[2] === 68 && bytes[3] === 70) return "pdf";
	if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return "image";
	if (bytes[0] === 255 && bytes[1] === 216) return "image";
	if (bytes[0] === 80 && bytes[1] === 75 && isDocx(bytes)) return "word";
	return "other";
}
/** HEIC photos get their own message: they can be converted on the web, or shared as JPEG. */
function notAnImage(name, bytes, lang, step) {
	if (isHeif(bytes)) return {
		code: "HEIC_NOT_SUPPORTED",
		message: `"${name}": ${t(lang, "HEIC_NOT_SUPPORTED")}`,
		step
	};
	return {
		code: "NOT_AN_IMAGE",
		message: t(lang, "NOT_AN_IMAGE", { name }),
		step
	};
}
const SOURCE_OPS = /* @__PURE__ */ new Set([
	"merge",
	"unlock",
	"repair",
	"fromImages",
	"kdpColoring"
]);
function issueFromError(err, lang, step) {
	if (err instanceof HilvanaError) {
		const details = err.code.startsWith("FORM_") && typeof err.details.field === "string" ? {
			...err.details,
			field: `"${err.details.field}"`
		} : err.details;
		return {
			code: err.code,
			message: t(lang, err.code, details),
			step
		};
	}
	return {
		code: "UNKNOWN",
		message: String(err?.message ?? err),
		step
	};
}
/** Normalizes a recipe: if it does not start with a source step, prepend "merge all PDFs". */
function withSource(steps) {
	return SOURCE_OPS.has(steps[0].op) ? steps : [{ op: "merge" }, ...steps];
}
/**
* Validates a recipe against the actual inputs without running it:
* schema, file references, page ranges (by simulating page counts) and destructive steps.
* Only file names, kinds and page counts are read.
*/
async function plan(raw, files, langOrOpts = "es", internal = {}) {
	const opts = typeof langOrOpts === "string" ? { lang: langOrOpts } : langOrOpts;
	const lang = opts.lang ?? "es";
	const convert = opts.word ?? defaultWord;
	const parsed = Recipe.safeParse(raw);
	if (!parsed.success) {
		const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
		return {
			ok: false,
			issues: [{
				code: "SCHEMA",
				message: t(lang, "SCHEMA", { issues })
			}],
			steps: [],
			goals: [],
			destructiveSteps: [],
			warnings: []
		};
	}
	const recipe = parsed.data;
	const prepared = await unlockInputs(files, lang);
	files = prepared.files;
	const issues = [...prepared.issues];
	const repairWarnings = [];
	if (recipe.steps[0].op === "repair") {
		const fixed = await repairInputs(files, lang, prepared.failed);
		files = fixed.files;
		issues.push(...fixed.issues);
		repairWarnings.push(...fixed.warnings);
		for (const name of fixed.failed) prepared.failed.add(name);
	}
	const byName = new Map(files.map((f) => [f.name, f]));
	const kinds = new Map(files.map((f) => [f.name, kindOfFile(f)]));
	const docNames = files.filter((f) => ["pdf", "word"].includes(kinds.get(f.name))).map((f) => f.name);
	const imageNames = files.filter((f) => kinds.get(f.name) === "image").map((f) => f.name);
	const hasWord = docNames.some((n) => kinds.get(n) === "word");
	const inPlace = signsInPlace(recipe, docNames, kinds);
	const pageCounts = /* @__PURE__ */ new Map();
	const forms = /* @__PURE__ */ new Map();
	const warnings = [...prepared.warnings, ...repairWarnings];
	for (const name of docNames) {
		if (prepared.failed.has(name)) continue;
		try {
			if (kinds.get(name) === "word") {
				const res = await convertOnce(convert, byName.get(name).bytes);
				pageCounts.set(name, res.pageCount);
				for (const w of res.warnings) warnings.push(`${name}: ${wordWarning(lang, w, res.missingChars, res.missing)}`);
			} else {
				const info = await inspect(byName.get(name).bytes);
				pageCounts.set(name, info.pageCount);
				if (info.form) forms.set(name, info.form);
				if (info.signatures > 0) warnings.push(t(lang, inPlace ? "SIGNATURES_KEPT" : "SIGNED_INPUT", { name }));
				if (info.missingPages) warnings.push(t(lang, "MISSING_PAGES", {
					name,
					count: info.missingPages
				}));
				if (recipe.steps[0]?.op !== "repair") {
					const damaged = await unreadableContentPages(byName.get(name).bytes);
					if (damaged.length) warnings.push(t(lang, "DAMAGED_CONTENT", {
						name,
						pages: formatPages(damaged)
					}));
				}
				const protection = prepared.protections.get(name);
				if (inPlace && info.signatures > 0 && protection && protection !== "none") {
					const removed = t(lang, protection === "password" ? "UNLOCKED_PASSWORD" : "UNLOCKED_PERMISSIONS", { name });
					warnings.splice(warnings.indexOf(removed), 1, t(lang, "PROTECTION_KEPT", { name }));
				}
			}
		} catch (err) {
			if (err instanceof DocxError) issues.push({
				code: err.code,
				message: t(lang, err.code, { name })
			});
			else issues.push(issueFromError(err, lang));
		}
	}
	const steps = withSource(recipe.steps);
	const offset = steps.length - recipe.steps.length;
	let pages;
	let outputCount = 1;
	const predicted = [];
	let certificateCheck;
	let fillFormLabels;
	let blanks;
	const blankAt = steps.findIndex((s) => s.op === "removeBlank");
	if (internal.findBlanks !== false && blankAt === 1 && steps[0].op === "merge" && issues.length === 0) {
		const step = steps[1];
		const names = steps[0].files ?? docNames;
		try {
			const found = {
				blank: [],
				unmeasured: []
			};
			let start = 0;
			for (const name of names) {
				const f = byName.get(name);
				const bytes = kinds.get(name) === "word" ? (await convertOnce(convert, f.bytes)).pdf : f.bytes;
				const r = await findBlankPages(bytes, {
					maxInk: step.maxInk,
					wasmUrl: opts.wasmUrl
				});
				found.blank.push(...r.blank.map((b) => b.page + start));
				found.unmeasured.push(...r.unmeasured.map((p) => p + start));
				start += pageCounts.get(name) ?? 0;
			}
			const within = step.pages ? new Set(parsePageRange(step.pages, start)) : void 0;
			const keep = (p) => !within || within.has(p);
			blanks = {
				blank: found.blank.filter(keep),
				unmeasured: found.unmeasured.filter(keep),
				pageCount: start
			};
		} catch {
			blanks = void 0;
		}
	}
	steps.forEach((step, i) => {
		const n = i + 1 - offset;
		if (i > 0 && SOURCE_OPS.has(step.op)) issues.push({
			code: "SOURCE_NOT_FIRST",
			message: t(lang, "SOURCE_NOT_FIRST", { index: n }),
			step: n
		});
		const checkRange = (expr) => {
			if (expr === void 0 || pages === void 0) return [];
			try {
				return parsePageRange(expr, pages);
			} catch (err) {
				issues.push(issueFromError(err, lang, n));
				return [];
			}
		};
		switch (step.op) {
			case "merge": {
				const names = step.files ?? docNames;
				if (names.length === 0) issues.push({
					code: "NO_PDF_INPUTS",
					message: t(lang, "NO_PDF_INPUTS"),
					step: n
				});
				let total = 0;
				for (const name of names) if (!byName.has(name)) issues.push({
					code: "UNKNOWN_INPUT",
					message: t(lang, "UNKNOWN_INPUT", { name }),
					step: n
				});
				else if (!["pdf", "word"].includes(kinds.get(name))) issues.push({
					code: "NOT_A_PDF",
					message: t(lang, "NOT_A_PDF", { name }),
					step: n
				});
				else total += pageCounts.get(name) ?? 0;
				pages = total || void 0;
				break;
			}
			case "unlock": {
				const pdfNames = docNames.filter((name) => kinds.get(name) === "pdf");
				if (docNames.length !== 1 || pdfNames.length !== 1) issues.push({
					code: "UNLOCK_ONE_PDF",
					message: t(lang, "UNLOCK_ONE_PDF"),
					step: n
				});
				else {
					const name = pdfNames[0];
					if (!prepared.failed.has(name) && (prepared.protections.get(name) ?? "none") === "none") warnings.push(t(lang, "NOT_PROTECTED", { name }));
					pages = pageCounts.get(name);
				}
				break;
			}
			case "repair": {
				const pdfNames = docNames.filter((name) => kinds.get(name) === "pdf");
				if (docNames.length !== 1 || pdfNames.length !== 1) issues.push({
					code: "REPAIR_ONE_PDF",
					message: t(lang, "REPAIR_ONE_PDF"),
					step: n
				});
				else pages = pageCounts.get(pdfNames[0]);
				break;
			}
			case "fromImages": {
				const names = step.files ?? imageNames;
				if (names.length === 0) issues.push({
					code: "NO_INPUTS",
					message: t(lang, "NO_INPUTS"),
					step: n
				});
				for (const name of names) if (!byName.has(name)) issues.push({
					code: "UNKNOWN_INPUT",
					message: t(lang, "UNKNOWN_INPUT", { name }),
					step: n
				});
				else if (kinds.get(name) !== "image") issues.push(notAnImage(name, byName.get(name).bytes, lang, n));
				pages = names.length || void 0;
				break;
			}
			case "kdpColoring": {
				const names = step.files ?? imageNames;
				if (names.length === 0) issues.push({
					code: "NO_INPUTS",
					message: t(lang, "NO_INPUTS"),
					step: n
				});
				for (const name of names) if (!byName.has(name)) issues.push({
					code: "UNKNOWN_INPUT",
					message: t(lang, "UNKNOWN_INPUT", { name }),
					step: n
				});
				else if (kinds.get(name) !== "image") issues.push(notAnImage(name, byName.get(name).bytes, lang, n));
				let range;
				try {
					range = kdpPageRange(step);
				} catch {
					range = void 0;
				}
				if (!range) issues.push({
					code: "KDP_UNSUPPORTED",
					message: t(lang, "KDP_UNSUPPORTED", {
						binding: t(lang, `kdp.binding.${step.binding}`),
						trim: step.trim,
						ink: t(lang, `kdp.ink.${step.ink ?? "black-white"}`)
					}),
					step: n
				});
				let count = names.length * (step.singleSided ?? true ? 2 : 1);
				if ((step.padToMinimum ?? true) && range && count < range.min) count = range.min;
				if (count % 2 === 1) count += 1;
				pages = count || void 0;
				break;
			}
			case "select": {
				const sel = pages === void 0 ? [] : (() => {
					try {
						return parsePageRange(step.pages, pages, true);
					} catch (err) {
						issues.push(issueFromError(err, lang, n));
						return [];
					}
				})();
				if (sel.length) pages = sel.length;
				break;
			}
			case "remove": {
				const sel = checkRange(step.pages);
				if (pages !== void 0 && sel.length >= pages) issues.push({
					code: "WOULD_REMOVE_ALL_PAGES",
					message: t(lang, "WOULD_REMOVE_ALL_PAGES"),
					step: n
				});
				else if (pages !== void 0) pages -= sel.length;
				break;
			}
			case "sign":
				if (!byName.has(step.image)) issues.push({
					code: "UNKNOWN_INPUT",
					message: t(lang, "UNKNOWN_INPUT", { name: step.image }),
					step: n
				});
				else if (kinds.get(step.image) !== "image") issues.push(notAnImage(step.image, byName.get(step.image).bytes, lang, n));
				checkRange(step.pages ?? "last");
				break;
			case "protect":
				if (i !== steps.length - 1) issues.push({
					code: "FINAL_NOT_LAST",
					message: t(lang, "FINAL_NOT_LAST", { index: n }),
					step: n
				});
				if (!step.password && step.allowPrint !== false && step.allowCopy !== false && step.allowModify !== false) issues.push({
					code: "NOTHING_TO_PROTECT",
					message: t(lang, "NOTHING_TO_PROTECT", { index: n }),
					step: n
				});
				break;
			case "signDigital": {
				if (i !== steps.length - 1) issues.push({
					code: "FINAL_NOT_LAST",
					message: t(lang, "FINAL_NOT_LAST", { index: n }),
					step: n
				});
				const cert = byName.get(step.certificate);
				if (!cert) issues.push({
					code: "UNKNOWN_INPUT",
					message: t(lang, "UNKNOWN_INPUT", { name: step.certificate }),
					step: n
				});
				else if (kinds.get(step.certificate) !== "certificate") issues.push({
					code: "NOT_A_CERTIFICATE",
					message: t(lang, "NOT_A_CERTIFICATE", { name: step.certificate }),
					step: n
				});
				else if (!cert.password) issues.push({
					code: "CERTIFICATE_PASSWORD_REQUIRED",
					message: t(lang, "CERTIFICATE_PASSWORD_REQUIRED", { name: step.certificate }),
					step: n
				});
				else certificateCheck = {
					name: step.certificate,
					step: n
				};
				if (step.visible !== false) checkRange(step.pages ?? "last");
				break;
			}
			case "redact":
				if (!step.terms?.length && !step.patterns?.length && !step.areas?.length) issues.push({
					code: "NOTHING_TO_REDACT",
					message: t(lang, "NOTHING_TO_REDACT", { index: n }),
					step: n
				});
				for (const a of step.areas ?? []) if (pages !== void 0 && a.page > pages) issues.push({
					code: "PAGE_OUT_OF_RANGE",
					message: t(lang, "PAGE_OUT_OF_RANGE", {
						page: a.page,
						pageCount: pages
					}),
					step: n
				});
				break;
			case "fillForm": {
				if (docNames.length !== 1) {
					issues.push({
						code: "FORM_ONE_DOCUMENT",
						message: t(lang, "FORM_ONE_DOCUMENT"),
						step: n
					});
					break;
				}
				const name = docNames[0];
				if (prepared.failed.has(name)) break;
				const form = forms.get(name);
				if (!form) {
					issues.push({
						code: "FORM_NO_FIELDS",
						message: t(lang, "FORM_NO_FIELDS", { name }),
						step: n
					});
					break;
				}
				const fields = new Map(form.fields.map((f) => [f.name, f]));
				const shown = (name) => formFieldName(name, fields.get(name)?.label);
				const overwritten = [];
				for (const [field, value] of Object.entries(step.values)) {
					const info = fields.get(field);
					if (!info) {
						issues.push({
							code: "FORM_UNKNOWN_FIELD",
							message: t(lang, "FORM_UNKNOWN_FIELD", {
								field: shown(field),
								fields: form.fields.map((f) => f.name).slice(0, 30).join(", ")
							}),
							step: n
						});
						continue;
					}
					const problem = checkFormValue(info, value);
					if (problem) issues.push({
						code: problem.code,
						message: t(lang, problem.code, {
							...problem.details,
							field: shown(field)
						}),
						step: n
					});
					else if (info.hasValue) overwritten.push(field);
				}
				if (overwritten.length) warnings.push(t(lang, "FORM_OVERWRITES", { fields: overwritten.map(shown).join(", ") }));
				if (form.xfa) warnings.push(t(lang, "FORM_XFA"));
				fillFormLabels = (name) => shown(name);
				const missing = form.fields.filter((f) => f.required && !f.hasValue && !(f.name in step.values) && f.type !== "signature").map((f) => shown(f.name));
				if (missing.length) warnings.push(t(lang, "FORM_REQUIRED_EMPTY", { fields: missing.join(", ") }));
				break;
			}
			case "split":
				if (i !== steps.length - 1) issues.push({
					code: "SPLIT_NOT_LAST",
					message: t(lang, "SPLIT_NOT_LAST", { index: n }),
					step: n
				});
				for (const r of step.ranges ?? []) {
					const sel = checkRange(r);
					if (pages !== void 0 && sel.length === 0) issues.push({
						code: "INVALID_RANGE",
						message: t(lang, "INVALID_RANGE", { expr: r }),
						step: n
					});
				}
				outputCount = step.ranges ? step.ranges.length : pages;
				break;
			case "removeBlank":
				checkRange(step.pages);
				if (blanks && i === blankAt) {
					const list = blanks.blank;
					if (list.length && list.length >= blanks.pageCount) issues.push({
						code: "WOULD_REMOVE_ALL_PAGES",
						message: t(lang, "WOULD_REMOVE_ALL_PAGES"),
						step: n
					});
					warnings.push(list.length ? t(lang, list.length === 1 ? "BLANK_PAGES1" : "BLANK_PAGES", { list: formatPages(list) }) : t(lang, "BLANK_PAGES_NONE"));
					if (blanks.unmeasured.length) warnings.push(t(lang, "BLANK_PAGES_UNMEASURED", { list: formatPages(blanks.unmeasured) }));
					if (pages !== void 0) pages -= list.length;
				} else {
					warnings.push(t(lang, "BLANK_PAGES_LATER"));
					pages = void 0;
				}
				break;
			case "deskew":
				checkRange(step.pages);
				break;
			case "crop": {
				const margins = step.margins ? Object.values(step.margins).filter((v) => v !== void 0) : [];
				if (!!step.auto === !!step.margins || step.margins && !margins.some((v) => v > 0)) issues.push({
					code: "CROP_MODE",
					message: t(lang, "CROP_MODE"),
					step: n
				});
				checkRange(step.pages);
				warnings.push(t(lang, "CROP_HIDES"));
				break;
			}
			case "rotate":
			case "stampText":
			case "watermark":
			case "numberPages":
				checkRange(step.pages);
				break;
			case "kdpPrepare": {
				let range;
				try {
					range = kdpPageRange(step);
				} catch {
					range = void 0;
				}
				if (!range) issues.push({
					code: "KDP_UNSUPPORTED",
					message: t(lang, "KDP_UNSUPPORTED", {
						binding: t(lang, `kdp.binding.${step.binding}`),
						trim: step.trim,
						ink: t(lang, `kdp.ink.${step.ink ?? "black-white"}`)
					}),
					step: n
				});
				else if (pages !== void 0) {
					if (step.padToMinimum && pages < range.min) pages = range.min;
					if (pages % 2 === 1) pages += 1;
				}
				break;
			}
		}
		if (pages !== void 0) predicted.push(pages);
	});
	const pattern = recipe.output?.filename;
	if (pattern) {
		const bad = filenameProblems(pattern);
		if (bad.length) issues.push({
			code: "FILENAME_PATTERN",
			message: t(lang, "FILENAME_PATTERN", { tokens: bad.join(", ") })
		});
	}
	if (recipe.steps.filter((s) => FINAL_OPS.has(s.op)).length > 1 && !issues.some((x) => x.code === "FINAL_NOT_LAST" || x.code === "SPLIT_NOT_LAST")) {
		const n = recipe.steps.findIndex((s) => FINAL_OPS.has(s.op)) + 1;
		issues.push({
			code: "FINAL_NOT_LAST",
			message: t(lang, "FINAL_NOT_LAST", { index: n }),
			step: n
		});
	}
	let signer;
	if (certificateCheck) {
		const { name, step: n } = certificateCheck;
		try {
			signer = await readCertificateOnce(byName.get(name).bytes, byName.get(name).password);
			const now = /* @__PURE__ */ new Date();
			if (now < signer.validFrom) issues.push({
				code: "CERTIFICATE_NOT_YET_VALID",
				message: t(lang, "CERTIFICATE_NOT_YET_VALID", { from: localDate(signer.validFrom) }),
				step: n
			});
			else if (now > signer.validTo) issues.push({
				code: "CERTIFICATE_EXPIRED",
				message: t(lang, "CERTIFICATE_EXPIRED", { to: localDate(signer.validTo) }),
				step: n
			});
			if (signer.selfSigned) warnings.push(t(lang, "SELF_SIGNED_CERTIFICATE", { name }));
		} catch (err) {
			issues.push(issueFromError(err, lang, n));
		}
	}
	const destructiveSteps = recipe.steps.map((s, i) => isDestructive(s) ? i + 1 : 0).filter(Boolean);
	return {
		ok: issues.length === 0,
		recipe,
		issues,
		steps: steps.flatMap((s, i) => {
			if (i === 0 && offset === 1 && s.op === "merge" && !s.files && docNames.length === 1 && kinds.get(docNames[0]) === "pdf") return [];
			let text = s.op === "fillForm" && fillFormLabels ? describeFillForm(s, lang, fillFormLabels) : describeStep(s, lang);
			if (s.op === "compress" && !s.level && s.targetBytes === void 0 && recipe.goals?.maxBytes) text = t(lang, "step.compressTarget", { target: formatBytes(recipe.goals.maxBytes) });
			if (s.op === "merge") {
				const names = s.files ?? docNames;
				if (names.length === 1 && kinds.get(names[0]) === "word") text = t(lang, "step.convertWord", { file: names[0] });
				else if (!s.files && hasWord) text = t(lang, "step.mergeAllDocs");
			}
			return [`${text}${isDestructive(s) ? " " + t(lang, "destructive") : ""}`];
		}).map((text, i) => `${i + 1}. ${text}`),
		warnings,
		goals: describeGoals(recipe.goals, lang),
		destructiveSteps,
		predictedPages: predicted,
		outputCount,
		signer,
		...blanks ? { blankPages: {
			step: blankAt + 1 - offset,
			pages: blanks.blank,
			unmeasured: blanks.unmeasured
		} } : {}
	};
}
function describeGoals(goals, lang) {
	if (!goals) return [];
	return Object.entries(goals).filter(([, v]) => v !== void 0 && v !== false).map(([k, v]) => k === "kdp" ? t(lang, "goal.kdp", { book: kdpBook(v, lang) }) : t(lang, `goal.${k}`, { expected: k === "maxBytes" ? formatBytes(v) : v }));
}
var RecipeError = class extends Error {
	issues;
	constructor(issues) {
		super(issues.map((i) => i.message).join(" "));
		this.name = "RecipeError";
		this.issues = issues;
	}
};
const today = () => localDate();
/**
* Recipes can be shared, so their output name is only ever a file name: no folders, no "..",
* no characters Windows forbids, no leading dots.
*/
function safeFilename(name) {
	const cleaned = (name.split(/[\\/]+/).filter(Boolean).pop() ?? "").replace(/[<>:"|?*\u0000-\u001f]/g, "-").replace(/^\.+/, "").replace(/[. ]+$/, "").slice(0, 150);
	return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(cleaned) || !cleaned ? "documento-hilvana" : cleaned;
}
/**
* Validates, then executes a recipe locally and verifies its goals.
* Recipes with destructive steps only run with `confirmed: true`.
* Input byte arrays are never modified.
*/
async function run(raw, files, opts = {}) {
	const lang = opts.lang ?? "es";
	const convert = opts.word ?? defaultWord;
	const kdpHints = opts.kdpHints;
	const p = await plan(raw, files, {
		lang,
		word: convert
	}, { findBlanks: false });
	if (!p.ok || !p.recipe) throw new RecipeError(p.issues);
	if (p.destructiveSteps.length > 0 && !opts.confirmed) throw new RecipeError([{
		code: "CONFIRMATION_REQUIRED",
		message: t(lang, "CONFIRMATION_REQUIRED", { steps: p.destructiveSteps.join(", ") })
	}]);
	const recipe = p.recipe;
	const originals = files;
	files = (await unlockInputs(files, lang)).files;
	if (recipe.steps[0].op === "repair") files = (await repairInputs(files, lang, /* @__PURE__ */ new Set())).files;
	const byName = /* @__PURE__ */ new Map();
	const docs = [];
	const passwords = new Map(files.map((f) => [f.name, f.password]));
	for (const f of files) {
		const kind = kindOfFile(f);
		const bytes = kind === "word" ? (await convertOnce(convert, f.bytes)).pdf : f.bytes;
		byName.set(f.name, bytes);
		if (kind === "pdf" || kind === "word") docs.push({
			name: f.name,
			bytes
		});
	}
	const pdfs = docs;
	const images = files.filter((f) => kindOfFile(f) === "image");
	const kinds = new Map(files.map((f) => [f.name, kindOfFile(f)]));
	const inPlace = signsInPlace(recipe, docs.map((d) => d.name), kinds);
	let doc;
	const notes = [];
	const noop = {
		count: 0,
		kept: 0,
		missed: 0,
		barely: 0
	};
	const lost = emptyLinkReport();
	const steps = withSource(recipe.steps);
	for (const [i, step] of steps.entries()) {
		if (inPlace && step.op === "merge") {
			doc = originals.find((f) => f.name === docs[0].name).bytes;
			continue;
		}
		try {
			doc = await apply(step, doc, {
				byName,
				pdfs,
				images,
				notes,
				noop,
				lost,
				lang,
				goals: recipe.goals,
				fonts: opts.textFonts ?? (() => fallbackTextFonts()),
				passwords,
				ocr: opts.ocr,
				wasmUrl: opts.wasmUrl
			});
		} catch (err) {
			throw new RecipeError([issueFromError(err, lang, i + 1)]);
		}
	}
	const firstName = (files[0]?.name ?? "documento").replace(/\.[^.]+$/, "");
	const pattern = recipe.output?.filename ?? "{name}-hilvana.pdf";
	let fieldOf;
	if (/\{field:/.test(pattern)) {
		const filled = Object.fromEntries(recipe.steps.flatMap((s) => s.op === "fillForm" ? Object.entries(s.values) : []).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? v ? "X" : "" : v]));
		const inResult = await formValues(doc).catch(() => ({}));
		const all = {
			...files[0] && isPdf(files[0].bytes) ? await formValues(files[0].bytes).catch(() => ({})) : {},
			...inResult,
			...filled
		};
		fieldOf = (name) => all[name];
	}
	const last = steps[steps.length - 1];
	const parts = [];
	if (last.op === "split") try {
		(last.ranges ? await split$1(doc, last.ranges, lost) : await burst(doc, lost)).forEach((bytes, i) => parts.push({
			bytes,
			label: last.ranges ? last.ranges[i] : String(i + 1)
		}));
	} catch (err) {
		throw new RecipeError([issueFromError(err, lang, steps.length - (steps.length - recipe.steps.length))]);
	}
	else parts.push({ bytes: doc });
	if (lost.links) notes.push(t(lang, "note.linksRemoved", { count: lost.links }));
	if (lost.bookmarks) notes.push(t(lang, "note.bookmarksRemoved", { count: lost.bookmarks }));
	const outputs = [];
	const goals = [];
	let kdp;
	const openWith = last.op === "protect" ? last.password : inPlace ? passwords.get(docs[0].name) : void 0;
	const used = /* @__PURE__ */ new Set();
	for (const part of parts) {
		const info = await inspect(openWith ? (await unlock(part.bytes, openWith)).bytes : part.bytes);
		const label = part.label?.replace(/[^\w-]+/g, "_");
		const base = safeFilename(fillFilename(pattern, {
			name: firstName,
			n: opts.index ?? 1,
			pages: info.pageCount,
			part: label,
			title: info.metadata.title,
			field: fieldOf
		})).replace(/\.pdf$/i, "") || safeFilename(firstName);
		const stem = safeFilename(label && !/\{part\}/.test(pattern) ? `${base}-${label}` : base);
		let filename = `${stem}.pdf`;
		for (let n = 2; used.has(filename.toLowerCase()); n++) filename = `${stem} (${n}).pdf`;
		used.add(filename.toLowerCase());
		outputs.push({
			bytes: part.bytes,
			filename,
			pageCount: info.pageCount,
			byteLength: part.bytes.byteLength
		});
		for (const g of verify(recipe.goals, part.bytes, info, lang)) goals.push(parts.length > 1 ? {
			...g,
			message: `${filename}: ${g.message}`
		} : g);
		const kdpSpec = recipe.goals?.kdp ?? [...recipe.steps].reverse().find((s) => s.op === "kdpPrepare" || s.op === "kdpColoring");
		if (kdpSpec) {
			const spec = {
				binding: kdpSpec.binding,
				trim: kdpSpec.trim,
				bleed: kdpSpec.bleed,
				ink: kdpSpec.ink
			};
			const report = await kdpCheck(part.bytes, spec);
			kdp ??= report;
			for (const g of kdpGoals(report, spec, lang, kdpHints)) goals.push(parts.length > 1 ? {
				...g,
				message: `${filename}: ${g.message}`
			} : g);
		}
	}
	return {
		outputs,
		bytes: outputs[0].bytes,
		filename: outputs[0].filename,
		pageCount: outputs[0].pageCount,
		byteLength: outputs[0].byteLength,
		goals,
		allGoalsMet: goals.every((g) => g.met),
		steps: p.steps,
		warnings: p.warnings,
		notes,
		unchanged: docs.length === 1 && recipe.steps.length > 0 && noop.count === recipe.steps.length,
		keptAnnotations: noop.kept,
		targetMissed: noop.missed > 0,
		barelyReduced: noop.barely > 0,
		...kdp ? { kdp } : {}
	};
}
/** One goal line per KDP finding (warnings count as met), or one line saying the file is ready. */
function kdpGoals(report, spec, lang, hints = {}) {
	const fix = hints.fix ?? t(lang, "kdp.hint.fix");
	const pad = hints.pad ?? t(lang, "kdp.hint.pad");
	const book = kdpBook(spec, lang);
	if (!report.issues.length) return [{
		goal: "kdp",
		expected: spec,
		actual: true,
		met: true,
		message: `✓ ${t(lang, "goal.kdpOk", { book })}`
	}];
	const usedMissing = report.issues.some((i) => i.code === "KDP_FONTS_NOT_EMBEDDED");
	return report.issues.map((issue) => {
		const met = issue.severity === "warning";
		const pages = issue.pages ? formatPages(issue.pages) : "";
		const key = issue.code === "KDP_FONTS_DECLARED" && usedMissing ? "kdp.KDP_FONTS_DECLARED_ONLY" : `kdp.${issue.code}`;
		const message = t(lang, key, {
			...issue.details,
			list: pages,
			book,
			binding: t(lang, `kdp.binding.${spec.binding}`),
			ink: t(lang, `kdp.ink.${spec.ink ?? "black-white"}`),
			fix,
			pad
		});
		return {
			goal: "kdp",
			expected: spec,
			actual: issue,
			met,
			message: `${met ? "⚠" : "✗"} ${message}`
		};
	});
}
/** "1, 2, 3 y 7 más" style list, short enough for a status line. */
function formatPages(pages) {
	const shown = pages.slice(0, 12).join(", ");
	return pages.length > 12 ? `${shown}… (${pages.length})` : shown;
}
async function apply(step, doc, ctx) {
	const need = () => doc;
	switch (step.op) {
		case "merge": {
			const parts = step.files ? step.files.map((n) => ctx.byName.get(n)) : ctx.pdfs.map((f) => f.bytes);
			if (parts.length === 1 && isPdf(parts[0])) return parts[0];
			return merge(parts, ctx.lost);
		}
		case "unlock": return (await removeProtection(ctx.pdfs[0].bytes)).bytes;
		case "repair": {
			const bytes = ctx.pdfs[0].bytes;
			if (nothingToRepair.has(bytes) && ctx.noop) ctx.noop.count++;
			return bytes;
		}
		case "fromImages": return imagesToPdf(step.files ? step.files.map((n) => ctx.byName.get(n)) : ctx.images.map((f) => f.bytes), { pageSize: step.pageSize });
		case "kdpColoring": {
			const { lang } = ctx;
			const images = step.files ? step.files.map((n) => ctx.byName.get(n)) : ctx.images.map((f) => f.bytes);
			const { bytes, report } = await kdpColoringBook(images, {
				binding: step.binding,
				trim: step.trim,
				bleed: step.bleed,
				ink: step.ink
			}, {
				singleSided: step.singleSided,
				padToMinimum: step.padToMinimum
			});
			ctx.notes.push(t(lang, report.drawings.length === 1 ? "note.kdpColoring1" : "note.kdpColoring", {
				count: report.drawings.length,
				pages: report.pageCount,
				inside: report.margins.inside,
				outside: report.margins.outside
			}));
			if (report.added) ctx.notes.push(t(lang, report.added === 1 ? "note.kdpAdded1" : "note.kdpAdded", { count: report.added }));
			return bytes;
		}
		case "select": return selectPages(need(), step.pages, ctx.lost);
		case "remove": return removePages(need(), step.pages, ctx.lost);
		case "rotate": return rotate(need(), step.angle, step.pages);
		case "stampText": return stampText(need(), {
			...step,
			text: step.text.replace("{date}", today()),
			fonts: ctx.fonts
		});
		case "sign": return stampImage(need(), {
			image: ctx.byName.get(step.image),
			pages: step.pages,
			anchor: step.anchor,
			width: step.width,
			x: step.x,
			y: step.y
		});
		case "watermark": return watermark(need(), step.text, {
			...step,
			fonts: ctx.fonts
		});
		case "numberPages": return numberPages(need(), {
			...step,
			fonts: ctx.fonts
		});
		case "stripMetadata": return stripMetadata(need());
		case "setMetadata": return setMetadata(need(), step);
		case "optimize": return optimize(need());
		case "split": return need();
		case "ocr": {
			const { lang } = ctx;
			const { bytes, report } = await makeSearchable(need(), {
				lang: step.language,
				force: step.force,
				assets: ctx.ocr?.assets,
				pageWords: ctx.ocr?.pageWords
			});
			if (report.pages.length) {
				ctx.notes.push(t(lang, "note.ocr", {
					pages: report.pages.join(", "),
					words: report.words,
					confidence: Math.round(report.confidence * 100)
				}));
				ctx.notes.push(t(lang, "note.ocrCheck"));
			} else if (!report.unreadable.length) ctx.notes.push(t(lang, "note.ocrNone"));
			if (report.unreadable.length) ctx.notes.push(t(lang, "note.ocrUnreadable", { pages: report.unreadable.join(", ") }));
			return bytes;
		}
		case "redact": {
			const { lang } = ctx;
			const matches = step.terms?.length || step.patterns?.length ? await findText(need(), {
				terms: step.terms,
				patterns: step.patterns
			}) : [];
			const areas = [...matches.flatMap((m) => m.areas), ...step.areas ?? []];
			if (!areas.length) {
				ctx.notes.push(t(lang, "note.redactNothing"));
				return need();
			}
			const { bytes, report } = await redact(need(), { areas });
			const pagesList = report.pages.join(", ");
			ctx.notes.push(t(lang, "note.redact", {
				matches: matches.length,
				areas: step.areas?.length ?? 0,
				pages: pagesList
			}));
			ctx.notes.push(t(lang, "note.redactChecked"));
			if (report.imagesPainted) ctx.notes.push(t(lang, "note.redactImagesPainted", { count: report.imagesPainted }));
			if (report.imagesRemoved) ctx.notes.push(t(lang, "note.redactImagesRemoved", { count: report.imagesRemoved }));
			if (report.structureRemoved) ctx.notes.push(t(lang, "note.redactStructure"));
			return bytes;
		}
		case "protect": {
			const out = await protect(need(), step);
			if (step.password) ctx.notes.push(t(ctx.lang, "note.protected"));
			return out;
		}
		case "signDigital": {
			const certificate = ctx.byName.get(step.certificate);
			const password = ctx.passwords.get(step.certificate) ?? "";
			const who = await readCertificateOnce(certificate, password);
			const res = await signWithCertificate(need(), {
				certificate,
				password,
				openPassword: ctx.pdfs.length === 1 ? ctx.passwords.get(ctx.pdfs[0].name) : void 0,
				reason: step.reason,
				location: step.location,
				visible: step.visible === false ? false : {
					text: t(ctx.lang, "visible.signed", {
						name: who.name,
						date: today()
					}),
					pages: step.pages,
					anchor: step.anchor,
					fonts: ctx.fonts
				}
			});
			ctx.notes.push(t(ctx.lang, "note.signed", {
				name: res.signer.name,
				issuer: res.signer.issuer,
				to: localDate(res.signer.validTo)
			}));
			if (!res.visible) ctx.notes.push(t(ctx.lang, "note.signedInvisible"));
			return res.bytes;
		}
		case "fillForm": {
			const { bytes, report } = await fillForm(need(), step.values, {
				flatten: step.flatten,
				fonts: ctx.fonts
			});
			ctx.notes.push(t(ctx.lang, `${report.flattened ? "note.formFlattened" : "note.formFilled"}${report.filled.length === 1 ? "1" : ""}`, { count: report.filled.length }));
			if (report.xfaRemoved) ctx.notes.push(t(ctx.lang, "note.formXfaRemoved"));
			return bytes;
		}
		case "crop": {
			const pt = (v) => v === void 0 ? void 0 : v * 72 / 25.4;
			const { bytes, report } = await crop(need(), {
				...step.auto ? {
					auto: true,
					padding: pt(step.padding ?? 3)
				} : { margins: {
					top: pt(step.margins?.top),
					right: pt(step.margins?.right),
					bottom: pt(step.margins?.bottom),
					left: pt(step.margins?.left)
				} },
				pages: step.pages
			});
			ctx.notes.push(report.cropped.length ? t(ctx.lang, "note.crop", { list: formatPages(report.cropped) }) : t(ctx.lang, "note.cropNothing"));
			if (report.blank.length) ctx.notes.push(t(ctx.lang, "note.cropBlank", { list: formatPages(report.blank) }));
			if (report.unmeasured.length) ctx.notes.push(t(ctx.lang, "note.cropUnmeasured", { list: formatPages(report.unmeasured) }));
			return bytes;
		}
		case "removeBlank": {
			const { lang } = ctx;
			const found = await findBlankPages(need(), {
				pages: step.pages,
				maxInk: step.maxInk,
				wasmUrl: ctx.wasmUrl
			});
			const list = found.blank.map((b) => b.page);
			if (found.unmeasured.length) ctx.notes.push(t(lang, "note.blankUnmeasured", { list: formatPages(found.unmeasured) }));
			if (!list.length) {
				ctx.notes.push(t(lang, "note.blankNone"));
				if (ctx.noop) ctx.noop.count++;
				return need();
			}
			ctx.notes.push(t(lang, list.length === 1 ? "note.blankRemoved1" : "note.blankRemoved", { list: formatPages(list) }));
			return removePages(need(), list.join(","), ctx.lost);
		}
		case "deskew": {
			const { lang } = ctx;
			const { bytes, report } = await deskew(need(), {
				pages: step.pages,
				maxAngle: step.maxAngle,
				wasmUrl: ctx.wasmUrl
			});
			if (report.straightened.length) {
				const list = report.straightened.map((s) => t(lang, "note.deskewPage", {
					page: s.page,
					degrees: Math.abs(s.degrees).toFixed(1)
				})).join(", ");
				ctx.notes.push(t(lang, "note.deskew", { list }));
			} else {
				ctx.notes.push(t(lang, report.skipped.length && !report.level.length ? "note.deskewNoScans" : "note.deskewNothing"));
				if (ctx.noop) ctx.noop.count++;
			}
			if (report.skipped.length && report.straightened.length + report.level.length) ctx.notes.push(t(lang, "note.deskewSkipped", { list: formatPages(report.skipped) }));
			if (report.unmeasured.length) ctx.notes.push(t(lang, "note.deskewUnmeasured", { list: formatPages(report.unmeasured) }));
			return bytes;
		}
		case "flatten": {
			const { bytes, report } = await flatten(need(), {
				forms: step.forms,
				annotations: step.annotations
			});
			const changed = report.fields + report.annotations + report.removed > 0;
			const kept = report.kept.notes + report.kept.noAppearance;
			if (report.fields || report.annotations) ctx.notes.push(t(ctx.lang, "note.flatten", {
				fields: report.fields,
				annotations: report.annotations
			}));
			else if (!kept) ctx.notes.push(t(ctx.lang, "note.flattenNothing"));
			if (ctx.noop) ctx.noop.kept += kept;
			if (report.kept.notes) ctx.notes.push(t(ctx.lang, "note.flattenKeptNotes", { count: report.kept.notes }));
			if (report.kept.noAppearance) ctx.notes.push(t(ctx.lang, "note.flattenKeptNoAppearance", { count: report.kept.noAppearance }));
			if (!changed && ctx.noop) ctx.noop.count++;
			return bytes;
		}
		case "sanitize": {
			const { lang } = ctx;
			const { bytes, report } = await sanitize(need(), {
				javascript: step.javascript,
				attachments: step.attachments,
				links: step.links
			});
			const what = [
				report.javascript ? t(lang, "sanitize.javascript", { count: report.javascript }) : "",
				report.attachments ? t(lang, "sanitize.attachments", { count: report.attachments }) : "",
				report.links ? t(lang, "sanitize.links", { count: report.links }) : ""
			].filter(Boolean);
			ctx.notes.push(what.length ? t(lang, "note.sanitize", { what: what.length > 1 ? `${what.slice(0, -1).join(", ")}${t(lang, "list.and")}${what.at(-1)}` : what[0] }) : t(lang, "note.sanitizeNothing"));
			if (!what.length && ctx.noop) ctx.noop.count++;
			return bytes;
		}
		case "kdpPrepare": {
			const { lang } = ctx;
			const { bytes, report } = await kdpPrepare(need(), {
				binding: step.binding,
				trim: step.trim,
				bleed: step.bleed,
				ink: step.ink
			}, {
				fitMargins: step.fitMargins,
				padToMinimum: step.padToMinimum
			});
			if (report.resized.length) ctx.notes.push(t(lang, "note.kdpResized", {
				count: report.resized.length,
				trim: step.trim.replace(/\s+/g, "")
			}));
			const scaled = report.fitted.filter((f) => f.scale < .999);
			if (scaled.length) ctx.notes.push(t(lang, "note.kdpScaled", {
				list: formatPages(scaled.map((f) => f.page)),
				percent: Math.round(Math.min(...scaled.map((f) => f.scale)) * 100)
			}));
			const moved = report.fitted.filter((f) => f.scale >= .999);
			if (moved.length) ctx.notes.push(t(lang, "note.kdpMoved", { list: formatPages(moved.map((f) => f.page)) }));
			if (report.added) ctx.notes.push(t(lang, report.added === 1 ? "note.kdpAdded1" : "note.kdpAdded", { count: report.added }));
			const removed = [
				report.annotationsRemoved ? t(lang, "kdp.removed.annotations", { count: report.annotationsRemoved }) : "",
				report.bookmarksRemoved ? t(lang, "kdp.removed.bookmarks") : "",
				report.metadataRemoved ? t(lang, "kdp.removed.metadata") : ""
			].filter(Boolean);
			if (removed.length) ctx.notes.push(t(lang, "note.kdpRemoved", { what: removed.length > 1 ? `${removed.slice(0, -1).join(", ")}${t(lang, "list.and")}${removed.at(-1)}` : removed[0] }));
			return bytes;
		}
		case "compress": {
			const target = step.targetBytes ?? (step.level ? void 0 : ctx.goals?.maxBytes);
			const { bytes, report } = await compress(need(), {
				level: step.level,
				targetBytes: target
			});
			const { lang } = ctx;
			if (report.level === "none") {
				ctx.notes.push(t(lang, "note.compressNone"));
				if (ctx.noop && report.targetMet !== false) ctx.noop.count++;
			} else {
				ctx.notes.push(t(lang, "note.compress", {
					before: formatBytes(report.before),
					after: formatBytes(report.after),
					level: t(lang, `level.${report.level}`),
					images: report.images.recompressed
				}));
				if (report.after > report.before * .95) {
					ctx.notes.push(t(lang, "note.compressBarely"));
					if (ctx.noop) ctx.noop.barely++;
				}
			}
			if (report.images.skipped) ctx.notes.push(t(lang, "note.compressImagesKept", { count: report.images.skipped }));
			if (report.targetMet === false) {
				ctx.notes.push(t(lang, "note.targetMissed", {
					target: formatBytes(target),
					after: formatBytes(bytes.byteLength)
				}));
				if (ctx.noop) ctx.noop.missed++;
			}
			return bytes;
		}
	}
}
/** Checks the result against the recipe goals and explains each outcome. */
function verify(goals, bytes, info, lang = "es") {
	if (!goals) return [];
	const out = [];
	const add = (goal, expected, actual, met, fmt = (v) => v) => out.push({
		goal,
		expected,
		actual,
		met,
		message: `${met ? "✓" : "✗"} ${t(lang, `goal.${goal}`, { expected: fmt ? fmt(expected) : expected })}${fmt ? ` (${fmt(actual)})` : ""}`
	});
	if (goals.maxBytes !== void 0) add("maxBytes", goals.maxBytes, bytes.byteLength, bytes.byteLength <= goals.maxBytes, (v) => formatBytes(v));
	if (goals.pageCount !== void 0) add("pageCount", goals.pageCount, info.pageCount, info.pageCount === goals.pageCount);
	if (goals.maxPages !== void 0) add("maxPages", goals.maxPages, info.pageCount, info.pageCount <= goals.maxPages);
	if (goals.noMetadata) add("noMetadata", true, !info.hasMetadata, !info.hasMetadata, null);
	return out;
}
const isPdf = (b) => b[0] === 37 && b[1] === 80 && b[2] === 68 && b[3] === 70;

// packages/recipes/dist/batch.js
function split(files) {
	const docs = [];
	const shared = [];
	for (const f of files) {
		const kind = kindOfFile(f);
		(kind === "pdf" || kind === "word" ? docs : shared).push(f);
	}
	return {
		docs,
		shared
	};
}
/** A batch recipe cannot name documents: each run sees only one. */
function batchIssues(raw, lang) {
	const parsed = Recipe.safeParse(raw);
	if (!parsed.success) return [];
	const issues = [];
	parsed.data.steps.forEach((s, i) => {
		if (s.op === "merge" && s.files) issues.push({
			code: "BATCH_NAMED_FILES",
			message: t(lang, "BATCH_NAMED_FILES", { index: i + 1 }),
			step: i + 1
		});
		if (s.op === "fromImages" || s.op === "kdpColoring") issues.push({
			code: "BATCH_FROM_IMAGES",
			message: t(lang, "BATCH_FROM_IMAGES", { index: i + 1 }),
			step: i + 1
		});
	});
	return issues;
}
const prefixed = (name, issues) => issues.map((i) => ({
	...i,
	message: `"${name}": ${i.message}`
}));
async function planBatch(raw, files, opts = {}) {
	const lang = opts.lang ?? "es";
	const { docs, shared } = split(files);
	const issues = batchIssues(raw, lang);
	if (docs.length === 0) issues.push({
		code: "NO_PDF_INPUTS",
		message: t(lang, "NO_PDF_INPUTS")
	});
	if (issues.length) return {
		ok: false,
		issues,
		items: [],
		steps: [],
		goals: [],
		destructiveSteps: [],
		warnings: []
	};
	const items = [];
	for (const doc of docs) items.push({
		input: doc.name,
		plan: await plan(raw, [doc, ...shared], opts)
	});
	const first = items[0].plan;
	if (first.issues.some((i) => i.code === "SCHEMA")) return {
		ok: false,
		issues: first.issues,
		items,
		steps: [],
		goals: [],
		destructiveSteps: [],
		warnings: []
	};
	const perDoc = items.flatMap((it) => prefixed(it.input, it.plan.issues));
	const counts = items.map((it) => it.plan.outputCount);
	return {
		ok: perDoc.length === 0,
		issues: perDoc,
		items,
		steps: first.steps,
		goals: first.goals,
		destructiveSteps: first.destructiveSteps,
		outputCount: counts.every((c) => c !== void 0) ? counts.reduce((a, b) => a + b, 0) : void 0,
		warnings: [...new Set(items.flatMap((it) => it.plan.warnings))]
	};
}
/**
* Runs the recipe once per document. A document that fails does not stop the others: its
* problems are reported in its item. Throws only when the recipe itself cannot run as a batch.
*/
async function runBatch(raw, files, opts = {}) {
	const lang = opts.lang ?? "es";
	const { docs, shared } = split(files);
	const issues = batchIssues(raw, lang);
	if (docs.length === 0) issues.push({
		code: "NO_PDF_INPUTS",
		message: t(lang, "NO_PDF_INPUTS")
	});
	if (issues.length) throw new RecipeError(issues);
	const items = [];
	const outputs = [];
	const taken = /* @__PURE__ */ new Set();
	for (const [k, doc] of docs.entries()) try {
		const result = await run(raw, [doc, ...shared], {
			...opts,
			index: k + 1
		});
		for (const out of result.unchanged ? [] : result.outputs) {
			let filename = out.filename;
			for (let n = 2; taken.has(filename.toLowerCase()); n++) filename = out.filename.replace(/(\.pdf)?$/i, ` (${n})$1`);
			taken.add(filename.toLowerCase());
			out.filename = filename;
			outputs.push(out);
		}
		items.push({
			input: doc.name,
			ok: true,
			result
		});
	} catch (err) {
		if (err instanceof RecipeError && err.issues.some((i) => i.code === "SCHEMA" || i.code === "CONFIRMATION_REQUIRED")) throw err;
		const problems = err instanceof RecipeError ? err.issues : [{
			code: "UNKNOWN",
			message: String(err?.message ?? err)
		}];
		items.push({
			input: doc.name,
			ok: false,
			issues: prefixed(doc.name, problems)
		});
	}
	return {
		items,
		outputs,
		succeeded: items.filter((i) => i.ok).length,
		failed: items.filter((i) => !i.ok).length
	};
}

// packages/mcp/dist/safewrite.js
/** Device + inode of an existing file (catches symlinks, hard links and case-variant paths), or undefined. */
async function fileId(p) {
	try {
		const s = await promises.stat(p, { bigint: true });
		return `${s.dev}:${s.ino}`;
	} catch {
		return;
	}
}
var UnsafeOutputError = class extends Error {
	code;
	constructor(code, message) {
		super(message);
		this.code = code;
		this.name = "UnsafeOutputError";
	}
};
/**
* Writes a new file without ever writing through a symbolic link or onto an input:
* - refuses when the target is a symlink, or is the same file as any input (by device/inode);
* - without `overwrite`, refuses when the target exists;
* - with `overwrite`, writes a temporary file next to it and renames it into place.
*/
async function safeWrite(target, bytes, opts) {
	const lst = await promises.lstat(target).catch(() => void 0);
	if (lst?.isSymbolicLink()) throw new UnsafeOutputError("OUTPUT_IS_SYMLINK", `The output is a symbolic link: ${target}`);
	if (lst) {
		const id = await fileId(target);
		const inputIds = await Promise.all(opts.inputs.map(fileId));
		if (id && inputIds.includes(id)) throw new UnsafeOutputError("OUTPUT_IS_INPUT", "Refusing to overwrite an input file. Choose a new output name.");
		if (!opts.overwrite) throw new UnsafeOutputError("OUTPUT_EXISTS", `The output already exists: ${target}. Choose another name or set overwrite.`);
		const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.${Date.now()}.tmp`);
		await promises.writeFile(tmp, bytes, { flag: "wx" });
		try {
			await promises.rename(tmp, target);
		} catch (err) {
			await promises.rm(tmp, { force: true });
			throw err;
		}
		return;
	}
	try {
		await promises.writeFile(target, bytes, { flag: "wx" });
	} catch (err) {
		if (err.code === "EEXIST") throw new UnsafeOutputError("OUTPUT_EXISTS", `The output already exists: ${target}. Choose another name or set overwrite.`);
		throw err;
	}
}

// packages/mcp/dist/server.js
const VERSION = process.env.HILVANA_VERSION || createRequire(import.meta.url)("../package.json").version;
const fileRef = object({
	path: string().describe("Path to the file, inside an allowed folder. Relative paths start at the first allowed folder."),
	name: string().optional().describe("Name the recipe uses for this file. Defaults to the file name.")
});
const text = (value) => ({ content: [{
	type: "text",
	text: typeof value === "string" ? value : JSON.stringify(value, null, 2)
}] });
const fail = (message) => ({
	isError: true,
	content: [{
		type: "text",
		text: message
	}]
});
/**
* Passwords never travel through this server: they would pass through the AI model's provider.
* When a file needs one, tell the agent how the person can open it themselves.
*/
const PASSWORD_HINT = {
	es: "El archivo necesita contraseña. No la pidas por el chat: la persona puede quitarla en https://pdf.jorgegrajales.dev (herramienta \"Quitar contraseña\") o con `npx hilvana unlock <archivo.pdf> --password …`, guardar la copia sin protección en la carpeta autorizada y volver a intentarlo.",
	en: "The file needs a password. Do not ask for it in the chat: the person can remove it at https://pdf.jorgegrajales.dev (\"Remove password\" tool) or with `npx hilvana unlock <file.pdf> --password …`, save the unprotected copy in the allowed folder, and try again."
};
/**
* Signing with a certificate and protecting with a password need a secret, which would pass through
* the AI model here. Those recipes are refused with a pointer to where the person can do it.
* Restriction-only protection carries no secret and is allowed.
*/
const SECRET_REFUSAL = {
	es: "Esta receta necesita un secreto (la contraseña de un certificado o una contraseña nueva para el PDF), y aquí pasaría por el modelo de IA. No la pidas por el chat: la persona puede hacer ese paso en https://pdf.jorgegrajales.dev o con `npx hilvana certify` / `npx hilvana protect`, que la piden en su equipo. Puedes preparar el resto de la receta sin ese paso.",
	en: "This recipe needs a secret (a certificate password, or a new password for the PDF), and here it would pass through the AI model. Do not ask for it in the chat: the person can do that step at https://pdf.jorgegrajales.dev or with `npx hilvana certify` / `npx hilvana protect`, which ask for it on their own machine. You can prepare the rest of the recipe without that step."
};
function needsSecret(recipe) {
	const steps = recipe?.steps;
	if (!Array.isArray(steps)) return false;
	return steps.some((s) => s?.op === "signDigital" || s?.op === "protect" && s.password !== void 0);
}
/**
* "{title}" and "{field:…}" put document content in the output name, and the result's names come back
* to the model here: refused, as page text is (pillar M3). The CLI and the web fill them on the device.
*/
const CONTENT_NAME_REFUSAL = {
	es: "El nombre de salida usa {tokens}, que copian contenido del documento (el título o el valor de un campo) en el nombre del archivo, y aquí ese nombre volvería al modelo de IA. Usa {name}, {date}, {n}, {pages} o {part}. Para nombrar con el título o un campo, la persona puede correr la receta con `npx hilvana run` o en https://pdf.jorgegrajales.dev.",
	en: "The output name uses {tokens}, which copy document content (the title or a field value) into the file name, and here that name would come back to the AI model. Use {name}, {date}, {n}, {pages} or {part}. To name files by title or by a field, the person can run the recipe with `npx hilvana run` or at https://pdf.jorgegrajales.dev."
};
function contentInName(recipe) {
	const name = recipe?.output?.filename;
	return typeof name === "string" ? contentTokens(name) : [];
}
const refuseContentName = (l, tokens) => fail(JSON.stringify({
	ok: false,
	issues: [{
		code: "CONTENT_IN_NAME",
		message: CONTENT_NAME_REFUSAL[l].replace("{tokens}", tokens.join(", "))
	}]
}, null, 2));
const refuseSecret = (l) => fail(JSON.stringify({
	ok: false,
	issues: [{
		code: "SECRET_NOT_ALLOWED",
		message: SECRET_REFUSAL[l]
	}]
}, null, 2));
const withPasswordHint = (issues, l) => issues.some((i) => i.code === "PASSWORD_REQUIRED") ? {
	ok: false,
	issues,
	hint: PASSWORD_HINT[l]
} : {
	ok: false,
	issues
};
async function loadFiles(guard, refs) {
	const files = [];
	const realPaths = [];
	for (const ref of refs) {
		const real = await guard.readable(ref.path);
		realPaths.push(real);
		files.push({
			name: ref.name ?? path.basename(real),
			bytes: new Uint8Array(await promises.readFile(real))
		});
	}
	const names = files.map((f) => f.name);
	const dup = names.find((n, i) => names.indexOf(n) !== i);
	if (dup) throw new Error(`Two inputs share the name "${dup}". Give them distinct names.`);
	return {
		files,
		realPaths
	};
}
const engineInput = _enum([
	"auto",
	"native",
	"libreoffice"
]).optional().describe("Word engine. native: built-in; libreoffice: local LibreOffice install; auto (default): built-in, falling back to LibreOffice if content had to be dropped. All local.");
function converter(engine) {
	return (docx) => convertWord(docx, { engine: engine ?? "auto" });
}
/** Every recipe step, from the schema itself, so the instructions never fall behind. */
const STEP_OPS = Step.options.map((o) => o.shape.op.value);
function createServer(guard, defaults = {}) {
	const shelf = defaults.recipes;
	const server = new McpServer({
		name: "hilvana",
		version: VERSION
	}, { instructions: [
		`Hilvana runs PDF workflows locally as recipes: a JSON list of steps (${STEP_OPS.join(", ")}) plus optional goals (maxBytes, pageCount, maxPages, noMetadata). The full schema is the hilvana://recipe-schema resource.`,
		"Many tasks are a recipe with one step, run with recipe_run: sanitize (remove scripts, attachments and external links) {\"op\":\"sanitize\"}; flatten forms and annotations {\"op\":\"flatten\"}; remove usage restrictions {\"op\":\"unlock\"}; repair a damaged PDF {\"op\":\"repair\"}; compress {\"op\":\"compress\"}; make a scan searchable {\"op\":\"ocr\"}; remove metadata {\"op\":\"stripMetadata\"}; crop blank borders {\"op\":\"crop\",\"auto\":true}; straighten slanted scans {\"op\":\"deskew\"} (before ocr); number pages {\"op\":\"numberPages\"}. Use recipe_plan first to show the person what will happen.",
		"There is deliberately no tool that returns page text or images: the content would end up in the model's context, and Hilvana's promise is that the agent sees structure, never content. When the person wants to read, edit or copy the text, use pdf_to_word: it writes an editable .docx into their folder without the text passing through the chat. For tables and figures (statements, invoices, reports), use pdf_to_excel: it writes an .xlsx with the tables in cells and the figures as numbers, also without the content passing through the chat. To search or redact text, use a recipe (redact with terms or patterns), which matches on the device.",
		"Scanned PDFs have no text until OCR: {\"op\":\"ocr\"} (language \"spa\" default, or \"eng\") adds an invisible text layer on this machine, after which pdf text can be searched and redacted by terms. OCR can misread: mention it when figures matter.",
		"To redact for real use the redact step: {\"op\":\"redact\",\"terms\":[\"123456789\"],\"patterns\":[\"email\",\"number\"]} removes the text, image pixels and shapes under each match from the file (not just covers them) and checks the result; \"areas\" (page, x, y, width, height in points from the bottom-left) covers scanned parts. It is destructive: show the plan and get the user's agreement first.",
		"To remove blank pages (empty pages, or scans with only dust or the faint show-through of the back) use {\"op\":\"removeBlank\"}. It is destructive: recipe_plan with the file lists the pages it would remove (in warnings and blankPages); show them and get the user's agreement first. Pages whose scan cannot be read always stay.",
		"To make files smaller use the compress step: {\"op\":\"compress\"} with goals.maxBytes aims for that size automatically; levels are lossless, balanced (150 dpi images, default), strong (110 dpi) and max (72 dpi). Text is never rasterized.",
		"Word documents (.docx) are accepted anywhere a PDF is: they are converted locally first. Use word_to_pdf for a plain conversion, or include .docx files in a recipe (e.g. merge a .docx with PDFs).",
		"Recipes can end with protect (allowPrint/allowCopy/allowModify false restricts use). Password protection and signDigital (certificate signatures) need a secret and are refused here: never ask for passwords in the chat; point the person to https://pdf.jorgegrajales.dev or `npx hilvana protect` / `npx hilvana certify`.",
		"Amazon KDP print books: kdp_check reports what KDP would reject (trim size, page count, margins and gutter, unembedded fonts, images under 300 DPI, annotations, bookmarks, metadata). To fix it, run a recipe with {\"op\":\"kdpPrepare\",\"binding\":\"paperback\",\"trim\":\"8.5x11\"} (binding paperback or hardcover; bleed true when art reaches the page edge; padToMinimum to add blank pages up to KDP's minimum). It is destructive (it scales content into the margins and removes bookmarks and metadata): show the plan and get the user's agreement first. The result is checked against KDP automatically.",
		"To remove usage restrictions from one PDF and change nothing else, use {\"op\":\"unlock\"} as the only step. Files that need a password to open cannot be unlocked here (see below).",
		"When a PDF is reported as damaged or not valid (INVALID_PDF), or pdf_inspect says pages could not be read, start the recipe with {\"op\":\"repair\"}: it rebuilds a broken cross-reference table, recovers what is left of a file cut short and rebuilds a broken page tree, locally. The run says which pages were recovered, left blank or lost: tell the person. Later steps work on the clean copy. If not a single page can be recovered it fails with UNREPAIRABLE.",
		...shelf ? [`The person keeps saved recipes in ${shelf.folder}: call recipe_list to see them, and pass saved="<id>" to recipe_plan and recipe_run instead of writing the recipe again. Prefer a saved recipe when one fits the request.`] : [],
		`Workflow: 1) pdf_list or pdf_inspect to learn page counts; 2) recipe_plan to validate and show the user the steps; 3) recipe_run. Destructive steps (${[...DESTRUCTIVE_OPS].join(", ")}, and fillForm with flatten) need confirm=true, and you should only set it after the user agrees.`,
		"Inputs are never modified; results are written to a new file. All processing happens on this computer. Hilvana never uploads files and never returns page text or images, only structure (page count, sizes, metadata presence).",
		`Allowed folders: ${guard.roots.join(", ")}`
	].join("\n") });
	server.registerResource("recipe-schema", "hilvana://recipe-schema", {
		title: "Hilvana recipe JSON Schema",
		description: "The schema every recipe must follow (version 1).",
		mimeType: "application/schema+json"
	}, async (uri) => ({ contents: [{
		uri: uri.href,
		mimeType: "application/schema+json",
		text: JSON.stringify(recipeJsonSchema(), null, 2)
	}] }));
	if (shelf) {
		server.registerResource("saved-recipe", new ResourceTemplate("hilvana://recipes/{id}", { list: async () => ({ resources: (await shelf.list()).filter((r) => r.recipe).map((r) => ({
			uri: `hilvana://recipes/${encodeURIComponent(r.id)}`,
			name: r.id,
			title: r.name,
			...r.description ? { description: r.description } : {},
			mimeType: "application/json"
		})) }) }), {
			title: "Saved recipe",
			description: `A recipe the person saved in ${shelf.folder}. Passwords are never shown.`,
			mimeType: "application/json"
		}, async (uri, { id }) => {
			const saved = await shelf.get(decodeURIComponent(String(id)));
			if (!saved?.recipe) throw new Error(`No saved recipe "${String(id)}" in ${shelf.folder}.`);
			return { contents: [{
				uri: uri.href,
				mimeType: "application/json",
				text: JSON.stringify(saved.recipe, null, 2)
			}] };
		});
		server.registerTool("recipe_list", {
			title: "List saved recipes",
			description: "Lists the recipes the person saved (exported from the web app or written by hand), with their steps in plain language. Use one with saved=\"<id>\" in recipe_plan and recipe_run. Reads recipe files only, never documents.",
			inputSchema: { lang: _enum(["es", "en"]).optional().describe("Language for the step descriptions.") },
			annotations: {
				readOnlyHint: true,
				openWorldHint: false
			}
		}, async ({ lang }) => {
			const l = lang ?? defaults.lang ?? "es";
			try {
				const list = await shelf.list();
				return text({
					folder: shelf.folder,
					recipes: list.map((r) => r.recipe ? {
						id: r.id,
						name: r.name,
						...r.description ? { description: r.description } : {},
						steps: r.recipe.steps.map((st) => describeStep(st, l)),
						needsSecret: needsSecret(r.recipe)
					} : {
						id: r.id,
						invalid: r.problem
					})
				});
			} catch (err) {
				return fail(String(err.message));
			}
		});
	}
	server.registerTool("pdf_list", {
		title: "List PDFs and images",
		description: "Lists PDF, Word (.docx) and image files (PNG/JPEG) in an allowed folder, with page counts for PDFs. Does not read content.",
		inputSchema: { folder: string().optional().describe("Folder to list. Defaults to the first allowed folder.") },
		annotations: {
			readOnlyHint: true,
			openWorldHint: false
		}
	}, async ({ folder }) => {
		try {
			const dir = await guard.folder(folder ?? guard.roots[0]);
			const entries = await promises.readdir(dir, { withFileTypes: true });
			const rows = [];
			for (const e of entries.filter((x) => x.isFile()).sort((a, b) => a.name.localeCompare(b.name))) {
				if (!/\.(pdf|docx|png|jpe?g)$/i.test(e.name) || e.name.startsWith("~$")) continue;
				const full = path.join(dir, e.name);
				const bytes = new Uint8Array(await promises.readFile(full));
				const kind = kindOf(bytes);
				let pages;
				if (kind === "pdf") pages = await inspect(bytes).then((i) => i.pageCount, () => void 0);
				rows.push({
					name: e.name,
					path: full,
					kind,
					bytes: bytes.byteLength,
					pages
				});
			}
			return text({
				folder: dir,
				files: rows
			});
		} catch (err) {
			return fail(String(err.message));
		}
	});
	server.registerTool("pdf_inspect", {
		title: "Inspect a PDF",
		description: "Describes what a document is, for any PDF or Word file and any task; it does not judge it against a standard. Returns structure only: page count, page sizes and rotation, encryption, which metadata fields are set (names only, never their values), signatures, file size, and form fields when there is a form (name, type, pages, options, required, read-only, whether it already has a value; never the values). It also counts active content (active: scripts, embedded files, external links; never their code, names or addresses), which a sanitize step removes. Never returns text or images. Use form.fields to build a fillForm step. To check a book interior for Amazon KDP, use kdp_check instead.",
		inputSchema: { path: string() },
		annotations: {
			readOnlyHint: true,
			openWorldHint: false
		}
	}, async ({ path: p }) => {
		try {
			const real = await guard.readable(p);
			const { metadata, ...info } = await inspect(new Uint8Array(await promises.readFile(real)));
			return text({
				path: real,
				...info,
				metadataFields: Object.keys(metadata)
			});
		} catch (err) {
			if (err instanceof HilvanaError) {
				const l = defaults.lang ?? "es";
				return fail(JSON.stringify({
					code: err.code,
					message: t(l, err.code, err.details),
					...err.code === "PASSWORD_REQUIRED" ? { hint: PASSWORD_HINT[l] } : {}
				}, null, 2));
			}
			return fail(String(err.message));
		}
	});
	server.registerTool("kdp_check", {
		title: "Check a PDF for Amazon KDP",
		description: "Only for a book interior that will be printed through Amazon KDP: answers whether KDP will accept it for a given trim size and binding, and what to fix. For anything else about a PDF (pages, protection, forms, signatures), use pdf_inspect. Checks against KDP requirements for a paperback or hardcover: page size (trim plus bleed), page count, margins and gutter by page count, embedded fonts, image resolution (300 DPI), transparency, annotations, bookmarks, metadata. Returns the findings by page; never page text or images. Read only: fix what it finds with a recipe that has a kdpPrepare step.",
		inputSchema: {
			path: string().describe("The PDF, inside an allowed folder."),
			binding: _enum(["paperback", "hardcover"]),
			trim: string().describe("Trim size in inches, e.g. \"8.5x11\" or \"6x9\"."),
			bleed: boolean().optional().describe("True when art reaches the page edge."),
			ink: _enum([
				"black-white",
				"black-cream",
				"black-groundwood",
				"standard-color",
				"premium-color"
			]).optional(),
			lang: _enum(["es", "en"]).optional()
		},
		annotations: {
			readOnlyHint: true,
			openWorldHint: false
		}
	}, async ({ path: p, binding, trim, bleed, ink, lang }) => {
		const l = lang ?? defaults.lang ?? "es";
		try {
			const real = await guard.readable(p);
			const spec = {
				binding,
				trim,
				...bleed ? { bleed } : {},
				...ink ? { ink } : {}
			};
			const report = await kdpCheck(new Uint8Array(await promises.readFile(real)), spec);
			return text({
				path: real,
				...report,
				summary: kdpGoals(report, spec, l).map((g) => g.message)
			});
		} catch (err) {
			if (err instanceof HilvanaError) return fail(JSON.stringify({
				code: err.code,
				message: t(l, err.code, err.details),
				...err.code === "PASSWORD_REQUIRED" ? { hint: PASSWORD_HINT[l] } : {}
			}, null, 2));
			return fail(String(err.message));
		}
	});
	const recipeInput = record(string(), unknown()).optional().describe("A Hilvana recipe object (see resource hilvana://recipe-schema). Example: {\"version\":1,\"steps\":[{\"op\":\"merge\"},{\"op\":\"sign\",\"image\":\"firma.png\"}],\"goals\":{\"maxBytes\":2000000}}");
	const langInput = _enum(["es", "en"]).optional().describe("Language for the step descriptions and messages.");
	const savedInput = string().optional().describe(shelf ? "Id of a saved recipe (see recipe_list), instead of recipe." : "Not available: no saved recipes folder is configured.");
	/** The recipe given inline, or the saved one named by `saved`. Exactly one of them. */
	async function chosenRecipe(recipe, saved) {
		if (!!recipe === !!saved) throw new Error("Give either recipe or saved (one of the two).");
		if (recipe) return recipe;
		if (!shelf) throw new Error("No saved recipes folder is configured. Start hilvana-mcp with --recipes <folder>.");
		const found = await shelf.get(saved);
		if (!found) throw new Error(`No saved recipe "${saved}" in ${shelf.folder}. Call recipe_list to see them.`);
		if (!found.recipe) throw new Error(`The saved recipe "${saved}" is not valid: ${found.problem}`);
		return found.recipe;
	}
	const eachInput = boolean().optional().describe("Apply the recipe to each PDF/Word input separately (a batch). Other inputs, like a signature image, are shared. The recipe must not name documents. Results go to the output folder.");
	server.registerTool("recipe_plan", {
		title: "Validate and explain a recipe",
		description: "Checks a recipe against the actual files without changing anything: schema, file names, page ranges after each step, and which steps are destructive. Returns the steps in plain language to show the user before running.",
		inputSchema: {
			recipe: recipeInput,
			saved: savedInput,
			files: array(fileRef).min(1),
			lang: langInput,
			engine: engineInput,
			each: eachInput
		},
		annotations: {
			readOnlyHint: true,
			openWorldHint: false
		}
	}, async ({ recipe: inline, saved, files: refs, lang, engine, each }) => {
		try {
			const l = lang ?? defaults.lang ?? "es";
			const recipe = await chosenRecipe(inline, saved);
			if (needsSecret(recipe)) return refuseSecret(l);
			if (contentInName(recipe).length) return refuseContentName(l, contentInName(recipe));
			const { files } = await loadFiles(guard, refs);
			if (each) {
				const b = await planBatch(recipe, files, {
					lang: l,
					word: converter(engine ?? defaults.engine)
				});
				return text({
					ok: b.ok,
					issues: b.issues,
					documents: b.items.map((i) => i.input),
					steps: b.steps,
					goals: b.goals,
					destructiveSteps: b.destructiveSteps,
					outputCount: b.outputCount,
					warnings: b.warnings
				});
			}
			const p = await plan(recipe, files, {
				lang: l,
				word: converter(engine ?? defaults.engine)
			});
			const { recipe: _ignored, ...rest } = p;
			return text(p.issues.some((i) => i.code === "PASSWORD_REQUIRED") ? {
				...rest,
				hint: PASSWORD_HINT[l]
			} : rest);
		} catch (err) {
			return fail(String(err.message));
		}
	});
	server.registerTool("recipe_run", {
		title: "Run a recipe",
		description: "Runs a recipe locally and writes the result to a NEW file (or, when the recipe ends with split, one new file per part in the output folder), then verifies the goals. Single operations are one-step recipes, e.g. {\"version\":1,\"steps\":[{\"op\":\"sanitize\"}]} removes scripts, attachments and external links; {\"op\":\"flatten\"}, {\"op\":\"unlock\"}, {\"op\":\"repair\"}, {\"op\":\"compress\"} and {\"op\":\"ocr\"} work the same way. Inputs are never modified. If the recipe has destructive steps it returns the plan and asks for confirmation instead of running; set confirm=true only after the user agreed.",
		inputSchema: {
			recipe: recipeInput,
			saved: savedInput,
			files: array(fileRef).min(1),
			output: string().describe("Path of the new PDF, inside an allowed folder. Must not be an input. When the recipe ends with a split step, or with each=true, an existing folder for the results instead."),
			confirm: boolean().optional().describe("Required when the recipe has destructive steps, after the user agreed."),
			each: eachInput,
			overwrite: boolean().optional().describe("Replace the output if it already exists (never an input)."),
			lang: langInput,
			engine: engineInput
		},
		annotations: {
			readOnlyHint: false,
			destructiveHint: false,
			idempotentHint: true,
			openWorldHint: false
		}
	}, async ({ recipe: inline, saved, files: refs, output, confirm, overwrite, lang, engine, each }) => {
		const l = lang ?? defaults.lang ?? "es";
		const word = converter(engine ?? defaults.engine);
		try {
			const recipe = await chosenRecipe(inline, saved);
			if (needsSecret(recipe)) return refuseSecret(l);
			if (contentInName(recipe).length) return refuseContentName(l, contentInName(recipe));
			const { files, realPaths } = await loadFiles(guard, refs);
			if (each) {
				const b = await planBatch(recipe, files, {
					lang: l,
					word
				});
				if (!b.items.length || b.issues.some((i) => i.code === "SCHEMA")) return fail(JSON.stringify({
					ok: false,
					issues: b.issues
				}, null, 2));
				const folder = await guard.folder(output);
				if (b.destructiveSteps.length > 0 && !confirm) return text({
					ran: false,
					needsConfirmation: true,
					message: l === "es" ? "La receta elimina contenido o información. Muéstrale estos pasos al usuario y vuelve a llamar con confirm=true si está de acuerdo." : "This recipe removes content or information. Show these steps to the user and call again with confirm=true if they agree.",
					steps: b.steps,
					destructiveSteps: b.destructiveSteps
				});
				const res = await runBatch(recipe, files, {
					lang: l,
					confirmed: true,
					word
				});
				const targets = await Promise.all(res.outputs.map((o) => guard.writable(path.join(folder, o.filename), {
					inputs: realPaths,
					overwrite
				})));
				for (const [i, t] of targets.entries()) await safeWrite(t, res.outputs[i].bytes, {
					inputs: realPaths,
					overwrite
				});
				return text({
					ran: true,
					output: folder,
					succeeded: res.succeeded,
					failed: res.failed,
					documents: res.items.map((it) => ({
						input: it.input,
						ok: it.ok,
						outputs: it.result?.outputs.map((o) => o.filename),
						issues: it.issues?.map((x) => x.message),
						goalsMet: it.result?.allGoalsMet
					})),
					outputs: res.outputs.map((o, i) => ({
						path: targets[i],
						pageCount: o.pageCount,
						bytes: o.byteLength
					})),
					steps: b.steps
				});
			}
			const p = await plan(recipe, files, {
				lang: l,
				word
			});
			if (!p.ok) return fail(JSON.stringify(withPasswordHint(p.issues, l), null, 2));
			const splits = p.recipe?.steps.at(-1)?.op === "split";
			const folder = splits ? await guard.folder(output) : void 0;
			const target = splits ? void 0 : await guard.writable(output, {
				inputs: realPaths,
				overwrite
			});
			if (p.destructiveSteps.length > 0 && !confirm) return text({
				ran: false,
				needsConfirmation: true,
				message: l === "es" ? "La receta elimina contenido o información. Muéstrale estos pasos al usuario y vuelve a llamar con confirm=true si está de acuerdo." : "This recipe removes content or information. Show these steps to the user and call again with confirm=true if they agree.",
				steps: p.steps,
				destructiveSteps: p.destructiveSteps
			});
			const res = await run(recipe, files, {
				lang: l,
				confirmed: true,
				word
			});
			if (res.unchanged) return text({
				ran: true,
				unchanged: true,
				output: null,
				steps: res.steps,
				warnings: res.warnings,
				notes: [...res.notes, t(l, "note.unchanged")]
			});
			const targets = folder ? await Promise.all(res.outputs.map((o) => guard.writable(path.join(folder, o.filename), {
				inputs: realPaths,
				overwrite
			}))) : [target];
			for (const [i, t] of targets.entries()) await safeWrite(t, res.outputs[i].bytes, {
				inputs: realPaths,
				overwrite
			});
			return text({
				ran: true,
				output: folder ?? target,
				outputs: res.outputs.map((o, i) => ({
					path: targets[i],
					pageCount: o.pageCount,
					bytes: o.byteLength
				})),
				pageCount: res.pageCount,
				bytes: res.byteLength,
				allGoalsMet: res.allGoalsMet,
				targetMissed: res.targetMissed,
				barelyReduced: res.barelyReduced,
				goals: res.goals.map((g) => g.message),
				steps: res.steps,
				warnings: res.warnings,
				notes: res.notes
			});
		} catch (err) {
			if (err instanceof RecipeError) return fail(JSON.stringify({
				ok: false,
				issues: err.issues
			}, null, 2));
			return fail(String(err.message));
		}
	});
	server.registerTool("word_to_pdf", {
		title: "Convert Word to PDF",
		description: "Converts a Word document (.docx) to a NEW PDF on this computer, with real, selectable text. Returns the page count and any simplifications made (e.g. text boxes moved after their paragraph). Never uploads the file.",
		inputSchema: {
			path: string().describe("The .docx file, inside an allowed folder."),
			output: string().optional().describe("Path of the new PDF. Defaults to the same name with .pdf."),
			engine: engineInput,
			overwrite: boolean().optional(),
			lang: langInput
		},
		annotations: {
			readOnlyHint: false,
			destructiveHint: false,
			idempotentHint: true,
			openWorldHint: false
		}
	}, async ({ path: p, output, engine, overwrite, lang }) => {
		const l = lang ?? defaults.lang ?? "es";
		try {
			const input = await guard.readable(p);
			const bytes = new Uint8Array(await promises.readFile(input));
			if (kindOf(bytes) !== "word") return fail(t(l, "NOT_DOCX", { name: path.basename(input) }));
			const target = await guard.writable(output ?? input.replace(/\.docx$/i, ".pdf"), {
				inputs: [input],
				overwrite
			});
			const res = await converter(engine ?? defaults.engine)(bytes);
			await safeWrite(target, res.pdf, {
				inputs: [input],
				overwrite
			});
			return text({
				output: target,
				pageCount: res.pageCount,
				bytes: res.pdf.byteLength,
				engine: res.engine,
				warnings: res.warnings.map((w) => wordWarning(l, w, res.missingChars, res.missing))
			});
		} catch (err) {
			const e = err;
			if (e.name === "DocxError" && e.code) return fail(t(l, e.code, { name: path.basename(p) }));
			if (e.message.startsWith("LIBREOFFICE_NOT_FOUND")) return fail(l === "es" ? "LibreOffice no está instalado en este equipo. Usa engine \"native\"." : "LibreOffice is not installed on this computer. Use engine \"native\".");
			return fail(e.message);
		}
	});
	server.registerTool("pdf_to_word", {
		title: "Convert PDF to Word",
		description: "Converts a PDF to a NEW editable Word document (.docx) on this computer: paragraphs, headings, lists, tables and pictures. Returns counts only, never the text. Scanned pages without text come out as pictures (run a recipe with the ocr step first). Never uploads the file.",
		inputSchema: {
			path: string().describe("The PDF, inside an allowed folder."),
			output: string().optional().describe("Path of the new .docx. Defaults to the same name with .docx."),
			pages: string().optional().describe("Pages to convert, e.g. \"1-3,7\" or \"all\" (default)."),
			overwrite: boolean().optional(),
			lang: langInput
		},
		annotations: {
			readOnlyHint: false,
			destructiveHint: false,
			idempotentHint: true,
			openWorldHint: false
		}
	}, async ({ path: p, output, pages, overwrite, lang }) => {
		const l = lang ?? defaults.lang ?? "es";
		try {
			const input = await guard.readable(p);
			const bytes = new Uint8Array(await promises.readFile(input));
			if (kindOf(bytes) !== "pdf") return fail(t(l, "INVALID_PDF", { name: path.basename(input) }));
			const target = await guard.writable(output ?? input.replace(/\.pdf$/i, "") + ".docx", {
				inputs: [input],
				overwrite,
				extension: ".docx"
			});
			const { bytes: docx, report } = await pdfToWord(bytes, {
				pages,
				title: path.parse(input).name
			});
			await safeWrite(target, docx, {
				inputs: [input],
				overwrite
			});
			return text({
				output: target,
				bytes: docx.byteLength,
				...report,
				notes: [...report.scannedPages.length ? [t(l, "note.toWordScanned", { pages: report.scannedPages.join(", ") })] : [], ...report.unreadablePages.length ? [t(l, "note.toWordUnreadable", { pages: report.unreadablePages.join(", ") })] : []]
			});
		} catch (err) {
			if (err instanceof HilvanaError) return fail(JSON.stringify({
				code: err.code,
				message: t(l, err.code, err.details),
				...err.code === "PASSWORD_REQUIRED" ? { hint: PASSWORD_HINT[l] } : {}
			}, null, 2));
			return fail(String(err.message));
		}
	});
	server.registerTool("pdf_to_excel", {
		title: "Convert PDF to Excel",
		description: "Converts the tables of a PDF to a NEW Excel workbook (.xlsx) on this computer: cells, merged cells, and figures as numbers with the decimal mark the document uses. Tables with rules and tables set in columns without rules both count; text outside tables comes along one row per line unless tablesOnly. Returns counts only, never the content. Scanned pages without text are left out (run a recipe with the ocr step first). Never uploads the file.",
		inputSchema: {
			path: string().describe("The PDF, inside an allowed folder."),
			output: string().optional().describe("Path of the new .xlsx. Defaults to the same name with .xlsx."),
			pages: string().optional().describe("Pages to convert, e.g. \"1-3,7\" or \"all\" (default)."),
			sheets: _enum(["page", "single"]).optional().describe("\"page\" (default): one sheet per page. \"single\": everything on one sheet, without the header a table repeats on each page."),
			tablesOnly: boolean().optional().describe("Leave out the text outside tables."),
			decimal: _enum([
				"auto",
				"comma",
				"dot"
			]).optional().describe("Decimal mark of the figures: \"comma\" as in 1.234,56, \"dot\" as in 1,234.56, or \"auto\" (default) to work it out from the document."),
			overwrite: boolean().optional(),
			lang: langInput
		},
		annotations: {
			readOnlyHint: false,
			destructiveHint: false,
			idempotentHint: true,
			openWorldHint: false
		}
	}, async ({ path: p, output, pages, sheets, tablesOnly, decimal, overwrite, lang }) => {
		const l = lang ?? defaults.lang ?? "es";
		try {
			const input = await guard.readable(p);
			const bytes = new Uint8Array(await promises.readFile(input));
			if (kindOf(bytes) !== "pdf") return fail(t(l, "INVALID_PDF", { name: path.basename(input) }));
			const target = await guard.writable(output ?? input.replace(/\.pdf$/i, "") + ".xlsx", {
				inputs: [input],
				overwrite,
				extension: ".xlsx"
			});
			const { bytes: xlsx, report } = await pdfToExcel(bytes, {
				pages,
				sheets,
				text: !tablesOnly,
				decimal: decimal === "comma" ? "," : decimal === "dot" ? "." : "auto",
				lang: l,
				title: path.parse(input).name
			});
			await safeWrite(target, xlsx, {
				inputs: [input],
				overwrite
			});
			return text({
				output: target,
				bytes: xlsx.byteLength,
				...report,
				notes: [
					...!report.tables && report.rows ? [t(l, "note.toExcelNoTables")] : [],
					...report.repeatedHeaders ? [t(l, "note.toExcelHeaders", { count: report.repeatedHeaders })] : [],
					...report.scannedPages.length ? [t(l, "note.toExcelScanned", { pages: report.scannedPages.join(", ") })] : [],
					...report.unreadablePages.length ? [t(l, "note.toExcelUnreadable", { pages: report.unreadablePages.join(", ") })] : []
				]
			});
		} catch (err) {
			if (err instanceof HilvanaError) return fail(JSON.stringify({
				code: err.code,
				message: t(l, err.code, err.details),
				...err.code === "PASSWORD_REQUIRED" ? { hint: PASSWORD_HINT[l] } : {}
			}, null, 2));
			return fail(String(err.message));
		}
	});
	return server;
}

// packages/mcp/dist/recipes.js
/** The default folder for saved recipes, used when it exists and no other folder is given. */
const DEFAULT_RECIPES_FOLDER = path.join(os.homedir(), ".hilvana", "recetas");
/** Larger files are not recipes; skipping them keeps a stray file from slowing every listing. */
const MAX_BYTES = 262144;
/**
* A folder of saved recipes (.json files, as the web app exports them), read only.
* Recipes are instructions, never documents, so reading them does not touch any PDF. Passwords a
* hand-written recipe may carry are replaced before anything leaves this class.
*/
var RecipeShelf = class RecipeShelf {
	folder;
	constructor(folder) {
		this.folder = folder;
	}
	/** Opens `folder`, or the default folder when none is given and it exists. Undefined when there is none. */
	static async open(folder) {
		const raw = folder ?? DEFAULT_RECIPES_FOLDER;
		const expanded = raw.startsWith("~") ? path.join(os.homedir(), raw.slice(1)) : raw;
		const real = await promises.realpath(path.resolve(expanded)).catch(() => void 0);
		if (!real || !(await promises.stat(real)).isDirectory()) {
			if (folder) throw new Error(`Recipes folder not found: ${folder}`);
			return;
		}
		return new RecipeShelf(real);
	}
	async list() {
		const entries = await promises.readdir(this.folder, { withFileTypes: true });
		const out = [];
		for (const e of entries.filter((x) => x.isFile() && /\.json$/i.test(x.name)).sort((a, b) => a.name.localeCompare(b.name))) out.push(await this.read(e.name));
		return out;
	}
	/** One recipe by id (its file name without .json). */
	async get(id) {
		if (!/^[^/\\]+$/.test(id) || id.startsWith(".")) return void 0;
		const file = `${id}.json`;
		if (!(await promises.lstat(path.join(this.folder, file)).catch(() => void 0))?.isFile()) return void 0;
		return this.read(file);
	}
	async read(file) {
		const full = path.join(this.folder, file);
		const id = file.replace(/\.json$/i, "");
		const base = {
			id,
			name: id,
			path: full
		};
		const st = await promises.stat(full);
		if (st.size > MAX_BYTES) return {
			...base,
			problem: `Too large for a recipe (${st.size} bytes).`
		};
		let json;
		try {
			json = JSON.parse(await promises.readFile(full, "utf8"));
		} catch {
			return {
				...base,
				problem: "Not valid JSON."
			};
		}
		const parsed = Recipe.safeParse(json);
		if (!parsed.success) return {
			...base,
			problem: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")
		};
		const recipe = redactRecipe(parsed.data);
		return {
			...base,
			name: recipe.name ?? id,
			...recipe.description ? { description: recipe.description } : {},
			recipe
		};
	}
};

// packages/mcp/dist/main.js
const HELP = `hilvana-mcp ${VERSION}: MCP server for private, local PDF workflows.

Usage:
  hilvana-mcp --root <folder> [--root <folder> ...] [--recipes <folder>] [--lang es|en] [--engine auto|native|libreoffice]
  hilvana-mcp <folder> [<folder> ...] [options]

Only files inside the given folders can be read or written.
You can also set HILVANA_ROOTS (separated by "${path.delimiter}"), and HILVANA_ROOT for one folder
(no separator, so any path works). HILVANA_LANG (es|en) stands for --lang.

Saved recipes (.json, as the web app exports them) are read from --recipes, HILVANA_RECIPES,
or ${DEFAULT_RECIPES_FOLDER} when it exists. That folder is only read, and only for recipes.
`;
async function main() {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			root: {
				type: "string",
				multiple: true
			},
			lang: { type: "string" },
			engine: { type: "string" },
			recipes: { type: "string" },
			help: {
				type: "boolean",
				short: "h"
			},
			version: {
				type: "boolean",
				short: "v"
			}
		}
	});
	if (values.help) return void process.stdout.write(HELP);
	if (values.version) return void process.stdout.write(VERSION + "\n");
	const env = process.env;
	const plugin = env.HILVANA_PLUGIN === "1";
	const projectRoot = env.HILVANA_ROOT || (plugin ? env.CLAUDE_PROJECT_DIR || process.cwd() : void 0);
	const extra = env.HILVANA_ROOTS || env.CLAUDE_PLUGIN_OPTION_EXTRA_FOLDERS;
	const roots = [
		...values.root ?? [],
		...positionals,
		...projectRoot ? [projectRoot] : [],
		...extra?.split(path.delimiter).filter(Boolean) ?? []
	];
	if (roots.length === 0) {
		process.stderr.write("hilvana-mcp: no folder authorized. Pass --root <folder> or set HILVANA_ROOTS.\n");
		process.exit(2);
	}
	const langOption = values.lang ?? (env.HILVANA_LANG || env.CLAUDE_PLUGIN_OPTION_LANGUAGE);
	const lang = langOption === "en" ? "en" : langOption === "es" ? "es" : void 0;
	const guard = await FolderGuard.create(roots);
	const engine = values.engine === "native" || values.engine === "libreoffice" ? values.engine : "auto";
	const recipes = await RecipeShelf.open(values.recipes ?? (process.env.HILVANA_RECIPES || void 0));
	await createServer(guard, {
		lang,
		engine,
		recipes
	}).connect(new StdioServerTransport());
	process.stderr.write(`hilvana-mcp ${VERSION} ready. Allowed folders: ${guard.roots.join(", ")}${recipes ? `. Saved recipes: ${recipes.folder}` : ""}\n`);
}
main().catch((err) => {
	process.stderr.write(`hilvana-mcp: ${err.message}\n`);
	process.exit(1);
});

export {  };