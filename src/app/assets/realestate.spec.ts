import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {ActivatedRoute, convertToParamMap, provideRouter} from '@angular/router';
import {RealEstatePageComponent} from './realestate-page.component';
import {changeRequest, Details, emptyChange, propertyDraftOf, propertyRequest, validateProperty, valueOn,
  valueSeries} from './realestate.service';

// made-up data only: no real address or cadastral identifiers
function details(overrides: Partial<Details> = {}): Details {
  return {
    realEstate: {id: 5, name: 'Flat (example)', address: '1 Example Street', purchaseDate: '2024-03-10',
      purchasePrice: 50000, currentEstimatedValue: 80080, monthlyRent: null, monthlyExpenses: null, currency: 'EUR',
      municipality: 'Example town', municipalityCode: 'Z999', cadastralSheet: '1', cadastralParcel: '100',
      cadastralSubunit: '5', cadastralCategory: 'A/3', cadastralClass: '2', cadastralRooms: 4.5, cadastralSurfaceM2: 70,
      surfaceExclUncoveredM2: 68, cadastralIncome: 400, ownershipPercent: 50, floor: '2', yearBuilt: 1970},
    value: 80080, kind: 'ESTIMATE', ownedValue: 40040,
    estimate: {surfaceM2: 70, year: 2026, half: 1, zone: 'C1', minPerM2: 900, maxPerM2: 1100, basePerM2: 1000,
      factors: [
        {coefficient: 'ENERGY', option: 'C', factor: 1.04, own: false},
        {coefficient: 'CONDITION', option: 'RENOVATED', factor: 1.1, own: false},
        {coefficient: 'FLOOR', option: null, factor: 1, own: false},
        {coefficient: 'EXPOSURE', option: null, factor: 1, own: false},
        {coefficient: 'BUILDING', option: null, factor: 1, own: false},
        {coefficient: 'EXTRAS', option: null, factor: 1, own: false}],
      product: 1.144, value: 80080, low: 72072, high: 88088},
    points: [
      {date: '2024-03-10', value: 50000, kind: 'PURCHASE'},
      {date: '2025-01-01', value: 68600, kind: 'ESTIMATE'},
      {date: '2025-09-15', value: 80080, kind: 'ESTIMATE'}],
    changes: [
      {id: 11, effectiveOn: '2024-03-10', note: 'As bought', surfaceM2: 70, energyClass: 'F', condition: 'FAIR',
        floorLift: null, exposure: null, building: null, extras: [], costs: [], gain: null, spent: 0, otherCosts: 0},
      {id: 12, effectiveOn: '2025-09-15', note: null, surfaceM2: null, energyClass: 'C', condition: 'RENOVATED',
        floorLift: null, exposure: null, building: null, extras: null,
        costs: [{id: 21, amount: 800, currency: 'EUR', paidOn: '2025-08-01', note: 'Builder (example)', bankTransactionId: 99}],
        gain: 11480, spent: 800, otherCosts: 0}],
    quotes: [{year: 2025, half: 1, start: '2025-01-01', minPerM2: 900, maxPerM2: 1100, zone: 'C1'}],
    valuations: [],
    factors: [],
    coefficients: [
      {code: 'ENERGY', multiple: false, options: [{code: 'C', factor: 1.04}, {code: 'F', factor: 0.98}]},
      {code: 'CONDITION', multiple: false, options: [{code: 'FAIR', factor: 1}, {code: 'RENOVATED', factor: 1.1}]},
      {code: 'FLOOR', multiple: false, options: [{code: 'GROUND', factor: 0.9}]},
      {code: 'EXPOSURE', multiple: false, options: [{code: 'GOOD', factor: 1.03}]},
      {code: 'BUILDING', multiple: false, options: [{code: 'GOOD', factor: 1.05}]},
      {code: 'EXTRAS', multiple: true, options: [{code: 'CELLAR', factor: 1.02}]}],
    ...overrides
  };
}

