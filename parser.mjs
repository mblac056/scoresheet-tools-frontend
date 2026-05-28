const SCORE_KEYS = ["MUS", "PER", "SNG", "Total"];
const ROUND_NAMES = ["Finals", "Semi-Finals", "Quarter-Finals"];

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
      groups: normalizeGroups(JSON.parse(text)),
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
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/\u2018|\u2019|\u00e2\u0080\u0098|\u00e2\u0080\u0099/g, "'")
    .replace(/\u201c|\u201d|\u00e2\u0080\u009c|\u00e2\u0080\u009d/g, '"')
    .replace(/\u2013|\u2014|\u00e2\u0080\u0093|\u00e2\u0080\u0094/g, "-")
    .replace(/\t+/g, "\t")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .trim();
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

  const locationDateMatch = text.match(/([^\n;]+);\s*([^\n]+)/);
  if (locationDateMatch) {
    metadata.location = cleanValue(locationDateMatch[1]);
    metadata.date = cleanValue(locationDateMatch[2]);
  }

  const panelText = sectionBetween(text, /Official Panel/i, /Awards|Footnotes|Draw|Evaluation Only|Published by/i);
  if (panelText) {
    for (const role of Object.keys(metadata.panel)) {
      const match = panelText.match(new RegExp(`${role}:\\s*([^\\n]+)`, "i"));
      if (match) metadata.panel[role] = cleanValue(match[1]);
    }
  }

  const awardsText = sectionBetween(text, /Awards/i, /Footnotes|Draw|Evaluation Only|Published by/i);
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

  const footnotesText = sectionBetween(text, /Footnotes/i, /Draw|Evaluation Only|Published by/i);
  if (footnotesText) {
    metadata.footnotes = footnotesText.split("\n").map(cleanValue).filter(Boolean);
  }

  const drawText = sectionBetween(text, /Draw/i, /Evaluation Only|MT:|Published by/i);
  if (drawText) {
    metadata.draw = [...drawText.matchAll(/(\d+):\s*(.*?)(?=\n\d+:|$)/gs)]
      .map((match) => ({ number: cleanValue(match[1]), group: cleanValue(match[2]) }))
      .filter((entry) => entry.group);
  }

  const micTesterMatch = text.match(/MT:\s*(.*?)(?=\n\n|Published by|$)/is);
  if (micTesterMatch) metadata.micTester = cleanValue(micTesterMatch[1]);

  const evaluationMatch = text.match(/The following groups performed for evaluation score only:\s*(.*?)(?=\n\n|Published by|Awards|Draw|Footnotes|$)/is);
  if (evaluationMatch) {
    metadata.evaluationOnly = evaluationMatch[1].split(",").map(cleanValue).filter(Boolean);
  }

  const publishedMatch = text.match(/Published by (.*?) at (.*?)(?=\n|$)/i);
  if (publishedMatch) {
    metadata.published.name = cleanValue(publishedMatch[1]);
    metadata.published.date = cleanValue(publishedMatch[2]);
  }

  const dqMatch = text.match(/disqualified for violation of the BHS Contest Rules:\s*(.*?)(?=\n\n|$)/is);
  if (dqMatch) metadata.disqualifications = dqMatch[1].split(",").map(cleanValue).filter(Boolean);

  return metadata;
}

