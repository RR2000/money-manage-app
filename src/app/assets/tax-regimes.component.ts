import {Component, inject, OnInit, output, signal} from '@angular/core';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {LoadState, LoadStateComponent} from '../ui/load-state.component';
import {IconComponent} from '../ui/icon.component';
import {CryptoOperationTotal, CryptoRuleView, TAX_REGIMES, TaxesService, TaxRegime, TaxRegimeView} from './taxes.service';

/**
 * The taxes on realised gains, on the assets page: the regime of every source of sales (the broker, each crypto
 * exchange or wallet) and the rules. Declarative: the user pays with the tax return, the liability is created;
 * administered: the broker withholds, nothing is owed. With crypto: which exchanges into stablecoins are taxable (the
 * sure cases are said in words), with a note when the choice differs from the Agenzia's reading, and the disposals of
 * the year by kind. A change saves at once and asks the page to read again.
 */
@Component({
  selector: 'app-tax-regimes',
  imports: [TPipe, LoadStateComponent, IconComponent],
  template: `
    @if (state() !== 'empty') {
      <section class="card" aria-labelledby="tax-regimes">
        <h2 id="tax-regimes">{{ 'taxes.title' | t }}</h2>
        @if (state() === 'ready') {
          <ul class="regimes">
            @for (r of regimes(); track r.source) {
              <li>
                <label [for]="'regime-' + r.source">
                  <span class="src">{{ r.source }}</span>
                  <span class="cat"><span class="sr-only">: </span>{{ categoryLabel(r) }}</span>
                </label>
                <select [id]="'regime-' + r.source" [value]="r.regime" [disabled]="saving() === r.source"
                        (change)="change(r, $any($event.target).value)">
                  @for (g of regimeChoices; track g) {
                    <option [value]="g" [selected]="g === r.regime">{{ regimeLabel(g) }}</option>
                  }
                </select>
              </li>
            }
          </ul>
          @if (error()) {
            <p class="err" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>
          }
          <p class="note"><app-icon name="info"/><span>{{ 'taxes.rules' | t }}</span></p>
          @if (cryptoRule(); as rule) {
            <fieldset class="crypto" [disabled]="savingRule()">
              <legend>{{ 'taxes.crypto.title' | t }}</legend>
              <p class="sure">{{ 'taxes.crypto.sure' | t }}</p>
              <label class="check"><input type="checkbox" name="cryptoToEmt" [checked]="rule.cryptoToEmt"
                                          (change)="setRule($any($event.target).checked, rule.cryptoToOtherStable)">
                <span>{{ 'taxes.crypto.emt' | t }}</span></label>
              <label class="check"><input type="checkbox" name="cryptoToOtherStable" [checked]="rule.cryptoToOtherStable"
                                          (change)="setRule(rule.cryptoToEmt, $any($event.target).checked)">
                <span>{{ 'taxes.crypto.other' | t }}</span></label>
              @if (rule.differsOnEmt) {
                <p class="differs"><app-icon name="warn"/><span>{{ 'taxes.crypto.differs' | t }}</span></p>
              }
            </fieldset>
            @if (operations().length) {
              <h3 class="ops-head">{{ 'taxes.crypto.year' | t: {year: year()} }}</h3>
              <ul class="ops">
                @for (o of operations(); track o.operation + o.taxable) {
                  <li>
                    <span class="op">{{ operationLabel(o) }}<span class="sr-only">: </span></span>
                    <span class="op-meta">{{ operationMeta(o) }}</span>
                  </li>
                }
              </ul>
            }
          }
        } @else {
          <app-load-state [state]="state()" (retry)="load()"/>
        }
      </section>
    }
  `,
  styles: `
    h2 { margin: 0 0 8px; }
    .regimes { list-style: none; margin: 0; padding: 0; }
    .regimes li { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; justify-content: space-between;
      padding: 10px 0; border-bottom: 1px solid var(--line); }
    .regimes li:last-child { border-bottom: 0; }
    label { display: flex; flex-direction: column; min-width: 0; }
    .src { font-weight: 700; overflow-wrap: anywhere; }
    .cat { font-size: .82rem; color: var(--muted); }
    select { max-width: 100%; }
    .note { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; font-size: .82rem; color: var(--muted);
      --icon-size: 15px; }
    .err { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--bad); font-weight: 600; }
    .crypto { margin: 14px 0 0; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; min-width: 0; }
    .crypto legend { font-weight: 700; padding: 0 4px; }
    .sure { margin: 0 0 8px; font-size: .85rem; color: var(--muted); }
    .check { display: flex; flex-direction: row; gap: 8px; align-items: flex-start; padding: 4px 0; }
    .check input { margin-top: 3px; flex: none; }
    .differs { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; font-size: .85rem; --icon-size: 15px; }
    .ops-head { margin: 14px 0 4px; font-size: .95rem; }
    .ops { list-style: none; margin: 0; padding: 0; }
    .ops li { display: flex; flex-wrap: wrap; gap: 2px 12px; justify-content: space-between; padding: 6px 0;
      border-bottom: 1px solid var(--line); }
    .ops li:last-child { border-bottom: 0; }
    .op { overflow-wrap: anywhere; min-width: 0; }
    .op-meta { font-size: .85rem; color: var(--muted); }
  `
})
export class TaxRegimesComponent implements OnInit {
  private readonly i18n = inject(I18nService);
  private readonly service = inject(TaxesService);
  /** a regime changed: the liabilities and the totals are not the same any more */
  readonly changed = output<void>();
  readonly regimeChoices = TAX_REGIMES;

