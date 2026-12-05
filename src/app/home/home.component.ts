import {
  afterNextRender, Component, computed, effect, ElementRef, HostListener, inject, Injector, OnDestroy, OnInit, signal,
  untracked, viewChild
} from '@angular/core';
import {DOCUMENT, NgTemplateOutlet} from '@angular/common';
import {RouterLink} from '@angular/router';
import {Subscription} from 'rxjs';
import {HomeService, LatestMovement, NetWorth, NetWorthPoint, STALE_PRICE_DAYS, daysSince} from './home.service';
import {CONSENT_WARN_DAYS, isoDay} from '../accounts/account-page.component';
import {AccountReminder, AccountsService, consentDaysLeft} from '../accounts/accounts.service';
import {BankingService, BankLink} from '../banks/banking.service';
import {Instrument} from '../instruments/instruments.component';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {PageHeaderComponent} from '../ui/page-header.component';
import {LoadState, LoadStateComponent} from '../ui/load-state.component';
import {FigureComponent} from '../ui/figure.component';
import {AmountComponent} from '../ui/amount.component';
import {pageChartHeight} from '../ui/chart-height';
import {ChartComponent, ChartLayer, ChartSeries} from '../ui/chart.component';
import {IconComponent, IconName} from '../ui/icon.component';
import {SourceTagComponent} from '../ui/source-tag.component';
import {CostsService, FixedCosts, monthOnly} from '../costs/costs.service';
import {MonthBarComponent} from '../costs/month-bar.component';
import {PlanService, PlanSummary} from '../plan/plan.service';
import {PlanTrackingComponent} from '../plan/plan-tracking.component';
import {SampleDataComponent} from '../ui/sample-data.component';

type Range = '6M' | '1Y' | '3Y' | 'ALL' | 'CUSTOM';
const RANGES: { range: Range; label: MessageKey; months: number | null }[] = [
  {range: '6M', label: 'range.6M', months: 6},
  {range: '1Y', label: 'range.1Y', months: 12},
  {range: '3Y', label: 'range.3Y', months: 36},
  {range: 'ALL', label: 'range.ALL', months: null},
  {range: 'CUSTOM', label: 'range.CUSTOM', months: null}
];
/** how many years back the custom period can start */
const CUSTOM_YEARS = 30;
/** where this browser remembers whether the chart shows the real estate */
const PROPERTY_KEY = 'money.netWorth.property';

/** a yes/no remembered on this browser; the default when the storage is not there (private window, blocked) */
function readFlag(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === '1';
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // not remembered: the choice holds until the page is left
  }
}

/** One line of "To do": icon and words (never a colour alone), and the way to deal with it. */
export interface TodoItem {
  kind: 'warn' | 'info';
  icon: IconName;
  title: string;
  text: string;
  action: { label: string; link: string; primary: boolean; query?: Record<string, string> };
}

/** A box of the net worth (cash, investments...), with the page it leads to; `signed`: debts, with their minus. */
interface Tile {
  label: string;
  value: number;
  note: string;
  link: string | null;
  signed?: boolean;
}

/**
 * /, the overview: net worth today and over time, what needs a hand (consents about to end, syncs that failed, prices
 * that stopped, movements without a category), the parts of the net worth, the plan (planned against real), the fixed
 * costs of this month and the newest movements of every account.
 */
@Component({
  selector: 'app-home',
  imports: [RouterLink, NgTemplateOutlet, TPipe, PageHeaderComponent, LoadStateComponent, FigureComponent, AmountComponent, ChartComponent,
    IconComponent, SourceTagComponent, MonthBarComponent, PlanTrackingComponent, SampleDataComponent],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css'
})
export class HomeComponent implements OnInit, OnDestroy {
  readonly i18n = inject(I18nService);
  private service = inject(HomeService);
  private costs = inject(CostsService);
  private plans = inject(PlanService);
  private accounts = inject(AccountsService);
  readonly banking = inject(BankingService);
  private injector = inject(Injector);
  private document = inject(DOCUMENT);
  readonly ranges = RANGES;

