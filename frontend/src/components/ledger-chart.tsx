import { useEffect, useMemo, useRef, useState } from 'react';
import { createChart, LineStyle, type IChartApi, type ISeriesApi, type Time, type UTCTimestamp } from 'lightweight-charts';
import { isCourtCost, type LedgerEntry } from '../lib/court';
import { hbarText } from '../lib/format';

// Cumulative revenue vs cumulative cost from the HCS ledger entries (one axis, both HBAR), with the margin as
// a faint accent area. Colours: revenue = accent (solid), cost = text-3 (dashed; text-2 failed the
// normal-vision separation check against the accent), margin = 10% accent fill.
const ACCENT = '#3FD6B0';
const COST = '#828A99';
const GRID = 'rgba(37, 42, 51, 0.9)';

type Point = { time: UTCTimestamp; revenue: bigint; cost: bigint };

function series(entries: LedgerEntry[]): Point[] {
  const sorted = [...entries].sort((a, b) => Number(a.consensusTimestamp) - Number(b.consensusTimestamp));
  const out: Point[] = [];
  let revenue = 0n;
  let cost = 0n;
  for (const e of sorted) {
    const amt = BigInt(e.amountTinybar || '0');
    // Same rule as the backend's totals: juror-paid evidence is not Court cost, so the chart's margin
    // equals the Margin tile.
    if (e.type === 'revenue') revenue += amt;
    else if (isCourtCost(e)) cost += amt;
    const t = Math.floor(Number(e.consensusTimestamp)) as UTCTimestamp;
    const last = out[out.length - 1];
    if (last && last.time === t) {
      last.revenue = revenue;
      last.cost = cost;
    } else out.push({ time: t, revenue, cost });
  }
  return out;
}

const toHbar = (t: bigint) => Number(t) / 1e8;

const RANGES = [
  ['1D', 86_400],
  ['1W', 604_800],
  ['All', 0],
] as const;

function applyRange(c: IChartApi | undefined, points: Point[], range: string) {
  if (!c || points.length === 0) return;
  const win = RANGES.find(r => r[0] === range)?.[1] ?? 0;
  const last = points[points.length - 1].time;
  if (!win || points[0].time >= last - win) c.timeScale().fitContent();
  else c.timeScale().setVisibleRange({ from: (last - win) as Time, to: last as Time });
}

export function LedgerChart({ entries }: { entries: LedgerEntry[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>();
  const s = useRef<{ rev?: ISeriesApi<'Line'>; cost?: ISeriesApi<'Line'>; margin?: ISeriesApi<'Area'> }>({});
  // Each 20 s poll returns a new array; recompute (and redraw) only when the ledger actually grew.
  const lastSeq = entries.reduce((m, e) => Math.max(m, Number(e.sequenceNumber)), 0);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const points = useMemo(() => series(entriesRef.current), [lastSeq, entries.length]);
  const fitted = useRef(false);
  const [range, setRange] = useState<(typeof RANGES)[number][0]>('All');
  const [hover, setHover] = useState<Point | null>(null);
  const pointsRef = useRef(points);
  pointsRef.current = points;

  useEffect(() => {
    if (!ref.current) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const c = createChart(ref.current, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: '#828A99', fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: GRID } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
      crosshair: {
        vertLine: { color: '#343A46', width: 1, style: LineStyle.Solid, labelBackgroundColor: '#191D24' },
        horzLine: { color: '#343A46', width: 1, style: LineStyle.Dashed, labelBackgroundColor: '#191D24' },
      },
      localization: { priceFormatter: (v: number) => `${v.toFixed(2)}ℏ` },
      handleScroll: !reduced,
      handleScale: !reduced,
    });
    s.current.margin = c.addAreaSeries({
      lineColor: 'rgba(63, 214, 176, 0.0)',
      topColor: 'rgba(63, 214, 176, 0.10)',
      bottomColor: 'rgba(63, 214, 176, 0.10)',
      lineWidth: 1,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });
    s.current.cost = c.addLineSeries({ color: COST, lineWidth: 2, lineStyle: LineStyle.Dashed, lastValueVisible: true, priceLineVisible: false, crosshairMarkerRadius: 4 });
    s.current.rev = c.addLineSeries({ color: ACCENT, lineWidth: 2, lastValueVisible: true, priceLineVisible: false, crosshairMarkerRadius: 4 });
    c.subscribeCrosshairMove(param => {
      if (!param.time) return setHover(null);
      setHover(pointsRef.current.find(p => p.time === (param.time as number)) ?? null);
    });
    chart.current = c;
    return () => c.remove();
  }, []);

  useEffect(() => {
    const { rev, cost, margin } = s.current;
    if (!rev || !cost || !margin) return;
    rev.setData(points.map(p => ({ time: p.time as Time, value: toHbar(p.revenue) })));
    cost.setData(points.map(p => ({ time: p.time as Time, value: toHbar(p.cost) })));
    margin.setData(points.map(p => ({ time: p.time as Time, value: toHbar(p.revenue - p.cost) })));
    // Fit only on the first data load; later updates keep the reader's zoom/scroll.
    if (!fitted.current && points.length) {
      fitted.current = true;
      applyRange(chart.current, points, range);
    }
  }, [points]);

  // Range buttons re-fit explicitly.
  useEffect(() => {
    if (fitted.current) applyRange(chart.current, pointsRef.current, range);
  }, [range]);

  const shown = hover ?? points[points.length - 1];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-5 text-micro" aria-label="Legend">
          <span className="flex items-center gap-2 text-ink-2">
            <svg width="18" height="6" aria-hidden><line x1="0" y1="3" x2="18" y2="3" stroke={ACCENT} strokeWidth="2" /></svg>
            Revenue {shown && <span className="font-mono text-ink">{hbarText(shown.revenue)}</span>}
          </span>
          <span className="flex items-center gap-2 text-ink-2">
            <svg width="18" height="6" aria-hidden><line x1="0" y1="3" x2="18" y2="3" stroke={COST} strokeWidth="2" strokeDasharray="4 3" /></svg>
            Cost {shown && <span className="font-mono text-ink">{hbarText(shown.cost)}</span>}
          </span>
          <span className="flex items-center gap-2 text-ink-2">
            <span className="h-2.5 w-4 rounded-sm bg-accent/20" aria-hidden />
            Margin {shown && <span className="font-mono text-ink">{hbarText(shown.revenue - shown.cost)}</span>}
          </span>
          {hover && <span className="font-mono text-ink-3">at {new Date(hover.time * 1000).toUTCString().replace('GMT', 'UTC')}</span>}
        </div>
        <div className="flex rounded border border-line" role="group" aria-label="Time range">
          {RANGES.map(([label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={range === label}
              onClick={() => setRange(label)}
              className={`h-7 px-2.5 font-mono text-micro transition-colors ${range === label ? 'bg-raised text-ink' : 'text-ink-3 hover:text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div ref={ref} className="h-72 w-full" role="img" aria-label="Cumulative Court revenue and cost over time, in HBAR" />
    </div>
  );
}
