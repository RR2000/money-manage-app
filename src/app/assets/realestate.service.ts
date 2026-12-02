import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable, timeout} from 'rxjs';
import {CALL_TIMEOUT_MS} from '../accounts/accounts.service';
import {MessageKey} from '../i18n/messages.en';

/** the Agenzia delle Entrate pages where the OMI quotes of a zone and semester are read (no API: typed in by hand) */
export const OMI_SEARCH_URL = 'https://www1.agenziaentrate.gov.it/servizi/Consultazione/ricerca.htm';
export const OMI_MAP_URL = 'https://www1.agenziaentrate.gov.it/servizi/geopoi_omi/index.php';

/** a property with its cadastral data (GET/PUT /api/realestate/{id}) */
export interface Property {
  id: number;
  name: string;
  address: string | null;
  purchaseDate: string | null;
  purchasePrice: number | null;
  currentEstimatedValue: number | null;
  monthlyRent: number | null;
  monthlyExpenses: number | null;
  currency: string | null;
  municipality: string | null;
  municipalityCode: string | null;
  cadastralSheet: string | null;
  cadastralParcel: string | null;
  cadastralSubunit: string | null;
  cadastralCategory: string | null;
  cadastralClass: string | null;
  cadastralRooms: number | null;
  cadastralSurfaceM2: number | null;
  surfaceExclUncoveredM2: number | null;
  cadastralIncome: number | null;
  ownershipPercent: number | null;
  floor: string | null;
  yearBuilt: number | null;
  /** where it is for the OMI quotes, which row is its own, and whether money reads them from the site */
  omiProvince?: string | null;
  omiZone?: string | null;
  omiBand?: string | null;
  omiType?: string | null;
  omiCondition?: string | null;
  omiAuto?: boolean;
  /** the last reading from the site: when, and OK or a code */
  omiCheckedAt?: string | null;
  omiStatus?: string | null;
}

export interface OmiSettings {
  province: string | null;
  zone: string | null;
  band: string | null;
  type: string | null;
  condition: string | null;
  auto: boolean;
}

/** a zone of a municipality on the OMI site: its id there, its code (C2) and its band */
export interface OmiZone {
  id: string;
  code: string;
  band: string;
}

export interface OmiFetchResult {
  added: number;
  alreadyThere: number;
  status: string;
  checkedAt: string;
}

/** reading the semesters from the site makes two requests a semester with a pause: more time than a normal call */
export const OMI_FETCH_TIMEOUT_MS = 120 * 1000;

export type CoefficientCode = 'ENERGY' | 'CONDITION' | 'FLOOR' | 'EXPOSURE' | 'BUILDING' | 'EXTRAS';

export interface Coefficient {
  code: CoefficientCode;
  multiple: boolean;
  options: {code: string; factor: number}[];
}

export interface Factor {
  coefficient: CoefficientCode;
  option: string | null;
  factor: number;
  own: boolean;
}

/** an estimate: surface x base (middle of the OMI band) x the factors; low and high from the band */
export interface Estimate {
  surfaceM2: number;
  year: number | null;
  half: number | null;
  zone: string | null;
  minPerM2: number;
  maxPerM2: number;
  basePerM2: number;
  factors: Factor[];
  product: number;
  value: number;
  low: number;
  high: number;
}

export type PointKind = 'PURCHASE' | 'MANUAL' | 'MIGRATED' | 'ESTIMATE';

/** from `date` on the property is worth `value` (until the next point) */
export interface ValuePoint {
  date: string;
  value: number;
  kind: PointKind;
}

export interface Cost {
  id: number;
  amount: number | null;
  currency: string | null;
  paidOn: string | null;
  note: string | null;
  bankTransactionId: number | null;
}

