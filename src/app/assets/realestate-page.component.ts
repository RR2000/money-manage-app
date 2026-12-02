import {afterNextRender, Component, computed, ElementRef, inject, Injector, OnDestroy, OnInit, signal} from '@angular/core';
import {ActivatedRoute} from '@angular/router';
import {FormsModule} from '@angular/forms';
import {HttpErrorResponse} from '@angular/common/http';
import {Subscription} from 'rxjs';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {apiErrorText} from '../i18n/api-errors';
import {PageHeaderComponent} from '../ui/page-header.component';
import {LoadState, LoadStateComponent} from '../ui/load-state.component';
import {IconComponent} from '../ui/icon.component';
import {ChartComponent, ChartSeries} from '../ui/chart.component';
import {ChangeFormComponent} from './change-form.component';
import {Candidate, Change, ChangeDraft, changeDraftOf, CHANGE_FIELDS, CoefficientCode, Details, emptyChange, Factor,
  OMI_MAP_URL, OMI_SEARCH_URL, OmiSettings, OmiZone, optionKey, OwnFactor, PointKind, PROPERTY_SERVER_ERRORS, PropertyDraft, propertyDraftOf,
  PropertyErrors, RealEstateService, semesterOf, validateProperty, valueSeries} from './realestate.service';

const KIND_KEYS: Record<PointKind, MessageKey> = {
  PURCHASE: 're.kind.PURCHASE',
  MANUAL: 're.kind.MANUAL',
  MIGRATED: 're.kind.MIGRATED',
  ESTIMATE: 're.kind.ESTIMATE'
};

/** the change form, open on a new change or on one that is there */
interface ChangeEdit {
  id: number | null;
  draft: ChangeDraft;
}

/** what is open under a change: a cost to add, or the bank movements that could be its costs */
interface CostPanel {
  changeId: number;
  mode: 'cost' | 'bank';
}

/**
 * /assets/realestate/:id, the page of a property: its value today and how the estimate is made (OMI base x surface x
 * merit coefficients, each factor with its own value if the user sets one), the value over time with the changes
 * marked, the timeline of changes with their costs (typed in, or picked from the bank movements around the day), the
 * OMI quotes per semester, the user's valuations and the cadastral data. The value is an estimate and says so.
 */
@Component({
  selector: 'app-realestate-page',
  imports: [FormsModule, TPipe, PageHeaderComponent, LoadStateComponent, IconComponent, ChartComponent, ChangeFormComponent],
  templateUrl: './realestate-page.component.html',
  styleUrl: './realestate-page.component.css'
})
export class RealEstatePageComponent implements OnInit, OnDestroy {
  readonly i18n = inject(I18nService);
  private readonly service = inject(RealEstateService);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly injector = inject(Injector);

  readonly omiSearchUrl = OMI_SEARCH_URL;
  readonly omiMapUrl = OMI_MAP_URL;
  readonly changeFields = CHANGE_FIELDS;
  /** the fields of the property form, in order */
  readonly textFields: {field: keyof PropertyDraft; label: MessageKey; type: 'text' | 'number' | 'date'; optional: boolean;
    max?: number; wide?: boolean; placeholder?: MessageKey}[] = [
    {field: 'name', label: 'assets.field.name', type: 'text', optional: false, max: 200, wide: true},
    {field: 'address', label: 'assets.field.address', type: 'text', optional: true, max: 300, wide: true},
    {field: 'purchaseDate', label: 'assets.field.purchaseDate', type: 'date', optional: true},
    {field: 'purchasePrice', label: 'assets.field.purchasePrice', type: 'number', optional: true},
    {field: 'municipality', label: 're.field.municipality', type: 'text', optional: true, max: 100},
    {field: 'municipalityCode', label: 're.field.municipalityCode', type: 'text', optional: true, max: 4,
      placeholder: 're.placeholder.municipalityCode'},
    {field: 'cadastralSheet', label: 're.field.sheet', type: 'text', optional: true, max: 10},
    {field: 'cadastralParcel', label: 're.field.parcel', type: 'text', optional: true, max: 10},
    {field: 'cadastralSubunit', label: 're.field.subunit', type: 'text', optional: true, max: 10},
    {field: 'cadastralCategory', label: 're.field.category', type: 'text', optional: true, max: 5,
      placeholder: 're.placeholder.category'},
    {field: 'cadastralClass', label: 're.field.class', type: 'text', optional: true, max: 5},
    {field: 'cadastralRooms', label: 're.field.rooms', type: 'number', optional: true},
    {field: 'cadastralSurfaceM2', label: 're.field.cadastralSurface', type: 'number', optional: true},
    {field: 'surfaceExclUncoveredM2', label: 're.field.surfaceExcl', type: 'number', optional: true},
    {field: 'cadastralIncome', label: 're.field.income', type: 'number', optional: true},
    {field: 'ownershipPercent', label: 're.field.share', type: 'number', optional: true},
    {field: 'floor', label: 're.field.floor', type: 'text', optional: true, max: 50, placeholder: 're.placeholder.floor'},
    {field: 'yearBuilt', label: 're.field.yearBuilt', type: 'number', optional: true},
    {field: 'monthlyRent', label: 'assets.field.monthlyRent', type: 'number', optional: true},
    {field: 'monthlyExpenses', label: 'assets.field.monthlyExpenses', type: 'number', optional: true},
    {field: 'currency', label: 'assets.field.currency', type: 'text', optional: false, max: 3}
  ];

