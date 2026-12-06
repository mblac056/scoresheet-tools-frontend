const SCORE_KEYS = ["MUS", "PER", "SNG", "Total"];
const ROUND_NAMES = ["Finals", "Semi-Finals", "Quarter-Finals"];

// "(FWD)" or "(EVG/NED)": a district code on its own line after a split group line.
const DISTRICT_CODE_LINE = /^\(([A-Z]{2,}(?:\/[A-Z]{2,})?)\)$/;
// The trailing parenthetical of a group line is its district: either a code
// like "(FWD)" or an affiliate name like "(Holland Harmony)". Parentheticals
// with commas or digits are locations that belong to the name, e.g.
// "The Lockers (Tokyo, Osaka and Nagoya, Japan)".
const DISTRICT_SUFFIX = /\s+\(([^(),\d]+)\)$/;
// "(1)" or "(1, 3)": the award numbers a group is eligible for.
const AWARD_NUMBERS_SUFFIX = /\s+\(([\d,\s]+)\)$/;
const TABLE_HEADER = /Group\s+Songs\s+MUS\s+PER\s+SNG\s+Total/i;
const GROUP_START = /^\d+\.\s+/;
const TOTAL_LINE = /^Total:\s*\d+/i;
const EMBEDDED_SCORE_MARKER = new RegExp(
  String.raw`\b(${["Total", ...ROUND_NAMES].join("|")}):\s*(\d+)\s+Points\s+(.+)$`,
  "i"
);

// A section heading on its own line, e.g. "Awards" or "Draw:", but not a song
// title that merely starts with the word ("Draw Me Nearer", "Drawn To You").
const heading = (name) => String.raw`${name}:?(?![ \t]*[A-Za-z])`;
const SECTION_HEADINGS = ["Official Panel", "Awards", "Footnotes", "Draw", "Evaluation Only"].map(heading);
// Anything that can start the next metadata section. Used to end free-text
// sections, because PDF.js output contains no blank lines to stop at.
const NEXT_SECTION = String.raw`(?:${SECTION_HEADINGS.join("|")}|MT:|Published by|The following groups|Groups (?:are|not)|Group\s+Songs\s+MUS)`;
const UNTIL_NEXT_SECTION = String.raw`(?=\n\n|\n${NEXT_SECTION}|$)`;
// Lines after the score table that end it.
const TABLE_END = new RegExp(
  String.raw`\n(?:Groups (?:are|not)|The following groups|MT:|${heading("Awards")}|${heading("Draw")}|${heading("Footnotes")})`,
  "i"
);

export function parseScoresheetText(rawText) {
  const warnings = [];
  const text = normalizeText(rawText);

  if (!text.trim()) {
    throw new Error("Paste the scoresheet text before converting.");
  }

  if (looksLikeJson(text)) {
    // Existing JSON output is already in our canonical group shape, so only normalize
    // enough to keep downstream exporters working.
    return {
      metadata: emptyMetadata(),
      groups: normalizeGroups(parseJson(text)),
      warnings: ["Parsed pasted JSON. Metadata output will only include fields present in the text."]
    };
  }

  const metadata = parseMetadata(text);
  // There are two main input families:
  // 1. Existing Scoresheet Tools CSV, which is row-oriented.
  // 2. Copied/PDF.js text, which is group-oriented and stores scores by column.
  const groups = looksLikeCsv(text)
    ? rowsToGroups(parseCsv(text), warnings)
    : parsePastedScoresheet(text, warnings);

  if (groups.length === 0) {
    throw new Error("No score rows were found. Paste the full copied scoresheet table or an exported CSV.");
  }

  return { metadata, groups, warnings };
}