  readonly range = signal<Range>('1Y');
  /** the custom period, months 'YYYY-MM', both included: by default the last 12 months */
  readonly customFrom = signal(monthOf(-11));
  readonly customTo = signal(monthOf(0));
  readonly edges = ['from', 'to'] as const;
  /** the chart in a large window over the page */
  readonly expanded = signal(false);
  /** the height of the large chart, from the height of the window */
  readonly expandedHeight = signal(400);
  /** the height of the chart on the page: the hero of the home, tall enough to read on a phone too */
  readonly chartHeight = pageChartHeight();
  /** the real estate in the chart (it is large and slow: without it the other parts show); remembered on this browser */
  readonly showProperty = signal(readFlag(PROPERTY_KEY, true));
  private expandButton = viewChild<ElementRef<HTMLButtonElement>>('expandButton');
  private dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  /** where the pointer went down: the backdrop closes only on a click that starts and ends on it */
  private downOnBackdrop = false;
  readonly netWorth = signal<NetWorth | null>(null);
  /** the whole net worth card (figure, tiles) */
  readonly state = signal<LoadState>('loading');
  /** only the chart, when the period changes */
  private readonly chartLoad = signal<LoadState>('loading');
  /** the chart: also empty when the period chosen has less than two points */
  readonly chartState = computed<LoadState>(() =>
    this.chartLoad() === 'ready' && this.points().length < 2 ? 'empty' : this.chartLoad());
  readonly movements = signal<LatestMovement[]>([]);
  readonly movementsState = signal<LoadState>('loading');
  readonly instruments = signal<Instrument[]>([]);
  readonly instrumentsState = signal<LoadState>('loading');
  /** the accounts fed by files whose newest movement is older than their reminder's days */
  readonly reminders = signal<AccountReminder[]>([]);
  readonly remindersState = signal<LoadState>('loading');
  readonly links = signal<BankLink[]>([]);
  readonly linksState = signal<LoadState>('loading');
  readonly fixedCosts = signal<FixedCosts | null>(null);
  readonly costsState = signal<LoadState>('loading');
  /** the plan saved last */
  readonly plan = signal<PlanSummary | null>(null);
  readonly planState = signal<LoadState>('loading');
  readonly syncing = signal(false);
  readonly syncError = signal(false);
  private netWorthCall?: Subscription;

  /** the points of the range on screen; a custom period ends with the last point of its last month */
  readonly points = computed(() => {
    const points = this.netWorth()?.points ?? [];
    if (this.range() !== 'CUSTOM') {
      return points;
    }
    const to = this.customTo();
    return points.filter(p => p.date.substring(0, 7) <= to);
  });

  readonly figure = computed(() => {
    const n = this.netWorth();
    if (!n) {
      return null;
    }
    // the change over the range on screen: from its first point to its last one (today, unless a custom period ends
    // before); none for the whole history (it starts at 0)
    if (this.range() === 'ALL') {
      return {value: n.today.total, delta: null, share: null};
    }
    const points = this.points();
    const base = points.length ? points[0] : n.before;
    const end = this.range() === 'CUSTOM' && points.length ? points.at(-1)! : n.today;
    const delta = round(end.total - base.total);
    return {value: n.today.total, delta, share: base.total > 0 ? delta / base.total : null};
  });

  /** a custom period in words: "from Mar 2024 to Nov 2026" (it may end before today, so said with its months) */
  readonly span = computed(() => this.range() !== 'CUSTOM' ? ''
    : this.i18n.t('home.period.between', {from: this.monthText(this.customFrom()), to: this.monthText(this.customTo())}));

  /** the choices of the custom period: the 12 months in the language of the app, the years from this one back */
  readonly monthChoices = computed(() => {
    const format = new Intl.DateTimeFormat(this.i18n.locale(), {month: 'long'});
    return Array.from({length: 12}, (_, i) => ({value: String(i + 1).padStart(2, '0'),
      name: format.format(new Date(2000, i, 1))}));
  });
  readonly yearChoices = computed(() => {
    const year = Number(monthOf(0).substring(0, 4));
    return Array.from({length: CUSTOM_YEARS + 1}, (_, i) => String(year - i));
  });

