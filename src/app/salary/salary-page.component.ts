import {Component, computed, ElementRef, inject, OnInit, signal, viewChild} from '@angular/core';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {PageHeaderComponent} from '../ui/page-header.component';
import {LoadState, LoadStateComponent} from '../ui/load-state.component';
import {IconComponent} from '../ui/icon.component';
import {ChartComponent, ChartSeries} from '../ui/chart.component';
import {apiErrorCode} from '../i18n/api-errors';
import {PensionFund, PensionService} from '../assets/pension.service';
import {
  PensionEstimate, SALARY_MAX_BYTES, SALARY_MAX_FILES, SalaryCheck, SalaryImport, SalaryMonth, SalaryOverview,
  SalaryService
} from './salary.service';

/**
 * /salary: the payslips month by month (gross, net, what was withheld, the TFR) with the bank credit of each pay day,
 * the years added up and checked against the yearly certificate (CU), the import of the PDFs (a check first, then only
 * what is not there yet is added), and a pension fund's estimate rebuilt from the TFR the payslips paid in.
 */
@Component({
  selector: 'app-salary-page',
  imports: [TPipe, PageHeaderComponent, LoadStateComponent, IconComponent, ChartComponent],
  template: `
    <div class="page">
      <app-page-header [title]="'salary.title' | t" [subtitle]="'salary.subtitle' | t"/>
      @if (state() === 'ready' && data(); as d) {
        @if (latest(); as l) {
          <section class="tiles" [attr.aria-label]="'salary.totals' | t">
            <div class="tile"><span class="label">{{ 'salary.lastNet' | t: {month: i18n.month(period(l))} }}</span>
              <strong>{{ money(l.net) }}</strong></div>
            <div class="tile"><span class="label">{{ 'salary.lastGross' | t }}</span><strong>{{ money(l.gross) }}</strong></div>
            @if (thisYear(); as y) {
              <div class="tile"><span class="label">{{ 'salary.yearNet' | t: {year: y.year} }}</span>
                <strong>{{ money(y.net) }}</strong></div>
            }
            <div class="tile"><span class="label">{{ 'salary.tfrToFundAll' | t }}</span><strong>{{ money(d.tfrToFund) }}</strong></div>
          </section>
        }
        @if (chart().labels.length > 1) {
          <section class="card" [attr.aria-label]="'salary.chart' | t">
            <h2>{{ 'salary.chart' | t }}</h2>
            <app-chart [labels]="chart().labels" [series]="chart().series" [ariaLabel]="'salary.chart' | t"/>
          </section>
        }

        <section class="card" aria-labelledby="salary-years">
          <h2 id="salary-years">{{ 'salary.years' | t }}</h2>
          <ul class="years">
            @for (y of yearsNewest(); track y.year) {
              <li>
                <div class="row"><b>{{ y.year }}</b>
                  <span class="small">{{ (y.payslips === 1 ? 'salary.year.count.one' : 'salary.year.count') | t: {count: y.payslips} }}</span></div>
                <p class="figures">{{ 'salary.year.figures' | t: {gross: money(y.gross), net: money(y.net),
                  tax: money(y.incomeTax), social: money(y.social), tfr: money(y.tfrToFund)} }}</p>
                @if (y.certificateId === null) {
                  <p class="small">{{ 'salary.cu.none' | t }}</p>
                } @else {
                  <ul class="checks">
                    @for (c of y.checks; track c.name) {
                      <li [class.bad]="!checkOk(c)">
                        <app-icon [name]="checkOk(c) ? 'ok' : 'warn'"/>
                        <span>{{ checkKey(c) | t }}: {{ 'salary.cu.figures' | t: {payslips: maybe(c.payslips), cu: maybe(c.certificate)} }}
                          @if (!checkOk(c) && c.difference !== null) { · {{ 'salary.cu.diff' | t: {diff: signed(c.difference)} }}}</span>
                      </li>
                    }
                  </ul>
                }
              </li>
            }
          </ul>
        </section>

        <section class="card" aria-labelledby="salary-months">
          <h2 id="salary-months">{{ 'salary.months' | t }}</h2>
          <ul class="months">
            @for (m of monthsNewest(); track m.id) {
              <li>
                <details>
                  <summary>
                    <span class="what"><b>{{ i18n.month(period(m)) }}</b>@if (m.thirteenth) { · {{ 'salary.thirteenth' | t }}}</span>
                    <span class="net">{{ money(m.net) }}</span>
                    <span class="bank" [class.bad]="bankBad(m)">
                      <app-icon [name]="m.bank ? (bankBad(m) ? 'warn' : 'ok') : 'info'"/>{{ bankText(m) }}</span>
                    <app-icon class="chev" name="chevronRight"/>
                  </summary>
                  <dl>
                    <div><dt>{{ 'salary.gross' | t }}</dt><dd>{{ money(m.gross) }}</dd></div>
                    <div><dt>{{ 'salary.incomeTax' | t }}</dt><dd>{{ maybe(m.incomeTax) }}</dd></div>
                    <div><dt>{{ 'salary.social' | t }}</dt><dd>{{ money(m.social) }}</dd></div>
                    <div><dt>{{ 'salary.localTax' | t }}</dt><dd>{{ money(m.regionalTax + m.municipalTax) }}</dd></div>
                    @if (m.overtime) {<div><dt>{{ 'salary.overtime' | t }}</dt><dd>{{ money(m.overtime) }}</dd></div>}
                    @if (m.bonus) {<div><dt>{{ 'salary.bonus' | t }}</dt><dd>{{ money(m.bonus) }}</dd></div>}
                    @if (m.thirteenthPay) {<div><dt>{{ 'salary.thirteenth' | t }}</dt><dd>{{ money(m.thirteenthPay) }}</dd></div>}
                    @if (m.tfrToFund) {<div><dt>{{ 'salary.tfrToFund' | t }}</dt><dd>{{ money(m.tfrToFund) }}</dd></div>}
                    @if (m.tfrToTreasury) {<div><dt>{{ 'salary.tfrToTreasury' | t }}</dt><dd>{{ money(m.tfrToTreasury) }}</dd></div>}
                    @if (m.payDay) {<div><dt>{{ 'salary.payDay' | t }}</dt><dd>{{ i18n.date(m.payDay) }}</dd></div>}
                    <div><dt>{{ 'salary.employer' | t }}</dt><dd class="text">{{ m.employer }}</dd></div>
                  </dl>
                </details>
              </li>
            }
          </ul>
        </section>
      } @else {
        <section class="card"><app-load-state [state]="state()" [emptyText]="'salary.empty' | t" (retry)="load()"/></section>
      }

      <section class="card" aria-labelledby="salary-import">
        <h2 id="salary-import">{{ 'salary.import' | t }}</h2>
        <p class="small">{{ 'salary.import.text' | t }}</p>
        <div class="form">
          <label for="salary-files">{{ 'salary.import.files' | t }}</label>
          <input #fileInput id="salary-files" type="file" multiple accept=".pdf,application/pdf" (change)="picked($any($event.target).files)">
          <div class="buttons">
            <button type="button" class="btn primary" (click)="check()" [disabled]="busy() || !files.length">
              {{ (busy() ? 'common.wait' : 'salary.import.check') | t }}</button>
          </div>
        </div>
        @if (importError()) {<p class="alert" role="alert"><app-icon name="error"/><span>{{ importError() }}</span></p>}
        <p class="status" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>
        @if (result(); as r) {
          <ul class="files">
            @for (f of r.files; track $index) {
              <li [class.bad]="f.status !== 'NEW' && f.status !== 'THERE'">
                <app-icon [name]="f.status === 'NEW' || f.status === 'THERE' ? 'ok' : 'warn'"/>
                <span>{{ fileText(f.name, f.kind, f.period) }} · {{ statusKey(f.status) | t }}
                  @if (f.net !== null) { · {{ 'salary.import.net' | t: {net: money(f.net)} }}}</span>
              </li>
            }
          </ul>
          @if (r.dryRun && (r.payslipsAdded || r.certificatesAdded)) {
            <button type="button" class="btn primary" (click)="write()" [disabled]="busy()">
              {{ busy() ? ('common.wait' | t) : ('salary.import.add' | t: {what: what(r.payslipsAdded, r.certificatesAdded)}) }}</button>
          } @else if (r.dryRun) {
            <p class="small">{{ 'salary.import.nothing' | t }}</p>
          }
        }
      </section>

      @if (funds().length && data()?.months?.length) {
        <section class="card" aria-labelledby="salary-pension">
          <h2 id="salary-pension">{{ 'salary.pension' | t }}</h2>
          <p class="small">{{ 'salary.pension.text' | t }}</p>
          <ul class="funds">
            @for (f of funds(); track f.id) {
              <li>
                <div class="row"><b>{{ f.name }}</b>
                  <button type="button" class="btn" (click)="estimate(f)" [disabled]="pensionBusy()">
                    {{ (pensionBusy() ? 'common.wait' : 'salary.pension.check') | t }}</button></div>
                @if (pension(); as p) {
                  @if (p.fundId === f.id) {
                    <p>{{ 'salary.pension.paid' | t: {payslips: money(p.fromPayslips), months: p.rows.length} }}</p>
                    @if (p.contributed - p.fromPayslips >= 0.005) {
                      <p class="small">{{ 'salary.pension.after' | t: {total: money(p.contributed)} }}</p>
                    }
                    @if (p.statementDay) {
                      <p [class.bad]="p.difference !== null && p.difference !== 0">
                        {{ 'salary.pension.statement' | t: {day: i18n.date(p.statementDay), contributed: maybe(p.statementContributed),
                          value: maybe(p.statementValue), diff: p.difference === null ? '-' : signed(p.difference)} }}</p>
                      <p class="small">{{ 'salary.pension.rate' | t: {rate: i18n.percent(p.yearlyRate, 2)} }}</p>
                    }
                    @if (p.dryRun) {
                      <button type="button" class="btn primary" (click)="replaceEstimate(f)" [disabled]="pensionBusy()">
                        {{ pensionBusy() ? ('common.wait' | t) : ('salary.pension.replace' | t: {count: p.rows.length}) }}</button>
                    }
                  }
                }
              </li>
            }
          </ul>
          @if (pensionError()) {<p class="alert" role="alert"><app-icon name="error"/><span>{{ pensionError() }}</span></p>}
          <p class="status" role="status" aria-live="polite">@if (pensionStatus()) {<app-icon name="ok"/><span>{{ pensionStatus() }}</span>}</p>
        </section>
      }
    </div>`,
  styles: [`
    .page { display: grid; gap: 16px; min-width: 0; }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
    .tile { display: grid; gap: 4px; padding: 12px 14px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line); }
    .tile .label { color: var(--muted); font-size: .84rem; }
    .small, .figures { margin: 4px 0 0; color: var(--muted); font-size: .9rem; overflow-wrap: anywhere; }
    .figures { color: inherit; }
    ul { list-style: none; margin: 0; padding: 0; }
    .years, .months, .funds, .files, .checks { display: grid; gap: 8px; min-width: 0; }
    .years > li, .funds > li { display: grid; gap: 4px; padding: 8px 0; border-top: 1px solid var(--line); min-width: 0; }
    .years > li:first-child, .funds > li:first-child { border-top: 0; }
    .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
    .checks li, .files li, .bank { display: flex; gap: 6px; align-items: flex-start; overflow-wrap: anywhere; min-width: 0; }
    .checks li app-icon, .files li app-icon, .bank app-icon { color: var(--good); }
    .bad, .bad app-icon, .checks li.bad app-icon, .files li.bad app-icon, .bank.bad app-icon { color: var(--bad); }
    details { border-top: 1px solid var(--line); padding: 6px 0; min-width: 0; }
    summary { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; cursor: pointer; min-height: 44px;
      list-style: none; position: relative; padding-right: 28px; }
    summary::-webkit-details-marker { display: none; }
    summary .chev { position: absolute; right: 0; top: 12px; color: var(--muted); transition: transform .15s; }
    details[open] summary .chev { transform: rotate(90deg); }
    summary .what { flex: 1 1 140px; }
    summary .net { font-weight: 700; font-variant-numeric: tabular-nums; }
    summary .bank { flex: 1 1 100%; color: var(--muted); font-size: .85rem; }
    dl { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr)); gap: 6px 16px; margin: 8px 0 0; }
    dl div { display: flex; justify-content: space-between; gap: 8px; min-width: 0; }
    dt { color: var(--muted); }
    dd { margin: 0; font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
    dd.text { white-space: normal; overflow-wrap: anywhere; }
    .form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin-top: 12px; }
    .form input[type=file] { width: 100%; min-width: 0; max-width: 100%; }
    label { font-size: .84rem; font-weight: 600; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
    .alert { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; color: var(--bad); font-weight: 600; }
    .status { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--good); font-weight: 600; }
    .status:empty { display: none; }
    .files { margin-top: 8px; }
    .funds p { margin: 4px 0 0; }
    .card > .btn.primary, .funds .btn.primary { justify-self: start; margin-top: 8px; }
    .btn { min-height: 44px; }
  `]
})
export class SalaryPageComponent implements OnInit {
  readonly i18n = inject(I18nService);
  private service = inject(SalaryService);
  private pensions = inject(PensionService);
  readonly state = signal<LoadState>('loading');
  readonly data = signal<SalaryOverview | null>(null);
  readonly busy = signal(false);
  readonly status = signal('');
  readonly importError = signal('');
  readonly result = signal<SalaryImport | null>(null);
  readonly funds = signal<PensionFund[]>([]);
  readonly pension = signal<PensionEstimate | null>(null);
  readonly pensionBusy = signal(false);
  readonly pensionError = signal('');
  readonly pensionStatus = signal('');
  files: File[] = [];
  private fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  readonly monthsNewest = computed(() => [...(this.data()?.months ?? [])].reverse());
  readonly yearsNewest = computed(() => [...(this.data()?.years ?? [])].reverse());
  readonly latest = computed(() => this.data()?.months.filter(m => !m.thirteenth).at(-1) ?? null);
  readonly thisYear = computed(() => {
    const l = this.latest();
    return l ? this.data()?.years.find(y => y.year === l.year) ?? null : null;
  });

