import {afterNextRender, Component, ElementRef, inject, Injector, OnInit, signal} from '@angular/core';
import {HttpErrorResponse} from '@angular/common/http';
import {FormsModule} from '@angular/forms';
import {CostsService, PlannedExpense, PlannedExpenses} from './costs.service';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {IconComponent} from '../ui/icon.component';
import {LoadState, LoadStateComponent} from '../ui/load-state.component';
import {apiErrorCode} from '../i18n/api-errors';

type Field = 'name' | 'amount' | 'referenceMonth' | 'everyYears' | 'nextDue';

interface Draft {
  id: number | null;
  name: string;
  amount: string | number | null;
  referenceMonth: string;
  everyYears: string | number | null;
  nextDue: string;
}

/** the codes of a 400 and the field they go next to (none: under the form) */
const SERVER_ERRORS: Record<string, { key: MessageKey; field?: Field }> = {
  NAME_REQUIRED: {key: 'planned.error.name', field: 'name'},
  NAME_TOO_LONG: {key: 'planned.error.nameTooLong', field: 'name'},
  AMOUNT_REQUIRED: {key: 'planned.error.amount', field: 'amount'},
  AMOUNT_RANGE: {key: 'planned.error.amount', field: 'amount'},
  PLANNED_REFERENCE: {key: 'planned.error.month', field: 'referenceMonth'},
  DATE_IN_FUTURE: {key: 'planned.error.future', field: 'referenceMonth'},
  PLANNED_EVERY_YEARS: {key: 'planned.error.years', field: 'everyYears'},
  PLANNED_NEXT_DUE: {key: 'planned.error.month', field: 'nextDue'},
  DATE_RANGE: {key: 'planned.error.range', field: 'nextDue'},
  TOO_MANY: {key: 'planned.error.tooMany'}
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_NAME = 200;

/** the same checks as the server, so the error is written next to the field before sending */
export function checkPlanned(d: Draft, thisMonth: string): Partial<Record<Field, MessageKey>> {
  const errors: Partial<Record<Field, MessageKey>> = {};
  const name = d.name.trim();
  if (!name) {
    errors.name = 'planned.error.name';
  } else if (name.length > MAX_NAME) {
    errors.name = 'planned.error.nameTooLong';
  }
  const amount = d.amount === null ? '' : String(d.amount).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) > 1e12) {
    errors.amount = 'planned.error.amount';
  }
  if (!MONTH.test(d.referenceMonth)) {
    errors.referenceMonth = 'planned.error.month';
  } else if (d.referenceMonth > thisMonth) {
    errors.referenceMonth = 'planned.error.future';
  }
  const years = d.everyYears === null || d.everyYears === '' ? NaN : Number(d.everyYears);
  if (!Number.isInteger(years) || years < 1 || years > 100) {
    errors.everyYears = 'planned.error.years';
  }
  if (!MONTH.test(d.nextDue)) {
    errors.nextDue = 'planned.error.month';
  }
  return errors;
}

/**
 * On the fixed costs page: the planned expenses, big costs that come back every few years (a car, a roof). Each says how
 * often, when it is next due, its amount then (indexed with the real Italian inflation) and what to set aside every
 * month for it; the totals on top. Add, change and delete in the section, with the errors next to the field and
 * delete asking first in the row.
 */
