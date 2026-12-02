import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {AssetsPageComponent} from './assets-page.component';
import {AssetsAnswer} from './assets.service';
import {liabilityProvisional, liabilityStatus, TaxesOverview, TaxLiability} from './taxes.service';
import {I18nService} from '../i18n/i18n.service';

// made-up data only
function liability(overrides: Partial<TaxLiability> = {}): TaxLiability {
  return {year: 2026, category: 'SECURITIES', sales: 2, gains: 120, losses: -50, net: 70, rate: 0.26, amount: 18.2,
    dueDate: '2027-06-30', state: 'ACCRUING', manual: false, paidOn: null, paymentId: null, paymentText: null,
    ...overrides};
}

function answer(taxes: TaxLiability[]): AssetsAnswer {
  const open = taxes.filter(l => l.state !== 'PAID').reduce((a, l) => a + l.amount, 0);
  return {currency: 'EUR', today: '2026-12-02', realEstates: [], otherAssets: [], debts: [],
    totals: [{currency: 'EUR', realEstate: 0, otherAssets: 0, debts: -open, net: -open}], taxes};
}

function overview(overrides: Partial<TaxesOverview> = {}): TaxesOverview {
  return {today: '2026-12-02', liabilities: [], open: 0,
    regimes: [{source: 'DEGIRO', category: 'SECURITIES', regime: 'DECLARATIVE', set: false},
      {source: 'BINANCE', category: 'CRYPTO', regime: 'DECLARATIVE', set: false}],
    latent: {securitiesGain: 0, securitiesTax: 0, cryptoGain: 0, cryptoRate: 0.33, cryptoTax: 0, total: 0}, ...overrides};
}

