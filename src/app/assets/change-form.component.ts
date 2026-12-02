import {afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, Injector, input, OnInit, output,
  signal, viewChild} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {IconComponent} from '../ui/icon.component';
import {apiErrorText} from '../i18n/api-errors';
import {CHANGE_FIELDS, ChangeDraft, Coefficient, CoefficientCode, optionKey, RealEstateService} from './realestate.service';

/**
 * Add or change one step of the timeline of a property: from a day on, what is different (surface, energy class,
 * condition, floor and lift, exposure, building, extras). Every choice starts on "as before"; the extras change only
 * when "the extras change on this day" is ticked.
 */
@Component({
  selector: 'app-change-form',
  imports: [FormsModule, TPipe, IconComponent],
  template: `
    <form class="form" novalidate (ngSubmit)="save()" (keydown.escape)="cancel()">
      <h3 #title tabindex="-1">{{ (changeId() === null ? 're.change.new' : 're.change.edit') | t }}</h3>
      <div class="field">
        <label [for]="uid + '-date'">{{ 're.change.from' | t }}</label>
        <input [id]="uid + '-date'" name="effectiveOn" type="date" min="1900-01-01" [max]="today()" required
               [(ngModel)]="draft.effectiveOn" [attr.aria-invalid]="!!dateError()"
               [attr.aria-describedby]="dateError() ? uid + '-date-err' : null">
        @if (dateError(); as e) {<p class="ferr" [id]="uid + '-date-err'"><app-icon name="error"/>{{ e | t }}</p>}
      </div>
      <div class="field">
        <label [for]="uid + '-surface'">{{ 're.field.surface' | t }} <span class="opt">{{ 're.asBefore.hint' | t }}</span></label>
        <input [id]="uid + '-surface'" name="surfaceM2" type="number" inputmode="decimal" min="0" step="any"
               [(ngModel)]="draft.surfaceM2" [attr.aria-invalid]="!!surfaceError()"
               [attr.aria-describedby]="surfaceError() ? uid + '-surface-err' : null">
        @if (surfaceError(); as e) {<p class="ferr" [id]="uid + '-surface-err'"><app-icon name="error"/>{{ e | t }}</p>}
      </div>
      @for (f of fields; track f.field) {
        <div class="field">
          <label [for]="uid + '-' + f.field">{{ coefficientKey(f.coefficient) | t }}</label>
          <select [id]="uid + '-' + f.field" [name]="f.field" [attr.name]="f.field" [(ngModel)]="draft[f.field]">
            <option value="">{{ 're.asBefore' | t }}</option>
            @for (o of options(f.coefficient); track o.code) {
              <option [value]="o.code">{{ optionLabel(f.coefficient, o.code) }} (×{{ i18n.number(o.factor, 2) }})</option>
            }
          </select>
        </div>
      }
      <fieldset class="full extras">
        <legend>{{ 're.coef.EXTRAS' | t }}</legend>
        <label class="check"><input type="checkbox" name="extrasChange" [checked]="draft.extras !== null"
                                    (change)="toggleExtras($any($event.target).checked)">{{ 're.extras.change' | t }}</label>
        @if (draft.extras !== null) {
          <div class="checks">
            @for (o of options('EXTRAS'); track o.code) {
              <label class="check"><input type="checkbox" [name]="'extra-' + o.code" [checked]="draft.extras.includes(o.code)"
                                          (change)="toggleExtra(o.code, $any($event.target).checked)">
                {{ optionLabel('EXTRAS', o.code) }} (×{{ i18n.number(o.factor, 2) }})</label>
            }
          </div>
          <p class="hint">{{ 're.extras.hint' | t }}</p>
        }
      </fieldset>
      <div class="field full">
        <label [for]="uid + '-note'">{{ 're.field.note' | t }} <span class="opt">{{ 'assets.optional' | t }}</span></label>
        <input [id]="uid + '-note'" name="note" [(ngModel)]="draft.note" maxlength="300" autocomplete="off"
               [placeholder]="'re.change.notePlaceholder' | t">
      </div>
      @if (serverError()) {
        <p class="full alert" role="alert"><app-icon name="error"/><span>{{ serverError() }}</span></p>
      }
      <div class="full buttons">
        <button type="submit" class="btn primary" [disabled]="busy()">{{ (busy() ? 'common.wait' : 'common.save') | t }}</button>
        <button type="button" class="btn" (click)="cancel()" [disabled]="busy()">{{ 'common.cancel' | t }}</button>
      </div>
    </form>`,
  styles: [`
    :host { display: block; min-width: 0; }
    .form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
    .full { grid-column: 1 / -1; }
    h3 { grid-column: 1 / -1; margin: 0; font-size: 1rem; }
    h3:focus { outline: none; }
    h3:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
    legend, label { font-size: .84rem; font-weight: 600; padding: 0; }
    .field { display: grid; gap: 4px; align-content: start; min-width: 0; }
    .field input, .field select { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; font-size: 1rem; border-radius: 8px; }
    .field input[aria-invalid="true"] { border-color: var(--bad); border-width: 2px; }
    .checks { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 6px; }
    .check { display: inline-flex; gap: 8px; align-items: center; min-height: 44px; font-weight: 400; }
    .check input { width: 20px; height: 20px; }
    .opt { font-weight: 400; color: var(--muted); }
    .hint { margin: 2px 0 0; font-size: .78rem; color: var(--muted); }
    .ferr, .alert { display: flex; gap: 5px; align-items: flex-start; margin: 0; font-size: .82rem; color: var(--bad);
      font-weight: 600; --icon-size: 15px; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
    @media (max-width: 599px) { .form { grid-template-columns: minmax(0, 1fr); } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ChangeFormComponent implements OnInit {
  readonly propertyId = input.required<number>();
  readonly changeId = input<number | null>(null);
  readonly start = input.required<ChangeDraft>();
  readonly coefficients = input.required<Coefficient[]>();
  readonly today = input.required<string>();
  readonly saved = output<void>();
  readonly cancelled = output<void>();

  readonly i18n = inject(I18nService);
  private readonly service = inject(RealEstateService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly injector = inject(Injector);
  private readonly title = viewChild<ElementRef<HTMLElement>>('title');

  readonly uid = 'cf-' + Math.random().toString(36).slice(2, 8);
  readonly fields = CHANGE_FIELDS;
  readonly busy = signal(false);
  readonly serverError = signal('');
  readonly dateError = signal<MessageKey | null>(null);
  readonly surfaceError = signal<MessageKey | null>(null);
  draft!: ChangeDraft;

  constructor() {
    afterNextRender(() => {
      this.title()?.nativeElement.focus();
      this.host.nativeElement.scrollIntoView?.({block: 'start', behavior: 'smooth'});
    });
  }

  ngOnInit(): void {
    const s = this.start();
    this.draft = {...s, extras: s.extras === null ? null : [...s.extras]};
  }

  options(code: CoefficientCode) {
    return this.coefficients().find(c => c.code === code)?.options ?? [];
  }

  coefficientKey(code: CoefficientCode): MessageKey {
    return `re.coef.${code}` as MessageKey;
  }

  optionLabel(code: CoefficientCode, option: string): string {
    const key = optionKey(code, option);
    return key ? this.i18n.t(key) : option;
  }

  toggleExtras(on: boolean): void {
    this.draft.extras = on ? [] : null;
  }

  toggleExtra(code: string, on: boolean): void {
    const list = this.draft.extras ?? [];
    this.draft.extras = on ? [...list.filter(c => c !== code), code] : list.filter(c => c !== code);
  }

  cancel(): void {
    if (!this.busy()) {
      this.cancelled.emit();
    }
  }

  save(): void {
    const d = this.draft;
    this.dateError.set(!d.effectiveOn ? 're.error.date' : d.effectiveOn > this.today() ? 'assets.error.future' : null);
    const surface = d.surfaceM2 === null || (d.surfaceM2 as unknown) === '' ? null : Number(d.surfaceM2);
    this.surfaceError.set(surface !== null && (isNaN(surface) || surface <= 0 || surface > 100000) ? 're.error.surface' : null);
    this.serverError.set('');
    if (this.dateError() || this.surfaceError()) {
      afterNextRender(() => (this.host.nativeElement.querySelector('[aria-invalid="true"]') as HTMLElement | null)?.focus(),
        {injector: this.injector});
      return;
    }
    this.busy.set(true);
    this.service.saveChange(this.propertyId(), this.changeId(), d).subscribe({
      next: () => {
        this.busy.set(false);
        this.saved.emit();
      },
      error: err => {
        this.busy.set(false);
        const code = err?.error?.message ?? err?.error?.code;
        this.serverError.set(code === 'CHANGE_DATE_TAKEN' ? this.i18n.t('re.error.dateTaken') : apiErrorText(this.i18n, err));
      }
    });
  }
}
