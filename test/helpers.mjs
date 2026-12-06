import { readFileSync } from "node:fs";

export const root = new URL("../", import.meta.url);
export const readRepoFile = (path) => readFileSync(new URL(path, root), "utf8");

// Builds PDF.js-style text for one group: detail lines, then every score
// listed column by column (all MUS, then PER, SNG, Total), as PDFs extract.
export function pdfGroupBlock({ header, details, total, body, rows }) {
  const columns = [0, 1, 2, 3].flatMap((column) => rows.map((row) => row[column]));
  return [header, ...details, `Total: ${total} Points`, ...body, ...columns.map(String)].join("\n");
}

export function pdfScoresheet(groupBlocks, trailer = "") {
  return [
    "Official Scoring Summary",
    "Test District Quartet Contest",
    "Somewhere, OH; May 1, 2025",
    "Group Songs MUS PER SNG Total",
    ...groupBlocks,
    "Groups are ranked above in accordance with Article VII of the BHS Contest Rules.",
    trailer,
    "Published by Test Person at 2025-05-02 01:00:00 UTC"
  ].filter(Boolean).join("\n");
}
