import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { parseScoresheetText } from "../parser.mjs";
import { exportCsv, exportJson, exportMetadata, exportPivotCsv, exportTremper } from "../exporters.mjs";

const root = new URL("../", import.meta.url);

const csv = await readFile(new URL("csv.csv", root), "utf8");
const csvScoresheet = parseScoresheetText(csv);
assert.equal(csvScoresheet.groups.length, 35);
assert.equal(csvScoresheet.groups[0].group_details.group, "The Westminster Chorus");
assert.equal(csvScoresheet.groups[0].combined_total_scores.Points, 2295);
assert.equal(csvScoresheet.groups[0].rounds.Finals.songs.length, 2);
assert.match(exportJson(csvScoresheet), /The Westminster Chorus/);
assert.match(exportCsv(csvScoresheet), /^Group,Songs,MUS,PER,SNG,Total/m);
assert.match(exportPivotCsv(csvScoresheet), /^Group,Round,Song,Category,Score/m);
assert.match(exportTremper(csvScoresheet), /^Group\tRepresenting\tDistrict\tTotal Score\tOn Stage\tTotal Points/m);

const pastedText = await readFile(new URL("fixtures/sample-scoresheet-text.txt", root), "utf8");
const pastedScoresheet = parseScoresheetText(pastedText);
assert.equal(pastedScoresheet.groups.length, 2);
assert.equal(pastedScoresheet.metadata.location, "Cleveland, Ohio");
assert.equal(pastedScoresheet.groups[1].group_details.directors, "Tony De Rosa, Clay Hine");
assert.match(exportMetadata(pastedScoresheet), /Round Name: BHS 2024 International Convention Chorus Finals/);

const sampleCases = [
  {
    file: "sample 1.txt",
    count: 11,
    firstGroup: "ShaKlacky!",
    firstPoints: 980,
    firstTotal: 81.7,
    rounds: ["Finals"],
    firstSong: "Nothing Can Stop Us Now [Justin Miller]"
  },
  {
    file: "sample 2.txt",
    count: 1,
    firstGroup: "Yes Dear",
    firstPoints: 1951,
    firstTotal: 81.3,
    rounds: ["Finals", "Semi-Finals"],
    firstSong: "A Dream Is A Wish Your Heart Makes [Brent Graham]"
  },
  {
    file: "sample 3.txt",
    count: 11,
    firstGroup: "Game Time",
    firstPoints: 1877,
    firstTotal: 78.2,
    rounds: ["Finals", "Semi-Finals"],
    firstSong: "Without A Song (from Great Day) [Walter Latzko]"
  },
  {
    file: "sampl 4.txt",
    count: 5,
    firstGroup: "Bela Voca Chorus",
    firstPoints: 906,
    firstTotal: 75.5,
    rounds: ["Finals"],
    firstSong: "If I Give My Heart To You [Jim Clancy]"
  },
  {
    file: "sample 5.txt",
    count: 17,
    firstGroup: "Voices United",
    firstPoints: 1467,
    firstTotal: 81.5,
    rounds: ["Finals"],
    firstSong: "Rainy Days And Mondays [Melody Hine]"
  },
  {
    file: "sample 6.txt",
    count: 10,
    firstGroup: "East Coast Sound",
    firstPoints: 1479,
    firstTotal: 82.2,
    rounds: ["Finals"],
    firstSong: "It's A Good Day/On A Wonderful Day Like Today [Jay Giallombardo]"
  },
  {
    file: "sample 7.txt",
    count: 3,
    firstGroup: "Great River Voices",
    firstPoints: 968,
    firstTotal: 80.7,
    rounds: ["Finals"],
    firstSong: "If I Can Dream [Tom Gentry]"
  },
  {
    file: "sample 8.txt",
    count: 39,
    firstGroup: "The Vocal Majority",
    firstPoints: 2301,
    firstTotal: 95.9,
    rounds: ["Finals"],
    firstSong: "Bridge Over Fire And Rain [Justin Miller]"
  }
];

for (const sampleCase of sampleCases) {
  const text = await readFile(new URL(sampleCase.file, root), "utf8");
  const scoresheet = parseScoresheetText(text);
  const first = scoresheet.groups[0];

  assert.deepEqual(scoresheet.warnings, [], `${sampleCase.file} should parse without warnings`);
  assert.equal(scoresheet.groups.length, sampleCase.count, `${sampleCase.file} group count`);
  assert.equal(first.group_details.group, sampleCase.firstGroup, `${sampleCase.file} first group`);
  assert.equal(first.combined_total_scores.Points, sampleCase.firstPoints, `${sampleCase.file} first points`);
  assert.equal(first.combined_total_scores.Total, sampleCase.firstTotal, `${sampleCase.file} first total`);
  assert.deepEqual(Object.keys(first.rounds), sampleCase.rounds, `${sampleCase.file} rounds`);
  assert.equal(first.rounds[sampleCase.rounds[0]].songs[0].title, sampleCase.firstSong, `${sampleCase.file} first song`);
  assert.match(exportCsv(scoresheet), /^Group,Songs,MUS,PER,SNG,Total/m, `${sampleCase.file} CSV export`);
}

console.log("Fixture verification passed.");
