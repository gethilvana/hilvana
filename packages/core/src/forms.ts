/**
 * PDF forms (AcroForm): what fields a document has, and filling them in.
 *
 * Privacy: formFields() describes structure only (names, types, options, whether a field is required
 * or already filled), never the values typed into the document. That is what agents and the web see.
 */
import { dropDanglingRefs, normalizeGenerations } from './refs.js';
import fontkit from '@pdf-lib/fontkit';
import {
  PDFArray, PDFCheckBox, PDFDict, PDFDocument, PDFStream, PDFDropdown, PDFHexString, PDFName, PDFRawStream, PDFString, decodePDFRawStream, PDFOptionList, PDFRadioGroup, PDFSignature, PDFTextField,
  StandardFonts, type PDFField, type PDFFont,
} from 'pdf-lib';
import { HilvanaError } from './errors.js';
import { xfaLabels } from './xfa.js';
import { dropSignatures } from './operations.js';
import type { FontSource } from './text.js';

export type FormFieldType = 'text' | 'checkbox' | 'radio' | 'dropdown' | 'list' | 'signature';

export interface FormFieldInfo {
  name: string;
  /** The field's description in the form (its tooltip, /TU), often the human label when names are like "Text1". */
  label?: string;
  type: FormFieldType;
  /** Pages (1-based) where the field appears. */
  pages: number[];
  required: boolean;
  readOnly: boolean;
  /** Whether the field already holds a value. The value itself is never returned. */
  hasValue: boolean;
  /** Choices for radio buttons, dropdowns and lists (the labels the form offers). */
  options?: string[];
  /** Dropdowns that also accept free text. */
  editable?: boolean;
  /** Lists that accept several choices. */
  multiple?: boolean;
  /** Text fields: most characters allowed, when the form sets a limit. */
  maxLength?: number;
  multiline?: boolean;
}

export interface FormInfo {
  fields: FormFieldInfo[];
  /** The form also carries an XFA version (from Adobe LiveCycle). Hilvana fills the AcroForm and drops the XFA part. */
  xfa: boolean;
}

/** A value for a field: text, true/false for a checkbox, an option for a radio or dropdown, several options for a list. */
export type FormValue = string | boolean | string[];

export interface FillFormOptions {
  /** Merge the filled fields into the page content, so they can no longer be edited. Default false. */
  flatten?: boolean;
  /** Fonts for values outside the standard PDF fonts (Greek, Cyrillic, ✓…). */
  fonts?: FontSource;
}

export interface FillFormReport {
  filled: string[];
  flattened: boolean;
  /** The XFA part of the form was removed (only the AcroForm is filled). */
  xfaRemoved: boolean;
}

const TRUE = new Set(['true', 'yes', 'y', 'sí', 'si', 's', 'x', 'on', '1', 'checked', 'marcado', 'marcar']);
const FALSE = new Set(['false', 'no', 'n', 'off', '0', '', 'unchecked', 'desmarcado', 'desmarcar']);

function typeOf(f: PDFField): FormFieldType | undefined {
  if (f instanceof PDFTextField) return 'text';
  if (f instanceof PDFCheckBox) return 'checkbox';
  if (f instanceof PDFRadioGroup) return 'radio';
  if (f instanceof PDFDropdown) return 'dropdown';
  if (f instanceof PDFOptionList) return 'list';
  if (f instanceof PDFSignature) return 'signature';
  return undefined; // push buttons hold no value
}

function hasXfa(doc: PDFDocument): boolean {
  return doc.catalog.getAcroForm()?.dict.has(PDFName.of('XFA')) ?? false;
}

