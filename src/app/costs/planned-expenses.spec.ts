import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {CostsPageComponent} from './costs-page.component';
import {FixedCosts, PlannedExpense, PlannedExpenses} from './costs.service';
import {checkPlanned} from './planned-expenses.component';

// made-up data only
const NOTHING_FIXED: FixedCosts = {currency: 'EUR', months: 12, monthsUsed: 12, from: '2025-11-01', to: '2026-10-31',
  month: '2026-11', monthly: null, yearly: null, setAside: null, roundingStep: 10, thisMonth: 0, categories: [],
  upcoming: [], otherCurrencies: [], uncategorized: 0};

const BOILER: PlannedExpense = {id: 7, name: 'Caldaia di prova', amount: 2400, referenceMonth: '2019-03', everyYears: 15,
  nextDue: '2033-05', dueMonth: '2033-05', amountToday: 2900.5, amountAtDue: 3400, monthlySetAside: 18.89, yearly: 193.37};
const BIKE: PlannedExpense = {id: 8, name: 'Bici di prova', amount: 600, referenceMonth: '2023-11', everyYears: 1,
  nextDue: '2025-06', dueMonth: '2027-06', amountToday: 640, amountAtDue: 660, monthlySetAside: 55, yearly: 640};

function planned(items: PlannedExpense[] = [BIKE, BOILER]): PlannedExpenses {
  return {month: '2026-11', inflationRate: 2, indexLastMonth: '2026-10', items,
    monthlySetAside: items.reduce((s, p) => s + p.monthlySetAside, 0), yearly: items.reduce((s, p) => s + p.yearly, 0)};
}

