import {Component, inject, input, signal} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {FormsModule} from '@angular/forms';
import {timeout} from 'rxjs';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {IconComponent} from '../ui/icon.component';
import {apiErrorCode} from '../i18n/api-errors';
import {MergeResult} from './revolut-merge.component';

/** POST /api/imports/hype/statements: one file read and checked */
export interface HypeFile {
  file: string;
  /** YEARLY statement or MOVEMENTS list */
  format: 'YEARLY' | 'MOVEMENTS' | null;
  from: string | null;
  to: string | null;
  opening: number | null;
  closing: number | null;
  totalIn: number | null;
  totalOut: number | null;
  movements: number;
  sum: number | null;
  ok: boolean;
  /** UNREADABLE, NO_MOVEMENTS, DOES_NOT_ADD_UP, OVERLAPS */
  error: string | null;
}

/** the balance the account starts with, against what a list's earlier movements make */
export interface HypeOpening {
  accountFirst: string;
  accountOpening: number;
  fromFiles: number;
  matches: boolean;
}

export interface HypeResult {
  dryRun: boolean;
  files: HypeFile[];
  filesOk: number;
  account: MergeResult | null;
  opening: HypeOpening | null;
}

const NEW_ACCOUNT = '\u0000new';
export const HYPE_MAX_FILES = 20;
export const HYPE_MAX_BYTES = 20 * 1024 * 1024;
const HYPE_TIMEOUT_MS = 2 * 60 * 1000;

/**
 * On the import page: Hype yearly statements (PDF) merged into an account. The check reads every file and says whether
 * it adds up (the opening plus the movements give the closing); one that does not is not imported. Then only the
 * missing movements are added, and the balance of every day is checked against the statement.
 */
@Component({
  selector: 'app-hype-merge',
  imports: [FormsModule, TPipe, IconComponent],
  template: `
    <section class="card" aria-labelledby="import-hype">
      <h2 id="import-hype">{{ 'hype.title' | t }}</h2>
      <p class="text">{{ 'hype.text' | t }}</p>
      <form class="form" novalidate (ngSubmit)="check()">
        <div class="field">
          <label for="hype-files">{{ 'hype.field.files' | t }}</label>
          <input id="hype-files" type="file" multiple accept=".pdf,application/pdf"
                 (change)="picked($any($event.target).files)">
        </div>
        <div class="field">
          <label for="hype-account">{{ 'merge.field.account' | t }}</label>
          <select id="hype-account" name="account" [(ngModel)]="target" (ngModelChange)="result.set(null)">
            @for (a of accounts(); track a) {<option [value]="a">{{ a }}</option>}
            <option [value]="newAccount">{{ 'merge.newAccount' | t }}</option>
          </select>
        </div>
        @if (isNew()) {
          <div class="field">
            <label for="hype-name">{{ 'merge.field.name' | t }}</label>
            <input id="hype-name" name="name" [(ngModel)]="name" maxlength="100" autocomplete="off"
                   [placeholder]="'hype.placeholder.name' | t">
          </div>
        }
        <div class="buttons">
          <button type="submit" class="btn primary" [disabled]="busy() || !files.length">
            {{ (busy() ? 'common.wait' : 'merge.check') | t }}</button>
        </div>
        @if (error()) {<p class="alert" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>}
      </form>
      <p class="status" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>
      @if (result(); as r) {
        <div class="result">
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
                  @if (!f.ok) { · {{ errorKey(f.error) | t }}}
                  @if (f.from && f.to) {<span class="name">{{ f.file }}</span>}
                </span>
              </li>
            }
          </ul>
          @if (r.account; as m) {
            <p class="counts">{{ 'intesa.counts' | t: {account: m.account, matched: m.matched, fresh: m.fresh, ambiguous: m.ambiguous} }}</p>
            @if (m.fresh && m.firstFresh) {
              <p class="small">{{ 'merge.freshSpan' | t: {from: i18n.date(m.firstFresh), to: i18n.date(m.lastFresh!),
                in: i18n.money(m.freshIn, 'EUR'), out: i18n.money(m.freshOut, 'EUR')} }}</p>
            }
            @if (m.ambiguousRows.length) {
              <details>
                <summary>{{ 'merge.ambiguousList' | t: {count: m.ambiguous} }}</summary>
                @if (hasList(r)) {<p class="small">{{ 'hype.ambiguous' | t }}</p>}
                <ul class="rows">
                  @for (x of m.ambiguousRows; track $index) {
                    <li><span>{{ i18n.date(x.day) }} · {{ x.description }}</span><span>{{ i18n.money(x.amount, x.currency) }}</span></li>
                  }
                </ul>
              </details>
            }
            @if (r.opening; as o) {
              @if (o.matches) {
                <p class="good"><app-icon name="ok"/><span>{{ 'hype.opening.ok' | t: {day: i18n.date(o.accountFirst),
                  balance: i18n.money(o.accountOpening, 'EUR')} }}</span></p>
              } @else {
                <p class="alert"><app-icon name="warn"/><span>{{ 'hype.opening.bad' | t: {day: i18n.date(o.accountFirst),
                  fromFiles: i18n.money(o.fromFiles, 'EUR'), balance: i18n.money(o.accountOpening, 'EUR')} }}</span></p>
              }
            }
            @if (!r.dryRun && m.balanceDays) {
              @if (m.balanceMismatches) {
                <p class="alert"><app-icon name="warn"/><span>{{ 'merge.balance.bad' | t: {days: m.balanceDays,
                  bad: m.balanceMismatches, day: i18n.date(m.firstMismatch!.day), statement: i18n.money(m.firstMismatch!.statement, 'EUR'),
                  account: i18n.money(m.firstMismatch!.account, 'EUR')} }}</span></p>
              } @else {
                <p class="good"><app-icon name="ok"/><span>{{ 'merge.balance.ok' | t: {days: m.balanceDays} }}</span></p>
              }
            }
            @if (r.dryRun && m.fresh) {
              <button type="button" class="btn add" [class.primary]="!r.opening || r.opening.matches" (click)="write()"
                      [disabled]="busy()">
                {{ (busy() ? 'common.wait' : 'merge.add') | t: {count: m.fresh} }}</button>
            }
          } @else {
            <p class="small">{{ 'hype.nothing' | t }}</p>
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
    .field input[type=file] { max-width: 100%; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
    .alert { display: flex; gap: 6px; align-items: flex-start; margin: 0; color: var(--bad); font-weight: 600; }
    .good { display: flex; gap: 6px; align-items: flex-start; margin: 0; color: var(--good); font-weight: 600; }
    .add { margin-top: 8px; }
    .name { display: block; color: var(--muted); font-size: .85rem; }
    .rows { list-style: none; margin: 6px 0 0; padding: 0; font-size: .85rem; }
    .rows li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; padding: 4px 0;
      border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
    summary { cursor: pointer; padding: 12px 0; font-size: .9rem; font-weight: 600; }
    .status { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--good); font-weight: 600; }
    .status:empty { display: none; }
    .result { display: grid; gap: 8px; margin-top: 12px; min-width: 0; }
    .counts { margin: 0; font-weight: 600; }
    .files { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
    .files li { display: flex; gap: 6px; align-items: flex-start; overflow-wrap: anywhere; }
    .files li app-icon { color: var(--good); }
    .files li.bad, .files li.bad app-icon { color: var(--bad); }
    .files li.skip, .files li.skip app-icon { color: var(--muted); }
  `]
})
export class HypeMergeComponent {
  readonly i18n = inject(I18nService);
  private http = inject(HttpClient);
  /** the names of the money accounts there are */
  readonly accounts = input<string[]>([]);
  readonly newAccount = NEW_ACCOUNT;
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = signal('');
  readonly result = signal<HypeResult | null>(null);
  files: File[] = [];
  target = '';
  name = '';

