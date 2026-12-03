import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {CryptoPageComponent} from './crypto-page.component';
import {CryptoImportResult, CryptoOverview, CryptoWallets} from './crypto.service';

// made-up data only
function overview(extra: Partial<CryptoOverview> = {}): CryptoOverview {
  return {currency: 'EUR', today: '2026-12-02',
    totals: {value: 920, cost: 860, unrealised: 60, realised: -1.31, income: 0.24},
    holdings: [
      {source: 'REVOLUT', asset: 'STB', units: 1000.000004, price: 0.92, value: 920, cost: 860, unrealised: 60},
      {source: 'REVOLUT', asset: 'BBB', units: 0.0002, price: null, value: null, cost: 0, unrealised: null}],
    history: [{date: '2026-10-31', value: 0}, {date: '2026-11-30', value: 915}, {date: '2026-12-02', value: 920}],
    sources: ['REVOLUT'],
    prices: {source: 'CoinGecko', fetchedAt: '2026-12-02T05:50:00Z', lastError: null}, ...extra};
}

// the wallets box below the holdings (crypto-wallets.spec.ts): none here
const NO_GAINS = {flows: {inEur: 0, outEur: 0, inBnb: 0, outBnb: 0, deposits: 0, withdrawals: 0}, realisedEur: 0,
  realisedBnb: 0, heldValueEur: 0, tokens: []};
const NO_WALLETS: CryptoWallets = {enabled: true, historyConfigured: false, chains: ['BSC'], assets: ['BNB'], wallets: []};

function result(extra: Partial<CryptoImportResult> = {}): CryptoImportResult {
  return {dryRun: true, source: 'REVOLUT', rows: 8, existing: 0, fresh: 8,
    byKind: {DEPOSIT: 1, SELL: 2, STAKING_REWARD: 2}, firstFresh: '2022-11-15', lastFresh: '2026-08-31', added: 0, ...extra};
}