describe('Taxes on realised gains', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.match('/api/pension-funds').forEach(r => r.flush([]));
    http.verify();
  });

  const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const button = (el: HTMLElement, label: string) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(b => text(b).startsWith(label))!;

  function open(taxes: TaxLiability[], regimes = overview()) {
    const fixture = TestBed.createComponent(AssetsPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/assets').flush(answer(taxes));
    fixture.detectChanges();
    http.expectOne('/api/taxes').flush(regimes);
    fixture.detectChanges();
    return fixture;
  }

  it('each tax is a debt with its due date, in the debts total', () => {
    const el: HTMLElement = open([liability(), liability({year: 2026, category: 'CRYPTO', rate: 0.33, net: 200, gains: 200,
      losses: 0, sales: 1, amount: 66})]).nativeElement;
    const tiles = Array.from(el.querySelectorAll('.tile')).map(t => text(t));
    expect(tiles[2]).toContain('−⁠€84');
    expect(tiles[2]).toContain('2 taxes to pay');
    expect(tiles[2]).not.toContain('0 debts');
    const rows = el.querySelectorAll('ul.items.taxes li');
    expect(rows.length).toBe(2);
    expect(text(rows[0].querySelector('.name'))).toBe('Taxes on 2026 gains: securities and ETFs');
    expect(text(rows[0].querySelector('.amount'))).toBe('−⁠€18.20 to pay: €18.20');
    expect(text(rows[0].querySelector('.meta'))).toBe('gains €120.00, losses −⁠€50.00, net €70.00 at 26% · 2 sales');
    expect(text(rows[0].querySelector('.payoff'))).toBe('The year is not over: due on 30 Jun 2027, with the tax return (F24)');
    // the crypto taxes of the current year are provisional (said in words, not only a style)
    expect(text(rows[1].querySelector('.name'))).toBe('Taxes on 2026 gains: crypto, provisional');
    expect(text(rows[0].querySelector('.name .tag'))).toBe('');
    expect(text(rows[1].querySelector('.meta'))).toContain('at 33%');
    // no empty "no debt" box when the only debts are taxes
    expect(text(el)).not.toContain('No debt recorded.');
    expect(el.querySelector('table')).toBeNull();
  });

  it('marked as paid on a day, then back to automatic', () => {
    const fixture = open([liability({state: 'DUE', dueDate: '2026-06-30', year: 2025})]);
    const el: HTMLElement = fixture.nativeElement;
    const row = () => el.querySelector('ul.items.taxes li') as HTMLElement;
    // late: said in words with a warning icon, not only a colour
    expect(text(row().querySelector('.payoff'))).toBe('Due on 30 Jun 2026: not paid yet');
    expect(row().querySelector('.payoff.warn app-icon')).toBeTruthy();

    button(row(), 'Mark as paid').click();
    fixture.detectChanges();
    const day = row().querySelector<HTMLInputElement>('.pay input[type=date]')!;
    expect(row().querySelector(`label[for="${day.id}"]`)).toBeTruthy();
    expect(day.value).toBe('2026-12-02');
    day.value = '2026-06-28';
    button(row(), 'Save').click();
    fixture.detectChanges();
    const put = http.expectOne('/api/taxes/liabilities/2025/SECURITIES');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({paid: true, paidOn: '2026-06-28'});
    put.flush(overview());
    http.expectOne('/api/assets').flush(answer([liability({year: 2025, state: 'PAID', manual: true, paidOn: '2026-06-28',
      dueDate: '2026-06-30'})]));
    fixture.detectChanges();
    expect(text(el.querySelector('.status'))).toBe('"Taxes on 2025 gains: securities and ETFs" marked as paid.');
    expect(text(row().querySelector('.payoff'))).toBe('Marked as paid on 28 Jun 2026');
    expect(text(row().querySelector('.amount'))).toBe('€0.00 paid: €18.20');

    button(row(), 'Back to automatic').click();
    fixture.detectChanges();
    const del = http.expectOne('/api/taxes/liabilities/2025/SECURITIES');
    expect(del.request.method).toBe('DELETE');
    del.flush(overview());
    http.expectOne('/api/assets').flush(answer([liability({year: 2025, state: 'DUE', dueDate: '2026-06-30'})]));
    fixture.detectChanges();
    expect(text(el.querySelector('.status'))).toBe('"Taxes on 2025 gains: securities and ETFs" back to automatic.');
  });

  it('paid by the F24 found among the movements; "not this payment" keeps it open', () => {
    const fixture = open([liability({year: 2025, state: 'PAID', paidOn: '2026-06-29', paymentId: 41,
      paymentText: 'Delega F24 (esempio)', dueDate: '2026-06-30'})]);
    const el: HTMLElement = fixture.nativeElement;
    const row = el.querySelector('ul.items.taxes li') as HTMLElement;
    expect(text(row.querySelector('.payoff')))
      .toBe('Paid on 29 Jun 2026 with the F24 found among the movements: "Delega F24 (esempio)"');
    expect(button(row, 'Back to automatic')).toBeUndefined();
    button(row, 'Not this payment').click();
    fixture.detectChanges();
    const put = http.expectOne('/api/taxes/liabilities/2025/SECURITIES');
    expect(put.request.body).toEqual({paid: false});
    put.flush(overview());
    http.expectOne('/api/assets').flush(answer([liability({year: 2025, state: 'DUE', manual: true, dueDate: '2026-06-30'})]));
    fixture.detectChanges();
    expect(text(el.querySelector('ul.items.taxes .payoff'))).toBe('Due on 30 Jun 2026: not paid yet (kept open by hand)');
  });

  it('the regime of every source: a change saves at once and reads the page again', () => {
    const fixture = open([liability()]);
    const el: HTMLElement = fixture.nativeElement;
    const section = el.querySelector('app-tax-regimes')!;
    expect(text(section.querySelector('h2'))).toBe('Taxes on realised gains');
    const selects = Array.from(section.querySelectorAll<HTMLSelectElement>('select'));
    expect(selects.length).toBe(2);
    expect(text(section.querySelector(`label[for="${selects[0].id}"]`))).toBe('DEGIRO: securities and ETFs');
    expect(selects[0].value).toBe('DECLARATIVE');
    expect(text(section.querySelector('.note'))).toContain('33% on crypto (26% up to 2025)');

    selects[0].value = 'ADMINISTERED';
    selects[0].dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const put = http.expectOne('/api/taxes/regimes/DEGIRO');
    expect(put.request.body).toEqual({regime: 'ADMINISTERED'});
    put.flush({source: 'DEGIRO', category: 'SECURITIES', regime: 'ADMINISTERED', set: true});
    http.expectOne('/api/assets').flush(answer([]));
    fixture.detectChanges();
    expect(el.querySelector('ul.items.taxes')).toBeNull();
    expect(text(el.querySelector('app-load-state'))).toContain('No property, asset or debt yet');
  });

  function cryptoOverview(rule: Partial<NonNullable<TaxesOverview['cryptoRule']>> = {}): TaxesOverview {
    return overview({
      cryptoRule: {cryptoToEmt: true, cryptoToOtherStable: true, set: false,
        agenzia: {cryptoToEmt: true, cryptoToOtherStable: true}, differsOnEmt: false,
        assets: [{asset: 'BTC', assetClass: 'CRYPTO'}, {asset: 'USDT', assetClass: 'OTHER_STABLECOIN'}], ...rule},
      cryptoOperations: [
        {year: 2026, operation: 'CRYPTO_TO_CRYPTO', taxable: false, count: 3, value: 750, cost: 600, gains: 150, losses: 0,
          net: 150},
        {year: 2026, operation: 'CRYPTO_TO_EUR', taxable: true, count: 1, value: 250, cost: 200, gains: 50, losses: 0, net: 50},
        {year: 2025, operation: 'CRYPTO_TO_EUR', taxable: true, count: 9, value: 1, cost: 1, gains: 0, losses: 0, net: 0}]
    });
  }

  it('the crypto rule: the sure cases in words, two switches, the disposals of the year by kind', () => {
    const fixture = open([liability()], cryptoOverview());
    const el: HTMLElement = fixture.nativeElement;
    const box = el.querySelector('app-tax-regimes fieldset.crypto') as HTMLElement;
    expect(text(box.querySelector('legend'))).toBe('Which crypto exchanges are taxable');
    expect(text(box.querySelector('.sure'))).toContain('Never: crypto exchanged for other crypto');
    const boxes = Array.from(box.querySelectorAll<HTMLInputElement>('input[type=checkbox]'));
    expect(boxes.length).toBe(2);
    expect(boxes.every(b => b.checked)).toBe(true);
    // each box is named by its label
    expect(text(boxes[1].closest('label'))).toContain('other stablecoins (USDT, BUSD...) and back: uncertain');
    expect(box.querySelector('.differs')).toBeNull();
    const ops = Array.from(el.querySelectorAll('app-tax-regimes ul.ops li')).map(li => text(li));
    expect(text(el.querySelector('app-tax-regimes .ops-head'))).toBe('Crypto disposals in 2026');
    expect(ops).toEqual(['Crypto into crypto: 3 · result +⁠€150.00 · not taxable',
      'Crypto sold for euro: 1 · result +⁠€50.00 · taxable']);

    // only to euro: both off, saved at once; the note says it differs from the Agenzia's reading
    boxes[0].checked = false;
    boxes[0].dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const put = http.expectOne('/api/taxes/crypto-rule');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({cryptoToEmt: false, cryptoToOtherStable: true});
    put.flush({...cryptoOverview().cryptoRule, cryptoToEmt: false, set: true, differsOnEmt: true});
    http.expectOne('/api/assets').flush(answer([liability()]));
    http.expectOne('/api/taxes').flush(cryptoOverview({cryptoToEmt: false, set: true, differsOnEmt: true}));
    fixture.detectChanges();
    expect(text(el.querySelector('app-tax-regimes .differs'))).toContain('circular 30/E of 2023');
    expect(el.querySelector<HTMLInputElement>('app-tax-regimes input[name=cryptoToEmt]')!.checked).toBe(false);
  });

  it('no crypto source: no crypto rule', () => {
    const fixture = open([liability()], {...cryptoOverview(),
      regimes: [{source: 'DEGIRO', category: 'SECURITIES', regime: 'DECLARATIVE', set: false}]});
    expect(fixture.nativeElement.querySelector('app-tax-regimes fieldset.crypto')).toBeNull();
  });

  it('no source of sales: no taxes section', () => {
    const fixture = open([], overview({regimes: []}));
    expect(fixture.nativeElement.querySelector('app-tax-regimes section')).toBeNull();
  });

  it('the state of a tax in Italian', () => {
    const i18n = TestBed.inject(I18nService);
    i18n.setLang('it');
    expect(liabilityStatus(i18n, liability(), '2026-12-02').text)
      .toBe('L\'anno non e\' finito: da pagare il 30 giu 2027, con la dichiarazione (F24)');
    expect(liabilityStatus(i18n, liability({state: 'DUE', dueDate: '2026-06-30'}), '2026-12-02'))
      .toEqual({text: 'Scadute il 30 giu 2026: non ancora pagate', warn: true});
    expect(i18n.t('taxes.crypto.differs')).toContain('L\'Agenzia delle Entrate');
  });

  it('only the crypto taxes of the current year, not paid, are provisional', () => {
    expect(liabilityProvisional(liability({category: 'CRYPTO'}), '2026-12-02')).toBe(true);
    expect(liabilityProvisional(liability({category: 'CRYPTO', year: 2025}), '2026-12-02')).toBe(false);
    expect(liabilityProvisional(liability({category: 'CRYPTO', state: 'PAID'}), '2026-12-02')).toBe(false);
    expect(liabilityProvisional(liability(), '2026-12-02')).toBe(false);
  });
});
