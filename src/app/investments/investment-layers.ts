import {PortfolioPoint, Position} from './investments.service';

/** the colours of the layers, from the bottom; neighbours stay apart (see the --layer tokens in styles.scss) */
// blue, teal and purple first (the colours of the home chart); green last: on a page of gains and losses a green
// security would read as a gain
const COLORS = ['--layer-3', '--layer-4', '--layer-6', '--layer-5', '--layer-1', '--layer-2'];

/** a security of the stacked chart, or `isin` null: the others grouped (sold out, or beyond the colours) */
export interface InvestmentLayer {
  isin: string | null;
  name: string | null;
  color: string;
  values: number[];
}

/**
 * The securities as the layers of the value chart, from the bottom: the one bought first at the bottom, so a new one
 * comes on top without moving the others. One colour each, at most six: with more, the five worth most today keep
 * theirs and the rest are one layer on top; a security sold out (no longer a position) goes there too. Worked out on
 * the whole history, so the colours do not change with the period; the layers add up to the value of every point.
 */
export function investmentLayers(points: PortfolioPoint[], positions: Position[]): InvestmentLayer[] {
  const isins: string[] = [];
  for (const p of points) {
    for (const [isin, v] of Object.entries(p.byIsin)) {
      if (Math.abs(v) >= 0.005 && !isins.includes(isin)) {
        isins.push(isin);
      }
    }
  }
  const names = new Map(positions.filter(p => p.inTotal).map(p => [p.isin, p.name || p.isin]));
  const latest = points.at(-1)?.byIsin ?? {};
  let own = isins.filter(i => names.has(i));
  const room = own.length < isins.length || own.length > COLORS.length ? COLORS.length - 1 : COLORS.length;
  if (own.length > room) {
    const kept = new Set([...own].sort((a, b) => (latest[b] ?? 0) - (latest[a] ?? 0)).slice(0, room));
    own = own.filter(i => kept.has(i));
  }
  const rest = isins.filter(i => !own.includes(i));
  const cents = (v: number) => Math.round(v * 100) / 100;
  const layers: InvestmentLayer[] = own.map((isin, i) => ({isin, name: names.get(isin)!, color: COLORS[i],
    values: points.map(p => cents(p.byIsin[isin] ?? 0))}));
  if (rest.length) {
    layers.push({isin: null, name: null, color: COLORS[layers.length],
      values: points.map(p => cents(rest.reduce((s, i) => s + (p.byIsin[i] ?? 0), 0)))});
  }
  return layers;
}
