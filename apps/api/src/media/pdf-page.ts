import { PDFDocument } from 'pdf-lib';

/**
 * One page of a PDF as its own PDF: the real manual page, vector text and drawings intact,
 * without rendering it to an image (no Poppler). Gemini reads it like the full manual.
 * `page` is 1-based; a page outside the document is a RangeError.
 */
export async function extractPdfPage(bytes: Uint8Array, page: number): Promise<Buffer> {
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  if (!Number.isInteger(page) || page < 1 || page > source.getPageCount()) {
    throw new RangeError(`Page ${page} is not in this ${source.getPageCount()}-page PDF`);
  }
  const out = await PDFDocument.create();
  const [copy] = await out.copyPages(source, [page - 1]);
  out.addPage(copy);
  return Buffer.from(await out.save());
}
