/**
 * Output names with patterns (PRD F-09): the input's name, dates, a counter for batches, the page
 * count, the part of a split, and, on the device, the document's title or a form field's value.
 */

/** Tokens a filename pattern may use. */
export const FILENAME_TOKENS = ['name', 'date', 'n', 'pages', 'part', 'title', 'field'] as const;

/** Tokens whose value comes from the document's content: never shown to an AI model (pillar M3). */
export const CONTENT_TOKENS = ['title', 'field'] as const;

const TOKEN = /\{(\w+)(?::([^{}]*))?\}/g;

export interface FilenameContext {
  /** The first input's name, without its extension. */
  name: string;
  /** Position in a batch (1-based); 1 for a single run. */
  n: number;
  /** Page count of this output. */
  pages: number;
  /** The part a final split produced ("1-3", "2"), when there is one. */
  part?: string;
  /** The document's title (metadata), when it has one. */
  title?: string;
  /** A form field's value, by field name. */
  field?: (name: string) => string | undefined;
  now?: Date;
}

/** Tokens a pattern uses that Hilvana does not know, and malformed ones ("{n:x}", "{field}" without a name). */
export function filenameProblems(pattern: string): string[] {
  const bad: string[] = [];
  for (const m of pattern.matchAll(TOKEN)) {
    const [whole, token, arg] = m;
    if (!(FILENAME_TOKENS as readonly string[]).includes(token!)) bad.push(whole);
    else if (token === 'n' && arg !== undefined && !/^\d{1,2}$/.test(arg)) bad.push(whole);
    else if (token === 'field' && !arg?.trim()) bad.push(whole);
    else if (token === 'date' && arg !== undefined && !/^[YMD\-_. ]+$/.test(arg)) bad.push(whole);
    else if (token !== 'n' && token !== 'field' && token !== 'date' && arg !== undefined) bad.push(whole);
  }
  return bad;
}

/** Which content tokens ({title}, {field:…}) a pattern uses. */
export function contentTokens(pattern: string): string[] {
  return [...pattern.matchAll(TOKEN)].filter((m) => (CONTENT_TOKENS as readonly string[]).includes(m[1]!)).map((m) => m[0]);
}

function formatDate(d: Date, fmt = 'YYYY-MM-DD'): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return fmt
    .replace('YYYY', String(d.getFullYear()))
    .replace('YY', String(d.getFullYear()).slice(-2))
    .replace('MM', pad(d.getMonth() + 1))
    .replace('DD', pad(d.getDate()));
}

/**
 * Fills a pattern. Empty values (no title, an empty field) leave no doubled separators behind:
 * "{name}-{title}" with no title gives "{name}".
 */
export function fillFilename(pattern: string, ctx: FilenameContext): string {
  const EMPTY = '\u0000'; // marks a token with no value, so the separator next to it can go too
  const or = (v: string) => v || EMPTY;
  const out = pattern.replace(TOKEN, (whole, token: string, arg?: string) => {
    switch (token) {
      case 'name': return or(ctx.name);
      case 'date': return formatDate(ctx.now ?? new Date(), arg);
      case 'n': return String(ctx.n).padStart(Number(arg ?? 0), '0');
      case 'pages': return String(ctx.pages);
      case 'part': return or(ctx.part ?? '');
      case 'title': return or(clean(ctx.title ?? ''));
      case 'field': return or(clean(ctx.field?.(arg!.trim()) ?? ''));
      default: return whole;
    }
  });
  return out
    .replace(/[-_ ]+\u0000/g, '') // "{name}-{title}" with no title: the dash goes with it
    .replace(/\u0000[-_ ]*/g, '') // or the separator after it, at the start
    .replace(/^[-_ ]+|[-_ ]+(?=\.pdf$|$)/gi, '');
}

/** A value fit for a file name: one line, no path separators, not too long. */
function clean(v: string): string {
  return v.replace(/[\r\n\t]+/g, ' ').replace(/[\\/]+/g, '-').trim().slice(0, 80);
}
