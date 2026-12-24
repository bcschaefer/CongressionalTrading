import { parse } from 'node-html-parser';
import { HttpError, request, sleep } from '../lib/http.ts';
import { clean, parseDate } from '../lib/values.ts';
import type { DiscoveredFiling } from './types.ts';

const BASE = 'https://efdsearch.senate.gov';
const HOME = `${BASE}/search/home/`;
const PAGE_SIZE = 100;
// At most two requests a second. Loading faster got this pipeline refused.
const PAUSE_MS = 500;

// Codes used by the search form. Former senators (5) matter: once someone
// leaves office their reports move there and vanish from the "Senator" list.
const FILER_TYPES = { senator: 1, formerSenator: 5 } as const;
const REPORT_TYPES = { annual: 7, ptr: 11 } as const;

export class SenateTermsNotAccepted extends Error {
  constructor() {
    super(`The Senate requires you to accept its terms of use. Read them at ${HOME} and, if you agree, set SENATE_EFD_TERMS_ACCEPTED=yes in .env`);
  }
}

/** The Senate's security system turned us away. The only right answer is to stop and come back later. */
export class SenateRefused extends Error {
  constructor() {
    super('The Senate site is refusing requests from this network (HTTP 403). Nothing is lost. Wait at least a day, then run "pnpm data sync" once: it continues where this stopped');
  }
}

/** The Senate still lists the report but no longer shows it. */
export class ReportWithdrawn extends Error {}

/** A logged-in-style session with the Senate's eFD search site. */
export class SenateSession {
  private cookies = new Map<string, string>();
  private opening: Promise<void> | null = null;
  private turn: Promise<unknown> = Promise.resolve();
  private refused: SenateRefused | null = null;

  constructor() {
    if (process.env.SENATE_EFD_TERMS_ACCEPTED !== 'yes') throw new SenateTermsNotAccepted();
  }

  private remember(response: Response) {
    for (const header of response.headers.getSetCookie()) {
      const [pair = ''] = header.split(';');
      const split = pair.indexOf('=');
      if (split > 0) this.cookies.set(pair.slice(0, split), pair.slice(split + 1));
    }
  }

  private get headers() {
    return { cookie: [...this.cookies].map(([key, value]) => `${key}=${value}`).join('; '), referer: `${BASE}/search/` };
  }

