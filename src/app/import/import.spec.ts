import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {ImportPageComponent, parseAmount} from './import-page.component';
import {I18nService} from '../i18n/i18n.service';

// made-up data only
describe('Import', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const accountsCall = () => http.expectOne('/api/banks/transactions/accounts');

  function open() {
    const fixture = TestBed.createComponent(ImportPageComponent);
    fixture.detectChanges();
    return {fixture, page: fixture.componentInstance, el: fixture.nativeElement as HTMLElement};
  }

  it('three boxes with a real title; the accounts load at once, with a skeleton, and an empty account offers sample data', () => {
    const {fixture, el} = open();
    expect(text(el.querySelector('h1'))).toBe('Import files');
    expect(Array.from(el.querySelectorAll('h2')).map(text)).toEqual(
      ['1Movements of a bank', 'Merge a Revolut statement', 'Merge an Intesa Sanpaolo statement (PDF)',
        'Merge a Hype statement (PDF)', '2Transactions of the broker (Degiro)', "3Today's balances"]);
    expect(el.querySelector('app-load-state [role=status]')).toBeTruthy();
    accountsCall().flush([]);
    fixture.detectChanges();
    expect(text(el.querySelector('app-load-state'))).toContain('No account yet');
    expect(text(el.querySelector('.sample app-sample-data button'))).toBe('Load sample data');
    // every field has its label
    for (const input of Array.from(el.querySelectorAll('input, select'))) {
      expect(el.querySelector(`label[for="${input.id}"]`)).toBeTruthy();
    }
  });

  it('a bank file goes to the bank chosen, then the accounts are read again; a refusal says the server\'s reason', () => {
    const {fixture, page, el} = open();
    accountsCall().flush(['Conto di prova']);
    fixture.detectChanges();
    page.bankName = 'Unicredit';
    page.bankFile = new File(['a,b'], 'prova.csv', {type: 'text/csv'});
    page.uploadBank();
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]'))).toBe('Uploading...');
    const call = http.expectOne('/api/banks/transactions/Unicredit/upload');
    expect(call.request.body instanceof FormData).toBe(true);
    call.flush([{}, {}, {}]);
    accountsCall().flush(['Conto di prova', 'Unicredit']);
    fixture.detectChanges();
    expect(text(el.querySelector('.line.ok'))).toBe('3 movements uploaded.');
    expect(el.querySelectorAll('input[type=text]').length).toBe(2);

    page.uploadBank();
    http.expectOne('/api/banks/transactions/Unicredit/upload')
      .flush({message: 'Not a file of Unicredit'}, {status: 400, statusText: 'Bad Request'});
    fixture.detectChanges();
    expect(text(el.querySelector('[role=alert]'))).toBe('Error: Not a file of Unicredit');
  });

  it('today\'s balances: only the written ones, each checked and sent in the body, the outcome under each', () => {
    const {fixture, page, el} = open();
    accountsCall().flush(['Conto di prova', 'Risparmi di prova', 'Altro conto']);
    fixture.detectChanges();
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

  it('in Italian, the codes of the server are said in Italian, not with its English message', () => {
    TestBed.inject(I18nService).setLang('it');
    const {fixture, page, el} = open();
    accountsCall().flush(['Conto di prova']);
    fixture.detectChanges();
    page.bankName = 'Revolut';
    page.bankFile = new File(['a,b'], 'prova.csv', {type: 'text/csv'});
    page.uploadBank();
    http.expectOne('/api/banks/transactions/Revolut/upload').flush(
      {code: 'FILE_UNREADABLE', bank: 'Revolut', message: 'Cannot read the Revolut file: bad header'},
      {status: 400, statusText: 'Bad Request'});
    fixture.detectChanges();
    expect(text(el.querySelector('[role=alert]')))
      .toBe('Non sono riuscito a leggere il file come export di Revolut: controlla la banca scelta e il file.');

    page.uploadBank();
    http.expectOne('/api/banks/transactions/Revolut/upload')
      .flush({code: 'FILE_TOO_LARGE', message: 'File too large'}, {status: 413, statusText: 'Content Too Large'});
    fixture.detectChanges();
    expect(text(el.querySelector('[role=alert]'))).toBe("Il file e' troppo grande.");

    page.rows()[0].value = '10';
    page.saveBalances();
    http.expectOne('/api/banks/transactions/accounts/Conto%20di%20prova/balance')
      .flush({message: 'ACCOUNT_NOT_FOUND'}, {status: 404, statusText: 'Not Found'});
    fixture.detectChanges();
    expect(text(el.querySelector('#import-balance-0-out'))).toBe("Il conto non c'e' piu'.");
  });

  it('the broker file is checked first; the new rows are added only after, with a warning on lookalikes', async () => {
    const {fixture, page, el} = open();
    accountsCall().flush([]);
    page.brokerFile = new File(['Data,Ora'], 'Transactions.csv', {type: 'text/csv'});
    page.checkBroker();
    await new Promise(r => setTimeout(r));
    http.expectOne('/api/brokers/transactions/check').flush({rows: 3, matched: 2, fresh: 1, freshRows: [],
      lookalikes: [{fresh: {id: 0, datetime: '2026-11-03T13:00:00.000+00:00', isin: 'IE0000000011', description: 'ETF FINTO',
        quantity: 5, price: 80.13, fee: 2, currency: 'EUR', feeCurrency: 'EUR', orderId: 'o-9'},
        there: {id: 7, datetime: '2026-11-03T09:15:00.000+00:00', isin: 'IE0000000011', description: 'ETF FINTO',
          quantity: 5, price: 80.12, fee: 2, currency: null, feeCurrency: null, orderId: null}}],
      conversions: [], fileFrom: '2026-11-03', fileTo: '2026-11-04', thereFrom: '2021-03-01', thereTo: '2026-11-03'});
    fixture.detectChanges();
    expect(text(el.querySelector('.check .line'))).toBe('3 rows in the file: 2 already here, 1 new.');
    expect(text(el.querySelector('.check [role=alert]'))).toContain('1 new rows look like rows already here');
    page.uploadBroker();
    await new Promise(r => setTimeout(r));
    http.expectOne('/api/brokers/transactions/upload').flush('[]');
    fixture.detectChanges();
    expect(text(el.querySelector('.line.ok'))).toBe('Upload done.');
    expect(page.brokerCheck()).toBeNull();
  });

  it('reads amounts written the Italian or the English way', () => {
    expect(parseAmount('1.234,56')).toBe(1234.56);
    expect(parseAmount('1,234.56')).toBe(1234.56);
    expect(parseAmount('-20')).toBe(-20);
    expect(parseAmount('12,5 €')).toBe(12.5);
    expect(parseAmount('dodici')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
});
