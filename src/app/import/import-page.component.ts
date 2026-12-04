import {Component, computed, inject, OnInit, signal, viewChild} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {HttpClient} from '@angular/common/http';
import {RouterLink} from '@angular/router';
import {forkJoin, Observable, of, timeout} from 'rxjs';
import {catchError, map} from 'rxjs/operators';
import {I18nService} from '../i18n/i18n.service';
import {apiErrorText} from '../i18n/api-errors';
import {TPipe} from '../i18n/t.pipe';
import {PageHeaderComponent} from '../ui/page-header.component';
import {LoadState, LoadStateComponent} from '../ui/load-state.component';
import {IconComponent} from '../ui/icon.component';
import {SampleDataComponent} from '../ui/sample-data.component';
import {CALL_TIMEOUT_MS} from '../accounts/accounts.service';
import {ImportFilesComponent} from './import-files.component';
import {ImportRecentComponent} from './import-recent.component';
import {ImportMailComponent} from './import-mail.component';

/** what happened to an upload or a balance: words, and whether it went wrong */
export interface Outcome {
  text: string;
  error: boolean;
}

/** one money account and the balance written for it */
interface BalanceRow {
  name: string;
  value: string;
  outcome: Outcome | null;
}

/**
 * /import: one place for every file (statements, exports of the apps, payslips): each one is recognised by what is
 * inside and checked before anything is written; then the latest imports, and today's balance of every account (the
 * balance of the days before is worked out from the movements). An empty account can start from the sample data. The
 * files sent by e-mail to the import address wait in their own card and join the list when the user opens them.
 */
@Component({
  selector: 'app-import-page',
  imports: [FormsModule, RouterLink, TPipe, PageHeaderComponent, LoadStateComponent, IconComponent, SampleDataComponent,
    ImportFilesComponent, ImportRecentComponent, ImportMailComponent],
  template: `
    <div class="page">
      <app-page-header [title]="'nav.import' | t" [subtitle]="'import.subtitle' | t">
        <a class="btn" routerLink="/accounts"><app-icon name="accounts"/>{{ 'import.toAccounts' | t }}</a>
      </app-page-header>

      @if (accountsState() === 'empty') {
        <section class="card sample" aria-labelledby="import-sample">
          <h2 id="import-sample">{{ 'import.sample.title' | t }}</h2>
          <p class="text">{{ 'import.sample.text' | t }}</p>
          <div class="buttons"><app-sample-data (loaded)="sampleLoaded()"/></div>
        </section>
      }

      <app-import-mail #mail (opened)="files.addFromMail($event)"/>

      <app-import-files #files [accounts]="accountNames()" (imported)="imported()"
                        (mailFileDone)="mail.imported($event.origin, $event.added)"/>

      <app-import-recent/>

      <section class="card" aria-labelledby="import-balances">
        <h2 id="import-balances">{{ 'import.balances.title' | t }}</h2>
        <p class="text">{{ 'import.balances.text' | t }}</p>
        @if (accountsState() === 'ready') {
          <form class="form" novalidate (ngSubmit)="saveBalances()">
            @for (row of rows(); track row.name; let i = $index) {
              <div class="field">
                <label [for]="'import-balance-' + i">{{ row.name }}</label>
                <input [id]="'import-balance-' + i" [name]="'balance-' + i" type="text" inputmode="decimal" autocomplete="off"
                       [(ngModel)]="row.value" [disabled]="balancesBusy()" [placeholder]="'import.balance.placeholder' | t"
                       [attr.aria-invalid]="!!row.outcome?.error" [attr.aria-describedby]="row.outcome ? 'import-balance-' + i + '-out' : null">
                @if (row.outcome; as o) {
                  <p class="line small" [id]="'import-balance-' + i + '-out'" [class.ok]="!o.error" [class.bad]="o.error">
                    <app-icon [name]="o.error ? 'error' : 'ok'"/><span>{{ o.text }}</span></p>
                }
              </div>
            }
            <div class="buttons full">
              <button type="submit" class="btn primary" [disabled]="balancesBusy()">
                {{ (balancesBusy() ? 'import.balances.saving' : 'import.balances.save') | t }}</button>
            </div>
            <div class="full" aria-live="polite">
              @if (balancesBusy()) {
                <p class="line" role="status"><span class="spinner" aria-hidden="true"></span>{{ 'import.balances.saving' | t }}</p>
              } @else if (balancesMessage(); as m) {
                <p class="line" [class.ok]="!m.error" [class.bad]="m.error" [attr.role]="m.error ? 'alert' : 'status'">
                  <app-icon [name]="m.error ? 'error' : 'ok'"/><span>{{ m.text }}</span></p>
              }
            </div>
          </form>
        } @else {
          <app-load-state [state]="accountsState()" [emptyText]="'import.balances.none' | t" (retry)="loadAccounts()"/>
        }
      </section>
    </div>`,
  styles: [`
    .page { display: grid; gap: 16px; }
    app-page-header { margin-bottom: 0; }
    .text { margin: 0; color: var(--muted); font-size: .9rem; }
    .sample { border-color: var(--accent); }
    .form { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: 12px 16px; }
    .full { grid-column: 1 / -1; }
    .full:empty { display: none; }
    .field { display: grid; gap: 4px; align-content: start; min-width: 0; }
    label { font-size: .84rem; font-weight: 600; overflow-wrap: anywhere; }
    input { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; font-size: 1rem; border-radius: 8px; }
    input[aria-invalid="true"] { border-color: var(--bad); border-width: 2px; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
    .line { display: flex; gap: 6px; align-items: center; margin: 0; overflow-wrap: anywhere; --icon-size: 16px; }
    .line.small { font-size: .84rem; align-items: flex-start; }
    .line.ok { color: var(--good); font-weight: 600; }
    .line.bad { color: var(--bad); font-weight: 600; }
    .spinner { display: inline-block; flex: none; width: 1em; height: 1em; border: 2px solid currentColor;
      border-right-color: transparent; border-radius: 50%; animation: spin .8s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2.4s; } }
  `]
})
export class ImportPageComponent implements OnInit {
  private http = inject(HttpClient);
  readonly i18n = inject(I18nService);
  private recent = viewChild(ImportRecentComponent);

