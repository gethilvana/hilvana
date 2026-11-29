/**
 * Field labels from an XFA template (forms made with Adobe LiveCycle Designer, like the IRS and many
 * government forms). Their AcroForm fields are named "topmostSubform[0].Page1[0].f1_1[0]" and carry no
 * description; the human text lives in the template, as each field's tooltip or caption.
 *
 * This walks the template the way XFA's naming (SOM) does: named subforms, exclusion groups, areas and
 * fields add "name[index]" to the path, where index counts earlier siblings with the same name in the
 * nearest named container; unnamed containers are transparent. Only labels are read, never data.
 */

const CONTAINERS = new Set(['subform', 'subformSet', 'exclGroup', 'area', 'field', 'pageSet', 'pageArea']);
const LABEL_TAGS = new Set(['toolTip', 'speak', 'caption']);

interface Frame {
  tag: string;
  /** SOM path of this container when it is named; transparent containers carry their scope's. */
  path: string;
  /** Where same-name siblings are counted: the nearest named container (or the root). */
  counts: Map<string, number>;
  named: boolean;
}

function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function attr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? decode(m[2] ?? m[3] ?? '') : undefined;
}

function tidy(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= 160) return t;
  const cut = t.slice(0, 160);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 120))}…`;
}

/** Maps each field's full SOM name (as its AcroForm twin is named) to its tooltip, spoken text or caption. */
export function xfaLabels(template: string): Map<string, string> {
  const labels = new Map<string, string>();
  const root: Frame = { tag: '#root', path: '', counts: new Map(), named: true };
  const stack: Frame[] = [root];
  // While inside a field: the text of its tooltip, spoken text and caption, gathered as they come.
  let field: { path: string; texts: Record<string, string>; depth: number } | undefined;
  let labelTag: string | undefined;
  let labelDepth = 0;
  let depth = 0;

  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  for (let m = token.exec(template); m; m = token.exec(template)) {
    const [, cdata, closing, rawTag, attrs = '', selfClosing, text] = m;
    if (text !== undefined || cdata !== undefined) {
      if (field && labelTag) field.texts[labelTag] = (field.texts[labelTag] ?? '') + ' ' + decode(text ?? cdata ?? '');
      continue;
    }
    if (!rawTag) continue;
    const tag = rawTag.includes(':') ? rawTag.slice(rawTag.indexOf(':') + 1) : rawTag;
    if (closing) {
      depth--;
      if (labelTag && depth < labelDepth) labelTag = undefined;
      if (CONTAINERS.has(tag) && stack.length > 1 && stack[stack.length - 1]!.tag === tag) {
        const frame = stack.pop()!;
        if (field && tag === 'field' && frame.path === field.path) {
          const label = tidy(field.texts.toolTip ?? '') || tidy(field.texts.speak ?? '') || tidy(field.texts.caption ?? '');
          if (label) labels.set(field.path, label);
          field = undefined;
        }
      }
      continue;
    }
    if (!selfClosing) depth++;
    if (LABEL_TAGS.has(tag) && field && !labelTag && !selfClosing) { labelTag = tag; labelDepth = depth; }
    if (!CONTAINERS.has(tag)) continue;
    const parent = stack[stack.length - 1]!;
    // Master pages live under their own "#pageSet" scope, apart from the body's subforms.
    const name = attr(attrs, 'name') ?? (tag === 'pageSet' ? '#pageSet' : undefined);
    let frame: Frame;
    if (name) {
      const index = parent.counts.get(name) ?? 0;
      parent.counts.set(name, index + 1);
      const path = `${parent.path ? parent.path + '.' : ''}${name}[${index}]`;
      frame = { tag, path, counts: new Map(), named: true };
    } else {
      frame = { tag, path: parent.path, counts: parent.counts, named: false }; // transparent
    }
    if (selfClosing) continue;
    stack.push(frame);
    if (tag === 'field' && name) field = { path: frame.path, texts: {}, depth };
  }
  return labels;
}
