import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {MergeResult, RevolutMergeComponent} from './revolut-merge.component';

// made-up data only
function result(extra: Partial<MergeResult> = {}): MergeResult {
  return {dryRun: true, account: 'Revolut', product: 'Personal Account (EUR)',
    products: {'Personal Account (EUR)': 3875, 'Bills (EUR)': 274}, rows: 4149, matched: 1532, fresh: 2108,
    ambiguous: 1, skipped: {'product Bills (EUR)': 274}, firstFresh: '2021-08-20', lastFresh: '2026-10-14',
    freshIn: 1000, freshOut: 900, freshRows: [],
    ambiguousRows: [{line: 9, day: '2024-11-27', description: 'To pocket EUR Spare from EUR', amount: -10, currency: 'EUR'}],
    added: 0, ...extra};
}

describe('Merge a Revolut statement', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('checks first, says what is there and missing, then adds only the missing ones', () => {
    const fixture = TestBed.createComponent(RevolutMergeComponent);
    fixture.componentRef.setInput('accounts', ['Revolut', 'Intesa']);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.picked({0: new File(['x'], 'statement.csv'), length: 1, item: () => null} as unknown as FileList);
    page.check();
    const dry = http.expectOne('/api/imports/revolut/merge');
    const body = dry.request.body as FormData;
    expect(body.get('account')).toBe('Revolut');
    expect(body.get('dryRun')).toBe('true');
    dry.flush(result());
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(text(el.querySelector('.counts'))).toBe('Personal Account (EUR): 1532 already there, 2108 missing, 1 to look at by hand.');
    expect(el.querySelectorAll('#merge-product option').length).toBe(2);

    page.write();
    const real = http.expectOne('/api/imports/revolut/merge');
    expect((real.request.body as FormData).get('dryRun')).toBe('false');
    expect((real.request.body as FormData).get('product')).toBe('Personal Account (EUR)');
    real.flush(result({dryRun: false, added: 2108}));
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]'))).toBe('2108 movements added to Revolut.');
  });

  it('a savings statement replaces the estimate and checks the balance of every day', () => {
    const fixture = TestBed.createComponent(RevolutMergeComponent);
    fixture.componentRef.setInput('accounts', ['Deposito']);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.picked({0: new File(['x'], 'savings.csv'), length: 1, item: () => null} as unknown as FileList);
    page.check();
    const savings = {account: 'Deposito', product: 'Instant Access Savings (EUR)',
      products: {'Instant Access Savings (EUR)': 4}, rows: 4, matched: 2, fresh: 2, ambiguous: 0, skipped: {},
      ambiguousRows: [], estimateFrom: '2025-07-08'};
    http.expectOne('/api/imports/revolut/merge').flush(result({...savings}));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('it replaces the estimate of Deposito');

    page.write();
    http.expectOne('/api/imports/revolut/merge').flush(result({...savings, dryRun: false, added: 2, balanceDays: 3,
      balanceMismatches: 1, firstMismatch: {day: '2025-07-10', statement: 10500.7, account: 10400.7}}));
    fixture.detectChanges();
    expect(el.textContent).toContain('the estimate stopped there');
    expect(text(el.querySelector('.result [role=alert]'))).toContain('Balance checked on 3 days: 1 differ.');

    page.write();
    http.expectOne('/api/imports/revolut/merge').flush(result({...savings, dryRun: false, added: 0, balanceDays: 3,
      balanceMismatches: 0, firstMismatch: null}));
    fixture.detectChanges();
    expect(text(el.querySelector('.good'))).toBe('Balance checked against the statement on 3 days: every day the same, to the cent.');
  });

  it('a pocket into a new account; a refusal says why', () => {
    const fixture = TestBed.createComponent(RevolutMergeComponent);
    fixture.componentRef.setInput('accounts', ['Revolut']);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.picked({0: new File(['x'], 'statement.csv'), length: 1, item: () => null} as unknown as FileList);
    page.target = page.newAccount;
    page.name = 'Revolut';
    page.check();
    const req = http.expectOne('/api/imports/revolut/merge');
    expect((req.request.body as FormData).get('newAccount')).toBe('Revolut');
    req.flush({code: 'ACCOUNT_EXISTS', message: 'ACCOUNT_EXISTS'}, {status: 409, statusText: 'Conflict'});
    fixture.detectChanges();
    expect(text(fixture.nativeElement.querySelector('[role=alert]'))).toBe('There is already an account with this name.');
  });
});