  readonly id = signal(0);
  readonly data = signal<Details | null>(null);
  readonly state = signal<LoadState>('loading');
  readonly status = signal('');
  readonly today = signal(isoToday());
  private call?: Subscription;

  // the forms of the page: one open at a time each
  readonly changeEdit = signal<ChangeEdit | null>(null);
  readonly confirming = signal<string | null>(null);
  readonly panel = signal<CostPanel | null>(null);
  readonly candidates = signal<Candidate[] | null>(null);
  readonly candidatesWindow = signal<{from: string; to: string} | null>(null);
  readonly picked = signal<Set<number>>(new Set());
  readonly busy = signal(false);
  readonly error = signal('');
  costDraft = {amount: null as number | null, paidOn: '', note: ''};
  quoteDraft = {year: 0, half: 1, minPerM2: null as number | null, maxPerM2: null as number | null, zone: ''};
  readonly quoteOpen = signal(false);
  /** reading the quotes from the site: the settings being edited, the zones found, the types and conditions */
  readonly omiOpen = signal(false);
  omiDraft: OmiSettings = {province: null, zone: null, band: null, type: null, condition: 'NORMALE', auto: false};
  readonly omiZones = signal<OmiZone[] | null>(null);
  readonly omiTypes = signal<string[]>([]);
  readonly omiConditions = signal<string[]>(['NORMALE', 'OTTIMO', 'SCADENTE']);
  readonly omiBusy = signal<'' | 'zones' | 'fetch' | 'save'>('');
  valuationDraft = {valuedOn: '', value: null as number | null, note: ''};
  readonly valuationOpen = signal(false);
  readonly propertyEdit = signal<PropertyDraft | null>(null);
  readonly propertyErrors = signal<PropertyErrors>({});
  /** own factors being edited: coefficient:option -> factor */
  factorDraft: Record<string, number | null> = {};
  readonly factorsOpen = signal(false);

  readonly property = computed(() => this.data()?.realEstate ?? null);
  readonly hasAutoQuotes = computed(() => !!this.data()?.quotes.some(q => q.source === 'OMI_AUTO'));
  readonly currency = computed(() => this.property()?.currency || 'EUR');
  readonly share = computed(() => this.property()?.ownershipPercent ?? null);

  readonly chart = computed(() => {
    const d = this.data();
    if (!d) {
      return null;
    }
    const s = valueSeries(d, this.today());
    if (!s.labels.length) {
      return null;
    }
    const series: ChartSeries[] = [
      {name: this.i18n.t('re.chart.value'), values: s.values, stepped: true, area: true, width: 2.5},
      {name: this.i18n.t('re.chart.changes'), values: s.marks, marks: true, color: 3}
    ];
    const first = s.values.find(v => v !== null) ?? 0;
    const last = s.values.at(-1) ?? 0;
    const aria = this.i18n.t('re.chart.aria', {from: this.i18n.date(s.labels[0]), to: this.i18n.date(s.labels.at(-1)!),
      start: this.money(first), end: this.money(last), count: d.changes.length});
    return {labels: s.labels, series, aria};
  });

  /** what is missing for an estimate today, in words */
  readonly missing = computed(() => {
    const d = this.data();
    if (!d || d.estimate) {
      return '';
    }
    const surface = d.changes.some(c => c.surfaceM2 !== null && c.effectiveOn <= this.today())
      || d.realEstate.cadastralSurfaceM2 !== null;
    const quote = d.quotes.some(q => q.start <= this.today());
    return !surface && !quote ? this.i18n.t('re.estimate.missing.both')
      : !surface ? this.i18n.t('re.estimate.missing.surface') : this.i18n.t('re.estimate.missing.quote');
  });

