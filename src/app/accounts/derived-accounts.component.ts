import {Component, computed, inject, input, OnInit, output, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {AccountsService, DerivedAccount, DerivedAccountRequest, MoneyAccount} from './accounts.service';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {AmountComponent} from '../ui/amount.component';
import {IconComponent} from '../ui/icon.component';
import {apiErrorCode} from '../i18n/api-errors';

/** the texts a transfer to or from a savings pocket usually has: a starting point, the user changes them */
export const DEFAULT_PATTERNS = 'savings';

interface Form {
  /** null: a new one */
  id: number | null;
  name: string;
  source: string;
  patterns: string;
  rate: string;
  openingBalance: string;
  openingDate: string;
}

interface BalanceForm {
  id: number;
  day: string;
  balance: string;
}

/**
 * Savings rebuilt from transfers ("derived savings accounts"), on the accounts page: a savings pocket the bank does
 * not share (e.g. a deposit next to the current account) rebuilt from the transfers the current account shows, with
 * an opening balance, the yearly rate for the estimated monthly interest and "set the real balance".
 */
@Component({
  selector: 'app-derived-accounts',
  imports: [FormsModule, RouterLink, TPipe, AmountComponent, IconComponent],
  template: `
    <section class="card" aria-labelledby="derived-title">
      <div class="card-head">
        <h2 id="derived-title">{{ 'derived.title' | t }}</h2>
        @if (!form() && sources().length) {
          <button type="button" class="btn" (click)="startNew()"><app-icon name="plus"/>{{ 'derived.add' | t }}</button>
        }
      </div>
      <p class="note"><app-icon name="info"/><span>{{ 'derived.how' | t }}</span></p>
      <p class="status" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>

      @if (form(); as f) {
        <form class="form two" novalidate (ngSubmit)="save()" (keydown.escape)="close()">
          <h3>{{ (f.id === null ? 'derived.new' : 'derived.edit') | t }}</h3>
          <div class="field">
            <label for="der-name">{{ 'derived.field.name' | t }}</label>
            <input id="der-name" name="name" [(ngModel)]="f.name" maxlength="100" autocomplete="off"
                   [placeholder]="'derived.placeholder.name' | t">
          </div>
          <div class="field">
            <label for="der-source">{{ 'derived.field.source' | t }}</label>
            <select id="der-source" name="source" [(ngModel)]="f.source">
              @for (a of sources(); track a.id) {
                <option [value]="a.name">{{ a.name }}</option>
              }
            </select>
          </div>
          <div class="field full">
            <label for="der-patterns">{{ 'derived.field.patterns' | t }}</label>
            <input id="der-patterns" name="patterns" [(ngModel)]="f.patterns" autocomplete="off" spellcheck="false"
                   aria-describedby="der-patterns-hint">
            <p class="hint" id="der-patterns-hint">{{ 'derived.hint.patterns' | t }}</p>
          </div>
          <div class="field">
            <label for="der-rate">{{ 'derived.field.rate' | t }}</label>
            <input id="der-rate" name="rate" [(ngModel)]="f.rate" inputmode="decimal" autocomplete="off"
                   aria-describedby="der-rate-hint">
            <p class="hint" id="der-rate-hint">{{ 'derived.hint.rate' | t }}</p>
          </div>
          <div class="field">
            <label for="der-ob">{{ 'derived.field.opening' | t }}</label>
            <input id="der-ob" name="openingBalance" [(ngModel)]="f.openingBalance" inputmode="decimal" autocomplete="off">
          </div>
          <div class="field">
            <label for="der-od">{{ 'derived.field.openingDate' | t }}</label>
            <input id="der-od" name="openingDate" type="date" [(ngModel)]="f.openingDate" aria-describedby="der-od-hint">
            <p class="hint" id="der-od-hint">{{ 'derived.hint.opening' | t }}</p>
          </div>
          @if (error()) {<p class="alert full" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>}
          <div class="buttons">
            <button type="submit" class="btn primary" [disabled]="busy()">{{ (busy() ? 'common.wait' : 'common.save') | t }}</button>
            <button type="button" class="btn" (click)="close()" [disabled]="busy()">{{ 'common.cancel' | t }}</button>
          </div>
        </form>
      }

      @if (items().length) {
        <ul class="items">
          @for (d of items(); track d.id) {
            <li>
              <a class="name" [routerLink]="['/accounts', d.accountId]">{{ d.name }}</a>
              <app-amount class="bal" [value]="d.balance" [currency]="d.currency"/>
              <span class="meta">
                {{ 'derived.from' | t: {source: d.sourceAccount} }} · {{ 'derived.transfers' | t: {count: d.transfers} }}
                @if (d.annualRate !== null) {
                  · {{ 'derived.rate' | t: {rate: i18n.number(d.annualRate, 0, 3)} }}
                  · <span class="est">{{ 'derived.interest' | t }} <app-amount [value]="d.estimatedInterest" [currency]="d.currency"/></span>
                }
                @if (lastReal(d); as r) {
                  · {{ 'derived.real' | t: {date: i18n.date(r.day)} }}
                }
              </span>
              @if (balanceForm()?.id === d.id) {
                <form class="form two full" novalidate (ngSubmit)="saveBalance(d)" (keydown.escape)="balanceForm.set(null)">
                  <h3>{{ 'derived.setBalance' | t }}</h3>
                  <div class="field">
                    <label for="der-bal">{{ 'derived.field.balance' | t }}</label>
                    <input id="der-bal" name="balance" [(ngModel)]="balanceForm()!.balance" inputmode="decimal" autocomplete="off">
                  </div>
                  <div class="field">
                    <label for="der-day">{{ 'derived.field.day' | t }}</label>
                    <input id="der-day" name="day" type="date" [(ngModel)]="balanceForm()!.day">
                  </div>
                  <p class="hint full">{{ 'derived.hint.balance' | t }}</p>
                  @if (error()) {<p class="alert full" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>}
                  <div class="buttons">
                    <button type="submit" class="btn primary" [disabled]="busy()">{{ (busy() ? 'common.wait' : 'common.save') | t }}</button>
                    <button type="button" class="btn" (click)="balanceForm.set(null)" [disabled]="busy()">{{ 'common.cancel' | t }}</button>
                  </div>
                </form>
              } @else if (confirming() === d.id) {
                <div class="confirm full" role="group" [attr.aria-label]="'derived.delete.ask' | t: {name: d.name}">
                  <span class="q"><app-icon name="warn"/>{{ 'derived.delete.ask' | t: {name: d.name} }}</span>
                  <span class="btns">
                    <button type="button" class="btn danger" (click)="remove(d)" [disabled]="busy()">
                      <app-icon name="trash"/>{{ (busy() ? 'common.wait' : 'derived.delete.yes') | t }}</button>
                    <button type="button" class="btn" (click)="confirming.set(null)">{{ 'common.cancel' | t }}</button>
                  </span>
                </div>
              } @else {
                <span class="acts full">
                  <button type="button" class="btn small" (click)="startBalance(d)">
                    <app-icon name="edit"/>{{ 'derived.setBalance' | t }}<span class="sr-only"> {{ d.name }}</span></button>
                  <button type="button" class="btn small" (click)="startEdit(d)">
                    <app-icon name="settings"/>{{ 'derived.settings' | t }}<span class="sr-only"> {{ d.name }}</span></button>
                  <button type="button" class="btn small" (click)="confirming.set(d.id)">
                    <app-icon name="trash"/>{{ 'derived.delete' | t }}<span class="sr-only"> {{ d.name }}</span></button>
                </span>
              }
            </li>
          }
        </ul>
      } @else if (!form()) {
        <p class="small">{{ (sources().length ? 'derived.none' : 'derived.noSource') | t }}</p>
      }
    </section>`,
  styles: [`
    .note { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; font-size: .82rem; color: var(--muted);
      --icon-size: 15px; }
    .status { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--good); font-weight: 600; }
    .status:empty { display: none; }
    .small { margin: 10px 0 0; font-size: .85rem; color: var(--muted); }
    .form { display: grid; gap: 12px 16px; padding: 14px; margin-top: 12px; border-radius: 10px;
      border: 1px solid var(--accent); background: var(--surface-2); }
    .form.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .form h3 { grid-column: 1 / -1; margin: 0; font-size: 1rem; }
    .full { grid-column: 1 / -1; }
    .field { display: grid; gap: 4px; align-content: start; min-width: 0; }
    label { font-size: .84rem; font-weight: 600; }
    .field input, .field select { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; font-size: 1rem;
      border-radius: 8px; }
    .hint { margin: 0; font-size: .78rem; color: var(--muted); }
    .alert { display: flex; gap: 6px; align-items: flex-start; margin: 0; color: var(--bad); font-weight: 600; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; grid-column: 1 / -1; }
    .items { list-style: none; margin: 8px 0 0; padding: 0; }
    .items li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 12px; padding: 12px 0;
      border-bottom: 1px solid var(--line); align-items: baseline; }
    .items li:last-child { border-bottom: 0; }
    .name { font-weight: 700; overflow-wrap: anywhere; }
    .bal { font-weight: 700; text-align: right; }
    .meta { grid-column: 1 / -1; font-size: .8rem; color: var(--muted); }
    .est { font-style: italic; }
    .acts { display: flex; flex-wrap: wrap; gap: 8px; }
    .confirm { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
    .confirm .q { display: flex; gap: 6px; align-items: center; font-weight: 600; }
    .confirm .btns { display: flex; gap: 8px; flex-wrap: wrap; }
    @media (max-width: 560px) { .form.two { grid-template-columns: minmax(0, 1fr); } }
  `]
})
export class DerivedAccountsComponent implements OnInit {
  readonly i18n = inject(I18nService);
  private service = inject(AccountsService);
  /** the money accounts of the page (the sources to choose from) */
  readonly accounts = input<MoneyAccount[]>([]);
  /** a derived account was added, changed or removed: the page reads its accounts again */
  readonly changed = output<void>();
  readonly items = signal<DerivedAccount[]>([]);
  readonly form = signal<Form | null>(null);
  readonly balanceForm = signal<BalanceForm | null>(null);
  readonly confirming = signal<number | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = signal('');
  /** a source is an account that is not itself rebuilt */
  readonly sources = computed(() => this.accounts().filter(a => !a.derived));

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.service.derived().subscribe({next: list => this.items.set(list), error: () => this.items.set([])});
  }

  lastReal(d: DerivedAccount): { day: string; balance: number } | null {
    return d.realBalances.length ? d.realBalances[d.realBalances.length - 1] : null;
  }

  startNew(): void {
    this.reset();
    this.form.set({id: null, name: '', source: this.sources()[0]?.name ?? '', patterns: DEFAULT_PATTERNS, rate: '',
      openingBalance: '', openingDate: ''});
  }

  startEdit(d: DerivedAccount): void {
    this.reset();
    this.form.set({id: d.id, name: d.name, source: d.sourceAccount, patterns: d.patterns.join(', '),
      rate: d.annualRate === null ? '' : String(d.annualRate),
      openingBalance: d.openingBalance === null ? '' : String(d.openingBalance), openingDate: d.openingDate ?? ''});
  }

  startBalance(d: DerivedAccount): void {
    this.reset();
    this.balanceForm.set({id: d.id, day: today(), balance: String(d.balance)});
  }

  close(): void {
    this.form.set(null);
    this.error.set('');
  }

  save(): void {
    const f = this.form();
    if (!f || this.busy()) {
      return;
    }
    const request: DerivedAccountRequest = {
      name: f.name.trim(), sourceAccount: f.source,
      patterns: f.patterns.split(',').map(p => p.trim()).filter(p => p.length > 0),
      annualRate: parse(f.rate), openingBalance: parse(f.openingBalance), openingDate: f.openingDate || null
    };
    this.busy.set(true);
    this.error.set('');
    const call = f.id === null ? this.service.createDerived(request) : this.service.updateDerived(f.id, request);
    call.subscribe({
      next: d => this.done(this.i18n.t(f.id === null ? 'derived.created' : 'derived.saved',
        {name: d.name, count: d.transfers})),
      error: e => this.fail(e)
    });
  }

  saveBalance(d: DerivedAccount): void {
    const f = this.balanceForm();
    const balance = f ? parse(f.balance) : null;
    if (!f || this.busy()) {
      return;
    }
    if (balance === null) {
      this.error.set(this.i18n.t('derived.error.DERIVED_BALANCE'));
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.service.setDerivedBalance(d.id, f.day || null, balance).subscribe({
      next: () => this.done(this.i18n.t('derived.balanceSaved', {name: d.name})),
      error: e => this.fail(e)
    });
  }

  remove(d: DerivedAccount): void {
    this.busy.set(true);
    this.service.deleteDerived(d.id).subscribe({
      next: () => this.done(this.i18n.t('derived.deleted', {name: d.name})),
      error: e => this.fail(e)
    });
  }

  private reset(): void {
    this.form.set(null);
    this.balanceForm.set(null);
    this.confirming.set(null);
    this.error.set('');
    this.status.set('');
  }

  private done(message: string): void {
    this.busy.set(false);
    this.reset();
    this.status.set(message);
    this.load();
    this.changed.emit();
  }

  private fail(e: unknown): void {
    this.busy.set(false);
    const code = apiErrorCode(e);
    const key = `derived.error.${code}` as MessageKey;
    this.error.set(code && this.i18n.has(key) ? this.i18n.t(key) : this.i18n.t('common.failed'));
  }
}

/** a number typed with a decimal comma or dot; empty or not a number: null */
function parse(text: string): number | null {
  const s = (text ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!s || !/^-?\d+(\.\d+)?$/.test(s)) {
    return null;
  }
  return Number(s);
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