  isNew(): boolean {
    return (this.target || this.accounts()[0] || NEW_ACCOUNT) === NEW_ACCOUNT;
  }

  picked(list: FileList | null): void {
    this.files = list ? Array.from({length: list.length}, (_, i) => list.item(i) ?? list[i]).filter(f => !!f) : [];
    this.result.set(null);
    this.status.set('');
    this.error.set('');
  }

  money(value: number | null): string {
    return value == null ? '-' : this.i18n.money(value, 'EUR');
  }

  /** a list of movements among the files taken: its rows in the account's period are never added */
  hasList(r: HypeResult): boolean {
    return r.files.some(f => f.ok && f.format === 'MOVEMENTS');
  }

  errorKey(code: string | null): MessageKey {
    const k = `hype.error.${code}`;
    return this.i18n.has(k) ? k as MessageKey : 'hype.error.UNREADABLE';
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
    if (this.files.length > HYPE_MAX_FILES || this.files.reduce((n, f) => n + f.size, 0) > HYPE_MAX_BYTES) {
      this.error.set(this.i18n.t('hype.error.TOO_BIG'));
      return;
    }
    const target = this.target || this.accounts()[0] || NEW_ACCOUNT;
    const form = new FormData();
    this.files.forEach(f => form.append('files', f, f.name));
    if (target === NEW_ACCOUNT) {
      form.append('newAccount', this.name.trim());
    } else {
      form.append('account', target);
    }
    form.append('dryRun', String(dryRun));
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    this.http.post<HypeResult>('/api/imports/hype/statements', form).pipe(timeout(HYPE_TIMEOUT_MS)).subscribe({
      next: r => {
        this.busy.set(false);
        this.result.set(r);
        if (!dryRun && r.account) {
          this.status.set(this.i18n.t('merge.added', {count: r.account.added, account: r.account.account}));
        }
      },
      error: e => {
        this.busy.set(false);
        const code = apiErrorCode(e);
        const merge = `merge.error.${code}`;
        this.error.set(code && this.i18n.has(merge) ? this.i18n.t(merge as MessageKey) : this.i18n.t('common.failed'));
      }
    });
  }
}
