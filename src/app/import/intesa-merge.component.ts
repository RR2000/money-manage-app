import {Component, computed, inject, input, signal} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {FormsModule} from '@angular/forms';
import {timeout} from 'rxjs';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {IconComponent} from '../ui/icon.component';
import {apiErrorCode} from '../i18n/api-errors';
import {MergeResult} from './revolut-merge.component';

/** POST /api/imports/intesa/statements */
export interface IntesaDoubt {
  day: string | null;
  page: number;
  reason: string;
  description: string;
}

export interface IntesaSection {
  part: 'ACCOUNT' | 'SALVADANAIO';
  movements: number;
  opening: number | null;
  debits: number;
  credits: number;
  bankDebits: number | null;
  bankCredits: number | null;
  closing: number | null;
  /** false: the statement does not print it readably, it is worked out */
  closingPrinted: boolean;
  totalsOk: boolean | null;
  balanceOk: boolean | null;
  chainOk: boolean | null;
  doubtful: IntesaDoubt[];
}

export interface IntesaQuarter {
  file: string;
  quarter: string | null;
  from: string | null;
  to: string | null;
  kind: 'TEXT' | 'IMAGE_AMOUNTS' | 'PRIVATE_FONT' | null;
  ok: boolean;
  problems: string[];
  sections: IntesaSection[];
}

export interface IntesaResult {
  dryRun: boolean;
  quarters: IntesaQuarter[];
  quartersOk: number;
  account: MergeResult | null;
  salvadanaio: MergeResult | null;
}

