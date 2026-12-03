import {Component, computed, inject, OnInit, signal} from '@angular/core';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {IconComponent} from '../ui/icon.component';
import {CryptoService, TokenGain, TokenGains} from './crypto.service';

/**
 * What the user made on each token of his wallets, from his own swaps (BNB or stablecoins given for a token, and back):
 * money put into the wallets and taken out, then the winners first (gain realised, in euro and BNB of the day), and
 * every other token in a closed list (losses, nothing sold, spam): nothing is left out.
 */
@Component({
  selector: 'app-crypto-token-gains',
  imports: [TPipe, IconComponent],
  template: `
    @if (data(); as d) {
      @if (d.tokens.length) {
        <section class="card" aria-labelledby="token-gains">
          <h2 id="token-gains">{{ 'crypto.gains.title' | t }}</h2>
          <p class="note"><app-icon name="info"/><span>{{ 'crypto.gains.how' | t }}</span></p>
          <dl class="flows">
            <div><dt>{{ 'crypto.gains.in' | t }}</dt><dd>{{ money(d.flows.inEur) }} <span class="sub">({{ bnb(d.flows.inBnb) }})</span></dd></div>
            <div><dt>{{ 'crypto.gains.out' | t }}</dt><dd>{{ money(d.flows.outEur) }} <span class="sub">({{ bnb(d.flows.outBnb) }})</span></dd></div>
            <div><dt>{{ 'crypto.gains.realised' | t }}</dt><dd [class.good]="d.realisedEur > 0" [class.bad]="d.realisedEur < 0">{{ money(d.realisedEur) }}</dd></div>
            <div><dt>{{ 'crypto.gains.held' | t }}</dt><dd>{{ money(d.heldValueEur) }}</dd></div>
          </dl>
          @if (winners().length) {
            <h3 class="sub-title">{{ 'crypto.gains.winners' | t: {count: winners().length} }}</h3>
            <ul class="rows">
              @for (r of winners(); track r.contract) {<li>
                <span class="name">{{ r.symbol }} @if (r.name) {<span class="sub">· {{ r.name }}</span>}</span>
                <span class="gain good">+{{ money(r.realisedEur) }}</span>
                <span class="meta">{{ period(r) }}</span>
                <span class="meta">{{ 'crypto.gains.inOut' | t: {inEur: money(r.inEur), inBnb: bnb(r.inBnb), outEur: money(r.outEur), outBnb: bnb(r.outBnb)} }}</span>
                @if (r.held && r.held > 0) {
                  <span class="meta">{{ 'crypto.gains.stillHeld' | t: {value: money(r.heldValueEur)} }}</span>
                }
              </li>}
            </ul>
          }
          @if (others().length) {
            <details class="others">
              <summary>{{ 'crypto.gains.others' | t: {count: others().length} }}</summary>
              <ul class="rows">
                @for (r of others(); track r.contract) {<li>
                  <span class="name">{{ r.symbol }} @if (r.name) {<span class="sub">· {{ r.name }}</span>}
                    @if (r.spam) {<span class="tag">{{ 'crypto.gains.spam' | t }}</span>}</span>
                  <span class="gain" [class.bad]="r.realisedEur < 0">{{ money(r.realisedEur) }}</span>
                  <span class="meta">{{ period(r) }}</span>
                  @if (r.buys || r.sells) {
                    <span class="meta">{{ 'crypto.gains.inOut' | t: {inEur: money(r.inEur), inBnb: bnb(r.inBnb), outEur: money(r.outEur), outBnb: bnb(r.outBnb)} }}</span>
                  } @else {
                    <span class="meta">{{ 'crypto.gains.noSwap' | t }}</span>
                  }
                </li>}
              </ul>
            </details>
          }
        </section>
      }
    }`,
  styles: [`
    .note { display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; font-size: .82rem; color: var(--muted);
      --icon-size: 15px; }
    .flows { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 8px 16px; margin: 12px 0 0; }
    .flows dt { font-size: .8rem; color: var(--muted); }
    .flows dd { margin: 0; font-weight: 700; }
    .sub { font-weight: 400; color: var(--muted); }
    .sub-title { margin: 16px 0 0; font-size: 1rem; }
    .rows { list-style: none; margin: 8px 0 0; padding: 0; }
    .rows > li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; padding: 10px 0;
      border-bottom: 1px solid var(--line); align-items: baseline; }
    .name { font-weight: 700; overflow-wrap: anywhere; }
    .gain { font-weight: 700; text-align: right; }
    .good { color: var(--good); }
    .bad { color: var(--bad); }
    .meta { grid-column: 1 / -1; font-size: .8rem; color: var(--muted); overflow-wrap: anywhere; }
    .tag { display: inline-block; margin-left: 6px; padding: 0 8px; border-radius: 999px; font-size: .72rem;
      font-weight: 600; border: 1px solid var(--line); }
    .others { margin-top: 16px; }
    .others summary { cursor: pointer; font-weight: 600; min-height: 44px; display: flex; align-items: center; }
  `]
})
export class CryptoTokenGainsComponent implements OnInit {
  readonly i18n = inject(I18nService);
  private service = inject(CryptoService);
  readonly data = signal<TokenGains | null>(null);
  /** the tokens he made money on, the biggest gain first */
  readonly winners = computed(() => (this.data()?.tokens ?? []).filter(r => r.realisedEur > 0));
  /** every other token: losses, nothing sold, spam */
  readonly others = computed(() => (this.data()?.tokens ?? []).filter(r => !(r.realisedEur > 0)));

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.service.tokenGains().subscribe({next: d => this.data.set(d), error: () => this.data.set(null)});
  }

  money(v: number): string {
    return this.i18n.money(v, 'EUR');
  }

  bnb(v: number): string {
    return `${this.i18n.number(v, 0, 4)} BNB`;
  }

  period(r: TokenGain): string {
    const from = r.firstBuy ? this.i18n.date(r.firstBuy) : '–';
    const to = r.lastSell ? this.i18n.date(r.lastSell) : '–';
    return this.i18n.t('crypto.gains.period', {from, to, buys: r.buys, sells: r.sells});
  }
}
