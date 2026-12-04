import {Component, computed, inject, OnInit, signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {PageHeaderComponent} from '../ui/page-header.component';
import {LoadState, LoadStateComponent} from '../ui/load-state.component';
import {IconComponent} from '../ui/icon.component';
import {ChartComponent, ChartSeries} from '../ui/chart.component';
import {SalaryYearsComponent} from './salary-years.component';
import {SalaryText} from './salary-text';
import {PensionFund, PensionService} from '../assets/pension.service';
import {
  PensionEstimate, SalaryMonth, SalaryOverview, SalaryService, TfrMonth, TfrYear
} from './salary.service';
import {
  checkCounts, extras, PayBreakdown, payBreakdown, PayChange, period, raises, regularMonths, rolling, SalaryChecks,
  SalaryWindow
} from './salary-figures';
import {PayBreakdownComponent} from './pay-breakdown.component';

/**
 * /salary: what a month pays now and the last twelve months against the twelve before, how many payslips the bank and
 * the yearly certificates (CU) confirm, the monthly net and gross with the thirteenth month apart, the raises of the
 * monthly pay, the calendar years (whole ones against the year before, the running one against the same months and to
 * its end), the payslips month by month with the bank credit of each pay day, and a pension fund's estimate rebuilt
 * from the TFR the payslips paid in, with the payslips' TFR against what the fund's statements say it received (the
 * differences explained by year and month, what is not explained shown as such). The PDFs are imported on the
 * import page.
 */
@Component({
  selector: 'app-salary-page',
  imports: [RouterLink, TPipe, PageHeaderComponent, LoadStateComponent, IconComponent, ChartComponent, SalaryYearsComponent,
    PayBreakdownComponent],
  template: `
    <div class="page">
      <app-page-header [title]="'salary.title' | t" [subtitle]="'salary.subtitle' | t">
        <a class="btn" routerLink="/import"><app-icon name="import"/>{{ 'import.link' | t }}</a>
      </app-page-header>
      @if (state() === 'ready' && data(); as d) {
        @if (latest(); as l) {
          <section class="tiles" [attr.aria-label]="'salary.totals' | t">
            <div class="tile"><span class="label">{{ 'salary.lastNet' | t: {month: i18n.month(period(l))} }}</span>
              <strong>{{ x.whole(l.net) }}</strong>
              <span class="note">{{ grossText(l) }}</span>
              @if (thirteenthOf(l); as t) {<span class="note">{{ 'salary.lastNet.thirteenth' | t: {net: x.whole(t.net)} }}</span>}
              <span class="note check" [class.bad]="!l.bank || bankBad(l)">
                <app-icon [name]="l.bank && !bankBad(l) ? 'ok' : 'warn'"/><span>{{ bankShort(l) }}</span></span></div>
            @if (rolling(); as r) {
              <div class="tile"><span class="label">{{ (r.last.months === 12 ? 'salary.avg' : 'salary.avg.short') | t: {count: r.last.months} }}</span>
                <strong>{{ x.whole(r.last.netPerMonth) }}</strong>
                <span class="note">{{ avgText(r.last) }}</span></div>
              <div class="tile"><span class="label">{{ 'salary.vsYear' | t }}</span>
                @if (r.before; as b) {
                  <strong [class]="x.tone(r.last.netPerMonth - b.netPerMonth, true)"><span aria-hidden="true">{{ x.arrow(r.last.netPerMonth - b.netPerMonth) }} </span>{{ 'salary.vsYear.value' | t: {diff: x.signedWhole(r.last.netPerMonth - b.netPerMonth)} }}</strong>
                  <span class="note">{{ 'salary.vsYear.note' | t: {share: x.share(r.last.netPerMonth, b.netPerMonth), before: x.whole(b.netPerMonth),
                    from: x.monthYear(b.from), to: x.monthYear(b.to), gross: x.share(r.last.grossPerMonth, b.grossPerMonth)} }}</span>
                } @else {
                  <strong>–</strong><span class="note">{{ 'salary.vsYear.none' | t }}</span>
                }
              </div>
            }
            @if (checks(); as c) {
              <div class="tile"><span class="label">{{ 'salary.checks' | t }}</span>
                <strong [class.bad]="toLook(c) > 0">{{ toLook(c) ? ((toLook(c) === 1 ? 'salary.checks.bad.one' : 'salary.checks.bad') | t: {count: toLook(c)}) : ('salary.checks.ok' | t) }}</strong>
                <span class="note check" [class.bad]="c.bankFound < c.bankTotal"><app-icon [name]="c.bankFound < c.bankTotal ? 'warn' : 'ok'"/>
                  <span>{{ 'salary.checks.bank' | t: {found: c.bankFound, total: c.bankTotal} }}</span></span>
                <span class="note check" [class.bad]="c.cuOk < c.cuTotal"><app-icon [name]="c.cuTotal === 0 ? 'info' : c.cuOk < c.cuTotal ? 'warn' : 'ok'"/>
                  <span>{{ (c.cuTotal ? 'salary.checks.cu' : 'salary.checks.noCu') | t: {ok: c.cuOk, total: c.cuTotal} }}</span></span>
                @if (c.cuMissing.length) {
                  <span class="note check bad"><app-icon name="warn"/><span>{{ 'salary.checks.cuMissing' | t: {years: c.cuMissing.join(', ')} }}</span></span>
                }
                @if (d.tfrCheck; as t) {
                  <span class="note check" [class.bad]="!zero(t.unexplained)"><app-icon [name]="zero(t.unexplained) ? 'ok' : 'warn'"/>
                    <span>{{ zero(t.unexplained) ? ('salary.checks.tfr' | t) : ('salary.checks.tfr.bad' | t: {amount: signed(t.unexplained)}) }}</span></span>
                }</div>
            }
          </section>
        }
        @if (chart().labels.length > 1) {
          <section class="card" aria-labelledby="salary-chart">
            <h2 id="salary-chart">{{ 'salary.chart' | t }}</h2>
            <app-chart [labels]="chart().labels" [series]="chart().series" [ariaLabel]="chart().aria"/>
            @if (chart().thirteenth) {<p class="small">{{ 'salary.chart.note' | t }}</p>}
          </section>
        }

        @if (raises(); as rs) {
          <section class="card" aria-labelledby="salary-raises">
            <h2 id="salary-raises">{{ 'salary.raises' | t }}</h2>
            <p class="small">{{ 'salary.raises.text' | t }}</p>
            @if (rs.overall; as o) {
              <p class="overall">{{ 'salary.raises.overall' | t: {month: i18n.month(rs.start.from), pay: x.signedWhole(o.pay), share: x.pct(o.payShare),
                net: o.net === null ? '–' : x.signedWhole(o.net), netShare: o.netShare === null ? '–' : x.pct(o.netShare)} }}</p>
              @if (o.between !== null && Math.abs(o.between) >= 5) {
                <p class="small">{{ 'salary.raises.drift' | t: {net: x.signedWhole(o.between)} }}</p>
              }
            }
            <ul class="raises">
              @if (rs.pending; as n) {
                <li>
                  <b class="when">{{ x.cap(i18n.month(n.from)) }}</b>
                  <span>{{ 'salary.raises.pending' | t: {pay: x.whole(n.basePay), diff: x.signedWhole(n.pay)} }}</span>
                </li>
              }
              @for (c of rs.changes; track c.from) {
                <li>
                  <b class="when">{{ x.cap(i18n.month(c.from)) }}</b>
                  <span>{{ 'salary.raises.pay' | t: {before: x.whole(c.before.basePay), after: x.whole(c.after.basePay)} }}
                    <span class="d" [class]="x.tone(c.pay, true)"><span aria-hidden="true">{{ x.arrow(c.pay) }} </span>{{ x.signedWhole(c.pay) }} · {{ x.pct(c.pay / c.before.basePay) }}</span></span>
                  @if (c.net !== null) {
                    <span>{{ 'salary.raises.net' | t: {before: x.whole(c.netBefore!), after: x.whole(c.netAfter!)} }}
                      <span class="d" [class]="x.tone(c.net, true)"><span aria-hidden="true">{{ x.arrow(c.net) }} </span>{{ x.signedWhole(c.net) }}</span></span>
                    <span class="small">{{ whereText(c) }}</span>
                  }
                  @if (c.between.length) {
                    <span class="small">{{ 'salary.raises.between' | t: {months: monthList(c.between)} }}</span>
                  }
                </li>
              }
              <li class="start">
                <b class="when">{{ x.cap(i18n.month(rs.start.from)) }}</b>
                <span>{{ (rs.changes.length ? 'salary.raises.start' : 'salary.raises.none') | t: {pay: x.whole(rs.start.basePay)} }}</span>
              </li>
            </ul>
          </section>
        }

        <app-salary-years [data]="d"/>

        <section class="card" aria-labelledby="salary-months">
          <h2 id="salary-months">{{ 'salary.months' | t }}</h2>
          <ul class="months">
            @for (m of monthsShown(); track m.id) {
              <li>
                <details>
                  <summary>
                    <span class="what"><b>{{ x.cap(i18n.month(period(m))) }}</b>@if (m.thirteenth) { · {{ 'salary.thirteenth' | t }}}</span>
                    <span class="net">{{ money(m.net) }}</span>
                    <span class="bank" [class.bad]="bankBad(m)">
                      <app-icon [name]="m.bank ? (bankBad(m) ? 'warn' : 'ok') : 'info'"/>{{ bankText(m) }}</span>
                    <app-icon class="chev" name="chevronRight"/>
                  </summary>
                  <app-pay-breakdown [breakdown]="breakdownOf(m)"/>
                  <dl class="facts">
                    @if (m.payDay) {<div><dt>{{ 'salary.payDay' | t }}</dt><dd>{{ i18n.date(m.payDay) }}</dd></div>}
                    <div><dt>{{ 'salary.employer' | t }}</dt><dd class="text">{{ m.employer }}</dd></div>
                  </dl>
                </details>
              </li>
            }
          </ul>
          @if (monthsShown().length < monthsNewest().length) {
            <button type="button" class="btn more" (click)="allMonths.set(true)">
              {{ 'salary.months.all' | t: {count: monthsNewest().length} }}</button>
          }
        </section>

        @if (d.tfrCheck; as t) {
          <section class="card" aria-labelledby="salary-tfr">
            <h2 id="salary-tfr">{{ 'salary.tfr' | t }}</h2>
            <p class="small">{{ 'salary.tfr.text' | t: {from: i18n.date(t.coveredFrom), to: i18n.date(t.coveredTo)} }}
              {{ (t.usualLag === 0 ? 'salary.tfr.lag.none' : t.usualLag === 1 ? 'salary.tfr.lag.one' : 'salary.tfr.lag') | t: {count: t.usualLag} }}</p>
            <p class="figures">{{ 'salary.tfr.figures' | t: {payslips: money(t.payslips), fund: money(t.fund)} }}</p>
            <p class="verdict" [class.bad]="!zero(t.unexplained)">
              <app-icon [name]="zero(t.unexplained) ? 'ok' : 'warn'"/>
              <span>{{ zero(t.unexplained) ? ('salary.tfr.explained' | t) : ('salary.tfr.unexplained' | t: {amount: signed(t.unexplained)}) }}</span></p>
            <ul class="tfr-years">
              @for (y of tfrYearsNewest(); track y.year) {
                <li>
                  <div class="row"><b>{{ y.year }}</b>
                    @if (y.value !== null && y.valueDay) {
                      <span class="small">{{ 'salary.tfr.value' | t: {day: i18n.date(y.valueDay), value: money(y.value)} }}</span>
                    }</div>
                  <p class="figures">{{ 'salary.tfr.figures' | t: {payslips: money(y.payslips), fund: money(y.fund)} }}</p>
                  <ul class="checks">
                    @for (r of reasons(y); track r.key) {
                      <li [class.bad]="r.key === 'salary.tfr.year.unexplained'" [class.why]="r.key !== 'salary.tfr.year.unexplained'">
                        <app-icon [name]="r.key === 'salary.tfr.year.unexplained' ? 'warn' : 'info'"/>
                        <span>{{ r.key | t: {amount: r.amount} }}</span></li>
                    }
                  </ul>
                  @if (!zero(y.employee) || !zero(y.employer) || !zero(y.other) || !zero(y.fees)) {
                    <p class="small">{{ 'salary.tfr.onTop' | t: {employee: money(y.employee), employer: money(y.employer + y.other),
                      fees: money(y.fees)} }}</p>
                  }
                </li>
              }
            </ul>
            @if (tfrIssues().length) {
              <h3>{{ 'salary.tfr.issues' | t }}</h3>
              <ul class="checks">
                @for (line of tfrIssues(); track $index) {
                  <li class="bad"><app-icon name="warn"/><span>{{ line }}</span></li>
                }
              </ul>
            }
            <p class="small">{{ 'salary.tfr.latest' | t: {day: i18n.date(t.latest.day), tfr: maybe(t.latest.tfrTotal),
              employee: maybe(t.latest.employeeTotal), employer: maybe(t.latest.employerTotal)} }}</p>
            <details class="tfr-months">
              <summary>{{ 'salary.tfr.months' | t }}<app-icon class="chev" name="chevronRight"/></summary>
              <ul class="checks">
                @for (m of tfrMonthsNewest(); track m.month) {
                  <li [class.bad]="m.status === 'MISSING' || m.status === 'AMOUNT_DIFFERENT'" [class.why]="m.status === 'NOT_COVERED'">
                    <app-icon [name]="m.status === 'MISSING' || m.status === 'AMOUNT_DIFFERENT' ? 'warn' : m.status === 'NOT_COVERED' ? 'info' : 'ok'"/>
                    <span>{{ tfrMonthText(m) }}</span></li>
                }
              </ul>
            </details>
          </section>
        }
      } @else {
        <section class="card"><app-load-state [state]="state()" [emptyText]="'salary.empty' | t" (retry)="load()"/></section>
      }

      @if ((funds().length || (data()?.tfrToFund ?? 0) > 0) && data()?.months?.length) {
        <section class="card" aria-labelledby="salary-pension">
          <h2 id="salary-pension">{{ 'salary.pension' | t }}</h2>
          @if ((data()?.tfrToFund ?? 0) > 0) {
            <p class="tfr">{{ 'salary.tfr.total' | t: {total: x.whole(data()!.tfrToFund), year: x.whole(tfrLastYear())} }}</p>
          }
          @if (funds().length) {<p class="small">{{ 'salary.pension.text' | t }}</p>}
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
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: 12px; }
    .tile { display: grid; gap: 4px; align-content: start; padding: 12px 14px; border-radius: 10px; background: var(--surface);
      border: 1px solid var(--line); min-width: 0; }
    .tile .label { color: var(--muted); font-size: .84rem; }
    .tile strong { font-size: 1.35rem; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
    .tile .note { color: var(--muted); font-size: .84rem; overflow-wrap: anywhere; }
    .tile .check { display: flex; gap: 6px; align-items: flex-start; }
    .tile .check app-icon { color: var(--good); flex: none; }
    .tile .check.bad app-icon { color: var(--bad); }
    .small { margin: 4px 0 0; color: var(--muted); font-size: .9rem; overflow-wrap: anywhere; }
    .up { color: var(--good); }
    .down { color: var(--bad); }
    .flat { color: var(--muted); }
    .d { font-size: .84rem; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .overall { margin: 8px 0 0; font-weight: 600; overflow-wrap: anywhere; }
    .raises { display: grid; min-width: 0; margin-top: 4px; }
    .raises > li { display: grid; gap: 2px; padding: 10px 0; border-top: 1px solid var(--line); min-width: 0; overflow-wrap: anywhere; }
    .raises > li:first-child { border-top: 0; }
    .raises > li.start { color: var(--muted); }
    .tfr { margin: 4px 0 0; }
    .more { justify-self: start; margin-top: 8px; }
    ul { list-style: none; margin: 0; padding: 0; }
    .months, .funds, .tfr-years, .checks { display: grid; gap: 8px; min-width: 0; }
    .funds > li, .tfr-years > li { display: grid; gap: 4px; padding: 8px 0; border-top: 1px solid var(--line); min-width: 0; }
    .funds > li:first-child, .tfr-years > li:first-child { border-top: 0; }
    .checks li { display: flex; gap: 6px; align-items: flex-start; overflow-wrap: anywhere; min-width: 0; }
    .checks li app-icon { color: var(--good); }
    .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
    .bank { display: flex; gap: 6px; align-items: flex-start; overflow-wrap: anywhere; min-width: 0; }
    .bank app-icon { color: var(--good); }
    .bad, .bad app-icon, .bank.bad app-icon { color: var(--bad); }
    details { border-top: 1px solid var(--line); padding: 6px 0; min-width: 0; }
    summary { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; cursor: pointer; min-height: 44px;
      list-style: none; position: relative; padding-right: 28px; }
    summary::-webkit-details-marker { display: none; }
    summary .chev { position: absolute; right: 0; top: 12px; color: var(--muted); transition: transform .15s; }
    details[open] summary .chev { transform: rotate(90deg); }
    summary .what { flex: 1 1 140px; }
    summary .net { font-weight: 700; font-variant-numeric: tabular-nums; }
    summary .bank { flex: 1 1 100%; color: var(--muted); font-size: .85rem; }
    dl.facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr)); gap: 6px 16px;
      margin: 10px 0 0; padding-top: 8px; border-top: 1px dashed var(--line); font-size: .9rem; }
    dl div { display: flex; justify-content: space-between; gap: 8px; min-width: 0; }
    dt { color: var(--muted); }
    dd { margin: 0; font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
    dd.text { white-space: normal; overflow-wrap: anywhere; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
    .alert { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; color: var(--bad); font-weight: 600; }
    .status { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--good); font-weight: 600; }
    .status:empty { display: none; }
    .funds p { margin: 4px 0 0; }
    .verdict { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0; font-weight: 600; color: var(--good); }
    .verdict app-icon { color: inherit; }
    .verdict.bad { color: var(--bad); }
    h3 { margin: 12px 0 4px; font-size: 1rem; }
    .checks li.why app-icon { color: var(--muted); }
    .tfr-months { margin-top: 8px; }
    .tfr-months .checks { margin-top: 8px; }
    .card > .btn.primary, .funds .btn.primary { justify-self: start; margin-top: 8px; }
    .btn { min-height: 44px; }
  `]
})
export class SalaryPageComponent implements OnInit {
  readonly i18n = inject(I18nService);
  readonly x = new SalaryText(this.i18n);
  readonly Math = Math;
  private service = inject(SalaryService);
  private pensions = inject(PensionService);
  readonly state = signal<LoadState>('loading');
  readonly data = signal<SalaryOverview | null>(null);
  readonly funds = signal<PensionFund[]>([]);
  readonly pension = signal<PensionEstimate | null>(null);
  readonly pensionBusy = signal(false);
  readonly pensionError = signal('');
  readonly pensionStatus = signal('');

