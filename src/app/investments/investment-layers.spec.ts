import {investmentLayers} from './investment-layers';
import {PortfolioPoint, Position} from './investments.service';

// made-up data only
function held(isin: string, name = ''): Position {
  return {isin, name, currency: 'EUR', inTotal: true, excluded: null, quantity: 1, averagePrice: 1, invested: 1,
    lastPrice: 1, lastDate: '2026-11-28', value: 1, gain: 0, gainShare: 0, tax: 0, netGain: 0, realized: 0,
    portfolioShare: null, targetPercent: null};
}

function point(date: string, byIsin: Record<string, number>): PortfolioPoint {
  const value = Math.round(Object.values(byIsin).reduce((s, v) => s + v, 0) * 100) / 100;
  return {date, value, invested: value, byIsin};
}

describe('investment layers', () => {
  it('stacks the securities from the one bought first, each with its colour, adding up to the value', () => {
    const points = [
      point('2024-01-31', {B: 100}),
      point('2024-02-29', {B: 110, A: 50.25}),
      point('2024-03-31', {B: 120, A: 60.1, C: 30.05})
    ];
    const layers = investmentLayers(points, [held('A', 'Alpha'), held('B', 'Beta'), held('C')]);
    expect(layers.map(l => [l.name, l.color])).toEqual([['Beta', '--layer-1'], ['Alpha', '--layer-2'],
      ['C', '--layer-3']]);
    expect(layers[1].values).toEqual([0, 50.25, 60.1]);
    points.forEach((p, k) => expect(layers.reduce((s, l) => s + l.values[k], 0)).toBeCloseTo(p.value, 6));
  });

  it('groups a security sold out, and with more than six keeps the five worth most today', () => {
    const isins = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const now: Record<string, number> = {A: 10, B: 700, C: 600, D: 500, E: 400, F: 300, G: 200};
    const points = [point('2024-01-31', {...now, SOLD: 90}), point('2024-02-29', now)];
    const layers = investmentLayers(points, isins.map(i => held(i, 'N' + i)));
    // A and G are the smallest today; they go with the one sold out
    expect(layers.map(l => l.name)).toEqual(['NB', 'NC', 'ND', 'NE', 'NF', null]);
    expect(layers.map(l => l.color)).toEqual(['--layer-1', '--layer-2', '--layer-3', '--layer-4', '--layer-5',
      '--layer-6']);
    expect(layers[5].isin).toBeNull();
    expect(layers[5].values).toEqual([300, 210]);
    points.forEach((p, k) => expect(layers.reduce((s, l) => s + l.values[k], 0)).toBeCloseTo(p.value, 6));
  });

  it('six securities: six colours, no group', () => {
    const now = {A: 1, B: 2, C: 3, D: 4, E: 5, F: 6};
    const layers = investmentLayers([point('2024-01-31', now)], Object.keys(now).map(i => held(i)));
    expect(layers.length).toBe(6);
    expect(layers.every(l => l.isin !== null)).toBe(true);
  });

  it('nothing to stack without a history', () => {
    expect(investmentLayers([], [held('A')])).toEqual([]);
  });
});