  /** Spaces requests out, and sends nothing more once the site has refused one. */
  private async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const mine = this.turn;
    this.turn = mine.then(() => sleep(PAUSE_MS));
    await mine;
    if (this.refused) throw this.refused;
    try {
      return await request(url, { ...init, retries: 2 });
    } catch (error) {
      if (error instanceof HttpError && error.status === 403) throw (this.refused ??= new SenateRefused());
      throw error;
    }
  }

  /** Accepts the terms and stores the session cookie. Concurrent callers share one attempt. */
  private open(): Promise<void> {
    this.opening ??= (async () => {
      this.cookies.clear();
      const home = await this.fetch(HOME);
      this.remember(home);
      const token = parse(await home.text()).querySelector('input[name=csrfmiddlewaretoken]')?.getAttribute('value');
      if (!token) throw new Error('The Senate terms page changed: no CSRF token found');
      const agreed = await this.fetch(HOME, {
        method: 'POST',
        redirect: 'manual',
        headers: { ...this.headers, referer: HOME, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ prohibition_agreement: '1', csrfmiddlewaretoken: token }).toString(),
      });
      this.remember(agreed);
      if (!this.cookies.has('sessionid')) throw new Error('The Senate site did not start a session');
    })().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async withSession<T>(work: () => Promise<T | null>): Promise<T> {
    if (!this.cookies.has('sessionid')) await this.open();
    const first = await work();
    if (first !== null) return first;
    // null means the session expired and we were sent back to the terms page.
    await this.open();
    const second = await work();
    if (second === null) throw new Error('The Senate site keeps ending our session');
    return second;
  }

  async getReport(url: string): Promise<string> {
    return this.withSession(async () => {
      const response = await this.fetch(url, { headers: this.headers });
      const html = await response.text();
      if (html.includes('name="prohibition_agreement"')) return null;
      // Six years after a senator leaves, links to their reports lead to the search page.
      if (new URL(response.url).pathname === '/search/') throw new ReportWithdrawn('The Senate no longer publishes this report');
      // Checked here so that an error page can never enter the archive.
      if (!/periodic transaction report|part 3\. assets/i.test(html)) throw new Error('The Senate sent an unexpected page');
      return html;
    });
  }

  private async searchPage(filerType: number, reportType: number, from: string, start: number) {
    return this.withSession(async () => {
      const [year, month, day] = from.split('-');
      const response = await this.fetch(`${BASE}/search/report/data/`, {
        method: 'POST',
        headers: {
          ...this.headers,
          'x-csrftoken': this.cookies.get('csrftoken') ?? '',
          'x-requested-with': 'XMLHttpRequest',
          'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
        },
        body: new URLSearchParams({
          draw: '1', start: String(start), length: String(PAGE_SIZE),
          'order[0][column]': '4', 'order[0][dir]': 'asc',
          report_types: `[${reportType}]`, filer_types: `[${filerType}]`,
          submitted_start_date: `${month}/${day}/${year} 00:00:00`, submitted_end_date: '',
          candidate_state: '', senator_state: '', office_id: '', first_name: '', last_name: '',
        }).toString(),
      });
      if (!(response.headers.get('content-type') ?? '').includes('json')) return null;
      return (await response.json()) as { recordsFiltered: number; data: string[][] };
    });
  }

  /** Lists every annual report and trade report filed on or after `from`. */
  async listFilings(from: string): Promise<DiscoveredFiling[]> {
    const found = new Map<string, DiscoveredFiling>();
    for (const filerType of Object.values(FILER_TYPES)) {
      for (const [kind, reportType] of Object.entries(REPORT_TYPES)) {
        let read = 0;
        let total = Infinity;
        while (read < total) {
          const page = await this.searchPage(filerType, reportType, from, read);
          total = page.recordsFiltered;
          if (!page.data.length) break;
          read += page.data.length;
          for (const row of page.data) {
            const filing = readRow(row, kind as 'ptr' | 'annual');
            if (filing) found.set(filing.id, filing);
          }
        }
        if (read < total) throw new Error(`The Senate listed ${total} ${kind} reports but returned only ${read}`);
      }
    }
    return [...found.values()];
  }
}

export function readRow(row: string[], kind: 'ptr' | 'annual'): DiscoveredFiling | null {
  const [first = '', last = '', , link = '', filed = ''] = row;
  const path = link.match(/href="(\/search\/view\/(ptr|annual|paper)\/([0-9a-f-]{36})\/)"/i);
  if (!path) return null;
  const title = clean(parse(link).textContent);
  const reportDate = parseDate(title.match(/\d{1,2}\/\d{1,2}\/\d{4}/)?.[0] ?? '');
  const amendment = Number(title.match(/amendment\s*(\d+)/i)?.[1] ?? 0);
  const filedOn = parseDate(clean(filed));
  // "Annual Report for CY 2025". New-filer and termination reports give a date.
  const statedYear = title.match(/\bCY\s*(\d{4})/i)?.[1];
  const coversYear = kind === 'ptr' ? null : statedYear ? Number(statedYear) : Number((reportDate ?? filedOn ?? '').slice(0, 4)) || null;
  return {
    id: `senate:${path[3]!.toLowerCase()}`,
    chamber: 'senate',
    docId: path[3]!.toLowerCase(),
    kind,
    subtype: amendment || /amendment/i.test(title) ? 'amendment' : /new filer/i.test(title) ? 'new_filer' : /termination/i.test(title) ? 'termination' : 'original',
    title,
    coversYear,
    reportDate,
    amendmentNumber: amendment || (/amendment/i.test(title) ? 1 : 0),
    filedOn,
    filerFirst: clean(first),
    filerLast: clean(last),
    filerSeat: null,
    format: path[2]!.toLowerCase() === 'paper' ? 'scanned' : 'electronic',
    sourceUrl: `${BASE}${path[1]}`,
  };
}
