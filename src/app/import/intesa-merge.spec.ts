import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {IntesaMergeComponent, IntesaQuarter, IntesaResult, MAX_BYTES} from './intesa-merge.component';
import {MergeResult} from './revolut-merge.component';

// made-up data only
function merge(account: string, extra: Partial<MergeResult> = {}): MergeResult {
  return {dryRun: true, account, product: 'Current', products: {Current: 5}, rows: 5, matched: 1, fresh: 4,
    ambiguous: 0, skipped: {}, firstFresh: '2025-07-01', lastFresh: '2025-11-03', freshIn: 2234.56, freshOut: 1062.75,
    freshRows: [], ambiguousRows: [], added: 0, ...extra};
}

function quarter(extra: Partial<IntesaQuarter> = {}): IntesaQuarter {
  return {file: 'q4.pdf', quarter: '2025Q4', from: '2025-09-30', to: '2025-12-31', kind: 'IMAGE_AMOUNTS', ok: true,
    problems: [], sections: [
      {part: 'ACCOUNT', movements: 3, opening: 1234.56, debits: 1062.75, credits: 2000, bankDebits: 1062.75,
        bankCredits: 2000, closing: 2171.81, closingPrinted: true, totalsOk: true, balanceOk: true, chainOk: true,
        doubtful: []},
      {part: 'SALVADANAIO', movements: 0, opening: 100, debits: 0, credits: 0, bankDebits: 0, bankCredits: 0,
        closing: 100, closingPrinted: false, totalsOk: true, balanceOk: null, chainOk: null, doubtful: []}],
    ...extra};
}

function result(extra: Partial<IntesaResult> = {}): IntesaResult {
  const bad = quarter({file: 'q1.pdf', quarter: '2026Q1', kind: 'TEXT', ok: false, problems: ['TOTALS', 'DOUBTFUL'],
    sections: [{...quarter().sections[0], movements: 1, doubtful: [
      {day: '2026-01-05', page: 0, reason: 'AMOUNT_NOT_READABLE', description: 'Pagamento POS esempio'}]}]});
  return {dryRun: true, quarters: [quarter(), bad], quartersOk: 1, account: merge('Intesa'),
    salvadanaio: merge('Intesa Salvadanaio', {matched: 0, fresh: 1}), ...extra};
}

const pdf = (name: string, size = 10) => new File([new Uint8Array(size)], name, {type: 'application/pdf'});
const list = (...files: File[]) =>
  ({...files, length: files.length, item: (i: number) => files[i] ?? null}) as unknown as FileList;

describe('Merge Intesa Sanpaolo statements', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('checks every quarter first, shows what does not add up, then adds only the missing ones', () => {
    const fixture = TestBed.createComponent(IntesaMergeComponent);
    fixture.componentRef.setInput('accounts', ['Intesa', 'Revolut']);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.picked(list(pdf('q4.pdf'), pdf('q1.pdf')));
    page.check();
    const dry = http.expectOne('/api/imports/intesa/statements');
    const body = dry.request.body as FormData;
    expect(body.getAll('files').length).toBe(2);
    expect(body.get('account')).toBe('Intesa');
    expect(body.get('salvadanaioAccount')).toBe('Intesa Salvadanaio');
    expect(body.get('dryRun')).toBe('true');
    dry.flush(result());
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(text(el.querySelector('.result .counts'))).toBe('1 of 2 quarters add up.');
    const quarters = el.querySelectorAll('.quarters > li');
    expect(text(quarters[0].querySelector('.head'))).toBe('2025Q4 adds up · amounts as images');
    expect(text(quarters[0])).toContain('Account: 3 movements, from €1,234.56 to €2,171.81');
    expect(text(quarters[1].querySelector('.head'))).toBe('2026Q1 does not add up: not imported · text');
    expect(text(quarters[1].querySelector('.problems')))
      .toBe('the movements do not add up to the bank\'s totals; some lines cannot be read');
    expect(text(quarters[1].querySelector('details summary'))).toBe('1 doubtful lines');
    expect(text(quarters[1].querySelector('details li'))).toContain('amount not readable (page 1)');
    const counts = Array.from(el.querySelectorAll('.result > .counts')).map(text);
    expect(counts).toContain('Intesa: 1 already there, 4 missing, 0 to look at by hand.');
    expect(counts).toContain('Intesa Salvadanaio: 0 already there, 1 missing, 0 to look at by hand.');

    page.write();
    const real = http.expectOne('/api/imports/intesa/statements');
    expect((real.request.body as FormData).get('dryRun')).toBe('false');
    real.flush(result({dryRun: false, account: merge('Intesa', {dryRun: false, added: 4}),
      salvadanaio: merge('Intesa Salvadanaio', {dryRun: false, fresh: 1, added: 1})}));
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]')))
      .toBe('4 movements added to Intesa. 1 movements added to Intesa Salvadanaio.');
  });

  it('a new account; too many megabytes are stopped here; a refusal says why', () => {
    const fixture = TestBed.createComponent(IntesaMergeComponent);
    fixture.componentRef.setInput('accounts', []);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.picked(list(pdf('big.pdf', MAX_BYTES + 1)));
    page.check();
    http.expectNone('/api/imports/intesa/statements');
    fixture.detectChanges();
    expect(text(fixture.nativeElement.querySelector('[role=alert]')))
      .toBe('More than 20 MB at once: send the statements in two goes.');

    page.picked(list(pdf('q4.pdf')));
    page.name = 'Intesa';
    page.salvadanaio = 'intesa';
    page.check();
    const req = http.expectOne('/api/imports/intesa/statements');
    expect((req.request.body as FormData).get('newAccount')).toBe('Intesa');
    req.flush({code: 'SAME_ACCOUNT', message: 'SAME_ACCOUNT'}, {status: 400, statusText: 'Bad Request'});
    fixture.detectChanges();
    expect(text(fixture.nativeElement.querySelector('[role=alert]')))
      .toBe('The Salvadanaio needs an account other than the main one.');
  });
});
