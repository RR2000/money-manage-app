import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {HypeMergeComponent, HypeResult} from './hype-merge.component';

// made-up data only
function result(extra: Partial<HypeResult> = {}): HypeResult {
  return {dryRun: true, filesOk: 1, files: [
    {file: 'hype-2020.pdf', format: 'YEARLY', from: '2019-12-31', to: '2020-12-21', opening: 100, closing: 1000,
      totalIn: null, totalOut: null, movements: 3, sum: 900, ok: true, error: null},
    {file: 'altro.pdf', format: null, from: null, to: null, opening: null, closing: null, totalIn: null, totalOut: null,
      movements: 0, sum: null, ok: false, error: 'UNREADABLE'}],
    opening: null,
    account: {dryRun: true, account: 'Hype', product: 'Current', products: {Current: 3}, rows: 3, matched: 1, fresh: 2,
      ambiguous: 0, skipped: {}, firstFresh: '2020-01-02', lastFresh: '2020-02-10', freshIn: 1000, freshOut: 100,
      freshRows: [], ambiguousRows: [], added: 0},
    ...extra};
}

describe('Merge a Hype statement', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('checks every file first, says which add up, then adds only the missing movements', () => {
    const fixture = TestBed.createComponent(HypeMergeComponent);
    fixture.componentRef.setInput('accounts', ['Hype']);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.picked({0: new File(['x'], 'hype-2020.pdf'), length: 1, item: () => null} as unknown as FileList);
    page.check();
    const dry = http.expectOne('/api/imports/hype/statements');
    expect((dry.request.body as FormData).get('account')).toBe('Hype');
    expect((dry.request.body as FormData).get('dryRun')).toBe('true');
    dry.flush(result());
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const files = Array.from(el.querySelectorAll('.files li')).map(text);
    expect(files[0]).toContain('3 movements');
    expect(files[1]).toContain('not a Hype statement that can be read');
    expect(text(el.querySelector('.counts'))).toBe('Hype: 1 already there, 2 missing, 0 to look at by hand.');

    page.write();
    const real = http.expectOne('/api/imports/hype/statements');
    expect((real.request.body as FormData).get('dryRun')).toBe('false');
    const written = result({dryRun: false});
    written.account = {...written.account!, dryRun: false, added: 2, balanceDays: 3, balanceMismatches: 0, firstMismatch: null};
    real.flush(written);
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]'))).toBe('2 movements added to Hype.');
    expect(text(el.querySelector('.good'))).toContain('every day the same');
  });

  it('reads a list of movements: its totals, the opening check, the rows never added', () => {
    const fixture = TestBed.createComponent(HypeMergeComponent);
    fixture.componentRef.setInput('accounts', ['Hype']);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.picked({0: new File(['x'], 'lista.pdf'), length: 1, item: () => null} as unknown as FileList);
    page.check();
    const listed = result({
      files: [{file: 'lista.pdf', format: 'MOVEMENTS', from: '2019-11-15', to: '2020-12-21', opening: null, closing: null,
        totalIn: 1120, totalOut: 125, movements: 6, sum: 995, ok: true, error: null},
        {file: 'estratto.pdf', format: 'YEARLY', from: '2019-12-31', to: '2020-12-21', opening: 100, closing: 1000,
          totalIn: null, totalOut: null, movements: 3, sum: 900, ok: false, error: 'OVERLAPS'}],
      opening: {accountFirst: '2020-01-02', accountOpening: 100, fromFiles: 100, matches: true}});
    listed.account = {...listed.account!, matched: 3, fresh: 2, ambiguous: 1,
      ambiguousRows: [{line: 4, day: '2020-01-20', description: 'Bonifico in uscita', amount: -5, currency: 'EUR'}]};
    http.expectOne('/api/imports/hype/statements').flush(listed);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const files = Array.from(el.querySelectorAll('.files li')).map(text);
    expect(files[0]).toContain('List of movements');
    expect(files[0]).toContain('6 movements');
    expect(files[1]).toContain('another file sent with it already has these days');
    expect(el.querySelectorAll('.files li.skip').length).toBe(1);
    expect(text(el.querySelector('.good'))).toContain('Opening balance checked');
    expect(text(el.querySelector('details'))).toContain('they are not added');
    expect(text(el.querySelector('details .rows'))).toContain('Bonifico in uscita');
    expect(el.querySelector('button.add.primary')).not.toBeNull();
  });
});
