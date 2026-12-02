import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {PensionFundsComponent} from './pension-funds.component';
import {PensionFund} from './pension.service';

// made-up data only
function fund(extra: Partial<PensionFund> = {}): PensionFund {
  return {id: 4, name: 'Fondo pensione', provider: 'Banca Esempio', currency: 'EUR', accessAge: null,
    monthlyContribution: 170, valueDay: '2026-12-02', value: 5000, contributed: 4600, growth: 400, estimate: true,
    rows: [{day: '2026-10-31', contributed: 4430, value: 4800, source: 'ESTIMATE'},
      {day: '2026-12-02', contributed: 4600, value: 5000, source: 'ESTIMATE'}], ...extra};
}

describe('Pension funds', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('the value with what was paid in, marked as an estimate, the age it opens at; a new one from the form', () => {
    const fixture = TestBed.createComponent(PensionFundsComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    http.expectOne('/api/pension-funds').flush([fund()]);
    fixture.detectChanges();
    const item = el.querySelector('.items > li') as HTMLElement;
    expect(text(item.querySelector('.amount'))).toContain('€5,000');
    expect(text(item.querySelector('.amount'))).toContain('estimate');
    expect(text(item.querySelector('.meta'))).toContain('paid in €4,600, growth +');
    expect(text(item.querySelector('.meta'))).toContain('available from 67');
    expect(text(item.querySelector('summary'))).toBe('Values over time (2)');

    const page = fixture.componentInstance;
    page.startNew();
    page.form.update(f => f && {...f, accessAge: '62', monthly: '171,97'});
    page.save();
    const post = http.expectOne('/api/pension-funds');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({name: 'Pension fund', provider: null, currency: null, accessAge: 62,
      monthlyContribution: 171.97});
    post.flush(fund({id: 5, name: 'Pension fund'}));
    http.expectOne('/api/pension-funds').flush([fund(), fund({id: 5, name: 'Pension fund'})]);
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]'))).toBe('Pension fund added.');
    expect(el.querySelectorAll('.items > li').length).toBe(2);
  });

  it('an age out of range is refused before sending', () => {
    const fixture = TestBed.createComponent(PensionFundsComponent);
    fixture.detectChanges();
    http.expectOne('/api/pension-funds').flush([]);
    fixture.detectChanges();
    expect(text(fixture.nativeElement)).toContain('No pension fund.');
    const page = fixture.componentInstance;
    page.startNew();
    page.form.update(f => f && {...f, accessAge: '6.5'});
    page.save();
    fixture.detectChanges();
    expect(text(fixture.nativeElement.querySelector('[role=alert]'))).toBe('The age goes from 50 to 80.');
  });
});