  readonly tfrYearsNewest = computed(() => [...(this.data()?.tfrCheck?.years ?? [])].reverse());
  readonly tfrMonthsNewest = computed(() => [...(this.data()?.tfrCheck?.months ?? [])].reverse());
  /** what the statements do not explain: months missing or different at the fund, fund rows no payslip matches */
  readonly tfrIssues = computed(() => {
    const t = this.data()?.tfrCheck;
    if (!t) {
      return [];
    }
    const months = t.months.filter(m => m.status === 'MISSING' || m.status === 'AMOUNT_DIFFERENT')
      .map(m => this.tfrMonthText(m));
    const rows = t.unmatched.map(u => this.i18n.t(u.status === 'NO_PAYSLIP' ? 'salary.tfr.row.noPayslip' : 'salary.tfr.row.notMatched',
      {day: this.i18n.date(u.day), amount: this.money(u.amount)}));
    return [...months, ...rows];
  });
  readonly monthsNewest = computed(() => [...(this.data()?.months ?? [])].reverse());
  /** the newest twelve payslips, all of them on request */
  readonly allMonths = signal(false);
  readonly monthsShown = computed(() => {
    const all = this.monthsNewest();
    if (this.allMonths() || all.length <= 12) {
      return all;
    }
    // a December stays with its thirteenth month
    let n = 12;
    while (n < all.length && this.period(all[n]) === this.period(all[n - 1])) {
      n++;
    }
    return all.slice(0, n);
  });
  readonly latest = computed(() => regularMonths(this.data()?.months ?? []).at(-1) ?? null);
  readonly rolling = computed(() => rolling(this.data()?.months ?? []));
  readonly raises = computed(() => raises(this.data()?.months ?? []));
  readonly checks = computed(() => {
    const d = this.data();
    return d && d.months.length ? checkCounts(d) : null;
  });
  /** the TFR the payslips of the last twelve months paid into the fund */
  readonly tfrLastYear = computed(() => {
    const r = this.rolling();
    return r ? (this.data()?.months ?? []).filter(m => period(m) >= r.last.from && period(m) <= r.last.to)
      .reduce((s, m) => s + m.tfrToFund, 0) : 0;
  });