export function normalizeText(rawText) {
  // Normalize the common PDF/copy-paste oddities before any regex parsing.
  // This keeps later functions focused on structure instead of character cleanup.
  return String(rawText || "")
    .replace(/^﻿/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/ /g, " ")
    .replace(/‘|’|â\u0080\u0098|â\u0080\u0099/g, "'")
    .replace(/“|”|â\u0080\u009c|â\u0080\u009d/g, '"')
    .replace(/–|—|â\u0080\u0093|â\u0080\u0094/g, "-")
    .replace(/\t+/g, "\t")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .trim();
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`The input looks like JSON but could not be parsed: ${error.message}`);
  }
}

function emptyMetadata() {
  return {
    roundName: "",
    location: "",
    date: "",
    panel: { PC: "", ADM: "", MUS: "", PER: "", SNG: "" },
    awards: [],
    draw: [],
    micTester: "",
    evaluationOnly: [],
    published: { name: "", date: "" },
    footnotes: [],
    disqualifications: []
  };
}

function parseMetadata(text) {
  const metadata = emptyMetadata();

  // Metadata is intentionally best-effort. The score table is the important
  // conversion target, so missing metadata fields stay blank instead of failing.
  const summaryMatch = text.match(/Official Scoring Summary\s*([^\n]*)/i);
  if (summaryMatch) metadata.roundName = cleanValue(summaryMatch[1]);

  // "Location; Date" sits in the page header, above the score table. Looking
  // only there avoids matching "Dir(s): ...; OnStage: ..." lines further down.
  const headerEnd = text.search(TABLE_HEADER);
  const headerText = headerEnd === -1 ? text : text.slice(0, headerEnd);
  const locationDateMatch = headerText.match(/^([^\n;]+);\s*([^\n]+)$/m);
  if (locationDateMatch) {
    metadata.location = cleanValue(locationDateMatch[1]);
    metadata.date = cleanValue(locationDateMatch[2]);
  }

  const panelText = sectionBetween(text, sectionStart("Official Panel"), sectionStart("Awards", "Footnotes", "Draw", "Evaluation Only", "Published by"));
  if (panelText) {
    for (const role of Object.keys(metadata.panel)) {
      const match = panelText.match(new RegExp(`^${role}:\\s*([^\\n]+)`, "im"));
      if (match) metadata.panel[role] = cleanValue(match[1]);
    }
  }

  const awardsText = sectionBetween(text, sectionStart("Awards"), sectionStart("Footnotes", "Draw", "Evaluation Only", "Published by"));
  if (awardsText) {
    metadata.awards = awardsText
      .split(/\n(?=\d+\s+.*:)/)
      .map((block) => block.trim())
      .filter(Boolean)
      .map((block) => {
        const lines = block.split("\n").map(cleanValue).filter(Boolean);
        return { award: lines[0] || "", winner: lines.slice(1).find((line) => !line.startsWith("Published by")) || "" };
      });
  }

  const footnotesText = sectionBetween(text, sectionStart("Footnotes"), sectionStart("Draw", "Evaluation Only", "Published by"));
  if (footnotesText) {
    metadata.footnotes = footnotesText.split("\n").map(cleanValue).filter(Boolean);
  }

  const drawText = sectionBetween(text, sectionStart("Draw"), sectionStart("Evaluation Only", "MT:", "Published by"));
  if (drawText) {
    metadata.draw = [...drawText.matchAll(/(\d+):\s*(.*?)(?=\n\d+:|$)/gs)]
      .map((match) => ({ number: cleanValue(match[1]), group: cleanValue(match[2]) }))
      .filter((entry) => entry.group);
  }

  const micTester = matchFreeText(text, String.raw`MT:`);
  if (micTester) metadata.micTester = cleanValue(micTester);

  const evaluationOnly = matchFreeText(text, String.raw`The following groups performed for evaluation score only:`);
  if (evaluationOnly) metadata.evaluationOnly = splitList(evaluationOnly);

  const publishedMatch = text.match(/Published by (.*?) at (.*?)(?=\n|$)/i);
  if (publishedMatch) {
    metadata.published.name = cleanValue(publishedMatch[1]);
    metadata.published.date = cleanValue(publishedMatch[2]);
  }

  const disqualified = matchFreeText(text, String.raw`[^\n]*disqualified for violation of the BHS Contest Rules:`);
  if (disqualified) metadata.disqualifications = splitList(disqualified);

  return metadata;
}