  ngOnInit(): void {
    this.id.set(Number(this.route.snapshot.paramMap.get('id')));
    this.load();
  }

  ngOnDestroy(): void {
    this.call?.unsubscribe();
  }

  load(quiet = false): void {
    if (!quiet || !this.data()) {
      this.state.set('loading');
    }
    this.call?.unsubscribe();
    this.call = this.service.details(this.id()).subscribe({
      next: d => {
        this.data.set(d);
        this.state.set('ready');
      },
      error: (err: HttpErrorResponse) => {
        if (!this.data()) {
          this.state.set(err?.status === 404 ? 'empty' : 'error');
        }
      }
    });
  }

  private done(message: MessageKey, params?: Record<string, string | number>): void {
    this.busy.set(false);
    this.error.set('');
    this.status.set(this.i18n.t(message, params));
    this.load(true);
  }

  private failed(err: unknown): void {
    this.busy.set(false);
    this.error.set(apiErrorText(this.i18n, err));
  }

  money(v: number | null | undefined): string {
    return v === null || v === undefined ? '–' : this.i18n.money(v, this.currency(), Math.abs(v) >= 1000 ? 0 : 2);
  }

  kindLabel(kind: PointKind | null): string {
    return kind ? this.i18n.t(KIND_KEYS[kind]) : '';
  }

  coefficientLabel(code: CoefficientCode): string {
    return this.i18n.t(`re.coef.${code}` as MessageKey);
  }

  optionLabel(code: CoefficientCode, option: string | null): string {
    if (option === null) {
      return this.i18n.t('re.notSet');
    }
    const key = optionKey(code, option);
    return key ? this.i18n.t(key) : option;
  }

  factorText(f: Factor | number): string {
    const v = typeof f === 'number' ? f : f.factor;
    return '×' + this.i18n.number(v, 2, 3);
  }

  semesterLabel(year: number | null, half: number | null): string {
    return year === null || half === null ? '' : this.i18n.t('re.semester', {year, half});
  }

  /** "Energy class C · Renovated · extras: cellar" */
  changeSummary(c: Change): string {
    const parts: string[] = [];
    if (c.surfaceM2 !== null) {
      parts.push(this.i18n.t('re.change.surface', {m2: this.i18n.number(c.surfaceM2, 0, 2)}));
    }
    for (const f of CHANGE_FIELDS) {
      const v = c[f.field] as string | null;
      if (v) {
        parts.push(`${this.coefficientLabel(f.coefficient)}: ${this.optionLabel(f.coefficient, v)}`);
      }
    }
    if (c.extras !== null) {
      parts.push(`${this.coefficientLabel('EXTRAS')}: ${c.extras.length
        ? c.extras.map(e => this.optionLabel('EXTRAS', e)).join(', ') : this.i18n.t('re.extras.none')}`);
    }
    return parts.length ? parts.join(' · ') : this.i18n.t('re.change.nothing');
  }

  /** "Value +€11,480 with the same OMI quote · spent €2,000 (and 1 cost without an amount or in another currency)" */
  gainText(c: Change): string {
    const parts: string[] = [];
    if (c.gain !== null) {
      parts.push(this.i18n.t('re.change.gain', {amount: this.i18n.signedMoney(c.gain, this.currency(), 0)}));
    }
    if (c.costs.length) {
      parts.push(this.i18n.t('re.change.spent', {amount: this.money(c.spent)})
        + (c.otherCosts ? ' ' + this.i18n.t('re.change.otherCosts', {count: c.otherCosts}) : ''));
    }
    return parts.join(' · ');
  }

  // --- changes

  addChange(): void {
    this.status.set('');
    const first = !this.data()?.changes.length;
    const draft = emptyChange(first ? (this.property()?.purchaseDate ?? this.today()) : this.today());
    if (first && this.property()?.cadastralSurfaceM2) {
      draft.surfaceM2 = this.property()!.cadastralSurfaceM2;
    }
    this.changeEdit.set({id: null, draft});
  }

  editChange(c: Change): void {
    this.status.set('');
    this.changeEdit.set({id: c.id, draft: changeDraftOf(c)});
  }

  changeSaved(): void {
    this.changeEdit.set(null);
    this.done('re.change.saved');
  }

