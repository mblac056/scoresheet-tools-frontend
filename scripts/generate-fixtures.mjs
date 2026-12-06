// Regenerates fixtures/*.pdf.txt from PDFs, using the app's own extraction.
// Usage: npm run generate:fixtures [-- path/to/file.pdf ...]
// With no arguments, converts the bundled sample scoresheet.
import { writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { pdfFileToText } from "./load-pdf.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const inputs = process.argv.slice(2);
if (inputs.length === 0) inputs.push(`${root}2025_INTL_CF.pdf`);

for (const input of inputs) {
  const output = `${root}fixtures/${basename(input, ".pdf")}.pdf.txt`;
  await writeFile(output, `${await pdfFileToText(input)}\n`);
  console.log(`Wrote ${output}`);
}
