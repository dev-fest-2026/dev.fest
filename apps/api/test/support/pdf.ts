import { PDFDocument, StandardFonts } from 'pdf-lib';

/** A real, minimal PDF with `pages` pages of text, for upload tests. */
export async function makePdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    doc.addPage([400, 300]).drawText(`Assembly manual — page ${i}`, { x: 40, y: 150, size: 14, font });
  }
  return Buffer.from(await doc.save());
}
