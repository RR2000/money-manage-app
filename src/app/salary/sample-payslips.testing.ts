import {SalaryMonth} from './salary.service';

/**
 * Made-up payslips for the tests (never real ones): a job from September 2023, the monthly pay 2,000 from October 2023,
 * 2,400 from July 2025 (May and June 2025 paid partly at the new pay), 2,500 from June 2026, net 80% of the gross, the
 * thirteenth month every December, overtime in August 2024.
 */
export function samplePay(period: string): number {
  if (period === '2023-09') {
    return 1500;
  }
  if (period < '2025-05') {
    return 2000;
  }
  return period === '2025-05' ? 2100 : period === '2025-06' ? 2300 : period < '2026-06' ? 2400 : 2500;
}

let id = 1;

export function slip(year: number, month: number, extra: Partial<SalaryMonth> = {}): SalaryMonth {
  const base = samplePay(`${year}-${String(month).padStart(2, '0')}`);
  return {id: id++, employer: 'Esempio Servizi', year, month, thirteenth: false, payDay: `${year}-${String(month).padStart(2, '0')}-27`,
    gross: base, deductions: base * 0.2, net: base * 0.8, taxable: base * 0.92, incomeTax: base * 0.12, social: base * 0.08,
    regionalTax: 0, municipalTax: 0, tfrToFund: base * 0.07, tfrToTreasury: 0, overtime: 0, bonus: 0, thirteenthPay: 0,
    benefits: 0, bank: null, netOfPayDay: null, basePay: base, ...extra};
}

function thirteenth(year: number): SalaryMonth {
  const base = samplePay(`${year}-12`);
  return slip(year, 12, {thirteenth: true, gross: base, net: base * 0.7, incomeTax: base * 0.2, social: base * 0.1,
    thirteenthPay: base, basePay: 0});
}

/** September 2023 to `last` (e.g. '2026-11'), a thirteenth with every December */
export function samplePayslips(last = '2026-11'): SalaryMonth[] {
  const out: SalaryMonth[] = [];
  for (let y = 2023, m = 9; `${y}-${String(m).padStart(2, '0')}` <= last; m === 12 ? (y++, m = 1) : m++) {
    out.push(slip(y, m));
    if (m === 12) {
      out.push(thirteenth(y));
    }
  }
  // overtime in August 2024: 300 more gross, 200 more net
  const august = out.find(s => s.year === 2024 && s.month === 8);
  if (august) {
    august.gross += 300;
    august.net += 200;
    august.overtime = 300;
  }
  return out;
}