  askDelete(key: string): void {
    this.confirming.set(key);
    afterNextRender(() => (this.host.nativeElement.querySelector('.confirm .no') as HTMLElement | null)?.focus(),
      {injector: this.injector});
  }

  deleteChange(c: Change): void {
    this.busy.set(true);
    this.service.deleteChange(this.id(), c.id).subscribe({
      next: () => {
        this.confirming.set(null);
        this.done('re.change.deleted');
      },
      error: err => this.failed(err)
    });
  }

  // --- costs

  openCost(changeId: number): void {
    this.costDraft = {amount: null, paidOn: '', note: ''};
    this.error.set('');
    this.panel.set({changeId, mode: 'cost'});
  }

  saveCost(): void {
    const p = this.panel();
    if (!p) {
      return;
    }
    const amount = this.costDraft.amount === null || (this.costDraft.amount as unknown) === '' ? null
      : Number(this.costDraft.amount);
    if (amount !== null && (isNaN(amount) || amount < 0)) {
      this.error.set(this.i18n.t('assets.error.negative'));
      return;
    }
    this.busy.set(true);
    this.service.addCost(this.id(), p.changeId, {amount, paidOn: this.costDraft.paidOn || null,
      note: this.costDraft.note.trim() || null}).subscribe({
      next: () => {
        this.panel.set(null);
        this.done('re.cost.saved');
      },
      error: err => this.failed(err)
    });
  }

  deleteCost(changeId: number, costId: number): void {
    this.busy.set(true);
    this.service.deleteCost(this.id(), changeId, costId).subscribe({
      next: () => {
        this.confirming.set(null);
        this.done('re.cost.deleted');
      },
      error: err => this.failed(err)
    });
  }

  /** the bank movements around the day of the change that could be its costs (read only) */
  findInBank(changeId: number): void {
    this.panel.set({changeId, mode: 'bank'});
    this.candidates.set(null);
    this.picked.set(new Set());
    this.error.set('');
    this.service.candidates(this.id(), changeId).subscribe({
      next: c => {
        this.candidates.set(c.movements);
        this.candidatesWindow.set({from: c.from, to: c.to});
      },
      error: err => {
        this.candidates.set([]);
        this.failed(err);
      }
    });
  }

  pick(id: number, on: boolean): void {
    const next = new Set(this.picked());
    if (on) {
      next.add(id);
    } else {
      next.delete(id);
    }
    this.picked.set(next);
  }

  /** each ticked movement becomes a cost of the change (a copy: the movement does not change) */
  linkPicked(): void {
    const p = this.panel();
    const ids = [...this.picked()];
    if (!p || !ids.length) {
      return;
    }
    this.busy.set(true);
    let left = ids.length;
    let failed: unknown = null;
    for (const id of ids) {
      this.service.addCost(this.id(), p.changeId, {bankTransactionId: id}).subscribe({
        next: () => {
          if (--left === 0) this.afterLink(ids.length, failed);
        },
        error: err => {
          failed = err;
          if (--left === 0) this.afterLink(ids.length, failed);
        }
      });
    }
  }

  private afterLink(count: number, failed: unknown): void {
    if (failed) {
      this.failed(failed);
      this.load(true);
      return;
    }
    this.panel.set(null);
    this.done(count === 1 ? 're.bank.linked.one' : 're.bank.linked', {count});
  }

  closePanel(): void {
    this.panel.set(null);
    this.error.set('');
  }

  // --- OMI quotes

  openQuote(year?: number, half?: number): void {
    const d = this.data();
    const q = d?.quotes.find(x => x.year === year && x.half === half);
    const [y, h] = year && half ? [year, half] : semesterOf(this.today());
    this.quoteDraft = {year: y, half: h, minPerM2: q?.minPerM2 ?? null, maxPerM2: q?.maxPerM2 ?? null,
      zone: q?.zone ?? d?.quotes.at(-1)?.zone ?? ''};
    this.error.set('');
    this.quoteOpen.set(true);
  }

  saveQuote(): void {
    const q = this.quoteDraft;
    const min = Number(q.minPerM2);
    const max = Number(q.maxPerM2);
    if (!q.minPerM2 || !q.maxPerM2 || isNaN(min) || isNaN(max) || min <= 0 || max < min) {
      this.error.set(this.i18n.t('re.error.omi'));
      return;
    }
    const start = `${q.year}-${q.half === 1 ? '01' : '07'}-01`;
    if (start > this.today() || q.year < 1990) {
      this.error.set(this.i18n.t('re.error.semester'));
      return;
    }
    this.busy.set(true);
    this.service.putQuote(this.id(), Number(q.year), Number(q.half), {minPerM2: min, maxPerM2: max,
      zone: q.zone.trim() || null}).subscribe({
      next: () => {
        this.quoteOpen.set(false);
        this.done('re.omi.saved');
      },
      error: err => this.failed(err)
    });
  }

