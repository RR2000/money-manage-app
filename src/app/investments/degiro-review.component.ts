import {ChangeDetectionStrategy, Component, inject, output, signal} from '@angular/core';
import {HttpClient, HttpHeaders} from '@angular/common/http';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {apiErrorText} from '../i18n/api-errors';
import {IconComponent} from '../ui/icon.component';

/** one execution at the broker, as imported */
export interface BrokerRow {
  id: number;
  datetime: string;
  isin: string;
  description: string | null;
  quantity: number;
  price: number;
  fee: number | null;
  currency: string | null;
  feeCurrency: string | null;
  orderId: string | null;
}

/** what the imported rows look like: copies of an old import, conversions, sales that are not conversions */
export interface Review {
  copies: {keep: BrokerRow; drop: BrokerRow}[];
  conversions: {out: BrokerRow; in: BrokerRow}[];
  sales: BrokerRow[];
}

/** the units of the broker against the ones in money */
export interface Reconciliation {
  rows: {isin: string; name: string | null; broker: number | null; money: number; difference: number}[];
  mismatches: number;
}

/**
 * The investments page, at the bottom: the units of a Degiro portfolio export against the ones here, and a look at the
 * imported rows (the copies two imports made, which can be taken out one by one; the conversions, which are not sales).
 */