/** The XFA template (Adobe LiveCycle), when the form carries one: it holds the fields' captions and tooltips. */
function xfaTemplate(doc: PDFDocument): string | undefined {
  const xfa = doc.catalog.getAcroForm()?.dict.lookup(PDFName.of('XFA'));
  try {
    let stream: unknown;
    if (xfa instanceof PDFArray) {
      for (let i = 0; i + 1 < xfa.size(); i += 2) {
        const key = xfa.lookup(i);
        if ((key instanceof PDFString || key instanceof PDFHexString) && key.decodeText() === 'template') stream = xfa.lookup(i + 1);
      }
    } else stream = xfa;
    if (!(stream instanceof PDFRawStream)) return undefined;
    return new TextDecoder().decode(decodePDFRawStream(stream).decode());
  } catch {
    return undefined; // a damaged XFA part only costs the labels
  }
}

/** Labels from the XFA template, read before the XFA part is dropped. */
const labelCache = new WeakMap<PDFDocument, Map<string, string>>();

/** The document's form, read once. undefined when the document has no form fields. */
function formOf(doc: PDFDocument) {
  if (!doc.catalog.getAcroForm()) return undefined; // getForm() would create an empty one
  if (hasXfa(doc)) {
    // pdf-lib cannot fill XFA and drops it in getForm() (printing a warning): keep its labels, then drop it here.
    const xml = xfaTemplate(doc);
    labelCache.set(doc, xml ? xfaLabels(xml) : new Map());
    doc.catalog.getAcroForm()!.dict.delete(PDFName.of('XFA'));
  }
  const form = doc.getForm();
  return form.getFields().length ? form : undefined;
}

