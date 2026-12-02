import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {CryptoWalletsComponent, FIRST_READING_MS} from './crypto-wallets.component';
import {CryptoWallet, CryptoWallets} from './crypto.service';

// made-up addresses and numbers only
const ADDRESS = '0x0000000000000000000000000000000000000001';

function wallet(extra: Partial<CryptoWallet> = {}): CryptoWallet {
  return {id: 7, chain: 'BSC', address: ADDRESS, label: 'Cold', source: 'BSC Cold', createdAt: '2026-12-01T10:00:00Z',
    lastRefreshAt: '2026-12-02T04:30:00Z', lastError: null, firstDay: '2026-12-01', lastDay: '2026-12-02',
    balances: [{asset: 'USDT', units: 100, price: 0.9, value: 90}, {asset: 'ZZWT', units: 1.5, price: null, value: null}],
    value: 90, ...extra};
}

function wallets(extra: Partial<CryptoWallets> = {}): CryptoWallets {
  return {enabled: true, historyConfigured: false, chains: ['BSC'], assets: ['BNB', 'USDT', 'CAKE'], wallets: [wallet()],
    ...extra};
}

describe('Crypto wallets box', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (el: HTMLElement, label: string) => Array.from(el.querySelectorAll('button'))
    .find(b => text(b).startsWith(label)) as HTMLButtonElement;

  function open(data: CryptoWallets = wallets()) {
    const fixture = TestBed.createComponent(CryptoWalletsComponent);
    fixture.detectChanges();
    http.expectOne('/api/crypto/wallets').flush(data);
    fixture.detectChanges();
    return fixture;
  }

  it('a wallet with its last refresh, its balances and what is not known before the first refresh', () => {
    const el: HTMLElement = open().nativeElement;
    const item = el.querySelector('.items > li');
    expect(text(item?.querySelector('.name'))).toBe('Cold · BSC');
    expect(text(item?.querySelector('.amount'))).toBe('€90.00');
    expect(text(item)).toContain(ADDRESS);
    expect(text(item)).toContain('last refresh');
    const balances = item?.querySelectorAll('.balances li') ?? [];
    expect(balances.length).toBe(2);
    expect(Array.from(balances[0].children).map(text)).toEqual(['USDT 100', '€90.00']);
    expect(Array.from(balances[1].children).map(text)).toEqual(['ZZWT 1.5', 'no price']);
    expect(text(el)).toContain('BNB, USDT, CAKE');
    expect(text(el)).toContain('The history before the first refresh is not known yet (it needs an indexer key)');
    expect(button(el, 'Refresh now')).toBeTruthy();
    expect(text(el)).not.toMatch(/NaN|undefined|null/);
  });

  it('adds a wallet: a wrong address is said at once, a right one is sent and read again after a while', () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    const fixture = open(wallets({wallets: []}));
    const el: HTMLElement = fixture.nativeElement;
    expect(text(el)).toContain('No wallet yet.');
    const page = fixture.componentInstance;
    const changed = vi.fn();
    page.changed.subscribe(changed);

    page.address = '0x123';
    page.add();
    fixture.detectChanges();
    expect(text(el.querySelector('[role=alert]'))).toBe('The address is 0x and 40 characters (0-9, a-f).');
    expect(el.querySelector('#wallet-address')?.getAttribute('aria-invalid')).toBe('true');

    page.address = ` ${ADDRESS.toUpperCase().replace('0X', '0x')} `;
    page.label = ' Cold ';
    page.add();
    const post = http.expectOne('/api/crypto/wallets');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({chain: 'BSC', address: ADDRESS.toUpperCase().replace('0X', '0x'), label: 'Cold'});
    post.flush(wallet({lastRefreshAt: null, firstDay: null, lastDay: null, balances: [], value: 0}));
    http.expectOne('/api/crypto/wallets').flush(wallets({wallets: [wallet({lastRefreshAt: null, firstDay: null,
      lastDay: null, balances: [], value: 0})]}));
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]'))).toBe('Cold added: the server reads it now.');
    expect(text(el.querySelector('.items'))).toContain('Not read yet');
    expect(text(el.querySelector('.items .amount'))).toBe('–');

    vi.advanceTimersByTime(FIRST_READING_MS);
    http.expectOne('/api/crypto/wallets').flush(wallets());
    fixture.detectChanges();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(el.querySelectorAll('.balances li').length).toBe(2);
  });

  it('refresh now: every wallet read, the ones that failed said', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    button(el, 'Refresh now').click();
    const call = http.expectOne('/api/crypto/wallets/refresh');
    expect(call.request.method).toBe('POST');
    call.flush(wallets({wallets: [wallet({lastError: 'UNREACHABLE'})]}));
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]'))).toBe('Wallets read; 1 could not be read and keep their last balances.');
    expect(text(el.querySelector('.meta.bad'))).toBe('Last refresh failed: the node of the chain did not answer.');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('deletes a wallet after asking', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    button(el, 'Delete').click();
    fixture.detectChanges();
    expect(text(el.querySelector('.confirm .q'))).toBe('Delete Cold and its balances?');
    button(el, 'Yes, delete').click();
    const del = http.expectOne('/api/crypto/wallets/7');
    expect(del.request.method).toBe('DELETE');
    del.flush(null, {status: 204, statusText: 'No Content'});
    http.expectOne('/api/crypto/wallets').flush(wallets({wallets: []}));
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]'))).toBe('Cold deleted.');
    expect(text(el)).toContain('No wallet yet.');
  });

  it('a wallet there already, and a server that does not read wallets', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    fixture.componentInstance.address = ADDRESS;
    fixture.componentInstance.add();
    http.expectOne('/api/crypto/wallets').flush({code: 'WALLET_EXISTS', message: 'x'}, {status: 409, statusText: 'Conflict'});
    fixture.detectChanges();
    expect(text(el.querySelector('[role=alert]'))).toBe('This wallet is there already.');

    const off: HTMLElement = open(wallets({enabled: false, wallets: []})).nativeElement;
    expect(text(off)).toContain('This server does not read wallets');
    expect(off.querySelector('form')).toBeNull();
    expect(button(off, 'Refresh now')).toBeUndefined();
  });
});
