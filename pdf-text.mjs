// Turns a PDF.js document into the plain text the parser expects.
// Shared by the browser app (script.js) and the fixture generator
// (scripts/generate-fixtures.mjs) so tests run against exactly the text
// users get.

export async function pdfDocumentToText(pdf) {
  const pages = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const textContent = await page.getTextContent();
    pages.push(textItemsToLines(textContent.items).join("\n"));
    page.cleanup();
  }

  return pages.join("\n");
}

function textItemsToLines(items) {
  // PDF.js emits positioned text fragments; hasEOL marks the end of a visual line.
  const lines = [];
  let currentLine = "";

  for (const item of items) {
    const text = (item.str || "").trim();
    if (text) currentLine = currentLine ? `${currentLine} ${text}` : text;

    if (item.hasEOL) {
      if (currentLine) lines.push(currentLine);
      currentLine = "";
    }
  }

  if (currentLine) lines.push(currentLine);
  return lines;
}
