import { labelPrintPaper, type LabelPrintJob } from "../../shared/application/label-templates";

const points = (mm: number) => (mm * 72) / 25.4;

// Only the one-page vector proof produced by our own webContents is accepted.
// Chromium rounds its paper size. The extra space on the right and bottom
// keeps that rounding outside the artwork, which stays at its original scale.
export async function createLabelPdf(source: Uint8Array, job: LabelPrintJob): Promise<Buffer> {
  if (job.mode !== "pdf" || !source.length || source.length > 32 * 1024 * 1024)
    throw new Error("Invalid label proof");
  const { PDFDocument, PrintScaling } = await import("pdf-lib");
  const proof = await PDFDocument.load(source, { updateMetadata: false });
  if (proof.getPageCount() !== 1) throw new Error("Unexpected label page count");
  const page = proof.getPage(0);
  const media = page.getMediaBox();
  const paper = labelPrintPaper(job);
  if (
    page.getRotation().angle !== 0 ||
    media.x !== 0 ||
    media.y !== 0 ||
    Math.abs(media.width - points(paper.width)) > points(0.5) ||
    Math.abs(media.height - points(paper.height)) > points(0.5)
  )
    throw new Error("Unexpected label paper size");

  const pdf = await PDFDocument.create();
  const preferences = pdf.catalog.getOrCreateViewerPreferences();
  preferences.setPrintScaling(PrintScaling.None);
  preferences.setPickTrayByPDFSize(true);
  const label = await pdf.embedPage(page);
  const width = points(job.width);
  const height = points(job.height);
  for (let i = 0; i < job.copies; i++) {
    pdf.addPage([width, height]).drawPage(label, { x: 0, y: height - label.height });
  }
  return Buffer.from(await pdf.save());
}