function sectionBetween(text, startRegex, endRegex) {
  const start = text.search(startRegex);
  if (start === -1) return "";
  const afterStart = text.slice(start).replace(startRegex, "");
  const end = afterStart.search(endRegex);
  return (end === -1 ? afterStart : afterStart.slice(0, end)).trim();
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

function parseLooseTable(text, warnings) {
  // Fallback for older experiments where a row might contain text plus four
  // trailing scores. Most modern PDF pastes should use parsePastedScoresheet().
  const rows = [];

  for (const line of text.split("\n").map(cleanValue).filter(Boolean)) {
    if (isNonTableLine(line)) continue;

    const row = line.includes("\t") ? parseTabbedLine(line) : parseSpacedLine(line);
    if (row) {
      rows.push(row);
    } else if (hasScoreTail(line)) {
      warnings.push(`Skipped score-looking row that did not match the expected layout: ${line}`);
    }
  }

  return rows;
}

function parsePastedScoresheet(text, warnings) {
  // Copied PDF text usually looks like:
  // group/details/song titles first, then all score numbers as one column block.
  // We split that into performer blocks, parse each block, then transpose scores.
  const tableText = extractScoreTableText(text);
  const blocks = splitGroupBlocks(tableText);

  if (blocks.length === 0) {
    return rowsToGroups(parseLooseTable(text, warnings), warnings);
  }

  return blocks.map((block) => parseGroupBlock(block, warnings)).filter(Boolean);
}

function extractScoreTableText(text) {
  // Keep only the scoring table. Do not stop at "Published by" because multi-page
  // PDFs can include that footer in the middle before continuing with more groups.
  const tableHeader = /Group\s+Songs\s+MUS\s+PER\s+SNG\s+Total/i;
  const headerMatch = text.match(tableHeader);
  const afterHeader = headerMatch
    ? text.slice((headerMatch.index || 0) + headerMatch[0].length)
    : text;
  return afterHeader.split(/\n(?:Groups (?:are|not)|The following groups performed|Awards|Draw|Footnotes)\b/i)[0].trim();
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
    if (/^\d+\.\s+/.test(line)) {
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
  const combined = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    if (/^\d+\.$/.test(line) && lines[index + 1]) {
      let groupLine = `${line} ${lines[index + 1]}`;
      index += 1;

      if (/^\([A-Z]{2,}(?:\/[A-Z]{2,})?\)$/.test(lines[index + 1] || "")) {
        groupLine = `${groupLine} ${lines[index + 1]}`;
        index += 1;
      }

      combined.push(groupLine);
    } else if (/^\d+\.\s+/.test(line) && /^\([A-Z]{2,}(?:\/[A-Z]{2,})?\)$/.test(lines[index + 1] || "")) {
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
  const markers = ["Total", ...ROUND_NAMES];
  const markerRegex = new RegExp(`\\b(${markers.join("|")}):\\s*(\\d+)\\s+Points\\s+(.+)$`, "i");
  const match = line.match(markerRegex);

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
  const groupLine = normalizedBlock[0];
  const group = createGroupFromPastedLine(groupLine);
  const totalIndex = normalizedBlock.findIndex((line) => /^Total:\s*\d+/i.test(line));

  if (totalIndex === -1) {
    warnings.push(`Skipped ${group.group_details.group}: no total-points line found.`);
    return null;
  }

  processPastedDetails(normalizedBlock.slice(1, totalIndex), group);
  group.combined_total_scores.Points = numberFromLine(normalizedBlock[totalIndex]);

  const content = normalizedBlock.slice(totalIndex + 1);
  const firstScoreIndex = content.findIndex(isScoreLine);

  if (firstScoreIndex === -1) {
    warnings.push(`Skipped ${group.group_details.group}: no score block found.`);
    return group;
  }

  const descriptorLines = content.slice(0, firstScoreIndex);
  const scores = content.slice(firstScoreIndex).filter(isScoreLine).map(Number);
  const roundDescriptors = parseRoundDescriptors(descriptorLines, group.combined_total_scores.Points);
  const rowDescriptors = flattenRoundDescriptors(roundDescriptors);
  const expectedScores = rowDescriptors.length * SCORE_KEYS.length;

  if (scores.length < expectedScores) {
    warnings.push(`Parsed ${group.group_details.group}, but expected ${expectedScores} scores and found ${scores.length}.`);
  } else if (scores.length > expectedScores) {
    warnings.push(`Parsed ${group.group_details.group}, ignoring ${scores.length - expectedScores} extra score values.`);
  }

  const rows = transposeScoreColumns(scores.slice(0, expectedScores), rowDescriptors.length);
  group.combined_total_scores = { ...rows[0], Points: group.combined_total_scores.Points };
  group.rounds = {};

  let rowIndex = 1;
  for (const round of roundDescriptors) {
    const roundScores = round.includeRoundTotal && rows[rowIndex]
      ? { ...rows[rowIndex], Points: round.points || undefined }
      : { ...group.combined_total_scores };
    if (round.includeRoundTotal) rowIndex += 1;
    group.rounds[round.name] = { scores: roundScores, songs: [] };

    for (const songTitle of round.songs) {
      group.rounds[round.name].songs.push({
        title: songTitle,
        scores: rows[rowIndex] || emptyScores()
      });
      rowIndex += 1;
    }
  }

  return group;
}

function normalizeGroupNameContinuation(block) {
  // Some long group names wrap while still inside parentheses, e.g.
  // "The Lockers (Tokyo, Osaka and" / "Nagoya, Japan)".
  if (block.length < 2) return block;
  const openParens = (block[0].match(/\(/g) || []).length;
  const closeParens = (block[0].match(/\)/g) || []).length;

  if (openParens <= closeParens || /^\d+\.\s+/.test(block[1])) return block;

  return [`${block[0]} ${block[1]}`, ...block.slice(2)];
}

function createGroupFromPastedLine(line) {
  // Pasted group lines look like "1. Group Name (DIST)" for many BHS sheets.
  // If the parenthetical is not a district code, keep it as part of the name.
  const match = line.match(/^(\d+)\.\s*(.+)$/);
  const placement = match ? Number(match[1]) : null;
  const rawName = match ? cleanValue(match[2]) : line;
  const districtMatch = rawName.match(/\s+\(([A-Z]{2,}|[A-Z]{2,}\/[A-Z]{2,})\)$/);
  const district = districtMatch ? districtMatch[1] : "";
  const groupName = districtMatch ? rawName.slice(0, districtMatch.index).trim() : rawName;

  return {
    group_details: { placement, group: groupName, district },
    combined_total_scores: emptyScores(),
    rounds: {}
  };
}

function processPastedDetails(detailsList, group) {
  // Chorus blocks contain representing + Dir(s)/OnStage. Quartet blocks contain
  // district/award info followed by member names.
  const details = cleanValue(detailsList.join(" "));
  if (!details) return;

  if (/Dir\(s\):/i.test(details)) {
    const dirIndex = details.search(/Dir\(s\):/i);
    const representing = cleanValue(details.slice(0, dirIndex));
    const directors = details.match(/Dir\(s\):\s*(.*?)(?:;\s*OnStage:|$)/i);
    const onStage = details.match(/OnStage:\s*(\d+)/i);

    if (representing) group.group_details.representing = stripAwardNumbers(representing);
    if (directors) group.group_details.directors = cleanValue(directors[1]);
    if (onStage) group.group_details.on_stage = Number(onStage[1]);
  } else {
    const districtLine = detailsList[0] || "";
    const district = districtLine.match(/^(.+?)\s+\(/);
    const members = detailsList.slice(1).join(" ");

    if (!group.group_details.district && district) group.group_details.district = cleanValue(district[1]);
    if (members) group.group_details.members = cleanValue(members);
  }
}

function parseRoundDescriptors(lines, totalPoints) {
  // Single-round sheets list only songs. Multi-round sheets include explicit
  // round total markers, and each round marker owns the following song titles.
  const hasRoundMarkers = lines.some((line) => ROUND_NAMES.some((round) => line.startsWith(`${round}:`)));

  if (!hasRoundMarkers) {
    return [{ name: "Finals", points: totalPoints, includeRoundTotal: false, songs: lines.filter(isSongLine) }];
  }

  const rounds = [];
  let currentRound = null;

  for (const line of lines) {
    const roundName = ROUND_NAMES.find((name) => line.startsWith(`${name}:`));
    if (roundName) {
      currentRound = { name: roundName, points: numberFromLine(line), includeRoundTotal: true, songs: [] };
      rounds.push(currentRound);
    } else if (currentRound && isSongLine(line)) {
      currentRound.songs.push(line);
    }
  }

  return rounds;
}

function flattenRoundDescriptors(rounds) {
  // Build the row order that the score columns correspond to. The first row is
  // always the combined total, then optional round totals and song rows.
  return [
    { type: "combined" },
    ...rounds.flatMap((round) => [
      ...(round.includeRoundTotal ? [{ type: "round", round: round.name }] : []),
      ...round.songs.map((song) => ({ type: "song", song }))
    ])
  ];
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

function emptyScores() {
  return Object.fromEntries(SCORE_KEYS.map((key) => [key, 0]));
}

function parseTabbedLine(line) {
  const columns = line.split("\t").map(cleanValue).filter((column) => column !== "");
  if (columns.length < 6) return null;
  const scores = parseScores(columns.slice(-4));
  if (!scores) return null;
  const textColumns = columns.slice(0, -4);
  return {
    Group: textColumns[0] || "",
    Songs: textColumns.slice(1).join(" "),
    ...scores
  };
}

function parseSpacedLine(line) {
  const scoreMatch = line.match(/(.+?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)$/);
  if (!scoreMatch) return null;

  const prefix = cleanValue(scoreMatch[1]);
  const scores = parseScores(scoreMatch.slice(2));
  if (!scores) return null;

  const groupStart = prefix.match(/^(\d+\.\s+.+?\([^)]+\))\s+(Total:\s*\d+(?:\s+Points)?)/i);
  if (groupStart) return { Group: groupStart[1], Songs: groupStart[2], ...scores };

  const detailsWithSong = prefix.match(/^(.*?(?:\(\d+\)|OnStage:\s*\d+))\s+(.+)$/i);
  if (detailsWithSong) {
    return { Group: detailsWithSong[1], Songs: detailsWithSong[2], ...scores };
  }

  return { Group: "", Songs: prefix, ...scores };
}

function rowsToGroups(rows, warnings) {
  // Convert row-oriented CSV records into the same canonical group object that
  // the pasted-PDF parser produces.
  const groups = [];
  let currentGroup = null;
  let currentRound = "Finals";
  let details = [];

  for (const row of rows) {
    const groupText = cleanValue(row.Group);
    const songText = cleanValue(row.Songs);

    if (/^\d+\./.test(groupText)) {
      if (currentGroup) {
        processGroupDetails(details, currentGroup);
        groups.push(currentGroup);
      }

      details = [];
      currentRound = "Finals";
      currentGroup = createGroup(groupText, extractScores(row));
    } else if (currentGroup && groupText) {
      details.push(groupText);
    }

    if (!currentGroup || !songText) continue;

    const totalMatch = songText.match(/Total:\s*(\d+)/i);
    if (totalMatch) {
      currentGroup.combined_total_scores.Points = Number(totalMatch[1]);
      currentGroup.rounds[currentRound].scores.Points = Number(totalMatch[1]);
      continue;
    }

    const roundName = ROUND_NAMES.find((name) => songText.startsWith(`${name}:`));
    if (roundName) {
      currentRound = roundName;
      currentGroup.rounds[currentRound] ||= { scores: {}, songs: [] };
      currentGroup.rounds[currentRound].scores = extractScores(row);
      continue;
    }

    currentGroup.rounds[currentRound] ||= { scores: currentGroup.combined_total_scores, songs: [] };
    currentGroup.rounds[currentRound].songs.push({ title: songText, scores: extractScores(row) });
  }

  if (currentGroup) {
    processGroupDetails(details, currentGroup);
    groups.push(currentGroup);
  }

  for (const group of groups) {
    const title = group.group_details.group;
    const songCount = Object.values(group.rounds).reduce((count, round) => count + round.songs.length, 0);
    if (songCount === 0) warnings.push(`Parsed ${title}, but did not find any song rows for it.`);
  }

  return groups;
}

function createGroup(groupText, scores) {
  const match = groupText.match(/^(\d+)\.\s*(.*?)(?:\s+\(([^)]+)\))?$/);
  const placement = match ? Number(match[1]) : null;
  const group = match ? cleanValue(match[2]) : groupText;
  const district = match ? cleanValue(match[3] || "") : "";

  return {
    group_details: { placement, group, district },
    combined_total_scores: { ...scores },
    rounds: {
      Finals: { scores: { ...scores }, songs: [] }
    }
  };
}

function processGroupDetails(detailsList, group) {
  const details = cleanValue(detailsList.join(" "));
  if (!details) return;

  if (/Dir\(s\):/i.test(details)) {
    const representing = details.match(/^(.*?)(?:\s+\(\d+\))?\s+Dir\(s\):/i);
    const directors = details.match(/Dir\(s\):\s*(.*?)(?:;\s*OnStage:|$)/i);
    const onStage = details.match(/OnStage:\s*(\d+)/i);

    if (representing) group.group_details.representing = cleanValue(representing[1]);
    if (directors) group.group_details.directors = cleanValue(directors[1]);
    if (onStage) group.group_details.on_stage = Number(onStage[1]);
  } else {
    const district = details.match(/^(.*?)(?:\s+\(\d+\))/);
    const members = details.match(/\)\s*(.+)$/);

    if (district) group.group_details.district = cleanValue(district[1]);
    if (members) group.group_details.members = cleanValue(members[1].replace(/\bnan\b/g, ""));
  }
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

function extractScores(row) {
  return Object.fromEntries(SCORE_KEYS.map((key) => [key, Number(row[key] || 0)]));
}

function parseScores(values) {
  if (values.length !== 4 || values.some((value) => value === "" || Number.isNaN(Number(value)))) return null;
  return Object.fromEntries(SCORE_KEYS.map((key, index) => [key, Number(values[index])]));
}

function hasScoreTail(line) {
  return /\s-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?$/.test(line);
}

function isNonTableLine(line) {
  return /^(Group\s+Songs\s+MUS|Official Scoring Summary|Official Panel|Awards|Footnotes|Draw|Published by|Page \d+)/i.test(line);
}

function isTableArtifactLine(line) {
  return /^(Group\s+Songs\s+MUS|Official Scoring Summary|Official Panel|PC:|ADM:|MUS:|PER:|SNG:|Published by|-- \d+ of \d+ --)$/i.test(line);
}

function isScoreLine(line) {
  return /^-?\d+(?:\.\d+)?$/.test(line);
}

function isSongLine(line) {
  return !isScoreLine(line) && !/^Total:\s*\d+/i.test(line);
}

function numberFromLine(line) {
  const match = String(line).match(/\d+/);
  return match ? Number(match[0]) : undefined;
}

function stripAwardNumbers(value) {
  return cleanValue(value.replace(/\s+\([\d,\s]+\)$/, ""));
}

function cleanValue(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}