  /** how long the range on screen is: "6 months", "1 year", "3 years"; all of it: from its first point to today */
  readonly period = computed(() => {
    if (this.range() === 'CUSTOM') {
      return '';
    }
    const n = this.netWorth();
    let months = RANGES.find(r => r.range === this.range())?.months ?? null;
    if (months === null) {
      const first = n?.points.length ? n.points[0].date : n?.from;
      if (!first) {
        return '';
      }
      const [y1, m1] = first.split('-').map(Number);
      const [y2, m2] = (n!.today.date).split('-').map(Number);
      months = Math.max(1, (y2 - y1) * 12 + (m2 - m1));
    }
    if (months < 12) {
      return months === 1 ? this.i18n.t('home.period.month') : this.i18n.t('home.period.months', {count: months});
    }
    const years = Math.round(months / 12);
    return years === 1 ? this.i18n.t('home.period.year') : this.i18n.t('home.period.years', {count: years});
  });

  /** some real estate (or another asset that is not a credit) in the period: the chart can leave it out */
  readonly hasProperty = computed(() => this.points().some(p => Math.abs(propertyOf(p)) >= 0.5));

  /**
   * The chart: the parts of the net worth stacked (what is owned above zero, the debts below), the net worth (the top
   * of the stack less the debts) and the same in euro of today as the two lines over it. Without the real estate both
   * lines leave it out too, so they stay on the stack.
   */
  readonly chart = computed(() => {
    const n = this.netWorth();
    const points = this.points();
    const withProperty = this.showProperty() || !this.hasProperty();
    const layers: ChartLayer[] = netWorthLayers(points, withProperty).map(l => ({...l, name: this.i18n.t(l.key),
      detail: l.detail ? {name: this.i18n.t(l.detail.key), values: l.detail.values} : undefined}));
    const net = points.map(p => withProperty ? p.total : round(p.total - propertyOf(p)));
    // the net worth: the line that matters, the big figure; the euro of today quieter, dashed, when the server gives
    // it and it differs somewhere
    const series: ChartSeries[] = [{name: this.i18n.t(withProperty ? 'home.chart.net' : 'home.chart.net.noProperty'),
      values: net, ink: 'text', width: 2, dash: 0}];
    if (points.some(p => p.realTotal !== undefined && Math.abs(p.realTotal - p.total) >= 1)) {
      series.push({name: this.i18n.t('home.chart.real'), ink: 'muted', width: 2, dash: 1,
        values: points.map((p, k) => round(net[k] * realFactor(p)))});
    }
    const first = points[0];
    const last = points.at(-1);
    const aria = first && last ? this.i18n.t('home.chart', {from: this.i18n.date(first.date), to: this.i18n.date(last.date),
      start: this.i18n.money(first.total, n!.currency, 0), end: this.i18n.money(last.total, n!.currency, 0),
      parts: layers.filter(l => !l.below).reverse().map(l => l.name).join(', ')}) : '';
    return {labels: points.map(p => p.date), series, layers, aria,
      debts: layers.some(l => l.below), withProperty};
  });

  /** the property left out of the chart: the net worth without it, under the figure (which stays the whole one) */
  readonly withoutPropertyText = computed(() => {
    const n = this.netWorth();
    if (!n || this.showProperty() || !this.hasProperty()) {
      return '';
    }
    return this.i18n.t('home.chart.withoutProperty', {amount: this.i18n.money(n.today.total - propertyOf(n.today),
      n.currency, 0)});
  });

  /** "Net of latent taxes: ~€118,400": only when selling would cost something */
  readonly latentText = computed(() => {
    const n = this.netWorth();
    const latent = n?.taxes?.latent;
    if (!n || !latent || latent.total <= 0) {
      return '';
    }
    return this.i18n.t('home.netWorth.latent', {amount: this.i18n.money(n.taxes!.netOfLatent, n.currency, 0)});
  });

