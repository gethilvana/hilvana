import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFRef } from 'pdf-lib';
import { unreadableContentPages } from '../src/content-health.js';
import { makePdf } from './helpers.js';

describe('unreadable content pages', () => {
  it('says nothing about a healthy file, including one whose pages are only images', async () => {
    expect(await unreadableContentPages(await makePdf(3))).toEqual([]);
    const doc = await PDFDocument.create();
    const png = Uint8Array.from(Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8Dwn4EBAAj+Af9IxWaQAAAAAElFTkSuQmCC',
      'base64',
    ));
    const page = doc.addPage([200, 200]);
    page.drawImage(await doc.embedPng(png), { x: 10, y: 10, width: 40, height: 20 });
    expect(await unreadableContentPages(await doc.save())).toEqual([]);
  });

  it('names the page whose content stream the file no longer has', async () => {
    // The QA fixture (15 December 2026, HIL-01): 400 bytes in the middle of a 12-page PDF
    // destroy page 2's content stream. The page stays, and comes out blank.
    const bytes = new Uint8Array(readFileSync(new URL('./fixtures/corrupted-garbled.pdf', import.meta.url)));
    expect(await unreadableContentPages(bytes)).toEqual([2]);
  });

  it('names a page that points at a content object the file does not have', async () => {
    const doc = await PDFDocument.load(await makePdf(2));
    doc.getPages()[1]!.node.set(PDFName.of('Contents'), PDFRef.of(9999, 0));
    expect(await unreadableContentPages(await doc.save())).toEqual([2]);
  });
});
