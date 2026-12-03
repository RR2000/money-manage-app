import {Component, computed, inject, input, signal} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {FormsModule} from '@angular/forms';
import {timeout} from 'rxjs';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {IconComponent} from '../ui/icon.component';
import {apiErrorCode} from '../i18n/api-errors';

/** POST /api/imports/revolut/merge */
export interface MergeRow {
  line: number;
  day: string;
  description: string;
  amount: number;
  currency: string;
}

export interface MergeResult {
  dryRun: boolean;
  account: string;
  product: string;
  /** the products (sections) of the file, with their rows */
  products: Record<string, number>;
  rows: number;
  matched: number;
  fresh: number;
  ambiguous: number;
  skipped: Record<string, number>;
  firstFresh: string | null;
  lastFresh: string | null;
  freshIn: number;
  freshOut: number;
  freshRows: MergeRow[];
  ambiguousRows: MergeRow[];
  added: number;
  /** a savings statement into an estimated savings account: the statement replaces the estimate from this day */
  estimateFrom?: string | null;
  /** after the merge: the days of the statement checked against the account's balance, and the ones that differ */
  balanceDays?: number;
  balanceMismatches?: number;
  firstMismatch?: { day: string; statement: number; account: number } | null;
}

const NEW_ACCOUNT = '\u0000new';
const MERGE_TIMEOUT_MS = 120 * 1000;

/**
 * On the import page: a Revolut statement (the export or the consolidated statement with sections) merged into an
 * account. First a check: what is already there, what is missing, what cannot be told. Then only the missing
 * movements are added; nothing that is there changes. A pocket the bank does not share goes into a new account.
 */