  /** how the latent taxes are made: what selling everything today would cost, not in the total */
  readonly latentHow = computed(() => {
    const n = this.netWorth();
    const latent = n?.taxes?.latent;
    return !n || !latent ? '' : this.i18n.t('home.netWorth.latent.how', {tax: this.i18n.money(latent.total, n.currency, 0),
      rate: this.i18n.percent(latent.cryptoRate, 1)});
  });

  /** "1 item in USD is not in the total" */
  readonly excludedText = computed(() => {
    const e = this.netWorth()?.excluded;
    const count = e ? e.accounts + e.realEstates + e.otherAssets + e.debts : 0;
    if (!e || count === 0) {
      return '';
    }
    const currencies = e.currencies.join(', ');
    return count === 1 ? this.i18n.t('home.excluded.one', {currencies})
      : this.i18n.t('home.excluded', {count, currencies});
  });

  readonly tiles = computed<Tile[]>(() => {
    const n = this.netWorth();
    if (!n) {
      return [];
    }
    const t = n.today;
    // shares of what is owned (before the debts), so they add up to 100% whatever the debts; the debts are said as a
    // share of the same total ("equal to 12% of the assets")
    const pension = t.pension ?? 0;
    const crypto = t.crypto ?? 0;
    const owned = [t.cash, t.investments, crypto, t.realEstate + t.otherAssets, pension].filter(v => v > 0)
      .reduce((a, b) => a + b, 0);
    const pct = (value: number) => this.i18n.percent(value / owned, 0);
    const share = (value: number) => owned > 0 && value > 0 ? ' · ' + this.i18n.t('home.share', {share: pct(value)}) : '';
    const count = (value: number, one: MessageKey, many: MessageKey) =>
      value === 1 ? this.i18n.t(one) : this.i18n.t(many, {count: value});
    return [
      {label: this.i18n.t('home.cash'), value: t.cash, link: '/accounts',
        note: count(n.accounts, 'home.accounts.one', 'accounts.count') + share(t.cash)},
      {label: this.i18n.t('nav.investments'), value: t.investments, link: '/investments',
        note: count(n.instruments, 'home.instruments.one', 'home.instruments') + share(t.investments)},
      ...(crypto > 0 ? [{label: this.i18n.t('nav.crypto'), value: crypto, link: '/crypto',
        note: this.i18n.t('home.crypto.note') + share(crypto)}] : []),
      {label: this.i18n.t('home.assets'), value: t.realEstate + t.otherAssets, link: '/assets',
        note: count(n.realEstates, 'home.properties.one', 'home.properties') + ', '
          + count(n.otherAssets, 'assets.count.other.one', 'assets.count.other') + share(t.realEstate + t.otherAssets)},
      ...(pension > 0 ? [{label: this.i18n.t('home.pension'), value: pension, link: '/assets',
        note: this.i18n.t('home.pension.note') + share(pension)}] : []),
      {label: this.i18n.t('home.debts'), value: t.debts, link: '/assets', signed: true,
        note: this.debtsNote(n, owned > 0 && t.debts < 0 ? ' · ' + this.i18n.t('home.debts.share', {share: pct(-t.debts)}) : '')}
    ];
  });

  /**
   * The debts in words: how many, then every open tax on realised gains with its amount and due date ("taxes on 2026
   * gains €18, due 30 Jun 2027"), then the share.
   */
  private debtsNote(n: NetWorth, share: string): string {
    const taxes = n.taxes?.open ?? [];
    const parts: string[] = [];
    if (n.debts > 0) {
      parts.push(n.debts === 1 ? this.i18n.t('assets.count.debt.one') : this.i18n.t('assets.count.debt', {count: n.debts}));
    }
    for (const l of taxes) {
      parts.push(this.i18n.t('home.debts.tax', {year: l.year, amount: this.i18n.money(l.amount, n.currency, 0),
        date: this.i18n.date(l.dueDate)}));
    }
    return parts.length ? parts.join(' · ') + share : this.i18n.t('home.debts.none');
  }

