import { test } from "node:test";
import assert from "node:assert/strict";
import { parseScoresheetText } from "../parser.mjs";
import { createDownload, exportCsv } from "../exporters.mjs";
import { readRepoFile, pdfGroupBlock, pdfScoresheet } from "./helpers.mjs";

const pdfText = readRepoFile("fixtures/2025_INTL_CF.pdf.txt");
const FORMATS = ["csv", "json", "pivot", "metadata", "tremper"];

const quartetBlock = pdfGroupBlock({
  header: "1. Yes Dear (JAD)",
  details: ["Johnny Appleseed (1, 3)", "Alice Able, Bob Baker, Cara Cole, Dan Dunn"],
  total: 1951,
  body: ["Finals: 980 Points", "Song A, With A Comma", "Song B", "Semi-Finals: 971 Points", "Song C", "Song D"],
  rows: [[81, 81.5, 81.4, 81.3], [82, 81, 82, 81.7], [82.1, 81.1, 82.1, 81.8], [81.9, 80.9, 81.9, 81.6], [80, 81.9, 80.8, 80.9], [80.1, 82, 80.9, 81], [79.9, 81.8, 80.7, 80.8]]
});

test("CSV export can be read back without losing data", () => {
  for (const text of [pdfText, pdfScoresheet([quartetBlock])]) {
    const original = parseScoresheetText(text);
    const roundTripped = parseScoresheetText(exportCsv(original));
    assert.deepEqual(roundTripped.groups, original.groups);
  }
});

test("CSV export writes round markers, members and the real award numbers", () => {
  const csv = exportCsv(parseScoresheetText(pdfScoresheet([quartetBlock])));
  assert.equal(csv, [
    "Group,Songs,MUS,PER,SNG,Total",
    "1. Yes Dear (JAD),Total: 1951 Points,81,81.5,81.4,81.3",
    '"JAD (1, 3)",Finals: 980 Points,82,81,82,81.7',
    '"Alice Able, Bob Baker, Cara Cole, Dan Dunn","Song A, With A Comma",82.1,81.1,82.1,81.8',
    ",Song B,81.9,80.9,81.9,81.6",
    ",Semi-Finals: 971 Points,80,81.9,80.8,80.9",
    ",Song C,80.1,82,80.9,81",
    ",Song D,79.9,81.8,80.7,80.8",
    ""
  ].join("\n"));
});

test("chorus rows carry representing, award numbers and directors", () => {
  const lines = exportCsv(parseScoresheetText(pdfText)).split("\n");
  assert.equal(lines[2], '"Westminster, CA (1)",Hard To Say I\'m Sorry/You\'re The Inspiration [Justin Miller],97.8,93.5,97,96.1');
  assert.equal(lines[3], "Dir(s): Dr. Dan Wessler;  OnStage: 90,Always Starting Over (from If/Then) [Aaron Dale],95.8,94.5,95.3,95.2");
});

test("createDownload builds only the requested format", () => {
  // Songs without scores would break the CSV and pivot exporters' old
  // assumptions; JSON must still work, and nothing should throw.
  const partial = parseScoresheetText('[{"group":"X","rounds":{"Finals":{"songs":[{"title":"a"}]}}}]');
  for (const format of FORMATS) assert.doesNotThrow(() => createDownload(format, partial), format);
  assert.match(createDownload("json", partial).content, /"title": "a"/);
  assert.throws(() => createDownload("xml", partial), /Unsupported output format: xml/);
});

test("sample outputs linked from the About panel match what the app produces", () => {
  // Regenerate with: npm run generate:samples
  const scoresheet = parseScoresheetText(pdfText);
  const samples = { csv: "csv.csv", json: "json.json", pivot: "csv_pivot.csv", metadata: "metadata.txt", tremper: "tremper.txt" };
  for (const [format, file] of Object.entries(samples)) {
    assert.equal(readRepoFile(file), createDownload(format, scoresheet).content, `${file} is out of date`);
  }
});

test("Tremper table keeps one decimal place, as the archive expects", () => {
  const tremper = createDownload("tremper", parseScoresheetText(pdfText)).content;
  assert.match(tremper, /^Fog City Singers\tBarbary Coast, CA\tFWD\t88\.0\t46\t2112$/m);
});
