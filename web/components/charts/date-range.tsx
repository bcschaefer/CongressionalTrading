'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { daysBefore, formatDate, monthsBefore } from '@/lib/format';
import { Segmented } from './frame';

const PRESETS = { '1m': 1, '6m': 6, ytd: 0, '1y': 12, '3y': 36, '5y': 60 };
type Preset = keyof typeof PRESETS | 'all';
const LABELS: Record<Preset, string> = { '1m': '1M', '6m': '6M', ytd: 'YTD', '1y': '1Y', '3y': '3Y', '5y': '5Y', all: 'All' };
export type DateRange = { from: string; to: string; preset: Preset | null };

const isDay = (value: string | null): value is string => Boolean(value && /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value)));
/** A week is the shortest range with something to see. */
const fits = (from: string | null, to: string | null, first: string, today: string) => isDay(from) && isDay(to) && from >= first && to <= today && from <= daysBefore(to, 6);
const startOf = (preset: keyof typeof PRESETS, today: string) => (preset === 'ytd' ? `${today.slice(0, 4)}-01-01` : monthsBefore(today, PRESETS[preset]));

/** Reads ?range=1y or ?from=…&to=… and falls back to everything. */
export function readRange(query: { get: (name: string) => string | null }, first: string, today: string): DateRange {
  const [from, to, range] = [query.get('from'), query.get('to'), query.get('range')];
  if (fits(from, to, first, today)) return { from: from!, to: to!, preset: null };
  if (range && Object.hasOwn(PRESETS, range)) {
    const preset = range as keyof typeof PRESETS;
    if (fits(startOf(preset, today), today, first, today)) return { from: startOf(preset, today), to: today, preset };
  }
  return { from: first, to: today, preset: 'all' };
}

/** The range lives in the address, so it can be shared and is still there after going back. */
export function useDateRange(first: string, today: string) {
  const path = usePathname();
  const range = readRange(useSearchParams(), first, today);
  const show = (query: Record<string, string>) => window.history.replaceState(null, '', `${path}${Object.keys(query).length ? `?${new URLSearchParams(query)}` : ''}`);
  return { range, show };
}

export function DateRangePicker({ range, first, today, show }: { range: DateRange; first: string; today: string; show: (query: Record<string, string>) => void }) {
  // What is being typed. A half-typed date must not redraw the chart.
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const { from, to } = draft ?? range;
  const type = (change: { from?: string; to?: string }) => {
    const next = { from, to, ...change };
    setDraft(next);
    if (fits(next.from, next.to, first, today)) {
      show(next);
      setDraft(null);
    }
  };
  const presets = (Object.keys(PRESETS) as (keyof typeof PRESETS)[]).filter((preset) => fits(startOf(preset, today), today, first, today));
  return (
    <div className="dates">
      <Segmented<Preset | ''>
        label="Dates"
        value={draft ? '' : (range.preset ?? '')}
        options={[...presets, 'all' as const].map((value) => ({ value, label: LABELS[value] }))}
        onChange={(preset) => {
          setDraft(null);
          show(preset === 'all' ? {} : { range: preset });
        }}
      />
      <label>From <input type="date" value={from} min={first} max={daysBefore(to || today, 6)} onChange={(event) => type({ from: event.target.value })} /></label>
      <label>To <input type="date" value={to} min={first} max={today} onChange={(event) => type({ to: event.target.value })} /></label>
      {draft && <p role="status">Choose dates at least a week apart, from {formatDate(first)} to {formatDate(today)}.</p>}
    </div>
  );
}