  /** nothing at all: no account, no investment, no property, no other asset, no debt */
  readonly empty = computed(() => {
    const n = this.netWorth();
    const e = n?.excluded;
    return !!n && !!e && n.accounts + n.realEstates + n.otherAssets + n.debts + n.instruments + e.accounts + e.realEstates
      + e.otherAssets + e.debts === 0;
  });

  readonly todo = computed<TodoItem[]>(() => {
    const items: TodoItem[] = [];
    const t = (key: MessageKey, params?: Record<string, string | number>) => this.i18n.t(key, params);
    if (this.banking.available() === true) {
      for (const link of this.links()) {
        const bank = link.aspsp;
        if (link.status !== 'ACTIVE') {
          items.push({kind: 'warn', icon: 'warn', title: t('home.todo.consentEnded', {bank}),
            text: t('home.todo.consentEnded.text'), action: {label: t('home.todo.renew'), link: '/banks', primary: true}});
          continue;
        }
        const days = consentDaysLeft(link);
        if (days !== null && days <= CONSENT_WARN_DAYS) {
          items.push({kind: 'warn', icon: 'calendar',
            title: days === 0 ? t('home.todo.consentToday', {bank}) : t('home.todo.consentDays', {bank, days}),
            text: t('home.todo.consent.text', {date: this.i18n.date(link.validUntil)}),
            action: {label: t('home.todo.renew'), link: '/banks', primary: true}});
        }
        if (link.lastError) {
          items.push({kind: 'warn', icon: 'error', title: t('home.todo.syncError', {bank}),
            text: t('home.todo.syncError.text'), action: {label: t('home.todo.open'), link: '/banks', primary: false}});
        }
      }
    }
    for (const r of this.reminders().filter(x => x.due)) {
      items.push({kind: 'warn', icon: 'import',
        title: t('home.todo.staleAccount', {name: r.account, date: this.i18n.date(r.lastDate)}),
        text: t('home.todo.staleAccount.text', {days: r.daysSince ?? 0}),
        action: {label: t('home.todo.importStatement'), link: '/import', primary: true,
          query: r.kind ? {type: r.kind} : undefined}});
    }
    for (const instrument of this.instruments()) {
      const name = instrument.name || instrument.isin;
      const days = daysSince(instrument.lastDate);
      if (days === null) {
        items.push({kind: 'info', icon: 'investments', title: t('home.todo.noPrice', {name}),
          text: t('home.todo.noPrice.text'), action: {label: t('home.todo.check'), link: '/investments', primary: false}});
      } else if (days > STALE_PRICE_DAYS) {
        items.push({kind: 'info', icon: 'investments',
          title: t('home.todo.stalePrice', {name, date: this.i18n.date(instrument.lastDate)}),
          text: t('home.todo.price.text'), action: {label: t('home.todo.check'), link: '/investments', primary: false}});
      }
    }
    const loose = this.fixedCosts()?.uncategorized ?? 0;
    if (loose > 0) {
      items.push({kind: 'info', icon: 'tag',
        title: loose === 1 ? t('home.todo.uncategorized.one') : t('home.todo.uncategorized', {count: loose}),
        text: t('home.todo.uncategorized.text'), action: {label: t('costs.assign'), link: '/costs/uncategorized', primary: false}});
    }
    if (this.empty()) {
      items.push({kind: 'info', icon: 'import', title: t('home.todo.noData'), text: t('home.todo.noData.text'),
        action: {label: t('nav.import'), link: '/import', primary: true}});
    }
    return items;
  });

  readonly todoState = computed<LoadState>(() => {
    const banking = this.banking.available();
    const links = banking === true ? this.linksState() : banking === null ? 'loading' : 'ready';
    if (this.instrumentsState() === 'error' || links === 'error' || this.remindersState() === 'error') {
      return 'error';
    }
    // the fixed costs have a box of their own with its error: here they only wait
    if (this.instrumentsState() === 'loading' || links === 'loading' || this.costsState() === 'loading'
      || this.remindersState() === 'loading') {
      return 'loading';
    }
    return 'ready';
  });

