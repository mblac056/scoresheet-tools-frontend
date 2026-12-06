const SCORE_KEYS = ["MUS", "PER", "SNG", "Total"];

// Each format is built only when it is requested, so one exporter's failure
// cannot break the others. Add a format by adding an entry here.
const EXPORTERS = {
  csv: { filename: "scoresheet.csv", type: "text/csv", build: exportCsv },
  json: { filename: "scoresheet.json", type: "application/json", build: exportJson },
  pivot: { filename: "scoresheet_pivot.csv", type: "text/csv", build: exportPivotCsv },
  metadata: { filename: "scoresheet_metadata.txt", type: "text/plain", build: exportMetadata },
  tremper: { filename: "scoresheet_tremper.txt", type: "text/plain", build: exportTremper }
};

export function createDownload(format, scoresheet) {
  const exporter = EXPORTERS[format];
  if (!exporter) throw new Error(`Unsupported output format: ${format}`);
  return { filename: exporter.filename, type: exporter.type, content: exporter.build(scoresheet) };
}

export function exportJson(scoresheet) {
  return `${JSON.stringify(scoresheet.groups, null, 4)}\n`;
}

export function exportCsv(scoresheet) {
  const rows = [["Group", "Songs", ...SCORE_KEYS]];

  for (const group of scoresheet.groups) {
    const details = group.group_details;
    const scores = group.combined_total_scores;
    rows.push([
      `${details.placement}. ${details.group}${details.district ? ` (${details.district})` : ""}`,
      scores.Points ? `Total: ${scores.Points} Points` : "Total:",
      ...scoreCells(scores)
    ]);

    // Song and round-total rows. Multi-round groups get a "Finals: N Points"
    // marker row before each round's songs so the CSV can be read back in.
    const rounds = Object.entries(group.rounds || {});
    const subRows = [];
    for (const [roundName, round] of rounds) {
      if (rounds.length > 1) {
        const points = round.scores?.Points;
        subRows.push([points ? `${roundName}: ${points} Points` : `${roundName}:`, round.scores]);
      }
      for (const song of round.songs || []) subRows.push([song.title, song.scores]);
    }

    // The Group column of the rows under the group line carries its details.
    const detailCells = detailColumnText(details);
    subRows.forEach(([label, rowScores], index) => {
      rows.push([detailCells[index] || "", label, ...scoreCells(rowScores)]);
    });
  }

  return rows.map(csvLine).join("\n") + "\n";
}

export function exportPivotCsv(scoresheet) {
  const rows = [["Group", "Round", "Song", "Category", "Score"]];

  for (const group of scoresheet.groups) {
    const groupName = group.group_details.group;
    for (const [roundName, round] of Object.entries(group.rounds || {})) {
      for (const key of SCORE_KEYS) {
        rows.push([groupName, roundName, "Round Total", key, formatNumber(round.scores?.[key])]);
      }
      for (const song of round.songs || []) {
        for (const key of SCORE_KEYS) {
          rows.push([groupName, roundName, song.title, key, formatNumber(song.scores?.[key])]);
        }
      }
    }
  }

  return rows.map(csvLine).join("\n") + "\n";
}

export function exportMetadata(scoresheet) {
  const metadata = scoresheet.metadata;
  const lines = [
    `Round Name: ${metadata.roundName || ""}`,
    `Location: ${metadata.location || ""}`,
    `Date: ${metadata.date || ""}`,
    "",
    "Panel:",
    `  PC: ${metadata.panel.PC || ""}`,
    `  ADM: ${metadata.panel.ADM || ""}`,
    `  MUS: ${metadata.panel.MUS || ""}`,
    `  PER: ${metadata.panel.PER || ""}`,
    `  SNG: ${metadata.panel.SNG || ""}`,
    "",
    "Awards:"
  ];

  for (const award of metadata.awards) {
    lines.push(`  - Award: ${award.award || ""}`);
    lines.push(`    Winner: ${award.winner || ""}`);
  }

  lines.push("", "Draw:");
  for (const draw of metadata.draw) {
    lines.push(`  - Number: ${draw.number}`);
    lines.push(`    Group: ${draw.group}`);
  }
  if (metadata.micTester) lines.push(`  - Mic Tester: ${metadata.micTester}`);

  lines.push("", "Evaluation Only:");
  for (const group of metadata.evaluationOnly) lines.push(`  - ${group}`);

  lines.push(
    "",
    "Published:",
    `  Name: ${metadata.published.name || ""}`,
    `  Date: ${metadata.published.date || ""}`,
    "",
    "Footnotes:"
  );
  for (const footnote of metadata.footnotes) lines.push(`  - ${footnote}`);

  lines.push("", "Disqualifications:");
  for (const disqualification of metadata.disqualifications) lines.push(`  - ${disqualification}`);

  return `${lines.join("\n")}\n`;
}

export function exportTremper(scoresheet) {
  const rows = [["Group", "Representing", "District", "Total Score", "On Stage", "Total Points"]];

  for (const group of [...scoresheet.groups].sort((a, b) => (b.combined_total_scores.Points || 0) - (a.combined_total_scores.Points || 0))) {
    const details = group.group_details;
    rows.push([
      details.group,
      details.representing || "",
      details.district || "",
      formatScoreOneDecimal(group.combined_total_scores.Total),
      details.on_stage || "",
      group.combined_total_scores.Points || ""
    ]);
  }

  return rows.map((row) => row.join("\t")).join("\n") + "\n";
}

function detailColumnText(details) {
  // Choruses: "Representing (awards)" then "Dir(s): ...; OnStage: N".
  // Quartets: "District (awards)" then members.
  const awards = details.award_eligibility?.length ? ` (${details.award_eligibility.join(", ")})` : "";

  if (details.representing || details.directors || details.on_stage) {
    const directors = details.directors || details.on_stage
      ? `Dir(s): ${details.directors || ""};  OnStage: ${details.on_stage || ""}`
      : "";
    return [details.representing ? `${details.representing}${awards}` : "", directors];
  }

  if (details.members) {
    // The district line is only needed to carry award numbers; the district
    // code itself is already on the group line.
    return awards ? [`${details.district || ""}${awards}`.trim(), details.members] : [details.members];
  }

  return [];
}

function scoreCells(scores) {
  return SCORE_KEYS.map((key) => formatNumber(scores?.[key]));
}

function csvLine(values) {
  return values.map(csvValue).join(",");
}

function csvValue(value) {
  const stringValue = String(value ?? "");
  return /[",\n]/.test(stringValue) ? `"${stringValue.replace(/"/g, '""')}"` : stringValue;
}

function formatScoreOneDecimal(value) {
  // The Tremper archive lists scores the way the sheets print them: "88.0".
  if (value === undefined || value === null || value === "") return "";
  return Number(value).toFixed(1);
}

function formatNumber(value) {
  if (value === undefined || value === null || value === "") return "";
  return String(Number(value));
}