@Component({
  selector: 'app-planned-expenses',
  imports: [FormsModule, TPipe, IconComponent, LoadStateComponent],
  template: `
    <section class="card" aria-labelledby="planned-title">
      <div class="card-head">
        <h2 id="planned-title">{{ 'planned.title' | t }}</h2>
        @if (state() === 'ready' && !form()) {
          <button type="button" class="btn" (click)="add()"><app-icon name="plus"/>{{ 'planned.add' | t }}</button>
        }
      </div>
      <p class="status" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>

      @if (form(); as f) {
        <form class="form two" novalidate (ngSubmit)="save()" (keydown.escape)="close()">
          <h3>{{ f.id === null ? ('planned.new' | t) : ('planned.edit' | t: {name: f.name}) }}</h3>
          <div class="field full">
            <label for="planned-name">{{ 'planned.field.name' | t }}</label>
            <input id="planned-name" name="name" [(ngModel)]="draft.name" maxlength="200" autocomplete="off"
                   [placeholder]="'planned.placeholder.name' | t" [attr.aria-invalid]="!!errors().name"
                   [attr.aria-describedby]="errors().name ? 'planned-name-err' : null">
            @if (errors().name; as e) {<p class="ferr" id="planned-name-err"><app-icon name="error"/>{{ e | t }}</p>}
          </div>
          <div class="field">
            <label for="planned-amount">{{ 'planned.field.amount' | t }}</label>
            <input id="planned-amount" name="amount" type="number" inputmode="decimal" min="0" step="any"
                   [(ngModel)]="draft.amount" [attr.aria-invalid]="!!errors().amount"
                   [attr.aria-describedby]="errors().amount ? 'planned-amount-err' : null">
            @if (errors().amount; as e) {<p class="ferr" id="planned-amount-err"><app-icon name="error"/>{{ e | t }}</p>}
          </div>
          <div class="field">
            <label for="planned-ref">{{ 'planned.field.referenceMonth' | t }}</label>
            <input id="planned-ref" name="referenceMonth" type="month" min="1900-01" [max]="month()"
                   [(ngModel)]="draft.referenceMonth" [attr.aria-invalid]="!!errors().referenceMonth"
                   [attr.aria-describedby]="'planned-ref-hint' + (errors().referenceMonth ? ' planned-ref-err' : '')">
            <p class="hint" id="planned-ref-hint">{{ 'planned.hint.referenceMonth' | t }}</p>
            @if (errors().referenceMonth; as e) {<p class="ferr" id="planned-ref-err"><app-icon name="error"/>{{ e | t }}</p>}
          </div>
          <div class="field">
            <label for="planned-years">{{ 'planned.field.everyYears' | t }}</label>
            <input id="planned-years" name="everyYears" type="number" inputmode="numeric" min="1" max="100" step="1"
                   [(ngModel)]="draft.everyYears" [attr.aria-invalid]="!!errors().everyYears"
                   [attr.aria-describedby]="errors().everyYears ? 'planned-years-err' : null">
            @if (errors().everyYears; as e) {<p class="ferr" id="planned-years-err"><app-icon name="error"/>{{ e | t }}</p>}
          </div>
          <div class="field">
            <label for="planned-due">{{ 'planned.field.nextDue' | t }}</label>
            <input id="planned-due" name="nextDue" type="month" min="1900-01" [(ngModel)]="draft.nextDue"
                   [attr.aria-invalid]="!!errors().nextDue"
                   [attr.aria-describedby]="'planned-due-hint' + (errors().nextDue ? ' planned-due-err' : '')">
            <p class="hint" id="planned-due-hint">{{ 'planned.hint.nextDue' | t }}</p>
            @if (errors().nextDue; as e) {<p class="ferr" id="planned-due-err"><app-icon name="error"/>{{ e | t }}</p>}
          </div>
          @if (formError()) {<p class="alert full" role="alert"><app-icon name="error"/><span>{{ formError() }}</span></p>}
          <div class="buttons">
            <button type="submit" class="btn primary" [disabled]="busy()">{{ (busy() ? 'common.wait' : 'common.save') | t }}</button>
            <button type="button" class="btn" (click)="close()" [disabled]="busy()">{{ 'common.cancel' | t }}</button>
          </div>
        </form>
      }

      @if (state() === 'ready' && data(); as d) {
        @if (d.items.length) {
          <p class="totals">{{ 'planned.total.monthly' | t: {amount: money(d.monthlySetAside)} }} · {{ 'planned.total.yearly' | t: {amount: money(d.yearly)} }}</p>
          <ul class="items">
            @for (p of d.items; track p.id) {
              <li>
                <span class="name">{{ p.name }}</span>
                <span class="amt">{{ 'planned.aside' | t: {amount: money(p.monthlySetAside, 2)} }}</span>
                <span class="meta">{{ every(p) }} · {{ 'planned.next' | t: {month: i18n.month(p.dueMonth)} }}
                  · {{ 'planned.atDue' | t: {amount: money(p.amountAtDue)} }}</span>
                <span class="meta">{{ 'planned.from' | t: {amount: money(p.amount), month: i18n.month(p.referenceMonth), today: money(p.amountToday)} }}</span>
                @if (confirming() === p.id) {
                  <div class="confirm" role="group" [attr.aria-label]="'planned.delete.q' | t: {name: p.name}">
                    <span class="q"><app-icon name="warn"/>{{ 'planned.delete.q' | t: {name: p.name} }}</span>
                    <span class="btns">
                      <button type="button" class="btn danger" (click)="remove(p)" [disabled]="deleting()">
                        <app-icon name="trash"/>{{ (deleting() ? 'common.wait' : 'planned.delete') | t }}</button>
                      <button type="button" class="btn" (click)="confirming.set(null)">{{ 'common.cancel' | t }}</button>
                    </span>
                    @if (deleteError()) {<p class="del-err" role="alert"><app-icon name="error"/><span>{{ 'common.failed' | t }}</span></p>}
                  </div>
                } @else {
                  <span class="acts">
                    <button type="button" class="btn small" (click)="edit(p)">
                      <app-icon name="edit"/>{{ 'planned.change' | t }}<span class="sr-only"> {{ p.name }}</span></button>
                    <button type="button" class="btn small" (click)="askDelete(p)">
                      <app-icon name="trash"/>{{ 'planned.delete' | t }}<span class="sr-only"> {{ p.name }}</span></button>
                  </span>
                }
              </li>
            }
          </ul>
          <p class="note"><app-icon name="info"/><span>{{ how(d) }}</span></p>
        } @else if (!form()) {
          <p class="small">{{ 'planned.none' | t }}</p>
        }
      } @else if (state() !== 'ready') {
        <app-load-state [state]="state()" (retry)="load()"/>
      }
    </section>`,
  styles: [`
    .status { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--good); font-weight: 600; }
    .status:empty { display: none; }
    .note { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; font-size: .82rem; color: var(--muted);
      --icon-size: 15px; }
    .note app-icon { margin-top: 1px; }
    .small { margin: 10px 0 0; font-size: .85rem; color: var(--muted); }
    .totals { margin: 10px 0 0; font-weight: 700; overflow-wrap: anywhere; }
    .items { list-style: none; margin: 8px 0 0; padding: 0; }
    .items li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; padding: 10px 0;
      border-bottom: 1px solid var(--line); align-items: baseline; }
    .items li:last-child { border-bottom: 0; }
    .name { font-weight: 600; overflow-wrap: anywhere; min-width: 0; }
    .amt { font-weight: 700; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .meta { grid-column: 1 / -1; font-size: .8rem; color: var(--muted); overflow-wrap: anywhere; }
    .acts, .confirm { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .btn.small { min-height: 36px; padding: 4px 12px; font-size: .84rem; --icon-size: 15px; }
    .confirm { padding: 10px 12px; border-radius: 10px; background: var(--warn-bg); }
    .confirm .q { display: flex; gap: 6px; align-items: center; font-weight: 600; flex: 1 1 14rem; min-width: 0;
      overflow-wrap: anywhere; --icon-size: 16px; }
    .confirm .q app-icon { color: var(--warn); }
    .btns { display: flex; flex-wrap: wrap; gap: 8px; }
    .confirm .btn.danger { background: var(--surface); }
    .del-err { flex-basis: 100%; display: flex; gap: 6px; align-items: center; margin: 0; color: var(--bad); font-weight: 600; }
    .form { display: grid; gap: 12px 16px; padding: 14px; margin-top: 12px; border-radius: 10px;
      border: 1px solid var(--accent); background: var(--surface-2); }
    .form.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .form h3 { grid-column: 1 / -1; margin: 0; font-size: 1rem; overflow-wrap: anywhere; }
    .full { grid-column: 1 / -1; }
    .field { display: grid; gap: 4px; align-content: start; min-width: 0; }
    .field label { font-size: .84rem; font-weight: 600; }
    .field input { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; font-size: 1rem; border-radius: 8px; }
    .field input[aria-invalid="true"] { border-color: var(--bad); border-width: 2px; }
    .hint { margin: 0; font-size: .78rem; color: var(--muted); }
    .ferr { display: flex; gap: 5px; align-items: flex-start; margin: 0; font-size: .82rem; color: var(--bad);
      font-weight: 600; --icon-size: 15px; }
    .alert { display: flex; gap: 6px; align-items: flex-start; margin: 0; color: var(--bad); font-weight: 600; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; grid-column: 1 / -1; }
    @media (max-width: 599px) {
      .form.two { grid-template-columns: minmax(0, 1fr); }
      .btn.small { min-height: 44px; }
    }
  `]
})
export class PlannedExpensesComponent implements OnInit {
  readonly i18n = inject(I18nService);
  private service = inject(CostsService);
  private host = inject(ElementRef<HTMLElement>);
  private injector = inject(Injector);

