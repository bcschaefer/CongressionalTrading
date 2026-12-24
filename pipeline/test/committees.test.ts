import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { REPO_ROOT } from '@ct/database';
import { parse } from 'csv-parse/sync';
import { describe, expect, test } from 'vitest';
import { lastOfEachDay, parseSeats } from '../src/sources/committee-history.ts';
import { extendService, type Service } from '../src/stages/committees.ts';

describe('reading the public committee list', () => {
  test('full committees are read, subcommittees are not', () => {
    const yaml = `SSAF:\n- name: Ada Example\n  party: majority\n  bioguide: A000001\nSSAF13:\n- name: Bo Sample\n  bioguide: B000002\n'HSAS':\n- bioguide: 'B000002'\n  name: Bo Sample\n`;
    expect([...parseSeats(yaml)]).toEqual(['SSAF/A000001', 'HSAS/B000002']);
  });
  test('only the last version of a day counts', () => {
    expect(lastOfEachDay([{ sha: 'a', listedOn: '2013-03-20' }, { sha: 'b', listedOn: '2013-03-20' }, { sha: 'c', listedOn: '2013-04-22' }]).map((version) => version.sha)).toEqual(['b', 'c']);
  });
});

describe('who served when', () => {
  const follow = (lists: [string, string[]][]) => {
    const rows: Service[] = [];
    let previous: string | null = null;
    for (const [day, people] of lists) {
      extendService(rows, new Set(people.map((id) => `HSAS/${id}`)), day, previous);
      previous = day;
    }
    return rows.map((row) => [row.bioguide_id, row.first_seen, row.last_seen]);
  };
  test('a change between two lists is never dated too generously', () => {
    expect(follow([['2018-03-01', ['A000001']], ['2018-06-01', ['A000001', 'B000002']], ['2018-09-01', ['B000002']]])).toEqual([
      ['A000001', '2018-03-01', '2018-06-01'], ['B000002', '2018-06-01', '2018-09-01']]);
  });
  test('someone who leaves and returns has two stretches', () => {
    expect(follow([['2018-03-01', ['A000001']], ['2018-06-01', ['B000002']], ['2018-09-01', ['A000001', 'B000002']]])).toEqual([
      ['A000001', '2018-03-01', '2018-03-01'], ['B000002', '2018-06-01', '2018-09-01'], ['A000001', '2018-09-01', '2018-09-01']]);
  });
  test('an old list left up after a Congress ended does not extend anyone', () => {
    expect(follow([['2018-12-20', ['A000001', 'B000002']], ['2019-01-28', ['A000001', 'B000002']], ['2019-02-11', ['B000002']]])).toEqual([
      ['A000001', '2018-12-20', '2019-01-03'], ['B000002', '2018-12-20', '2019-02-11']]);
  });
});

test('the curated lists fit together', async () => {
  const load = async (file: string) => parse(await readFile(path.join(REPO_ROOT, 'pipeline/data', file), 'utf8'), { columns: true }) as Record<string, string>[];
  const [industries, companies, committees] = await Promise.all(['industries.csv', 'companies.csv', 'committees.csv'].map(load));
  const known = new Set(industries!.map((row) => row.industry));
  expect(new Set(companies!.map((row) => row.ticker)).size).toBe(companies!.length);
  for (const row of companies!) {
    expect(known, row.ticker).toContain(row.industry);
    expect(row.name_match!.length, row.ticker).toBeGreaterThan(1);
    expect(() => new RegExp(row.name_match!, 'i'), row.ticker).not.toThrow();
    expect(row.since, row.ticker).toMatch(/^(\d{4}-\d\d-\d\d)?$/);
  }
  // Each industry needs both sides, or it would silently match nothing.
  for (const industry of known) {
    expect(companies!.some((row) => row.industry === industry), industry).toBe(true);
    expect(committees!.some((row) => row.industry === industry && row.rule_text && row.source_url!.startsWith('https://')), industry).toBe(true);
  }
});