  deleteQuote(year: number, half: number): void {
    this.busy.set(true);
    this.service.deleteQuote(this.id(), year, half).subscribe({
      next: () => {
        this.confirming.set(null);
        this.done('re.omi.deleted');
      },
      error: err => this.failed(err)
    });
  }

  // --- reading the OMI quotes from the site

  openOmi(): void {
    const p = this.property();
    if (!p) {
      return;
    }
    this.omiDraft = {province: p.omiProvince ?? null, zone: p.omiZone ?? null, band: p.omiBand ?? null,
      type: p.omiType ?? null, condition: p.omiCondition ?? 'NORMALE', auto: !!p.omiAuto};
    this.omiZones.set(p.omiZone ? [{id: '', code: p.omiZone, band: p.omiBand ?? ''}] : null);
    this.error.set('');
    this.omiOpen.set(true);
    if (!this.omiTypes().length) {
      this.service.omiOptions().subscribe({
        next: o => {
          this.omiTypes.set(o.types);
          this.omiConditions.set(o.conditions);
        },
        error: () => this.omiTypes.set([])
      });
    }
  }

  /** the zones of the municipality in the newest semester, read from the site (needs province and municipality code) */
  loadOmiZones(): void {
    const province = (this.omiDraft.province ?? '').trim().toUpperCase();
    const municipality = this.property()?.municipalityCode ?? '';
    if (!/^[A-Z]{2}$/.test(province) || !municipality) {
      this.error.set(this.i18n.t('re.omiAuto.needPlace'));
      return;
    }
    this.omiBusy.set('zones');
    this.error.set('');
    this.service.omiZones(province, municipality).subscribe({
      next: zones => {
        this.omiBusy.set('');
        this.omiZones.set(zones);
      },
      error: err => {
        this.omiBusy.set('');
        this.failed(err);
      }
    });
  }

  pickOmiZone(code: string): void {
    const zone = this.omiZones()?.find(z => z.code === code);
    this.omiDraft = {...this.omiDraft, zone: code || null, band: zone?.band ?? null};
  }

  saveOmi(thenFetch: boolean): void {
    this.omiBusy.set('save');
    this.error.set('');
    const body: OmiSettings = {...this.omiDraft, province: (this.omiDraft.province ?? '').trim().toUpperCase() || null};
    this.service.putOmiSettings(this.id(), body).subscribe({
      next: () => {
        this.omiOpen.set(false);
        if (thenFetch) {
          this.fetchOmi();
        } else {
          this.omiBusy.set('');
          this.done('re.omiAuto.saved');
        }
      },
      error: err => {
        this.omiBusy.set('');
        this.failed(err);
      }
    });
  }

  /** reads now the semesters missing; it takes a few seconds a semester */
  fetchOmi(): void {
    this.omiBusy.set('fetch');
    this.error.set('');
    this.status.set(this.i18n.t('re.omiAuto.reading'));
    this.service.fetchOmi(this.id()).subscribe({
      next: r => {
        this.omiBusy.set('');
        if (r.status === 'OK') {
          this.done(r.added === 1 ? 're.omiAuto.added.one' : 're.omiAuto.added', {count: r.added});
        } else {
          this.status.set('');
          this.error.set(this.omiStatusText(r.status));
          this.load(true);
        }
      },
      error: err => {
        this.omiBusy.set('');
        this.status.set('');
        this.failed(err);
      }
    });
  }

  /** the outcome of the last reading, in words */
  omiStatusText(status: string | null | undefined): string {
    if (!status) {
      return '';
    }
    const key = `re.omiAuto.status.${status.startsWith('HTTP_') ? 'HTTP' : status}`;
    return this.i18n.has(key) ? this.i18n.t(key as MessageKey, {code: status}) : this.i18n.t('re.omiAuto.status.other',
      {code: status});
  }

  // --- valuations

  openValuation(): void {
    this.valuationDraft = {valuedOn: this.today(), value: null, note: ''};
    this.error.set('');
    this.valuationOpen.set(true);
  }