/** what the property is like from a day on; null = as before; extras null = as before, [] = none */
export interface Change {
  id: number;
  effectiveOn: string;
  note: string | null;
  surfaceM2: number | null;
  energyClass: string | null;
  condition: string | null;
  floorLift: string | null;
  exposure: string | null;
  building: string | null;
  extras: string[] | null;
  costs: Cost[];
  /** what the change added to the estimate on its day (null: no estimate that day) */
  gain: number | null;
  /** its costs in the currency of the property; otherCosts: without an amount or in another currency */
  spent: number;
  otherCosts: number;
}

export interface Quote {
  year: number;
  half: number;
  start: string;
  minPerM2: number;
  maxPerM2: number;
  zone: string | null;
  /** MANUAL: typed in; OMI_AUTO: read from the Agenzia delle Entrate site */
  source?: 'MANUAL' | 'OMI_AUTO';
}

export interface Valuation {
  id: number;
  valuedOn: string;
  value: number;
  source: 'MANUAL' | 'MIGRATED';
  note: string | null;
}

export interface OwnFactor {
  coefficient: CoefficientCode;
  option: string;
  factor: number;
}

/** GET /api/realestate/{id}/details */
export interface Details {
  realEstate: Property;
  value: number | null;
  kind: PointKind | null;
  ownedValue: number | null;
  estimate: Estimate | null;
  points: ValuePoint[];
  changes: Change[];
  quotes: Quote[];
  valuations: Valuation[];
  factors: OwnFactor[];
  coefficients: Coefficient[];
}

export interface Candidate {
  id: number;
  date: string;
  amount: number;
  currency: string | null;
  description: string;
  marker: boolean;
  linked: boolean;
}

export interface Candidates {
  from: string;
  to: string;
  min: number;
  movements: Candidate[];
}

/** the single-choice coefficients, the field of a change that holds each */
export const CHANGE_FIELDS: readonly {coefficient: CoefficientCode; field: keyof Change & keyof ChangeDraft}[] = [
  {coefficient: 'ENERGY', field: 'energyClass'},
  {coefficient: 'CONDITION', field: 'condition'},
  {coefficient: 'FLOOR', field: 'floorLift'},
  {coefficient: 'EXPOSURE', field: 'exposure'},
  {coefficient: 'BUILDING', field: 'building'}
];

/** the words of an option: energy classes are themselves, the others have a text */
export function optionKey(coefficient: CoefficientCode, option: string): MessageKey | null {
  return coefficient === 'ENERGY' ? null : (`re.opt.${coefficient}.${option}` as MessageKey);
}

/** what the change form edits: '' = as before; extras null = as before */
export interface ChangeDraft {
  effectiveOn: string;
  note: string;
  surfaceM2: number | null;
  energyClass: string;
  condition: string;
  floorLift: string;
  exposure: string;
  building: string;
  extras: string[] | null;
}

export function emptyChange(today: string): ChangeDraft {
  return {effectiveOn: today, note: '', surfaceM2: null, energyClass: '', condition: '', floorLift: '', exposure: '',
    building: '', extras: null};
}

export function changeDraftOf(c: Change): ChangeDraft {
  return {effectiveOn: c.effectiveOn, note: c.note ?? '', surfaceM2: c.surfaceM2, energyClass: c.energyClass ?? '',
    condition: c.condition ?? '', floorLift: c.floorLift ?? '', exposure: c.exposure ?? '', building: c.building ?? '',
    extras: c.extras === null ? null : [...c.extras]};
}

function emptyNumber(v: number | null | undefined | string): boolean {
  return v === null || v === undefined || v === '' || (typeof v === 'number' && isNaN(v));
}

export function changeRequest(d: ChangeDraft): Record<string, unknown> {
  return {effectiveOn: d.effectiveOn, note: d.note.trim() || null,
    surfaceM2: emptyNumber(d.surfaceM2) ? null : Number(d.surfaceM2), energyClass: d.energyClass || null,
    condition: d.condition || null, floorLift: d.floorLift || null, exposure: d.exposure || null,
    building: d.building || null, extras: d.extras};
}

