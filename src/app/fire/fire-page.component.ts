import {Component, computed, inject, OnInit, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {FireAnswer, FireService, FireSettings} from './fire.service';
import {AccountsService, Movement} from '../accounts/accounts.service';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {PageHeaderComponent} from '../ui/page-header.component';
import {LoadState, LoadStateComponent} from '../ui/load-state.component';
import {IconComponent} from '../ui/icon.component';
import {ChartComponent, ChartSeries} from '../ui/chart.component';
import {apiErrorCode} from '../i18n/api-errors';

/**
 * /fire: when the investable money pays the expenses for good (financial independence), from the real data: the FI
 * date and age of three real-return scenarios, the FI number at 3 / 3.5 / 4%, where the expenses come from (fixed costs
 * and variable spending, with what to leave out), the fixed costs planned against paid, the settings, the chart and
 * the "what if" levers. Nothing is saved until "Save".
 */
@Component({
  selector: 'app-fire-page',
  imports: [FormsModule, RouterLink, TPipe, PageHeaderComponent, LoadStateComponent, IconComponent, ChartComponent],
  template: `
    <div class="page">
      <app-page-header [title]="'fire.title' | t" [subtitle]="'fire.subtitle' | t" [crumb]="'nav.plan' | t"
                       crumbLink="/plan" [crumbLabel]="'nav.back' | t"/>
      @if (data(); as d) {
        <div class="tiles" [attr.aria-busy]="busy()">
          @for (s of d.result.scenarios; track s.key) {
            <div class="tile" [class.main]="s.key === 'BASE'">
              <span class="label">{{ scenarioLabel(s.key) }} · {{ i18n.number(s.rate, 0, 2) }}% {{ 'fire.real' | t }}</span>
              <span class="value">{{ s.fiMonth ? i18n.month(s.fiMonth) : ('fire.never' | t) }}</span>
              <span class="note">{{ s.age !== null ? ('fire.age' | t: {age: s.age}) : (d.settings.birthDate ? '' : ('fire.age.unknown' | t)) }}</span>
            </div>
          }
        </div>
        <p class="status" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>

        <section class="card" aria-labelledby="fire-numbers">
          <h2 id="fire-numbers">{{ 'fire.numbers' | t }}</h2>
          <p class="text">{{ 'fire.numbers.how' | t: {expenses: money(d.result.expenses)} }}</p>
          <ul class="kv">
            @for (n of d.result.fiNumbers; track n.rate) {
              <li><span>{{ 'fire.swr' | t: {rate: i18n.number(n.rate, 0, 2)} }}</span><strong>{{ money(n.fiNumber) }}</strong></li>
            }
            <li><span>{{ 'fire.investable' | t }}</span><strong>{{ money(d.facts.investable) }}</strong></li>
          </ul>
          @if (d.facts.gainShare) {<p class="hint">{{ 'fire.tax' | t: {share: i18n.percent(d.facts.gainShare, 0)} }}</p>}
          @if (d.facts.liquidOtherAssets) {<p class="hint">{{ 'fire.receivables' | t: {amount: money(d.facts.liquidOtherAssets)} }}</p>}
          @if (d.facts.pensionFund; as pf) {
            <p class="hint pension">{{ 'fire.pension' | t: {value: money(pf.value), age: pf.accessAge,
              monthly: money(pf.monthlyContribution)} }}
              @if (!pf.ageKnown) { {{ 'fire.pension.noBirth' | t }} }</p>
          }
          <app-chart [labels]="d.result.labels" [series]="series()" [height]="240" [ariaLabel]="'fire.chart' | t"/>
        </section>

        <section class="card" aria-labelledby="fire-levers">
          <h2 id="fire-levers">{{ 'fire.levers' | t }}</h2>
          <ul class="kv">
            @for (l of d.result.levers; track l.key) {
              <li><span>{{ leverLabel(l.key) }}</span>
                <strong>{{ l.fiMonth ? i18n.month(l.fiMonth) : ('fire.never' | t) }}{{ l.age !== null ? ' · ' + ('fire.age' | t: {age: l.age}) : '' }}</strong></li>
            }
          </ul>
        </section>

        <section class="card" aria-labelledby="fire-exp">
          <h2 id="fire-exp">{{ 'fire.expenses' | t }}</h2>
          <ul class="kv">
            <li><span>{{ 'fire.fixed' | t }}</span><strong>{{ money(d.facts.fixedYearly) }}</strong></li>
            <li><span>{{ 'fire.variable' | t: {months: d.facts.months} }}</span><strong>{{ money(d.facts.variableYearly) }}</strong></li>
            @if (d.facts.plannedYearly !== undefined) {
              <li><span><a routerLink="/costs">{{ 'fire.planned' | t }}</a></span><strong>{{ money(d.facts.plannedYearly) }}</strong></li>
            }
            <li class="total"><span>{{ 'fire.computed' | t }}</span><strong>{{ money(d.facts.computedExpenses) }}</strong></li>
          </ul>
          @if (d.facts.fixedYearly === 0) {<p class="hint"><a routerLink="/costs">{{ 'fire.noFixed' | t }}</a></p>}
          @if (d.facts.variableByCategory.length) {
            <h3>{{ 'fire.byCategory' | t }}</h3>
            <ul class="cats">
              @for (c of d.facts.variableByCategory; track c.categoryId ?? -1) {
                <li><label class="check"><input type="checkbox" [checked]="!isExcluded(c.categoryId)"
                       (change)="toggleCategory(c.categoryId)">
                  <span>{{ c.category ?? ('fire.noCategory' | t) }}</span></label><span class="amt">{{ money(c.yearly) }}</span></li>
              }
            </ul>
            <p class="hint">{{ 'fire.byCategory.hint' | t }}</p>
          }
          <h3>{{ 'fire.oneOffs' | t }}</h3>
          <div class="row">
            <input name="q" [(ngModel)]="query" (keydown.enter)="search()" [placeholder]="'fire.oneOffs.placeholder' | t"
                   [attr.aria-label]="'fire.oneOffs' | t">
            <button type="button" class="btn" (click)="search()"><app-icon name="search"/>{{ 'fire.oneOffs.search' | t }}</button>
          </div>
          @for (m of found(); track m.id) {
            <p class="found"><span>{{ m.description }} · {{ i18n.date(m.datetime) }} · {{ money(-m.amount) }}</span>
              <button type="button" class="btn small" (click)="leaveOut(m)">{{ 'fire.leaveOut' | t }}</button></p>
          }
          @if (form.excludedMovements.length) {
            <p class="hint">{{ 'fire.leftOut' | t: {count: form.excludedMovements.length} }}
              <button type="button" class="btn small" (click)="form.excludedMovements = []; recalc()">{{ 'fire.leftOut.clear' | t }}</button></p>
          }
          @if (d.facts.fixedCheck.length) {
            <h3>{{ 'fire.fixedCheck' | t }}</h3>
            <table class="check-table">
              <thead><tr><th>{{ 'fire.fixedCheck.cat' | t }}</th><th>{{ 'fire.fixedCheck.planned' | t }}</th><th>{{ 'fire.fixedCheck.paid' | t }}</th></tr></thead>
              <tbody>
                @for (f of d.facts.fixedCheck; track f.categoryId) {
                  <tr><td>{{ f.category }}</td><td>{{ money(f.planned) }}</td><td>{{ money(f.paid) }}</td></tr>
                }
              </tbody>
            </table>
          }
        </section>

        <section class="card" aria-labelledby="fire-set">
          <h2 id="fire-set">{{ 'fire.settings' | t }}</h2>
          <form class="form" novalidate (ngSubmit)="save()">
            <div class="field"><label for="f-birth">{{ 'fire.field.birth' | t }}</label>
              <input id="f-birth" name="birth" type="date" [(ngModel)]="form.birthDate" (change)="recalc()"></div>
            <div class="field"><label for="f-exp">{{ 'fire.field.expenses' | t }}</label>
              <input id="f-exp" name="exp" type="number" inputmode="decimal" [(ngModel)]="form.expectedExpenses" (change)="recalc()"
                     [placeholder]="money(d.facts.computedExpenses)" aria-describedby="f-exp-hint">
              <p class="hint" id="f-exp-hint">{{ 'fire.field.expenses.hint' | t }}</p></div>
            <div class="field"><label for="f-months">{{ 'fire.field.months' | t }}</label>
              <select id="f-months" name="months" [(ngModel)]="form.months" (change)="recalc()">
                <option [ngValue]="12">12</option><option [ngValue]="24">24</option></select></div>
            <div class="field"><label for="f-swr">{{ 'fire.field.swr' | t }}</label>
              <input id="f-swr" name="swr" type="number" step="0.1" [(ngModel)]="form.withdrawalRate" (change)="recalc()"></div>
            <div class="field"><label for="f-save">{{ 'fire.field.saving' | t }}</label>
              <input id="f-save" name="save" type="number" [(ngModel)]="form.monthlySaving" (change)="recalc()" placeholder="1000"
                     aria-describedby="f-save-hint">
              <p class="hint" id="f-save-hint">{{ 'fire.field.saving.hint' | t: {amount: money(d.facts.actualMonthlySaving)} }}</p></div>
            <div class="field"><label for="f-inc">{{ 'fire.field.increase' | t }}</label>
              <input id="f-inc" name="inc" type="number" step="0.5" [(ngModel)]="form.savingIncrease" (change)="recalc()"></div>
            <div class="field"><label for="f-rp">{{ 'fire.field.prudent' | t }}</label>
              <input id="f-rp" name="rp" type="number" step="0.1" [(ngModel)]="form.ratePrudent" (change)="recalc()"></div>
            <div class="field"><label for="f-rb">{{ 'fire.field.base' | t }}</label>
              <input id="f-rb" name="rb" type="number" step="0.1" [(ngModel)]="form.rateBase" (change)="recalc()"></div>
            <div class="field"><label for="f-ro">{{ 'fire.field.optimistic' | t }}</label>
              <input id="f-ro" name="ro" type="number" step="0.1" [(ngModel)]="form.rateOptimistic" (change)="recalc()"></div>
            <p class="hint full">{{ 'fire.rates.hint' | t: {xirr: pct(d.facts.historicalXirr), real: pct(d.facts.historicalRealXirr)} }}</p>
            <div class="field full checks">
              <label class="check"><input type="checkbox" name="re" [(ngModel)]="form.includeRealEstate" (change)="recalc()">
                <span>{{ 'fire.field.realEstate' | t }}</span></label>
              <label class="check"><input type="checkbox" name="oa" [(ngModel)]="form.includeOtherAssets" (change)="recalc()">
                <span>{{ 'fire.field.otherAssets' | t }}</span></label>
              <label class="check"><input type="checkbox" name="de" [(ngModel)]="form.includeDebts" (change)="recalc()">
                <span>{{ 'fire.field.debts' | t }}</span></label>
              <p class="hint">{{ 'fire.home.hint' | t }}</p>
            </div>
            <div class="field"><label for="f-pm">{{ 'fire.field.pension' | t }}</label>
              <input id="f-pm" name="pm" type="number" [(ngModel)]="form.pensionMonthly" (change)="recalc()"></div>
            <div class="field"><label for="f-pa">{{ 'fire.field.pensionAge' | t }}</label>
              <input id="f-pa" name="pa" type="number" [(ngModel)]="form.pensionAge" (change)="recalc()"></div>
            @if (error()) {<p class="alert full" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>}
            <div class="buttons">
              <button type="submit" class="btn primary" [disabled]="busy()">{{ (busy() ? 'common.wait' : 'common.save') | t }}</button>
            </div>
          </form>
          @if (d.facts.inflation?.available) {
            <p class="hint">{{ 'fire.inflation' | t: {source: d.facts.inflation!.source, month: i18n.month(d.facts.inflation!.lastMonth)} }}</p>
          }
        </section>
      } @else {
        <section class="card"><app-load-state [state]="state()" (retry)="load()"/></section>
      }
    </div>`,
  styles: [`
    .page { display: grid; gap: 16px; }
    .tiles { display: grid; gap: 12px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .tile.main { border-color: var(--accent); }
    .tile .value { font-size: 1.35rem; }
    .status { display: flex; gap: 6px; align-items: center; margin: 0; color: var(--good); font-weight: 600; }
    .status:empty { display: none; }
    .text { margin: 8px 0; font-size: .9rem; }
    .kv { list-style: none; margin: 8px 0; padding: 0; }
    .kv li { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-bottom: 1px solid var(--line); }
    .kv li.total { font-weight: 700; }
    h3 { margin: 14px 0 4px; font-size: .95rem; }
    .cats { list-style: none; margin: 0; padding: 0; }
    .cats li { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
    .check { display: flex; gap: 8px; align-items: center; min-height: 36px; font-size: .9rem; }
    .check input { width: 18px; height: 18px; accent-color: var(--accent); }
    .hint { margin: 4px 0 0; font-size: .78rem; color: var(--muted); }
    .row { display: flex; gap: 8px; flex-wrap: wrap; }
    .row input { flex: 1 1 12rem; min-height: 40px; padding: 6px 10px; border-radius: 8px; }
    .found { display: flex; gap: 8px; align-items: center; justify-content: space-between; margin: 6px 0; font-size: .85rem; }
    .check-table { width: 100%; border-collapse: collapse; font-size: .85rem; }
    .check-table th, .check-table td { text-align: left; padding: 4px 6px; border-bottom: 1px solid var(--line); }
    .form { display: grid; gap: 12px 16px; grid-template-columns: repeat(3, minmax(0, 1fr)); margin-top: 8px; }
    .full { grid-column: 1 / -1; }
    .field { display: grid; gap: 4px; align-content: start; min-width: 0; }
    .field label { font-size: .84rem; font-weight: 600; }
    .field input:not([type=checkbox]), .field select { width: 100%; min-height: 40px; padding: 6px 10px; border-radius: 8px; }
    .checks { display: flex; flex-wrap: wrap; gap: 4px 16px; }
    .alert { display: flex; gap: 6px; color: var(--bad); font-weight: 600; margin: 0; }
    .buttons { grid-column: 1 / -1; display: flex; gap: 8px; }
    @media (max-width: 720px) { .tiles, .form { grid-template-columns: minmax(0, 1fr); } }
  `]
})
export class FirePageComponent implements OnInit {
  readonly i18n = inject(I18nService);
  private service = inject(FireService);
  private accounts = inject(AccountsService);
  readonly data = signal<FireAnswer | null>(null);
  readonly state = signal<LoadState>('loading');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = signal('');
  readonly found = signal<Movement[]>([]);
  form: FireSettings = emptySettings();
  query = '';

  readonly series = computed<ChartSeries[]>(() => {
    const r = this.data()?.result;
    if (!r) {
      return [];
    }
    return [
      {name: this.scenarioLabel('PRUDENT'), values: r.prudent, width: 1.5},
      {name: this.scenarioLabel('BASE'), values: r.base, width: 2.5},
      {name: this.scenarioLabel('OPTIMISTIC'), values: r.optimistic, width: 1.5},
      {name: this.i18n.t('fire.target'), values: r.target, dash: 2, width: 2}
    ];
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.state.set('loading');
    this.service.get().subscribe({
      next: a => this.show(a),
      error: () => this.state.set('error')
    });
  }

  private show(a: FireAnswer): void {
    this.data.set(a);
    this.form = {...a.settings, excludedCategories: [...a.settings.excludedCategories],
      excludedMovements: [...a.settings.excludedMovements]};
    this.state.set('ready');
  }

  /** the numbers again with the form, nothing saved */
  recalc(): void {
    this.call(this.service.preview(this.clean()), '');
  }

  save(): void {
    this.call(this.service.save(this.clean()), this.i18n.t('fire.saved'));
  }

  private call(obs: ReturnType<FireService['save']>, message: string): void {
    this.busy.set(true);
    this.error.set('');
    obs.subscribe({
      next: a => {
        this.busy.set(false);
        const keep = this.form;
        this.data.set(a);
        this.form = message ? {...a.settings} : keep;
        this.status.set(message);
      },
      error: e => {
        this.busy.set(false);
        const code = apiErrorCode(e);
        const key = `fire.error.${code}` as MessageKey;
        this.error.set(code && this.i18n.has(key) ? this.i18n.t(key) : this.i18n.t('common.failed'));
      }
    });
  }

  /** empty inputs travel as null */
  private clean(): FireSettings {
    const n = (v: unknown) => v === '' || v === undefined || v === null || (typeof v === 'number' && isNaN(v)) ? null : Number(v);
    return {...this.form, birthDate: this.form.birthDate || null, expectedExpenses: n(this.form.expectedExpenses),
      monthlySaving: n(this.form.monthlySaving), pensionMonthly: n(this.form.pensionMonthly),
      pensionAge: n(this.form.pensionMonthly) === null ? null : n(this.form.pensionAge)};
  }

  isExcluded(id: number | null): boolean {
    return this.form.excludedCategories.includes(id ?? -1);
  }

  toggleCategory(id: number | null): void {
    const key = id ?? -1;
    this.form.excludedCategories = this.isExcluded(id) ? this.form.excludedCategories.filter(x => x !== key)
      : [...this.form.excludedCategories, key];
    this.recalc();
  }

  search(): void {
    this.accounts.movements('', {q: this.query.trim(), kind: 'OUT', limit: 10}).subscribe({
      next: page => this.found.set(page.items.filter(m => !m.internalTransfer && m.source !== 'DERIVED')),
      error: () => this.found.set([])
    });
  }

  leaveOut(m: Movement): void {
    if (!this.form.excludedMovements.includes(m.id)) {
      this.form.excludedMovements = [...this.form.excludedMovements, m.id];
    }
    this.found.update(list => list.filter(x => x.id !== m.id));
    this.recalc();
  }

  scenarioLabel(key: string): string {
    return this.i18n.t(`fire.scenario.${key}` as MessageKey);
  }

  leverLabel(key: string): string {
    return this.i18n.t(`fire.lever.${key}` as MessageKey);
  }

  money(v: number | null): string {
    return v === null ? '–' : this.i18n.money(v, 'EUR', 0);
  }

  pct(v: number | null): string {
    return v === null ? '–' : this.i18n.percent(v, 1);
  }
}

function emptySettings(): FireSettings {
  return {birthDate: null, expectedExpenses: null, months: 12, withdrawalRate: 3.5, monthlySaving: null,
    savingIncrease: 0, ratePrudent: 2, rateBase: 4, rateOptimistic: 5.5, includeRealEstate: false,
    includeOtherAssets: false, includeDebts: true, excludedCategories: [], excludedMovements: [], pensionMonthly: null,
    pensionAge: null};
}
