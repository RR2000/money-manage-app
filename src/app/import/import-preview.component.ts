import {ChangeDetectionStrategy, Component, computed, inject, input, output} from '@angular/core';
import {RouterLink} from '@angular/router';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {IconComponent} from '../ui/icon.component';
import {ImportKind} from './import-kinds';
import {mergesOf, outlookOf} from './import-outlook';
import {
  BankPreview, BrokerCheck, HypeResult, IntesaDoubt, IntesaQuarter, IntesaResult, MergeResult, PensionStatementsImport,
  PricesPreview
} from './import-types';
import {Reconciliation} from '../investments/degiro-review.component';
import {CryptoImportResult} from '../crypto/crypto.service';
import {SalaryImport} from '../salary/salary.service';

/**
 * What the dry run of one row says, before anything is written: first what will happen (new, already there, to look
 * at by hand), then the checks of its kind (the Hype opening balance, the Intesa quarters, the span of the new rows,
 * the Degiro lookalikes, the payslips one by one), and the rows that will not be added, with the way to their account.
 */
@Component({
  selector: 'app-import-preview',
  imports: [TPipe, IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (family()) {
      @case ('portfolio') {
        @if (portfolio(); as u) {
          @if (u.mismatches) {
            <p class="bad"><app-icon name="warn"/><span>{{ (u.mismatches === 1 ? 'import.portfolio.bad.one' : 'import.portfolio.bad') | t: {count: u.mismatches} }}</span></p>
          } @else {
            <p class="good"><app-icon name="ok"/><span>{{ 'import.portfolio.ok' | t: {ok: u.rows.length, count: u.rows.length} }}</span></p>
          }
          @if (u.rows.length) {
            <details>
              <summary>{{ 'import.portfolio.details' | t }}</summary>
              <ul class="rows">
                @for (r of u.rows; track r.isin) {
                  <li [class.off]="r.difference !== 0">
                    <span>@if (r.difference !== 0) {<app-icon name="warn"/>}{{ r.name || r.isin }} <span class="muted">{{ r.isin }}</span></span>
                    <span>{{ 'import.portfolio.row' | t: {file: i18n.number(r.broker ?? 0, 0, 4),
                      here: i18n.number(r.money, 0, 4)} }}</span>
                  </li>
                }
              </ul>
            </details>
          }
        }
      }
      @default {
        <p class="lead">{{ lead() }}</p>
        @switch (family()) {
          @case ('revolut') {
            @if (merge(); as m) {
              @if (productNames().length > 1) {
                <div class="field">
                  <label [for]="id() + '-product'">{{ 'merge.field.product' | t }}</label>
                  <select [id]="id() + '-product'" [value]="m.product" (change)="product.emit($any($event.target).value)">
                    @for (p of productNames(); track p) {<option [value]="p" [selected]="p === m.product">{{ p }} ({{ m.products[p] }})</option>}
                  </select>
                </div>
              }
              @if (m.fresh && m.firstFresh) {
                <p class="small">{{ 'import.preview.freshSpan' | t: {from: i18n.date(m.firstFresh), to: i18n.date(m.lastFresh!),
                  in: i18n.money(m.freshIn, 'EUR'), out: i18n.money(m.freshOut, 'EUR')} }}</p>
              }
              @if (skipped(m); as s) {<p class="small">{{ 'merge.skipped' | t: {list: s} }}</p>}
              @if (m.estimateFrom) {
                <p class="small">{{ 'merge.estimate.will' | t: {account: m.account, from: i18n.date(m.estimateFrom)} }}</p>
              }
            }
          }
          @case ('hype') {
            @if (hype(); as r) {
              <ul class="files">
                @for (f of r.files; track $index) {
                  <li [class.bad]="!f.ok && f.error !== 'OVERLAPS'" [class.skip]="f.error === 'OVERLAPS'">
                    <app-icon [name]="f.ok ? 'ok' : f.error === 'OVERLAPS' ? 'info' : 'warn'"/>
                    <span>
                      @if (f.from && f.to && f.format === 'MOVEMENTS') {
                        {{ 'hype.fileList' | t: {from: i18n.date(f.from), to: i18n.date(f.to), count: f.movements,
                          in: money(f.totalIn), out: money(f.totalOut)} }}
                      } @else if (f.from && f.to) {
                        {{ 'hype.file' | t: {from: i18n.date(f.from), to: i18n.date(f.to), count: f.movements,
                          opening: money(f.opening), closing: money(f.closing)} }}
                      } @else {
                        {{ f.file }}
                      }
                      @if (!f.ok) { · {{ hypeError(f.error) | t }}}
                      @if (f.from && f.to) {<span class="name">{{ f.file }}</span>}
                    </span>
                  </li>
                }
              </ul>
              @if (merge(); as m) {
                @if (m.fresh && m.firstFresh) {
                  <p class="small">{{ 'import.preview.freshSpan' | t: {from: i18n.date(m.firstFresh), to: i18n.date(m.lastFresh!),
                    in: i18n.money(m.freshIn, 'EUR'), out: i18n.money(m.freshOut, 'EUR')} }}</p>
                }
              } @else {
                <p class="small">{{ 'hype.nothing' | t }}</p>
              }
              @if (r.opening; as o) {
                @if (o.matches) {
                  <p class="good"><app-icon name="ok"/><span>{{ 'import.hype.opening.ok' | t: {balance: i18n.money(o.accountOpening, 'EUR')} }}</span></p>
                } @else {
                  <p class="bad"><app-icon name="warn"/><span>{{ 'import.hype.opening.bad' | t: {file: i18n.money(o.fromFiles, 'EUR'),
                    account: i18n.money(o.accountOpening, 'EUR')} }}</span></p>
                }
              }
            }
          }
          @case ('intesa') {
            @if (intesa(); as r) {
              <p class="small">{{ 'intesa.summary' | t: {ok: r.quartersOk, count: r.quarters.length} }}</p>
              <ul class="quarters">
                @for (q of r.quarters; track $index) {
                  <li [class.bad]="!q.ok">
                    <p class="head"><app-icon [name]="q.ok ? 'ok' : 'warn'"/>
                      <span><strong>{{ q.quarter ?? q.file }}</strong> {{ (q.ok ? 'intesa.ok' : 'intesa.notOk') | t }}@if (q.kind) {<span class="muted"> · {{ code('intesa.kind.', q.kind) | t }}</span>}</span>
                    </p>
                    @for (s of q.sections; track s.part) {
                      @if (s.part === 'ACCOUNT' || s.movements || !q.ok) {
                        <p class="small">{{ (s.part === 'ACCOUNT' ? 'intesa.section.account' : 'intesa.section.salvadanaio') | t:
                          {count: s.movements, opening: money(s.opening), closing: money(s.closing)} }}
                          @if (!s.closingPrinted) {<span>{{ 'intesa.computed' | t }}</span>}</p>
                      }
                    }
                    @if (q.problems.length) {<p class="small problems">{{ problems(q) }}</p>}
                    @if (doubts(q); as d) {
                      @if (d.length) {
                        <details>
                          <summary>{{ 'intesa.doubtful' | t: {count: d.length} }}</summary>
                          <ul class="rows">
                            @for (x of d; track $index) {
                              <li><span>{{ x.day ? i18n.date(x.day) : '-' }} · {{ x.description || '-' }}</span>
                                <span>{{ code('intesa.reason.', x.reason) | t }} ({{ 'intesa.page' | t: {page: x.page + 1} }})</span></li>
                            }
                          </ul>
                        </details>
                      }
                    }
                  </li>
                }
              </ul>
              @if (merges().length > 1) {
                @for (m of merges(); track m.account) {
                  <p class="small">{{ 'intesa.counts' | t: {account: m.account, matched: m.matched, fresh: m.fresh, ambiguous: m.ambiguous} }}</p>
                }
              }
              @if (!merges().length) {<p class="small">{{ 'intesa.nothing' | t }}</p>}
            }
          }
          @case ('degiro') {
            @if (broker(); as c) {
              @if (c.fileFrom && c.thereFrom) {
                <p class="small">{{ 'import.brokerCheck.days' | t: {fileFrom: i18n.date(c.fileFrom), fileTo: i18n.date(c.fileTo!),
                  thereFrom: i18n.date(c.thereFrom), thereTo: i18n.date(c.thereTo!)} }}</p>
              }
              @if (c.lookalikes.length) {
                <p class="bad"><app-icon name="warn"/><span>{{ 'import.brokerCheck.lookalikes' | t: {count: c.lookalikes.length} }}</span></p>
                <ul class="rows">
                  @for (l of c.lookalikes; track $index) {
                    <li><span>{{ i18n.date(l.fresh.datetime.substring(0, 10)) }} · {{ l.fresh.description }} · {{ l.fresh.quantity }}
                      @ {{ l.fresh.price }}</span><span class="muted">{{ 'import.brokerCheck.there' | t: {price: l.there.price} }}</span></li>
                  }
                </ul>
              }
              @if (c.conversions.length) {
                <p class="small">{{ 'import.brokerCheck.conversions' | t: {count: c.conversions.length} }}</p>
              }
            }
          }
          @case ('bank') {
            @if (bank(); as b) {
              @if (b.firstDay && b.lastDay) {
                <p class="small">{{ 'import.preview.bankDays' | t: {rows: b.rows, from: i18n.date(b.firstDay), to: i18n.date(b.lastDay)} }}</p>
              }
            }
          }
          @case ('crypto') {
            @if (crypto(); as c) {
              @if (c.fresh && c.firstFresh && c.lastFresh) {
                <p class="small">{{ 'import.preview.span' | t: {from: i18n.date(c.firstFresh), to: i18n.date(c.lastFresh)} }}</p>
              }
              @if (cryptoKinds(c); as k) {<p class="small">{{ k }}</p>}
            }
          }
          @case ('salary') {
            @if (salary(); as r) {
              <ul class="files">
                @for (f of r.files; track $index) {
                  <li [class.bad]="f.status !== 'NEW' && f.status !== 'THERE'">
                    <app-icon [name]="f.status === 'NEW' || f.status === 'THERE' ? 'ok' : 'warn'"/>
                    <span>{{ salaryFile(f.name, f.kind, f.period) }} · {{ salaryStatus(f.status) | t }}
                      @if (f.net !== null) { · {{ 'salary.import.net' | t: {net: i18n.money(f.net, 'EUR')} }}}
                      @if (f.period) {<span class="name">{{ f.name }}</span>}</span>
                  </li>
                }
              </ul>
            }
          }
          @case ('pension') {
            @if (pension(); as r) {
              @if (r.fund) {
                <p class="small">{{ (r.newFund ? 'import.preview.pension.newFund' : 'import.preview.pension.fund') | t: {fund: r.fund} }}</p>
              }
              <ul class="files">
                @for (f of r.files; track $index) {
                  <li [class.bad]="f.status !== 'NEW' && f.status !== 'THERE'">
                    <app-icon [name]="f.status === 'NEW' || f.status === 'THERE' ? 'ok' : 'warn'"/>
                    <span>{{ f.year !== null ? ('import.preview.pension.year' | t: {year: f.year}) : f.name }} · {{ pensionStatus(f.status) | t }}
                      @if (f.value !== null && f.day) { · {{ 'import.preview.pension.value' | t: {value: i18n.money(f.value, 'EUR'), day: i18n.date(f.day)} }}}
                      @if (f.movementsAdded) { · {{ (f.movementsAdded === 1 ? 'import.preview.pension.ops.one' : 'import.preview.pension.ops') | t: {count: f.movementsAdded} }}}
                      @if (f.year !== null) {<span class="name">{{ f.name }}</span>}</span>
                  </li>
                }
              </ul>
            }
          }
          @case ('prices') {
            @if (prices(); as p) {
              @if (p.from && p.to) {
                <p class="small">{{ 'import.preview.prices' | t: {rows: p.rows, from: i18n.date(p.from), to: i18n.date(p.to)} }}</p>
              }
              @if (p.replaced) {<p class="small">{{ 'import.preview.replaced' | t: {count: p.replaced} }}</p>}
            }
          }
        }
        @for (m of lookMerges(); track m.account) {
          <details class="look">
            <summary>{{ 'import.look.title' | t: {count: m.ambiguous} }}</summary>
            @if (family() === 'hype') {<p class="small">{{ 'hype.ambiguous' | t }}</p>}
            <ul class="rows">
              @for (x of m.ambiguousRows; track $index) {
                <li><span>{{ i18n.date(x.day) }} · {{ x.description }}</span><span>{{ i18n.money(x.amount, x.currency) }}</span></li>
              }
            </ul>
            <p class="small"><a [routerLink]="pageLink(m.account)">{{ 'import.look.open' | t: {account: m.account} }}</a></p>
          </details>
        }
      }
    }`,
  styles: [`
    :host { display: grid; gap: 6px; min-width: 0; }
    p { margin: 0; overflow-wrap: anywhere; }
    .lead { font-weight: 700; }
    .small { color: var(--muted); font-size: .88rem; }
    .muted { color: var(--muted); font-weight: 400; }
    .good, .bad { display: flex; gap: 6px; align-items: flex-start; font-weight: 600; --icon-size: 16px; }
    .good { color: var(--good); }
    .bad, .problems { color: var(--bad); }
    .good app-icon, .bad app-icon { margin-top: 2px; }
    .field { display: grid; gap: 4px; min-width: 0; max-width: 28rem; }
    label { font-size: .84rem; font-weight: 600; }
    select { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; font-size: 1rem; border-radius: 8px; }
    ul { list-style: none; margin: 0; padding: 0; }
    .files, .quarters { display: grid; gap: 4px; }
    .files li, .head { display: flex; gap: 6px; align-items: flex-start; overflow-wrap: anywhere; min-width: 0;
      --icon-size: 16px; }
    .files li app-icon, .head app-icon { color: var(--good); margin-top: 2px; }
    .files li.bad, .files li.bad app-icon, .quarters li.bad .head app-icon { color: var(--bad); }
    .files li.skip, .files li.skip app-icon { color: var(--muted); }
    .quarters > li { padding: 4px 0; border-bottom: 1px solid var(--line); min-width: 0; }
    .name { display: block; color: var(--muted); font-size: .84rem; }
    .rows { margin: 4px 0 0; font-size: .85rem; }
    .rows li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 12px; padding: 4px 0;
      border-bottom: 1px solid var(--line); overflow-wrap: anywhere; min-width: 0; --icon-size: 14px; }
    .rows li.off { font-weight: 600; }
    .rows li app-icon { color: var(--bad); margin-right: 4px; vertical-align: -2px; }
    details { min-width: 0; }
    summary { cursor: pointer; min-height: 44px; display: flex; gap: 6px; align-items: center; font-size: .9rem;
      font-weight: 600; list-style: none; color: var(--accent); }
    summary::-webkit-details-marker { display: none; }
    /* the sign that it opens: an arrow, turned when open */
    summary::before { content: '\\25B8'; flex: none; transition: transform .15s; }
    details[open] > summary::before { transform: rotate(90deg); }
    .look .small { margin-top: 6px; }
    .look a { display: inline-flex; align-items: center; min-height: 44px; }
  `]
})
export class ImportPreviewComponent {
  readonly i18n = inject(I18nService);
  readonly kind = input.required<ImportKind>();
  /** the answer of the dry run */
  readonly result = input.required<unknown>();
  /** a prefix for the ids of the fields */
  readonly id = input('preview');
  /** the page ids of the accounts, by name in lower case (from /detect) */
  readonly accountIds = input<Record<string, string>>({});
  /** a Revolut statement with sections: the part chosen */
  readonly product = output<string>();

  readonly family = computed(() => {
    switch (this.kind()) {
      case 'REVOLUT':
      case 'REVOLUT_SAVINGS':
        return 'revolut';
      case 'HYPE_YEARLY':
      case 'HYPE_LIST':
        return 'hype';
      case 'INTESA_PDF':
        return 'intesa';
      case 'DEGIRO_TRANSACTIONS':
        return 'degiro';
      case 'DEGIRO_PORTFOLIO':
        return 'portfolio';
      case 'REVOLUT_CRYPTO':
      case 'BINANCE':
        return 'crypto';
      case 'PAYSLIP':
      case 'TAX_CERTIFICATE':
        return 'salary';
      case 'PENSION_FUND_STATEMENT':
        return 'pension';
      case 'PRICES':
        return 'prices';
      default:
        return 'bank';
    }
  });
  readonly merges = computed(() => mergesOf(this.kind(), this.result()));
  readonly merge = computed(() => this.merges()[0] ?? null);
  /** the merges with rows that will not be added */
  readonly lookMerges = computed(() => this.merges().filter(m => m.ambiguousRows.length));
  readonly productNames = computed(() => Object.keys(this.merge()?.products ?? {}));
  readonly hype = computed(() => this.result() as HypeResult);
  readonly intesa = computed(() => this.result() as IntesaResult);
  readonly broker = computed(() => this.result() as BrokerCheck);
  readonly bank = computed(() => this.result() as BankPreview);
  readonly crypto = computed(() => this.result() as CryptoImportResult);
  readonly salary = computed(() => this.result() as SalaryImport);
  readonly pension = computed(() => this.result() as PensionStatementsImport);
  readonly prices = computed(() => this.result() as PricesPreview);
  readonly portfolio = computed(() => this.result() as Reconciliation);

  /** "94 new, 126 already there, 8 to look at by hand" */
  readonly lead = computed(() => {
    this.i18n.lang();
    const o = outlookOf(this.kind(), this.result());
    if (!o.fresh && !o.look && !o.something) {
      return this.i18n.t('import.preview.nothing');
    }
    const parts = [this.i18n.t('import.preview.fresh', {count: o.fresh}),
      this.i18n.t('import.preview.there', {count: o.there})];
    if (o.look) {
      parts.push(this.i18n.t('import.preview.look', {count: o.look}));
    }
    return parts.join(', ');
  });

  money(value: number | null): string {
    return value == null ? '-' : this.i18n.money(value, 'EUR');
  }

  /** the page of an account: by the id the server gave; an account it did not name (made by this import): the list */
  pageLink(account: string): string[] {
    const id = this.accountIds()[account.toLowerCase()];
    return id ? ['/accounts', id] : ['/accounts'];
  }

  skipped(m: MergeResult): string {
    return Object.entries(m.skipped ?? {}).map(([k, v]) => `${k}: ${v}`).join(', ');
  }

  hypeError(code: string | null): MessageKey {
    const k = `hype.error.${code}`;
    return this.i18n.has(k) ? k : 'hype.error.UNREADABLE';
  }

  /** the text of a code from the server; a code with no text yet: the generic one of its group */
  code(prefix: 'intesa.kind.' | 'intesa.reason.' | 'intesa.problem.', code: string): MessageKey {
    const k = prefix + code;
    return this.i18n.has(k) ? k : `${prefix}OTHER` as MessageKey;
  }

  problems(q: IntesaQuarter): string {
    return q.problems.map(p => this.i18n.t(this.code('intesa.problem.', p))).join('; ');
  }

  doubts(q: IntesaQuarter): IntesaDoubt[] {
    return q.sections.flatMap(s => s.doubtful);
  }

  cryptoKinds(r: CryptoImportResult): string {
    return Object.entries(r.byKind ?? {}).map(([k, v]) => {
      const key = `crypto.kind.${k}`;
      return `${this.i18n.has(key) ? this.i18n.t(key) : k} ${v}`;
    }).join(' · ');
  }

  salaryFile(name: string, kind: string | null, period: string | null): string {
    if (!period) {
      return name;
    }
    if (kind === 'CERTIFICATE') {
      return this.i18n.t('salary.import.cu', {year: period});
    }
    const month = this.i18n.month(period.substring(0, 7));
    return period.endsWith('-13') ? `${month} · ${this.i18n.t('salary.thirteenth')}` : month;
  }

  pensionStatus(status: string): MessageKey {
    const k = `import.pension.status.${status}`;
    return this.i18n.has(k) ? k : 'import.pension.status.UNREADABLE';
  }

  salaryStatus(status: string): MessageKey {
    const k = `salary.status.${status}`;
    return this.i18n.has(k) ? k : 'salary.status.UNREADABLE';
  }
}