@Component({
  selector: 'app-revolut-merge',
  imports: [FormsModule, TPipe, IconComponent],
  template: `
    <section class="card" aria-labelledby="import-merge">
      <h2 id="import-merge">{{ 'merge.title' | t }}</h2>
      <p class="text">{{ 'merge.text' | t }}</p>
      <form class="form" novalidate (ngSubmit)="check()">
        <div class="field">
          <label for="merge-file">{{ 'merge.field.file' | t }}</label>
          <input id="merge-file" type="file" accept=".csv,text/csv" (change)="picked($any($event.target).files)">
        </div>
        <div class="field">
          <label for="merge-account">{{ 'merge.field.account' | t }}</label>
          <select id="merge-account" name="account" [(ngModel)]="target">
            @for (a of accounts(); track a) {<option [value]="a">{{ a }}</option>}
            <option [value]="newAccount">{{ 'merge.newAccount' | t }}</option>
          </select>
        </div>
        @if (target === newAccount) {
          <div class="field">
            <label for="merge-name">{{ 'merge.field.name' | t }}</label>
            <input id="merge-name" name="name" [(ngModel)]="name" maxlength="100" autocomplete="off"
                   [placeholder]="'merge.placeholder.name' | t">
          </div>
        }
        @if (productNames().length > 1) {
          <div class="field">
            <label for="merge-product">{{ 'merge.field.product' | t }}</label>
            <select id="merge-product" name="product" [(ngModel)]="product">
              @for (p of productNames(); track p) {<option [value]="p">{{ p }} ({{ result()?.products?.[p] }})</option>}
            </select>
          </div>
        }
        <div class="buttons">
          <button type="submit" class="btn primary" [disabled]="busy() || !file">
            {{ (busy() ? 'common.wait' : 'merge.check') | t }}</button>
        </div>
        @if (error()) {<p class="alert" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>}
      </form>
      <p class="status" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>
      @if (result(); as r) {
        <div class="result">
          <p class="counts">{{ 'merge.counts' | t: {product: r.product, matched: r.matched, fresh: r.fresh, ambiguous: r.ambiguous} }}</p>
          @if (r.fresh && r.firstFresh) {
            <p class="small">{{ 'merge.freshSpan' | t: {from: i18n.date(r.firstFresh), to: i18n.date(r.lastFresh!),
              in: i18n.money(r.freshIn, 'EUR'), out: i18n.money(r.freshOut, 'EUR')} }}</p>
          }
          @if (skippedText(r); as s) {<p class="small">{{ 'merge.skipped' | t: {list: s} }}</p>}
          @if (r.estimateFrom) {
            <p class="small">{{ (r.dryRun ? 'merge.estimate.will' : 'merge.estimate.done') | t: {account: r.account, from: i18n.date(r.estimateFrom)} }}</p>
          }
          @if (!r.dryRun && r.balanceDays) {
            @if (r.balanceMismatches) {
              <p class="alert" role="alert"><app-icon name="warn"/><span>{{ 'merge.balance.bad' | t: {days: r.balanceDays,
                bad: r.balanceMismatches, day: i18n.date(r.firstMismatch!.day), statement: i18n.money(r.firstMismatch!.statement, 'EUR'),
                account: i18n.money(r.firstMismatch!.account, 'EUR')} }}</span></p>
            } @else {
              <p class="good"><app-icon name="ok"/><span>{{ 'merge.balance.ok' | t: {days: r.balanceDays} }}</span></p>
            }
          }
          @if (r.ambiguousRows.length) {
            <details>
              <summary>{{ 'merge.ambiguousList' | t: {count: r.ambiguous} }}</summary>
              <ul class="rows">
                @for (x of r.ambiguousRows; track x.line) {
                  <li><span>{{ i18n.date(x.day) }} · {{ x.description }}</span><span>{{ i18n.money(x.amount, x.currency) }}</span></li>
                }
              </ul>
            </details>
          }
          @if (r.dryRun && (r.fresh || r.estimateFrom)) {
            <button type="button" class="btn primary" (click)="write()" [disabled]="busy()">
              {{ (busy() ? 'common.wait' : 'merge.add') | t: {count: r.fresh} }}</button>
          }
        </div>
      }
    </section>`,
  styles: [`
    .text, .small { margin: 8px 0 0; color: var(--muted); font-size: .9rem; }
    .form { display: grid; gap: 12px; margin-top: 12px; }
    .field { display: grid; gap: 4px; min-width: 0; }
    label { font-size: .84rem; font-weight: 600; }
    .field input:not([type=file]), .field select { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px;
      font-size: 1rem; border-radius: 8px; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
    .alert { display: flex; gap: 6px; align-items: flex-start; margin: 0; color: var(--bad); font-weight: 600; }
    .status { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--good); font-weight: 600; }
    .status:empty { display: none; }
    .result { display: grid; gap: 8px; margin-top: 12px; }
    .good { display: flex; gap: 6px; align-items: center; margin: 0; color: var(--good); font-weight: 600; }
    .counts { margin: 0; font-weight: 600; }
    .rows { list-style: none; margin: 6px 0 0; padding: 0; font-size: .85rem; }
    .rows li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; padding: 4px 0;
      border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
    summary { cursor: pointer; min-height: 32px; display: flex; align-items: center; font-size: .9rem; }
  `]
})
export class RevolutMergeComponent {
  readonly i18n = inject(I18nService);
  private http = inject(HttpClient);
  /** the names of the money accounts there are */
  readonly accounts = input<string[]>([]);
  readonly newAccount = NEW_ACCOUNT;
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = signal('');
  readonly result = signal<MergeResult | null>(null);
  readonly productNames = computed(() => Object.keys(this.result()?.products ?? {}));
  file: File | null = null;
  target = '';
  name = '';
  product = '';

  picked(files: FileList | null): void {
    this.file = files?.[0] ?? null;
    this.result.set(null);
    this.product = '';
    this.status.set('');
  }

  check(): void {
    this.send(true);
  }

  write(): void {
    this.send(false);
  }

  skippedText(r: MergeResult): string {
    return Object.entries(r.skipped).map(([k, v]) => `${k}: ${v}`).join(', ');
  }

  private send(dryRun: boolean): void {
    if (!this.file || this.busy()) {
      return;
    }
    const target = this.target || this.accounts()[0] || NEW_ACCOUNT;
    const form = new FormData();
    form.append('file', this.file);
    if (target === NEW_ACCOUNT) {
      form.append('newAccount', this.name.trim());
    } else {
      form.append('account', target);
    }
    if (this.product) {
      form.append('product', this.product);
    }
    form.append('dryRun', String(dryRun));
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    this.http.post<MergeResult>('/api/imports/revolut/merge', form).pipe(timeout(MERGE_TIMEOUT_MS)).subscribe({
      next: r => {
        this.busy.set(false);
        this.result.set(r);
        this.product = r.product;
        if (!dryRun) {
          this.status.set(this.i18n.t('merge.added', {count: r.added, account: r.account}));
        }
      },
      error: e => {
        this.busy.set(false);
        const code = apiErrorCode(e);
        const key = `merge.error.${code}` as MessageKey;
        this.error.set(code && this.i18n.has(key) ? this.i18n.t(key) : this.i18n.t('common.failed'));
      }
    });
  }
}