@Component({
  selector: 'app-degiro-review',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 id="degiro-review">{{ 'review.title' | t }}</h2>
    <p class="text">{{ 'review.text' | t }}</p>

    <div class="field">
      <label for="review-portfolio">{{ 'review.portfolio' | t }}</label>
      <input id="review-portfolio" type="file" accept=".csv,text/csv" [disabled]="busy()"
             (change)="reconcile($any($event.target).files)">
    </div>
    @if (units(); as u) {
      @if (u.mismatches) {
        <p class="alert" role="alert"><app-icon name="warn"/><span>{{ 'review.units.bad' | t: {count: u.mismatches} }}</span></p>
      } @else {
        <p class="good" role="status"><app-icon name="ok"/><span>{{ 'review.units.ok' | t: {count: u.rows.length} }}</span></p>
      }
      <ul class="rows">
        @for (r of u.rows; track r.isin) {
          <li [class.off]="r.difference !== 0">
            <span>{{ r.name || r.isin }} <span class="muted">{{ r.isin }}</span></span>
            <span>{{ 'review.units.row' | t: {broker: r.broker === null ? '-' : i18n.number(r.broker, 0, 4),
              money: i18n.number(r.money, 0, 4), difference: i18n.number(r.difference, 0, 4)} }}</span>
          </li>
        }
      </ul>
    }

    <div class="buttons">
      <button type="button" class="btn" (click)="look()" [disabled]="busy()">
        {{ (busy() ? 'common.wait' : 'review.look') | t }}</button>
    </div>
    @if (error()) {<p class="alert" role="alert"><app-icon name="error"/><span>{{ error() }}</span></p>}
    <p class="good" role="status" aria-live="polite">@if (status()) {<app-icon name="ok"/><span>{{ status() }}</span>}</p>

    @if (review(); as r) {
      @if (!r.copies.length && !r.sales.length) {
        <p class="good"><app-icon name="ok"/><span>{{ 'review.clean' | t }}</span></p>
      }
      @if (r.copies.length) {
        <h3>{{ 'review.copies' | t: {count: r.copies.length} }}</h3>
        <p class="small">{{ 'review.copies.text' | t }}</p>
        <ul class="rows">
          @for (c of r.copies; track c.drop.id) {
            <li>
              <span>{{ day(c.drop.datetime) }} · {{ c.drop.description }} · {{ i18n.number(c.drop.quantity, 0, 4) }}
                @ {{ i18n.number(c.drop.price, 2, 4) }} <span class="muted">({{ 'review.keep' | t: {price: i18n.number(c.keep.price, 2, 4)} }})</span></span>
              @if (confirming() === c.drop.id) {
                <span class="buttons">
                  <button type="button" class="btn primary" (click)="drop(c.drop.id)" [disabled]="busy()">{{ 'review.drop.confirm' | t }}</button>
                  <button type="button" class="btn" (click)="confirming.set(null)">{{ 'common.cancel' | t }}</button>
                </span>
              } @else {
                <button type="button" class="btn" (click)="confirming.set(c.drop.id)" [disabled]="busy()">{{ 'review.drop' | t }}</button>
              }
            </li>
          }
        </ul>
      }
      @if (r.conversions.length) {
        <h3>{{ 'review.conversions' | t: {count: r.conversions.length} }}</h3>
        <p class="small">{{ 'review.conversions.text' | t }}</p>
        <ul class="rows">
          @for (c of r.conversions; track c.out.id) {
            <li><span>{{ day(c.out.datetime) }} · {{ c.out.description }} → {{ c.in.description }}</span>
              <span>{{ i18n.number(-c.out.quantity, 0, 4) }} → {{ i18n.number(c.in.quantity, 0, 4) }}</span></li>
          }
        </ul>
      }
      @if (r.sales.length) {
        <h3>{{ 'review.sales' | t: {count: r.sales.length} }}</h3>
        <ul class="rows">
          @for (s of r.sales; track s.id) {
            <li><span>{{ day(s.datetime) }} · {{ s.description }}</span>
              <span>{{ i18n.number(-s.quantity, 0, 4) }} @ {{ i18n.number(s.price, 2, 4) }}</span></li>
          }
        </ul>
      }
    }`,
  styles: [`
    h2 { margin: 0; font-size: 1.1rem; }
    h3 { margin: 16px 0 0; font-size: 1rem; }
    .text, .small { margin: 8px 0 0; color: var(--muted); font-size: .9rem; }
    .field { display: grid; gap: 4px; min-width: 0; margin-top: 12px; }
    label { font-size: .84rem; font-weight: 600; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    li .buttons { margin-top: 0; }
    .alert { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; color: var(--bad); font-weight: 600; }
    .good { display: flex; gap: 6px; align-items: center; margin: 8px 0 0; color: var(--good); font-weight: 600; }
    .good:empty { display: none; }
    .rows { list-style: none; margin: 6px 0 0; padding: 0; font-size: .85rem; }
    .rows li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 4px 12px;
      padding: 6px 0; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
    .rows li.off { font-weight: 600; }
    .muted { color: var(--muted); font-weight: 400; }
  `]
})
export class DegiroReviewComponent {
  readonly i18n = inject(I18nService);
  private http = inject(HttpClient);
  /** a copy was taken out: the positions are to be read again */
  readonly changed = output<void>();

  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly status = signal<string | null>(null);
  readonly units = signal<Reconciliation | null>(null);
  readonly review = signal<Review | null>(null);
  readonly confirming = signal<number | null>(null);

  day(datetime: string): string {
    return this.i18n.date(datetime.substring(0, 10));
  }

  reconcile(files: FileList | null): void {
    const file = files?.[0];
    if (!file) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.units.set(null);
    file.text().then(csv => {
      this.http.post<Reconciliation>('/api/brokers/transactions/reconcile', csv,
        {headers: new HttpHeaders({'Content-Type': 'text/csv'})}).subscribe({
        next: r => {
          this.busy.set(false);
          this.units.set(r);
        },
        error: (err: unknown) => this.failed(err)
      });
    }, () => {
      this.busy.set(false);
      this.error.set(this.i18n.t('import.unreadable'));
    });
  }

  look(): void {
    this.busy.set(true);
    this.error.set(null);
    this.status.set(null);
    this.http.get<Review>('/api/brokers/transactions/review').subscribe({
      next: r => {
        this.busy.set(false);
        this.review.set(r);
      },
      error: (err: unknown) => this.failed(err)
    });
  }

  /** the copy taken out, then the rows looked at again and the page told */
  drop(id: number): void {
    this.busy.set(true);
    this.error.set(null);
    this.http.delete(`/api/brokers/transactions/${id}`).subscribe({
      next: () => {
        this.confirming.set(null);
        this.changed.emit();
        this.look();
        this.status.set(this.i18n.t('review.dropped'));
      },
      error: (err: unknown) => this.failed(err)
    });
  }

  private failed(err: unknown): void {
    this.busy.set(false);
    this.error.set(apiErrorText(this.i18n, err));
  }
}
