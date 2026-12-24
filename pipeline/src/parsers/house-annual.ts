import { clean, normalizeTicker, parseOwner, parseRange, tidyCase } from '../lib/values.ts';
import { fromName, houseCategory } from './categories.ts';
import { joinWords, readLines, wordsBetween, type Line } from './pdf.ts';
import type { Holding, Parsed } from './types.ts';

type Section = { kind: 'asset'; name: number; owner: number; value: number; end: number } | { kind: 'liability'; owner: number; name: number; date: number; type: number; value: number; end: number };

const at = (line: Line, pattern: RegExp) => line.words.find((word) => pattern.test(word.text))?.x;

// Before 2023 "Owner" and the heading after it are one string, 39pt apart.
const OWNER_WIDTH = 39;
const afterOwner = (line: Line, pattern: RegExp) => {
  const x = at(line, pattern);
  return x === undefined ? undefined : x + OWNER_WIDTH;
};

function readHeader(line: Line): Section | null {
  const owner = at(line, /^owner/i);
  const value = at(line, /^value of asset/i) ?? afterOwner(line, /^owner value of asset/i);
  if (owner !== undefined && value !== undefined) {
    return { kind: 'asset', name: at(line, /^asset/i) ?? 0, owner, value, end: at(line, /^income/i) ?? value + 82 };
  }
  const creditor = at(line, /^creditor/i) ?? afterOwner(line, /^owner creditor/i);
  const amount = at(line, /^amount of/i) ?? at(line, /^amount/i);
  if (owner !== undefined && creditor !== undefined && amount !== undefined) {
    return { kind: 'liability', owner, name: creditor, date: at(line, /^date/i) ?? amount, type: at(line, /^type$/i) ?? amount, value: amount, end: amount + 120 };
  }
  return null;
}

// "Schedule A: ..." headings. Newer PDFs keep only initials: "S\0\0\0 A: A\0\0".
const isSectionHeading = (line: Line) => line.words[0]!.x < 30 && /^s[a-z\0]*\s*[a-j]\s*:/i.test(line.raw.trim());
const isDetailLine = (line: Line) => /^\s*[A-Z]\0+\s*:/.test(line.raw) || /^(description|location|comments?)\s*:/i.test(line.text);
const VALUE = /^(\$|none\b|over\b|undetermined|spouse\/dc|unknown)/i;

/** Parses Schedule A (assets) and Schedule D (liabilities) of a House annual report. */
export async function parseHouseAnnual(pdf: Uint8Array): Promise<Parsed<Holding>> {
  type Draft = { section: Section; name: string[]; owner: string; value: string; type: string; closed: boolean };
  const drafts: Draft[] = [];
  let section: Section | null = null;
  let headerY = 0;

  for (const line of await readLines(pdf)) {
    const header = readHeader(line);
    if (header) {
      section = header;
      headerY = line.y;
      continue;
    }
    if (isSectionHeading(line) || /^\* ?(for the complete|asset class)/i.test(line.text)) {
      section = null;
      continue;
    }
    if (!section || /^filing id #/i.test(line.text)) continue;
    if (line.y - headerY < 26 && /^(\$1,000\?|liability|incurred)/i.test(line.text)) continue;

    const nameEnd = section.kind === 'asset' ? section.owner : section.date;
    const name = joinWords(wordsBetween(line, section.name - 6, nameEnd - 4));
    const value = joinWords(wordsBetween(line, section.value - 5, section.end - 5));
    const draft = drafts.at(-1);
    const continuesValue = draft && !draft.closed && (/[-–]$/.test(draft.value) || /over$/i.test(draft.value)) && /^\$/.test(value);

    if (VALUE.test(value) && !continuesValue) {
      const owner = joinWords(
        section.kind === 'asset' ? wordsBetween(line, section.owner - 4, section.value - 5) : wordsBetween(line, section.owner - 4, section.name - 6)
      );
      const type = section.kind === 'liability' ? joinWords(wordsBetween(line, section.type - 4, section.value - 5)) : '';
      drafts.push({ section, name: [name], owner, value, type, closed: false });
      continue;
    }
    if (!draft || draft.section.kind !== section.kind) continue;
    if (continuesValue) draft.value += ` ${value}`;
    if (isDetailLine(line)) draft.closed = true;
    else if (!draft.closed && name) draft.name.push(name);
  }

  const rows: Holding[] = [];
  const problems: string[] = [];
  for (const draft of drafts) {
    const fullName = tidyCase(clean(draft.name.join(' ').replace(/⇒/g, ' > ')));
    if (/^(undetermined|unknown)/i.test(draft.value)) continue;
    const value = parseRange(draft.value);
    if (!value || !fullName) {
      problems.push(`${fullName.slice(0, 60)} | ${draft.value}`);
      continue;
    }
    if (draft.section.kind === 'liability') {
      rows.push({ kind: 'liability', name: fullName, assetType: draft.type || null, category: 'Liability', owner: parseOwner(draft.owner), ticker: null, valueMin: value.min, valueMax: value.max });
      continue;
    }
    const code = [...fullName.matchAll(/\[([A-Za-z0-9]{2})\]/g)].at(-1)?.[1]?.toUpperCase() ?? null;
    const guess = code ? null : fromName(fullName);
    const symbol = guess ? guess.symbol : code && ['ST', 'EF', 'MF', 'OP', 'RE'].includes(code) ? fullName.match(/\(([A-Z][A-Z0-9.\-]{0,7})\)\s*\[/)?.[1] ?? null : null;
    rows.push({
      kind: 'asset', name: clean(fullName.replace(/\[[A-Za-z0-9]{2}\]/g, ' ')), assetType: code, category: guess?.category ?? houseCategory(code),
      owner: parseOwner(draft.owner), ticker: normalizeTicker(symbol), valueMin: value.min, valueMax: value.max,
    });
  }
  return { rows, problems };
}
