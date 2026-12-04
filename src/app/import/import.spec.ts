import {TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {ImportPageComponent, parseAmount} from './import-page.component';
import {ImportFilesComponent} from './import-files.component';
import {DetectedFile, HypeResult, MergeResult, PensionStatementsImport, RecentImport} from './import-types';
import {I18nService} from '../i18n/i18n.service';

// made-up data only
function detected(file: string, extra: Partial<DetectedFile> = {}): DetectedFile {
  return {file, kind: null, sure: false, others: [], account: null, reason: 'UNKNOWN', ...extra};
}

/** a made-up page id, as the server gives it with each account */
const pid = (name: string) => 'p-' + name.toLowerCase().replace(/\s+/g, '-');

function into(name: string | null, extra: Partial<NonNullable<DetectedFile['account']>> = {}): DetectedFile['account'] {
  const a = {name, id: name ? pid(name) : null, suggestedNew: null, candidates: name ? [name] : [], fixed: false, ...extra};
  return {...a, candidateIds: extra.candidateIds ?? a.candidates.map(pid)};
}

function merge(extra: Partial<MergeResult> = {}): MergeResult {
  return {dryRun: true, account: 'Revolut prova', product: 'Current', products: {Current: 228}, rows: 228, matched: 126,
    fresh: 94, ambiguous: 8, skipped: {}, firstFresh: '2026-10-01', lastFresh: '2026-11-30', freshIn: 1610.01,
    freshOut: 1295.69, freshRows: [], added: 0,
    ambiguousRows: [{line: 3, day: '2026-10-02', description: 'Caffe di prova', amount: -1.2, currency: 'EUR'}], ...extra};
}

const file = (name: string, content = 'x') => new File([content], name);
const tick = () => new Promise(r => setTimeout(r));
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const form = (req: TestRequest) => req.request.body as FormData;
const rowsOf = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('li.row'));
const allButton = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('button.all')!;
const button = (el: Element, label: string) =>
  Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(b => text(b).startsWith(label));

function choose(select: HTMLSelectElement | null, value: string): void {
  select!.value = value;
  select!.dispatchEvent(new Event('change'));
}

