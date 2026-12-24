import { expect, test } from 'vitest';
import { ResponseCache } from '../src/cache.ts';

function setup() {
  const state = { version: '1', up: true, time: 0, checks: 0, builds: 0 };
  const cache = new ResponseCache(async () => {
    state.checks += 1;
    if (!state.up) throw new Error('database down');
    return state.version;
  }, { maxEntries: 2, recheckMs: 60_000, now: () => state.time });
  const get = (key: string) => cache.get(key, async () => {
    state.builds += 1;
    if (!state.up) throw new Error('database down');
    return { value: `${key} v${state.version}`, status: 200 as const };
  });
  return { state, get };
}

test('a thousand visits cost two queries', async () => {
  const { state, get } = setup();
  for (let visit = 0; visit < 1000; visit += 1) await get('home');
  expect([state.checks, state.builds]).toEqual([1, 1]);
});

test('simultaneous first visits share one query', async () => {
  const { state, get } = setup();
  await Promise.all(Array.from({ length: 50 }, () => get('home')));
  expect(state.builds).toBe(1);
});

test('new data replaces the answer after the next check', async () => {
  const { state, get } = setup();
  await get('home');
  state.version = '2';
  state.time = 61_000;
  expect(await get('home')).toMatchObject({ body: '"home v2"', state: 'miss' });
});

test('when the database goes down, the last answer is served', async () => {
  const { state, get } = setup();
  await get('home');
  state.up = false;
  state.time = 10 * 86_400_000;
  expect(await get('home')).toMatchObject({ body: '"home v1"', state: 'stale' });
  await expect(get('never seen')).rejects.toThrow('database down');
});

test('memory use is bounded, and the least recently used answer goes first', async () => {
  const { state, get } = setup();
  await get('a');
  await get('b');
  await get('a');
  await get('c');
  state.builds = 0;
  await get('a');
  expect(state.builds).toBe(0);
  await get('b');
  expect(state.builds).toBe(1);
});