  /** net and gross by month; a thirteenth month pay counts in its month */
  readonly chart = computed(() => {
    const byMonth = new Map<string, { net: number; gross: number }>();
    for (const m of this.data()?.months ?? []) {
      const key = this.period(m);
      const v = byMonth.get(key) ?? {net: 0, gross: 0};
      byMonth.set(key, {net: v.net + m.net, gross: v.gross + m.gross});
    }
    const labels = [...byMonth.keys()];
    const series: ChartSeries[] = [
      {name: this.i18n.t('salary.net'), values: labels.map(k => byMonth.get(k)!.net)},
      {name: this.i18n.t('salary.gross'), values: labels.map(k => byMonth.get(k)!.gross)}
    ];
    return {labels, series};
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.state.set('loading');
    this.service.overview().subscribe({
      next: d => {
        this.data.set(d);
        this.state.set(d.months.length || d.years.length ? 'ready' : 'empty');
        if (d.months.length) {
          this.pensions.list().subscribe({next: f => this.funds.set(f), error: () => this.funds.set([])});
        }
      },
      error: () => this.state.set('error')
    });
  }

  period(m: SalaryMonth): string {
    return `${m.year}-${String(m.month).padStart(2, '0')}`;
  }

  money(value: number): string {
    return this.i18n.money(value, 'EUR');
  }

  maybe(value: number | null): string {
    return value === null ? '-' : this.money(value);
  }

  signed(value: number): string {
    return this.i18n.signedMoney(value, 'EUR');
  }

  checkOk(c: SalaryCheck): boolean {
    return c.difference !== null && Math.abs(c.difference) < 0.005;
  }

  checkKey(c: SalaryCheck): MessageKey {
    return `salary.cu.${c.name}` as MessageKey;
  }

  bankBad(m: SalaryMonth): boolean {
    return !!m.bank && Math.abs(m.bank.difference) >= 0.005;
  }

  bankText(m: SalaryMonth): string {
    if (!m.payDay) {
      return this.i18n.t('salary.bank.noDay');
    }
    if (!m.bank) {
      return this.i18n.t('salary.bank.none', {day: this.i18n.date(m.payDay)});
    }
    const together = m.netOfPayDay !== null && Math.abs(m.netOfPayDay - m.net) >= 0.005;
    const base = this.i18n.t(together ? 'salary.bank.together' : 'salary.bank.found',
      {account: m.bank.account, day: this.i18n.date(m.bank.day), amount: this.money(m.bank.amount)});
    return this.bankBad(m) ? base + ' · ' + this.i18n.t('salary.bank.diff', {diff: this.signed(m.bank.difference)}) : base;
  }

  fileText(name: string, kind: string | null, period: string | null): string {
    if (!period) {
      return name;
    }
    if (kind === 'CERTIFICATE') {
      return this.i18n.t('salary.import.cu', {year: period});
    }
    const month = this.i18n.month(period.substring(0, 7));
    return period.endsWith('-13') ? `${month} · ${this.i18n.t('salary.thirteenth')}` : month;
  }

  /** "13 payslips and 1 certificate" */
  what(payslips: number, certificates: number): string {
    const p = this.i18n.t(payslips === 1 ? 'salary.import.payslips.one' : 'salary.import.payslips', {count: payslips});
    const c = this.i18n.t(certificates === 1 ? 'salary.import.certificates.one' : 'salary.import.certificates',
      {count: certificates});
    return this.i18n.t('salary.import.what', {payslips: p, certificates: c});
  }

  statusKey(status: string): MessageKey {
    return `salary.status.${status}` as MessageKey;
  }

  picked(list: FileList | null): void {
    this.files = list ? Array.from({length: list.length}, (_, i) => list.item(i) ?? list[i]).filter(f => !!f) : [];
    this.result.set(null);
    this.status.set('');
    this.importError.set('');
  }

  check(): void {
    this.send(true);
  }

  write(): void {
    this.send(false);
  }

  private send(dryRun: boolean): void {
    if (!this.files.length || this.busy()) {
      return;
    }
    if (this.files.length > SALARY_MAX_FILES || this.files.reduce((n, f) => n + f.size, 0) > SALARY_MAX_BYTES) {
      this.importError.set(this.i18n.t('salary.import.tooBig', {count: SALARY_MAX_FILES}));
      return;
    }
    this.busy.set(true);
    this.importError.set('');
    this.status.set('');
    this.service.importFiles(this.files, dryRun).subscribe({
      next: r => {
        this.busy.set(false);
        this.result.set(r);
        if (!dryRun) {
          // written: the list of the check is gone, the files too, only what was added stays
          this.result.set(null);
          this.files = [];
          const input = this.fileInput()?.nativeElement;
          if (input) {
            input.value = '';
          }
          this.status.set(this.i18n.t('salary.import.added', {what: this.what(r.payslipsAdded, r.certificatesAdded)}));
          this.load();
        }
      },
      error: e => {
        this.busy.set(false);
        const code = apiErrorCode(e);
        const key = `apiError.${code}`;
        this.importError.set(code && this.i18n.has(key) ? this.i18n.t(key as MessageKey) : this.i18n.t('common.failed'));
      }
    });
  }

  estimate(fund: PensionFund): void {
    this.callPension(fund, true);
  }

  replaceEstimate(fund: PensionFund): void {
    this.callPension(fund, false);
  }

  private callPension(fund: PensionFund, dryRun: boolean): void {
    if (this.pensionBusy()) {
      return;
    }
    this.pensionBusy.set(true);
    this.pensionError.set('');
    this.pensionStatus.set('');
    this.service.pensionEstimate(fund.id, dryRun).subscribe({
      next: p => {
        this.pensionBusy.set(false);
        this.pension.set(p);
        if (!dryRun) {
          this.pensionStatus.set(this.i18n.t('salary.pension.replaced', {count: p.rows.length, fund: fund.name}));
        }
      },
      error: () => {
        this.pensionBusy.set(false);
        this.pensionError.set(this.i18n.t('common.failed'));
      }
    });
  }
}