  /**
   * net and gross of each month's own payslip; a thirteenth month is a mark of its own on its month, so December does
   * not look like a raise
   */
  readonly chart = computed(() => {
    const months = this.data()?.months ?? [];
    const labels = [...new Set(months.map(m => period(m)))].sort();
    const own = new Map(months.filter(m => !m.thirteenth).map(m => [period(m), m]));
    const thirteenth = new Map<string, number>();
    months.filter(m => m.thirteenth).forEach(m => thirteenth.set(period(m), (thirteenth.get(period(m)) ?? 0) + m.net));
    const series: ChartSeries[] = [
      {name: this.i18n.t('salary.net'), values: labels.map(k => own.get(k)?.net ?? null)},
      {name: this.i18n.t('salary.gross'), values: labels.map(k => own.get(k)?.gross ?? null)}
    ];
    if (thirteenth.size) {
      series.push({name: this.i18n.t('salary.chart.thirteenth'), values: labels.map(k => thirteenth.get(k) ?? null),
        marks: true, color: 2});
    }
    const nets = labels.map(k => own.get(k)?.net).filter((v): v is number => v !== undefined);
    const aria = labels.length > 1 && nets.length ? this.i18n.t('salary.chart.aria', {from: this.i18n.month(labels[0]),
      to: this.i18n.month(labels[labels.length - 1]), first: this.x.whole(nets[0]), last: this.x.whole(nets[nets.length - 1])})
      : this.i18n.t('salary.chart');
    return {labels, series, thirteenth: thirteenth.size > 0, aria};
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
    return period(m);
  }










  monthList(periods: string[]): string {
    return periods.map(p => this.i18n.month(p)).join(', ');
  }

  /** "Gross 2,588 €: monthly pay 2,403 € and 185 € of extras" */
  grossText(m: SalaryMonth): string {
    const extra = extras(m);
    return extra >= 0.5 ? this.i18n.t('salary.lastNet.extras', {gross: this.x.whole(m.gross), pay: this.x.whole(m.basePay),
      extras: this.x.whole(extra)}) : this.i18n.t('salary.lastNet.gross', {gross: this.x.whole(m.gross)});
  }

  /** the thirteenth month paid in the same month as `m` */
  thirteenthOf(m: SalaryMonth): SalaryMonth | null {
    return this.data()?.months.find(t => t.thirteenth && t.year === m.year && t.month === m.month) ?? null;
  }

  bankShort(m: SalaryMonth): string {
    if (!m.bank) {
      return this.i18n.t('salary.lastNet.noBank');
    }
    return this.bankBad(m) ? this.i18n.t('salary.lastNet.bankDiff', {day: this.i18n.date(m.bank.day),
      diff: this.signed(m.bank.difference)}) : this.i18n.t('salary.lastNet.bank', {day: this.i18n.date(m.bank.day)});
  }

  avgText(w: SalaryWindow): string {
    const from = this.x.monthYear(w.from);
    const to = this.x.monthYear(w.to);
    return w.thirteenthNet > 0 ? this.i18n.t('salary.avg.note', {from, to, regular: this.x.whole(w.regularNetPerMonth),
      thirteenth: this.x.whole(w.thirteenthPerMonth), count: w.months}) : this.i18n.t('salary.avg.noteNo13', {from, to});
  }

  toLook(c: SalaryChecks): number {
    const tfr = this.data()?.tfrCheck;
    return c.bankTotal - c.bankFound + c.cuTotal - c.cuOk + c.cuMissing.length + (tfr && !this.zero(tfr.unexplained) ? 1 : 0);
  }

  /**
   * where the rest of a raise went, in a month with no extras: income tax and contributions; when little or nothing of
   * it reaches the net, said with the figures
   */
  whereText(c: PayChange): string {
    const parts = this.i18n.t('salary.raises.where', {tax: this.x.signedWhole(c.incomeTax ?? 0),
      social: this.x.signedWhole(c.social ?? 0)});
    if (c.net === null || c.pay <= 0) {
      return parts;
    }
    const ded = (c.incomeTax ?? 0) + (c.social ?? 0);
    if (c.net < 0) {
      return parts + ' ' + this.i18n.t('salary.raises.lost', {ded: this.x.whole(ded), pay: this.x.whole(c.pay),
        net: this.x.signedWhole(c.net)});
    }
    if (c.net < c.pay / 2) {
      return parts + ' ' + this.i18n.t('salary.raises.absorbed', {ded: this.x.whole(ded), pay: this.x.whole(c.pay),
        kept: this.x.whole(c.net)});
    }
    return parts;
  }




  money(value: number): string {
    return this.i18n.money(value, 'EUR');
  }

  /** a payslip as a sum: + gross, − what was withheld, = net; the TFR apart */
  breakdownOf(m: SalaryMonth): PayBreakdown {
    return payBreakdown(m);
  }

  maybe(value: number | null): string {
    return value === null ? '-' : this.money(value);
  }

  signed(value: number): string {
    return this.i18n.signedMoney(value, 'EUR');
  }

  zero(value: number): boolean {
    return Math.abs(value) < 0.005;
  }

  /** the reasons of a year's difference that are not zero; what is left unexplained always last */
  reasons(y: TfrYear): {key: MessageKey; amount: string}[] {
    const out: {key: MessageKey; amount: string}[] = [];
    const add = (key: MessageKey, value: number) => {
      if (!this.zero(value)) {
        out.push({key, amount: this.money(value)});
      }
    };
    add('salary.tfr.year.toLater', y.toLaterYears);
    add('salary.tfr.year.fromEarlier', y.fromEarlierYears);
    add('salary.tfr.year.notCovered', y.notCovered);
    add('salary.tfr.year.noPayslip', y.noPayslip);
    add('salary.tfr.year.pending', y.pending);
    if (!this.zero(y.unexplained)) {
      out.push({key: 'salary.tfr.year.unexplained', amount: this.signed(y.unexplained)});
    }
    return out;
  }

  tfrMonthText(m: TfrMonth): string {
    const month = this.i18n.month(m.month);
    const payslips = this.money(m.payslips);
    switch (m.status) {
      case 'RECEIVED':
      case 'RECEIVED_TOGETHER':
        return this.i18n.t(m.status === 'RECEIVED' ? 'salary.tfr.month.received' : 'salary.tfr.month.together',
          {month, payslips, day: this.i18n.date(m.fundDay), fund: this.maybe(m.fund), lag: m.lag ?? 0});
      case 'AMOUNT_DIFFERENT':
        return this.i18n.t('salary.tfr.month.different', {month, payslips, day: this.i18n.date(m.fundDay),
          fund: this.maybe(m.fund), diff: this.signed(m.difference ?? 0)});
      case 'NOT_COVERED':
        return this.i18n.t('salary.tfr.month.notCovered', {month, payslips});
      default:
        return this.i18n.t('salary.tfr.month.missing', {month, payslips});
    }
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
