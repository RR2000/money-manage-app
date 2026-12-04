import {TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {SalaryPageComponent} from './salary-page.component';
import {PensionEstimate, SalaryImport, SalaryMonth, SalaryOverview} from './salary.service';

// made-up data only
function month(extra: Partial<SalaryMonth>): SalaryMonth {
  return {id: 1, employer: 'Esempio Servizi', year: 2025, month: 12, thirteenth: false, payDay: '2025-12-18',
    gross: 2000, deductions: 453.8, net: 1546.2, taxable: 1816.2, incomeTax: 270, social: 183.8, regionalTax: 0,
    municipalTax: 0, tfrToFund: 140, tfrToTreasury: 0, overtime: 0, bonus: 0, thirteenthPay: 0, benefits: 0,
    bank: null, netOfPayDay: 1546.2, ...extra};
}

function overview(): SalaryOverview {
  const bankDec = {transactionId: 7, account: 'Conto Esempio', day: '2025-12-18', amount: 3046.2, difference: 0};
  return {
    months: [
      month({id: 1, bank: bankDec, netOfPayDay: 3046.2}),
      month({id: 2, thirteenth: true, net: 1500, gross: 2000, thirteenthPay: 2000, bank: bankDec, netOfPayDay: 3046.2}),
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

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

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
    expect(text(el.querySelector('.tiles'))).toContain('1,696.25');
    const months = Array.from(el.querySelectorAll('.months summary')).map(text);
    expect(months.length).toBe(3);
    expect(months[0]).toContain('March 2026');
    expect(months[0]).toContain('differs from the net by');
    expect(months[1]).toContain('thirteenth month');
    expect(months[1]).toContain('credited together with the other payslip');
    const years = Array.from(el.querySelectorAll('.years > li')).map(text);
    expect(years[0]).toContain('No yearly certificate');
    expect(years[1]).toContain('Employment income');
    expect(el.querySelectorAll('.years .checks li.bad').length).toBe(1);
    expect(text(el.querySelector('.years .checks li.bad'))).toContain('Income tax withheld');
    expect(el.querySelector('app-chart')).not.toBeNull();
  });

  it('checks the files first, then adds only what is new', () => {
    const fixture = open();
    const page = fixture.componentInstance;
    page.picked({0: new File(['x'], '2026-04.pdf'), length: 1, item: () => null} as unknown as FileList);
    page.check();
    const dry = http.expectOne('/api/salary/import');
    expect((dry.request.body as FormData).get('dryRun')).toBe('true');
    const result: SalaryImport = {dryRun: true, payslipsAdded: 1, certificatesAdded: 0, files: [
      {name: '2026-04.pdf', kind: 'PAYSLIP', period: '2026-04', status: 'NEW', gross: 2000, net: 1600, problems: []},
      {name: 'x.pdf', kind: null, period: null, status: 'UNREADABLE', gross: null, net: null, problems: []}]};
    dry.flush(result);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const files = Array.from(el.querySelectorAll('.files li')).map(text);
    expect(files[0]).toContain('April 2026');
    expect(files[0]).toContain('new');
    expect(files[1]).toContain('not a payslip or a certificate that can be read');

    page.write();
    const real = http.expectOne('/api/salary/import');
    expect((real.request.body as FormData).get('dryRun')).toBe('false');
    real.flush({...result, dryRun: false});
    http.expectOne('/api/salary').flush(overview());
    http.expectOne('/api/pension-funds').flush([]);
    fixture.detectChanges();
    expect(text(el.querySelector('section[aria-labelledby=salary-import] [role=status]')))
      .toBe('1 payslip and 0 certificates added.');
    expect(el.querySelector('.files')).toBeNull();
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
