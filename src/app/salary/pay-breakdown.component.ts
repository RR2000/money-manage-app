import {Component, computed, inject, input} from '@angular/core';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {PayBreakdown} from './salary-figures';
import {SalaryText} from './salary-text';

interface Row {
  key: string;
  label: string;
  /** '+' earnings, '−' deductions, '=' the net; '' a part of a line above, or a figure that is not in the sum */
  sign: '+' | '−' | '=' | '';
  /** the amount without its sign (the sign is written apart); null: not on the payslip */
  amount: number | null;
  kind: 'plus' | 'minus' | 'total' | 'of' | 'out';
  /** the same figure before, for a change (only the yearly figures) */
  before: number | null;
  good: boolean;
}

/**
 * A payslip, or the sum of the payslips of a year, as a sum: what you earned (+), what was withheld (−), equal to the
 * net. A sign on every amount, in words too (the group titles say + and −), the colour only helps. What is set aside
 * for you but not paid (the TFR) apart, under the net, out of the sum.
 */
@Component({
  selector: 'app-pay-breakdown',
  imports: [TPipe],
  template: `
    <dl class="pb">
      @for (r of rows(); track r.key) {
        @if (r.key === 'deductions' || r.key === 'earnings' || r.key === 'outside') {
          <div class="grp" [class.out]="r.key === 'outside'"><dt>{{ r.label }}</dt><dd></dd></div>
          @if (r.key === 'outside') {
            <div class="how"><dt>{{ 'salary.pb.outside.how' | t }}</dt><dd></dd></div>
          }
        } @else if (r.kind === 'of') {
          <div class="of"><dt>{{ r.label }} ({{ amount(r.amount ?? 0) }})</dt><dd></dd></div>
        } @else {
          <div [class]="r.kind">
            <dt>{{ r.label }}</dt>
            <dd><span class="sg" aria-hidden="true">{{ r.sign }}</span><span class="sr">{{ spoken(r) }}</span>{{ r.amount === null ? '-' : amount(r.amount) }}
              @if (r.before !== null && r.amount !== null) {
                <span [class]="x.tone(r.amount - r.before, r.good)"><span aria-hidden="true">{{ x.arrow(r.amount - r.before) }} </span>{{ x.changeText(r.amount, r.before) }}</span>
              }</dd>
          </div>
        }
      }
    </dl>`,
  styles: [`
    :host { display: block; min-width: 0; }
    .pb { display: grid; gap: 2px; margin: 8px 0 0; max-width: 560px; }
    .pb > div { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; align-items: baseline;
      padding: 3px 0; min-width: 0; }
    dt { min-width: 0; overflow-wrap: anywhere; }
    dd { margin: 0; display: grid; grid-template-columns: 1.2em minmax(6.6em, auto); justify-content: end;
      text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    dd > .d { grid-column: 1 / -1; font-size: .8rem; font-weight: 600; }
    dd:empty { display: none; }
    .grp { margin-top: 8px; }
    .grp:first-child { margin-top: 0; }
    .grp dt { font-size: .78rem; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); }
    .sg { text-align: left; font-weight: 700; }
    .plus .sg, .plus dd { color: var(--good); }
    .minus .sg, .minus dd { color: var(--bad); }
    .of dt { padding-left: 14px; color: var(--muted); font-size: .88rem; }
    .total { margin-top: 4px; padding-top: 6px !important; border-top: 2px solid var(--fg); font-weight: 700; }
    .out dt, .how dt { color: var(--muted); }
    .how dt { font-size: .82rem; }
    .flat { color: var(--muted); }
    .up { color: var(--good); }
    .down { color: var(--bad); }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `]
})
export class PayBreakdownComponent {
  readonly i18n = inject(I18nService);
  readonly x = new SalaryText(this.i18n);
  readonly breakdown = input.required<PayBreakdown>();
  /** the same figures of the year before: each line says its change */
  readonly before = input<PayBreakdown | null>(null);
  /** cents (a month) or whole euros (a year) */
  readonly cents = input(true);
  /** the running year: "so far" */
  readonly soFar = input(false);

  readonly rows = computed<Row[]>(() => {
    this.i18n.lang();
    const b = this.breakdown();
    const p = this.before();
    const t = (k: Parameters<I18nService['t']>[0]) => this.i18n.t(k);
    const rows: Row[] = [
      {key: 'earnings', label: t('salary.pb.earnings'), sign: '', amount: null, kind: 'of', before: null, good: false},
      {key: 'gross', label: t(this.soFar() ? 'salary.fig.grossSoFar' : 'salary.gross'), sign: '+', amount: b.gross,
        kind: 'plus', before: p?.gross ?? null, good: true},
      // a part that is the whole gross (the thirteenth month on its own payslip) says nothing
      ...b.ofWhich.filter(o => Math.abs(o.amount - b.gross) >= 0.005).map(o => ({key: 'of-' + o.key, label: this.i18n.t('salary.pb.ofWhich',
        {what: t(o.key === 'thirteenth' ? 'salary.thirteenth' : o.key === 'overtime' ? 'salary.overtime' : 'salary.bonus')
          .toLocaleLowerCase(this.i18n.locale())}), sign: '' as const, amount: o.amount, kind: 'of' as const, before: null,
        good: false})),
      {key: 'deductions', label: t('salary.pb.deductions'), sign: '', amount: null, kind: 'of', before: null, good: false},
      ...b.deductions.map(d => ({key: d.key, label: t(d.key === 'incomeTax' ? 'salary.incomeTax'
        : d.key === 'social' ? 'salary.social' : d.key === 'localTax' ? 'salary.localTax' : 'salary.pb.otherDeductions'),
        sign: d.amount === null ? '' as const : '−' as const, amount: d.amount, kind: 'minus' as const,
        before: d.key === 'incomeTax' || d.key === 'social' ? (p?.deductions.find(x => x.key === d.key)?.amount ?? null) : null,
        good: false}))
    ];
    if (b.adjustment !== 0) {
      rows.push({key: 'adjustment', label: t('salary.pb.adjustment'), sign: b.adjustment > 0 ? '+' : '−',
        amount: Math.abs(b.adjustment), kind: b.adjustment > 0 ? 'plus' : 'minus', before: null, good: false});
    }
    rows.push({key: 'net', label: t(this.soFar() ? 'salary.fig.netSoFar' : 'salary.pb.net'), sign: '=', amount: b.net,
      kind: 'total', before: p?.net ?? null, good: true});
    if (b.outside.length) {
      rows.push({key: 'outside', label: t('salary.pb.outside'), sign: '', amount: null, kind: 'out', before: null, good: false});
      for (const o of b.outside) {
        rows.push({key: o.key, label: t(o.key === 'tfrToFund' ? 'salary.tfrToFund' : 'salary.tfrToTreasury'), sign: '',
          amount: o.amount, kind: 'out', before: o.key === 'tfrToFund' ? (p?.outside.find(x => x.key === o.key)?.amount ?? null)
            : null, good: false});
      }
    }
    return rows;
  });

  amount(value: number): string {
    return this.i18n.money(value, 'EUR', this.cents() ? 2 : 0);
  }

  /** the sign for a screen reader: "plus", "minus", "equals" */
  spoken(r: Row): string {
    return r.sign === '+' ? this.i18n.t('salary.pb.plus') + ' ' : r.sign === '−' ? this.i18n.t('salary.pb.minus') + ' '
      : r.sign === '=' ? this.i18n.t('salary.pb.equals') + ' ' : '';
  }
}
