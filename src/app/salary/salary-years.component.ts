import {Component, computed, DestroyRef, inject, input, signal} from '@angular/core';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {IconComponent} from '../ui/icon.component';
import {SalaryCheck, SalaryOverview, SalaryYear} from './salary.service';
import {YearRow, yearRows} from './salary-figures';
import {SalaryText} from './salary-text';

/**
 * The calendar years of the salary page, newest first: a full year against the full year before, the running one
 * against the same months of the year before and estimated to December, a partial one (the first, or one with a gap)
 * not compared; each with its certificate (CU) checked against the payslips. On a phone only the newest two are open.
 */
@Component({
  selector: 'app-salary-years',
  imports: [TPipe, IconComponent],
  template: `
    <section class="card" aria-labelledby="salary-years">
      <h2 id="salary-years">{{ 'salary.years' | t }}</h2>
      <p class="small">{{ 'salary.years.text' | t }}</p>
      <ul class="years">
        @for (y of years(); track y.row.year; let i = $index) {
          <li>
            <details [open]="wide() || i < 2 || cuBad(y.cu)">
              <summary>
                <span class="yhead"><b class="year">{{ y.row.year }}</b>
                  @if (y.row.kind === 'running') {<span class="badge live">{{ 'salary.year.running' | t }}</span>}
                  @if (y.row.kind === 'partial') {<span class="badge">{{ 'salary.year.partial' | t }}</span>}</span>
                <span class="main">
                  @if (y.row.kind === 'running' && y.row.estimate; as e) {
                    <span>{{ 'salary.year.estimate' | t: {net: x.about(e.net)} }}</span>
                    @if (y.prior?.kind === 'full') {
                      <span [class]="x.tone(e.net - y.prior!.figures.net, false)"><span aria-hidden="true">{{ x.arrow(e.net - y.prior!.figures.net) }} </span>{{ 'salary.year.estimateVs' | t: {diff: x.signedAbout(e.net - y.prior!.figures.net), year: y.prior!.year} }}</span>
                    }
                  } @else {
                    <span>{{ (y.row.kind === 'running' ? 'salary.year.netSoFar' : 'salary.year.net') | t: {net: x.whole(y.row.figures.net)} }}</span>
                    @if (y.row.before; as b) {
                      <span [class]="x.tone(y.row.figures.net - b.net, true)"><span aria-hidden="true">{{ x.arrow(y.row.figures.net - b.net) }} </span>{{ x.changeText(y.row.figures.net, b.net) }}</span>
                    }
                  }
                </span>
                <app-icon class="chev" name="chevronRight"/>
              </summary>
              <p class="small">{{ yearText(y.row) }}</p>
              @if (y.row.kind === 'running' && y.row.estimate) {
                <p class="small">{{ (y.prior?.thirteenth ? 'salary.year.estimateHow' : 'salary.year.estimateHow.no13') | t }}</p>
              }
              <dl>
                @for (f of figureRows(y.row); track f.key) {
                  <div><dt>{{ f.label }}</dt><dd>{{ x.whole(f.now) }}</dd>
                    @if (f.before !== null) {
                      <span [class]="x.tone(f.now - f.before, f.good)"><span aria-hidden="true">{{ x.arrow(f.now - f.before) }} </span>{{ x.changeText(f.now, f.before) }}</span>
                    }</div>
                }
              </dl>
              @if (y.cu) {
                @if (y.cu.certificateId === null) {
                  <p class="small">{{ (y.row.kind === 'running' ? 'salary.cu.later' : 'salary.cu.missing') | t: {year: y.row.year, next: y.row.year + 1} }}</p>
                } @else {
                  <details class="cu" [open]="cuBad(y.cu)">
                    <summary [class.bad]="cuBad(y.cu)"><app-icon [name]="cuBad(y.cu) ? 'warn' : 'ok'"/>
                      <span>{{ cuBad(y.cu) ? ((cuBadCount(y.cu) === 1 ? 'salary.cu.someBad.one' : 'salary.cu.someBad') | t: {bad: cuBadCount(y.cu), total: y.cu.checks.length}) : ('salary.cu.allOk' | t: {total: y.cu.checks.length}) }}</span></summary>
                    <ul class="checks">
                      @for (c of y.cu.checks; track c.name) {
                        <li [class.bad]="!checkOk(c)">
                          <app-icon [name]="checkOk(c) ? 'ok' : 'warn'"/>
                          <span>{{ checkKey(c) | t }}: {{ 'salary.cu.figures' | t: {payslips: maybe(c.payslips), cu: maybe(c.certificate)} }}
                            @if (!checkOk(c) && c.difference !== null) { · {{ 'salary.cu.diff' | t: {diff: signed(c.difference)} }}}</span>
                        </li>
                      }
                    </ul>
                  </details>
                }
              }
            </details>
          </li>
        }
      </ul>
    </section>`,
  styles: [`
    :host { display: block; min-width: 0; container: years / inline-size; }
    .small { margin: 4px 0 0; color: var(--muted); font-size: .9rem; overflow-wrap: anywhere; }
    ul { list-style: none; margin: 0; padding: 0; }
    .years, .checks { display: grid; gap: 8px; min-width: 0; }
    .years > li { padding: 8px 0; border-top: 1px solid var(--line); min-width: 0; }
    .years > li:first-child { border-top: 0; }
    summary { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; cursor: pointer; min-height: 44px;
      list-style: none; position: relative; padding-right: 28px; }
    summary::-webkit-details-marker { display: none; }
    .chev { position: absolute; right: 0; top: 12px; color: var(--muted); transition: transform .15s; }
    details[open] > summary .chev { transform: rotate(90deg); }
    .yhead { display: inline-flex; gap: 8px; align-items: center; min-width: 4.5em; }
    .year { font-size: 1.1rem; }
    .badge { font-size: .78rem; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); }
    .badge.live { border-color: var(--accent); color: var(--accent); font-weight: 600; }
    .main { display: inline-flex; flex-wrap: wrap; gap: 2px 10px; align-items: baseline; font-weight: 600; min-width: 0;
      font-variant-numeric: tabular-nums; }
    .d { font-size: .84rem; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .up { color: var(--good); }
    .down { color: var(--bad); }
    .flat { color: var(--muted); }
    dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; margin: 8px 0 4px; }
    dl div { display: grid; align-content: start; min-width: 0; }
    dt { color: var(--muted); font-size: .82rem; }
    dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
    @container years (min-width: 640px) {
      dl { grid-template-columns: repeat(5, minmax(0, 1fr)); }
    }
    .cu > summary { gap: 6px; flex-wrap: nowrap; padding-right: 0; color: var(--good); font-size: .9rem; }
    .cu > summary.bad { color: var(--bad); }
    .checks li { display: flex; gap: 6px; align-items: flex-start; overflow-wrap: anywhere; min-width: 0; }
    .checks li app-icon { color: var(--good); }
    .bad, .checks li.bad app-icon { color: var(--bad); }
  `]
})
export class SalaryYearsComponent {
  readonly data = input.required<SalaryOverview>();
  private readonly i18n = inject(I18nService);
  readonly x = new SalaryText(this.i18n);
  /** a wide screen: every year open; on a phone only the newest two (and a year whose certificate differs) */
  readonly wide = signal(typeof matchMedia === 'function' && matchMedia('(min-width: 720px)').matches);

