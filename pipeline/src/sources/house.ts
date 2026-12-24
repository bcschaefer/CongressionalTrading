import { XMLParser } from 'fast-xml-parser';
import { unzipSync } from 'fflate';
import { request } from '../lib/http.ts';
import { clean, parseDate } from '../lib/values.ts';
import type { DiscoveredFiling } from './types.ts';

const BASE = 'https://disclosures-clerk.house.gov/public_disc';

// Filing types in the Clerk's index. Extensions, candidates and blind-trust
// notices carry no holdings or trades of sitting members, so they are skipped.
const SUBTYPES: Record<string, DiscoveredFiling['subtype']> = { P: 'original', O: 'original', A: 'amendment', H: 'new_filer', T: 'termination' };

type Entry = Record<'Last' | 'First' | 'FilingType' | 'StateDst' | 'Year' | 'FilingDate' | 'DocID', string>;

/** Lists every relevant filing in one of the Clerk's yearly archives. */
export async function listHouseFilings(year: number): Promise<DiscoveredFiling[]> {
  const response = await request(`${BASE}/financial-pdfs/${year}FD.zip`);
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const xmlName = Object.keys(files).find((name) => name.toLowerCase().endsWith('.xml'));
  if (!xmlName) throw new Error(`The ${year} House archive contains no XML index`);
  const xml = new TextDecoder().decode(files[xmlName]);
  const parsed = new XMLParser({ parseTagValue: false, isArray: (name) => name === 'Member' }).parse(xml);
  const entries = (parsed?.FinancialDisclosure?.Member ?? []) as Entry[];
  if (!entries.length) throw new Error(`The ${year} House index is empty or its format changed`);

  return entries.flatMap((entry) => {
    const subtype = SUBTYPES[clean(entry.FilingType)];
    const docId = clean(entry.DocID);
    if (!subtype || !docId) return [];
    const kind = clean(entry.FilingType) === 'P' ? 'ptr' : 'annual';
    return [{
      id: `house:${docId}`,
      chamber: 'house' as const,
      docId,
      kind: kind as 'ptr' | 'annual',
      subtype,
      title: null,
      coversYear: kind === 'annual' ? year : null,
      reportDate: null,
      amendmentNumber: subtype === 'amendment' ? 1 : 0,
      filedOn: parseDate(clean(entry.FilingDate)),
      filerFirst: clean(entry.First),
      filerLast: clean(entry.Last),
      filerSeat: clean(entry.StateDst) || null,
      // Eight-digit documents are e-filed. Shorter ones are scans of paper forms.
      format: docId.length >= 8 ? ('electronic' as const) : ('scanned' as const),
      sourceUrl: `${BASE}/${kind === 'ptr' ? 'ptr-pdfs' : 'financial-pdfs'}/${year}/${docId}.pdf`,
    }];
  });
}

export async function downloadHousePdf(url: string): Promise<Uint8Array> {
  const response = await request(url);
  const data = new Uint8Array(await response.arrayBuffer());
  if (new TextDecoder().decode(data.subarray(0, 5)) !== '%PDF-') throw new Error('The House returned something other than a PDF');
  return data;
}