describe('Import', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // import by e-mail: off for these accounts
    http.match('/api/inbound-mail/imports').forEach(r => r.flush(null, {status: 404, statusText: 'Not Found'}));
    http.verify();
  });

  const accountsCall = () => http.expectOne('/api/banks/transactions/accounts');
  const recentCall = (limit = '4') =>
    http.expectOne(r => r.url === '/api/imports/recent' && r.params.get('limit') === limit);

  function open(accounts: string[] = ['Conto di prova'], recent: RecentImport[] = []) {
    const fixture = TestBed.createComponent(ImportPageComponent);
    fixture.detectChanges();
    accountsCall().flush(accounts);
    recentCall().flush(recent);
    fixture.detectChanges();
    const files = fixture.debugElement.query(By.directive(ImportFilesComponent)).componentInstance as ImportFilesComponent;
    const el = fixture.nativeElement as HTMLElement;
    /** files dropped, the server's answer, the page drawn again */
    const drop = (list: File[], found: DetectedFile[]) => {
      files.add(list);
      fixture.detectChanges();
      const call = http.expectOne('/api/imports/detect');
      expect(form(call).getAll('files').length).toBe(list.length);
      call.flush({files: found});
      fixture.detectChanges();
    };
    return {fixture, page: fixture.componentInstance, el, files, drop};
  }

  it('one card to add files, the recent imports, the balances; an empty account offers sample data', () => {
    const fixture = TestBed.createComponent(ImportPageComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(text(el.querySelector('h1'))).toBe('Import files');
    expect(text(el.querySelector('app-page-header .sub')))
      .toBe('Bank statements, files from apps and payslips: each one is recognised by what is inside.');
    expect(Array.from(el.querySelectorAll('h2')).map(text)).toEqual(['Add files', 'Recent imports', "Today's balances"]);
    accountsCall().flush([]);
    recentCall().flush([]);
    fixture.detectChanges();
    expect(text(el.querySelector('.sample app-sample-data button'))).toBe('Load sample data');
    expect(text(el.querySelector('app-import-recent app-load-state'))).toContain('No import yet');
    // first what they are, then where to put them; the file input is hidden behind a button in the app's words
    const mode = el.querySelector<HTMLSelectElement>('#import-mode')!;
    expect(text(el.querySelector('label[for=import-mode]'))).toBe('What they are');
    expect(text(mode.options[0])).toBe('Recognise them (recommended)');
    expect(Array.from(mode.querySelectorAll('optgroup')).map(g => g.label)).toEqual(['Bank', 'Investments', 'Salary', 'Crypto']);
    expect(Array.from(mode.options).map(text)).toContain('Hype: statements or list of movements (PDF)');
    expect(Array.from(mode.options).map(text)).toContain('Degiro: portfolio, check only (CSV)');
    const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
    expect(input.multiple).toBe(true);
    expect(input.accept).toBe('');
    expect(input.classList).toContain('sr-only');
    expect(text(button(el, 'Choose the files'))).toBe('Choose the files');
    expect(text(el.querySelector('.drop-title'))).toBe('Drop the files here');
  });

  it('the files dropped are recognised, then each one is checked: sure, fixed, unknown', () => {
    const {fixture, el, files} = open(['Revolut prova', 'Unicredit']);
    files.add([file('revolut.csv'), file('unicredit.csv'), file('photo.png')]);
    fixture.detectChanges();
    expect(rowsOf(el).map(r => text(r.querySelector('[role=status]')))).toEqual(['Recognising...', 'Recognising...', 'Recognising...']);
    expect(text(allButton(el))).toBe('Wait: checking the files...');
    expect(allButton(el).disabled).toBe(true);
    http.expectOne('/api/imports/detect').flush({files: [
      detected('revolut.csv', {kind: 'REVOLUT', sure: true, reason: null, account: into('Revolut prova')}),
      detected('unicredit.csv', {kind: 'UNICREDIT', sure: true, reason: null, account: into('Unicredit', {fixed: true})}),
      detected('photo.png')]});
    fixture.detectChanges();
    expect(rowsOf(el).filter(r => text(r.querySelector('[role=status]')) === 'Checking...').length).toBe(2);
    const rev = http.expectOne('/api/imports/revolut/merge');
    expect(form(rev).get('dryRun')).toBe('true');
    expect(form(rev).get('account')).toBe('Revolut prova');
    const uni = http.expectOne('/api/banks/transactions/Unicredit/upload');
    expect(form(uni).get('dryRun')).toBe('true');
    expect(form(uni).get('multipartFile')).toBeTruthy();
    rev.flush(merge());
    uni.flush({dryRun: true, bank: 'Unicredit', accounts: ['Unicredit'], rows: 5, existing: 2, fresh: 3,
      firstDay: '2026-11-01', lastDay: '2026-11-20'});
    fixture.detectChanges();

    const [r1, r2, r3] = rowsOf(el);
    expect(text(r1.querySelector('.kind'))).toBe('Revolut: account statement (CSV)');
    // ready: the tick, nothing asked of the user
    expect(r1.querySelector('.kind.sure')).not.toBeNull();
    expect(r1.classList).not.toContain('turn');
    expect(r1.querySelector('.tag')).toBeNull();
    expect(text(r1.querySelector('.into'))).toBe('Into Revolut prova · Change · revolut.csv');
    expect(text(r1.querySelector('.lead'))).toBe('94 new, 126 already there, 8 to look at by hand');
    expect(text(r1)).toContain('The new ones go from 1 Oct 2026 to 30 Nov 2026: €1,610.01 in, €1,295.69 out.');
    const look = r1.querySelector<HTMLDetailsElement>('details.look')!;
    expect(look.open).toBe(false);
    expect(text(look.querySelector('summary'))).toBe("8 not added: look at them in the account's movements");
    expect(look.querySelector('a')?.getAttribute('href')).toBe('/accounts/p-revolut-prova');
    expect(text(r2.querySelector('.into'))).toBe('Into Unicredit (named in the file)');
    expect(button(r2, 'Change')).toBeUndefined();
    expect(text(r2.querySelector('.lead'))).toBe('3 new, 2 already there');
    expect(text(r2)).toContain('5 movements in the file, from 1 Nov 2026 to 20 Nov 2026.');
    expect(text(r3.querySelector('.kind'))).toBe('Not recognised');
    expect(text(r3.querySelector('label'))).toBe('What it is');
    expect(text(r3.querySelector('select option'))).toBe('Choose what it is...');
    expect(button(r3, 'Import')).toBeUndefined();
    expect(r3.classList).toContain('turn');
    expect(text(r3.querySelector('.tag'))).toBe('Your turn');
    expect(text(button(r3, 'Remove'))).toBe('Remove · photo.png');
    expect(text(el.querySelector('.summary'))).toBe('Ready: 97 movements from 2 files. Still to do: 1 choice.');
    expect(text(allButton(el))).toBe('Import 2 files (97 movements)');
    expect(allButton(el).disabled).toBe(false);

    // the account changed: the same file checked again into the other one
    button(r1, 'Change')!.click();
    fixture.detectChanges();
    choose(rowsOf(el)[0].querySelector('select'), 'Unicredit');
    fixture.detectChanges();
    expect(form(http.expectOne('/api/imports/revolut/merge')).get('account')).toBe('Unicredit');
  });

  it('several accounts could fit: the best one is checked, but it waits for a yes before the bulk import', () => {
    const {fixture, el, drop} = open(['Revolut prova', 'Revolut Bills']);
    drop([file('revolut.csv')], [detected('revolut.csv', {kind: 'REVOLUT', reason: 'SEVERAL_ACCOUNTS',
      account: into('Revolut prova', {candidates: ['Revolut prova', 'Revolut Bills']})})]);
    const dry = http.expectOne('/api/imports/revolut/merge');
    expect(form(dry).get('account')).toBe('Revolut prova');
    dry.flush(merge());
    fixture.detectChanges();
    const row = rowsOf(el)[0];
    expect(text(row.querySelector('label'))).toBe('Into which account?');
    expect(text(row.querySelector('.flagged'))).toBe('More than one account could fit. Is it this one?');
    expect(row.querySelector<HTMLSelectElement>('select')!.value).toBe('Revolut prova');
    expect(text(el.querySelector('.summary'))).toBe('Nothing ready to import yet. Still to do: 1 account to confirm.');
    expect(text(allButton(el))).toBe('Nothing to import yet');
    expect(allButton(el).disabled).toBe(true);
    // it waits for the user: the accent, the tag, no tick, the yes as the one filled button, and why the import waits
    expect(row.classList).toContain('turn');
    expect(text(row.querySelector('.tag'))).toBe('Your turn');
    expect(row.querySelector('.kind.sure')).toBeNull();
    expect(Array.from(row.querySelectorAll('button.primary')).map(text)).toEqual(['Yes, Revolut prova']);
    const imp = button(row, 'Import this file')!;
    expect(imp.disabled).toBe(true);
    expect(text(row.querySelector('#' + imp.getAttribute('aria-describedby')))).toBe('Confirm the account first.');

    button(row, 'Yes, Revolut prova')!.click();
    fixture.detectChanges();
    expect(text(rowsOf(el)[0].querySelector('.into'))).toBe('Into Revolut prova · Change · revolut.csv');
    expect(text(el.querySelector('.summary'))).toBe('Ready: 94 movements from 1 file.');
    expect(text(allButton(el))).toBe('Import 1 file (94 movements)');
    expect(rowsOf(el)[0].classList).not.toContain('turn');
    expect(rowsOf(el)[0].querySelector('.kind.sure')).not.toBeNull();
  });

  it('a kind chosen at the top is forced on every file, and choosing another checks them again', async () => {
    const {fixture, el, drop} = open();
    choose(el.querySelector('#import-mode'), 'DEGIRO_TRANSACTIONS');
    fixture.detectChanges();
    drop([file('Transactions.csv', 'Data,Ora,Prodotto,ISIN')], [detected('Transactions.csv')]);
    expect(text(rowsOf(el)[0].querySelector('.kind'))).toBe('Degiro: transactions (CSV)');
    await tick();
    const check = http.expectOne('/api/brokers/transactions/check');
    expect(check.request.body).toContain('ISIN');
    expect(check.request.headers.get('Content-Type')).toBe('text/csv');
    const row = {id: 0, datetime: '2026-11-03T13:00:00.000+00:00', isin: 'IE0000000011', description: 'ETF FINTO',
      quantity: 5, price: 80.13, fee: 2, currency: 'EUR', feeCurrency: 'EUR', orderId: 'o-9'};
    check.flush({rows: 3, matched: 2, fresh: 1, freshRows: [], lookalikes: [{fresh: row, there: {...row, id: 7, price: 80.12}}],
      conversions: [], fileFrom: '2026-11-03', fileTo: '2026-11-04', thereFrom: '2021-03-01', thereTo: '2026-11-03'});
    fixture.detectChanges();
    expect(text(el.querySelector('.lead'))).toBe('1 new, 2 already there');
    expect(text(el.querySelector('app-import-preview .bad'))).toContain('1 new rows look like rows already here');
    expect(text(el.querySelector('.summary'))).toBe('Ready: 1 trade from 1 file.');
    // not movements: the files only
    expect(text(allButton(el))).toBe('Import 1 file');

    choose(el.querySelector('#import-mode'), 'DEGIRO_PORTFOLIO');
    fixture.detectChanges();
    expect(text(el.querySelector('.note'))).toBe('Checked again as: Degiro: portfolio, check only (CSV).');
    expect(text(rowsOf(el)[0].querySelector('.kind'))).toBe('Degiro: portfolio (check only)');
    await tick();
    http.expectOne('/api/brokers/transactions/reconcile').flush({mismatches: 0, rows: []});
  });

  it('an unknown file is never imported; once its kind is chosen it is checked', () => {
    const {fixture, el, drop} = open();
    drop([file('notes.txt')], [detected('notes.txt')]);
    expect(text(el.querySelector('.summary'))).toBe('Nothing ready to import yet. Still to do: 1 choice.');
    expect(text(rowsOf(el)[0])).toContain('Choose what it is, or remove it.');
    choose(rowsOf(el)[0].querySelector('select'), 'UNICREDIT');
    fixture.detectChanges();
    const dry = http.expectOne('/api/banks/transactions/Unicredit/upload');
    expect(form(dry).get('dryRun')).toBe('true');
    // the bank was chosen by the user: the text says to check it
    dry.flush({code: 'FILE_UNREADABLE', bank: 'Unicredit', message: 'bad header'}, {status: 400, statusText: 'Bad Request'});
    fixture.detectChanges();
    expect(text(rowsOf(el)[0].querySelector('[role=alert]')))
      .toBe('The file could not be read as an export of Unicredit: check the bank chosen and the file.');
    expect(text(el.querySelector('.summary'))).toBe('Nothing ready to import yet. 1 with an error.');
    button(rowsOf(el)[0], 'Remove')!.click();
    fixture.detectChanges();
    expect(rowsOf(el).length).toBe(0);
  });

  it('two kinds as likely: the first is checked, a yes or another kind before it can be imported', () => {
    const {fixture, el, drop} = open(['Conto di prova']);
    drop([file('statement.csv')], [detected('statement.csv', {kind: 'REVOLUT', others: ['REVOLUT_CRYPTO'],
      reason: 'SEVERAL_KINDS', account: into(null, {suggestedNew: 'Revolut'})})]);
    const dry = http.expectOne('/api/imports/revolut/merge');
    expect(form(dry).get('newAccount')).toBe('Revolut');
    expect(form(dry).get('account')).toBeNull();
    dry.flush(merge({account: 'Revolut', matched: 0, ambiguous: 0, ambiguousRows: []}));
    fixture.detectChanges();
    const row = rowsOf(el)[0];
    expect(row.querySelector('.kind.flag')).not.toBeNull();
    expect(text(row.querySelector('label'))).toBe('Is it this kind of file?');
    expect(text(button(row, 'Yes,'))).toBe('Yes, Revolut: account statement (CSV)');
    expect(row.querySelector<HTMLInputElement>('input[type=text]')!.value).toBe('Revolut');
    expect(text(el.querySelector('.summary'))).toBe('Nothing ready to import yet. Still to do: 1 choice.');
    expect(Array.from(row.querySelectorAll('button.primary')).map(text)).toEqual(['Yes, Revolut: account statement (CSV)']);
    const imp = button(row, 'Import this file')!;
    expect(text(row.querySelector('#' + imp.getAttribute('aria-describedby')))).toBe('Choose what it is first.');

    choose(row.querySelector('select'), 'REVOLUT_CRYPTO');
    fixture.detectChanges();
    const crypto = http.expectOne('/api/crypto/import');
    expect(form(crypto).get('source')).toBe('REVOLUT');
    expect(form(crypto).get('dryRun')).toBe('true');
    crypto.flush({dryRun: true, source: 'REVOLUT', rows: 8, existing: 0, fresh: 8, byKind: {DEPOSIT: 1, SELL: 2},
      firstFresh: '2022-11-15', lastFresh: '2026-08-31', added: 0});
    fixture.detectChanges();
    const now = rowsOf(el)[0];
    expect(text(now.querySelector('.kind'))).toBe('Crypto: Revolut statement (CSV)');
    expect(now.querySelector('.into, input[type=text]')).toBeNull();
    expect(text(now)).toContain('deposited 1 · sold 2');
    expect(text(el.querySelector('.summary'))).toBe('Ready: 8 crypto movements from 1 file.');
  });

  it('the Hype files of one account go in one request, shown as one row, with the opening check', () => {
    const {fixture, el, drop} = open(['Hype']);
    drop([file('hype-2020.pdf'), file('lista.pdf')], [
      detected('hype-2020.pdf', {kind: 'HYPE_YEARLY', sure: true, reason: null, account: into('Hype')}),
      detected('lista.pdf', {kind: 'HYPE_LIST', sure: true, reason: null, account: into('Hype')})]);
    expect(rowsOf(el).length).toBe(1);
    const dry = http.expectOne('/api/imports/hype/statements');
    expect(form(dry).getAll('files').map(f => (f as File).name)).toEqual(['hype-2020.pdf', 'lista.pdf']);
    expect(form(dry).get('account')).toBe('Hype');
    expect(form(dry).get('dryRun')).toBe('true');
    const result: HypeResult = {dryRun: true, filesOk: 2, opening: {accountFirst: '2020-01-01', accountOpening: 314.32,
      fromFiles: 314.32, matches: true}, account: merge({account: 'Hype', matched: 0, ambiguous: 0, ambiguousRows: []}),
    files: [
      {file: 'hype-2020.pdf', format: 'YEARLY', from: '2020-01-01', to: '2020-12-31', opening: 314.32, closing: 500,
        totalIn: null, totalOut: null, movements: 40, sum: null, ok: true, error: null},
      {file: 'lista.pdf', format: 'MOVEMENTS', from: '2021-01-01', to: '2021-06-30', opening: null, closing: null,
        totalIn: 100, totalOut: 50, movements: 54, sum: null, ok: true, error: null},
      {file: 'lista-bis.pdf', format: 'MOVEMENTS', from: '2021-01-01', to: '2021-03-31', opening: null, closing: null,
        totalIn: 10, totalOut: 5, movements: 9, sum: null, ok: false, error: 'OVERLAPS'}]};
    dry.flush(result);
    fixture.detectChanges();
    const row = rowsOf(el)[0];
    expect(Array.from(row.querySelectorAll('.names .name')).map(text)).toEqual(['hype-2020.pdf', 'lista.pdf']);
    expect(text(row.querySelector('.kind'))).toBe('Hype: statements or list of movements (PDF)');
    expect(text(row.querySelector('app-import-preview .good'))).toBe('Opening balance matches the account: €314.32.');
    expect(row.querySelectorAll('.files li').length).toBe(3);
    expect(text(row.querySelectorAll('.files li')[2])).toContain('Skipped: the other file already covers these days.');
    expect(text(button(row, 'Import these files'))).toBe('Import these files');
    expect(text(allButton(el))).toBe('Import 2 files (94 movements)');
  });

  it('the statements of a pension fund go in one request into the fund, each year said with its status', () => {
    const {fixture, el, drop} = open([]);
    drop([file('statement-2030.pdf'), file('statement-2031.pdf')], [
      detected('statement-2030.pdf', {kind: 'PENSION_FUND_STATEMENT', sure: true, reason: null, account: null}),
      detected('statement-2031.pdf', {kind: 'PENSION_FUND_STATEMENT', sure: true, reason: null, account: null})]);
    expect(rowsOf(el).length).toBe(1);
    const dry = http.expectOne('/api/pension-funds/statements');
    expect(form(dry).getAll('files').map(f => (f as File).name)).toEqual(['statement-2030.pdf', 'statement-2031.pdf']);
    expect(form(dry).get('dryRun')).toBe('true');
    const result: PensionStatementsImport = {dryRun: true, fundId: 3, fund: 'Fondo Esempio', newFund: false,
      statementsAdded: 1, movementsAdded: 14, movementsThere: 12, files: [
        {name: 'statement-2030.pdf', year: 2030, day: '2030-12-31', status: 'THERE', value: 3000, tfrInYear: 1800,
          movements: 12, movementsAdded: 0, movementsThere: 12, problems: []},
        {name: 'statement-2031.pdf', year: 2031, day: '2031-12-31', status: 'NEW', value: 6000, tfrInYear: 2000,
          movements: 14, movementsAdded: 14, movementsThere: 0, problems: []}]};
    dry.flush(result);
    fixture.detectChanges();
    const row = rowsOf(el)[0];
    expect(text(row.querySelector('.kind'))).toBe('Pension fund statement (PDF)');
    expect(text(row.querySelector('app-import-preview'))).toContain('Into the fund Fondo Esempio');
    const files = Array.from(row.querySelectorAll('.files li')).map(text);
    expect(files[0]).toContain('Statement 2030 · already there');
    expect(files[1]).toContain('Statement 2031 · new · worth €6,000.00 on 31 Dec 2031 · 14 operations to add');
    expect(text(el.querySelector('.summary'))).toBe('Ready: 1 pension fund statement from 2 files.');
    expect(text(allButton(el))).toBe('Import 2 files');
  });

  it('a Degiro portfolio is only compared: no account, no import, not counted', async () => {
    const {fixture, el, drop} = open();
    drop([file('Portfolio.csv', 'Prodotto,Symbol/ISIN,Quantita')], [detected('Portfolio.csv',
      {kind: 'DEGIRO_PORTFOLIO', sure: true, reason: null})]);
    await tick();
    const call = http.expectOne('/api/brokers/transactions/reconcile');
    expect(call.request.body).toContain('ISIN');
    call.flush({mismatches: 1, rows: [
      {isin: 'IE0000000011', name: 'ETF FINTO MONDO', broker: 4, money: 5, difference: 1},
      {isin: 'LU0000000022', name: 'ALTRO ETF', broker: 10, money: 10, difference: 0}]});
    fixture.detectChanges();
    const row = rowsOf(el)[0];
    expect(text(row.querySelector('.kind'))).toBe('Degiro: portfolio (check only)');
    // a neutral badge: nothing to import, nothing to do
    expect(row.querySelector('.kind.sure, .kind.flag, .kind.unknown')).toBeNull();
    expect(row.classList).not.toContain('turn');
    expect(row.querySelector('.into')).toBeNull();
    // what it is for, right under the name
    expect(text(row.querySelector('.only'))).toBe('Nothing to import: this file is only compared.');
    expect(text(row.querySelector('app-import-preview .bad'))).toBe('1 difference with your holdings.');
    const details = row.querySelector<HTMLDetailsElement>('details')!;
    expect(details.open).toBe(false);
    expect(text(details.querySelector('summary'))).toBe('See each security');
    expect(text(details.querySelector('li.off'))).toContain('In the file: 4 · here: 5');
    expect(text(details.querySelector('li.off'))).not.toContain('difference');
    expect(button(row, 'Import')).toBeUndefined();
    expect(text(el.querySelector('.summary'))).toBe('Nothing ready to import yet.');
    expect(text(allButton(el))).toBe('Nothing to import yet');
  });

  it('nothing is written before the import: only the dry run, and the import waits for it', () => {
    const {el, drop} = open(['Revolut prova']);
    drop([file('revolut.csv')], [detected('revolut.csv', {kind: 'REVOLUT', sure: true, reason: null,
      account: into('Revolut prova')})]);
    expect(form(http.expectOne('/api/imports/revolut/merge')).get('dryRun')).toBe('true');
    http.expectNone('/api/imports/revolut/merge');
    // the dry run is still going: the import waits
    expect(allButton(el).disabled).toBe(true);
  });

  it('the import of all: dryRun=false after the click, the result under the file, then the history read again', async () => {
    const {fixture, el, drop} = open(['Revolut prova']);
    drop([file('revolut.csv')], [detected('revolut.csv', {kind: 'REVOLUT', sure: true, reason: null,
      account: into('Revolut prova')})]);
    http.expectOne('/api/imports/revolut/merge').flush(merge());
    fixture.detectChanges();
    http.expectNone('/api/imports/revolut/merge');
    allButton(el).click();
    fixture.detectChanges();
    expect(text(rowsOf(el)[0].querySelector('[role=status]'))).toBe('Importing...');
    const real = http.expectOne('/api/imports/revolut/merge');
    expect(form(real).get('dryRun')).toBe('false');
    expect(form(real).get('account')).toBe('Revolut prova');
    expect(form(real).get('product')).toBe('Current');
    real.flush(merge({dryRun: false, added: 94, balanceDays: 30, balanceMismatches: 0}));
    await tick();
    fixture.detectChanges();
    const row = rowsOf(el)[0];
    expect(text(row.querySelector('.good'))).toBe('Imported: 94 added, 8 to look at');
    expect(text(row)).toContain('Balance checked against the statement on 30 days');
    expect(row.querySelector('a')?.getAttribute('href')).toBe('/accounts/p-revolut-prova');
    // an imported row is only hidden from the list
    expect(button(row, 'Remove')).toBeUndefined();
    expect(text(button(row, 'Hide'))).toBe('Hide · revolut.csv');
    expect(text(el.querySelector('.note'))).toBe('Import done: the result is under each file.');
    recentCall().flush([{id: 3, at: '2026-12-04T12:55:01Z', kind: 'REVOLUT', files: 1, fileNames: ['revolut.csv'],
      account: 'Revolut prova', added: 94, matched: 126, ambiguous: 8, ok: true, note: null}]);
    accountsCall().flush(['Revolut prova']);
    fixture.detectChanges();
    expect(text(el.querySelector('app-import-recent li .result'))).toBe('94 added, 8 to look at');
    button(rowsOf(el)[0], 'Hide')!.click();
    fixture.detectChanges();
    expect(rowsOf(el).length).toBe(0);
  });

  it('the recent imports: when, which files, what, where, the result; all of them on request', () => {
    const recent: RecentImport[] = [
      {id: 5, at: '2026-12-04T12:49:00Z', kind: 'HYPE_LIST', files: 1, fileNames: ['lista.pdf'], account: 'Hype',
        added: 94, matched: 0, ambiguous: 0, ok: true, note: null},
      {id: 4, at: '2026-12-03T18:02:00Z', kind: 'PAYSLIP', files: 12, fileNames: [], account: null, added: 12,
        matched: 0, ambiguous: 0, ok: true, note: null},
      {id: 3, at: '2026-12-02T09:15:00Z', kind: 'REVOLUT', files: 1, fileNames: ['revolut.csv'], account: 'Revolut prova',
        added: 12, matched: 3, ambiguous: 2, ok: true, note: null},
      {id: 2, at: '2026-12-01T09:15:00Z', kind: 'UNICREDIT', files: 1, fileNames: ['u.csv'], account: 'Unicredit',
        added: 0, matched: 0, ambiguous: 0, ok: false, note: null},
      {id: 1, at: '2026-11-30T09:15:00Z', kind: 'SOMETHING_NEW', files: 1, fileNames: ['x.csv'], account: null,
        added: 1, matched: 0, ambiguous: 0, ok: true, note: null}];
    const {fixture, el} = open(['Conto di prova'], recent.slice(0, 4));
    let lines = Array.from(el.querySelectorAll('app-import-recent li'));
    // three lines; a fourth was there, so "Show all"
    expect(lines.length).toBe(3);
    expect(text(lines[0].querySelector('.files'))).toBe('lista.pdf → into Hype');
    expect(text(lines[0].querySelector('.meta'))).toBe('Hype: list of movements (PDF)');
    expect(text(lines[0].querySelector('.line'))).toMatch(/^4 Dec 2026.*·\s*94 added$/);
    expect(text(lines[1].querySelector('.files'))).toBe('12 files');
    expect(text(lines[1].querySelector('.meta'))).toBe('Payslip (PDF)');
    expect(text(lines[2].querySelector('.result'))).toBe('12 added, 2 to look at');
    button(el.querySelector('app-import-recent')!, 'Show all')!.click();
    recentCall('100').flush(recent);
    fixture.detectChanges();
    lines = Array.from(el.querySelectorAll('app-import-recent li'));
    expect(lines.length).toBe(5);
    expect(text(lines[3].querySelector('.result'))).toBe('Failed');
    expect(lines[3].querySelector('.result.bad')).not.toBeNull();
    expect(text(lines[4].querySelector('.meta'))).toBe('SOMETHING_NEW');
    expect(button(el.querySelector('app-import-recent')!, 'Show all')).toBeUndefined();
  });

  it('today\'s balances: only the written ones, each checked and sent in the body, the outcome under each', () => {
    const {fixture, page, el} = open(['Conto di prova', 'Risparmi di prova', 'Altro conto']);
    page.saveBalances();
    fixture.detectChanges();
    expect(text(el.querySelector('[role=alert]'))).toBe('Write the balance of at least one account.');

    page.rows()[0].value = '1.234,56';
    page.rows()[1].value = 'tanti';
    page.saveBalances();
    fixture.detectChanges();
    expect(el.querySelector('#import-balance-1')?.getAttribute('aria-invalid')).toBe('true');
    expect(text(el.querySelector('#import-balance-1-out'))).toBe('Write a number, e.g. 1234.56.');

    page.rows()[1].value = '-20';
    page.saveBalances();
    const first = http.expectOne('/api/banks/transactions/accounts/Conto%20di%20prova/balance');
    expect(first.request.body).toEqual({amountToday: 1234.56});
    first.flush({});
    http.expectOne('/api/banks/transactions/accounts/Risparmi%20di%20prova/balance')
      .flush({message: 'No movements'}, {status: 400, statusText: 'Bad Request'});
    fixture.detectChanges();
    expect(text(el.querySelector('#import-balance-0-out'))).toBe('Saved.');
    expect(text(el.querySelector('#import-balance-1-out'))).toBe('Error: No movements');
    expect(el.querySelector('#import-balance-2-out')).toBeNull();
    expect(text(el.querySelector('form [role=alert]'))).toBe('1 balance was not saved: see the reason under it.');
  });

  it('in Italian: the words of the card, and the codes of the server said in Italian', () => {
    TestBed.inject(I18nService).setLang('it');
    const {fixture, page, el, drop} = open(['Conto di prova']);
    expect(text(el.querySelector('h1'))).toBe('Importa file');
    expect(text(el.querySelector<HTMLSelectElement>('#import-mode')!.options[0])).toBe("Li riconosce l'app (consigliato)");
    expect(text(button(el, 'Scegli i file'))).toBe('Scegli i file');
    drop([file('unicredit.csv')], [detected('unicredit.csv', {kind: 'UNICREDIT', sure: true, reason: null,
      account: into('Unicredit', {fixed: true})})]);
    http.expectOne('/api/banks/transactions/Unicredit/upload').flush(
      {code: 'FILE_UNREADABLE', bank: 'Unicredit', message: 'Cannot read the Unicredit file: bad header'},
      {status: 400, statusText: 'Bad Request'});
    fixture.detectChanges();
    // recognised by the app, not chosen: no bank to check, the plain words
    expect(text(rowsOf(el)[0].querySelector('[role=alert]'))).toBe('Non si riesce a leggere il file.');
    expect(text(rowsOf(el)[0].querySelector('.into'))).toBe('Nel conto Unicredit (indicato nel file)');

    page.rows()[0].value = '10';
    page.saveBalances();
    http.expectOne('/api/banks/transactions/accounts/Conto%20di%20prova/balance')
      .flush({message: 'ACCOUNT_NOT_FOUND'}, {status: 404, statusText: 'Not Found'});
    fixture.detectChanges();
    expect(text(el.querySelector('#import-balance-0-out'))).toBe("Il conto non c'e' piu'.");
  });

  it('reads amounts written the Italian or the English way', () => {
    expect(parseAmount('1.234,56')).toBe(1234.56);
    expect(parseAmount('1,234.56')).toBe(1234.56);
    expect(parseAmount('-20')).toBe(-20);
    expect(parseAmount('12,5 €')).toBe(12.5);
    expect(parseAmount('dodici')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });

  it('a kind of the server this page does not know yet: shown as such, never checked or imported', () => {
    const {fixture, el, drop} = open();
    drop([file('fund.pdf')], [detected('fund.pdf', {kind: 'PENSION_STATEMENT', sure: true, reason: null,
      others: ['ANOTHER_NEW_KIND']})]);
    // no dry run either: http.verify() after the test
    const row = rowsOf(el)[0];
    expect(text(row.querySelector('.kind'))).toBe('Recognised as a kind this page does not handle yet');
    expect(row.querySelector('select')).toBeNull();
    expect(button(row, 'Import')).toBeUndefined();
    expect(row.classList).not.toContain('turn');
    expect(text(el.querySelector('.summary'))).toBe('Nothing ready to import yet.');
    expect(allButton(el).disabled).toBe(true);
    button(row, 'Remove')!.click();
    fixture.detectChanges();
    expect(rowsOf(el).length).toBe(0);
  });

  it('the page of an account: by the id /detect gave; an account it did not name: the list', () => {
    const {fixture, el, files, drop} = open(['Revolut prova', 'Revolut Bills']);
    drop([file('revolut.csv')], [detected('revolut.csv', {kind: 'REVOLUT', reason: 'SEVERAL_ACCOUNTS',
      account: into('Revolut prova', {candidates: ['Revolut prova', 'Revolut Bills']})})]);
    http.expectOne('/api/imports/revolut/merge').flush(merge());
    fixture.detectChanges();
    expect(files.pageLink('Revolut Bills')).toEqual(['/accounts', 'p-revolut-bills']);
    expect(files.pageLink('REVOLUT PROVA')).toEqual(['/accounts', 'p-revolut-prova']);
    expect(files.pageLink('Intesa Salvadanaio')).toEqual(['/accounts']);
    expect(el.querySelector('details.look a')?.getAttribute('href')).toBe('/accounts/p-revolut-prova');
  });
});