  /** "Fixed costs of November" */
  readonly costsTitle = computed(() => {
    const month = this.fixedCosts()?.month;
    return month ? this.i18n.t('home.costs', {month: monthOnly(this.i18n.locale(), month)}) : this.i18n.t('nav.costs');
  });

  /** the newest sync of the linked banks */
  readonly lastSync = computed(() => {
    const times = this.links().map(l => l.lastSyncAt).filter((s): s is string => !!s).sort();
    return times.at(-1) ?? null;
  });

  constructor() {
    // the links only when open banking is there for this user (known after the first call of the app)
    effect(() => {
      if (this.banking.available() === true) {
        untracked(() => this.loadLinks());
      }
    });
  }

  ngOnInit(): void {
    this.reload();
  }

  /** everything again: at the start, and after the sample data arrived */
  reload(): void {
    this.loadNetWorth();
    this.loadMovements();
    this.loadInstruments();
    this.loadReminders();
    this.loadCosts();
    this.loadPlan();
  }

  /** the real estate in the chart or not */
  setShowProperty(show: boolean): void {
    this.showProperty.set(show);
    writeFlag(PROPERTY_KEY, show);
  }

  setRange(range: Range): void {
    this.range.set(range);
    this.loadNetWorth(true);
  }

  /**
   * A month or a year of the custom period changed. Never after this month; a start after the end moves the end (and
   * the other way round). Only a new start asks the server again: a new end only cuts the points already there.
   */
  setCustom(edge: 'from' | 'to', part: 'month' | 'year', select: HTMLSelectElement): void {
    const [year, month] = this.edgeMonth(edge).split('-');
    let chosen = part === 'month' ? `${year}-${select.value}` : `${select.value}-${month}`;
    const now = monthOf(0);
    if (chosen > now) {
      chosen = now;
    }
    let from = edge === 'from' ? chosen : this.customFrom();
    let to = edge === 'to' ? chosen : this.customTo();
    if (from > to) {
      if (edge === 'from') {
        to = from;
      } else {
        from = to;
      }
    }
    // the select shows what was kept, also when it was moved back to this month
    select.value = part === 'month' ? chosen.substring(5) : chosen.substring(0, 4);
    const reload = from !== this.customFrom();
    this.customFrom.set(from);
    this.customTo.set(to);
    if (reload) {
      this.loadNetWorth(true);
    }
  }

  /** the month 'YYYY-MM' where the custom period starts or ends */
  edgeMonth(edge: 'from' | 'to'): string {
    return edge === 'from' ? this.customFrom() : this.customTo();
  }

  /** a month of this year after this one cannot be chosen */
  futureMonth(edge: 'from' | 'to', month: string): boolean {
    return `${this.edgeMonth(edge).substring(0, 4)}-${month}` > monthOf(0);
  }

  /** "Mar 2024" */
  monthText(month: string): string {
    return new Intl.DateTimeFormat(this.i18n.locale(), {month: 'short', year: 'numeric'})
      .format(new Date(month + '-01T00:00:00'));
  }

  /** the chart in a large window: focus on its close button, the page under it does not scroll */
  expand(): void {
    this.expandedHeight.set(expandedChartHeight(this.document.defaultView?.innerHeight ?? 800,
      this.document.defaultView?.innerWidth));
    this.expanded.set(true);
    this.document.body.style.overflow = 'hidden';
    afterNextRender(() => this.dialog()?.nativeElement.querySelector<HTMLElement>('.close')?.focus(),
      {injector: this.injector});
  }

  /** back to the page, the focus on the button that opened the window */
  closeExpanded(): void {
    if (!this.expanded()) {
      return;
    }
    this.expanded.set(false);
    this.document.body.style.overflow = '';
    this.expandButton()?.nativeElement.focus();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeExpanded();
  }