  saveValuation(): void {
    const v = this.valuationDraft;
    const value = Number(v.value);
    if (v.value === null || (v.value as unknown) === '' || isNaN(value) || value < 0) {
      this.error.set(this.i18n.t('assets.error.required'));
      return;
    }
    if (!v.valuedOn || v.valuedOn > this.today()) {
      this.error.set(this.i18n.t('assets.error.future'));
      return;
    }
    this.busy.set(true);
    this.service.addValuation(this.id(), {valuedOn: v.valuedOn, value, note: v.note.trim() || null}).subscribe({
      next: () => {
        this.valuationOpen.set(false);
        this.done('re.valuation.saved');
      },
      error: err => this.failed(err)
    });
  }

  deleteValuation(id: number): void {
    this.busy.set(true);
    this.service.deleteValuation(this.id(), id).subscribe({
      next: () => {
        this.confirming.set(null);
        this.done('re.valuation.deleted');
      },
      error: err => this.failed(err)
    });
  }

  // --- own factors (only the options in use in today's estimate)

  openFactors(): void {
    const e = this.data()?.estimate;
    this.factorDraft = {};
    for (const f of e?.factors ?? []) {
      if (f.option) {
        this.factorDraft[f.coefficient + ':' + f.option] = f.factor;
      }
    }
    this.error.set('');
    this.factorsOpen.set(true);
  }

  defaultFactor(f: Factor): number {
    return this.data()?.coefficients.find(c => c.code === f.coefficient)?.options.find(o => o.code === f.option)?.factor ?? 1;
  }

  saveFactors(): void {
    const d = this.data();
    if (!d) {
      return;
    }
    // the own factors already there for other options stay; the ones shown are set, or dropped when back to default
    const own = new Map<string, OwnFactor>(d.factors.map(f => [f.coefficient + ':' + f.option, f]));
    for (const f of d.estimate?.factors ?? []) {
      if (!f.option) continue;
      const key = f.coefficient + ':' + f.option;
      const v = this.factorDraft[key];
      const n = v === null || v === undefined || (v as unknown) === '' ? null : Number(v);
      if (n !== null && (isNaN(n) || n < 0.5 || n > 1.5)) {
        this.error.set(this.i18n.t('re.error.factor'));
        return;
      }
      if (n === null || n === this.defaultFactor(f)) {
        own.delete(key);
      } else {
        own.set(key, {coefficient: f.coefficient, option: f.option, factor: n});
      }
    }
    this.busy.set(true);
    this.service.putFactors(this.id(), [...own.values()]).subscribe({
      next: () => {
        this.factorsOpen.set(false);
        this.done('re.factors.saved');
      },
      error: err => this.failed(err)
    });
  }

  // --- the property and its cadastral data

  editProperty(): void {
    const p = this.property();
    if (p) {
      this.propertyErrors.set({});
      this.error.set('');
      this.propertyEdit.set(propertyDraftOf(p));
    }
  }

  saveProperty(): void {
    const d = this.propertyEdit();
    if (!d) {
      return;
    }
    const errors = validateProperty(d, this.today());
    this.propertyErrors.set(errors);
    if (Object.keys(errors).length) {
      afterNextRender(() => (this.host.nativeElement.querySelector('.prop-form [aria-invalid="true"]') as HTMLElement | null)
        ?.focus(), {injector: this.injector});
      return;
    }
    this.busy.set(true);
    this.service.update(this.id(), d).subscribe({
      next: () => {
        this.propertyEdit.set(null);
        this.done('re.property.saved');
      },
      error: (err: HttpErrorResponse) => {
        const known = err.status === 400 ? PROPERTY_SERVER_ERRORS[err.error?.message as string] : undefined;
        if (known?.field) {
          this.busy.set(false);
          this.propertyErrors.set({[known.field]: known.key});
        } else if (known) {
          this.busy.set(false);
          this.error.set(this.i18n.t(known.key));
        } else {
          this.failed(err);
        }
      }
    });
  }

  fieldError(field: keyof PropertyDraft): MessageKey | undefined {
    return this.propertyErrors()[field];
  }

  /** the cadastral identifiers in one line: "Foglio 12, particella 345, sub. 6" */
  cadastralIds(): string {
    const p = this.property();
    if (!p) return '';
    return [
      p.cadastralSheet ? this.i18n.t('re.sheet', {v: p.cadastralSheet}) : '',
      p.cadastralParcel ? this.i18n.t('re.parcel', {v: p.cadastralParcel}) : '',
      p.cadastralSubunit ? this.i18n.t('re.subunit', {v: p.cadastralSubunit}) : ''
    ].filter(Boolean).join(', ');
  }
}

function isoToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