  readonly regimes = signal<TaxRegimeView[]>([]);
  /** shown when there is crypto */
  readonly cryptoRule = signal<CryptoRuleView | null>(null);
  readonly operations = signal<CryptoOperationTotal[]>([]);
  readonly year = signal<number>(new Date().getFullYear());
  readonly savingRule = signal(false);
  readonly state = signal<LoadState>('loading');
  readonly saving = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.state.set('loading');
    this.service.overview().subscribe({
      next: o => {
        this.regimes.set(o.regimes ?? []);
        const crypto = (o.regimes ?? []).some(r => r.category === 'CRYPTO');
        this.cryptoRule.set(crypto ? o.cryptoRule ?? null : null);
        const year = Number(o.today.slice(0, 4));
        this.year.set(year);
        this.operations.set((o.cryptoOperations ?? []).filter(x => x.year === year));
        this.state.set(o.regimes?.length ? 'ready' : 'empty');
      },
      error: () => this.state.set('error')
    });
  }

  change(r: TaxRegimeView, regime: TaxRegime): void {
    this.saving.set(r.source);
    this.error.set(null);
    this.service.setRegime(r.source, regime).subscribe({
      next: saved => {
        this.saving.set(null);
        this.regimes.update(list => list.map(x => x.source === saved.source ? saved : x));
        this.changed.emit();
      },
      error: err => {
        this.saving.set(null);
        this.error.set(err?.status === 0 ? this.i18n.t('common.unreachable') : this.i18n.t('common.failed'));
        // the select shows the regime saved, not the one refused
        this.regimes.update(list => [...list]);
      }
    });
  }

  /** both switches saved at once; then the liabilities and the list of the year are read again */
  setRule(cryptoToEmt: boolean, cryptoToOtherStable: boolean): void {
    this.savingRule.set(true);
    this.error.set(null);
    this.service.setCryptoRule(cryptoToEmt, cryptoToOtherStable).subscribe({
      next: saved => {
        this.savingRule.set(false);
        this.cryptoRule.set(saved);
        this.changed.emit();
        this.load();
      },
      error: err => {
        this.savingRule.set(false);
        this.error.set(err?.status === 0 ? this.i18n.t('common.unreachable') : this.i18n.t('common.failed'));
        // the boxes show the rule saved, not the one refused
        this.cryptoRule.update(r => r ? {...r} : r);
      }
    });
  }

  operationLabel(o: CryptoOperationTotal): string {
    return this.i18n.t(('taxes.crypto.op.' + o.operation) as MessageKey);
  }

  /** "2 · net €50.00 · taxable" */
  operationMeta(o: CryptoOperationTotal): string {
    return this.i18n.t('taxes.crypto.opMeta', {count: o.count, net: this.i18n.signedMoney(o.net, 'EUR', 2),
      taxable: this.i18n.t(o.taxable ? 'taxes.crypto.taxable' : 'taxes.crypto.notTaxable')});
  }

  categoryLabel(r: TaxRegimeView): string {
    return this.i18n.t(('taxes.category.' + r.category) as MessageKey);
  }

  regimeLabel(g: TaxRegime): string {
    return this.i18n.t(('taxes.regime.' + g) as MessageKey);
  }
}
