'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { SearchResults } from '@ct/api/contract';
import { plural, seat } from '@/lib/format';

export function Search() {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; results: SearchResults | null } | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const term = query.trim();

  useEffect(() => {
    if (term.length < 2) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: abort.signal });
        setFound({ query: term, results: response.ok ? await response.json() : null });
      } catch {
        if (!abort.signal.aborted) setFound({ query: term, results: null });
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [term]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const results = found?.results;
  const showing = open && term.length >= 2 && found !== null;
  return (
    <div className="search" ref={box} onBlur={(event) => !box.current?.contains(event.relatedTarget) && setOpen(false)} onKeyDown={(event) => {
      if (event.key === 'Escape') setOpen(false);
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const stops = [...box.current!.querySelectorAll<HTMLElement>('input, a')];
      stops[(stops.indexOf(document.activeElement as HTMLElement) + step + stops.length) % stops.length]?.focus();
    }}>
      <input type="search" value={query} placeholder="Search a member or stock" aria-label="Search a member or stock" autoComplete="off" onFocus={() => setOpen(true)} onChange={(event) => { setQuery(event.target.value); setOpen(true); }} />
      {showing && (
        <div className="results">
          {!results && <p>Search is not available right now.</p>}
          {results && !results.members.length && !results.stocks.length && <p>Nothing found for &ldquo;{found.query}&rdquo;.</p>}
          {results && results.members.length > 0 && <h3>Members</h3>}
          {results?.members.map((member) => <Link key={member.id} href={`/members/${member.id}`} onClick={close}>{member.name}<small>{seat(member)}</small></Link>)}
          {results && results.stocks.length > 0 && <h3>Stocks</h3>}
          {results?.stocks.map((stock) => <Link key={stock.ticker} href={`/stocks/${stock.ticker}`} onClick={close}><span><b>{stock.ticker}</b> {stock.name}</span><small>{plural(stock.trades, 'trade')}</small></Link>)}
        </div>
      )}
    </div>
  );
}