describe('Crypto page', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('the totals, the holdings by exchange and where the prices come from', () => {
    const fixture = TestBed.createComponent(CryptoPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/crypto/wallets').flush(NO_WALLETS);
    http.expectOne('/api/crypto/wallets/performance').flush(NO_GAINS);
    http.expectOne('/api/crypto').flush(overview());
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.tile').length).toBe(5);
    const items = el.querySelectorAll('.items li');
    expect(items.length).toBe(2);
    expect(text(items[0].querySelector('.name'))).toBe('STB · REVOLUT');
    expect(text(items[1].querySelector('.amount'))).toBe('–');
    expect(text(el)).toContain('Prices from CoinGecko');
    expect(text(el)).not.toMatch(/NaN|undefined|null/);
  });

  it('tokens still held but worth 0 today in a closed group, with their count and cost', () => {
    const fixture = TestBed.createComponent(CryptoPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/crypto/wallets').flush(NO_WALLETS);
    http.expectOne('/api/crypto/wallets/performance').flush(NO_GAINS);
    const o = overview();
    o.holdings = [...o.holdings,
      {source: 'BSC main', asset: 'MEME', units: 1000000, price: 0, value: 0, cost: 216.27, unrealised: -216.27},
      {source: 'BSC main', asset: 'DUD', units: 5, price: 0, value: 0, cost: 0, unrealised: 0}];
    http.expectOne('/api/crypto').flush(o);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    // the main list: the ones with a value (or no price at all)
    expect(el.querySelectorAll('section > .items > li').length).toBe(2);
    const zero = el.querySelector('details.zero') as HTMLDetailsElement;
    expect(zero.open).toBe(false);
    expect(text(zero.querySelector('summary'))).toBe('Tokens worth 0 today (2) · cost €216.27');
    expect(text(zero)).toContain('MEME · BSC main');
  });

  it('money put into contracts: closed with its gain, open with its cost', () => {
    const fixture = TestBed.createComponent(CryptoPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/crypto/wallets').flush(NO_WALLETS);
    http.expectOne('/api/crypto/wallets/performance').flush(NO_GAINS);
    const o = overview();
    o.defi = [
      {contract: '0x00000000000000000000000000000000000000f2', kind: 'CONTRACT', name: null, symbol: null,
        first: '2021-11-10', last: '2021-11-17', cost: 4050, returned: 4060.8, realised: 10.8, state: 'CLOSED',
        assetsIn: ['USDT'], assetsOut: ['USDT'], sends: 1, returns: 1},
      {contract: '0x00000000000000000000000000000000000000f1', kind: 'CONTRACT', name: 'Pool di prova', symbol: null,
        first: '2021-11-10', last: '2021-11-10', cost: 250, returned: 0, realised: null, state: 'OPEN',
        assetsIn: [], assetsOut: ['BNB'], sends: 1, returns: 0}];
    http.expectOne('/api/crypto').flush(o);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const rows = el.querySelectorAll('section[aria-labelledby=crypto-defi] li');
    expect(rows.length).toBe(2);
    expect(text(rows[0].querySelector('.name'))).toBe('0x0000…00f2 · closed');
    expect(text(rows[0].querySelector('.amount')).replace(/\u2060/g, '')).toBe('+€10.80');
    expect(text(rows[1].querySelector('.name'))).toBe('Pool di prova · open');
    expect(text(rows[1].querySelector('.meta'))).toContain('put in €250.00 (BNB)');
  });

  it('nothing yet: the sentence and the import box; a check, then only the new rows added', () => {
    const fixture = TestBed.createComponent(CryptoPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/crypto/wallets').flush(NO_WALLETS);
    http.expectOne('/api/crypto/wallets/performance').flush(NO_GAINS);
    http.expectOne('/api/crypto').flush(overview({holdings: [], history: [], sources: [],
      totals: {value: 0, cost: 0, unrealised: 0, realised: 0, income: 0}}));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(text(el.querySelector('app-load-state .box.empty'))).toContain('No crypto yet');

    const page = fixture.componentInstance;
    page.picked({0: new File(['x'], 'statement.csv'), length: 1, item: () => null} as unknown as FileList);
    page.send(true);
    const dry = http.expectOne('/api/crypto/import');
    expect((dry.request.body as FormData).get('source')).toBe('REVOLUT');
    expect((dry.request.body as FormData).get('dryRun')).toBe('true');
    dry.flush(result());
    fixture.detectChanges();
    expect(text(el.querySelector('.counts'))).toBe('0 rows already there, 8 new.');
    expect(text(el)).toContain('deposited 1 · sold 2 · staking 2');

    page.send(false);
    const real = http.expectOne('/api/crypto/import');
    expect((real.request.body as FormData).get('dryRun')).toBe('false');
    real.flush(result({dryRun: false, added: 8}));
    http.expectOne('/api/crypto').flush(overview());
    fixture.detectChanges();
    expect(text(el.querySelector('[aria-labelledby=crypto-import] [role=status]'))).toBe('8 rows added.');
    expect(el.querySelectorAll('.items li').length).toBe(2);
  });

  it('a file of an exchange it cannot read says why', () => {
    const fixture = TestBed.createComponent(CryptoPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/crypto/wallets').flush(NO_WALLETS);
    http.expectOne('/api/crypto/wallets/performance').flush(NO_GAINS);
    http.expectOne('/api/crypto').flush(overview());
    const page = fixture.componentInstance;
    page.picked({0: new File(['x'], 'statement.csv'), length: 1, item: () => null} as unknown as FileList);
    page.send(true);
    http.expectOne('/api/crypto/import').flush({code: 'FILE_UNREADABLE', message: 'x'}, {status: 400, statusText: 'Bad Request'});
    fixture.detectChanges();
    expect(text(fixture.nativeElement.querySelector('[role=alert]')))
      .toBe('The file cannot be read: is it the statement of this exchange?');
  });
});
