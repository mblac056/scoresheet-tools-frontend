const SCORE_KEYS = ["MUS", "PER", "SNG", "Total"];

export function createDownload(format, scoresheet) {
  const exporters = {
    csv: {
      filename: "scoresheet.csv",
      type: "text/csv",
      content: exportCsv(scoresheet)
    },
    json: {
      filename: "scoresheet.json",
      type: "application/json",
      content: exportJson(scoresheet)
    },
    pivot: {
      filename: "scoresheet_pivot.csv",
      type: "text/csv",
      content: exportPivotCsv(scoresheet)
    },
    metadata: {
      filename: "scoresheet_metadata.txt",
      type: "text/plain",
      content: exportMetadata(scoresheet)
    },
    tremper: {
      filename: "scoresheet_tremper.txt",
      type: "text/plain",
      content: exportTremper(scoresheet)
    }
  };

  if (!exporters[format]) throw new Error(`Unsupported output format: ${format}`);
  return exporters[format];
}

export function exportJson(scoresheet) {
  return `${JSON.stringify(scoresheet.groups, null, 4)}\n`;
}

export function exportCsv(scoresheet) {
  const rows = [["Group", "Songs", "MUS", "PER", "SNG", "Total"]];

  for (const group of scoresheet.groups) {
    const details = group.group_details;
    const scores = group.combined_total_scores;
    rows.push([
      `${details.placement}. ${details.group}${details.district ? ` (${details.district})` : ""}`,
      scores.Points ? `Total: ${scores.Points} Points` : "Total:",
      ...SCORE_KEYS.map((key) => formatNumber(scores[key]))
    ]);

    const rounds = Object.values(group.rounds);
    const songs = rounds.flatMap((round) => round.songs || []);
    songs.forEach((song, index) => {
      rows.push([
        index === 0 ? representingText(details) : index === 1 ? directorText(details) : "",
        song.title,
        ...SCORE_KEYS.map((key) => formatNumber(song.scores[key]))
      ]);
    });
  }

  return rows.map(csvLine).join("\n") + "\n";
}

export function exportPivotCsv(scoresheet) {
  const rows = [["Group", "Round", "Song", "Category", "Score"]];

  for (const group of scoresheet.groups) {
    const groupName = group.group_details.group;
    for (const [roundName, round] of Object.entries(group.rounds)) {
      for (const key of SCORE_KEYS) {
        rows.push([groupName, roundName, "Round Total", key, formatNumber(round.scores[key])]);
      }
      for (const song of round.songs || []) {
        for (const key of SCORE_KEYS) {
          rows.push([groupName, roundName, song.title, key, formatNumber(song.scores[key])]);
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
      formatNumber(group.combined_total_scores.Total),
      details.on_stage || "",
      group.combined_total_scores.Points || ""
    ]);
  }

  return rows.map((row) => row.join("\t")).join("\n") + "\n";
}

function representingText(details) {
  return details.representing ? `${details.representing} (1)` : "";
}

function directorText(details) {
  if (!details.directors && !details.on_stage) return "";
  return `Dir(s): ${details.directors || ""};  OnStage: ${details.on_stage || ""}`;
}

function csvLine(values) {
  return values.map(csvValue).join(",");
}

function csvValue(value) {
  const stringValue = String(value ?? "");
  return /[",\n]/.test(stringValue) ? `"${stringValue.replace(/"/g, '""')}"` : stringValue;
}

function formatNumber(value) {
  if (value === undefined || value === null || value === "") return "";
  return Number.isInteger(Number(value)) ? String(Number(value)) : String(Number(value));
}
