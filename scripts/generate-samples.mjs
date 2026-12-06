// Regenerates the sample outputs linked from the About panel from the bundled
// sample PDF, using the same extraction, parser and exporters as the app.
// Usage: npm run generate:samples
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseScoresheetText } from "../parser.mjs";
import { createDownload } from "../exporters.mjs";
import { pdfFileToText } from "./load-pdf.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const scoresheet = parseScoresheetText(await pdfFileToText(`${root}2025_INTL_CF.pdf`));
const samples = { csv: "csv.csv", json: "json.json", pivot: "csv_pivot.csv", metadata: "metadata.txt", tremper: "tremper.txt" };

for (const [format, file] of Object.entries(samples)) {
  await writeFile(`${root}${file}`, createDownload(format, scoresheet).content);
  console.log(`Wrote ${file}`);
}
if (scoresheet.warnings.length) console.warn(`Warnings:\n${scoresheet.warnings.join("\n")}`);