describe('Real estate', () => {
  describe('value over time', () => {
    const points = details().points;

    it('holds each value until the next point, nothing before the purchase', () => {
      expect(valueOn(points, '2024-03-09', '2024-03-10')).toBeNull();
      expect(valueOn(points, '2024-03-10', '2024-03-10')).toBe(50000);
      expect(valueOn(points, '2024-12-31', '2024-03-10')).toBe(50000);
      expect(valueOn(points, '2025-01-01', '2024-03-10')).toBe(68600);
      expect(valueOn(points, '2026-06-01', '2024-03-10')).toBe(80080);
      // without a purchase date the first point counts on the days before it
      expect(valueOn(points, '2020-01-01', null)).toBe(50000);
    });

    it('draws from the purchase to today, month ends, every point and change, the changes marked', () => {
      const s = valueSeries(details(), '2025-10-20');
      expect(s.labels[0]).toBe('2024-03-10');
      expect(s.labels.at(-1)).toBe('2025-10-20');
      expect(s.labels).toContain('2024-03-31');
      expect(s.labels).toContain('2025-01-01');
      expect(s.labels).toContain('2025-09-15');
      expect([...s.labels].sort()).toEqual(s.labels);
      const i = s.labels.indexOf('2025-09-15');
      expect(s.values[i]).toBe(80080);
      expect(s.marks[i]).toBe(80080);
      expect(s.marks[s.labels.indexOf('2025-01-01')]).toBeNull();
      expect(valueSeries(details({points: []}), '2025-10-20').labels).toEqual([]);
    });
  });

  describe('forms', () => {
    it('sends a change with "as before" as null and the extras only when they change', () => {
      const d = emptyChange('2026-12-01');
      d.energyClass = 'C';
      expect(changeRequest(d)).toEqual({effectiveOn: '2026-12-01', note: null, surfaceM2: null, energyClass: 'C',
        condition: null, floorLift: null, exposure: null, building: null, extras: null});
      d.extras = ['CELLAR'];
      d.surfaceM2 = 70;
      expect(changeRequest(d)['extras']).toEqual(['CELLAR']);
      expect(changeRequest(d)['surfaceM2']).toBe(70);
    });

    it('saves the property without its value: the value only moves with the timeline', () => {
      const body = propertyRequest(propertyDraftOf(details().realEstate));
      expect(body['currentEstimatedValue']).toBeUndefined();
      expect(body['cadastralCategory']).toBe('A/3');
      expect(body['ownershipPercent']).toBe(50);
      expect(body['currency']).toBe('EUR');
    });

    it('checks the cadastral fields like the server', () => {
      const d = propertyDraftOf(details().realEstate);
      expect(validateProperty(d, '2026-12-01')).toEqual({});
      Object.assign(d, {municipalityCode: '9999', cadastralCategory: 'Z/3', cadastralSheet: '12-b', cadastralRooms: 5.3,
        cadastralSurfaceM2: 0, ownershipPercent: 101, yearBuilt: 2027});
      const e = validateProperty(d, '2026-12-01');
      expect(Object.keys(e).sort()).toEqual(['cadastralCategory', 'cadastralRooms', 'cadastralSheet', 'cadastralSurfaceM2',
        'municipalityCode', 'ownershipPercent', 'yearBuilt']);
    });
  });

  describe('page', () => {
    let http: HttpTestingController;

    beforeEach(() => {
      localStorage.clear();
      TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        {provide: ActivatedRoute, useValue: {snapshot: {paramMap: convertToParamMap({id: '5'})}}}]});
      http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => http.verify());

    const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const button = (el: HTMLElement, label: string) =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(b => text(b).startsWith(label))!;

    function open(d: Details = details()) {
      const fixture = TestBed.createComponent(RealEstatePageComponent);
      fixture.detectChanges();
      http.expectOne('/api/realestate/5/details').flush(d);
      fixture.detectChanges();
      return {fixture, el: fixture.nativeElement as HTMLElement};
    }

    it('shows the value, labelled as an estimate, with its breakdown and the timeline', () => {
      const {el} = open();
      expect(text(el.querySelector('h1'))).toBe('Flat (example)');
      expect(text(el.querySelector('.big'))).toContain('80,080');
      expect(text(el)).toContain('Your share (50%)');
      const breakdown = text(el.querySelector('.breakdown'));
      expect(breakdown).toContain('OMI base');
      expect(breakdown).toContain('Energy class');
      expect(breakdown).toContain('×1.04');
      expect(breakdown).toContain('Renovated');
      expect(breakdown).toContain('72,072');
      expect(breakdown).toContain('88,088');
      expect(text(el.querySelector('.estimate-label'))).toContain('Estimate');
      expect(el.querySelector('a[href*="agenziaentrate.gov.it"]')).toBeTruthy();
      const items = el.querySelectorAll('.timeline > li');
      expect(items.length).toBe(2);
      expect(text(items[1])).toContain('Energy class: C');
      expect(text(items[1])).toContain('11,480 with the same OMI quote');
      expect(text(items[1])).toContain('spent €800');
      expect(text(items[1])).toContain('from the bank');
      expect(el.querySelector('app-chart')).toBeTruthy();
    });

    it('says what is missing when there is no estimate', () => {
      const {el} = open(details({estimate: null, quotes: [], kind: 'PURCHASE', value: 50000}));
      expect(text(el)).toContain('add the OMI quote');
    });

    it('adds a change from a date with the same choices', async () => {
      const {fixture, el} = open();
      button(el, 'Add change from a date').click();
      fixture.detectChanges();
      await fixture.whenStable();
      const form = el.querySelector('app-change-form')!;
      expect(form).toBeTruthy();
      const energy = form.querySelector<HTMLSelectElement>('select[name="energyClass"]')!;
      expect(Array.from(energy.options).map(o => o.value)).toEqual(['', 'C', 'F']);
      energy.value = 'F';
      energy.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      form.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
      const req = http.expectOne('/api/realestate/5/changes');
      expect(req.request.method).toBe('POST');
      expect(req.request.body.energyClass).toBe('F');
      expect(req.request.body.extras).toBeNull();
      req.flush({});
      http.expectOne('/api/realestate/5/details').flush(details());
    });

    it('finds bank movements around a change and links the ticked ones as costs', () => {
      const {fixture, el} = open();
      const second = el.querySelectorAll('.timeline > li')[1] as HTMLElement;
      button(second, 'Find in bank movements').click();
      fixture.detectChanges();
      http.expectOne('/api/realestate/5/changes/12/candidates').flush({from: '2024-09-15', to: '2025-12-14', min: 1000,
        movements: [
          {id: 99, date: '2025-08-01', amount: -800, currency: 'EUR', description: 'Bonifico parlante 16-bis (example)',
            marker: true, linked: true},
          {id: 100, date: '2025-08-20', amount: -5000, currency: 'EUR', description: 'Big payment (example)',
            marker: false, linked: false}]});
      fixture.detectChanges();
      const boxes = el.querySelectorAll<HTMLInputElement>('.candidates input[type=checkbox]');
      expect(boxes.length).toBe(2);
      expect(boxes[0].disabled).toBe(true);
      expect(text(el.querySelector('.candidates'))).toContain('works');
      boxes[1].click();
      fixture.detectChanges();
      button(el, 'Link 1 as costs').click();
      const req = http.expectOne('/api/realestate/5/changes/12/costs');
      expect(req.request.body).toEqual({bankTransactionId: 100});
      req.flush({});
      http.expectOne('/api/realestate/5/details').flush(details());
      fixture.detectChanges();
      expect(text(el.querySelector('.status'))).toContain('1 movement linked');
    });

    it('sets the OMI zone and row, then reads the semesters from the site', () => {
      const {fixture, el} = open();
      button(el, 'Zone and row of the quotes').click();
      http.expectOne('/api/realestate/omi/options').flush({types: ['Abitazioni civili', 'Abitazioni di tipo economico'],
        conditions: ['NORMALE', 'OTTIMO', 'SCADENTE']});
      fixture.detectChanges();
      const page = fixture.componentInstance;
      page.omiDraft = {...page.omiDraft, province: 'zz'};
      page.loadOmiZones();
      const zones = http.expectOne(r => r.url === '/api/realestate/omi/zones');
      expect(zones.request.params.get('province')).toBe('ZZ');
      expect(zones.request.params.get('municipality')).toBe('Z999');
      zones.flush([{id: 'ZZ0001', code: 'C1', band: 'Semicentrale/EXAMPLE'}]);
      page.pickOmiZone('C1');
      page.omiDraft = {...page.omiDraft, type: 'Abitazioni di tipo economico', auto: true};
      page.saveOmi(true);
      const put = http.expectOne('/api/realestate/5/omi-settings');
      expect(put.request.body).toEqual({province: 'ZZ', zone: 'C1', band: 'Semicentrale/EXAMPLE',
        type: 'Abitazioni di tipo economico', condition: 'NORMALE', auto: true});
      put.flush(put.request.body);
      const read = http.expectOne('/api/realestate/5/omi/fetch');
      expect(read.request.method).toBe('POST');
      read.flush({added: 3, alreadyThere: 1, status: 'OK', checkedAt: '2026-12-02T08:00:00Z'});
      http.expectOne('/api/realestate/5/details').flush(details({quotes: [{year: 2025, half: 1, start: '2025-01-01',
        minPerM2: 900, maxPerM2: 1100, zone: 'C1', source: 'OMI_AUTO'}]}));
      fixture.detectChanges();
      expect(text(el.querySelector('.status'))).toContain('3 semesters read from the site');
      expect(text(el)).toContain('from the site');
      expect(text(el)).toContain('Agenzia delle Entrate - OMI (CC BY 4.0)');
    });

    it('says why a reading from the site stopped', () => {
      const {fixture, el} = open(details({realEstate: {...details().realEstate, omiZone: 'C1', omiType: 'Box'}}));
      button(el, 'Read from the site now').click();
      http.expectOne('/api/realestate/5/omi/fetch').flush({added: 0, alreadyThere: 0, status: 'NO_ROW',
        checkedAt: '2026-12-02T08:00:00Z'});
      http.expectOne('/api/realestate/5/details').flush(details());
      fixture.detectChanges();
      expect(text(el.querySelector('[role=alert]'))).toContain('not in the quotes of the zone');
    });

    it('saves a semester of OMI quotes', () => {
      const {fixture, el} = open();
      button(el, 'Add semester').click();
      fixture.detectChanges();
      const page = fixture.componentInstance;
      page.quoteDraft = {year: 2024, half: 2, minPerM2: 950, maxPerM2: 1150, zone: 'C1'};
      page.saveQuote();
      const req = http.expectOne('/api/realestate/5/omi/2024/2');
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({minPerM2: 950, maxPerM2: 1150, zone: 'C1'});
      req.flush({});
      http.expectOne('/api/realestate/5/details').flush(details());
    });
  });
});
