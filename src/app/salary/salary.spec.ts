import {TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {SalaryPageComponent} from './salary-page.component';
import {PensionEstimate, SalaryMonth, SalaryOverview, SalaryYear, TfrCheck, TfrYear} from './salary.service';
import {samplePayslips} from './sample-payslips.testing';

// made-up data only
function month(extra: Partial<SalaryMonth>): SalaryMonth {
  return {id: 1, employer: 'Esempio Servizi', year: 2025, month: 12, thirteenth: false, payDay: '2025-12-18',
    gross: 2000, deductions: 453.8, net: 1546.2, taxable: 1816.2, incomeTax: 270, social: 183.8, regionalTax: 0,
    municipalTax: 0, tfrToFund: 140, tfrToTreasury: 0, overtime: 0, bonus: 0, thirteenthPay: 0, benefits: 0,
    bank: null, netOfPayDay: 1546.2, basePay: 2000, ...extra};
}

function overview(): SalaryOverview {
  const bankDec = {transactionId: 7, account: 'Conto Esempio', day: '2025-12-18', amount: 3046.2, difference: 0};
  return {
    months: [
      month({id: 1, bank: bankDec, netOfPayDay: 3046.2}),
      month({id: 2, thirteenth: true, net: 1500, gross: 2000, thirteenthPay: 2000, bank: bankDec, netOfPayDay: 3046.2,
        basePay: 0}),
      month({id: 3, year: 2026, month: 3, payDay: '2026-03-27', gross: 2130, net: 1696.25, bonus: 100, overtime: 30,
        tfrToFund: 150, netOfPayDay: 1696.25,
        bank: {transactionId: 8, account: 'Conto Esempio', day: '2026-03-27', amount: 1690, difference: -6.25}})
    ],
    years: [
      {year: 2025, payslips: 2, gross: 4000, net: 3046.2, taxable: 3632.4, incomeTax: 586.2, social: 367.6,
        regionalTax: 0, municipalTax: 0, tfrToFund: 280, tfrToTreasury: 0, overtime: 0, bonus: 0, thirteenthPay: 2000,
        certificateId: 4, checks: [
          {name: 'income', payslips: 3632.4, certificate: 3632.4, difference: 0},
          {name: 'incomeTax', payslips: 586.2, certificate: 600, difference: -13.8}]},
      {year: 2026, payslips: 1, gross: 2130, net: 1696.25, taxable: 1934.25, incomeTax: 300, social: 95.75,
        regionalTax: 30, municipalTax: 8, tfrToFund: 150, tfrToTreasury: 0, overtime: 30, bonus: 100,
        thirteenthPay: 0, certificateId: null, checks: []}
    ],
    tfrToFund: 430
  };
}

describe('Salary page', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  // the word joiner after a sign is not a space
  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\u2060/g, '').replace(/\s+/g, ' ').trim() ?? '';
  /** the text as read: the pieces of different elements apart */
  const spaced = (el: Element | null | undefined) => {
    const parts: string[] = [];
    const walk = (n: Node) => n.nodeType === 3 ? parts.push(n.textContent ?? '') : n.childNodes.forEach(walk);
    if (el) {
      walk(el);
    }
    return parts.join(' ').replace(/\u2060/g, '').replace(/\s+/g, ' ').trim();
  };

  function open() {
    const fixture = TestBed.createComponent(SalaryPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/salary').flush(overview());
    http.expectOne('/api/pension-funds').flush([{id: 9, name: 'Fondo Esempio', provider: null, currency: 'EUR',
      accessAge: null, monthlyContribution: 150, valueDay: '2026-04-02', value: 450, contributed: 580, growth: -130,
      estimate: false, rows: []}]);
    fixture.detectChanges();
    return fixture;
  }

  it('shows the months newest first with their bank credit, and the years against the certificate', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    expect(text(el.querySelector('.tiles'))).toContain('1,696');
    expect(text(el.querySelector('.tiles'))).toContain('monthly pay €2,000 and €130 of extras');
    const months = Array.from(el.querySelectorAll('.months summary')).map(text);
    expect(months.length).toBe(3);
    expect(months[0]).toContain('March 2026');
    expect(months[0]).toContain('differs from the net by');
    expect(months[1]).toContain('thirteenth month');
    expect(months[1]).toContain('credited together with the other payslip');
    const years = Array.from(el.querySelectorAll('.years > li')).map(text);
    expect(years[0]).toContain('The CU of 2026 comes by March 2027.');
    expect(years[1]).toContain('Employment income');
    expect(el.querySelectorAll('.years .checks li.bad').length).toBe(1);
    expect(text(el.querySelector('.years .checks li.bad'))).toContain('Income tax withheld');
    expect(el.querySelector('app-chart')).not.toBeNull();
  });

  it('explains the TFR of the payslips against the fund by year, and shows what is not explained', () => {
    const fixture = TestBed.createComponent(SalaryPageComponent);
    fixture.detectChanges();
    const year = (extra: Partial<TfrYear>): TfrYear => ({year: 2030, payslips: 0, fund: 0, toLaterYears: 0,
      fromEarlierYears: 0, notCovered: 0, noPayslip: 0, unexplained: 0, employee: 0, employer: 0, other: 0, fees: 0,
      pending: 0, valueDay: null, value: null, ...extra});
    const check: TfrCheck = {coveredFrom: '2030-01-01', coveredTo: '2031-12-31', usualLag: 1, payslips: 650,
      fund: 520, notCovered: 30, noPayslip: 0, unexplained: 100, employee: 25, employer: 0, other: 0, fees: 10,
      pending: 0,
      latest: {year: 2031, startDay: '2030-12-31', day: '2031-12-31', value: 600, tfrTotal: 520, employeeTotal: 25,
        employerTotal: 0, otherTotal: 0},
      years: [
        year({year: 2030, payslips: 330, fund: 200, toLaterYears: 130, fees: 10, employee: 25, valueDay: '2030-12-31',
          value: 230}),
        year({year: 2031, payslips: 320, fund: 320, fromEarlierYears: 130, notCovered: 30, unexplained: 100,
          valueDay: '2031-12-31', value: 600})],
      months: [
        {month: '2030-12', payslips: 130, fundDay: '2031-01-31', fund: 130, status: 'RECEIVED', lag: 1, difference: null},
        {month: '2031-06', payslips: 100, fundDay: null, fund: null, status: 'MISSING', lag: null, difference: null},
        {month: '2031-12', payslips: 30, fundDay: null, fund: null, status: 'NOT_COVERED', lag: null, difference: null}],
      unmatched: [
        // a month with no payslip imported: a reason of its year, not a thing to look at
        {day: '2031-03-31', amount: 40, pending: false, status: 'NO_PAYSLIP'},
        {day: '2031-09-30', amount: 12, pending: false, status: 'NOT_MATCHED'}]};
    http.expectOne('/api/salary').flush({...overview(), tfrCheck: check});
    http.expectOne('/api/pension-funds').flush([]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const card = el.querySelector('section[aria-labelledby=salary-tfr]') as HTMLElement;
    expect(text(card)).toContain('one month later');
    expect(text(card)).toContain('TFR on the payslips, Jan 2030 – Dec 2031');
    // the direction said in words, never a sign
    expect(text(card.querySelector('.verdict.bad'))).toContain('€100.00 of payslip TFR has not reached the fund');
    expect(text(card)).not.toContain('+€');
    const years = Array.from(card.querySelectorAll('.tfr-years > li')).map(text);
    expect(years[0]).toContain('2031');
    expect(years[0]).toContain('€130.00 of 2030 TFR reached the fund in 2031');
    expect(years[0]).toContain('€100.00 not received by the fund');
    expect(years[1]).toContain('€130.00 of 2030 TFR reached the fund in 2031 (December');
    expect(years[1]).toContain('Fees taken by the fund');
    // no line of zeros: no employer row
    expect(years[1]).not.toContain('Employer and other');
    expect(card.querySelectorAll('.tfr-years li.bad').length).toBe(1);
    const issues = Array.from(card.querySelectorAll('h3 + ul.checks li.bad')).map(text);
    expect(issues).toEqual([expect.stringContaining('June 2031: €100.00 on the payslip never reached the fund'),
      expect.stringContaining('the fund received €12.00 of TFR that matches no payslip')]);
    expect(text(card)).toContain('1 month of payslips not covered by the imported statements: €30.00 of TFR, not checked');
    expect(text(card.querySelector('.tfr-months summary'))).toContain('Month by month: 2 months, 1 to look at');
    expect(card.querySelectorAll('.tfr-months li').length).toBe(2);
    expect(text(card)).toContain('The statement of 31 Dec 2031 says €520.00 of TFR has been paid in since you joined. '
      + 'Your own contributions: €25.00.');
    expect(text(card)).not.toContain('From the employer');
    // the two things to look at count in the tile, as the bank and the CU ones do
    expect(text(el.querySelector('.tiles'))).toContain('4 to look at');
    expect(text(el.querySelector('.tiles'))).toContain('Pension fund: €100.00 of TFR not received');
  });

  it('says the TFR matches up to the last statement when everything is explained, and what to import next', () => {
    const fixture = TestBed.createComponent(SalaryPageComponent);
    fixture.detectChanges();
    const check: TfrCheck = {coveredFrom: '2030-01-01', coveredTo: '2030-12-31', usualLag: 1, payslips: 130, fund: 130,
      notCovered: 0, noPayslip: 0, unexplained: 0, employee: 0, employer: 0, other: 0, fees: 0, pending: 0,
      latest: {year: 2030, startDay: null, day: '2030-12-31', value: 131, tfrTotal: 130, employeeTotal: 0,
        employerTotal: 0, otherTotal: 0},
      years: [{year: 2030, payslips: 130, fund: 130, toLaterYears: 0, fromEarlierYears: 0, notCovered: 0, noPayslip: 0,
        unexplained: 0, employee: 0, employer: 0, other: 0, fees: 0, pending: 0, valueDay: '2030-12-31', value: 131}],
      months: [
        {month: '2030-11', payslips: 130, fundDay: '2030-12-31', fund: 130, status: 'RECEIVED', lag: 1, difference: null},
        {month: '2031-01', payslips: 140, fundDay: null, fund: null, status: 'NOT_COVERED', lag: null, difference: null}],
      unmatched: []};
    http.expectOne('/api/salary').flush({...overview(), tfrCheck: check});
    http.expectOne('/api/pension-funds').flush([]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const card = el.querySelector('section[aria-labelledby=salary-tfr]') as HTMLElement;
    expect(card.querySelector('.verdict.bad')).toBeNull();
    expect(text(card.querySelector('.verdict'))).toContain('Every difference is explained by the statements');
    expect(text(card)).toContain('Import the fund\'s 2031 statement to check the months after 31 Dec 2030.');
    expect(text(card)).not.toContain('Your own contributions');
    expect(text(card.querySelector('.tfr-months summary'))).toContain('Month by month: 1 month');
    expect(text(el.querySelector('.tiles'))).toContain('Pension fund: TFR matches up to 31 Dec 2030');
  });

  it('has no TFR card without a statement of the fund', () => {
    const fixture = open();
    expect((fixture.nativeElement as HTMLElement).querySelector('section[aria-labelledby=salary-tfr]')).toBeNull();
  });

  it('answers at a glance: the last month, the last twelve months against the twelve before, raises, years', () => {
    const months = samplePayslips();
    months.forEach(m => m.bank = {transactionId: m.id, account: 'Conto Esempio', day: m.payDay!, amount: m.net, difference: 0});
    const year = (y: number, certificateId: number | null): SalaryYear => ({year: y, payslips: 0, gross: 0, net: 0,
      taxable: 0, incomeTax: 0, social: 0, regionalTax: 0, municipalTax: 0, tfrToFund: 0, tfrToTreasury: 0, overtime: 0,
      bonus: 0, thirteenthPay: 0, certificateId,
      checks: certificateId ? [{name: 'income', payslips: 100, certificate: 100, difference: 0}] : []});
    const fixture = TestBed.createComponent(SalaryPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/salary').flush({months, tfrToFund: 5000,
      years: [year(2023, 1), year(2024, 2), year(2025, null), year(2026, null)]});
    http.expectOne('/api/pension-funds').flush([]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const tiles = Array.from(el.querySelectorAll('.tile')).map(text);
    expect(tiles[0]).toContain('Net pay, November 2026');
    expect(tiles[0]).toContain('€2,000');
    expect(tiles[0]).toContain('Gross €2,500');
    expect(tiles[0]).toContain('In the bank on');
    // (6 x 2,400 + 6 x 2,500) x 80% and the thirteenth of 2025 (1,680), over twelve months
    expect(tiles[1]).toContain('Average net, last 12 months');
    expect(text(el.querySelectorAll('.tile strong')[1])).toBe('€2,100');
    expect(tiles[1]).toContain('Dec 2025 – Nov 2026: €1,960 a month, plus the thirteenth month spread over the 12 months (€140 a month)');
    // the twelve months before: 22,520 / 12 = 1,876.67
    expect(tiles[2]).toContain('▲ +€223 a month');
    expect(tiles[2]).toContain('+11.9% on €1,877 a month (Dec 2024 – Nov 2025)');
    // the certificate of 2025 is not there: one thing to look at (2026's comes next year)
    expect(tiles[3]).toContain('1 to look at');
    expect(tiles[3]).toContain('Bank: 42 of 42 payslips credited to the cent');
    expect(tiles[3]).toContain('CU: 2 of 2 match the payslips');
    expect(tiles[3]).toContain('CU missing: 2025');

    const raises = text(el.querySelector('section[aria-labelledby=salary-raises]'));
    expect(raises).toContain('Since October 2023: pay +€500 a month (+25.0%), net +€400 (+25.0%).');
    // the raises add up to the net in all: no drift between them
    expect(raises).not.toContain('Between the raises');
    const changes = Array.from(el.querySelectorAll('.raises > li .when')).map(text);
    expect(changes).toEqual(['June 2026', 'July 2025', 'October 2023']);
    expect(raises).toContain('Monthly pay €2,400 → €2,500 ▲ +€100 · +4.2%');
    expect(raises).toContain('Net of a month with no extras €1,920 → €2,000 ▲ +€80');
    expect(raises).toContain('Months of passage, paid partly at the new pay: May 2025, June 2025.');
    expect(raises).toContain('Starting point: monthly pay €2,000');

    const years = Array.from(el.querySelectorAll('.years > li > details')) as HTMLDetailsElement[];
    expect(years.map(y => spaced(y.querySelector('summary')))).toEqual([
      // 21,600 so far, one month at 2,000, the thirteenth grown to 1,750: about 25,400, 2,230 more than 2025
      '2026 in progress Full-year estimate: about €25,400 net ▲ about +€2,200 vs 2025',
      '2025 €23,120 net ▲ +€2,320 · +11.2%',
      '2024 €20,800 net',
      '2023 partial €7,400 net']);
    expect(text(years[0])).toContain('January–November: 11 months of 12. Compared with the same months of 2025.');
    expect(spaced(years[0])).toContain('Net so far = equals €21,600.00 ▲ +€2,080 · +10.7%');
    // the year as a sum: + gross, − what was withheld, = net; the TFR apart, out of the sum
    const lines = Array.from(years[1].querySelectorAll('app-pay-breakdown dl > div')).map(d => spaced(d));
    expect(lines[0]).toBe('Earnings (+)');
    expect(lines[1]).toMatch(/^Gross pay \+ plus €29,200.00/);
    expect(lines).toContain('Deductions (−)');
    expect(lines.find(l => l.startsWith('Income tax'))).toMatch(/^Income tax − minus €/);
    expect(lines.find(l => l.startsWith('Net pay'))).toMatch(/^Net pay = equals €23,120.00/);
    expect(lines.indexOf('Not in the net')).toBeGreaterThan(lines.findIndex(l => l.startsWith('Net pay')));
    expect(text(years[2])).toContain('Twelve months. Not compared: 2023 is not complete.');
    expect(text(years[3])).toContain('September–December: 4 months of 12, so it is not compared.');
    expect(text(years[0])).toContain('The CU of 2026 comes by March 2027.');
    expect(text(years[1])).toContain('The CU of 2025 is missing: import it to check the year.');
    // an estimate is not a fact: grey, said "about"
    expect(years[0].querySelector('summary .d')?.className).toContain('flat');
    // income tax and contributions are not good or bad: grey, with the arrow and the sign
    expect(years[1].querySelectorAll('.d.flat').length).toBe(3);
    // on a phone only the newest two years are open
    expect(years.map(y => y.open)).toEqual([true, true, false, false]);

    const chart = fixture.componentInstance.chart();
    expect(chart.series.map(s => s.name)).toEqual(['Net pay', 'Gross pay', 'Thirteenth month (net, paid apart)']);
    expect(chart.series[2].values.filter(v => v !== null)).toEqual([1400, 1400, 1680]);
    expect(chart.series[0].values[chart.labels.indexOf('2024-12')]).toBe(1600);
    expect(text(el.querySelector('section[aria-labelledby=salary-pension]')))
      .toContain('TFR paid into the fund by the payslips: €5,000');

    // the newest twelve payslips (and the December cut there with its thirteenth), all 42 on request
    const shown = Array.from(el.querySelectorAll('.months summary')).map(text);
    expect(shown.length).toBe(13);
    expect(shown[0]).toContain('November 2026');
    expect(shown.slice(-2).every(s => s.includes('December 2025'))).toBe(true);
    const all = el.querySelector('.months ~ button') as HTMLButtonElement;
    expect(text(all)).toBe('Show all 42 payslips');
    all.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.months summary').length).toBe(42);
    expect(el.querySelector('.months ~ button')).toBeNull();
  });

  it('the PDFs are imported on the import page: a link, no file box here', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    const link = el.querySelector('app-page-header a.btn');
    expect(text(link)).toBe('Import a file');
    expect(link?.getAttribute('href')).toBe('/import');
    expect(el.querySelector('input[type=file]')).toBeNull();
  });

  it('compares a pension fund with the payslips, then replaces its estimate', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    (el.querySelector('.funds button') as HTMLButtonElement).click();
    const estimate: PensionEstimate = {dryRun: true, fundId: 9, statementDay: '2026-04-02', statementValue: 450,
      statementContributed: 580, contributed: 430, fromPayslips: 430, difference: -150, monthlyRate: 0.02,
      yearlyRate: 0.268, rows: [
        {day: '2025-12-31', paidIn: 280, fromPayslips: true, contributed: 280, value: 280},
        {day: '2026-03-31', paidIn: 150, fromPayslips: true, contributed: 430, value: 447}]};
    const dry = http.expectOne('/api/salary/pension-estimate/9?dryRun=true');
    dry.flush(estimate);
    fixture.detectChanges();
    expect(text(el.querySelector('.funds'))).toContain('difference −');
    const replace = Array.from(el.querySelectorAll('.funds button')).find(b => text(b).startsWith('Replace')) as HTMLButtonElement;
    replace.click();
    http.expectOne('/api/salary/pension-estimate/9?dryRun=false').flush({...estimate, dryRun: false});
    fixture.detectChanges();
    expect(text(el.querySelector('.funds ~ [role=status]'))).toContain('2 months');
  });
});
