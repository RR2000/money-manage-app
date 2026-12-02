import {Component, inject, OnInit, output, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {AcceptCost, CADENCE_LABELS, Cadence, CostsService, CostSuggestion} from './costs.service';
import {AccountsService, Movement} from '../accounts/accounts.service';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {IconComponent} from '../ui/icon.component';
import {apiErrorCode} from '../i18n/api-errors';

/** the cadences a cost added from one movement can have */
const CADENCES: Cadence[] = ['MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL', 'BIENNIAL', 'QUADRENNIAL'];

interface Form {
  /** the suggestion it comes from (null: from a movement) */
  from: CostSuggestion | null;
  name: string;
  pattern: string;
  /** only this account ('' every account) */
  accountId: string;
  account: string;
  /** a cost from a movement: its cadence */
  cadence: Cadence | '';
}

/**
 * On the fixed costs page: the recurring payments found in the movements (suggestions) with "Add as fixed cost"
 * (a form already filled, to change) and "Ignore" (remembered), and "Add from a movement": find one movement, choose
 * its cadence, and it becomes a fixed cost (a fixed category with a rule on its text).
 */
@Component({
  selector: 'app-cost-suggestions',
  imports: [FormsModule, TPipe, IconComponent],
  template: `
    <section class="card" aria-labelledby="sugg-title">
      <div class="card-head">
        <h2 id="sugg-title">{{ 'sugg.title' | t }}</h2>
        @if (!form() && !searching()) {
          <button type="button" class="btn" (click)="openSearch()"><app-icon name="search"/>{{ 'sugg.fromMovement' | t }}</button>
        }
      </div>
      <p class="status" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>

      @if (searching() && !form()) {
        <div class="search">
          <label for="sugg-q">{{ 'sugg.search' | t }}</label>
          <div class="row">
            <input id="sugg-q" name="q" [(ngModel)]="query" (keydown.enter)="search()" autocomplete="off"
                   [placeholder]="'sugg.search.placeholder' | t">
            <button type="button" class="btn" (click)="search()"><app-icon name="search"/>{{ 'sugg.search.go' | t }}</button>
            <button type="button" class="btn" (click)="closeSearch()">{{ 'common.cancel' | t }}</button>
          </div>
          @if (found().length) {
            <ul class="found">
              @for (m of found(); track m.id) {
                <li>
                  <span class="d">{{ m.description }}</span>
                  <span class="amt">{{ i18n.money(-m.amount, m.currency ?? 'EUR', 2) }}</span>
                  <span class="m">{{ i18n.date(m.datetime) }} · {{ m.account }}</span>
                  <button type="button" class="btn small" (click)="fromMovement(m)">
                    <app-icon name="plus"/>{{ 'sugg.use' | t }}<span class="sr-only"> {{ m.description }}</span></button>
                </li>
              }
            </ul>
          } @else if (searched()) {
            <p class="small">{{ 'sugg.search.none' | t }}</p>
          }
        </div>
      }

      @if (form(); as f) {
        <form class="form two" novalidate (ngSubmit)="accept()" (keydown.escape)="form.set(null)">
          <h3>{{ (f.from ? 'sugg.add.title' : 'sugg.fromMovement') | t }}</h3>
          <div class="field">
            <label for="sugg-name">{{ 'sugg.field.name' | t }}</label>
            <input id="sugg-name" name="name" [(ngModel)]="f.name" maxlength="60" autocomplete="off">
          </div>
          <div class="field">
            <label for="sugg-pattern">{{ 'sugg.field.pattern' | t }}</label>
            <input id="sugg-pattern" name="pattern" [(ngModel)]="f.pattern" maxlength="100" autocomplete="off"
                   spellcheck="false" aria-describedby="sugg-pattern-hint">
            <p class="hint" id="sugg-pattern-hint">{{ 'sugg.hint.pattern' | t }}</p>
          </div>
          <div class="field">
            <label class="check"><input type="checkbox" name="only" [ngModel]="!!f.accountId"
                   (ngModelChange)="f.accountId = $event ? accountIdOf(f) : ''">
              <span>{{ 'sugg.field.onlyAccount' | t: {account: f.account} }}</span></label>
          </div>
          @if (!f.from) {
            <div class="field">
              <label for="sugg-cad">{{ 'sugg.field.cadence' | t }}</label>
              <select id="sugg-cad" name="cadence" [(ngModel)]="f.cadence">
                @for (c of cadences; track c) {
                  <option [value]="c">{{ cadenceLabel(c) }}</option>
                }
              </select>
            </div>
          }
          @if (error()) {<p class="alert full" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>}
          <div class="buttons">
            <button type="submit" class="btn primary" [disabled]="busy()">{{ (busy() ? 'common.wait' : 'sugg.add') | t }}</button>
            <button type="button" class="btn" (click)="form.set(null)" [disabled]="busy()">{{ 'common.cancel' | t }}</button>
          </div>
        </form>
      }

      @if (items().length) {
        <p class="note"><app-icon name="info"/><span>{{ 'sugg.how' | t }}</span></p>
        <ul class="items">
          @for (s of items(); track s.key + s.accountId) {
            <li>
              <span class="name">{{ s.name }}</span>
              <span class="amt">≈ {{ i18n.money(s.average, s.currency, 2) }}</span>
              <span class="meta">{{ cadenceLabel(s.cadence) }} · {{ 'sugg.payments' | t: {count: s.payments} }}
                · {{ 'sugg.last' | t: {amount: i18n.money(s.last, s.currency, 2), dates: dates(s)} }} · {{ s.account }}</span>
              <span class="acts">
                <button type="button" class="btn small" (click)="add(s)">
                  <app-icon name="plus"/>{{ 'sugg.add' | t }}<span class="sr-only"> {{ s.name }}</span></button>
                <button type="button" class="btn small" (click)="ignore(s)" [disabled]="busy()">
                  <app-icon name="close"/>{{ 'sugg.ignore' | t }}<span class="sr-only"> {{ s.name }}</span></button>
              </span>
            </li>
          }
        </ul>
      } @else if (loaded()) {
        <p class="small">{{ 'sugg.none' | t }}</p>
      }
      @if (ignoredSome()) {
        <button type="button" class="btn small link" (click)="restore()">{{ 'sugg.restore' | t }}</button>
      }
    </section>`,
  styles: [`
    .status { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--good); font-weight: 600; }
    .status:empty { display: none; }
    .note { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; font-size: .82rem; color: var(--muted);
      --icon-size: 15px; }
    .small { margin: 10px 0 0; font-size: .85rem; color: var(--muted); }
    .search { display: grid; gap: 8px; margin-top: 12px; }
    .search label { font-size: .84rem; font-weight: 600; }
    .search .row { display: flex; flex-wrap: wrap; gap: 8px; }
    .search input { flex: 1 1 14rem; min-height: 44px; padding: 8px 10px; font-size: 1rem; border-radius: 8px; }
    .found, .items { list-style: none; margin: 8px 0 0; padding: 0; }
    .found li, .items li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; padding: 10px 0;
      border-bottom: 1px solid var(--line); align-items: baseline; }
    .found li:last-child, .items li:last-child { border-bottom: 0; }
    .d, .name { font-weight: 600; overflow-wrap: anywhere; min-width: 0; }
    .amt { font-weight: 700; text-align: right; white-space: nowrap; }
    .m, .meta { grid-column: 1 / -1; font-size: .8rem; color: var(--muted); }
    .found .btn, .acts { grid-column: 1 / -1; justify-self: start; }
    .acts { display: flex; flex-wrap: wrap; gap: 8px; }
    .form { display: grid; gap: 12px 16px; padding: 14px; margin-top: 12px; border-radius: 10px;
      border: 1px solid var(--accent); background: var(--surface-2); }
    .form.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .form h3 { grid-column: 1 / -1; margin: 0; font-size: 1rem; }
    .full { grid-column: 1 / -1; }
    .field { display: grid; gap: 4px; align-content: start; min-width: 0; }
    .field label { font-size: .84rem; font-weight: 600; }
    .field input:not([type=checkbox]), .field select { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px;
      font-size: 1rem; border-radius: 8px; }
    .check { display: flex; gap: 8px; align-items: center; min-height: 40px; font-weight: 500; }
    .check input { width: 20px; height: 20px; margin: 0; accent-color: var(--accent); }
    .hint { margin: 0; font-size: .78rem; color: var(--muted); }
    .alert { display: flex; gap: 6px; align-items: flex-start; margin: 0; color: var(--bad); font-weight: 600; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; grid-column: 1 / -1; }
    .link { margin-top: 8px; }
    @media (max-width: 560px) { .form.two { grid-template-columns: minmax(0, 1fr); } }
  `]
})
export class CostSuggestionsComponent implements OnInit {
  readonly i18n = inject(I18nService);
  private service = inject(CostsService);
  private accounts = inject(AccountsService);
  readonly cadences = CADENCES;
  /** a fixed cost was added: the page reads its numbers again */
  readonly changed = output<void>();
  readonly items = signal<CostSuggestion[]>([]);
  readonly loaded = signal(false);
  readonly form = signal<Form | null>(null);
  readonly searching = signal(false);
  readonly searched = signal(false);
  readonly found = signal<Movement[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = signal('');
  readonly ignoredSome = signal(false);
  query = '';
  /** the account of the movement a form comes from: its page id */
  private movementAccountId = '';

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.service.suggestions().subscribe({
      next: list => {
        this.items.set(list);
        this.loaded.set(true);
      },
      error: () => this.loaded.set(true)
    });
  }

  cadenceLabel(c: Cadence): string {
    return this.i18n.t(CADENCE_LABELS[c]);
  }

  dates(s: CostSuggestion): string {
    return s.lastDates.map(d => this.i18n.date(d)).join(', ');
  }

  add(s: CostSuggestion): void {
    this.status.set('');
    this.error.set('');
    this.form.set({from: s, name: s.name, pattern: s.pattern, accountId: s.accountId, account: s.account, cadence: ''});
  }

  accountIdOf(f: Form): string {
    return f.from ? f.from.accountId : this.movementAccountId;
  }

  openSearch(): void {
    this.searching.set(true);
    this.searched.set(false);
    this.found.set([]);
    this.status.set('');
  }

  closeSearch(): void {
    this.searching.set(false);
    this.query = '';
  }

  search(): void {
    this.accounts.movements('', {q: this.query.trim(), kind: 'OUT', limit: 20}).subscribe({
      next: page => {
        this.found.set(page.items.filter(m => !m.internalTransfer && m.source !== 'DERIVED'));
        this.searched.set(true);
      },
      error: () => {
        this.found.set([]);
        this.searched.set(true);
      }
    });
  }

  fromMovement(m: Movement): void {
    this.movementAccountId = m.accountId ?? '';
    const pattern = m.description.replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim().substring(0, 100);
    this.form.set({from: null, name: pattern.substring(0, 60), pattern, accountId: this.movementAccountId,
      account: m.account ?? '', cadence: 'MONTHLY'});
  }

  accept(): void {
    const f = this.form();
    if (!f || this.busy()) {
      return;
    }
    const request: AcceptCost = {name: f.name.trim(), categoryId: null, pattern: f.pattern.trim(),
      accountId: f.accountId || null, cadence: f.from ? null : (f.cadence || 'MONTHLY')};
    this.busy.set(true);
    this.error.set('');
    this.service.accept(request).subscribe({
      next: r => {
        this.busy.set(false);
        this.form.set(null);
        this.closeSearch();
        this.status.set(this.i18n.t('sugg.added', {name: r.category, count: r.categorized}));
        this.load();
        this.changed.emit();
      },
      error: e => {
        this.busy.set(false);
        const code = apiErrorCode(e);
        const key = `sugg.error.${code}` as MessageKey;
        this.error.set(code && this.i18n.has(key) ? this.i18n.t(key) : this.i18n.t('common.failed'));
      }
    });
  }

  ignore(s: CostSuggestion): void {
    this.busy.set(true);
    this.service.ignoreSuggestion(s.key, s.accountId).subscribe({
      next: () => {
        this.busy.set(false);
        this.items.update(list => list.filter(x => x !== s));
        this.ignoredSome.set(true);
        this.status.set(this.i18n.t('sugg.ignored', {name: s.name}));
      },
      error: () => {
        this.busy.set(false);
        this.status.set('');
        this.error.set(this.i18n.t('common.failed'));
      }
    });
  }

  restore(): void {
    this.service.restoreSuggestions().subscribe({
      next: () => {
        this.ignoredSome.set(false);
        this.status.set('');
        this.load();
      }
    });
  }
}
