import {breakdownSum, change, checkCounts, extras, payBreakdown, raises, rolling, yearRows} from './salary-figures';
import {SalaryOverview} from './salary.service';
import {samplePayslips as months, slip} from './sample-payslips.testing';

describe('salary figures', () => {
  it('averages the last twelve months with the thirteenth spread over them, against the twelve before', () => {
    const r = rolling(months())!;
    expect(r.last.from).toBe('2025-12');
    expect(r.last.to).toBe('2026-11');
    expect(r.last.months).toBe(12);
    // Dec 2025 - May 2026 at 2,400, June - November 2026 at 2,500, net 80%; the thirteenth of 2025: 2,400 x 70%
    const regular = (6 * 2400 + 6 * 2500) * 0.8;
    expect(r.last.regularNetPerMonth).toBeCloseTo(regular / 12, 6);
    expect(r.last.thirteenthPerMonth).toBeCloseTo(2400 * 0.7 / 12, 6);
    expect(r.last.netPerMonth).toBeCloseTo((regular + 1680) / 12, 6);
    const b = r.before!;
    expect(b.from).toBe('2024-12');
    expect(b.to).toBe('2025-11');
    // Dec 2024 - Apr 2025 at 2,000, May 2,100, June 2,300, July - Nov 2,400; thirteenth 2024 1,400
    expect(b.netPerMonth).toBeCloseTo(((5 * 2000 + 2100 + 2300 + 5 * 2400) * 0.8 + 1400) / 12, 6);
  });

  it('does not compare with twelve months before when they are not all there', () => {
    const r = rolling(months('2025-06'))!;
    expect(r.last.months).toBe(12);
    expect(r.before).toBeNull();
    expect(rolling(months('2024-02'))!.last.months).toBe(6);
    expect(rolling([])).toBeNull();
  });

  it('tells whole years from the running one and the partial first one, each against a year like it', () => {
    const rows = yearRows(months());
    expect(rows.map(r => [r.year, r.kind])).toEqual([[2023, 'partial'], [2024, 'full'], [2025, 'full'], [2026, 'running']]);
    const [y2023, y2024, y2025, y2026] = rows;
    expect([y2023.firstMonth, y2023.lastMonth, y2023.months]).toEqual([9, 12, 4]);
    expect(y2023.before).toBeNull();
    expect(y2024.before).toBeNull();
    expect(y2024.beforePartial).toBe(true);
    expect(y2025.before).toEqual(y2024.figures);
    // 2024: twelve months at 2,000, 200 of overtime net in August, a thirteenth of 1,400
    expect(y2024.figures.net).toBeCloseTo(12 * 1600 + 200 + 1400, 6);
    // the running year against January - November 2025, no thirteenth on either side
    expect(y2026.months).toBe(11);
    const jan2025toNov = (4 * 2000 + 2100 + 2300 + 5 * 2400) * 0.8;
    expect(y2026.before!.net).toBeCloseTo(jan2025toNov, 6);
    // to December: one month like the last three (2,500 x 80%), the thirteenth of 2025 grown from 2,400 to 2,500
    const soFar = (5 * 2400 + 6 * 2500) * 0.8;
    expect(y2026.figures.net).toBeCloseTo(soFar, 6);
    expect(y2026.estimate!.net).toBeCloseTo(soFar + 2000 + 1680 * 2500 / 2400, 6);
    expect(y2026.estimate!.gross).toBeCloseTo(5 * 2400 + 6 * 2500 + 2500 + 2500, 6);
  });

  it('makes no estimate for a running year with a gap or under three months', () => {
    expect(yearRows(months('2026-02')).at(-1)!.estimate).toBeNull();
    const gap = months().filter(m => !(m.year === 2026 && m.month === 3));
    const running = yearRows(gap).at(-1)!;
    expect(running.kind).toBe('running');
    expect(running.estimate).toBeNull();
    // with no running year left in the data, the newest year is full
    expect(yearRows(months('2025-12')).at(-1)!.kind).toBe('full');
  });

  it('finds the raises of the monthly pay, with the months of passage and what reached the net', () => {
    const r = raises(months())!;
    expect(r.start).toEqual({from: '2023-10', to: '2025-04', months: 19, basePay: 2000});
    expect(r.changes.map(c => c.from)).toEqual(['2026-06', '2025-07']);
    const [june2026, july2025] = r.changes;
    expect(june2026.pay).toBe(100);
    expect(june2026.between).toEqual([]);
    expect(june2026.net).toBeCloseTo(80, 6);
    expect(june2026.incomeTax).toBeCloseTo(12, 6);
    expect(june2026.social).toBeCloseTo(8, 6);
    expect(july2025.pay).toBe(400);
    expect(july2025.between).toEqual(['2025-05', '2025-06']);
    expect(july2025.before.basePay).toBe(2000);
    expect(r.overall!.pay).toBe(500);
    expect(r.overall!.payShare).toBeCloseTo(0.25, 6);
    expect(r.overall!.net).toBeCloseTo(400, 6);
    expect(june2026.netBefore).toBeCloseTo(1920, 6);
    expect(june2026.netAfter).toBeCloseTo(2000, 6);
    // the raises add up to the net in all
    expect(r.overall!.between).toBeCloseTo(0, 6);
    expect(r.pending).toBeNull();
  });

  it('says how the net moved between raises, when a rule changed and the pay did not', () => {
    // from October 2025 the same pay gives 20 less net
    const data = months().map(m => !m.thirteenth && `${m.year}-${String(m.month).padStart(2, '0')}` >= '2025-10'
      ? {...m, net: m.net - 20} : m);
    const r = raises(data)!;
    expect(r.changes.map(c => c.net)).toEqual([80, 320]);
    expect(r.overall!.net).toBeCloseTo(380, 6);
    expect(r.overall!.between).toBeCloseTo(-20, 6);
  });

  it('keeps a new pay seen in one payslip only apart, to be confirmed by the next', () => {
    const data = [...months(), slip(2026, 12, {gross: 2600, net: 2080, basePay: 2600})];
    const r = raises(data)!;
    expect(r.changes.map(c => c.from)).toEqual(['2026-06', '2025-07']);
    expect(r.pending).toEqual({from: '2026-12', basePay: 2600, pay: 100});
  });

  it('estimates the months to come without the overtime of the last ones', () => {
    const data = months();
    const nov = data.find(m => m.year === 2026 && m.month === 11)!;
    nov.gross += 500;
    nov.net += 350;
    const soFar = (5 * 2400 + 6 * 2500) * 0.8 + 350;
    expect(yearRows(data).at(-1)!.estimate!.net).toBeCloseTo(soFar + 2000 + 1680 * 2500 / 2400, 6);
  });

  it('grows the thirteenth of a year worked in part to a whole year', () => {
    // September - December 2023 worked: a thirteenth for four months
    const data = months('2024-11');
    const t2023 = data.find(m => m.thirteenth && m.year === 2023)!;
    t2023.net = 1400 * 4 / 12;
    const running = yearRows(data).at(-1)!;
    expect(running.year).toBe(2024);
    expect(running.estimate!.net).toBeCloseTo(11 * 1600 + 200 + 1600 + 1400, 6);
  });

  it('takes the net of a raise from months without extras', () => {
    const data = months();
    // overtime in the last month at the old pay: not the month a raise is measured on
    const may2026 = data.find(m => m.year === 2026 && m.month === 5)!;
    may2026.gross += 500;
    may2026.net += 350;
    expect(extras(may2026)).toBe(500);
    expect(raises(data)!.changes[0].net).toBeCloseTo(80, 6);
  });

  it('has no raises without a monthly pay, and only a start when it never changed', () => {
    expect(raises(months().map(m => ({...m, basePay: 0})))).toBeNull();
    const flat = raises(months('2025-04'))!;
    expect(flat.changes).toEqual([]);
    expect(flat.overall).toBeNull();
  });

  it('counts the payslips the bank confirms and the years the certificate confirms', () => {
    const data = months('2024-03');
    data[0].bank = {transactionId: 1, account: 'Conto', day: '2023-09-27', amount: data[0].net, difference: 0};
    data[1].bank = {transactionId: 2, account: 'Conto', day: '2023-10-27', amount: 1, difference: -1599};
    data[2].payDay = null;
    const overview: SalaryOverview = {months: data, tfrToFund: 0, years: [
      {year: 2023, payslips: 5, gross: 0, net: 0, taxable: 0, incomeTax: 0, social: 0, regionalTax: 0, municipalTax: 0,
        tfrToFund: 0, tfrToTreasury: 0, overtime: 0, bonus: 0, thirteenthPay: 0, certificateId: 3,
        checks: [{name: 'income', payslips: 1, certificate: 1, difference: 0}]},
      {year: 2024, payslips: 3, gross: 0, net: 0, taxable: 0, incomeTax: 0, social: 0, regionalTax: 0, municipalTax: 0,
        tfrToFund: 0, tfrToTreasury: 0, overtime: 0, bonus: 0, thirteenthPay: 0, certificateId: null, checks: []}]};
    expect(checkCounts(overview)).toEqual({bankTotal: data.length - 1, bankFound: 1, cuTotal: 1, cuOk: 1, cuMissing: []});
  });

  it('counts a past year with payslips and no certificate as missing, not the running one', () => {
    const overview: SalaryOverview = {months: months(), tfrToFund: 0, years: []};
    expect(checkCounts(overview).cuMissing).toEqual([2023, 2024, 2025]);
  });

  it('says a change as a share only when what it was is large enough', () => {
    expect(change(1100, 1000)).toEqual({diff: 100, share: 0.1});
    expect(change(1737, 160).share).toBeNull();
    expect(change(4000, 1000).share).toBeNull();
    expect(change(900, 1000).share).toBeCloseTo(-0.1, 6);
  });

  it('a payslip as a sum: + gross, − what was withheld, ± what is left, = net to the cent; the TFR apart', () => {
    // made-up odd figures: other deductions (a union fee of 12.00) and 0.50 of rounding added to the net
    const m = slip(2026, 3, {gross: 2345.67, deductions: 669.89, net: 1676.28, incomeTax: 401.12, social: 215.5,
      regionalTax: 31.4, municipalTax: 9.87, tfrToFund: 160.11, tfrToTreasury: 12.5, overtime: 120.3, bonus: 0});
    const b = payBreakdown(m);
    expect(b.gross).toBe(2345.67);
    expect(b.ofWhich).toEqual([{key: 'overtime', amount: 120.3}]);
    expect(b.deductions).toEqual([{key: 'incomeTax', amount: 401.12}, {key: 'social', amount: 215.5},
      {key: 'localTax', amount: 41.27}, {key: 'other', amount: 12}]);
    expect(b.adjustment).toBe(0.5);
    expect(b.outside).toEqual([{key: 'tfrToFund', amount: 160.11}, {key: 'tfrToTreasury', amount: 12.5}]);
    expect(breakdownSum(b)).toBe(1676.28);
    expect(b.net).toBe(1676.28);
  });

  it('the lines add up to the net to the cent on every payslip and every year, also with no income tax on it', () => {
    const all = months();
    for (const m of all) {
      expect(breakdownSum(payBreakdown(m))).toBe(Math.round(m.net * 100) / 100);
    }
    for (const row of yearRows(all)) {
      expect(breakdownSum(payBreakdown(row.figures))).toBe(Math.round(row.figures.net * 100) / 100);
    }
    // the income tax not on the payslip: no amount, no sign; what was withheld is in the other deductions
    const none = payBreakdown(slip(2026, 4, {gross: 1000, deductions: 300, net: 700, incomeTax: null, social: 92}));
    expect(none.deductions).toEqual([{key: 'incomeTax', amount: null}, {key: 'social', amount: 92},
      {key: 'other', amount: 208}]);
    expect(breakdownSum(none)).toBe(700);
    // more paid than gross less deductions (a refund of tax): a plus adjustment
    const refund = payBreakdown(slip(2026, 7, {gross: 1000, deductions: 200, net: 850, incomeTax: 120, social: 80}));
    expect(refund.adjustment).toBe(50);
    expect(breakdownSum(refund)).toBe(850);
  });
});
