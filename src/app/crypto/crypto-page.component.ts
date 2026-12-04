import {Component, computed, inject, OnInit, signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {PageHeaderComponent} from '../ui/page-header.component';
import {LoadState, LoadStateComponent} from '../ui/load-state.component';
import {IconComponent} from '../ui/icon.component';
import {ChartComponent, ChartSeries} from '../ui/chart.component';
import {CryptoWalletsComponent} from './crypto-wallets.component';
import {CryptoTokenGainsComponent} from './crypto-token-gains.component';
import {CryptoOverview, CryptoService} from './crypto.service';

/**
 * /crypto: the crypto held at each exchange or app, its value in euro over time, what it cost, the gains (unrealised
 * and realised) and the income of rewards; the watch-only wallets (BSC), read by the server. The files of the
 * exchanges are imported on the import page. Prices are read by the server once a day.
 */
@Component({
  selector: 'app-crypto-page',
  imports: [RouterLink, TPipe, PageHeaderComponent, LoadStateComponent, IconComponent, ChartComponent, CryptoWalletsComponent, CryptoTokenGainsComponent],
  template: `
    <div class="page">
      <app-page-header [title]="'crypto.title' | t" [subtitle]="'crypto.subtitle' | t">
        <a class="btn" routerLink="/import"><app-icon name="import"/>{{ 'import.link' | t }}</a>
      </app-page-header>
      @if (state() === 'ready' && data(); as d) {
        <section class="tiles" [attr.aria-label]="'crypto.totals' | t">
          <div class="tile"><span class="label">{{ 'crypto.value' | t }}</span><strong>{{ money(d.totals.value) }}</strong></div>
          <div class="tile"><span class="label">{{ 'crypto.cost' | t }}</span><strong>{{ money(d.totals.cost) }}</strong></div>
          <div class="tile"><span class="label">{{ 'crypto.unrealised' | t }}</span><strong>{{ signed(d.totals.unrealised) }}</strong></div>
          <div class="tile"><span class="label">{{ 'crypto.realised' | t }}</span><strong>{{ signed(d.totals.realised) }}</strong></div>
          <div class="tile"><span class="label">{{ 'crypto.income' | t }}</span><strong>{{ money(d.totals.income) }}</strong></div>
        </section>
        @if (d.history.length > 1) {
          <section class="card" [attr.aria-label]="'crypto.history' | t">
            <app-chart [labels]="chart().labels" [series]="chart().series" [ariaLabel]="'crypto.history' | t"/>
          </section>
        }
        <section class="card" aria-labelledby="crypto-holdings">
          <h2 id="crypto-holdings">{{ 'crypto.holdings' | t }}</h2>
          @if (d.holdings.length) {
            <ul class="items">
              @for (h of valued(); track h.source + h.asset) {
                <li>
                  <span class="name">{{ h.asset }} <span class="sub">· {{ h.source }}</span></span>
                  <span class="amount">{{ h.value === null ? '–' : money(h.value) }}</span>
                  <span class="meta">{{ 'crypto.units' | t: {units: i18n.number(h.units, 0, 8)} }}
                    @if (h.price !== null) { · {{ 'crypto.price' | t: {price: i18n.money(h.price, 'EUR', 4)} }} }
                    · {{ 'crypto.costOf' | t: {cost: money(h.cost)} }}
                    @if (h.unrealised !== null) { · {{ signed(h.unrealised) }} }</span>
                </li>
              }
            </ul>
            @if (worthless().length) {
              <details class="zero">
                <summary>{{ 'crypto.zero' | t: {count: worthless().length, cost: money(worthlessCost())} }}</summary>
                <p class="small">{{ 'crypto.zero.how' | t }}</p>
                <ul class="items">
                  @for (h of worthless(); track h.source + h.asset) {
                    <li>
                      <span class="name">{{ h.asset }} <span class="sub">· {{ h.source }}</span></span>
                      <span class="amount">{{ money(0) }}</span>
                      <span class="meta">{{ 'crypto.units' | t: {units: i18n.number(h.units, 0, 8)} }}
                        · {{ 'crypto.costOf' | t: {cost: money(h.cost)} }}</span>
                    </li>
                  }
                </ul>
              </details>
            }
          } @else {
            <p class="small">{{ 'crypto.none' | t }}</p>
          }
          @if (d.prices.fetchedAt) {
            <p class="small">{{ 'crypto.prices' | t: {source: d.prices.source, date: i18n.date(d.prices.fetchedAt.substring(0, 10))} }}</p>
          } @else {
            <p class="small">{{ 'crypto.prices.none' | t }}</p>
          }
        </section>
        @if (d.defi?.length) {
          <section class="card" aria-labelledby="crypto-defi">
            <h2 id="crypto-defi">{{ 'crypto.defi.title' | t }}</h2>
            <p class="small">{{ 'crypto.defi.how' | t }}</p>
            <ul class="items">
              @for (p of d.defi; track p.contract) {
                <li>
                  <span class="name">{{ p.name || p.symbol || short(p.contract) }}
                    <span class="sub">· {{ (p.state === 'CLOSED' ? 'crypto.defi.closed' : 'crypto.defi.open') | t }}</span></span>
                  <span class="amount">{{ p.realised === null ? money(p.cost) : signed(p.realised) }}</span>
                  <span class="meta">{{ 'crypto.defi.meta' | t: {from: i18n.date(p.first), to: i18n.date(p.last),
                    cost: money(p.cost), back: money(p.returned), assets: p.assetsOut.join(', ') || '-'} }}</span>
                </li>
              }
            </ul>
          </section>
        }
      } @else {
        <section class="card"><app-load-state [state]="state()" [emptyText]="'crypto.empty' | t" (retry)="load()"/></section>
      }

      <app-crypto-wallets (changed)="load()"/>
      <app-crypto-token-gains/>
    </div>`,
  styles: [`
    .page { display: grid; gap: 16px; }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
    .tile { display: grid; gap: 4px; padding: 12px 14px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line); }
    .tile .label { font-size: .8rem; color: var(--muted); }
    .items { list-style: none; margin: 8px 0 0; padding: 0; }
    .items li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; padding: 10px 0;
      border-bottom: 1px solid var(--line); }
    .name { font-weight: 700; overflow-wrap: anywhere; }
    .sub { font-weight: 400; color: var(--muted); }
    .amount { font-weight: 700; text-align: right; }
    .meta { grid-column: 1 / -1; font-size: .8rem; color: var(--muted); overflow-wrap: anywhere; }
    .small { margin: 8px 0 0; font-size: .85rem; color: var(--muted); }
    .zero { margin-top: 12px; }
    .zero summary { cursor: pointer; font-weight: 600; min-height: 44px; display: flex; align-items: center; }
  `]
})
export class CryptoPageComponent implements OnInit {
  readonly i18n = inject(I18nService);
  private service = inject(CryptoService);
  readonly data = signal<CryptoOverview | null>(null);
  readonly state = signal<LoadState>('loading');

  /** the holdings with a value today (or no price at all: not known) */
  readonly valued = computed(() => (this.data()?.holdings ?? []).filter(h => h.value !== 0));
  /** still held but worth 0 today (a dead token, a token without a market today): in a closed group */
  readonly worthless = computed(() => (this.data()?.holdings ?? []).filter(h => h.value === 0));
  readonly worthlessCost = computed(() => this.worthless().reduce((s, h) => s + h.cost, 0));

  readonly chart = computed(() => {
    const h = this.data()?.history ?? [];
    const series: ChartSeries[] = [{name: this.i18n.t('crypto.value'), values: h.map(p => p.value), area: true, width: 2}];
    return {labels: h.map(p => p.date), series};
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.state.set('loading');
    this.service.overview().subscribe({
      next: d => {
        this.data.set(d);
        // nothing imported yet: the sentence that says so, the import page fills it
        this.state.set(d.sources.length ? 'ready' : 'empty');
      },
      error: () => this.state.set('error')
    });
  }

  /** a contract address shortened: 0x1234…abcd */
  short(address: string): string {
    return address.length > 12 ? `${address.substring(0, 6)}…${address.substring(address.length - 4)}` : address;
  }

  money(v: number): string {
    return this.i18n.money(v, 'EUR');
  }

  signed(v: number): string {
    return this.i18n.signedMoney(v, 'EUR', 2);
  }
}
