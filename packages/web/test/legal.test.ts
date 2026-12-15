// The policy and pricing pages built from the Markdown files at the repository root (legal.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inline, legalPages, markdown, section } from '../legal';

describe('legal pages', () => {
  it('escapes everything, keeps only safe links and points the Markdown files to their pages', () => {
    expect(inline('<script>alert(1)</script> & "x"')).toBe('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;x&quot;');
    expect(inline('[mal](javascript:alert(1))')).toBe('<a href="#">mal</a>)');
    expect(inline('[web](https://polar.sh) y [correo](mailto:a@b.c)')).toBe('<a href="https://polar.sh" rel="noopener">web</a> y <a href="mailto:a@b.c">correo</a>');
    expect(inline('Ver [PRIVACY.md](PRIVACY.md)', 'en', 2)).toBe('Ver <a href="../../en/privacy/">PRIVACY.md</a>');
    expect(inline('**negrita**, *cursiva* y `código <b>`')).toBe('<strong>negrita</strong>, <em>cursiva</em> y <code>código &lt;b&gt;</code>');
  });

  it('turns lists, nested lists, tables and title paragraphs into HTML', () => {
    const html = markdown('**Sección**\n\n- uno\n  - uno.a\n- dos\n\n| A | B |\n|---|---|\n| x | y |\n\nFin.');
    expect(html).toBe([
      '<h2>Sección</h2>',
      '<ul><li>uno<ul><li>uno.a</li></ul></li><li>dos</li></ul>',
      '<div class="table"><table><thead><tr><th scope="col">A</th><th scope="col">B</th></tr></thead><tbody><tr><th scope="row">x</th><td>y</td></tr></tbody></table></div>',
      '<p>Fin.</p>',
    ].join('\n'));
  });

  it('takes one language of a bilingual file, with a shared preface', () => {
    const md = '# Título · Title\n\n*Fecha · Date*\n\n## Español\n\nHola.\n\n## English\n\nHello.\n';
    expect(section(md, 'es')).toBe('*Fecha · Date*\n\nHola.');
    expect(section(md, 'en')).toBe('*Fecha · Date*\n\nHello.');
  });

  it('builds the policy and pricing pages from the repository files, each with the contact and the policy', () => {
    const pages = legalPages(new URL('../../../', import.meta.url).href, "default-src 'self'");
    expect(pages.map((p) => p.path)).toEqual([
      'privacidad/index.html', 'en/privacy/index.html',
      'terminos/index.html', 'en/terms/index.html',
      'reembolsos/index.html', 'en/refund/index.html',
      'precios/index.html', 'en/pricing/index.html',
      'seguridad/index.html', 'en/security/index.html',
    ]);
    for (const p of pages) {
      const description = /<meta name="description" content="([^"]+)"/.exec(p.html)![1]!;
      expect(description.length, p.path).toBeGreaterThanOrEqual(50);
      expect(p.html, p.path).toContain('rel="preload"');
      expect(p.html, p.path).toContain('mailto:jorge@jorgegrajales.dev');
      expect(p.html, p.path).toContain(`content="default-src 'self'"`);
      expect(p.html, p.path).not.toMatch(/<script|\sstyle=/);
    }
    const es = pages[0]!.html;
    expect(es).toContain('<html lang="es">');
    expect(es).toContain('<h2>Tus datos y cómo borrarlos</h2>');
    expect(es).toContain('Ley 1581 de 2012');
    expect(es).not.toContain('Who it is shared with');
    expect(pages[1]!.html).toContain('<html lang="en">');
    expect(pages[1]!.html).not.toContain('Con quién se comparte');
    const terms = pages.find((p) => p.path === 'en/terms/index.html')!.html;
    expect(terms).toContain('Version 2');
    expect(terms).toContain('../../en/refund/');
    expect(terms).toContain('../../en/pricing/');
    expect(terms).not.toContain('remote MCP');
    const refund = pages.find((p) => p.path === 'en/refund/index.html')!.html;
    expect(refund).toContain('https://polar.sh/hilvana/portal');
    expect(refund).toContain('60 days');
    expect(refund).toContain('next billing date');
    expect(refund).toContain('15 calendar days');
    expect(refund).toContain('article 47');
    expect(refund).toContain('do not lower the minimum rights');
    expect(terms).toContain('reviewed with a lawyer');
    expect(terms).toContain('Who offers Hilvana');
    const termsEs = pages.find((p) => p.path === 'terminos/index.html')!.html;
    expect(termsEs).toContain('se revisará con un abogado');
    expect(termsEs).toContain('persona natural');
    const pricing = pages.find((p) => p.path === 'precios/index.html')!.html;
    expect(pricing).toContain('El servicio empieza apenas pagas');
    expect(pricing).toContain('esa corrección no cuenta');
    const pricingEn = pages.find((p) => p.path === 'en/pricing/index.html')!.html;
    expect(pricingEn).toContain('that correction does not count');
    expect(terms).toContain('that correction does not count');
    // The pilot sells Hilvana Pro monthly only (11 December 2026): no yearly plan and no plan pack anywhere.
    for (const p of pages.filter((p) => /^(en\/)?(terminos|terms|reembolsos|refund|precios|pricing)\//.test(p.path))) {
      expect(p.html, p.path).not.toMatch(/USD 36|USD 10\b|200 plan/);
      expect(p.html, p.path).not.toMatch(/a year|al año|anual|yearly|paquete|plan pack/i);
    }
    const env = readFileSync(new URL('../.env.production', import.meta.url), 'utf8');
    expect(env).not.toMatch(/^VITE_BUY_(PRO|PACK)=/m);
    const monthly = env.match(/^VITE_BUY_PRO_MONTHLY=(\S+)/m)?.[1];
    expect(monthly).toBeTruthy();
    expect(pricing).toContain(monthly!);
  });
});