  readonly rows = signal<BalanceRow[]>([]);
  /** the accounts there are, for the files that go into one */
  readonly accountNames = computed(() => this.rows().map(r => r.name));
  readonly accountsState = signal<LoadState>('loading');
  readonly balancesBusy = signal(false);
  readonly balancesMessage = signal<Outcome | null>(null);

  ngOnInit(): void {
    this.loadAccounts();
  }

  /** the money accounts, for today's balances; a bank file may have just added one */
  loadAccounts(): void {
    this.accountsState.set('loading');
    this.http.get<string[]>('/api/banks/transactions/accounts').pipe(timeout(CALL_TIMEOUT_MS)).subscribe({
      next: names => {
        const written = new Map(this.rows().map(r => [r.name, r.value]));
        this.rows.set(names.map(name => ({name, value: written.get(name) ?? '', outcome: null})));
        this.accountsState.set(names.length ? 'ready' : 'empty');
      },
      error: () => this.accountsState.set('error')
    });
  }

  sampleLoaded(): void {
    this.loadAccounts();
  }

  /** a file was imported: the history, and the accounts (an import may have made one) */
  imported(): void {
    this.recent()?.load();
    this.loadAccounts();
  }

  /** every balance written (the empty ones are left as they are), one call each, then what happened to each */
  saveBalances(): void {
    this.balancesMessage.set(null);
    const rows = this.rows().map(r => ({...r, outcome: null as Outcome | null}));
    const written = rows.filter(r => r.value.trim() !== '');
    for (const row of written) {
      if (parseAmount(row.value) === null) {
        row.outcome = {text: this.i18n.t('import.balance.invalid'), error: true};
      }
    }
    this.rows.set(rows);
    if (!written.length) {
      this.balancesMessage.set({text: this.i18n.t('import.balances.empty'), error: true});
      return;
    }
    const valid = written.filter(r => !r.outcome);
    if (valid.length < written.length) {
      return;
    }
    this.balancesBusy.set(true);
    const calls: Observable<[string, Outcome]>[] = valid.map(row =>
      // the amount in the body, not in the URL: URLs end up in the access logs
      this.http.post(`/api/banks/transactions/accounts/${encodeURIComponent(row.name)}/balance`,
        {amountToday: parseAmount(row.value)}).pipe(
        timeout(CALL_TIMEOUT_MS),
        map((): [string, Outcome] => [row.name, {text: this.i18n.t('import.balance.saved'), error: false}]),
        catchError((err: unknown) => of<[string, Outcome]>([row.name, {text: this.errorText(err), error: true}]))));
    forkJoin(calls).subscribe(results => {
      const outcomes = new Map(results);
      this.rows.update(list => list.map(r => outcomes.has(r.name) ? {...r, outcome: outcomes.get(r.name)!} : r));
      this.balancesBusy.set(false);
      const failed = results.filter(([, o]) => o.error).length;
      this.balancesMessage.set(failed
        ? {text: this.i18n.t(failed === 1 ? 'import.balances.failed.one' : 'import.balances.failed', {count: failed}), error: true}
        : {text: this.i18n.t('import.balances.saved'), error: false});
    });
  }

  /** why a file or a balance was refused, in the language of the app (see apiErrorText) */
  private errorText(err: unknown): string {
    return apiErrorText(this.i18n, err);
  }
}

/** "1.234,56", "1234.56", "-20" -> number; null if it is not a number */
export function parseAmount(text: string): number | null {
  let t = text.trim().replace(/\s/g, '').replace(/[€$£]/g, '');
  if (t.includes(',') && t.includes('.')) {
    // the last of the two is the decimal separator
    t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else {
    t = t.replace(',', '.');
  }
  if (!/^[-+]?\d+(\.\d+)?$/.test(t)) {
    return null;
  }
  return Number(t);
}
