import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {CryptoTokenGainsComponent} from './crypto-token-gains.component';
import {TokenGain, TokenGains} from './crypto.service';

// made-up tokens and numbers only
function row(extra: Partial<TokenGain>): TokenGain {
  return {contract: '0x00000000000000000000000000000000000000c1', symbol: 'MEME', name: 'Meme', verdict: 'UNPRICED',
    reason: 'NO_PRICE', spam: false, countedToday: false, firstBuy: '2021-05-10', lastSell: '2021-05-20', buys: 2, sells: 1,
    inBnb: 0.5, inEur: 150, outBnb: 2, outEur: 800, unitsBought: 1000, unitsSold: 1000, unitsWithoutSwap: 0, held: 0,
    realisedEur: 650, realisedBnb: 1.5, heldValueEur: 0, ...extra};
}

describe('Wallet gains per token', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('money in and out, the winners first, every other token in a closed list', () => {
    const fixture = TestBed.createComponent(CryptoTokenGainsComponent);
    fixture.detectChanges();
    const data: TokenGains = {flows: {inEur: 300, outEur: 400, inBnb: 1, outBnb: 1, deposits: 1, withdrawals: 1},
      realisedEur: 610, realisedBnb: 1.4, heldValueEur: 0, tokens: [
        row({}),
        row({contract: '0x00000000000000000000000000000000000000c2', symbol: 'DUD', name: null, sells: 0, lastSell: null,
          outEur: 0, outBnb: 0, realisedEur: -40, held: 10}),
        row({contract: '0x00000000000000000000000000000000000000c3', symbol: 'CLAIM', spam: true, buys: 0, sells: 0,
          firstBuy: null, lastSell: null, inEur: 0, outEur: 0, realisedEur: 0})]};
    http.expectOne('/api/crypto/wallets/performance').flush(data);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(text(el.querySelector('.flows'))).toContain('Put in€300.00 (1 BNB)');
    expect(text(el.querySelector('.flows'))).toContain('Taken out€400.00');
    expect(text(el.querySelector('.sub-title'))).toBe('The tokens you made money on (1)');
    const winner = el.querySelector('.rows > li');
    expect(text(winner)).toContain('MEME · Meme');
    expect(text(winner?.querySelector('.gain'))).toBe('+€650.00');
    expect(text(winner)).toContain('in €150.00 (0.5 BNB), out €800.00 (2 BNB)');
    const others = el.querySelector('details.others') as HTMLDetailsElement;
    expect(others.open).toBe(false);
    expect(text(others.querySelector('summary'))).toBe('Every other token: losses, nothing sold, spam (2)');
    expect(text(others)).toContain('DUD');
    expect(text(others)).toContain('CLAIM');
    expect(text(others)).toContain('spam');
    expect(text(others)).toContain('never swapped');
    expect(text(el)).not.toMatch(/NaN|undefined|null/);
  });

  it('nothing to show without tokens', () => {
    const fixture = TestBed.createComponent(CryptoTokenGainsComponent);
    fixture.detectChanges();
    http.expectOne('/api/crypto/wallets/performance').flush({flows: {inEur: 0, outEur: 0, inBnb: 0, outBnb: 0,
      deposits: 0, withdrawals: 0}, realisedEur: 0, realisedBnb: 0, heldValueEur: 0, tokens: []});
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('section')).toBeNull();
  });
});
