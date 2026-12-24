'use client';

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';

/** Charts are drawn at the size of their container, so text is never scaled. */
export function useWidth(initial = 760): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  // Measured before the first paint, so a phone never sees the wide version.
  useLayoutEffect(() => {
    if (ref.current?.clientWidth) setWidth(ref.current.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWidth(Math.round(entry.contentRect.width));
    });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/**
 * One selected position, by pointer, touch or arrow keys, always the nearest one.
 * A click or Enter opens the trades behind it. On a touch screen the first tap
 * only selects, so that the numbers can be read before the page changes.
 */
export function useCursor(length: number, nearest: (x: number) => number, open?: (index: number) => void) {
  const [index, setIndex] = useState<number | null>(null);
  const press = useRef<{ touch: boolean; before: number | null }>({ touch: false, before: null });
  const active = index !== null && index < length ? index : null;
  const at = (event: MouseEvent<SVGSVGElement>) => (length ? nearest(event.clientX - event.currentTarget.getBoundingClientRect().left) : null);
  return {
    active,
    handlers: {
      tabIndex: 0,
      style: open && active !== null ? { cursor: 'pointer' } : undefined,
      onPointerDown: (event: PointerEvent<SVGSVGElement>) => {
        press.current = { touch: event.pointerType !== 'mouse', before: active };
        setIndex(at(event));
      },
      onPointerMove: (event: PointerEvent<SVGSVGElement>) => setIndex(at(event)),
      onPointerLeave: (event: PointerEvent<SVGSVGElement>) => event.pointerType === 'mouse' && setIndex(null),
      onClick: (event: MouseEvent<SVGSVGElement>) => {
        const here = at(event);
        if (open && here !== null && (!press.current.touch || press.current.before === here)) open(here);
      },
      onBlur: () => setIndex(null),
      onFocus: (event: { currentTarget: SVGSVGElement }) => event.currentTarget.matches(':focus-visible') && setIndex((current) => current ?? length - 1),
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key === 'Escape') setIndex(null);
        if (event.key === 'Enter' && active !== null) open?.(active);
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!step) return;
        event.preventDefault();
        setIndex((current) => Math.max(0, Math.min(length - 1, (current ?? length) + step)));
      },
    },
  };
}

export function Tooltip({ x, y = 0, width, title, rows, hint }: { x: number; y?: number; width: number; title: string; rows: { value: string; label: string; tone?: string }[]; hint?: string }) {
  const onLeft = x > width / 2;
  return (
    <div className="tooltip" role="status" style={{ top: y, ...(onLeft ? { right: width - x + 14 } : { left: x + 14 }) }}>
      <p>{title}</p>
      {rows.map((row) => (
        <div key={row.label}>
          {row.tone && <i className={`swatch ${row.tone}`} />}
          <strong>{row.value}</strong>
          <span>{row.label}</span>
        </div>
      ))}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export type TableData = { columns: string[]; rows: (string | number)[][] };

/** Title, controls, legend, chart, and the same numbers as a table. */
export function Figure({ title, note, legend, controls, table, children }: { title: string; note?: ReactNode; legend?: { label: string; tone: string }[]; controls?: ReactNode; table?: TableData; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <figure className="figure">
      <figcaption>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </figcaption>
      {(legend || controls) && (
        <div className="bar">
          {legend && <ul className="legend">{legend.map((item) => <li key={item.label}><i className={`swatch ${item.tone}`} />{item.label}</li>)}</ul>}
          {controls}
        </div>
      )}
      {children}
      {table && (
        <details className="as-table" onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary>Show the numbers</summary>
          {open && (
            <div className="scroll">
              <table>
                <thead>
                  <tr>{table.columns.map((column, position) => <th key={column} scope="col" className={position ? 'number' : undefined}>{column}</th>)}</tr>
                </thead>
                <tbody>
                  {table.rows.map((row, index) => (
                    <tr key={index}>{row.map((cell, position) => <td key={position} className={position ? 'number' : undefined}>{cell}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </details>
      )}
    </figure>
  );
}
