import {Component, computed, effect, inject, input, output, signal, untracked} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {AccountReminder, AccountsService, REMINDER_MAX_DAYS} from './accounts.service';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {IconComponent} from '../ui/icon.component';

/**
 * The reminder to import a new statement into an account fed by files, on its page: where it stands (due: not
 * brought up to date for longer than its days, with the way to the import), and the choice: on or off, after how
 * many days. Save only after a real change; the answer said in words.
 */
@Component({
  selector: 'app-account-reminder',
  imports: [FormsModule, RouterLink, TPipe, IconComponent],
  template: `
    @let r = reminder();
    <form class="reminder" novalidate (ngSubmit)="save()">
      <h3>{{ 'account.reminder.title' | t }}</h3>
      <p class="state" [class.due]="r.due">
        <app-icon [name]="r.due ? 'warn' : r.enabled ? 'calendar' : 'info'"/>
        <span>{{ stateText() }}</span>
      </p>
      @if (r.due) {
        <a class="btn primary" routerLink="/import" [queryParams]="r.kind ? {type: r.kind} : null">
          <app-icon name="import"/>{{ 'account.reminder.import' | t }}</a>
      }
      <label class="check"><input type="checkbox" name="reminderEnabled" [ngModel]="enabled()"
                                  (ngModelChange)="enabled.set($event); saved.set(false)" [disabled]="busy()">
        <span>{{ 'account.reminder.enabled' | t }}</span></label>
      <div class="field">
        <label for="reminder-days">{{ 'account.reminder.days' | t }}</label>
        <input id="reminder-days" name="reminderDays" type="text" inputmode="numeric" autocomplete="off"
               [ngModel]="daysText()" (ngModelChange)="daysText.set($event); saved.set(false)"
               [disabled]="!enabled() || busy()" [attr.aria-invalid]="invalid()"
               [attr.aria-describedby]="invalid() ? 'reminder-days-err reminder-days-hint' : 'reminder-days-hint'">
        @if (invalid()) {
          <p class="ferr" id="reminder-days-err"><app-icon name="error"/>{{ 'account.reminder.daysError' | t: {max: maxDays} }}</p>
        }
        <p class="small muted" id="reminder-days-hint">{{ 'account.reminder.daysHint' | t: {max: maxDays} }}</p>
      </div>
      @if (r.automatic && r.enabled) {
        <p class="small muted">{{ 'account.reminder.auto' | t }}</p>
      }
      <div class="act">
        <button type="submit" class="btn primary" [disabled]="busy() || !changed() || invalid()">
          {{ (busy() ? 'common.wait' : 'common.save') | t }}</button>
        <p class="status" role="status" aria-live="polite">@if (saved()) {<app-icon name="ok"/><span>{{ 'account.reminder.saved' | t }}</span>}</p>
      </div>
      @if (error()) {
        <p class="error" role="alert"><app-icon name="error"/><span>{{ 'account.reminder.error' | t }}</span></p>
      }
    </form>
  `,
  styles: [`
    :host { display: block; padding-bottom: 16px; margin-bottom: 16px; border-bottom: 1px solid var(--line); }
    .reminder { display: grid; gap: 10px; min-width: 0; }
    h3 { font-size: 1rem; margin: 0; }
    .state { display: flex; gap: 8px; align-items: flex-start; margin: 0; }
    .state app-icon { margin-top: 2px; }
    .state.due { color: var(--warn); font-weight: 500; }
    .reminder > .btn { justify-self: start; }
    .check { display: flex; gap: 10px; align-items: flex-start; min-height: 44px; padding-top: 10px; font-weight: 500; }
    .check input { margin-top: 3px; flex: none; }
    .field { display: grid; gap: 4px; min-width: 0; max-width: 360px; }
    .field label { font-weight: 500; }
    .field input { width: 8em; min-height: 44px; padding: 8px 10px; font-size: 1rem; }
    .field input:disabled { opacity: .6; }
    .field input[aria-invalid="true"] { border-color: var(--bad); border-width: 2px; }
    .ferr { display: flex; gap: 6px; align-items: center; margin: 0; color: var(--bad); font-size: .85rem; }
    .act { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
    .status { display: inline-flex; gap: 6px; align-items: center; margin: 0; color: var(--good); }
    .status:empty { display: none; }
    .small { font-size: .85rem; margin: 0; }
    .error { display: flex; gap: 8px; align-items: center; margin: 0; color: var(--bad); }
  `]
})
export class AccountReminderComponent {
  readonly reminder = input.required<AccountReminder>();
  readonly changedReminder = output<AccountReminder>();

  private i18n = inject(I18nService);
  private service = inject(AccountsService);
  readonly maxDays = REMINDER_MAX_DAYS;

  readonly enabled = signal(false);
  /** the days as typed: never rewritten while typing */
  readonly daysText = signal('30');
  readonly busy = signal(false);
  readonly saved = signal(false);
  readonly error = signal(false);

  /** the days typed, null when not a whole number from 1 to the most */
  readonly days = computed(() => {
    const text = this.daysText().trim();
    const n = /^\d{1,3}$/.test(text) ? Number(text) : NaN;
    return n >= 1 && n <= REMINDER_MAX_DAYS ? n : null;
  });
  readonly invalid = computed(() => this.enabled() && this.days() === null);
  readonly changed = computed(() => {
    const r = this.reminder();
    return this.enabled() !== r.enabled || (this.enabled() && this.days() !== r.days);
  });

  readonly stateText = computed(() => {
    const r = this.reminder();
    const date = this.i18n.date(r.since);
    if (r.due) {
      return this.i18n.t('account.reminder.due', {date, days: r.daysSince ?? 0});
    }
    if (!r.enabled) {
      return this.i18n.t(r.automatic ? 'account.reminder.offOld' : 'account.reminder.off');
    }
    return this.i18n.t(r.days === 1 ? 'account.reminder.on.one' : 'account.reminder.on', {date, days: r.days});
  });

  constructor() {
    effect(() => {
      const r = this.reminder();
      untracked(() => {
        this.enabled.set(r.enabled);
        this.daysText.set(String(r.days));
      });
    });
  }

  save(): void {
    if (this.busy() || !this.changed() || this.invalid()) {
      return;
    }
    this.busy.set(true);
    this.saved.set(false);
    this.error.set(false);
    this.service.setReminder(this.reminder().accountId, this.enabled(), this.enabled() ? this.days() : null).subscribe({
      next: r => {
        this.busy.set(false);
        this.saved.set(true);
        this.changedReminder.emit(r);
      },
      error: () => {
        this.busy.set(false);
        this.error.set(true);
      }
    });
  }
}