/** what the property form edits; numbers null = empty */
export interface PropertyDraft {
  name: string;
  address: string;
  purchaseDate: string;
  purchasePrice: number | null;
  monthlyRent: number | null;
  monthlyExpenses: number | null;
  currency: string;
  municipality: string;
  municipalityCode: string;
  cadastralSheet: string;
  cadastralParcel: string;
  cadastralSubunit: string;
  cadastralCategory: string;
  cadastralClass: string;
  cadastralRooms: number | null;
  cadastralSurfaceM2: number | null;
  surfaceExclUncoveredM2: number | null;
  cadastralIncome: number | null;
  ownershipPercent: number | null;
  floor: string;
  yearBuilt: number | null;
}

const TEXTS = ['name', 'address', 'purchaseDate', 'currency', 'municipality', 'municipalityCode', 'cadastralSheet',
  'cadastralParcel', 'cadastralSubunit', 'cadastralCategory', 'cadastralClass', 'floor'] as const;
const NUMBERS = ['purchasePrice', 'monthlyRent', 'monthlyExpenses', 'cadastralRooms', 'cadastralSurfaceM2',
  'surfaceExclUncoveredM2', 'cadastralIncome', 'ownershipPercent', 'yearBuilt'] as const;

export function propertyDraftOf(p: Property): PropertyDraft {
  const d = {} as Record<string, unknown>;
  for (const f of TEXTS) {
    d[f] = (p[f] as string | null) ?? '';
  }
  for (const f of NUMBERS) {
    d[f] = p[f];
  }
  if (!d['currency']) {
    d['currency'] = 'EUR';
  }
  return d as unknown as PropertyDraft;
}

/** the body of PUT /api/realestate/{id}: without the value, which only valuations and the timeline change */
export function propertyRequest(d: PropertyDraft): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const f of TEXTS) {
    body[f] = (d[f] ?? '').trim() || null;
  }
  for (const f of NUMBERS) {
    body[f] = emptyNumber(d[f]) ? null : Number(d[f]);
  }
  body['currency'] = (d.currency || 'EUR').trim().toUpperCase();
  return body;
}

export type PropertyErrors = Partial<Record<keyof PropertyDraft, MessageKey>>;

/** the same rules as the server, so the error is said under its field before saving */
export function validateProperty(d: PropertyDraft, today: string): PropertyErrors {
  const e: PropertyErrors = {};
  const text = (f: keyof PropertyDraft) => String(d[f] ?? '').trim();
  if (!text('name')) e.name = 'assets.error.name';
  if (!/^[A-Za-z]{3}$/.test(text('currency'))) e.currency = 'assets.error.currency';
  if (text('municipalityCode') && !/^[A-Za-z]\d{3}$/.test(text('municipalityCode'))) e.municipalityCode = 're.error.municipalityCode';
  if (text('cadastralCategory') && !/^[A-Fa-f]\/\d{1,2}$/.test(text('cadastralCategory').replace(/\s/g, ''))) e.cadastralCategory = 're.error.category';
  for (const f of ['cadastralSheet', 'cadastralParcel', 'cadastralSubunit'] as const) {
    if (text(f) && !/^[A-Za-z0-9]{1,10}$/.test(text(f))) e[f] = 're.error.cadastralId';
  }
  if (text('cadastralClass') && !/^[A-Za-z0-9]{1,5}$/.test(text('cadastralClass'))) e.cadastralClass = 're.error.cadastralId';
  const n = (f: keyof PropertyDraft) => emptyNumber(d[f] as number | null) ? null : Number(d[f]);
  for (const f of ['purchasePrice', 'monthlyRent', 'monthlyExpenses', 'cadastralIncome'] as const) {
    const v = n(f);
    if (v !== null && (v < 0 || Math.round(v * 100) !== v * 100)) e[f] = 'assets.error.amount';
  }
  const rooms = n('cadastralRooms');
  if (rooms !== null && (rooms < 0 || rooms > 999.5 || Math.round(rooms * 2) !== rooms * 2)) e.cadastralRooms = 're.error.rooms';
  for (const f of ['cadastralSurfaceM2', 'surfaceExclUncoveredM2'] as const) {
    const v = n(f);
    if (v !== null && (v <= 0 || v > 100000)) e[f] = 're.error.surface';
  }
  const share = n('ownershipPercent');
  if (share !== null && (share <= 0 || share > 100)) e.ownershipPercent = 're.error.share';
  const year = n('yearBuilt');
  if (year !== null && (year < 1000 || year > Number(today.substring(0, 4)) || !Number.isInteger(year))) e.yearBuilt = 're.error.year';
  return e;
}