describe('Planned expenses on the fixed costs page', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (el: Element, label: string) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(b => text(b) === label)!;
  const type = (input: HTMLInputElement | null, value: string) => {
    input!.value = value;
    input!.dispatchEvent(new Event('input'));
  };

  async function page() {
    const fixture = TestBed.createComponent(CostsPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/fixed-costs/suggestions').flush([]);
    http.expectOne(r => r.url === '/api/fixed-costs').flush(NOTHING_FIXED);
    http.expectOne('/api/planned-expenses').flush(planned());
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement.querySelector('app-planned-expenses');
    return {fixture, el};
  }

  it('every item: how often, next due, the amount then, what to set aside a month; the totals; how it is counted', async () => {
    const {el} = await page();
    expect(text(el.querySelector('h2'))).toBe('Planned expenses');
    expect(text(el.querySelector('.totals'))).toBe('Set aside €74 a month · €833 a year in the FIRE expenses');
    const items = Array.from(el.querySelectorAll('.items li'));
    expect(items.length).toBe(2);
    expect(text(items[0].querySelector('.name'))).toBe('Bici di prova');
    expect(text(items[0].querySelector('.amt'))).toBe('€55.00 a month');
    expect(text(items[0].querySelectorAll('.meta')[0])).toBe('every year · next June 2027 · €660 then');
    expect(text(items[1].querySelector('.amt'))).toBe('€18.89 a month');
    expect(text(items[1].querySelectorAll('.meta')[0])).toBe('every 15 years · next May 2033 · €3,400 then');
    expect(text(items[1].querySelectorAll('.meta')[1])).toBe('€2,400 at the prices of March 2019 · €2,901 today');
    expect(text(el.querySelector('.note'))).toContain('up to October 2026, then 2.0% a year');
  });

  it('added with the errors next to the fields first, changed, refused by the server, deleted after asking', async () => {
    const {fixture, el} = await page();

    button(el, 'New planned expense').click();
    fixture.detectChanges();
    await fixture.whenStable();
    button(el, 'Save').click();
    fixture.detectChanges();
    expect(text(el.querySelector('#planned-name-err'))).toBe('Write a name.');
    expect(text(el.querySelector('#planned-amount-err'))).toBe('Write an amount of 0 or more, at most two decimals.');
    expect(text(el.querySelector('#planned-years-err'))).toBe('A whole number of years, from 1 to 100.');
    expect(el.querySelector('#planned-name')?.getAttribute('aria-invalid')).toBe('true');

    type(el.querySelector('#planned-name'), 'Tetto di prova');
    type(el.querySelector('#planned-amount'), '9000');
    type(el.querySelector('#planned-ref'), '2024-02');
    type(el.querySelector('#planned-years'), '25');
    type(el.querySelector('#planned-due'), '2049-02');
    fixture.detectChanges();
    button(el, 'Save').click();
    const created = http.expectOne('/api/planned-expenses');
    expect(created.request.method).toBe('POST');
    expect(created.request.body).toEqual({name: 'Tetto di prova', amount: 9000, referenceMonth: '2024-02', everyYears: 25,
      nextDue: '2049-02'});
    created.flush({...BOILER, id: 9, name: 'Tetto di prova'});
    http.expectOne('/api/planned-expenses').flush(planned());
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]'))).toBe('Tetto di prova added.');
    expect(el.querySelector('form')).toBeNull();

    // changed: the form is filled; the server refuses the years, said next to the field
    button(el, 'Change Caldaia di prova').click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect((el.querySelector('#planned-ref') as HTMLInputElement).value).toBe('2019-03');
    type(el.querySelector('#planned-amount'), '2500');
    fixture.detectChanges();
    button(el, 'Save').click();
    const refused = http.expectOne('/api/planned-expenses/7');
    expect(refused.request.method).toBe('PUT');
    expect(refused.request.body.amount).toBe(2500);
    refused.flush({status: 400, message: 'PLANNED_EVERY_YEARS'}, {status: 400, statusText: 'Bad Request'});
    fixture.detectChanges();
    expect(text(el.querySelector('#planned-years-err'))).toBe('A whole number of years, from 1 to 100.');
    button(el, 'Cancel').click();
    fixture.detectChanges();
    expect(el.querySelector('form')).toBeNull();

    // deleted only after the question in the row
    button(el, 'Delete Bici di prova').click();
    fixture.detectChanges();
    expect(text(el.querySelector('.confirm .q'))).toBe('Delete Bici di prova?');
    button(el.querySelector('.confirm')!, 'Delete').click();
    const deleted = http.expectOne('/api/planned-expenses/8');
    expect(deleted.request.method).toBe('DELETE');
    deleted.flush(null);
    http.expectOne('/api/planned-expenses').flush(planned([BOILER]));
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]'))).toBe('Bici di prova deleted.');
    expect(el.querySelectorAll('.items li').length).toBe(1);
  });

  it('none yet: what they are for; the checks of the form', async () => {
    const fixture = TestBed.createComponent(CostsPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/fixed-costs/suggestions').flush([]);
    http.expectOne(r => r.url === '/api/fixed-costs').flush(NOTHING_FIXED);
    http.expectOne('/api/planned-expenses').flush(planned([]));
    fixture.detectChanges();
    expect(text(fixture.nativeElement.querySelector('app-planned-expenses .small'))).toContain('Big costs that come back');

    const ok = {id: null, name: 'x', amount: '10.5', referenceMonth: '2026-11', everyYears: 3, nextDue: '2030-01'};
    expect(checkPlanned(ok, '2026-11')).toEqual({});
    expect(checkPlanned({...ok, amount: '1.234'}, '2026-11').amount).toBe('planned.error.amount');
    expect(checkPlanned({...ok, referenceMonth: '2026-12'}, '2026-11').referenceMonth).toBe('planned.error.future');
    expect(checkPlanned({...ok, referenceMonth: '2026-13'}, '2026-11').referenceMonth).toBe('planned.error.month');
    expect(checkPlanned({...ok, everyYears: 2.5}, '2026-11').everyYears).toBe('planned.error.years');
    expect(checkPlanned({...ok, everyYears: 101}, '2026-11').everyYears).toBe('planned.error.years');
    expect(checkPlanned({...ok, nextDue: ''}, '2026-11').nextDue).toBe('planned.error.month');
  });
});
