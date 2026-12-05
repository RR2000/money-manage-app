import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {cardChartHeight} from '../ui/chart-height';
import {expandedChartHeight, HomeComponent, netWorthLayers, propertyOf, realFactor} from './home.component';
import {niceStep, roundTicks} from '../ui/chart.component';
import {daysSince, LatestMovement, NetWorth, NetWorthPoint} from './home.service';
import {BankingService, BankLink} from '../banks/banking.service';
import {Instrument} from '../instruments/instruments.component';
import {isoDay} from '../accounts/account-page.component';
import {I18nService} from '../i18n/i18n.service';
import {FixedCosts} from '../costs/costs.service';
import {AccountReminder} from '../accounts/accounts.service';

// made-up data only
function point(date: string, cash: number, investments = 0, realEstate = 0, otherAssets = 0, debts = 0): NetWorthPoint {
  return {date, cash, investments, realEstate, otherAssets, debts, total: cash + investments + realEstate + otherAssets + debts};
}

function netWorth(overrides: Partial<NetWorth> = {}): NetWorth {
  const today = point(isoDay(new Date()), 10000, 20000, 150000);
  return {currency: 'EUR', from: '2025-11-28', today, before: point('2026-10-29', 9000, 19000, 150000),
    points: [point('2025-11-28', 5000, 10000, 150000), point('2026-05-31', 8000, 15000, 150000), today],
    accounts: 2, realEstates: 1, otherAssets: 0, debts: 0, instruments: 1,
    excluded: {accounts: 0, realEstates: 0, otherAssets: 0, debts: 0, currencies: []}, ...overrides};
}

function movement(id: number, description: string, amount: number, daysAgo = 0): LatestMovement {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return {id, accountId: 'a1b2c3d4e5f6', account: 'Conto di prova', datetime: isoDay(d) + 'T10:00:00',
    description, amount, currency: 'EUR', source: 'BANK'};
}

function instrument(overrides: Partial<Instrument> = {}): Instrument {
  return {isin: 'XX0000000001', name: 'ETF di prova', symbol: null, manual: false, source: 'esempio',
    quoteCurrency: 'EUR', investmentCurrency: 'EUR', currencyWarning: false, lastPrice: 90, lastDate: isoDay(new Date()),
    prices: 10, ...overrides};
}

function costs(overrides: Partial<FixedCosts> = {}): FixedCosts {
  return {currency: 'EUR', months: 12, monthsUsed: 0, from: '2026-11-01', to: '2026-10-31', month: '2026-11', monthly: null,
    yearly: null, setAside: null, roundingStep: 10, thisMonth: 0, categories: [], upcoming: [], otherCurrencies: [],
    uncategorized: 0, ...overrides};
}

function link(overrides: Partial<BankLink> = {}): BankLink {
  return {id: 1, aspsp: 'Banca di prova', country: 'IT', status: 'ACTIVE',
    validUntil: new Date(Date.now() + 9.5 * 86400000).toISOString(), lastSyncAt: '2026-11-28T06:30:00Z', lastError: null,
    accounts: [], ...overrides};
}