function sectionStart(...names) {
  // Matches the first of the named headings at the start of a line.
  const alternatives = names.map((name) => (/[:\s]/.test(name) ? name : heading(name)));
  return new RegExp(`^(?:${alternatives.join("|")})`, "im");
}

function sectionBetween(text, startRegex, endRegex) {
  const start = text.search(startRegex);
  if (start === -1) return "";
  const afterStart = text.slice(start).replace(startRegex, "");
  const end = afterStart.search(endRegex);
  return (end === -1 ? afterStart : afterStart.slice(0, end)).trim();
}

function matchFreeText(text, labelSource) {
  // Captures the text after a line-leading label, up to the next section.
  const match = text.match(new RegExp(String.raw`(?:^|\n)${labelSource}\s*(.*?)${UNTIL_NEXT_SECTION}`, "is"));
  return match ? match[1] : "";
}

function splitList(value) {
  return value.split(",").map(cleanValue).filter(Boolean);
}

function looksLikeJson(text) {
  return /^\s*[\[{]/.test(text);
}

function looksLikeCsv(text) {
  return /^Group,Songs,MUS,PER,SNG,Total/m.test(text);
}

function parseCsv(text) {
  // Small CSV parser so the app can read its own CSV exports without adding a
  // dependency. It handles quoted commas/newlines, which show up in song titles.
  const records = [];
  let field = "";
  let row = [];
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const nextChar = text[index + 1];

    if (char === '"' && inQuotes && nextChar === '"') {
      field += '"';
      index += 1;
    } else if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      row.push(field);
      field = "";
    } else if (char === "\n" && !inQuotes) {
      row.push(field);
      records.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field || row.length) {
    row.push(field);
    records.push(row);
  }

  const headers = records.shift()?.map(cleanValue) || [];
  return records
    .filter((record) => record.some((value) => cleanValue(value)))
    .map((record) => Object.fromEntries(headers.map((header, index) => [header, cleanValue(record[index] || "")])));
}

// ---------------------------------------------------------------------------
// Shared group building, used by both the PDF-text and CSV readers.
// ---------------------------------------------------------------------------

function createGroup(groupLine) {
  // Group lines look like "1. Group Name (DIST)"; see DISTRICT_SUFFIX.
  const match = groupLine.match(/^(\d+)\.\s*(.+)$/);
  const placement = match ? Number(match[1]) : null;
  const rawName = match ? cleanValue(match[2]) : cleanValue(groupLine);
  const districtMatch = rawName.match(DISTRICT_SUFFIX);

  return {
    group_details: {
      placement,
      group: districtMatch ? rawName.slice(0, districtMatch.index).trim() : rawName,
      district: districtMatch ? cleanValue(districtMatch[1]) : ""
    },
    combined_total_scores: emptyScores(),
    rounds: {}
  };
}

function applyGroupDetails(detailLines, group) {
  // Chorus details: "Representing (1) Dir(s): Name; OnStage: 40".
  // Quartet details: "District Name (1) Member, Member, Member, Member".
  const details = cleanValue(detailLines.join(" "));
  if (!details) return;
  const groupDetails = group.group_details;

  const directorsIndex = details.search(/Dir\(s\):/i);
  if (directorsIndex !== -1) {
    const { text: representing, awards } = splitAwardNumbers(details.slice(0, directorsIndex));
    const directors = details.match(/Dir\(s\):\s*(.*?)(?:;\s*OnStage:|$)/i);
    const onStage = details.match(/OnStage:\s*(\d+)/i);

    if (representing) groupDetails.representing = representing;
    if (awards.length) groupDetails.award_eligibility = awards;
    if (directors) groupDetails.directors = cleanValue(directors[1]);
    if (onStage) groupDetails.on_stage = Number(onStage[1]);
    return;
  }

  const quartetMatch = details.match(/^(.*?)\s+\(([\d,\s]+)\)\s*(.*)$/);
  const districtName = quartetMatch ? cleanValue(quartetMatch[1]) : "";
  const members = cleanValue((quartetMatch ? quartetMatch[3] : details).replace(/\bnan\b/g, ""));

  if (!groupDetails.district && districtName) groupDetails.district = districtName;
  if (quartetMatch) groupDetails.award_eligibility = parseAwardNumbers(quartetMatch[2]);
  if (members) groupDetails.members = members;
}

function splitAwardNumbers(value) {
  const text = cleanValue(value);
  const match = text.match(AWARD_NUMBERS_SUFFIX);
  if (!match) return { text, awards: [] };
  return { text: text.slice(0, match.index).trim(), awards: parseAwardNumbers(match[1]) };
}

function parseAwardNumbers(value) {
  return value.split(",").map((number) => Number(number.trim())).filter(Number.isFinite);
}

// ---------------------------------------------------------------------------
// PDF-text reader: group blocks with scores listed column by column.
// ---------------------------------------------------------------------------

function parsePastedScoresheet(text, warnings) {
  // Copied PDF text usually looks like:
  // group/details/song titles first, then all score numbers as one column block.
  // We split that into performer blocks, parse each block, then transpose scores.
  const blocks = splitGroupBlocks(extractScoreTableText(text));
  return blocks.map((block) => parseGroupBlock(block, warnings)).filter(Boolean);
}

function extractScoreTableText(text) {
  // Keep only the scoring table. Do not stop at "Published by" because multi-page
  // PDFs can include that footer in the middle before continuing with more groups.
  const headerMatch = text.match(TABLE_HEADER);
  const afterHeader = headerMatch
    ? text.slice((headerMatch.index || 0) + headerMatch[0].length)
    : text;
  return afterHeader.split(TABLE_END)[0].trim();
}

function splitGroupBlocks(tableText) {
  // A numbered placement line starts each performer. Everything until the next
  // numbered placement belongs to that performer, even across PDF page breaks.
  const lines = combineSplitGroupStartLines(
    tableText
      .split("\n")
      .map(cleanValue)
      .filter((line) => line && !isTableArtifactLine(line))
  );
  const blocks = [];
  let current = [];

  for (const line of lines.flatMap(splitEmbeddedScoreMarkers)) {
    if (GROUP_START.test(line)) {
      if (current.length) blocks.push(current);
      current = [line];
    } else if (current.length) {
      current.push(line);
    }
  }

  if (current.length) blocks.push(current);
  return blocks;
}

function combineSplitGroupStartLines(lines) {
  // PDF extraction can split "1. Group Name (DIST)" over two or three lines.
  const combined = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    if (/^\d+\.$/.test(line) && lines[index + 1]) {
      let groupLine = `${line} ${lines[index + 1]}`;
      index += 1;

      if (DISTRICT_CODE_LINE.test(lines[index + 1] || "")) {
        groupLine = `${groupLine} ${lines[index + 1]}`;
        index += 1;
      }

      combined.push(groupLine);
    } else if (GROUP_START.test(line) && DISTRICT_CODE_LINE.test(lines[index + 1] || "")) {
      combined.push(`${line} ${lines[index + 1]}`);
      index += 1;
    } else {
      combined.push(line);
    }
  }

  return combined;
}