function pagesOf(doc: PDFDocument, f: PDFField): number[] {
  const refs = doc.getPages().map((p) => p.ref);
  const out = new Set<number>();
  for (const w of f.acroField.getWidgets()) {
    const p = w.P();
    const i = p ? refs.findIndex((r) => r === p) : -1;
    if (i >= 0) out.add(i + 1);
    else {
      // Widgets without /P: find the page whose annotations hold them.
      doc.getPages().forEach((page, n) => {
        const annots = page.node.Annots();
        if (annots?.asArray().some((a) => doc.context.lookup(a) === w.dict)) out.add(n + 1);
      });
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** Describes a loaded document's form fields, without their values. */
export function describeForm(doc: PDFDocument): FormInfo | undefined {
  const xfa = hasXfa(doc);
  const form = formOf(doc);
  if (!form) return undefined;
  const fields: FormFieldInfo[] = [];
  for (const f of form.getFields()) {
    const type = typeOf(f);
    if (!type) continue;
    const info: FormFieldInfo = { name: f.getName(), type, pages: pagesOf(doc, f), required: f.isRequired(), readOnly: f.isReadOnly(), hasValue: false };
    const tu = f.acroField.dict.lookup(PDFName.of('TU'));
    const label = (tu instanceof PDFString || tu instanceof PDFHexString ? tu.decodeText().trim() : '') || labelCache.get(doc)?.get(info.name) || '';
    if (label && label !== info.name) info.label = label.slice(0, 200);
    if (f instanceof PDFTextField) {
      info.hasValue = !!f.getText();
      const max = f.getMaxLength();
      if (max !== undefined) info.maxLength = max;
      if (f.isMultiline()) info.multiline = true;
    } else if (f instanceof PDFCheckBox) info.hasValue = f.isChecked();
    else if (f instanceof PDFRadioGroup) { info.options = f.getOptions(); info.hasValue = f.getSelected() !== undefined; }
    else if (f instanceof PDFDropdown) { info.options = f.getOptions(); info.hasValue = f.getSelected().length > 0; if (f.isEditable()) info.editable = true; }
    else if (f instanceof PDFOptionList) { info.options = f.getOptions(); info.hasValue = f.getSelected().length > 0; if (f.isMultiselect()) info.multiple = true; }
    else if (f instanceof PDFSignature) info.hasValue = !!f.acroField.dict.get(PDFName.of('V'));
    fields.push(info);
  }
  return fields.length ? { fields, xfa } : undefined;
}

/** The form of a PDF, structure only (see describeForm). */
export async function formFields(bytes: Uint8Array): Promise<FormInfo | undefined> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  return describeForm(doc);
}

/**
 * The text of each form field (text, choice, the chosen option or "Sí/Yes" for a checked box), by name.
 * For use on the device only, e.g. naming output files: unlike describeForm, it returns content, so no
 * surface sends it to a model.
 */
export async function formValues(bytes: Uint8Array): Promise<Record<string, string>> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  const form = formOf(doc);
  const out: Record<string, string> = {};
  if (!form) return out;
  for (const f of form.getFields()) {
    let v: string | undefined;
    if (f instanceof PDFTextField) v = f.getText();
    else if (f instanceof PDFDropdown || f instanceof PDFOptionList) v = f.getSelected().join(', ');
    else if (f instanceof PDFRadioGroup) v = f.getSelected();
    else if (f instanceof PDFCheckBox) v = f.isChecked() ? 'X' : '';
    if (v) out[f.getName()] = v;
  }
  return out;
}

/** Why a value does not fit a field, as a stable code with details; undefined when it fits. */
export function checkFormValue(field: FormFieldInfo, value: FormValue): { code: string; details: Record<string, unknown> } | undefined {
  const d = { field: field.name };
  if (field.type === 'signature') return { code: 'FORM_SIGNATURE_FIELD', details: d };
  if (field.readOnly) return { code: 'FORM_READ_ONLY', details: d };
  switch (field.type) {
    case 'text':
      if (typeof value !== 'string') return { code: 'FORM_VALUE_TYPE', details: { ...d, expected: 'text' } };
      if (field.maxLength !== undefined && [...value].length > field.maxLength) return { code: 'FORM_TOO_LONG', details: { ...d, max: field.maxLength } };
      if (!field.multiline && /[\r\n]/.test(value)) return { code: 'FORM_NOT_MULTILINE', details: d };
      return undefined;
    case 'checkbox':
      if (typeof value === 'boolean') return undefined;
      if (typeof value === 'string' && (TRUE.has(value.trim().toLowerCase()) || FALSE.has(value.trim().toLowerCase()))) return undefined;
      return { code: 'FORM_VALUE_TYPE', details: { ...d, expected: 'true/false' } };
    case 'radio':
    case 'dropdown':
    case 'list': {
      const values = Array.isArray(value) ? value : typeof value === 'string' ? [value] : undefined;
      if (!values) return { code: 'FORM_VALUE_TYPE', details: { ...d, expected: 'option' } };
      if (isClear(value)) return undefined; // "" or []: clears the choice
      if (values.length > 1 && !field.multiple) return { code: 'FORM_ONE_OPTION', details: d };
      if (field.editable) return undefined;
      const bad = values.find((v) => !matchOption(field.options ?? [], v));
      return bad === undefined ? undefined : { code: 'FORM_UNKNOWN_OPTION', details: { ...d, value: bad, options: (field.options ?? []).join(', ') } };
    }
  }
}

/** An empty text or an empty list: clears a field that already has a value. */
const isClear = (value: FormValue) => value === '' || (Array.isArray(value) && (value.length === 0 || (value.length === 1 && value[0] === '')));

/** Options match exactly, or ignoring case and accents ("si" matches "Sí"). */
function matchOption(options: string[], value: string): string | undefined {
  if (options.includes(value)) return value;
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
  return options.find((o) => norm(o) === norm(value));
}

function winAnsi(font: PDFFont, text: string): boolean {
  try { font.encodeText(text); return true; } catch { return false; }
}

/**
 * Fills form fields by name and returns a new PDF. Values are checked first (unknown fields, wrong
 * types, options the form does not offer, text over the field's limit): nothing is written unless
 * every value fits. With `flatten`, the filled form becomes part of the page and can no longer be edited.
 */
export async function fillForm(bytes: Uint8Array, values: Record<string, FormValue>, opts: FillFormOptions = {}): Promise<{ bytes: Uint8Array; report: FillFormReport }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  normalizeGenerations(doc);
  const xfa = hasXfa(doc);
  const info = describeForm(doc);
  if (!info) throw new HilvanaError('FORM_NO_FIELDS');
  const byName = new Map(info.fields.map((f) => [f.name, f]));
  for (const [name, value] of Object.entries(values)) {
    const field = byName.get(name);
    if (!field) throw new HilvanaError('FORM_UNKNOWN_FIELD', { field: name, fields: info.fields.map((f) => f.name).slice(0, 30).join(', ') });
    const problem = checkFormValue(field, value);
    if (problem) throw new HilvanaError(problem.code as never, problem.details);
  }

  const form = doc.getForm(); // also drops any XFA part, which pdf-lib cannot fill
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  let fallback: { font: PDFFont; has: (cp: number) => boolean }[] | undefined;
  const fontFor = async (value: string): Promise<PDFFont> => {
    const text = value.replace(/[\r\n\t]/g, ''); // line breaks are layout, not glyphs
    if (winAnsi(helvetica, text)) return helvetica;
    if (!opts.fonts) throw new HilvanaError('UNSUPPORTED_CHARACTERS', { chars: [...new Set([...text].filter((c) => !winAnsi(helvetica, c)))].join('') });
    if (!fallback) {
      doc.registerFontkit(fontkit);
      const sources = typeof opts.fonts === 'function' ? await opts.fonts() : opts.fonts;
      fallback = [];
      for (const src of sources) {
        const kit = fontkit.create(src as never) as unknown as { hasGlyphForCodePoint(cp: number): boolean };
        fallback.push({ font: await doc.embedFont(src, { subset: true }), has: (cp) => kit.hasGlyphForCodePoint(cp) });
      }
    }
    // A field is drawn with one font: the first that has every character of its value.
    const cps = [...text].map((c) => c.codePointAt(0)!).filter((cp) => cp > 32);
    const face = fallback.find((f) => cps.every((cp) => f.has(cp)));
    if (face) return face.font;
    // Characters no font has at all (Arabic, Chinese…): say so, without suggesting to split the field.
    const none = [...new Set([...text].filter((c) => c.codePointAt(0)! > 32 && !fallback!.some((f) => f.has(c.codePointAt(0)!))))];
    if (none.length) throw new HilvanaError('UNSUPPORTED_CHARACTERS', { chars: none.join('') });
    // Each character is in some font but none has them all: name what the closest one lacks.
    const best = fallback.reduce((a, f) => (cps.filter((cp) => f.has(cp)).length > cps.filter((cp) => a.has(cp)).length ? f : a), fallback[0]!);
    throw new HilvanaError('FORM_MIXED_SCRIPTS', { chars: [...new Set([...text].filter((c) => c.codePointAt(0)! > 32 && !best?.has(c.codePointAt(0)!)))].join('') });
  };

  // Labels read from the XFA template would go with it: keep them as each field's standard tooltip
  // (/TU), so the filled file still names its fields (Acrobat and screen readers show it too).
  for (const field of info.fields) {
    const acro = form.getField(field.name).acroField.dict;
    if (field.label && !acro.has(PDFName.of('TU'))) acro.set(PDFName.of('TU'), PDFHexString.fromText(field.label));
  }

  const filled: string[] = [];
  for (const [name, value] of Object.entries(values)) {
    const f = form.getField(name);
    if (f instanceof PDFTextField) {
      const text = value as string;
      f.setText(text);
      // Multiline fields with automatic size: pdf-lib picks one that can cut the last line; Acrobat uses 12 pt.
      const da = f.acroField.getDefaultAppearance() ?? '';
      if (f.isMultiline() && /(^|\s)0(\.0+)?\s+Tf/.test(da)) f.setFontSize(10);
      f.updateAppearances(await fontFor(text));
    } else if (f instanceof PDFCheckBox) {
      const on = typeof value === 'boolean' ? value : TRUE.has(String(value).trim().toLowerCase());
      if (on) f.check(); else f.uncheck();
    } else if (isClear(value) && (f instanceof PDFRadioGroup || f instanceof PDFDropdown || f instanceof PDFOptionList)) {
      // Clearing a choice that came filled in (QA, 7 December 2026).
      f.clear();
      if (!(f instanceof PDFRadioGroup)) f.updateAppearances(await fontFor(''));
    } else if (f instanceof PDFRadioGroup) {
      f.select(matchOption(f.getOptions(), String(Array.isArray(value) ? value[0] : value))!);
    } else if (f instanceof PDFDropdown) {
      const v = String(Array.isArray(value) ? value[0] : value);
      f.select(matchOption(f.getOptions(), v) ?? v);
      f.updateAppearances(await fontFor(v));
    } else if (f instanceof PDFOptionList) {
      const vs = (Array.isArray(value) ? value : [String(value)]).map((v) => matchOption(f.getOptions(), v)!);
      f.select(vs);
      f.updateAppearances(await fontFor(f.getOptions().join('')));
    }
    filled.push(name);
  }
  if (opts.flatten) {
    form.flatten();
    dropDanglingRefs(doc);
  } else registerDaFonts(doc, filled.map((n) => form.getField(n)));
  // Appearances of text fields were drawn above with a font that has their characters; the rest
  // (check boxes, radio buttons) need no font.
  // A filled form is a changed document: signatures and Adobe usage rights (/Perms /UR3) no longer
  // match it, and readers would report them as broken. They go, as with every other operation.
  dropSignatures(doc);
  const out = await doc.save({ updateFieldAppearances: true, useObjectStreams: true });
  return { bytes: out, report: { filled, flattened: !!opts.flatten, xfaRemoved: xfa } };
}

