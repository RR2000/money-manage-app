import {SalaryMonth, SalaryOverview} from './salary.service';

/**
 * The figures of the salary page, worked out from the payslips: what a month pays now, the last twelve months against
 * the twelve before, the calendar years (whole, running, partial) against the year before, the raises of the monthly
 * pay, and how many payslips the bank and the yearly certificates confirm. Plain functions of the data, no formatting.
 */

/** '2026-03' */
export function period(m: { year: number; month: number }): string {
  return `${m.year}-${String(m.month).padStart(2, '0')}`;
}

/** months since year 0: two months 12 apart are a year apart */
function index(m: { year: number; month: number }): number {
  return m.year * 12 + m.month - 1;
}

function periodOf(i: number): string {
  return period({year: Math.floor(i / 12), month: i % 12 + 1});
}

function sum(values: (number | null)[]): number {
  return values.reduce<number>((s, v) => s + (v ?? 0), 0);
}

export function median(values: number[]): number | null {
  if (!values.length) {
    return null;
  }
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** the payslips of the months themselves (no thirteenth month), oldest first */
export function regularMonths(months: SalaryMonth[]): SalaryMonth[] {
  return months.filter(m => !m.thirteenth).sort((a, b) => index(a) - index(b));
}

/** what a month paid on top of the monthly pay of the contract (overtime, one-offs, holidays paid out); 0 unknown */
export function extras(m: SalaryMonth): number {
  return m.basePay > 0 ? Math.max(0, m.gross - m.basePay) : 0;
}

/** a month paid exactly its monthly pay: no extras, and nothing missing (unpaid leave) */
export function plain(m: SalaryMonth): boolean {
  return m.basePay > 0 && Math.abs(m.gross - m.basePay) < 0.5;
}

// ---------------------------------------------------------------- the last twelve months

/** twelve months of payslips (fewer at the start of the data): what they paid, and that a month on average */
export interface SalaryWindow {
  from: string;
  to: string;
  /** months with a payslip of their own (two payslips of a month count once) */
  months: number;
  net: number;
  gross: number;
  /** the net of the thirteenth month payslips in the window */
  thirteenthNet: number;
  /** net and gross a month: everything over the months, the thirteenth spread over them */
  netPerMonth: number;
  grossPerMonth: number;
  /** the net a month without the thirteenth, and the thirteenth's share of a month */
  regularNetPerMonth: number;
  thirteenthPerMonth: number;
}

export interface Rolling {
  last: SalaryWindow;
  /** the twelve months before, only when both have all twelve: else the two do not compare */
  before: SalaryWindow | null;
}

function salaryWindow(months: SalaryMonth[], end: number): SalaryWindow | null {
  const inside = months.filter(m => index(m) > end - 12 && index(m) <= end);
  const regular = inside.filter(m => !m.thirteenth);
  if (!regular.length) {
    return null;
  }
  // months, not payslips: two payslips of one month (a correction, a change of job) are one month
  const n = new Set(regular.map(period)).size;
  const net = sum(inside.map(m => m.net));
  const thirteenthNet = sum(inside.filter(m => m.thirteenth).map(m => m.net));
  const gross = sum(inside.map(m => m.gross));
  return {from: period(regular[0]), to: periodOf(end), months: n, net, gross, thirteenthNet, netPerMonth: net / n,
    grossPerMonth: gross / n, regularNetPerMonth: (net - thirteenthNet) / n, thirteenthPerMonth: thirteenthNet / n};
}

/** the twelve months up to the newest payslip, and the twelve before them */
export function rolling(months: SalaryMonth[]): Rolling | null {
  const regular = regularMonths(months);
  if (!regular.length) {
    return null;
  }
  const end = index(regular[regular.length - 1]);
  const last = salaryWindow(months, end);
  if (!last) {
    return null;
  }
  const before = salaryWindow(months, end - 12);
  return {last, before: last.months === 12 && before?.months === 12 ? before : null};
}

// ---------------------------------------------------------------- calendar years

export interface YearFigures extends PaySums {
  net: number;
  gross: number;
  incomeTax: number;
  social: number;
  tfrToFund: number;
}

/**
 * full: all twelve months and the thirteenth (when there is one); running: the newest year, not full yet; partial: a
 * past year with months missing (the first job started in it, a gap).
 */
export type YearKind = 'full' | 'running' | 'partial';

export interface YearRow {
  year: number;
  kind: YearKind;
  /** months with a payslip of their own, and the first and last of them (1-12; 0 none) */
  months: number;
  firstMonth: number;
  lastMonth: number;
  thirteenth: boolean;
  figures: YearFigures;
  /**
   * what the figures compare with: a full year with the full year before; the running year with the same payslips of
   * the year before. null: nothing to compare with
   */
  before: YearFigures | null;
  /** the year before is there but not full, so it does not compare */
  beforePartial: boolean;
  /** the running year to its end, if the months to come are like the last ones (net and gross) */
  estimate: { net: number; gross: number } | null;
}

function figures(ms: SalaryMonth[]): YearFigures {
  const total = (f: (m: SalaryMonth) => number | null) => sum(ms.map(f));
  return {net: total(m => m.net), gross: total(m => m.gross), deductions: total(m => m.deductions),
    incomeTax: total(m => m.incomeTax), social: total(m => m.social), regionalTax: total(m => m.regionalTax),
    municipalTax: total(m => m.municipalTax), tfrToFund: total(m => m.tfrToFund), tfrToTreasury: total(m => m.tfrToTreasury),
    overtime: total(m => m.overtime), bonus: total(m => m.bonus), thirteenthPay: total(m => m.thirteenthPay)};
}

// ---------------------------------------------------------------- a payslip as a sum

/** the figures of a payslip, or of the payslips of a year summed */
export interface PaySums {
  gross: number;
  deductions: number;
  net: number;
  incomeTax: number | null;
  social: number;
  regionalTax: number;
  municipalTax: number;
  tfrToFund: number;
  tfrToTreasury: number;
  overtime: number;
  bonus: number;
  thirteenthPay: number;
}

export interface PayBreakdown {
  /** what was earned, the plus */
  gross: number;
  /** parts of the gross said apart, not added again */
  ofWhich: { key: 'overtime' | 'bonus' | 'thirteenth'; amount: number }[];
  /** what was withheld, the minus, as positive amounts; null: not on the payslip (it is then in the other deductions) */
  deductions: { key: 'incomeTax' | 'social' | 'localTax' | 'other'; amount: number | null }[];
  /** what is left to reach the net (rounding, a balance carried over, an advance): + adds, − takes; 0 none */
  adjustment: number;
  net: number;
  /** set aside for you but not paid with the salary: not in the sum */
  outside: { key: 'tfrToFund' | 'tfrToTreasury'; amount: number }[];
}

const cents = (v: number) => Math.round(v * 100) / 100;

/**
 * A payslip as a sum that adds up to its net to the cent: + gross, − income tax, − contributions, − local taxes, − the
 * other deductions of the payslip (its total deductions less those), ± what is still left, = net. The TFR apart.
 */
export function payBreakdown(p: PaySums): PayBreakdown {
  const local = cents(p.regionalTax + p.municipalTax);
  const known = cents((p.incomeTax ?? 0) + p.social + local);
  const other = Math.max(0, cents(p.deductions - known));
  const adjustment = cents(p.net - (p.gross - known - other));
  const deductions: PayBreakdown['deductions'] = [{key: 'incomeTax', amount: p.incomeTax === null ? null : cents(p.incomeTax)},
    {key: 'social', amount: cents(p.social)}];
  if (local) {
    deductions.push({key: 'localTax', amount: local});
  }
  if (other) {
    deductions.push({key: 'other', amount: other});
  }
  const ofWhich: PayBreakdown['ofWhich'] = [];
  for (const [key, amount] of [['overtime', p.overtime], ['bonus', p.bonus], ['thirteenth', p.thirteenthPay]] as const) {
    if (Math.abs(amount) >= 0.005) {
      ofWhich.push({key, amount: cents(amount)});
    }
  }
  const outside: PayBreakdown['outside'] = [];
  for (const [key, amount] of [['tfrToFund', p.tfrToFund], ['tfrToTreasury', p.tfrToTreasury]] as const) {
    if (Math.abs(amount) >= 0.005) {
      outside.push({key, amount: cents(amount)});
    }
  }
  return {gross: cents(p.gross), ofWhich, deductions, adjustment: Math.abs(adjustment) < 0.005 ? 0 : adjustment,
    net: cents(p.net), outside};
}

/** the lines of a breakdown summed with their signs: equal to its net */
export function breakdownSum(b: PayBreakdown): number {
  return cents(b.gross - b.deductions.reduce((s, d) => s + (d.amount ?? 0), 0) + b.adjustment);
}

function hasThirteenth(ms: SalaryMonth[]): boolean {
  return ms.some(m => m.thirteenth || m.thirteenthPay > 0);
}

/** the calendar years with payslips, oldest first */
export function yearRows(months: SalaryMonth[]): YearRow[] {
  const byYear = new Map<number, SalaryMonth[]>();
  for (const m of [...months].sort((a, b) => index(a) - index(b) || Number(a.thirteenth) - Number(b.thirteenth))) {
    byYear.set(m.year, [...(byYear.get(m.year) ?? []), m]);
  }
  const years = [...byYear.keys()].sort((a, b) => a - b);
  const newest = years[years.length - 1];
  // with no thirteenth month anywhere a year is full with its twelve months
  const anyThirteenth = hasThirteenth(months);
  const rows: YearRow[] = years.map(year => {
    const ms = byYear.get(year)!;
    const regular = ms.filter(m => !m.thirteenth);
    const monthsOf = new Set(regular.map(m => m.month));
    const full = monthsOf.size === 12 && (!anyThirteenth || hasThirteenth(ms));
    return {year, kind: full ? 'full' : year === newest ? 'running' : 'partial', months: monthsOf.size,
      firstMonth: regular.length ? Math.min(...monthsOf) : 0, lastMonth: regular.length ? Math.max(...monthsOf) : 0,
      thirteenth: hasThirteenth(ms), figures: figures(ms), before: null, beforePartial: false, estimate: null};
  });
  for (const row of rows) {
    const prior = rows.find(r => r.year === row.year - 1);
    if (!prior) {
      continue;
    }
    if (row.kind === 'full') {
      row.before = prior.kind === 'full' ? prior.figures : null;
      row.beforePartial = prior.kind !== 'full';
    } else if (row.kind === 'running') {
      // the same payslips a year earlier: each month of this year, and the thirteenth only if this year has it
      const ms = byYear.get(row.year)!;
      const keys = new Set(ms.map(m => `${m.month}${m.thirteenth ? '-13' : ''}`));
      const same = byYear.get(prior.year)!.filter(m => keys.has(`${m.month}${m.thirteenth ? '-13' : ''}`));
      row.before = same.length === keys.size ? figures(same) : null;
      row.beforePartial = row.before === null;
      row.estimate = estimate(months, row, ms);
    }
  }
  return rows;
}

/**
 * The running year to December: the months still to come at the net (and gross) of the last three months with no
 * extras, and a thirteenth like the one of the year before, grown as the monthly pay grew since (and to a full year,
 * when that year was worked in part). The adjustments of December (income tax, local taxes) are not foreseen. Only for
 * a year with three months or more and none missing up to the newest.
 */
function estimate(months: SalaryMonth[], row: YearRow, ms: SalaryMonth[]): { net: number; gross: number } | null {
  if (row.months < 3 || row.lastMonth - row.firstMonth + 1 !== row.months || row.lastMonth === 12) {
    return null;
  }
  const regular = regularMonths(months);
  // the last three months with no extras (overtime is not to be expected), else the last three
  const plainOnes = regular.filter(plain);
  const last3 = (plainOnes.length >= 3 ? plainOnes : regular).slice(-3);
  const typicalNet = median(last3.map(m => m.net))!;
  const typicalGross = median(last3.map(m => m.gross))!;
  const toCome = 12 - row.lastMonth;
  let net = row.figures.net + toCome * typicalNet;
  let gross = row.figures.gross + toCome * typicalGross;
  if (!row.thirteenth) {
    const prior = months.filter(m => m.thirteenth && m.year < row.year).sort((a, b) => index(a) - index(b)).pop();
    if (prior) {
      const baseThen = regular.filter(m => m.year === prior.year && m.basePay > 0).pop()?.basePay ?? 0;
      const baseNow = regular.filter(m => m.basePay > 0).pop()?.basePay ?? 0;
      // a thirteenth of a year worked in part (a job from September) is for those months only
      const worked = new Set(regular.filter(m => m.year === prior.year).map(m => m.month)).size;
      const grown = (baseThen > 0 && baseNow > 0 ? baseNow / baseThen : 1) * (worked > 0 && worked < 12 ? 12 / worked : 1);
      net += prior.net * grown;
      gross += prior.gross * grown;
    }
  }
  return {net, gross};
}

// ---------------------------------------------------------------- raises

/** a monthly pay of the contract that held for two months or more */
export interface PayLevel {
  from: string;
  to: string;
  months: number;
  basePay: number;
}

/**
 * A change of the monthly pay: the pay before and after, and a month with no extras on either side (the three nearest
 * to the change): its net, income tax and social contributions, so it shows how much of the raise reached the net.
 */
export interface PayChange {
  /** the first month of the new pay */
  from: string;
  before: PayLevel;
  after: PayLevel;
  pay: number;
  /** the net of a month with no extras before and after, and the change */
  netBefore: number | null;
  netAfter: number | null;
  net: number | null;
  incomeTax: number | null;
  social: number | null;
  /** months between the two, paid partly at the old pay and partly at the new */
  between: string[];
}

export interface Raises {
  /** the first pay of the data */
  start: PayLevel;
  /** newest first */
  changes: PayChange[];
  /**
   * the first pay against the newest one, when the pay changed; `between`: how the net of a month with no extras moved
   * while the pay did not (tax or contribution rules), so the raises and this add up to the net in all
   */
  overall: { pay: number; payShare: number; net: number | null; netShare: number | null; between: number | null } | null;
  /** the newest month at a pay of its own, not seen twice yet: a raise to be confirmed by the next payslip */
  pending: { from: string; basePay: number; pay: number } | null;
}

const CENT = 0.005;

/** what a month with no extras gives, from the months of a level nearest to `toward` (its start or its end) */
function typical(ms: SalaryMonth[], toward: 'start' | 'end') {
  const clean = ms.filter(plain);
  const pool = clean.length ? clean : ms;
  const near = toward === 'start' ? pool.slice(0, 3) : pool.slice(-3);
  return {net: median(near.map(m => m.net)), incomeTax: median(near.map(m => m.incomeTax ?? 0)),
    social: median(near.map(m => m.social))};
}

/** the monthly pay over time, from the payslips that say it: its levels and when it changed */
export function raises(months: SalaryMonth[]): Raises | null {
  const regular = regularMonths(months).filter(m => m.basePay > 0);
  // runs of months with the same pay; a run of one month is a month of passage (or a month not worked in full)
  const runs: SalaryMonth[][] = [];
  for (const m of regular) {
    const run = runs[runs.length - 1];
    if (run && Math.abs(run[0].basePay - m.basePay) < CENT) {
      run.push(m);
    } else {
      runs.push([m]);
    }
  }
  const level = (run: SalaryMonth[]): PayLevel => ({from: period(run[0]), to: period(run[run.length - 1]),
    months: run.length, basePay: run[0].basePay});
  const stable = runs.map((run, i) => ({run, i})).filter(r => r.run.length >= 2);
  if (!stable.length) {
    return null;
  }
  const changes: PayChange[] = [];
  for (let k = 1; k < stable.length; k++) {
    const a = stable[k - 1];
    const b = stable[k];
    const before = typical(a.run, 'end');
    const after = typical(b.run, 'start');
    const diff = (x: number | null, y: number | null) => x === null || y === null ? null : y - x;
    changes.push({from: period(b.run[0]), before: level(a.run), after: level(b.run),
      pay: b.run[0].basePay - a.run[0].basePay, netBefore: before.net, netAfter: after.net, net: diff(before.net, after.net),
      incomeTax: diff(before.incomeTax, after.incomeTax), social: diff(before.social, after.social),
      between: runs.slice(a.i + 1, b.i).flat().map(period)});
  }
  const first = stable[0].run;
  const last = stable[stable.length - 1].run;
  let overall: Raises['overall'] = null;
  if (changes.length) {
    const netThen = typical(first, 'start').net;
    const netNow = typical(last, 'end').net;
    const net = netThen === null || netNow === null ? null : netNow - netThen;
    const raised = changes.every(c => c.net !== null) ? sum(changes.map(c => c.net)) : null;
    overall = {pay: last[0].basePay - first[0].basePay, payShare: last[0].basePay / first[0].basePay - 1, net,
      netShare: net === null || !netThen ? null : net / netThen,
      between: net === null || raised === null ? null : net - raised};
  }
  const newest = runs[runs.length - 1];
  const pending = newest.length === 1 && runs.indexOf(newest) > stable[stable.length - 1].i
    ? {from: period(newest[0]), basePay: newest[0].basePay, pay: newest[0].basePay - last[0].basePay} : null;
  return {start: level(first), changes: changes.reverse(), overall, pending};
}

// ---------------------------------------------------------------- checks

export interface SalaryChecks {
  /** payslips with a pay day, and the ones whose net the bank credited to the cent */
  bankTotal: number;
  bankFound: number;
  /** years with a yearly certificate, and the ones where every figure matches */
  cuTotal: number;
  cuOk: number;
  /** past years with payslips and no certificate (the running year's comes the year after) */
  cuMissing: number[];
}

export function checkCounts(data: SalaryOverview): SalaryChecks {
  const dated = data.months.filter(m => m.payDay);
  const cus = data.years.filter(y => y.certificateId !== null);
  return {
    bankTotal: dated.length,
    bankFound: dated.filter(m => m.bank && Math.abs(m.bank.difference) < CENT).length,
    cuTotal: cus.length,
    cuOk: cus.filter(y => y.checks.every(c => c.difference !== null && Math.abs(c.difference) < CENT)).length,
    cuMissing: yearRows(data.months).filter(r => r.kind !== 'running' && r.months > 0
      && !cus.some(y => y.year === r.year)).map(r => r.year)
  };
}

// ---------------------------------------------------------------- changes

/**
 * How a figure changed: the amount, and the share of what it was, unless what it was is too small for a share to say
 * anything (under 500, or more than three times as much): then the share is null and the old figure is said instead.
 */
export function change(now: number, before: number): { diff: number; share: number | null } {
  const diff = now - before;
  const share = Math.abs(before) >= 500 && Math.abs(diff / before) <= 2 ? diff / before : null;
  return {diff, share};
}