function splitEmbeddedScoreMarkers(line) {
  // PDF extraction sometimes glues "Total: 123 Points" or "Finals: 123 Points"
  // to the first song title. Split those back into separate structural lines.
  const match = line.match(EMBEDDED_SCORE_MARKER);
  if (!match) return [line];

  const before = line.slice(0, match.index).trim();
  const markerLine = `${match[1]}: ${match[2]} Points`;
  const after = match[3].trim();

  return [before, markerLine, after].filter(Boolean);
}

function parseGroupBlock(block, warnings) {
  // Convert one performer block into the canonical group object used by exporters.
  // The hard part is assigning the flat score list back to total/song rows.
  const normalizedBlock = normalizeGroupNameContinuation(block);
  const group = createGroup(normalizedBlock[0]);
  const totalIndex = normalizedBlock.findIndex((line) => TOTAL_LINE.test(line));

  if (totalIndex === -1) {
    warnings.push(`Skipped ${group.group_details.group}: no total-points line found.`);
    return null;
  }

  applyGroupDetails(normalizedBlock.slice(1, totalIndex), group);
  const totalPoints = numberFromLine(normalizedBlock[totalIndex]);
  group.combined_total_scores.Points = totalPoints;

  const content = normalizedBlock.slice(totalIndex + 1);
  const firstScoreIndex = content.findIndex(isScoreLine);

  if (firstScoreIndex === -1) {
    warnings.push(`Skipped ${group.group_details.group}: no score block found.`);
    return group;
  }

  const descriptorLines = content.slice(0, firstScoreIndex);
  const scores = content.slice(firstScoreIndex).filter(isScoreLine).map(Number);
  const roundDescriptors = parseRoundDescriptors(descriptorLines, totalPoints);
  const rowCount = 1 + roundDescriptors.reduce(
    (count, round) => count + (round.includeRoundTotal ? 1 : 0) + round.songs.length,
    0
  );
  const expectedScores = rowCount * SCORE_KEYS.length;

  if (scores.length < expectedScores) {
    warnings.push(`Parsed ${group.group_details.group}, but expected ${expectedScores} scores and found ${scores.length}.`);
  } else if (scores.length > expectedScores) {
    warnings.push(`Parsed ${group.group_details.group}, ignoring ${scores.length - expectedScores} extra score values.`);
  }

  // Row order matches the score columns: combined total first, then for each
  // round an optional round-total row followed by its song rows.
  const rows = transposeScoreColumns(scores.slice(0, expectedScores), rowCount);
  group.combined_total_scores = { ...rows[0], Points: totalPoints };

  let rowIndex = 1;
  for (const round of roundDescriptors) {
    const roundScores = round.includeRoundTotal && rows[rowIndex]
      ? { ...rows[rowIndex], Points: round.points || undefined }
      : { ...group.combined_total_scores };
    if (round.includeRoundTotal) rowIndex += 1;

    group.rounds[round.name] = {
      scores: roundScores,
      songs: round.songs.map((title) => ({ title, scores: rows[rowIndex++] || emptyScores() }))
    };
  }

  return group;
}

