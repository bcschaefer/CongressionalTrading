import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export type Word = { x: number; width: number; text: string; raw: string; font: string };
/** One visual line of text. `y` grows downwards and continues across pages. */
export type Line = { y: number; page: number; words: Word[]; text: string; raw: string };

const PAGE_GAP = 10_000;

/**
 * Reads a PDF as positioned lines instead of one long string. The forms are
 * tables, so knowing which column a word sits in removes nearly all guesswork.
 */
export async function readLines(data: Uint8Array): Promise<Line[]> {
  // pdf.js takes ownership of the buffer it is given, so hand it a copy.
  const task = getDocument({ data: data.slice(), verbosity: 0 });
  const document = await task.promise;
  try {
    const lines: Line[] = [];
    for (let page = 1; page <= document.numPages; page += 1) {
      const { items } = await (await document.getPage(page)).getTextContent();
      const words = items.flatMap((item) => {
        if (!('str' in item) || !item.str.trim()) return [];
        const [x, y] = [item.transform[4] as number, item.transform[5] as number];
        const text = item.str.replace(/[\0\s]+/g, ' ').trim();
        return text ? [{ x, y: page * PAGE_GAP - y, width: item.width, text, raw: item.str, font: item.fontName }] : [];
      });
      words.sort((a, b) => a.y - b.y || a.x - b.x);
      const pageLines: Line[] = [];
      for (const word of words) {
        let line = pageLines.at(-1);
        if (!line || word.y - line.y > 3) {
          line = { y: word.y, page, words: [], text: '', raw: '' };
          pageLines.push(line);
        }
        line.words.push(word);
      }
      for (const line of pageLines) {
        line.words.sort((a, b) => a.x - b.x);
        line.text = joinWords(line.words);
        line.raw = line.words.map((word) => word.raw).join('');
      }
      lines.push(...pageLines);
    }
    return lines;
  } finally {
    await task.destroy();
  }
}

/** Joins words, adding a space only where the page shows one. */
export function joinWords(words: Word[]): string {
  let text = '';
  let end = 0;
  for (const word of words) {
    if (text) text += word.x - end > 1.2 ? ' ' : '';
    text += word.text;
    end = word.x + word.width;
  }
  return text.replace(/\s+/g, ' ').trim();
}

export const wordsBetween = (line: Line, from: number, to: number) =>
  line.words.filter((word) => word.x >= from && word.x < to);