/**
 * pdf-lib writes the font of a field it redraws into the field's default appearance (/DA), as
 * "/Helvetica 10 Tf", but registers it only in the appearance it drew, not in the form's resources
 * (/AcroForm /DR). A reader that redraws the field (NeedAppearances, or the user editing it) then
 * finds no such font: Poppler reports "Unknown font tag" (QA, 7 December 2026, EX-09). The font is
 * added to /DR under the same name.
 */
function registerDaFonts(doc: PDFDocument, fields: PDFField[]) {
  const acroForm = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (!acroForm) return;
  for (const field of fields) {
    const da = field.acroField.dict.lookupMaybe(PDFName.of('DA'), PDFString, PDFHexString)?.decodeText();
    const name = da && /\/([^\s/]+)\s+[\d.]+\s+Tf/.exec(da)?.[1];
    if (!name) continue;
    let dr = acroForm.lookupMaybe(PDFName.of('DR'), PDFDict);
    let fonts = dr?.lookupMaybe(PDFName.of('Font'), PDFDict);
    if (fonts?.has(PDFName.of(name))) continue;
    // The font object is the one the field's new appearance uses under that name.
    for (const widget of field.acroField.getWidgets()) {
      const ap = widget.dict.lookupMaybe(PDFName.of('AP'), PDFDict)?.get(PDFName.of('N'));
      const stream = ap ? doc.context.lookup(ap) : undefined;
      const res = stream instanceof PDFStream ? stream.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) : undefined;
      const font = res?.lookupMaybe(PDFName.of('Font'), PDFDict)?.get(PDFName.of(name));
      if (!font) continue;
      if (!dr) { dr = doc.context.obj({}); acroForm.set(PDFName.of('DR'), dr); }
      if (!fonts) { fonts = doc.context.obj({}); dr.set(PDFName.of('Font'), fonts); }
      fonts.set(PDFName.of(name), font);
      break;
    }
  }
}