/** the server's codes, next to the field they are about (null: under the form) */
export const PROPERTY_SERVER_ERRORS: Record<string, {key: MessageKey; field: keyof PropertyDraft | null}> = {
  NAME_REQUIRED: {key: 'assets.error.name', field: 'name'},
  NAME_TOO_LONG: {key: 'assets.error.nameLong', field: 'name'},
  CURRENCY: {key: 'assets.error.currency', field: 'currency'},
  MUNICIPALITY_CODE: {key: 're.error.municipalityCode', field: 'municipalityCode'},
  CADASTRAL_CATEGORY: {key: 're.error.category', field: 'cadastralCategory'},
  CADASTRAL_ID: {key: 're.error.cadastralId', field: null},
  ROOMS_RANGE: {key: 're.error.rooms', field: 'cadastralRooms'},
  SURFACE_RANGE: {key: 're.error.surface', field: null},
  SHARE_RANGE: {key: 're.error.share', field: 'ownershipPercent'},
  YEAR_RANGE: {key: 're.error.year', field: 'yearBuilt'},
  AMOUNT_RANGE: {key: 'assets.error.amounts', field: null},
  TEXT_TOO_LONG: {key: 'assets.error.textLong', field: null},
  DATE_RANGE: {key: 'assets.error.dates', field: null}
};

/** the value on a day from the points: the latest on or before it, before the first the first; null before the purchase */
export function valueOn(points: ValuePoint[], day: string, purchaseDate: string | null): number | null {
  if (!points.length || (purchaseDate && day < purchaseDate)) {
    return null;
  }
  let found = points[0];
  for (const p of points) {
    if (p.date > day) {
      break;
    }
    found = p;
  }
  return found.value;
}

/**
 * The days of the value chart: the first point (or the purchase date), the end of every month, every point and
 * change, and today; with the value of each day and the changes marked on their day.
 */