  readonly state = signal<LoadState>('loading');
  readonly data = signal<PlannedExpenses | null>(null);
  readonly form = signal<Draft | null>(null);
  readonly errors = signal<Partial<Record<Field, MessageKey>>>({});
  readonly formError = signal('');
  readonly busy = signal(false);
  readonly status = signal('');
  readonly confirming = signal<number | null>(null);
  readonly deleting = signal(false);
  readonly deleteError = signal(false);
  /** the form binds to a plain object (ngModel); `form` says it is open */
  draft: Draft = PlannedExpensesComponent.empty();

  private static empty(): Draft {
    return {id: null, name: '', amount: '', referenceMonth: '', everyYears: '', nextDue: ''};
  }

  ngOnInit(): void {
    this.load();
  }

  /** after a change the list stays on screen while it is read again */
  load(): void {
    if (!this.data()) {
      this.state.set('loading');
    }
    this.service.plannedExpenses().subscribe({
      next: answer => {
        this.data.set(answer);
        this.state.set('ready');
      },
      error: () => this.state.set('error')
    });
  }

  /** this month, yyyy-MM: the server's, or the device's before the first answer */
  month(): string {
    const d = this.data();
    if (d) {
      return d.month;
    }
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  money(value: number, decimals = 0): string {
    return this.i18n.money(value, 'EUR', decimals);
  }

  every(p: PlannedExpense): string {
    return p.everyYears === 1 ? this.i18n.t('planned.every.one') : this.i18n.t('planned.every', {count: p.everyYears});
  }

  how(d: PlannedExpenses): string {
    const rate = this.i18n.number(d.inflationRate, 1);
    return d.indexLastMonth ? this.i18n.t('planned.how', {month: this.i18n.month(d.indexLastMonth), rate})
      : this.i18n.t('planned.how.noData', {rate});
  }

  add(): void {
    this.open(PlannedExpensesComponent.empty());
  }

  edit(p: PlannedExpense): void {
    this.open({id: p.id, name: p.name, amount: p.amount, referenceMonth: p.referenceMonth, everyYears: p.everyYears,
      nextDue: p.nextDue});
  }

  private open(draft: Draft): void {
    this.confirming.set(null);
    this.status.set('');
    this.errors.set({});
    this.formError.set('');
    this.draft = draft;
    this.form.set(draft);
    afterNextRender(() => {
      const field = this.host.nativeElement.querySelector('#planned-name') as HTMLElement | null;
      field?.focus();
      field?.closest('form')?.scrollIntoView?.({block: 'nearest', behavior: 'smooth'});
    }, {injector: this.injector});
  }

  close(): void {
    if (!this.busy()) {
      this.form.set(null);
      this.errors.set({});
      this.formError.set('');
    }
  }

  save(): void {
    const d = this.draft;
    const errors = checkPlanned(d, this.month());
    this.errors.set(errors);
    this.formError.set('');
    if (Object.keys(errors).length) {
      this.focusError();
      return;
    }
    this.busy.set(true);
    this.service.savePlanned(d.id, {name: d.name.trim(), amount: Number(d.amount), referenceMonth: d.referenceMonth,
      everyYears: Number(d.everyYears), nextDue: d.nextDue}).subscribe({
      next: saved => {
        this.busy.set(false);
        this.form.set(null);
        this.status.set(this.i18n.t(d.id === null ? 'planned.saved.new' : 'planned.saved', {name: saved.name}));
        this.load();
      },
      error: (err: HttpErrorResponse) => {
        this.busy.set(false);
        const known = err.status === 400 ? SERVER_ERRORS[apiErrorCode(err) ?? ''] : undefined;
        if (known?.field) {
          this.errors.set({[known.field]: known.key});
          this.focusError();
        } else if (known) {
          this.formError.set(this.i18n.t(known.key));
        } else {
          this.formError.set(err.status === 0 ? this.i18n.t('common.unreachable')
            : err.status === 404 ? this.i18n.t('planned.error.gone') : this.i18n.t('common.failed'));
        }
      }
    });
  }

  askDelete(p: PlannedExpense): void {
    this.close();
    this.status.set('');
    this.deleteError.set(false);
    this.confirming.set(p.id);
  }

  remove(p: PlannedExpense): void {
    this.deleting.set(true);
    this.deleteError.set(false);
    this.service.deletePlanned(p.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.confirming.set(null);
        this.status.set(this.i18n.t('planned.deleted', {name: p.name}));
        this.load();
      },
      error: () => {
        this.deleting.set(false);
        this.deleteError.set(true);
      }
    });
  }

  private focusError(): void {
    afterNextRender(() => {
      (this.host.nativeElement.querySelector('form [aria-invalid="true"]') as HTMLElement | null)?.focus();
    }, {injector: this.injector});
  }
}