function normalizeGroupNameContinuation(block) {
  // Some long group names wrap while still inside parentheses, e.g.
  // "The Lockers (Tokyo, Osaka and" / "Nagoya, Japan)".
  if (block.length < 2) return block;
  const openParens = (block[0].match(/\(/g) || []).length;
  const closeParens = (block[0].match(/\)/g) || []).length;

  if (openParens <= closeParens || GROUP_START.test(block[1])) return block;

  return [`${block[0]} ${block[1]}`, ...block.slice(2)];
}

function parseRoundDescriptors(lines, totalPoints) {
  // Single-round sheets list only songs. Multi-round sheets include explicit
  // round total markers, and each round marker owns the following song titles.
  const hasRoundMarkers = lines.some((line) => roundNameOf(line));

  if (!hasRoundMarkers) {
    return [{ name: "Finals", points: totalPoints, includeRoundTotal: false, songs: lines.filter(isSongLine) }];
  }

  const rounds = [];
  let currentRound = null;

  for (const line of lines) {
    const roundName = roundNameOf(line);
    if (roundName) {
      currentRound = { name: roundName, points: numberFromLine(line), includeRoundTotal: true, songs: [] };
      rounds.push(currentRound);
    } else if (currentRound && isSongLine(line)) {
      currentRound.songs.push(line);
    }
  }

  return rounds;
}

