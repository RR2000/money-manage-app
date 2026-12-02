import {Component, inject, OnInit, output, signal} from '@angular/core';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {LoadState, LoadStateComponent} from '../ui/load-state.component';
import {IconComponent} from '../ui/icon.component';
import {TAX_REGIMES, TaxesService, TaxRegime, TaxRegimeView} from './taxes.service';

/**
 * The taxes on realised gains, on the assets page: the regime of every source of sales (the broker, each crypto
 * exchange or wallet) and the rules. Declarative: the user pays with the tax return, the liability is created;
 * administered: the broker withholds, nothing is owed. A change saves at once and asks the page to read again.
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
  `
})
export class TaxRegimesComponent implements OnInit {
  private readonly i18n = inject(I18nService);
  private readonly service = inject(TaxesService);
  /** a regime changed: the liabilities and the totals are not the same any more */
  readonly changed = output<void>();
  readonly regimeChoices = TAX_REGIMES;

  readonly regimes = signal<TaxRegimeView[]>([]);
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

  categoryLabel(r: TaxRegimeView): string {
    return this.i18n.t(('taxes.category.' + r.category) as MessageKey);
  }

  regimeLabel(g: TaxRegime): string {
    return this.i18n.t(('taxes.regime.' + g) as MessageKey);
  }
}