describe('Home', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  // the plan card has a test of its own: the other tests answer "no plan"
  afterEach(() => {
    http.match('/api/plans').forEach(r => r.flush({money: null, plans: []}));
    http.match('/api/money-accounts/reminders').forEach(r => r.flush([]));
    http.verify();
  });

  function open(banking: boolean | null = false) {
    TestBed.inject(BankingService).available.set(banking);
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();
    return fixture;
  }

  const netWorthCall = () => http.expectOne(r => r.url === '/api/net-worth');
  const latestCall = () => http.expectOne(r => r.url === '/api/money-accounts/movements/latest');
  const instrumentsCall = () => http.expectOne('/api/instruments');
  // the reminders go with the instruments: both are lines of "To do"
  const flushInstruments = (list: Instrument[], reminders: AccountReminder[] = []) => {
    instrumentsCall().flush({instruments: list, alphaVantage: false, alphaVantageLeftToday: 0});
    http.match('/api/money-accounts/reminders').forEach(r => r.flush(reminders));
  };
  const costsCall = () => http.expectOne(r => r.url === '/api/fixed-costs');
  const flushCosts = (answer: FixedCosts = costs()) => costsCall().flush(answer);
  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('waits with skeletons, then net worth with its 30-day change, the parts, the latest movements', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('h1')?.textContent).toBe('Overview');
    // net worth, to do, plan, fixed costs, latest movements
    expect(el.querySelectorAll('app-load-state [role=status]').length).toBe(5);
    // the parts come with the net worth, behind a tap
    expect(el.querySelector('.tiles')).toBeNull();

    const call = netWorthCall();
    // one year by default
    expect(call.request.params.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    call.flush(netWorth());
    latestCall().flush([movement(1, 'Spesa di prova', -64.2), movement(2, 'Stipendio di prova', 2400, 1)]);
    flushInstruments([instrument()]);
    flushCosts();
    fixture.detectChanges();

    expect(text(el.querySelector('app-figure .big'))).toBe('€180,000');
    // the change over the range on screen (one year: from its first point)
    expect(text(el.querySelector('app-figure .delta'))).toBe('+\u2060€15,000 in 1 year (+9.1%)');
    expect(el.querySelector('app-figure .delta app-icon')).toBeTruthy();
    expect(el.querySelector('app-chart canvas')?.getAttribute('aria-label')).toContain('Net worth from');

    // the parts, the taxes and the notes in the details of the card, closed
    const more = el.querySelector<HTMLDetailsElement>('section.hero details.more')!;
    expect(more.open).toBe(false);
    expect(text(more.querySelector('summary'))).toBe('Breakdown, taxes and notes');
    const tiles = Array.from(more.querySelectorAll('.tiles .tile'));
    expect(tiles.map(t => text(t.querySelector('.label')))).toEqual(['Cash', 'Investments', 'Property and assets', 'Debts']);
    expect(text(tiles[0])).toContain('€10,000');
    expect(text(tiles[0])).toContain('2 accounts · 6% of what you own');
    expect(tiles[1].getAttribute('href')).toBe('/investments');
    expect(text(tiles[2])).toContain('1 property, 0 assets');
    expect(tiles[2].getAttribute('href')).toBe('/assets');
    expect(text(tiles[3])).toContain('none recorded');
    expect(tiles[3].getAttribute('href')).toBe('/assets');

    const rows = Array.from(el.querySelectorAll('.rows li'));
    expect(text(rows[0])).toContain('Spesa di prova');
    expect(text(rows[0].querySelector('.amt'))).toBe('−\u2060€64.20');
    expect(text(rows[0].querySelector('.m'))).toContain('Today');
    expect(rows[0].querySelector('.m a')?.getAttribute('href')).toBe('/accounts/a1b2c3d4e5f6');
    expect(rows[0].querySelector('app-source-tag')).toBeTruthy();
    expect(text(rows[1].querySelector('.amt'))).toBe('+\u2060€2,400.00');
    expect(text(rows[1].querySelector('.m'))).toContain('Yesterday');

    // nothing to do: said in words, with an icon
    expect(text(el.querySelector('.all-good'))).toBe('Nothing to do: everything is up to date.');
    expect(el.querySelector('.all-good app-icon')).toBeTruthy();
    // without open banking: no "Sync now", no call to the bank links
    expect(Array.from(el.querySelectorAll('button')).some(b => text(b) === 'Sync now')).toBe(false);
  });

  it('a new period asks again from its date and keeps the figure on screen', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    netWorthCall().flush(netWorth());
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    const all = Array.from(el.querySelectorAll<HTMLButtonElement>('.ranges button')).find(b => text(b) === 'All')!;
    all.click();
    fixture.detectChanges();
    expect(all.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('app-figure')).toBeTruthy();
    const call = netWorthCall();
    expect(call.request.params.has('from')).toBe(false);
    call.flush(netWorth());
    fixture.detectChanges();
    expect(el.querySelector('app-chart')).toBeTruthy();
    // the whole history starts at 0: no change line
    expect(el.querySelector('app-figure .delta')).toBeNull();

    Array.from(el.querySelectorAll<HTMLButtonElement>('.ranges button')).find(b => text(b) === '6M')!.click();
    const six = netWorthCall();
    const from = new Date(six.request.params.get('from') + 'T00:00:00');
    expect(Math.round((Date.now() - from.getTime()) / 86400000)).toBeGreaterThan(170);
    six.flush(netWorth());
    fixture.detectChanges();
    expect(text(el.querySelector('app-figure .delta'))).toContain('in 6 months');
  });

  it('a custom period by month: asks from its first month, cuts at its last one, the change between the two', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    netWorthCall().flush(netWorth());
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    expect(el.querySelector('.custom')).toBeNull();

    const custom = Array.from(el.querySelectorAll<HTMLButtonElement>('.ranges button')).find(b => text(b) === 'Custom')!;
    custom.click();
    fixture.detectChanges();
    expect(custom.getAttribute('aria-pressed')).toBe('true');
    // by default the last 12 months, this one included
    const start = new Date();
    start.setDate(1);
    start.setMonth(start.getMonth() - 11);
    const first = netWorthCall();
    expect(first.request.params.get('from')).toBe(isoDay(start).substring(0, 8) + '01');
    first.flush(netWorth());
    fixture.detectChanges();

    const fieldsets = Array.from(el.querySelectorAll('.custom fieldset'));
    expect(fieldsets.map(f => text(f.querySelector('legend')))).toEqual(['From', 'To']);
    const [fromMonth, fromYear, toMonth, toYear] = Array.from(el.querySelectorAll<HTMLSelectElement>('.custom select'));
    expect(fromMonth.getAttribute('aria-label')).toBe('Month');
    expect(fromYear.getAttribute('aria-label')).toBe('Year');
    const choose = (select: HTMLSelectElement, value: string) => {
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const year = new Date().getFullYear();
    // a new start asks again
    choose(fromMonth, '03');
    netWorthCall().flush(netWorth());
    choose(fromYear, String(year - 2));
    const call = netWorthCall();
    expect(call.request.params.get('from')).toBe(`${year - 2}-03-01`);
    // a new end only cuts the points already there
    choose(toYear, String(year - 1));
    choose(toMonth, '06');
    http.expectNone(r => r.url === '/api/net-worth');

    const today = point(isoDay(new Date()), 130000);
    call.flush(netWorth({today, points: [point(`${year - 2}-03-01`, 100000), point(`${year - 2}-12-31`, 104000),
      point(`${year - 1}-06-30`, 112000), point(`${year - 1}-07-31`, 115000), today]}));
    fixture.detectChanges();
    expect(text(el.querySelector('app-figure .big'))).toBe('€130,000');
    expect(text(el.querySelector('app-figure .delta'))).toBe(
      `+⁠€12,000 from Mar ${year - 2} to Jun ${year - 1} (+12%)`);
    const i18n = TestBed.inject(I18nService);
    expect(el.querySelector('app-chart canvas')?.getAttribute('aria-label'))
      .toContain(`to ${i18n.date(`${year - 1}-06-30`)}`);

    // an end before the start moves the start with it
    choose(toYear, String(year - 3));
    expect(fromYear.value).toBe(String(year - 3));
    expect(fromMonth.value).toBe('06');
    netWorthCall().flush(netWorth({points: [point(`${year - 3}-06-01`, 90000), point(`${year - 3}-06-30`, 91000)]}));
    fixture.detectChanges();
    expect(text(el.querySelector('app-figure .delta'))).toContain(`from Jun ${year - 3} to Jun ${year - 3}`);
  });

  it('the chart in a large window: a labelled modal dialog, Tab stays inside, Esc, X and the backdrop close it', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    netWorthCall().flush(netWorth());
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    const expand = el.querySelector<HTMLButtonElement>('button[aria-haspopup=dialog]')!;
    expect(expand.getAttribute('aria-label')).toBe('Expand the chart');
    expect(el.querySelector('[role=dialog]')).toBeNull();

    const openDialog = () => {
      expand.click();
      fixture.detectChanges();
      return el.querySelector<HTMLElement>('[role=dialog]')!;
    };
    let dialog = openDialog();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(text(document.getElementById(dialog.getAttribute('aria-labelledby')!))).toBe('Net worth');
    const close = dialog.querySelector<HTMLButtonElement>('button.close')!;
    expect(close.getAttribute('aria-label')).toBe('Close the chart');
    expect(document.activeElement).toBe(close);
    expect(document.body.style.overflow).toBe('hidden');
    // the same periods, the same figure, the chart larger
    expect(dialog.querySelectorAll('.ranges button').length).toBe(5);
    expect(text(dialog.querySelector('app-figure .delta'))).toContain('in 1 year');
    expect(dialog.querySelector('app-chart canvas')).toBeTruthy();

    // Tab from the last control goes back to the first one, Shift+Tab from the first to the last
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button, select, input, summary'));
    focusable.at(-1)!.focus();
    dialog.dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab', bubbles: true}));
    expect(document.activeElement).toBe(focusable[0]);
    dialog.dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab', shiftKey: true, bubbles: true}));
    expect(document.activeElement).toBe(focusable.at(-1));

    // Esc: closed, the focus back on the button that opened it
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    fixture.detectChanges();
    expect(el.querySelector('[role=dialog]')).toBeNull();
    expect(document.activeElement).toBe(expand);
    expect(document.body.style.overflow).toBe('');

    // the X
    dialog = openDialog();
    dialog.querySelector<HTMLButtonElement>('button.close')!.click();
    fixture.detectChanges();
    expect(el.querySelector('[role=dialog]')).toBeNull();
    expect(document.activeElement).toBe(expand);

    // a click inside does not close it, a click on the backdrop does
    dialog = openDialog();
    dialog.dispatchEvent(new Event('pointerdown', {bubbles: true}));
    dialog.click();
    fixture.detectChanges();
    expect(el.querySelector('[role=dialog]')).toBeTruthy();
    const overlay = el.querySelector<HTMLElement>('.overlay')!;
    overlay.dispatchEvent(new Event('pointerdown', {bubbles: true}));
    overlay.click();
    fixture.detectChanges();
    expect(el.querySelector('[role=dialog]')).toBeNull();
    expect(document.activeElement).toBe(expand);
  });

  // made-up parts: accounts 7,000 + savings 3,000, investments, crypto, pension, money lent 500 and a car 2,000, a flat,
  // a loan; total 183,600
  function parts(date: string, factor = 1): NetWorthPoint {
    const p = {date, cash: 10000, savings: 3000, investments: 20000, crypto: 1500, pension: 5600, credits: 500,
      otherAssets: 2500, realEstate: 150000, debts: -6000, realFactor: factor};
    const total = p.cash + p.investments + p.crypto + p.pension + p.otherAssets + p.realEstate + p.debts;
    return {...p, total, realTotal: Math.round(total * factor * 100) / 100};
  }

  it('the parts as layers from the bottom, each with its colour; a part at 0 on every day is not there', () => {
    const points = [parts('2025-12-31', 1.02), {...parts('2026-11-30'), crypto: 0, total: 182100}];
    const layers = netWorthLayers(points, true);
    expect(layers.map(l => l.key)).toEqual(['home.pension', 'home.layer.credits', 'home.cash', 'nav.investments',
      'nav.crypto', 'home.assets', 'home.debts']);
    expect(layers.map(l => l.color)).toEqual(['--layer-1', '--layer-2', '--layer-3', '--layer-4', '--layer-5', '--layer-6',
      '--layer-debt']);
    expect(layers[1].values).toEqual([500, 500]);
    // the cash, with the rebuilt savings said apart
    expect(layers[2].values).toEqual([10000, 10000]);
    expect(layers[2].detail).toEqual({key: 'home.layer.savings', values: [3000, 3000]});
    expect(layers[4].values).toEqual([1500, 0]);
    // the flat and the car, the money lent apart
    expect(layers[5].values).toEqual([152000, 152000]);
    expect(layers[6]).toEqual(expect.objectContaining({below: true, values: [-6000, -6000]}));
    // the layers add up to the total
    expect(layers.reduce((sum, l) => sum + l.values[0], 0)).toBe(points[0].total);
    expect(propertyOf(points[0])).toBe(152000);

    // without the property; no savings, no money lent, no crypto: not there, the others keep their colours
    const plain = netWorthLayers([{...points[1], savings: undefined, credits: undefined, crypto: undefined}], false);
    expect(plain.map(l => l.key)).toEqual(['home.pension', 'home.cash', 'nav.investments', 'home.debts']);
    expect(plain.map(l => l.color)).toEqual(['--layer-1', '--layer-3', '--layer-4', '--layer-debt']);
    expect(plain[1].detail).toBeUndefined();

    // euro of today: the factor of the server, or from the totals on an older one
    expect(realFactor(points[0])).toBe(1.02);
    expect(realFactor({...points[0], realFactor: undefined, total: 1000, realTotal: 1100})).toBeCloseTo(1.1);
    expect(realFactor({...points[0], realFactor: undefined, realTotal: undefined})).toBe(1);
  });

  it('the chart stacks the parts, the net worth and the euro of today over them, a readout says the values', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    const today = parts(isoDay(new Date()));
    netWorthCall().flush(netWorth({today, points: [parts('2025-12-31', 1.02), parts('2026-06-30', 1.01), today],
      otherAssets: 2, debts: 1}));
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();

    // the readout is the legend: the newest day, the two lines, then the layers from the top with their share of what
    // is owned, the top of the stack, the debts below zero (no share)
    const rows = () => Array.from(el.querySelectorAll('app-chart .readout li')).map(li =>
      Array.from(li.querySelectorAll('span')).map(s => text(s)).filter(s => s).join(' | '));
    expect(el.querySelector('app-chart .legend')).toBeNull();
    // at rest the lines are only their names: the figure above already says today's values
    expect(rows()).toEqual([
      'Net worth', 'In euro of today', 'Shares of what you own',
      'Property and assets | €152,000 | 80%', 'Crypto | €1,500 | 1%', 'Investments | €20,000 | 11%',
      'Cash | €10,000 | 5%', 'of which savings | €3,000', 'Money lent | €500.00 | 0%', 'Pension funds | €5,600 | 3%',
      'Debts | −⁠€6,000']);
    expect(el.querySelectorAll('app-chart .readout i.layer').length).toBe(8);
    expect(el.querySelector('app-chart .readout .r-date')).toBeNull();
    // the net worth is not the top of the colours when there are debts: said under the chart
    expect(text(el.querySelector('section.card p.note:last-of-type'))).toContain('the solid line is the net worth');

    // the table, newest first: the layers from the top, the net worth, the euro of today
    const head = () => Array.from(el.querySelectorAll('app-chart thead th')).map(th => text(th)).slice(1);
    expect(head()).toEqual(['Property and assets', 'Crypto', 'Investments', 'Cash', 'Money lent', 'Pension funds', 'Debts',
      'Net worth', 'In euro of today']);
    const row = (i: number) => Array.from(el.querySelectorAll('app-chart tbody tr')[i].querySelectorAll('td')).map(td => text(td));
    expect(row(0)).toEqual(['€152,000', '€1,500', '€20,000', '€10,000', '€500.00', '€5,600', '−⁠€6,000', '€183,600',
      '€183,600']);
    expect(row(2).slice(-2)).toEqual(['€183,600', '€187,272']);
    expect(el.querySelector('app-chart canvas')?.getAttribute('aria-label'))
      .toContain('stacked from the top: Property and assets, Crypto, Investments, Cash, Money lent, Pension funds');

    // without the property: the lines leave it out too, the figure stays the whole net worth with a line under it;
    // remembered on this browser
    const box = el.querySelector<HTMLInputElement>('.toggle input')!;
    expect(text(el.querySelector('.toggle'))).toBe('Include property and assets');
    expect(box.checked).toBe(true);
    expect(el.querySelector('.without')).toBeNull();
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(head()).toEqual(['Crypto', 'Investments', 'Cash', 'Money lent', 'Pension funds', 'Debts',
      'Net worth without property and assets', 'In euro of today']);
    expect(row(0).slice(-2)).toEqual(['€31,600', '€31,600']);
    expect(text(el.querySelector('app-figure .big'))).toBe('€183,600');
    expect(text(el.querySelector('.without'))).toBe('Without property and assets: €31,600');
    expect(text(el.querySelector('section.card p.note:last-of-type'))).toContain('the net worth without them');
    expect(localStorage.getItem('money.netWorth.property')).toBe('0');
  });

  it('no property in the period: no choice to leave it out; no debts: no note on the line; a part at 0 that day', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    const today = point(isoDay(new Date()), 10000);
    netWorthCall().flush(netWorth({today, points: [point('2026-06-30', 9000, 18000), today]}));
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    expect(el.querySelector('.toggle')).toBeNull();
    const names = Array.from(el.querySelectorAll('app-chart .readout li .n')).map(n => text(n));
    expect(names).toEqual(['Net worth', 'Shares of what you own', 'Investments', 'Cash']);
    // a part of the chart that is nothing on that day stays in the legend, with a dash
    expect(text(el.querySelector('app-chart .readout li.zero'))).toBe('Investments–');
    expect(Array.from(el.querySelectorAll('section.card p.note')).some(p => text(p).includes('solid line'))).toBe(false);
  });

  it('round steps for the axis of a stack', () => {
    expect(niceStep(43000)).toBe(50000);
    expect(niceStep(21000)).toBe(25000);
    expect(niceStep(1)).toBe(1);
    expect(niceStep(180)).toBe(200);
    // the labels on the steps only: not on the bound a fifth of a step under zero
    expect(roundTicks(-10000, 250000, 50000)).toEqual([0, 50000, 100000, 150000, 200000, 250000]);
    expect(roundTicks(-100000, 100000, 50000)).toEqual([-100000, -50000, 0, 50000, 100000]);
  });
  it('the chart of the card: tall enough to read on a phone, never so tall that the figure leaves the screen', () => {
    expect(cardChartHeight(844, 390)).toBe(354);
    expect(cardChartHeight(568, 320)).toBe(260);
    expect(cardChartHeight(1000, 430)).toBe(380);
    expect(cardChartHeight(900, 1280)).toBe(405);
    expect(cardChartHeight(600, 1280)).toBe(300);
    expect(cardChartHeight(1400, 2560)).toBe(460);
  });
  it('the large chart fills the window, less on a low one, half of it on a narrow one', () => {
    expect(expandedChartHeight(900)).toBe(610);
    expect(expandedChartHeight(390)).toBe(200);
    expect(expandedChartHeight(300)).toBe(180);
    // a phone: the readout under the chart, the chart half of the height
    expect(expandedChartHeight(840, 390)).toBe(420);
    expect(expandedChartHeight(900, 1400)).toBe(610);
  });

  it('to do: consents about to end, failed syncs, prices that stopped; "Sync now" reloads', () => {
    const fixture = open(true);
    const el: HTMLElement = fixture.nativeElement;
    http.expectOne('/api/banking/links').flush([link(), link({id: 2, aspsp: 'Altra banca', lastError: 'RATE_LIMIT',
      validUntil: new Date(Date.now() + 90 * 86400000).toISOString()}), link({id: 3, aspsp: 'Banca scaduta', status: 'EXPIRED'})]);
    netWorthCall().flush(netWorth());
    latestCall().flush([movement(1, 'Spesa di prova', -10)]);
    const old = new Date();
    old.setDate(old.getDate() - 20);
    flushInstruments([instrument(), instrument({isin: 'XX2', name: 'Fondo fermo', lastDate: isoDay(old)}),
      instrument({isin: 'XX3', name: 'Senza prezzo', lastDate: null, lastPrice: null})]);
    flushCosts();
    fixture.detectChanges();

    const items = Array.from(el.querySelectorAll('.todo li'));
    const titles = items.map(li => text(li.querySelector('.t')));
    expect(titles).toEqual([
      'Banca di prova: the consent ends in 9 days',
      'Altra banca: the last sync did not work',
      'Banca scaduta: the consent has ended',
      `Fondo fermo: price stuck since ${TestBed.inject(I18nService).date(isoDay(old))}`,
      'Senza prezzo: no price'
    ]);
    // never the colour alone: every line has its icon and an action
    items.forEach(li => {
      expect(li.querySelector('app-icon')).toBeTruthy();
      expect(li.querySelector('.act a')).toBeTruthy();
    });
    expect(items[0].classList).toContain('warn');
    expect(items[0].querySelector('.act a')?.getAttribute('href')).toBe('/banks');
    expect(text(items[0].querySelector('.act a'))).toBe('Renew');
    expect(items[3].querySelector('.act a')?.getAttribute('href')).toBe('/investments');
    expect(text(el.querySelector('.chip.synced'))).toContain('Synced');

    const sync = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(b => text(b) === 'Sync now')!;
    sync.click();
    fixture.detectChanges();
    expect(sync.disabled).toBe(true);
    http.expectOne('/api/banking/sync').flush({imported: 1, matched: 0, ambiguous: 0, links: [link()]});
    netWorthCall().flush(netWorth());
    latestCall().flush([movement(1, 'Spesa di prova', -10)]);
    flushCosts();
    fixture.detectChanges();
    expect(el.querySelectorAll('.todo li').length).toBe(3);
  });

  it('nothing yet: says so, with the way to import, also in "To do"', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    netWorthCall().flush(netWorth({accounts: 0, realEstates: 0, instruments: 0, points: [point(isoDay(new Date()), 0)],
      today: point(isoDay(new Date()), 0), before: point('2026-10-29', 0)}));
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    expect(text(el.querySelector('app-load-state'))).toContain('Nothing here yet');
    expect(el.querySelector('.tiles')).toBeNull();
    const todo = el.querySelector('.todo li');
    expect(text(todo?.querySelector('.t'))).toBe('No data yet');
    expect(todo?.querySelector('a')?.getAttribute('href')).toBe('/import');
    expect(Array.from(el.querySelectorAll('app-load-state')).map(text).join(' ')).toContain('No movement yet.');

    // or the sample data, then everything is read again
    const sample = Array.from(el.querySelectorAll<HTMLButtonElement>('app-sample-data button'))[0];
    expect(text(sample)).toBe('Load sample data');
    sample.click();
    fixture.detectChanges();
    expect(text(el.querySelector('app-sample-data [role=status]'))).toBe('Loading the sample data...');
    http.expectOne(r => r.method === 'POST' && r.url === '/api/sample-data').flush(null, {status: 201, statusText: 'Created'});
    netWorthCall().flush(netWorth());
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    expect(el.querySelector('app-figure')).toBeTruthy();
  });

  it('sample data on an account that has data already: says so, nothing changes', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    netWorthCall().flush(netWorth({accounts: 0, realEstates: 0, instruments: 0, points: [point(isoDay(new Date()), 0)],
      today: point(isoDay(new Date()), 0), before: point('2026-10-29', 0)}));
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('app-sample-data button')!.click();
    http.expectOne('/api/sample-data').flush({message: 'x'}, {status: 409, statusText: 'Conflict'});
    fixture.detectChanges();
    expect(text(el.querySelector('app-sample-data [role=alert]'))).toContain('already has data');
  });

  it('a failed call says so with Retry, card by card', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    netWorthCall().flush('', {status: 500, statusText: 'Server Error'});
    latestCall().flush('', {status: 500, statusText: 'Server Error'});
    instrumentsCall().flush('', {status: 500, statusText: 'Server Error'});
    costsCall().flush('', {status: 500, statusText: 'Server Error'});
    fixture.detectChanges();
    const retries = Array.from(el.querySelectorAll<HTMLButtonElement>('app-load-state [role=alert] button'));
    expect(retries.length).toBe(4);
    retries.forEach(b => b.click());
    netWorthCall().flush(netWorth());
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    expect(el.querySelector('app-load-state [role=alert]')).toBeNull();
    expect(el.querySelector('app-figure')).toBeTruthy();
  });

  it('accounts in another currency are not in the total, and the page says it', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    netWorthCall().flush(netWorth({excluded: {accounts: 1, realEstates: 0, otherAssets: 0, debts: 0, currencies: ['USD']}}));
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    expect(text(el.querySelector('.note'))).toBe('One item in USD is not in the total: nothing is converted.');
  });

  it('other assets and debts are in the tiles with their real values and lead to /assets', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    const today = point(isoDay(new Date()), 10000, 20000, 150000, 12000, -6200);
    netWorthCall().flush(netWorth({today, points: [point('2025-11-28', 5000, 10000, 150000, 12000, -6200), today],
      otherAssets: 2, debts: 1,
      excluded: {accounts: 0, realEstates: 0, otherAssets: 1, debts: 1, currencies: ['CHF', 'USD']}}));
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    const tiles = Array.from(el.querySelectorAll('.tiles .tile'));
    expect(text(tiles[2])).toContain('€162,000');
    expect(text(tiles[2])).toContain('1 property, 2 assets');
    expect(text(tiles[3])).toContain('−\u2060€6,200');
    expect(text(tiles[3])).toContain('1 debt');
    expect(tiles[3].getAttribute('href')).toBe('/assets');
    // shares of what is owned (192,000), so they never add up to more than 100% because of a debt
    expect(text(tiles[0])).toContain('5% of what you own');
    expect(text(tiles[1])).toContain('10% of what you own');
    expect(text(tiles[2])).toContain('84% of what you own');
    expect(text(tiles[3])).toContain('equal to 3% of what you own');
    expect(text(el.querySelector('#home-shares'))).toContain('before the debts');
    expect(text(el.querySelector('.note'))).toBe('2 items in CHF, USD are not in the total: nothing is converted.');
  });

  it('the open taxes on realised gains are in the debts with their due date; the latent ones only under the total', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    const today = point(isoDay(new Date()), 10000, 20000, 150000, 0, -18.2);
    const latent = {securitiesGain: 1600, securitiesTax: 416, cryptoGain: 100, cryptoRate: 0.33, cryptoTax: 33, total: 449};
    const open2026 = {year: 2026, category: 'SECURITIES' as const, sales: 2, gains: 120, losses: -50, net: 70, rate: 0.26,
      amount: 18.2, dueDate: '2027-06-30', state: 'ACCRUING' as const, manual: false, paidOn: null, paymentId: null,
      paymentText: null};
    netWorthCall().flush(netWorth({today, points: [point('2025-11-28', 5000, 10000, 150000), today],
      taxes: {open: [open2026], owed: 18.2, latent, netOfLatent: today.total - 449}}));
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    const tiles = Array.from(el.querySelectorAll('.tiles .tile'));
    expect(text(tiles[3])).toContain('−⁠€18');
    expect(text(tiles[3])).toContain('taxes on 2026 gains €18, due 30 Jun 2027');
    // the figure stays the total; the latent taxes are a line under it, for information
    expect(text(el.querySelector('app-figure .big'))).toBe('€179,982');
    expect(text(el.querySelector('.latent'))).toBe('Net of latent taxes: ~€179,533');
    expect(text(el.querySelector('.latent + .note'))).toBe('About €449 of taxes if everything were sold today (26% of the '
      + 'gains of each investment, 33% of the crypto gains): for information, not in the total.');

    TestBed.inject(I18nService).setLang('it');
    fixture.detectChanges();
    expect(text(el.querySelector('.latent'))).toMatch(/^Al netto delle tasse latenti: ~179\.533\s€$/);
  });

  it('no latent taxes: no line under the total', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    netWorthCall().flush(netWorth({taxes: {open: [], owed: 0, netOfLatent: 180000,
      latent: {securitiesGain: 0, securitiesTax: 0, cryptoGain: 0, cryptoRate: 0.33, cryptoTax: 0, total: 0}}}));
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    expect(el.querySelector('.latent')).toBeNull();
    expect(text(el.querySelectorAll('.tiles .tile')[3])).toContain('none recorded');
  });

  it('fixed costs of this month against the average, what to set aside, movements without a category to assign', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    netWorthCall().flush(netWorth());
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts(costs({monthsUsed: 12, monthly: 612.4, yearly: 7348.8, setAside: 620, thisMonth: 418, uncategorized: 3,
      categories: [{id: 1, name: 'Casa di prova', total: 7348.8, monthly: 612.4, yearly: 7348.8, thisMonth: 418, movements: 12}]}));
    fixture.detectChanges();
    const card = el.querySelector('section.costs')!;
    expect(text(card.querySelector('h2'))).toBe('Fixed costs of November');
    expect(card.querySelector('.card-head a')?.getAttribute('href')).toBe('/costs');
    expect(text(card.querySelector('app-month-bar .line'))).toBe('€418 out of an average of €612 a month');
    // the bar has its words: as its label and written under it
    expect(card.querySelector('app-month-bar .bar')?.getAttribute('aria-label')).toBe('68% of the monthly average');
    expect(text(card.querySelector('app-month-bar .share'))).toBe('68% of the monthly average');
    expect(text(card.querySelector('.aside'))).toBe('To set aside: €620 a month');

    const todo = Array.from(el.querySelectorAll('.todo li')).find(li => text(li.querySelector('.t')) === '3 movements without a category')!;
    expect(todo.querySelector('app-icon')).toBeTruthy();
    expect(todo.querySelector('.act a')?.getAttribute('href')).toBe('/costs/uncategorized');
    expect(text(todo.querySelector('.act a'))).toBe('Assign');
  });

  it('no fixed cost yet: the card says how to start; above the average the bar says by how much', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    netWorthCall().flush(netWorth());
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
    fixture.detectChanges();
    const card = el.querySelector('section.costs')!;
    expect(text(card)).toContain('No fixed cost yet');
    expect(card.querySelector('app-load-state a')?.getAttribute('href')).toBe('/costs/rules');
    expect(el.querySelector('.all-good')).toBeTruthy();
  });

  it('days since a date', () => {
    const now = new Date(2026, 10, 28, 15, 0);
    expect(daysSince('2026-11-28', now)).toBe(0);
    expect(daysSince('2026-11-17T10:00:00', now)).toBe(11);
    expect(daysSince(null, now)).toBeNull();
  });

  function flushRest() {
    netWorthCall().flush(netWorth());
    latestCall().flush([]);
    flushInstruments([]);
    flushCosts();
  }

  it('an account fed by files with no new movements: a line of To do that leads to the import of its kind', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    netWorthCall().flush(netWorth());
    latestCall().flush([]);
    const base = {enabled: true, days: 30, automatic: true, kind: null};
    flushInstruments([], [
      {...base, accountId: 'a1', account: 'Conto Bollette', lastDate: '2026-10-12', lastImport: '2026-10-20', since: '2026-10-20',
        daysSince: 46, due: true, kind: 'REVOLUT'},
      {...base, accountId: 'a2', account: 'Conto Fresco', lastDate: '2026-12-01', lastImport: null, since: '2026-12-01',
        daysSince: 4, due: false},
      {...base, accountId: 'a3', account: 'Conto Senza Storia', lastDate: '2026-09-01', lastImport: null, since: '2026-09-01',
        daysSince: 95, due: true}]);
    flushCosts();
    fixture.detectChanges();
    const items = Array.from(el.querySelectorAll('.todo li'));
    expect(items.map(li => text(li.querySelector('.t')))).toEqual(
      ['Conto Bollette: not updated since 20 Oct 2026', 'Conto Senza Storia: not updated since 1 Sept 2026']);
    expect(text(items[0].querySelector('.small'))).toBe('Import the latest statement to bring it up to date.');
    expect(items[0].classList.contains('warn')).toBe(true);
    const go = items[0].querySelector('.act a')!;
    expect(text(go)).toBe('Import a statement');
    expect(go.getAttribute('href')).toBe('/import?type=REVOLUT');
    // no import in the history: the import page finds the kind from the file
    expect(items[1].querySelector('.act a')?.getAttribute('href')).toBe('/import');
  });

  it('the plan: where the investments are against it in one sentence (the chart is on its page), and the way to open it', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    http.expectOne('/api/plans').flush({money: null, plans: [{id: 7, name: 'Piano di prova', versions: 2,
      savedAt: '2026-06-28T19:00:00Z', targetDate: '2045-06-30', tracking: {version: 2, savedOn: '2026-06-28',
        status: 'ON_TRACK', month: '2026-10', planned: 58000, actual: 59820, gap: 1820, gapShare: 0.0314,
        nextCheck: '2026-12-01', points: [{month: '2026-06', planned: 50000, actual: 50000},
          {month: '2026-10', planned: 58000, actual: 59820}]}}]});
    fixture.detectChanges();
    const card = el.querySelector('.card.plan')!;
    expect(text(card.querySelector('h2'))).toBe('Plan “Piano di prova”');
    expect(card.querySelector('a')?.getAttribute('href')).toBe('/plan/7');
    expect(text(card.querySelector('app-plan-tracking .status'))).toBe('On track: €1,820 above the plan (+3.1%) at the end of October 2026');
    expect(card.querySelector('app-chart')).toBeNull();
    flushRest();
  });

  it('no plan yet: the card says so and leads to /plan; a failed call has Retry', () => {
    const fixture = open();
    const el: HTMLElement = fixture.nativeElement;
    http.expectOne('/api/plans').flush({money: null, plans: []});
    fixture.detectChanges();
    const card = el.querySelector('.card.plan')!;
    expect(text(card)).toContain('No plan yet');
    expect(card.querySelector('a.btn')?.getAttribute('href')).toBe('/plan');
    fixture.componentInstance.loadPlan();
    http.expectOne('/api/plans').flush('no', {status: 500, statusText: 'Error'});
    fixture.detectChanges();
    expect(card.querySelector('[role=alert] button')).toBeTruthy();
    flushRest();
  });
});
