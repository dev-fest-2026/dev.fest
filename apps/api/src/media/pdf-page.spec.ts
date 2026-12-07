import { PDFDocument } from 'pdf-lib';
import { extractPdfPage } from './pdf-page.js';

async function threePagePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const width of [100, 200, 300]) doc.addPage([width, 400]);
  return doc.save();
}

describe('extractPdfPage', () => {
  it('returns exactly the requested 1-based page as a one-page PDF', async () => {
    const page = await PDFDocument.load(await extractPdfPage(await threePagePdf(), 2));
    expect(page.getPageCount()).toBe(1);
    expect(page.getPage(0).getWidth()).toBe(200);
  });

  it('refuses pages outside the document', async () => {
    const pdf = await threePagePdf();
    await expect(extractPdfPage(pdf, 0)).rejects.toThrow(RangeError);
    await expect(extractPdfPage(pdf, 4)).rejects.toThrow('Page 4 is not in this 3-page PDF');
  });
});
