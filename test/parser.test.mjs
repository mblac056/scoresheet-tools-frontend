import { test } from "node:test";
import assert from "node:assert/strict";
import { parseScoresheetText } from "../parser.mjs";
import { readRepoFile, pdfGroupBlock, pdfScoresheet } from "./helpers.mjs";

// Text produced by the app's own PDF.js extraction (npm run generate:fixtures).
const pdfText = readRepoFile("fixtures/2025_INTL_CF.pdf.txt");

const quartet = {
  header: "1. Yes Dear (JAD)",
  details: ["Johnny Appleseed (1, 3)", "Alice Able, Bob Baker, Cara Cole, Dan Dunn"],
  total: 1951,
  body: ["Finals: 980 Points", "Song A [Arr One]", "Song B [Arr Two]", "Semi-Finals: 971 Points", "Song C", "Song D"],
  rows: [
    [81.0, 81.5, 81.4, 81.3],
    [82.0, 81.0, 82.0, 81.7],
    [82.1, 81.1, 82.1, 81.8],
    [81.9, 80.9, 81.9, 81.6],
    [80.0, 81.9, 80.8, 80.9],
    [80.1, 82.0, 80.9, 81.0],
    [79.9, 81.8, 80.7, 80.8]
  ]
};

test("parses real PDF.js output of the 2024 International chorus finals", () => {
  const { groups, metadata, warnings } = parseScoresheetText(pdfText);

  assert.deepEqual(warnings, []);
  assert.equal(groups.length, 35);
  assert.deepEqual(groups[0].group_details, {
    placement: 1,
    group: "The Westminster Chorus",
    district: "FWD",
    representing: "Westminster, CA",
    award_eligibility: [1],
    directors: "Dr. Dan Wessler",
    on_stage: 90
  });
  assert.deepEqual(groups[0].combined_total_scores, { MUS: 96.8, PER: 94, SNG: 96.2, Total: 95.6, Points: 2295 });
  assert.deepEqual(Object.keys(groups[0].rounds), ["Finals"]);
  assert.deepEqual(groups[0].rounds.Finals.songs[1], {
    title: "Always Starting Over (from If/Then) [Aaron Dale]",
    scores: { MUS: 95.8, PER: 94.5, SNG: 95.3, Total: 95.2 }
  });
  assert.equal(groups.at(-1).group_details.placement, 35);

  assert.equal(metadata.roundName, "BHS 2024 International Convention Chorus Finals");
  assert.equal(metadata.location, "Cleveland, Ohio");
  assert.equal(metadata.date, "July 5, 2024");
  assert.equal(metadata.panel.SNG, "Aaron Evens, Alan Gordon, Ig Jakovac, Rob Mance");
  assert.deepEqual(metadata.awards, [{ award: "1 International Chorus Championship:", winner: "The Westminster Chorus" }]);
  assert.deepEqual(metadata.published, { name: "Steve Armstrong", date: "2024-07-06 20:02:48 UTC" });
  assert.deepEqual(metadata.disqualifications, []);
  assert.equal(metadata.micTester, "");
});

test("treats an affiliate in parentheses as the district, but keeps locations in the name", () => {
  const groups = parseScoresheetText(pdfText).groups;
  const mixedNuts = groups.find((group) => group.group_details.placement === 18);
  assert.equal(mixedNuts.group_details.group, "Mixed Nuts");
  assert.equal(mixedNuts.group_details.district, "Holland Harmony");

  const text = pdfScoresheet([
    pdfGroupBlock({ ...quartet, header: "1. The Lockers (Tokyo, Osaka and", details: ["Nagoya, Japan)", ...quartet.details] })
  ]);
  const lockers = parseScoresheetText(text).groups[0].group_details;
  assert.equal(lockers.group, "The Lockers (Tokyo, Osaka and Nagoya, Japan)");
  assert.equal(lockers.district, "Johnny Appleseed");
});