  /** the years newest first, each with its certificate and the year before */
  readonly years = computed(() => {
    const d = this.data();
    const rows = yearRows(d.months);
    const all = rows.map(row => ({row, cu: d.years.find(y => y.year === row.year) ?? null,
      prior: rows.find(r => r.year === row.year - 1) ?? null}));
    // a certificate with no payslip of its year: a year with nothing paid, so its checks are not lost
    for (const y of d.years.filter(y => !rows.some(r => r.year === y.year))) {
      all.push({row: {year: y.year, kind: 'partial', months: 0, firstMonth: 0, lastMonth: 0, thirteenth: false,
        figures: {net: 0, gross: 0, incomeTax: 0, social: 0, tfrToFund: 0}, before: null, beforePartial: false,
        estimate: null}, cu: y, prior: null});
    }
    return all.sort((a, b) => b.row.year - a.row.year);
  });

  constructor() {
    if (typeof matchMedia === 'function') {
      const query = matchMedia('(min-width: 720px)');
      const update = (e: MediaQueryListEvent) => this.wide.set(e.matches);
      query.addEventListener?.('change', update);
      inject(DestroyRef).onDestroy(() => query.removeEventListener?.('change', update));
    }
  }

  /** "January–November: 11 months of 12. Compared with the same months of 2025.", "Twelve months, compared with 2024." */
  yearText(row: YearRow): string {
    if (!row.months) {
      return this.i18n.t('salary.year.noPayslips');
    }
    const name = (month: number) => new Intl.DateTimeFormat(this.i18n.locale(), {month: 'long'})
      .format(new Date(row.year, month - 1, 1));
    const span = row.firstMonth === row.lastMonth ? this.x.cap(name(row.firstMonth))
      : `${this.x.cap(name(row.firstMonth))}–${name(row.lastMonth)}`;
    if (row.kind === 'running') {
      const text = this.i18n.t('salary.year.soFar', {span, count: row.months});
      return row.before ? text + ' ' + this.i18n.t('salary.year.vsSame', {year: row.year - 1}) : text;
    }
    if (row.kind === 'partial') {
      return this.i18n.t('salary.year.partialText', {span, count: row.months});
    }
    if (row.before) {
      return this.i18n.t('salary.year.full', {year: row.year - 1});
    }
    return row.beforePartial ? this.i18n.t('salary.year.vsPartial', {year: row.year - 1})
      : this.i18n.t('salary.year.fullFirst');
  }