describe('Import from a link', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([{path: 'import', component: ImportPageComponent}]),
      provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // import by e-mail: off for these accounts
    http.match('/api/inbound-mail/imports').forEach(r => r.flush(null, {status: 404, statusText: 'Not Found'}));
    http.verify();
  });

  it('?type=PRICES&isin= of a security: the kind chosen, the security preselected, the prices checked', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/import?type=PRICES&isin=IE0000000011', ImportPageComponent);
    http.expectOne('/api/banks/transactions/accounts').flush([]);
    http.expectOne(r => r.url === '/api/imports/recent').flush([]);
    http.expectOne('/api/instruments').flush({alphaVantage: false, alphaVantageLeftToday: 0, instruments: [
      {isin: 'LU0000000022', name: 'ALTRO ETF'}, {isin: 'IE0000000011', name: 'ETF FINTO MONDO'}]});
    harness.detectChanges();
    const el = harness.routeNativeElement!;
    expect(el.querySelector<HTMLSelectElement>('#import-mode')!.value).toBe('PRICES');
    const files = harness.fixture.debugElement.query(By.directive(ImportFilesComponent)).componentInstance as ImportFilesComponent;
    files.add([file('prices.csv', 'date,price\n2024-01-31,80.5\n')]);
    http.expectOne('/api/imports/detect').flush({files: [detected('prices.csv', {kind: 'PRICES', reason: null})]});
    harness.detectChanges();
    const row = el.querySelector('li.row')!;
    expect(text(row.querySelector('label'))).toBe('Prices of which security?');
    expect(row.querySelector<HTMLSelectElement>('select')!.value).toBe('IE0000000011');
    await tick();
    const dry = http.expectOne(r => r.url === '/api/instruments/IE0000000011/prices');
    expect(dry.request.params.get('dryRun')).toBe('true');
    expect(dry.request.body).toContain('2024-01-31,80.5');
    dry.flush({dryRun: true, rows: 1, from: '2024-01-31', to: '2024-01-31', replaced: 0});
    harness.detectChanges();
    expect(text(row.querySelector('.lead'))).toBe('1 new, 0 already there');
    expect(text(el.querySelector('.summary'))).toBe('Ready: 1 price from 1 file.');
  });

  it('?type= of a kind a choice covers (a crypto exchange): that choice', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/import?type=BINANCE', ImportPageComponent);
    http.expectOne('/api/banks/transactions/accounts').flush([]);
    http.expectOne(r => r.url === '/api/imports/recent').flush([]);
    harness.detectChanges();
    expect(harness.routeNativeElement!.querySelector<HTMLSelectElement>('#import-mode')!.value).toBe('CRYPTO');
  });
});