test("parses the hand-pasted sample, which has blank lines", () => {
  const { groups, metadata } = parseScoresheetText(readRepoFile("fixtures/sample-scoresheet-text.txt"));
  assert.equal(groups.length, 2);
  assert.equal(groups[1].group_details.directors, "Tony De Rosa, Clay Hine");
  assert.equal(metadata.location, "Cleveland, Ohio");
  assert.equal(metadata.panel.PC, "Mike Ott");
});

test("parses multi-round quartet sheets with members and award numbers", () => {
  const { groups, warnings } = parseScoresheetText(pdfScoresheet([pdfGroupBlock(quartet)]));
  const [group] = groups;

  assert.deepEqual(warnings, []);
  assert.deepEqual(group.group_details, {
    placement: 1,
    group: "Yes Dear",
    district: "JAD",
    award_eligibility: [1, 3],
    members: "Alice Able, Bob Baker, Cara Cole, Dan Dunn"
  });
  assert.deepEqual(Object.keys(group.rounds), ["Finals", "Semi-Finals"]);
  assert.deepEqual(group.rounds.Finals.scores, { MUS: 82, PER: 81, SNG: 82, Total: 81.7, Points: 980 });
  assert.deepEqual(group.rounds["Semi-Finals"].songs.map((song) => song.title), ["Song C", "Song D"]);
  assert.deepEqual(group.rounds["Semi-Finals"].songs[1].scores, { MUS: 79.9, PER: 81.8, SNG: 80.7, Total: 80.8 });
});

test("ignores page footers that land between a group's song titles", () => {
  const block = pdfGroupBlock(quartet).replace(
    "Song B [Arr Two]",
    [
      "Song B [Arr Two]",
      "Published by Test Person at 2025-05-02 01:00:00 UTC",
      "Official Panel",
      "PC: Pat Contest",
      "MUS: Judge One, Judge Two",
      "Group Songs MUS PER SNG Total",
      "-- 1 of 2 --"
    ].join("\n")
  );
  const { groups, warnings } = parseScoresheetText(pdfScoresheet([block]));

  assert.deepEqual(warnings, []);
  assert.deepEqual(groups[0].rounds.Finals.songs.map((song) => song.title), ["Song A [Arr One]", "Song B [Arr Two]"]);
});

test("ends disqualification and mic-tester lists at the next section, without blank lines", () => {
  const trailer = [
    "The following groups were disqualified for violation of the BHS Contest Rules: Foo Four, Bar Four",
    "MT: Mic Testers Quartet",
    "Awards",
    "1 District Quartet Championship:",
    "Yes Dear"
  ].join("\n");
  const { groups, metadata } = parseScoresheetText(pdfScoresheet([pdfGroupBlock(quartet)], trailer));

  assert.equal(groups.length, 1);
  assert.deepEqual(metadata.disqualifications, ["Foo Four", "Bar Four"]);
  assert.equal(metadata.micTester, "Mic Testers Quartet");
  assert.deepEqual(metadata.awards, [{ award: "1 District Quartet Championship:", winner: "Yes Dear" }]);
});

test("does not treat song titles starting with a section word as section headings", () => {
  const block = pdfGroupBlock({ ...quartet, body: quartet.body.map((line) => line.replace("Song C", "Draw Me Nearer")) });
  const { groups, metadata } = parseScoresheetText(pdfScoresheet([block]));

  assert.equal(groups[0].rounds["Semi-Finals"].songs[0].title, "Draw Me Nearer");
  assert.deepEqual(metadata.draw, []);
});

test("reads location and date from the header, not a Dir(s) line", () => {
  const text = pdfText.replace("Cleveland, Ohio; July 5, 2024\n", "");
  const { metadata } = parseScoresheetText(text);
  assert.equal(metadata.location, "");
  assert.equal(metadata.date, "");
});

test("reports clear errors for empty, unparseable and malformed JSON input", () => {
  assert.throws(() => parseScoresheetText("   "), /Paste the scoresheet text/);
  assert.throws(() => parseScoresheetText("hello\nworld"), /No score rows were found/);
  assert.throws(() => parseScoresheetText("[{ broken"), /looks like JSON but could not be parsed/);
});