  @HostListener('window:resize')
  onResize(): void {
    if (this.expanded()) {
      this.expandedHeight.set(expandedChartHeight(this.document.defaultView?.innerHeight ?? 800,
        this.document.defaultView?.innerWidth));
    }
  }

  backdropDown(event: Event): void {
    this.downOnBackdrop = event.target === event.currentTarget;
  }

  backdropClick(event: Event): void {
    if (this.downOnBackdrop && event.target === event.currentTarget) {
      this.closeExpanded();
    }
    this.downOnBackdrop = false;
  }

  /** Tab and Shift+Tab go round the controls of the window, never to the page under it */
  trapFocus(event: KeyboardEvent): void {
    const dialog = this.dialog()?.nativeElement;
    if (event.key !== 'Tab' || !dialog) {
      return;
    }
    const items = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button, [href], select, input, textarea, summary, [tabindex]:not([tabindex="-1"])'))
      .filter(e => !(e as HTMLButtonElement).disabled);
    if (!items.length) {
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = this.document.activeElement;
    if (event.shiftKey && (active === first || active === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  ngOnDestroy(): void {
    if (this.expanded()) {
      this.document.body.style.overflow = '';
    }
  }

  /** `chartOnly`: the figure and the tiles stay on screen, only the chart waits */
  loadNetWorth(chartOnly = false): void {
    const months = RANGES.find(r => r.range === this.range())?.months ?? null;
    let from: string | null = null;
    if (this.range() === 'CUSTOM') {
      from = this.customFrom() + '-01';
    } else if (months !== null) {
      const d = new Date();
      d.setMonth(d.getMonth() - months);
      from = isoDay(d);
    }
    if (!chartOnly || !this.netWorth()) {
      this.state.set('loading');
    }
    this.chartLoad.set('loading');
    this.netWorthCall?.unsubscribe();
    this.netWorthCall = this.service.netWorth(from).subscribe({
      next: answer => {
        this.netWorth.set(answer);
        this.state.set(this.empty() ? 'empty' : 'ready');
        this.chartLoad.set('ready');
      },
      error: () => {
        if (this.state() === 'loading') {
          this.state.set('error');
        }
        this.chartLoad.set('error');
      }
    });
  }

  loadMovements(): void {
    this.movementsState.set('loading');
    this.service.latest().subscribe({
      next: list => {
        this.movements.set(list);
        this.movementsState.set(list.length ? 'ready' : 'empty');
      },
      error: () => this.movementsState.set('error')
    });
  }

  loadInstruments(): void {
    this.instrumentsState.set('loading');
    this.service.instruments().subscribe({
      next: list => {
        this.instruments.set(list);
        this.instrumentsState.set('ready');
      },
      error: () => this.instrumentsState.set('error')
    });
  }

  loadReminders(): void {
    this.remindersState.set('loading');
    this.accounts.reminders().subscribe({
      next: list => {
        this.reminders.set(list);
        this.remindersState.set('ready');
      },
      error: () => this.remindersState.set('error')
    });
  }

  loadCosts(): void {
    this.costsState.set('loading');
    this.costs.fixedCosts().subscribe({
      next: answer => {
        this.fixedCosts.set(answer);
        this.costsState.set(answer.categories.length ? 'ready' : 'empty');
      },
      error: () => this.costsState.set('error')
    });
  }

  loadPlan(): void {
    this.planState.set('loading');
    this.plans.overview().subscribe({
      next: answer => {
        this.plan.set(answer.plans[0] ?? null);
        this.planState.set(answer.plans.length ? 'ready' : 'empty');
      },
      error: () => this.planState.set('error')
    });
  }

  loadLinks(): void {
    this.linksState.set('loading');
    this.banking.links().subscribe({
      next: links => {
        this.links.set(links);
        this.linksState.set('ready');
      },
      error: () => this.linksState.set('error')
    });
  }

  retryTodo(): void {
    if (this.instrumentsState() === 'error') {
      this.loadInstruments();
    }
    if (this.linksState() === 'error') {
      this.loadLinks();
    }
    if (this.remindersState() === 'error') {
      this.loadReminders();
    }
  }

  sync(): void {
    this.syncing.set(true);
    this.syncError.set(false);
    this.banking.sync().subscribe({
      next: result => {
        this.syncing.set(false);
        this.links.set(result.links);
        this.linksState.set('ready');
        this.loadNetWorth(true);
        this.loadMovements();
        this.loadCosts();
      },
      error: () => {
        this.syncing.set(false);
        this.syncError.set(true);
      }
    });
  }

  /** "Today", "Yesterday", "27 Nov" */
  day(iso: string): string {
    const days = daysSince(iso);
    if (days === 0) {
      return this.i18n.t('day.today');
    }
    if (days === 1) {
      return this.i18n.t('day.yesterday');
    }
    return new Intl.DateTimeFormat(this.i18n.locale(), {day: 'numeric', month: 'short',
      ...(days !== null && days > 300 ? {year: 'numeric'} : {})}).format(new Date(iso.substring(0, 10) + 'T00:00:00'));
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** the real estate and the other assets that are not money lent (a car, gold): the "Real estate and assets" layer */
export function propertyOf(p: NetWorthPoint): number {
  return p.realEstate + p.otherAssets - (p.credits ?? 0);
}

/** what turns an amount of that day into euro of today; from the totals on a server without the factor */
export function realFactor(p: NetWorthPoint): number {
  if (p.realFactor !== undefined) {
    return p.realFactor;
  }
  return p.realTotal !== undefined && Math.abs(p.total) >= 1 ? p.realTotal / p.total : 1;
}

/** a layer of the net worth chart, with the keys of its name and of the name of its detail */
export interface NetWorthLayer extends Omit<ChartLayer, 'name' | 'detail'> {
  key: MessageKey;
  detail?: { key: MessageKey; values: number[] };
}

/**
 * The parts of the net worth as the layers of the chart, from the bottom: the slow ones (pension funds, money lent),
 * the cash (with the rebuilt savings said apart), investments, crypto (the one that jumps, high so it does not shake
 * the others), and the real estate on top (large and slow: it can be left out without moving the rest); the debts
 * below zero. Each part keeps its colour; a part that is 0 on every day is left out.
 */
export function netWorthLayers(points: NetWorthPoint[], withProperty: boolean): NetWorthLayer[] {
  const values = (value: (p: NetWorthPoint) => number) => points.map(p => round(value(p)));
  const savings = values(p => p.savings ?? 0);
  const parts: NetWorthLayer[] = [
    {key: 'home.pension', color: '--layer-1', values: values(p => p.pension ?? 0)},
    {key: 'home.layer.credits', color: '--layer-2', values: values(p => p.credits ?? 0)},
    {key: 'home.cash', color: '--layer-3', values: values(p => p.cash),
      ...(savings.some(v => Math.abs(v) >= 0.5) ? {detail: {key: 'home.layer.savings' as MessageKey, values: savings}} : {})},
    {key: 'nav.investments', color: '--layer-4', values: values(p => p.investments)},
    {key: 'nav.crypto', color: '--layer-5', values: values(p => p.crypto ?? 0)},
    ...(withProperty ? [{key: 'home.assets' as MessageKey, color: '--layer-6', values: values(propertyOf)}] : []),
    {key: 'home.debts', color: '--layer-debt', values: values(p => p.debts), below: true}
  ];
  return parts.filter(l => l.values.some(v => Math.abs(v) >= 0.5));
}

/** the month 'YYYY-MM' that is `offset` months from this one */
function monthOf(offset: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * The large chart fills the window under its title, its period and its figure; a low window (phone on its side) less.
 * In a narrow window the readout (the legend) goes under the chart: the chart takes at most half of the height.
 */
export function expandedChartHeight(windowHeight: number, windowWidth = Infinity): number {
  const full = Math.round(windowHeight - (windowHeight < 500 ? 190 : 290));
  return Math.max(180, windowWidth < 720 ? Math.min(full, Math.round(windowHeight * .5)) : full);
}
