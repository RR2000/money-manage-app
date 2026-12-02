import {Component, inject, OnInit, output, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {IconComponent} from '../ui/icon.component';
import {apiErrorCode} from '../i18n/api-errors';
import {TransferMatch, TransferRule, TransferRuleKind, TransfersOverview, TransfersService} from './transfers.service';

/**
 * Transfers, on the accounts page: money moved between the user's own accounts (another bank, a savings pocket,
 * himself) and money sent to a broker are neither spending nor income. The app finds them; here: how many, the names
 * it recognised as his, his rules on top (a text or a counterparty that is his own account, an investment, or not a
 * transfer), and "find them again". A single movement is changed from its row in the movements.
 */
@Component({
  selector: 'app-transfers',
  imports: [FormsModule, TPipe, IconComponent],
  template: `
    <section class="card" aria-labelledby="transfers-title">
      <div class="card-head">
        <h2 id="transfers-title">{{ 'transfers.title' | t }}</h2>
        <button type="button" class="btn" (click)="detect()" [disabled]="busy()">
          <app-icon name="sync"/>{{ (busy() ? 'common.wait' : 'transfers.detect') | t }}</button>
      </div>
      <p class="note"><app-icon name="info"/><span>{{ 'transfers.how' | t }}</span></p>
      <p class="status" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>
      @if (data(); as d) {
        <p class="counts">{{ 'transfers.counts' | t: {own: d.own, investment: d.investment} }}
          @if (d.byHand) { · {{ 'transfers.byHand' | t: {count: d.byHand} }} }</p>
        @if (d.ownNames.length) {
          <p class="small">{{ 'transfers.names' | t: {names: d.ownNames.join(', ')} }}</p>
        }
        <h3>{{ 'transfers.rules' | t }}</h3>
        @if (d.rules.length) {
          <ul class="rules">
            @for (r of d.rules; track r.id) {
              <li>
                <span class="p">"{{ r.pattern }}"</span>
                <span class="k">{{ matchLabel(r) }} → {{ kindLabel(r.kind) }}@if (r.validFrom) { · {{ 'transfers.validFrom.short' | t: {date: i18n.date(r.validFrom)} }}}</span>
                <button type="button" class="btn small" (click)="remove(r)" [disabled]="busy()">
                  <app-icon name="trash"/>{{ 'transfers.rule.delete' | t }}<span class="sr-only"> {{ r.pattern }}</span></button>
              </li>
            }
          </ul>
        } @else {
          <p class="small">{{ 'transfers.rules.none' | t }}</p>
        }
        <form class="form" novalidate (ngSubmit)="add()">
          <div class="field grow">
            <label for="tr-pattern">{{ 'transfers.field.pattern' | t }}</label>
            <input id="tr-pattern" name="pattern" [(ngModel)]="pattern" maxlength="100" autocomplete="off"
                   spellcheck="false" [placeholder]="'transfers.placeholder.pattern' | t">
          </div>
          <div class="field">
            <label for="tr-match">{{ 'transfers.field.match' | t }}</label>
            <select id="tr-match" name="match" [(ngModel)]="match">
              <option value="NAME">{{ 'transfers.match.NAME' | t }}</option>
              <option value="TEXT">{{ 'transfers.match.TEXT' | t }}</option>
            </select>
          </div>
          <div class="field">
            <label for="tr-kind">{{ 'transfers.field.kind' | t }}</label>
            <select id="tr-kind" name="kind" [(ngModel)]="kind">
              <option value="OWN">{{ 'transfers.kind.OWN' | t }}</option>
              <option value="INVESTMENT">{{ 'transfers.kind.INVESTMENT' | t }}</option>
              <option value="NONE">{{ 'transfers.kind.NONE' | t }}</option>
            </select>
          </div>
          <div class="field">
            <label for="tr-from">{{ 'transfers.field.validFrom' | t }}</label>
            <input id="tr-from" name="validFrom" type="date" [(ngModel)]="validFrom">
          </div>
          <div class="buttons">
            <button type="submit" class="btn primary" [disabled]="busy()">
              <app-icon name="plus"/>{{ 'transfers.rule.add' | t }}</button>
          </div>
          @if (error()) {<p class="alert" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>}
        </form>
      } @else if (failed()) {
        <p class="alert" role="alert"><app-icon name="error"/><span>{{ 'common.failed' | t }}</span></p>
      }
    </section>`,
  styles: [`
    .note { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; font-size: .82rem; color: var(--muted);
      --icon-size: 15px; }
    .status { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--good); font-weight: 600; }
    .status:empty { display: none; }
    .counts { margin: 10px 0 0; font-weight: 600; }
    .small { margin: 6px 0 0; font-size: .85rem; color: var(--muted); overflow-wrap: anywhere; }
    h3 { margin: 16px 0 0; font-size: 1rem; }
    .rules { list-style: none; margin: 6px 0 0; padding: 0; }
    .rules li { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; padding: 8px 0;
      border-bottom: 1px solid var(--line); }
    .rules .p { font-weight: 600; overflow-wrap: anywhere; min-width: 0; }
    .rules .k { flex: 1 1 12rem; font-size: .85rem; color: var(--muted); }
    .form { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; margin-top: 12px; }
    .field { display: grid; gap: 4px; min-width: 0; }
    .field.grow { flex: 1 1 14rem; }
    label { font-size: .84rem; font-weight: 600; }
    .field input, .field select { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; font-size: 1rem;
      border-radius: 8px; }
    .buttons { display: flex; gap: 8px; }
    .alert { flex-basis: 100%; display: flex; gap: 6px; align-items: flex-start; margin: 0; color: var(--bad);
      font-weight: 600; }
  `]
})
export class TransfersComponent implements OnInit {
  private service = inject(TransfersService);
  readonly i18n = inject(I18nService);
  /** the transfers changed: the page reads its accounts again (balances and totals leave them out) */
  readonly changed = output<void>();
  readonly data = signal<TransfersOverview | null>(null);
  readonly failed = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = signal('');
  pattern = '';
  match: TransferMatch = 'NAME';
  kind: TransferRuleKind = 'OWN';
  /** optional: the rule counts from this day on */
  validFrom = '';

  ngOnInit(): void {
    this.service.overview().subscribe({
      next: d => this.data.set(d),
      error: () => this.failed.set(true)
    });
  }

  matchLabel(r: TransferRule): string {
    return this.i18n.t(`transfers.match.${r.match}` as MessageKey);
  }

  kindLabel(kind: TransferRuleKind): string {
    return this.i18n.t(`transfers.kind.${kind}` as MessageKey);
  }

  detect(): void {
    this.run(this.service.detect(), () => this.status.set(this.i18n.t('transfers.detected')));
  }

  add(): void {
    const pattern = this.pattern.trim();
    if (pattern.length < 2) {
      this.error.set(this.i18n.t('transfers.error.PATTERN_INVALID'));
      return;
    }
    this.run(this.service.addRule({pattern, match: this.match, kind: this.kind, validFrom: this.validFrom || null}), () => {
      this.pattern = '';
      this.validFrom = '';
      this.status.set(this.i18n.t('transfers.rule.added', {pattern}));
    });
  }

  remove(r: TransferRule): void {
    this.run(this.service.deleteRule(r.id), () => this.status.set(this.i18n.t('transfers.rule.deleted', {pattern: r.pattern})));
  }

  private run(call: ReturnType<TransfersService['detect']>, done: () => void): void {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    call.subscribe({
      next: d => {
        this.busy.set(false);
        this.data.set(d);
        done();
        this.changed.emit();
      },
      error: e => {
        this.busy.set(false);
        const code = apiErrorCode(e);
        const key = `transfers.error.${code}` as MessageKey;
        this.error.set(code && this.i18n.has(key) ? this.i18n.t(key) : this.i18n.t('common.failed'));
      }
    });
  }
}
