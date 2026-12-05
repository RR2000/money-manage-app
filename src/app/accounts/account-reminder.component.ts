import {Component, computed, effect, inject, input, output, signal, untracked} from '@angular/core';
import {RouterLink} from '@angular/router';
import {AccountReminder, AccountsService, REMINDER_MAX_DAYS} from './accounts.service';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {IconComponent} from '../ui/icon.component';

/**
 * The reminder to import a new statement into an account fed by files, on its page: where it stands (due: the newest
 * movement is older than its days, with the way to the import), and the choice: on or off, after how many days.
 */
@Component({
  selector: 'app-account-reminder',
  imports: [RouterLink, TPipe, IconComponent],
  template: `
    @let r = reminder();
    <fieldset class="reminder" [disabled]="saving()">
      <legend>{{ 'account.reminder.title' | t }}</legend>
      <p class="state" [class.due]="r.due">
        <app-icon [name]="r.due ? 'warn' : r.enabled ? 'calendar' : 'info'"/>
        <span>{{ stateText() }}</span>
      </p>
      @if (r.due) {
        <a class="btn primary" routerLink="/import" [queryParams]="r.kind ? {type: r.kind} : null">
          <app-icon name="import"/>{{ 'account.reminder.import' | t }}</a>
      }
      <label class="check"><input type="checkbox" name="reminderEnabled" [checked]="enabled()"
                                  (change)="enabled.set($any($event.target).checked)">
        <span>{{ 'account.reminder.enabled' | t }}</span></label>
      <div class="field">
        <label for="reminder-days">{{ 'account.reminder.days' | t }}</label>
        <input id="reminder-days" name="reminderDays" type="number" inputmode="numeric" min="1" [max]="maxDays" step="1"
               [value]="days()" (input)="days.set(+$any($event.target).value)" [disabled]="!enabled()"
               [attr.aria-invalid]="invalid()" aria-describedby="reminder-days-hint">
        <p class="small muted" id="reminder-days-hint">{{ 'account.reminder.daysHint' | t: {max: maxDays} }}</p>
      </div>
      @if (r.automatic) {
        <p class="small muted">{{ 'account.reminder.auto' | t }}</p>
      }
      <div class="act">
        <button type="button" class="btn" (click)="save()" [disabled]="!changed() || invalid()">
          {{ (saving() ? 'account.reminder.saving' : 'common.save') | t }}</button>
        @if (saved()) {
          <span class="small" role="status"><app-icon name="ok"/>{{ 'account.reminder.saved' | t }}</span>
        }
      </div>
      @if (error()) {
        <p class="error" role="alert"><app-icon name="error"/><span>{{ 'account.reminder.error' | t }}</span></p>
      }
    </fieldset>
  `,
  styles: [`
    :host { display: block; padding-bottom: 16px; margin-bottom: 16px; border-bottom: 1px solid var(--line); }
    .reminder { border: 0; padding: 0; margin: 0; display: grid; gap: 10px; min-width: 0; }
    legend { font-weight: 600; padding: 0; margin-bottom: 4px; }
    .state { display: flex; gap: 8px; align-items: flex-start; margin: 0; }
    .state.due { color: var(--warn); font-weight: 500; }
    .reminder > .btn { justify-self: start; }
    .check { display: flex; gap: 10px; align-items: center; min-height: 44px; font-weight: 500; }
    .field { display: grid; gap: 4px; min-width: 0; max-width: 360px; }
    .field label { font-weight: 500; }
    .field input { width: 8em; min-height: 44px; padding: 8px 10px; font-size: 1rem; }
    .field input:disabled { opacity: .6; }
    .field input[aria-invalid="true"] { border-color: var(--bad); border-width: 2px; }
    .act { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
    .act [role=status] { display: inline-flex; gap: 6px; align-items: center; color: var(--good); }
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
  readonly days = signal(30);
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly error = signal(false);

  readonly invalid = computed(() => this.enabled()
    && (!Number.isInteger(this.days()) || this.days() < 1 || this.days() > REMINDER_MAX_DAYS));
  readonly changed = computed(() => {
    const r = this.reminder();
    return this.enabled() !== r.enabled || (this.enabled() && this.days() !== r.days) || r.automatic;
  });

  readonly stateText = computed(() => {
    const r = this.reminder();
    const date = this.i18n.date(r.lastDate);
    if (r.due) {
      return this.i18n.t('account.reminder.due', {date, days: r.daysSince ?? 0});
    }
    if (!r.enabled) {
      return this.i18n.t('account.reminder.off');
    }
    return this.i18n.t(r.days === 1 ? 'account.reminder.on.one' : 'account.reminder.on', {date, days: r.days});
  });

  constructor() {
    effect(() => {
      const r = this.reminder();
      untracked(() => {
        this.enabled.set(r.enabled);
        this.days.set(r.days);
      });
    });
  }

  save(): void {
    this.saving.set(true);
    this.saved.set(false);
    this.error.set(false);
    this.service.setReminder(this.reminder().accountId, this.enabled(), this.enabled() ? this.days() : null).subscribe({
      next: r => {
        this.saving.set(false);
        this.saved.set(true);
        this.changedReminder.emit(r);
      },
      error: () => {
        this.saving.set(false);
        this.error.set(true);
      }
    });
  }
}
