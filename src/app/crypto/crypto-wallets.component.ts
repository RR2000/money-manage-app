import {Component, computed, DestroyRef, inject, OnInit, output, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {IconComponent} from '../ui/icon.component';
import {apiErrorCode, apiErrorText} from '../i18n/api-errors';
import {CryptoService, CryptoWallet, CryptoWallets, TokenChoice, WalletToken} from './crypto.service';

/** lowercase or not: the server keeps it lowercase */
export const WALLET_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
export const WALLET_LABEL_MAX = 16;
/** after a wallet is added the server reads it in the background: the list again after a while */
export const FIRST_READING_MS = 6000;

/**
 * The watch-only wallets, on the crypto page: added by their public address (BSC), read by the server once a day and
 * when asked, with the balances of the last reading. Their holdings are a source of their own in the overview and in
 * the net worth from the first reading on; with an indexer the server also reads their history and lists the tokens
 * seen in it: the counted ones (valued, or whitelisted by the user: "illiquid" when they have no price or too little
 * liquidity), and the others in a closed list (unpriced, illiquid, spam), where the user can whitelist, mark as spam
 * or hide each one.
 */
@Component({
  selector: 'app-crypto-wallets',
  imports: [FormsModule, TPipe, IconComponent],
  template: `
    <section class="card" aria-labelledby="crypto-wallets">
      <div class="card-head">
        <h2 id="crypto-wallets">{{ 'crypto.wallets.title' | t }}</h2>
        @if (data(); as d) {
          @if (d.enabled && d.wallets.length) {
            <button type="button" class="btn" (click)="refresh()" [disabled]="busy()">
              <app-icon name="sync"/>{{ (busy() ? 'common.wait' : 'crypto.wallets.refresh') | t }}</button>
          }
        }
      </div>
      @if (data(); as d) {
        <p class="note"><app-icon name="info"/><span>{{ 'crypto.wallets.how' | t: {assets: d.assets.join(', ')} }}</span></p>
        @if (!d.historyConfigured) {
          <p class="note"><app-icon name="info"/><span>{{ 'crypto.wallets.history' | t }}</span></p>
        } @else {
          <p class="note"><app-icon name="info"/><span>{{ 'crypto.wallets.historyOn' | t }}</span></p>
        }
        @if (!d.enabled) {
          <p class="note"><app-icon name="warn"/><span>{{ 'crypto.wallets.off' | t }}</span></p>
        }
      }
      <p class="status" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>
      @if (error()) {<p class="alert" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>}

      @if (data()?.wallets?.length) {
        <ul class="items">
          @for (w of data()!.wallets; track w.id) {
            <li>
              <span class="name">{{ w.label }} <span class="sub">· {{ w.chain }}</span></span>
              <span class="amount">{{ w.lastRefreshAt ? money(w.value) : '–' }}</span>
              <span class="meta address">{{ w.address }}</span>
              <span class="meta">
                @if (w.lastRefreshAt) {
                  {{ 'crypto.wallets.read' | t: {date: i18n.dateTime(w.lastRefreshAt)} }}
                  @if (w.firstDay) { · {{ 'crypto.wallets.since' | t: {date: i18n.date(w.firstDay)} }} }
                } @else {
                  {{ 'crypto.wallets.notRead' | t }}
                }
              </span>
              @if (w.lastError) {
                <span class="meta bad"><app-icon name="warn"/>{{ lastError(w.lastError) }}</span>
              }
              @if (data()!.historyConfigured) {
                <span class="meta">
                  @if (w.historyScannedAt) {
                    {{ 'crypto.wallets.historyRead' | t: {count: w.historyTransfers ?? 0, date: i18n.dateTime(w.historyScannedAt)} }}
                  } @else {
                    {{ 'crypto.wallets.historyPending' | t }}
                  }
                  @if (w.historyError) { · {{ 'crypto.wallets.historyError' | t: {code: w.historyError} }} }
                </span>
              }
              @if (w.lastRefreshAt) {
                @if (w.balances.length) {
                  <ul class="balances" [attr.aria-label]="'crypto.wallets.balances' | t: {label: w.label}">
                    @for (b of w.balances; track b.asset) {
                      <li><span>{{ b.asset }} {{ i18n.number(b.units, 0, 8) }}</span>
                        <span>{{ b.value === null ? ('crypto.wallets.noPrice' | t) : money(b.value) }}</span></li>
                    }
                  </ul>
                } @else {
                  <span class="meta">{{ 'crypto.wallets.empty' | t }}</span>
                }
              }
              @if (confirming() === w.id) {
                <div class="confirm" role="group" [attr.aria-label]="'crypto.wallets.delete.ask' | t: {label: w.label}">
                  <span class="q"><app-icon name="warn"/>{{ 'crypto.wallets.delete.ask' | t: {label: w.label} }}</span>
                  <button type="button" class="btn danger" (click)="remove(w)" [disabled]="busy()">
                    <app-icon name="trash"/>{{ (busy() ? 'common.wait' : 'crypto.wallets.delete.yes') | t }}</button>
                  <button type="button" class="btn" (click)="confirming.set(null)">{{ 'common.cancel' | t }}</button>
                </div>
              } @else {
                <span class="acts">
                  <button type="button" class="btn small" (click)="confirming.set(w.id)">
                    <app-icon name="trash"/>{{ 'crypto.wallets.delete' | t }}<span class="sr-only"> {{ w.label }}</span></button>
                </span>
              }
            </li>
          }
        </ul>
      } @else if (data()) {
        <p class="small">{{ 'crypto.wallets.none' | t }}</p>
      }

      @if (counted().length) {
        <h3 class="sub-title">{{ 'crypto.wallets.tokens.counted' | t }}</h3>
        <ul class="tokens" [attr.aria-label]="'crypto.wallets.tokens.counted' | t">
          @for (k of counted(); track k.contract) {
            <li>
              <span class="tname">{{ k.asset ?? k.symbol }} @if (k.name) {<span class="sub">· {{ k.name }}</span>}</span>
              <span class="tags">
                @if (k.illiquid) {<span class="tag warn"><app-icon name="warn"/>{{ 'crypto.wallets.tokens.illiquid' | t }}</span>}
                @if (k.choice === 'WHITELIST') {<span class="tag">{{ 'crypto.wallets.tokens.whitelisted' | t }}</span>}
              </span>
              <span class="meta address">{{ k.contract }}</span>
              @if (k.choice === 'WHITELIST') {
                <span class="acts">
                  <button type="button" class="btn small" (click)="choose(k, null)" [disabled]="busy()">
                    {{ 'crypto.wallets.tokens.reset' | t }}<span class="sr-only"> {{ k.symbol }}</span></button>
                </span>
              } @else if (k.reason !== 'LISTED') {
                <span class="acts">
                  <button type="button" class="btn small" (click)="choose(k, 'SPAM')" [disabled]="busy()">
                    {{ 'crypto.wallets.tokens.markSpam' | t }}<span class="sr-only"> {{ k.symbol }}</span></button>
                </span>
              }
            </li>
          }
        </ul>
      }

      @if (notCounted().length) {
        <details class="others">
          <summary>{{ 'crypto.wallets.tokens.others' | t: {count: notCounted().length} }}</summary>
          <p class="note"><app-icon name="info"/><span>{{ 'crypto.wallets.tokens.othersHow' | t }}</span></p>
          <ul class="tokens">
            @for (k of notCounted(); track k.contract) {
              <li>
                <span class="tname">{{ k.symbol }} @if (k.name) {<span class="sub">· {{ k.name }}</span>}</span>
                <span class="tags"><span class="tag">{{ verdictText(k) }}</span></span>
                <span class="meta address">{{ k.contract }}</span>
                <span class="acts">
                  <button type="button" class="btn small" (click)="choose(k, 'WHITELIST')" [disabled]="busy()">
                    {{ 'crypto.wallets.tokens.whitelist' | t }}<span class="sr-only"> {{ k.symbol }}</span></button>
                  @if (k.choice !== 'SPAM' && k.verdict !== 'SPAM') {
                    <button type="button" class="btn small" (click)="choose(k, 'SPAM')" [disabled]="busy()">
                      {{ 'crypto.wallets.tokens.markSpam' | t }}<span class="sr-only"> {{ k.symbol }}</span></button>
                  }
                  <button type="button" class="btn small" (click)="choose(k, 'HIDDEN')" [disabled]="busy()">
                    {{ 'crypto.wallets.tokens.hide' | t }}<span class="sr-only"> {{ k.symbol }}</span></button>
                  @if (k.choice) {
                    <button type="button" class="btn small" (click)="choose(k, null)" [disabled]="busy()">
                      {{ 'crypto.wallets.tokens.reset' | t }}<span class="sr-only"> {{ k.symbol }}</span></button>
                  }
                </span>
              </li>
            }
          </ul>
          @if (hidden().length) {
            <p class="small">{{ 'crypto.wallets.tokens.hidden' | t: {count: hidden().length} }}
              <button type="button" class="btn small" (click)="showHidden.set(!showHidden())">
                {{ (showHidden() ? 'crypto.wallets.tokens.hideHidden' : 'crypto.wallets.tokens.showHidden') | t }}</button></p>
          }
        </details>
      }

      @if (data()?.enabled) {
        <form class="form" novalidate (ngSubmit)="add()">
          <h3>{{ 'crypto.wallets.add.title' | t }}</h3>
          <div class="field">
            <label for="wallet-chain">{{ 'crypto.wallets.field.chain' | t }}</label>
            <select id="wallet-chain" name="chain" [(ngModel)]="chain">
              @for (c of data()!.chains; track c) {<option [value]="c">{{ c }}</option>}
            </select>
          </div>
          <div class="field">
            <label for="wallet-address">{{ 'crypto.wallets.field.address' | t }}</label>
            <input id="wallet-address" name="address" [(ngModel)]="address" autocomplete="off" spellcheck="false"
                   maxlength="42" placeholder="0x..." aria-describedby="wallet-address-hint"
                   [attr.aria-invalid]="addressInvalid() ? 'true' : null">
            <p class="hint" id="wallet-address-hint">{{ 'crypto.wallets.hint.address' | t }}</p>
          </div>
          <div class="field">
            <label for="wallet-label">{{ 'crypto.wallets.field.label' | t }}</label>
            <input id="wallet-label" name="label" [(ngModel)]="label" autocomplete="off" [maxlength]="labelMax"
                   aria-describedby="wallet-label-hint">
            <p class="hint" id="wallet-label-hint">{{ 'crypto.wallets.hint.label' | t: {max: labelMax} }}</p>
          </div>
          <div class="buttons">
            <button type="submit" class="btn primary" [disabled]="busy()">
              <app-icon name="plus"/>{{ (busy() ? 'common.wait' : 'crypto.wallets.add') | t }}</button>
          </div>
        </form>
      }
    </section>`,
  styles: [`
    .note { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; font-size: .82rem; color: var(--muted);
      --icon-size: 15px; }
    .status { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--good); font-weight: 600; }
    .status:empty { display: none; }
    .alert { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; color: var(--bad); font-weight: 600; }
    .small { margin: 10px 0 0; font-size: .85rem; color: var(--muted); }
    .items { list-style: none; margin: 8px 0 0; padding: 0; }
    .items > li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 12px; padding: 12px 0;
      border-bottom: 1px solid var(--line); align-items: baseline; }
    .name { font-weight: 700; overflow-wrap: anywhere; }
    .sub { font-weight: 400; color: var(--muted); }
    .amount { font-weight: 700; text-align: right; }
    .meta, .balances, .acts, .confirm { grid-column: 1 / -1; }
    .meta { font-size: .8rem; color: var(--muted); overflow-wrap: anywhere; }
    .meta.address { font-family: ui-monospace, monospace; }
    .meta.bad { display: flex; gap: 6px; align-items: center; color: var(--bad); font-weight: 600; --icon-size: 15px; }
    .balances { list-style: none; margin: 0; padding: 0; font-size: .85rem; }
    .balances li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; padding: 4px 0;
      border-bottom: 1px solid var(--line); }
    .acts, .confirm { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .confirm .q { display: flex; gap: 6px; align-items: center; font-weight: 600; }
    .form { display: grid; gap: 12px; padding: 14px; margin-top: 12px; max-width: 32rem; border-radius: 10px;
      border: 1px solid var(--line); background: var(--surface-2); }
    .form h3 { margin: 0; font-size: 1rem; }
    .field { display: grid; gap: 4px; min-width: 0; }
    label { font-size: .84rem; font-weight: 600; }
    .field input, .field select { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; font-size: 1rem;
      border-radius: 8px; }
    .field input[aria-invalid="true"] { border-color: var(--bad); border-width: 2px; }
    .hint { margin: 0; font-size: .78rem; color: var(--muted); }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
    .sub-title { margin: 16px 0 0; font-size: 1rem; }
    .tokens { list-style: none; margin: 8px 0 0; padding: 0; }
    .tokens > li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; padding: 10px 0;
      border-bottom: 1px solid var(--line); align-items: baseline; }
    .tokens .meta, .tokens .acts { grid-column: 1 / -1; }
    .tname { font-weight: 700; overflow-wrap: anywhere; }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
    .tag { display: inline-flex; gap: 4px; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: .75rem;
      font-weight: 600; border: 1px solid var(--line); background: var(--surface-2); --icon-size: 13px; }
    .tag.warn { border-color: var(--bad); }
    .others { margin-top: 16px; }
    .others summary { cursor: pointer; font-weight: 600; min-height: 44px; display: flex; align-items: center; }
  `]
})
export class CryptoWalletsComponent implements OnInit {
  readonly i18n = inject(I18nService);
  private service = inject(CryptoService);
  /** the wallets changed or were read: the holdings above change too */
  readonly changed = output<void>();
  readonly labelMax = WALLET_LABEL_MAX;
  readonly data = signal<CryptoWallets | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = signal('');
  readonly confirming = signal<number | null>(null);
  readonly addressInvalid = signal(false);
  readonly showHidden = signal(false);
  /** the tokens in the holdings */
  readonly counted = computed(() => (this.data()?.tokens ?? []).filter(k => k.counted));
  /** not counted: unpriced, illiquid, spam, pending (the hidden ones only when asked) */
  readonly notCounted = computed(() => (this.data()?.tokens ?? [])
    .filter(k => !k.counted && (k.choice !== 'HIDDEN' || this.showHidden())));
  readonly hidden = computed(() => (this.data()?.tokens ?? []).filter(k => k.choice === 'HIDDEN'));
  chain = 'BSC';
  address = '';
  label = '';
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.timer) {
        clearTimeout(this.timer);
      }
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.service.wallets().subscribe({
      next: d => this.data.set(d),
      error: () => this.error.set(this.i18n.t('common.loadFailed'))
    });
  }

  money(v: number): string {
    return this.i18n.money(v, 'EUR');
  }

  lastError(code: string): string {
    const key = `crypto.wallets.lastError.${code}` as MessageKey;
    return this.i18n.has(key) ? this.i18n.t(key) : this.i18n.t('crypto.wallets.lastError.other', {code});
  }

  add(): void {
    if (this.busy()) {
      return;
    }
    const address = this.address.trim();
    this.reset();
    if (!WALLET_ADDRESS.test(address)) {
      this.addressInvalid.set(true);
      this.error.set(this.i18n.t('crypto.wallets.error.WALLET_ADDRESS'));
      return;
    }
    this.busy.set(true);
    this.service.addWallet({chain: this.chain, address, label: this.label.trim() || null}).subscribe({
      next: w => {
        this.busy.set(false);
        this.address = '';
        this.label = '';
        this.status.set(this.i18n.t('crypto.wallets.added', {label: w.label}));
        this.load();
        // the first reading runs on the server now
        this.timer = setTimeout(() => {
          this.timer = null;
          this.load();
          this.changed.emit();
        }, FIRST_READING_MS);
      },
      error: e => this.fail(e)
    });
  }

  /** why a token is not counted, in words */
  verdictText(k: WalletToken): string {
    if (k.choice === 'SPAM' || k.choice === 'HIDDEN') {
      return this.i18n.t(k.choice === 'SPAM' ? 'crypto.wallets.tokens.verdict.markedSpam' : 'crypto.wallets.tokens.verdict.hidden');
    }
    const reason = `crypto.wallets.tokens.reason.${k.reason}` as MessageKey;
    if (k.verdict === 'SPAM' && k.reason && this.i18n.has(reason)) {
      return this.i18n.t(reason);
    }
    const key = `crypto.wallets.tokens.verdict.${k.verdict ?? 'PENDING'}` as MessageKey;
    return this.i18n.has(key) ? this.i18n.t(key) : String(k.verdict);
  }

  choose(k: WalletToken, choice: TokenChoice | null): void {
    if (this.busy()) {
      return;
    }
    this.reset();
    this.busy.set(true);
    this.service.chooseToken(k.contract, choice).subscribe({
      next: () => {
        this.busy.set(false);
        this.status.set(this.i18n.t(choice === 'WHITELIST' ? 'crypto.wallets.tokens.done.whitelist'
          : choice === 'SPAM' ? 'crypto.wallets.tokens.done.spam' : choice === 'HIDDEN' ? 'crypto.wallets.tokens.done.hidden'
            : 'crypto.wallets.tokens.done.reset', {symbol: k.symbol}));
        this.load();
        // a token counted now is read and priced by the server in the background
        this.timer = setTimeout(() => {
          this.timer = null;
          this.load();
          this.changed.emit();
        }, FIRST_READING_MS);
      },
      error: e => this.fail(e)
    });
  }

  refresh(): void {
    if (this.busy()) {
      return;
    }
    this.reset();
    this.busy.set(true);
    this.service.refreshWallets().subscribe({
      next: d => {
        this.busy.set(false);
        this.data.set(d);
        const failed = d.wallets.filter(w => w.lastError).length;
        this.status.set(failed ? this.i18n.t('crypto.wallets.refreshed.some', {failed})
          : this.i18n.t('crypto.wallets.refreshed'));
        this.changed.emit();
      },
      error: e => this.fail(e)
    });
  }

  remove(w: CryptoWallet): void {
    this.busy.set(true);
    this.service.deleteWallet(w.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.reset();
        this.status.set(this.i18n.t('crypto.wallets.deleted', {label: w.label}));
        this.load();
        this.changed.emit();
      },
      error: e => this.fail(e)
    });
  }

  private reset(): void {
    this.confirming.set(null);
    this.addressInvalid.set(false);
    this.error.set('');
    this.status.set('');
  }

  private fail(e: unknown): void {
    this.busy.set(false);
    const code = apiErrorCode(e);
    const key = `crypto.wallets.error.${code}` as MessageKey;
    this.error.set(code && this.i18n.has(key) ? this.i18n.t(key, {max: this.labelMax}) : apiErrorText(this.i18n, e));
  }
}
