// Node-side PDF loading for the dev scripts. Uses the same PDF.js version
// and text extraction as the browser app.
import { readFile } from "node:fs/promises";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { pdfDocumentToText } from "../pdf-text.mjs";

export async function pdfFileToText(path) {
  const data = new Uint8Array(await readFile(path));
  const loadingTask = pdfjsLib.getDocument({ data });
  try {
    return await pdfDocumentToText(await loadingTask.promise);
  } finally {
    await loadingTask.destroy();
  }
}