  /** the figures of a year with what they compare with; gross (and net) are yours, the rest is neutral */
  figureRows(row: YearRow): { key: string; label: string; now: number; before: number | null; good: boolean }[] {
    const b = row.before;
    const running = row.kind === 'running';
    const rows = [
      {key: 'gross', label: this.i18n.t(running ? 'salary.fig.grossSoFar' : 'salary.fig.gross'), now: row.figures.gross,
        before: b?.gross ?? null, good: true},
      {key: 'incomeTax', label: this.i18n.t('salary.fig.incomeTax'), now: row.figures.incomeTax,
        before: b?.incomeTax ?? null, good: false},
      {key: 'social', label: this.i18n.t('salary.fig.social'), now: row.figures.social, before: b?.social ?? null,
        good: false},
      {key: 'tfr', label: this.i18n.t('salary.fig.tfr'), now: row.figures.tfrToFund, before: b?.tfrToFund ?? null,
        good: false}
    ];
    // the running year with an estimate on top: its net so far is a figure of its own
    return running && row.estimate ? [{key: 'net', label: this.i18n.t('salary.fig.netSoFar'), now: row.figures.net,
      before: b?.net ?? null, good: true}, ...rows] : rows;
  }

  checkOk(c: SalaryCheck): boolean {
    return c.difference !== null && Math.abs(c.difference) < 0.005;
  }

  checkKey(c: SalaryCheck): MessageKey {
    return `salary.cu.${c.name}` as MessageKey;
  }

  cuBad(y: SalaryYear | null): boolean {
    return !!y && y.certificateId !== null && y.checks.some(c => !this.checkOk(c));
  }

  cuBadCount(y: SalaryYear): number {
    return y.checks.filter(c => !this.checkOk(c)).length;
  }

  maybe(value: number | null): string {
    return value === null ? '-' : this.i18n.money(value, 'EUR');
  }

  signed(value: number): string {
    return this.i18n.signedMoney(value, 'EUR');
  }
}