export function valueSeries(details: Details, today: string): {labels: string[]; values: (number | null)[];
  marks: (number | null)[]} {
  const points = details.points;
  const bought = details.realEstate.purchaseDate;
  if (!points.length) {
    return {labels: [], values: [], marks: []};
  }
  const start = bought ?? points[0].date;
  if (start > today) {
    return {labels: [], values: [], marks: []};
  }
  const days = new Set<string>([start, today]);
  for (const p of points) {
    if (p.date >= start && p.date <= today) days.add(p.date);
  }
  const changeDays = new Set(details.changes.map(c => c.effectiveOn));
  for (const d of changeDays) {
    if (d >= start && d <= today) days.add(d);
  }
  let y = Number(start.substring(0, 4));
  let m = Number(start.substring(5, 7));
  for (;;) {
    const end = new Date(Date.UTC(y, m, 0)).toISOString().substring(0, 10);
    if (end >= today) break;
    if (end > start) days.add(end);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  const labels = [...days].sort();
  const values = labels.map(d => valueOn(points, d, bought));
  const marks = labels.map((d, i) => changeDays.has(d) ? values[i] : null);
  return {labels, values, marks};
}

/** the semester of a day: [year, half] */
export function semesterOf(iso: string): [number, number] {
  return [Number(iso.substring(0, 4)), Number(iso.substring(5, 7)) <= 6 ? 1 : 2];
}

@Injectable({providedIn: 'root'})
export class RealEstateService {
  private http = inject(HttpClient);
  private readonly base = '/api/realestate';

  details(id: number): Observable<Details> {
    return this.http.get<Details>(`${this.base}/${id}/details`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  update(id: number, draft: PropertyDraft): Observable<Property> {
    return this.http.put<Property>(`${this.base}/${id}`, propertyRequest(draft)).pipe(timeout(CALL_TIMEOUT_MS));
  }

  saveChange(id: number, changeId: number | null, draft: ChangeDraft): Observable<Change> {
    const body = changeRequest(draft);
    return (changeId === null ? this.http.post<Change>(`${this.base}/${id}/changes`, body)
      : this.http.put<Change>(`${this.base}/${id}/changes/${changeId}`, body)).pipe(timeout(CALL_TIMEOUT_MS));
  }

  deleteChange(id: number, changeId: number): Observable<unknown> {
    return this.http.delete(`${this.base}/${id}/changes/${changeId}`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  addCost(id: number, changeId: number, body: {amount?: number | null; paidOn?: string | null; note?: string | null;
    bankTransactionId?: number}): Observable<Cost> {
    return this.http.post<Cost>(`${this.base}/${id}/changes/${changeId}/costs`, body).pipe(timeout(CALL_TIMEOUT_MS));
  }

  deleteCost(id: number, changeId: number, costId: number): Observable<unknown> {
    return this.http.delete(`${this.base}/${id}/changes/${changeId}/costs/${costId}`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  candidates(id: number, changeId: number): Observable<Candidates> {
    return this.http.get<Candidates>(`${this.base}/${id}/changes/${changeId}/candidates`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  putQuote(id: number, year: number, half: number, body: {minPerM2: number; maxPerM2: number; zone: string | null}):
    Observable<Quote> {
    return this.http.put<Quote>(`${this.base}/${id}/omi/${year}/${half}`, body).pipe(timeout(CALL_TIMEOUT_MS));
  }

  deleteQuote(id: number, year: number, half: number): Observable<unknown> {
    return this.http.delete(`${this.base}/${id}/omi/${year}/${half}`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  addValuation(id: number, body: {valuedOn: string; value: number; note: string | null}): Observable<Valuation> {
    return this.http.post<Valuation>(`${this.base}/${id}/valuations`, body).pipe(timeout(CALL_TIMEOUT_MS));
  }

  deleteValuation(id: number, valuationId: number): Observable<unknown> {
    return this.http.delete(`${this.base}/${id}/valuations/${valuationId}`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  putOmiSettings(id: number, settings: OmiSettings): Observable<OmiSettings> {
    return this.http.put<OmiSettings>(`${this.base}/${id}/omi-settings`, settings).pipe(timeout(CALL_TIMEOUT_MS));
  }

  fetchOmi(id: number): Observable<OmiFetchResult> {
    return this.http.post<OmiFetchResult>(`${this.base}/${id}/omi/fetch`, {}).pipe(timeout(OMI_FETCH_TIMEOUT_MS));
  }

  omiZones(province: string, municipality: string): Observable<OmiZone[]> {
    return this.http.get<OmiZone[]>(`${this.base}/omi/zones`, {params: {province, municipality}})
      .pipe(timeout(CALL_TIMEOUT_MS));
  }

  omiOptions(): Observable<{types: string[]; conditions: string[]}> {
    return this.http.get<{types: string[]; conditions: string[]}>(`${this.base}/omi/options`)
      .pipe(timeout(CALL_TIMEOUT_MS));
  }

  putFactors(id: number, factors: OwnFactor[]): Observable<OwnFactor[]> {
    return this.http.put<OwnFactor[]>(`${this.base}/${id}/factors`, factors).pipe(timeout(CALL_TIMEOUT_MS));
  }
}