function transposeScoreColumns(scores, rowCount) {
  // PDF text gives scores by category column:
  // MUS rows, then PER rows, then SNG rows, then Total rows.
  // Exporters need row objects, so transpose column-major values into row-major.
  const rows = Array.from({ length: rowCount }, () => emptyScores());

  SCORE_KEYS.forEach((key, columnIndex) => {
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
      rows[rowIndex][key] = scores[columnIndex * rowCount + rowIndex] ?? 0;
    }
  });

  return rows;
}

// ---------------------------------------------------------------------------
// CSV reader: one row per group/round/song, in Scoresheet Tools CSV layout.
// ---------------------------------------------------------------------------

function rowsToGroups(rows, warnings) {
  const groups = [];
  let currentGroup = null;
  let currentRound = "Finals";
  let details = [];

  const finishGroup = () => {
    if (!currentGroup) return;
    applyGroupDetails(details, currentGroup);
    groups.push(currentGroup);
  };

  for (const row of rows) {
    const groupText = cleanValue(row.Group);
    const songText = cleanValue(row.Songs);

    if (/^\d+\./.test(groupText)) {
      finishGroup();
      details = [];
      currentRound = "Finals";
      currentGroup = createGroup(groupText);
      currentGroup.combined_total_scores = extractScores(row);
      currentGroup.rounds.Finals = { scores: extractScores(row), songs: [] };
    } else if (currentGroup && groupText) {
      details.push(groupText);
    }

    if (!currentGroup || !songText) continue;

    if (TOTAL_LINE.test(songText)) {
      const points = numberFromLine(songText);
      currentGroup.combined_total_scores.Points = points;
      currentGroup.rounds[currentRound].scores.Points = points;
      continue;
    }

    const roundName = roundNameOf(songText);
    if (roundName) {
      currentRound = roundName;
      const songs = currentGroup.rounds[currentRound]?.songs || [];
      currentGroup.rounds[currentRound] = {
        scores: { ...extractScores(row), Points: numberFromLine(songText) },
        songs
      };
      continue;
    }

    currentGroup.rounds[currentRound] ||= { scores: { ...currentGroup.combined_total_scores }, songs: [] };
    currentGroup.rounds[currentRound].songs.push({ title: songText, scores: extractScores(row) });
  }

  finishGroup();

  for (const group of groups) {
    const songCount = Object.values(group.rounds).reduce((count, round) => count + round.songs.length, 0);
    if (songCount === 0) warnings.push(`Parsed ${group.group_details.group}, but did not find any song rows for it.`);
  }

  return groups;
}

function normalizeGroups(groups) {
  if (!Array.isArray(groups)) return [];
  return groups.map((group) => ({
    group_details: group.group_details || {
      placement: group.placement,
      group: group.group,
      district: group.district
    },
    combined_total_scores: group.combined_total_scores || {},
    rounds: group.rounds || {}
  }));
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function emptyScores() {
  return Object.fromEntries(SCORE_KEYS.map((key) => [key, 0]));
}

function extractScores(row) {
  return Object.fromEntries(SCORE_KEYS.map((key) => [key, Number(row[key] || 0)]));
}

function roundNameOf(line) {
  return ROUND_NAMES.find((name) => line.startsWith(`${name}:`));
}

function isTableArtifactLine(line) {
  // Page headers/footers that PDF.js places inside the table on multi-page sheets.
  return /^(?:Group\s+Songs\s+MUS\b.*|Official Scoring Summary.*|Official Panel|(?:PC|ADM|MUS|PER|SNG):.*|Published by .*|-- \d+ of \d+ --)$/i.test(line);
}

function isScoreLine(line) {
  return /^-?\d+(?:\.\d+)?$/.test(line);
}

function isSongLine(line) {
  return !isScoreLine(line) && !TOTAL_LINE.test(line);
}

function numberFromLine(line) {
  const match = String(line).match(/\d+/);
  return match ? Number(match[0]) : undefined;
}

function cleanValue(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}
