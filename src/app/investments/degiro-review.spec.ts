import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {provideRouter} from '@angular/router';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {BrokerRow, DegiroReviewComponent} from './degiro-review.component';

// made-up data only
function row(id: number, quantity: number, price: number, extra: Partial<BrokerRow> = {}): BrokerRow {
  return {id, datetime: '2023-07-03T09:36:00.000+00:00', isin: 'IE0000000011', description: 'ETF FINTO MONDO', quantity,
    price, fee: 0, currency: null, feeCurrency: null, orderId: null, ...extra};
}

describe('Check against Degiro', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('the Portfolio.csv is checked on the import page: a link with its kind', () => {
    const fixture = TestBed.createComponent(DegiroReviewComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const link = el.querySelector('a.btn');
    expect(text(link)).toBe('Import a file');
    expect(link?.getAttribute('href')).toBe('/import?type=DEGIRO_PORTFOLIO');
    expect(el.querySelector('input[type=file]')).toBeNull();
  });

  it('the copies of an old import are taken out one by one, after a yes; conversions are not sales', () => {
    const fixture = TestBed.createComponent(DegiroReviewComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    let changed = 0;
    page.changed.subscribe(() => changed++);
    const review = {
      copies: [{keep: row(205, 4, 38.535, {currency: 'EUR', orderId: 'o-1'}), drop: row(116, 4, 38.54)}],
      conversions: [{out: row(194, -58, 40.6934, {datetime: '2023-12-06T00:00:00.000+00:00'}),
        in: row(192, 58, 40.6934, {datetime: '2023-12-06T00:00:00.000+00:00', description: 'ETF NUOVO NOME'})}],
      sales: []};
    page.look();
    http.expectOne('/api/brokers/transactions/review').flush(review);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(Array.from(el.querySelectorAll('h3')).map(text)).toEqual(['Rows imported twice: 1', 'Product changes and mergers: 1']);

    page.confirming.set(116);
    fixture.detectChanges();
    expect(text(el.querySelector('.rows li .buttons'))).toContain('Yes, take it out');
    page.drop(116);
    const del = http.expectOne('/api/brokers/transactions/116');
    expect(del.request.method).toBe('DELETE');
    del.flush(null, {status: 204, statusText: 'No Content'});
    expect(changed).toBe(1);
    http.expectOne('/api/brokers/transactions/review').flush({copies: [], conversions: review.conversions, sales: []});
    fixture.detectChanges();
    expect(text(el.querySelector('[aria-live=polite]'))).toBe('Copy taken out: the positions are worked out again.');
    expect(el.textContent).toContain('No copies and no sales');
  });
});
