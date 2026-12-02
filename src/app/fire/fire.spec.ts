import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {FirePageComponent} from './fire-page.component';
import {FireAnswer} from './fire.service';

// made-up data only
function answer(overrides: Partial<FireAnswer['result']> = {}): FireAnswer {
  return {
    settings: {birthDate: '1990-05-01', expectedExpenses: null, months: 12, withdrawalRate: 3.5, monthlySaving: null,
      savingIncrease: 0, ratePrudent: 2, rateBase: 4, rateOptimistic: 5.5, includeRealEstate: false,
      includeOtherAssets: false, includeDebts: true, excludedCategories: [], excludedMovements: [], pensionMonthly: null,
      pensionAge: null},
    facts: {months: 12, fixedYearly: 5000, variableYearly: 12000, plannedYearly: 1000, computedExpenses: 18000,
      variableByCategory: [{categoryId: 4, category: 'Spesa', yearly: 7000, excluded: false},
        {categoryId: 9, category: 'Investimenti', yearly: 5000, excluded: false}],
      fixedCheck: [{categoryId: 2, category: 'Casa', planned: 4800, paid: 5000}], investments: 50000, cash: 10000,
      realEstate: 0, otherAssets: 0, debts: 0, investable: 60000, gainShare: 0.2, actualMonthlySaving: 900,
      historicalXirr: 0.08, historicalRealXirr: 0.06, inflation: null},
    result: {expenses: 18000, fiNumber: 540000, fiNumbers: [{rate: 3, fiNumber: 630000}, {rate: 3.5, fiNumber: 540000},
      {rate: 4, fiNumber: 472000}],
      scenarios: [{key: 'PRUDENT', rate: 2, fiMonth: '2052-03', age: 61, fiNumber: 560000},
        {key: 'BASE', rate: 4, fiMonth: '2046-07', age: 56, fiNumber: 555000},
        {key: 'OPTIMISTIC', rate: 5.5, fiMonth: null, age: null, fiNumber: null}],
      levers: [{key: 'SAVE_100_MORE', fiMonth: '2045-11', age: 55}, {key: 'EXPENSES_10_LESS', fiMonth: '2044-02', age: 53},
        {key: 'HALF_FROM_WORK', fiMonth: '2035-01', age: 44}],
      labels: ['2026-12', '2027-12'], prudent: [60000, 73000], base: [60000, 74500], optimistic: [60000, 75600],
      target: [560000, 560000], ...overrides}
  };
}

describe('FIRE', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  // the text of each row, its cells or parts joined by a space
  const rows = (el: Element, selector: string) =>
    Array.from(el.querySelectorAll(selector)).map(r => Array.from(r.children).map(text).join(' '));

  it('the FI dates with the age, the numbers, the levers; a category left out asks the numbers again', () => {
    const fixture = TestBed.createComponent(FirePageComponent);
    fixture.detectChanges();
    http.expectOne('/api/fire').flush(answer());
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const tiles = Array.from(el.querySelectorAll('.tile')).map(text);
    expect(tiles[1]).toContain('Base · 4% real');
    expect(tiles[1]).toContain('July 2046');
    expect(tiles[1]).toContain('at 56');
    expect(tiles[2]).toContain('not within 60 years');
    expect(rows(el, 'li')).toContain('At 3.5% a year €540,000');
    expect(text(el)).toContain('Half of the expenses from part-time work (Coast/Barista FI)');
    expect(rows(el, 'tbody tr')).toContain('Casa €4,800 €5,000');
    // the planned expenses: their own line of the expenses, linked to where they are kept
    expect(rows(el, 'li')).toContain('Planned expenses (every few years) €1,000');
    expect(el.querySelector('a[href="/costs"]')).toBeTruthy();

    const page = fixture.componentInstance;
    page.toggleCategory(9);
    const preview = http.expectOne('/api/fire/preview');
    expect(preview.request.body.excludedCategories).toEqual([9]);
    expect(preview.request.body.monthlySaving).toBeNull();
    preview.flush(answer({expenses: 13000}));
    fixture.detectChanges();

    page.save();
    const save = http.expectOne('/api/fire/settings');
    expect(save.request.method).toBe('PUT');
    save.flush(answer());
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]'))).toBe('Settings saved.');
  });

  it('a refused setting says why', () => {
    const fixture = TestBed.createComponent(FirePageComponent);
    fixture.detectChanges();
    http.expectOne('/api/fire').flush(answer());
    fixture.detectChanges();
    fixture.componentInstance.save();
    http.expectOne('/api/fire/settings').flush({code: 'FIRE_RATE_ORDER', message: 'x'}, {status: 400, statusText: 'Bad Request'});
    fixture.detectChanges();
    expect(text(fixture.nativeElement.querySelector('[role=alert]'))).toBe('Prudent, base and optimistic must go up.');
  });
});