const NEW_ACCOUNT = '\u0000new';
export const DEFAULT_SALVADANAIO = 'Intesa Salvadanaio';
/** as the server and the proxy in front of it */
export const MAX_BYTES = 20 * 1024 * 1024;
export const MAX_FILES = 60;
/** reading many PDFs takes a while */
const INTESA_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * On the import page: Intesa Sanpaolo quarterly statements (PDF, one or many) merged into an account. The check reads
 * every quarter and says whether it adds up (the bank's totals, opening and closing, the quarter before); one that
 * does not is shown with its doubtful lines and is not imported. Then only the missing movements are added; the XME
 * Salvadanaio goes into an account of its own.
 */
@Component({
  selector: 'app-intesa-merge',
  imports: [FormsModule, TPipe, IconComponent],
  template: `
    <section class="card" aria-labelledby="import-intesa">
      <h2 id="import-intesa">{{ 'intesa.title' | t }}</h2>
      <p class="text">{{ 'intesa.text' | t }}</p>
      <form class="form" novalidate (ngSubmit)="check()">
        <div class="field">
          <label for="intesa-files">{{ 'intesa.field.files' | t }}</label>
          <input id="intesa-files" type="file" multiple accept=".pdf,application/pdf"
                 (change)="picked($any($event.target).files)">
          @if (files.length) {
            <span class="small">{{ 'intesa.picked' | t: {count: files.length, size: megabytes()} }}</span>
          }
        </div>
        <div class="field">
          <label for="intesa-account">{{ 'merge.field.account' | t }}</label>
          <select id="intesa-account" name="account" [(ngModel)]="target" (ngModelChange)="result.set(null)">
            @for (a of accounts(); track a) {<option [value]="a">{{ a }}</option>}
            <option [value]="newAccount">{{ 'merge.newAccount' | t }}</option>
          </select>
        </div>
        @if (isNew()) {
          <div class="field">
            <label for="intesa-name">{{ 'merge.field.name' | t }}</label>
            <input id="intesa-name" name="name" [(ngModel)]="name" maxlength="100" autocomplete="off"
                   [placeholder]="'intesa.placeholder.name' | t">
          </div>
        }
        <div class="field">
          <label for="intesa-salvadanaio">{{ 'intesa.field.salvadanaio' | t }}</label>
          <input id="intesa-salvadanaio" name="salvadanaio" [(ngModel)]="salvadanaio" maxlength="100"
                 autocomplete="off" (ngModelChange)="result.set(null)">
          <span class="small">{{ 'intesa.salvadanaio.how' | t }}</span>
        </div>
        <div class="buttons">
          <button type="submit" class="btn primary" [disabled]="busy() || !files.length">
            {{ (busy() ? 'intesa.reading' : 'merge.check') | t }}</button>
        </div>
        @if (error()) {<p class="alert" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>}
      </form>
      <p class="status" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>
      @if (result(); as r) {
        <div class="result">
          <p class="counts">{{ 'intesa.summary' | t: {ok: r.quartersOk, count: r.quarters.length} }}</p>
          <ul class="quarters">
            @for (q of r.quarters; track $index) {
              <li [class.bad]="!q.ok">
                <p class="head">
                  <app-icon [name]="q.ok ? 'ok' : 'warn'"/>
                  <span><strong>{{ q.quarter ?? q.file }}</strong> {{ (q.ok ? 'intesa.ok' : 'intesa.notOk') | t }}@if (q.kind) {<span class="kind"> · {{ key('intesa.kind.', q.kind) | t }}</span>}</span>
                </p>
                @for (s of q.sections; track s.part) {
                  @if (s.part === 'ACCOUNT' || s.movements || !q.ok) {
                    <p class="small">{{ (s.part === 'ACCOUNT' ? 'intesa.section.account' : 'intesa.section.salvadanaio') | t:
                      {count: s.movements, opening: money(s.opening), closing: money(s.closing)} }}
                      @if (!s.closingPrinted) {<span>{{ 'intesa.computed' | t }}</span>}</p>
                  }
                }
                @if (q.problems.length) {
                  <p class="small problems">{{ problemsText(q) }}</p>
                }
                @if (doubts(q); as d) {
                  @if (d.length) {
                    <details>
                      <summary>{{ 'intesa.doubtful' | t: {count: d.length} }}</summary>
                      <ul class="rows">
                        @for (x of d; track $index) {
                          <li><span>{{ x.day ? i18n.date(x.day) : '-' }} · {{ x.description || '-' }}</span>
                            <span>{{ key('intesa.reason.', x.reason) | t }} ({{ 'intesa.page' | t: {page: x.page + 1} }})</span></li>
                        }
                      </ul>
                    </details>
                  }
                }
              </li>
            }
          </ul>
          @for (m of merges(); track m.account) {
            <p class="counts">{{ 'intesa.counts' | t: {account: m.account, matched: m.matched, fresh: m.fresh, ambiguous: m.ambiguous} }}</p>
            @if (m.fresh && m.firstFresh) {
              <p class="small">{{ 'merge.freshSpan' | t: {from: i18n.date(m.firstFresh), to: i18n.date(m.lastFresh!),
                in: i18n.money(m.freshIn, 'EUR'), out: i18n.money(m.freshOut, 'EUR')} }}</p>
            }
            @if (m.ambiguousRows.length) {
              <details>
                <summary>{{ 'merge.ambiguousList' | t: {count: m.ambiguous} }}</summary>
                <ul class="rows">
                  @for (x of m.ambiguousRows; track x.line) {
                    <li><span>{{ i18n.date(x.day) }} · {{ x.description }}</span><span>{{ i18n.money(x.amount, x.currency) }}</span></li>
                  }
                </ul>
              </details>
            }
          }
          @if (!merges().length) {<p class="small">{{ 'intesa.nothing' | t }}</p>}
          @if (r.dryRun && fresh()) {
            <button type="button" class="btn primary" (click)="write()" [disabled]="busy()">
              {{ (busy() ? 'common.wait' : 'merge.add') | t: {count: fresh()} }}</button>
          }
        </div>
      }
    </section>`,
  styles: [`
    .text, .small { margin: 8px 0 0; color: var(--muted); font-size: .9rem; }
    .field .small { margin: 0; font-size: .84rem; }
    .form { display: grid; gap: 12px; margin-top: 12px; }
    .field { display: grid; gap: 4px; min-width: 0; }
    label { font-size: .84rem; font-weight: 600; }
    .field input:not([type=file]), .field select { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px;
      font-size: 1rem; border-radius: 8px; }
    .field input[type=file] { max-width: 100%; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
    .alert { display: flex; gap: 6px; align-items: flex-start; margin: 0; color: var(--bad); font-weight: 600; }
    .status { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--good); font-weight: 600; }
    .status:empty { display: none; }
    .result { display: grid; gap: 8px; margin-top: 12px; min-width: 0; }
    .counts { margin: 0; font-weight: 600; }
    .quarters { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
    .quarters > li { padding: 8px 0; border-bottom: 1px solid var(--line); min-width: 0; overflow-wrap: anywhere; }
    .quarters .small { margin: 2px 0 0; }
    .head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 0; }
    .head app-icon { color: var(--good); }
    .bad .head app-icon, .problems { color: var(--bad); }
    .kind { color: var(--muted); font-size: .9rem; }
    .rows { list-style: none; margin: 6px 0 0; padding: 0; font-size: .85rem; }
    .rows li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; padding: 4px 0;
      border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
    summary { cursor: pointer; min-height: 32px; display: flex; align-items: center; font-size: .9rem; }
  `]
})
export class IntesaMergeComponent {
  readonly i18n = inject(I18nService);
  private http = inject(HttpClient);
  /** the names of the money accounts there are */
  readonly accounts = input<string[]>([]);
  readonly newAccount = NEW_ACCOUNT;
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = signal('');
  readonly result = signal<IntesaResult | null>(null);
  /** the merges that happened: the account, then the Salvadanaio */
  readonly merges = computed(() => [this.result()?.account, this.result()?.salvadanaio]
    .filter((m): m is MergeResult => !!m));
  readonly fresh = computed(() => this.merges().reduce((n, m) => n + m.fresh, 0));
  files: File[] = [];
  target = '';
  name = '';
  salvadanaio = DEFAULT_SALVADANAIO;

  isNew(): boolean {
    return (this.target || this.accounts()[0] || NEW_ACCOUNT) === NEW_ACCOUNT;
  }

  picked(list: FileList | null): void {
    this.files = list ? Array.from({length: list.length}, (_, i) => list.item(i) ?? list[i]).filter(f => !!f) : [];
    this.result.set(null);
    this.status.set('');
    this.error.set('');
  }

  megabytes(): string {
    return this.i18n.number(this.files.reduce((n, f) => n + f.size, 0) / (1024 * 1024), 1);
  }

  money(value: number | null): string {
    return value == null ? '-' : this.i18n.money(value, 'EUR');
  }

  /** the text of a code from the server; a code with no text yet: the generic one of its group */
  key(prefix: 'intesa.kind.' | 'intesa.reason.' | 'intesa.problem.', code: string): MessageKey {
    const k = prefix + code;
    return this.i18n.has(k) ? k : `${prefix}OTHER` as MessageKey;
  }

  problemsText(q: IntesaQuarter): string {
    return q.problems.map(p => this.i18n.t(this.key('intesa.problem.', p))).join('; ');
  }

  doubts(q: IntesaQuarter): IntesaDoubt[] {
    return q.sections.flatMap(s => s.doubtful);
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
    if (this.files.length > MAX_FILES) {
      this.error.set(this.i18n.t('intesa.error.FILES'));
      return;
    }
    if (this.files.reduce((n, f) => n + f.size, 0) > MAX_BYTES) {
      this.error.set(this.i18n.t('intesa.error.TOO_BIG'));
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
    form.append('salvadanaioAccount', this.salvadanaio.trim() || DEFAULT_SALVADANAIO);
    form.append('dryRun', String(dryRun));
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    this.http.post<IntesaResult>('/api/imports/intesa/statements', form).pipe(timeout(INTESA_TIMEOUT_MS)).subscribe({
      next: r => {
        this.busy.set(false);
        this.result.set(r);
        if (!dryRun) {
          const done = this.merges().map(m => this.i18n.t('merge.added', {count: m.added, account: m.account}));
          this.status.set(done.join(' ') || this.i18n.t('intesa.nothing'));
        }
      },
      error: e => {
        this.busy.set(false);
        const code = apiErrorCode(e);
        const own = `intesa.error.${code}`;
        const merge = `merge.error.${code}`;
        this.error.set(code && this.i18n.has(own) ? this.i18n.t(own)
          : code && this.i18n.has(merge) ? this.i18n.t(merge as MessageKey) : this.i18n.t('common.failed'));
      }
    });
  }
}
