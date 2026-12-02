import {Component, inject, OnInit, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {IconComponent} from '../ui/icon.component';
import {apiErrorCode} from '../i18n/api-errors';
import {DEFAULT_ACCESS_AGE, PensionFund, PensionFundRequest, PensionService} from './pension.service';

interface Form {
  /** null: a new one */
  id: number | null;
  name: string;
  provider: string;
  accessAge: string;
  monthly: string;
}

/**
 * Pension funds, on the assets page: what each is worth (with what was paid in and the growth), whether that is an
 * estimate or the fund's statement, the age it opens at and what goes in every month (for FIRE), and its values over
 * time. In the net worth like any asset; FIRE does not count it before its access age.
 */
@Component({
  selector: 'app-pension-funds',
  imports: [FormsModule, TPipe, IconComponent],
  template: `
    <section class="card" aria-labelledby="pension-title">
      <div class="card-head">
        <h2 id="pension-title">{{ 'pension.title' | t }}</h2>
        @if (!form()) {
          <button type="button" class="btn" (click)="startNew()"><app-icon name="plus"/>{{ 'pension.add' | t }}</button>
        }
      </div>
      <p class="note"><app-icon name="info"/><span>{{ 'pension.how' | t }}</span></p>
      <p class="status" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>

      @if (form(); as f) {
        <form class="form two" novalidate (ngSubmit)="save()" (keydown.escape)="form.set(null)">
          <h3>{{ (f.id === null ? 'pension.new' : 'pension.edit') | t }}</h3>
          <div class="field">
            <label for="pf-name">{{ 'pension.field.name' | t }}</label>
            <input id="pf-name" name="name" [(ngModel)]="f.name" maxlength="100" autocomplete="off">
          </div>
          <div class="field">
            <label for="pf-provider">{{ 'pension.field.provider' | t }}</label>
            <input id="pf-provider" name="provider" [(ngModel)]="f.provider" maxlength="100" autocomplete="off">
          </div>
          <div class="field">
            <label for="pf-age">{{ 'pension.field.accessAge' | t }}</label>
            <input id="pf-age" name="accessAge" [(ngModel)]="f.accessAge" inputmode="numeric" autocomplete="off"
                   [placeholder]="defaultAge" aria-describedby="pf-age-hint">
            <p class="hint" id="pf-age-hint">{{ 'pension.hint.accessAge' | t: {age: defaultAge} }}</p>
          </div>
          <div class="field">
            <label for="pf-monthly">{{ 'pension.field.monthly' | t }}</label>
            <input id="pf-monthly" name="monthly" [(ngModel)]="f.monthly" inputmode="decimal" autocomplete="off"
                   aria-describedby="pf-monthly-hint">
            <p class="hint" id="pf-monthly-hint">{{ 'pension.hint.monthly' | t }}</p>
          </div>
          @if (error()) {<p class="alert full" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>}
          <div class="buttons">
            <button type="submit" class="btn primary" [disabled]="busy()">{{ (busy() ? 'common.wait' : 'common.save') | t }}</button>
            <button type="button" class="btn" (click)="form.set(null)" [disabled]="busy()">{{ 'common.cancel' | t }}</button>
          </div>
        </form>
      }

      @if (items().length) {
        <ul class="items">
          @for (p of items(); track p.id) {
            <li>
              <span class="name">{{ p.name }}@if (p.provider) {<span class="sub"> · {{ p.provider }}</span>}</span>
              <span class="amount">
                @if (p.value !== null) { {{ i18n.money(p.value, p.currency, 0) }} } @else { – }
                @if (p.estimate) {<span class="chip est">{{ 'pension.estimate' | t }}</span>}
              </span>
              <span class="meta">
                @if (p.contributed !== null && p.growth !== null) {
                  {{ 'pension.paid' | t: {paid: i18n.money(p.contributed, p.currency, 0), growth: i18n.signedMoney(p.growth, p.currency, 0)} }} ·
                }
                {{ 'pension.opens' | t: {age: p.accessAge ?? defaultAge} }}
                @if (p.monthlyContribution) { · {{ 'pension.monthly' | t: {amount: i18n.money(p.monthlyContribution, p.currency)} }} }
                @if (p.valueDay) { · {{ 'pension.on' | t: {date: i18n.date(p.valueDay)} }} }
              </span>
              @if (p.rows.length) {
                <details class="rows">
                  <summary>{{ 'pension.history' | t: {count: p.rows.length} }}</summary>
                  <ul>
                    @for (r of newestFirst(p); track r.day) {
                      <li><span>{{ i18n.date(r.day) }}</span>
                        <span>{{ i18n.money(r.value, p.currency) }}@if (r.contributed !== null) {<span class="sub"> · {{ 'pension.row.paid' | t: {paid: i18n.money(r.contributed, p.currency)} }}</span>}
                          @if (r.source === 'ESTIMATE') {<span class="chip est">{{ 'pension.estimate' | t }}</span>}</span></li>
                    }
                  </ul>
                </details>
              }
              @if (confirming() === p.id) {
                <div class="confirm" role="group" [attr.aria-label]="'pension.delete.ask' | t: {name: p.name}">
                  <span class="q"><app-icon name="warn"/>{{ 'pension.delete.ask' | t: {name: p.name} }}</span>
                  <button type="button" class="btn danger" (click)="remove(p)" [disabled]="busy()">
                    <app-icon name="trash"/>{{ (busy() ? 'common.wait' : 'pension.delete.yes') | t }}</button>
                  <button type="button" class="btn" (click)="confirming.set(null)">{{ 'common.cancel' | t }}</button>
                </div>
              } @else {
                <span class="acts">
                  <button type="button" class="btn small" (click)="startEdit(p)">
                    <app-icon name="edit"/>{{ 'pension.edit.button' | t }}<span class="sr-only"> {{ p.name }}</span></button>
                  <button type="button" class="btn small" (click)="confirming.set(p.id)">
                    <app-icon name="trash"/>{{ 'pension.delete' | t }}<span class="sr-only"> {{ p.name }}</span></button>
                </span>
              }
            </li>
          }
        </ul>
      } @else if (!form() && loaded()) {
        <p class="small">{{ 'pension.none' | t }}</p>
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
    .field input { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; font-size: 1rem; border-radius: 8px; }
    .hint { margin: 0; font-size: .78rem; color: var(--muted); }
    .alert { display: flex; gap: 6px; align-items: flex-start; margin: 0; color: var(--bad); font-weight: 600; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; grid-column: 1 / -1; }
    .items { list-style: none; margin: 8px 0 0; padding: 0; }
    .items > li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 12px; padding: 12px 0;
      border-bottom: 1px solid var(--line); align-items: baseline; }
    .items > li:last-child { border-bottom: 0; }
    .name { font-weight: 700; overflow-wrap: anywhere; }
    .sub { font-weight: 400; color: var(--muted); }
    .amount { font-weight: 700; text-align: right; }
    .meta, .rows, .acts, .confirm { grid-column: 1 / -1; }
    .meta { font-size: .8rem; color: var(--muted); }
    .chip.est { margin-left: 6px; font-weight: 500; font-style: italic; border: 1px dashed var(--line-strong);
      border-radius: 5px; padding: 0 6px; font-size: .72rem; color: var(--muted); }
    .rows summary { cursor: pointer; font-size: .85rem; min-height: 32px; display: flex; align-items: center; }
    .rows ul { list-style: none; margin: 4px 0 0; padding: 0; font-size: .85rem; }
    .rows li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; padding: 4px 0;
      border-bottom: 1px solid var(--line); }
    .acts, .confirm { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .confirm .q { display: flex; gap: 6px; align-items: center; font-weight: 600; }
    @media (max-width: 560px) { .form.two { grid-template-columns: minmax(0, 1fr); } }
  `]
})
export class PensionFundsComponent implements OnInit {
  readonly i18n = inject(I18nService);
  private service = inject(PensionService);
  readonly defaultAge = DEFAULT_ACCESS_AGE;
  readonly items = signal<PensionFund[]>([]);
  readonly loaded = signal(false);
  readonly form = signal<Form | null>(null);
  readonly confirming = signal<number | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = signal('');

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.service.list().subscribe({
      next: list => {
        this.items.set(list);
        this.loaded.set(true);
      },
      error: () => this.loaded.set(true)
    });
  }

  newestFirst(p: PensionFund) {
    return [...p.rows].reverse();
  }

  startNew(): void {
    this.reset();
    this.form.set({id: null, name: this.i18n.t('pension.defaultName'), provider: '', accessAge: '', monthly: ''});
  }

  startEdit(p: PensionFund): void {
    this.reset();
    this.form.set({id: p.id, name: p.name, provider: p.provider ?? '', accessAge: p.accessAge === null ? '' : String(p.accessAge),
      monthly: p.monthlyContribution === null ? '' : String(p.monthlyContribution)});
  }

  save(): void {
    const f = this.form();
    if (!f || this.busy()) {
      return;
    }
    const age = f.accessAge.trim() === '' ? null : Number(f.accessAge.trim());
    const monthly = parse(f.monthly);
    if (age !== null && !Number.isInteger(age)) {
      this.error.set(this.i18n.t('pension.error.PENSION_ACCESS_AGE'));
      return;
    }
    if (f.monthly.trim() !== '' && monthly === null) {
      this.error.set(this.i18n.t('pension.error.PENSION_CONTRIBUTION'));
      return;
    }
    const request: PensionFundRequest = {name: f.name.trim(), provider: f.provider.trim() || null, currency: null,
      accessAge: age, monthlyContribution: monthly};
    this.busy.set(true);
    this.error.set('');
    const call = f.id === null ? this.service.create(request) : this.service.update(f.id, request);
    call.subscribe({
      next: p => this.done(this.i18n.t(f.id === null ? 'pension.created' : 'pension.saved', {name: p.name})),
      error: e => this.fail(e)
    });
  }

  remove(p: PensionFund): void {
    this.busy.set(true);
    this.service.delete(p.id).subscribe({
      next: () => this.done(this.i18n.t('pension.deleted', {name: p.name})),
      error: e => this.fail(e)
    });
  }

  private reset(): void {
    this.form.set(null);
    this.confirming.set(null);
    this.error.set('');
    this.status.set('');
  }

  private done(message: string): void {
    this.busy.set(false);
    this.reset();
    this.status.set(message);
    this.load();
  }

  private fail(e: unknown): void {
    this.busy.set(false);
    const code = apiErrorCode(e);
    const key = `pension.error.${code}` as MessageKey;
    this.error.set(code && this.i18n.has(key) ? this.i18n.t(key) : this.i18n.t('common.failed'));
  }
}

/** a number typed with a decimal comma or dot; empty or not a number: null */
function parse(text: string): number | null {
  const s = (text ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!s || !/^\d+(\.\d+)?$/.test(s)) {
    return null;
  }
  return Number(s);
}
