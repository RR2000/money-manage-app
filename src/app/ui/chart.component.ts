import {
  AfterViewInit, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, OnDestroy, signal,
  viewChild
} from '@angular/core';
import Chart from 'chart.js/auto';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {ThemeService, token} from '../theme/theme.service';
import {chartColors, SERIES_DASH} from '../theme/chart-colors';

/** One line of a chart. The colour comes from the theme (series index); dash and width tell lines apart too. */
export interface ChartSeries {
  name: string;
  /** one value per label; null = no value that day */
  values: (number | null)[];
  /** index of the theme series colour (0 = --s1); default: position in the list */
  color?: number;
  /** dash pattern index (0 = solid); default: same as the colour */
  dash?: number;
  width?: number;
  /** area under the line, in the band colour */
  area?: boolean;
  /** drawn but not in the legend, the tooltip and the table (e.g. the edges of a band) */
  hidden?: boolean;
  /** a value that holds until the next one: flat, then a step up or down on the day of the next value */
  stepped?: boolean;
  /** only marks on the days with a value, no line (e.g. the days something changed) */
  marks?: boolean;
  /**
   * a line over the layers of a stacked area, in a text colour: 'text' (the line that matters), 'muted' (a second,
   * quieter one)
   */
  ink?: 'text' | 'muted';
}

/** a shaded range between two value lists (e.g. from the prudent to the optimistic scenario) */
export interface ChartBand {
  name: string;
  lo: (number | null)[];
  hi: (number | null)[];
}

/**
 * A layer of a stacked area (the parts of a whole over time): its values add up on the layers before it, the first one
 * at the bottom; `below`: a part that takes away (debts), stacked down from zero. The colour is a theme token
 * (`--layer-1`...), fixed for what the layer is, so a layer that is not there never repaints the others.
 */
export interface ChartLayer {
  name: string;
  values: number[];
  color: string;
  below?: boolean;
  /** a part of the layer said under it in the readout ("of which savings") */
  detail?: { name: string; values: number[] };
}

export type ChartFormat = 'money' | 'number' | 'percent';

/** at most this many rows in the table under the chart; longer series are sampled evenly, the last point always in */
const TABLE_ROWS = 24;

/**
 * The only chart of the app (Chart.js on a canvas). Colours and dashes from the theme tokens, dates and numbers in the
 * language of the app, a tooltip on hover or touch, and the same data as a table for who cannot see the chart.
 * Labels are ISO dates ('2026-11-28' or '2026-11'), or plain text.
 */
@Component({
  selector: 'app-chart',
  imports: [TPipe],
  template: `
    <div class="frame">
    <div class="box" [style.height.px]="height()">
      <canvas #canvas role="img" [attr.aria-label]="ariaLabel()"></canvas>
    </div>
    @if (readout(); as r) {
      <!-- the legend of a stacked area, under the chart: the day under the pointer (the newest one otherwise) with its
           lines on one row, then every part in a grid that wraps -->
      <div class="readout" aria-hidden="true">
        <div class="r-head">
          @if (r.values) {
            <b class="r-date">{{ r.date }}</b>
          }
          <ul class="r-lines">
            @for (l of r.lines; track l.name) {
              <li class="line" [class.main]="$first && r.values"><i [class]="l.kind" [style.border-color]="l.color"></i>
                <span class="n">{{ l.name }}</span>@if (r.values) {<span class="v">{{ l.value }}</span>}</li>
            }
          </ul>
        </div>
        <ul class="r-parts">
          @if (r.note) {
            <li class="note"><span class="n">{{ r.note }}</span></li>
          }
          @for (l of r.layers; track l.name) {
            <li [class]="l.kind"><i class="layer" [style.background]="l.color"></i>
              <span class="n">{{ l.name }}</span><span class="v">{{ l.value }}</span><span class="s">{{ l.share }}</span></li>
          }
        </ul>
      </div>
    }
    </div>
    @if (legend() && !readout() && legendItems().length > 1) {
      <ul class="legend" aria-hidden="true">
        @for (item of legendItems(); track item.name) {
          <li><i [class]="item.kind" [style.border-color]="item.color" [style.background]="item.kind === 'box' || item.kind === 'mark' || item.kind === 'layer' ? item.color : null"></i>{{ item.name }}</li>
        }
      </ul>
    }
    @if (table()) {
      <details>
        <summary>{{ 'chart.table' | t }}</summary>
        <div class="table-scroll">
          <table>
            <thead><tr><th scope="col">{{ 'chart.date' | t }}</th>
              @for (s of tableSeries(); track s.name) {
                <th scope="col">{{ s.name }}</th>
              }</tr></thead>
            <tbody>
              @for (row of tableRows(); track row.label) {
                <tr><th scope="row">{{ row.label }}</th>
                  @for (v of row.values; track $index) {
                    <td>{{ v }}</td>
                  }</tr>
              }
            </tbody>
          </table>
        </div>
      </details>
    }`,
  styles: [`
    :host { display: grid; gap: 8px; min-width: 0; container-type: inline-size; }
    .frame { display: grid; gap: 12px; min-width: 0; }
    .box { position: relative; width: 100%; min-width: 0; }
    .readout { display: grid; gap: 8px; font-size: .84rem; min-width: 0; }
    .r-head { display: flex; flex-wrap: wrap; gap: 4px 18px; align-items: baseline; }
    .r-date { color: var(--fg); }
    ul { list-style: none; margin: 0; padding: 0; }
    .r-lines { display: flex; flex-wrap: wrap; gap: 4px 18px; }
    .r-lines li { display: inline-flex; gap: 6px; align-items: center; min-width: 0; }
    .r-lines li.main .n, .r-lines li.main .v { font-weight: 700; }
    /* the parts: a grid of short rows, as many columns as fit */
    .r-parts { display: flex; flex-wrap: wrap; gap: 6px 36px; padding-top: 8px; border-top: 1px solid var(--line); }
    .r-parts li { display: inline-grid; grid-template-columns: 12px auto auto auto; gap: 0 6px; align-items: center;
      min-width: 0; }
    .r-parts li.note { flex-basis: 100%; display: block; color: var(--muted); font-size: .78rem; }
    @container (max-width: 559px) {
      .r-parts { display: grid; gap: 4px; }
      .r-parts li { display: grid; grid-template-columns: 12px minmax(0, 1fr) auto auto; }
    }
    .n { min-width: 0; overflow-wrap: anywhere; color: var(--fg); }
    .v { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--fg); }
    .s { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--muted); min-width: 2.6em; }
    .r-parts li.sub .n { color: var(--muted); padding-left: 10px; }
    .r-parts li.sub .v, .r-parts li.zero .v { color: var(--muted); }
    .r-parts li.sum .n, .r-parts li.sum .v { font-weight: 600; }
    .r-parts li.sub i, .r-parts li.sum i { visibility: hidden; }
    .readout i { justify-self: center; display: inline-block; }
    .readout i.line, .readout i.dash, .readout i.dot { width: 14px; height: 0; border-top: 2px solid; }
    .readout i.dash { border-top-style: dashed; }
    .readout i.dot { border-top-style: dotted; }
    .readout i.layer { width: 12px; height: 12px; border-radius: 3px; }
    .legend { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: .8rem;
      color: var(--muted); }
    .legend li { display: inline-flex; align-items: center; gap: 6px; }
    .legend i { width: 18px; height: 0; border-top: 3px solid; display: inline-block; }
    .legend i.dash { border-top-style: dashed; }
    .legend i.dot { border-top-style: dotted; }
    .legend i.box { height: 10px; border: 0; border-radius: 2px; opacity: .6; }
    .legend i.layer { width: 12px; height: 12px; border: 0; border-radius: 3px; }
    .legend i.mark { width: 8px; height: 8px; border: 2px solid; transform: rotate(45deg); }
    summary { cursor: pointer; color: var(--accent); font-weight: 600; font-size: .85rem; width: fit-content; }
    table { width: 100%; border-collapse: collapse; font-size: .82rem; margin-top: 6px; }
    th, td { padding: 5px 8px; border-bottom: 1px solid var(--line); text-align: right; font-variant-numeric: tabular-nums;
      white-space: nowrap; }
    th:first-child { text-align: left; }
    thead th { color: var(--muted); font-weight: 600; }
    tbody th { font-weight: 500; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ChartComponent implements AfterViewInit, OnDestroy {
  readonly labels = input<string[]>([]);
  readonly series = input<ChartSeries[]>([]);
  readonly band = input<ChartBand | null>(null);
  readonly format = input<ChartFormat>('money');
  readonly currency = input('EUR');
  readonly height = input(240);
  /** what the chart shows, in words (the canvas is an image for screen readers) */
  readonly ariaLabel = input('');
  /** the y axis starts at zero */
  readonly zero = input(false);
  readonly legend = input(true);
  readonly table = input(true);
  readonly type = input<'line' | 'bar'>('line');
  /** a stacked area under the lines (line charts only); with it the y axis starts at zero */
  readonly layers = input<ChartLayer[]>([]);
  /** points at the end of every month: the x axis says the month ("gen 22"), the tooltip and the table the day */
  readonly monthTicks = input(false);
  /** with layers: what the shares in the readout are of, and the name of the row with the top of the stack */
  readonly shareNote = input('');
  readonly stackTotal = input('');
  /** with layers: the lines say their values also with no day under the pointer (false: the figure above says them) */
  readonly restValues = input(true);
  /** with layers: the point under the pointer (null: none, the readout shows the newest one) */
  private readonly active = signal<number | null>(null);

  /**
   * With layers, the readout beside or under the chart: the date, the lines (the first one in bold), then every layer
   * from the top with its value and its share of the stack, the top of the stack, and what is below zero.
   */
  readonly readout = computed(() => {
    const layers = this.layersFromTop();
    const labels = this.labels();
    if (!layers.length || !labels.length || this.type() !== 'line') {
      return null;
    }
    this.i18n.lang();
    const dark = this.theme.dark();
    const k = Math.min(this.active() ?? labels.length - 1, labels.length - 1);
    const above = layers.filter(l => !l.below);
    const assets = above.reduce((sum, l) => sum + Math.max(0, l.values[k] ?? 0), 0);
    const share = (v: number) => assets > 0 ? this.i18n.percent(Math.max(0, v) / assets, 0) : '';
    const colors = this.colorsFor(dark);
    // every layer of the chart on every day, a dash when it is nothing that day: the legend stays whole and still
    const value = (v: number) => Math.abs(v) < 0.5 ? '–' : this.formatValue(v);
    const zero = (v: number) => Math.abs(v) < 0.5 ? ' zero' : '';
    const rows: { name: string; value: string; share: string; color: string | null; kind: string }[] = [];
    for (const l of above) {
      const v = l.values[k] ?? 0;
      rows.push({name: l.name, value: value(v), share: Math.abs(v) < 0.5 ? '' : share(v), color: token(l.color),
        kind: 'layer' + zero(v)});
      const d = l.detail;
      if (d) {
        const dv = d.values[k] ?? 0;
        rows.push({name: d.name, value: value(dv), share: '', color: null, kind: 'sub'});
      }
    }
    if (this.stackTotal()) {
      rows.push({name: this.stackTotal(), value: this.formatValue(assets), share: '', color: null, kind: 'sum'});
    }
    for (const l of layers.filter(l => l.below)) {
      const v = l.values[k] ?? 0;
      rows.push({name: l.name, value: value(v), share: '', color: token(l.color), kind: 'layer below' + zero(v)});
    }
    const lines = this.series().filter(s => !s.hidden).map(s => ({name: s.name, value: this.formatValue(s.values[k]),
      kind: (s.dash ?? 0) === 0 ? 'line' : s.dash === 2 ? 'dot' : 'dash',
      color: s.ink === 'muted' ? colors.muted : colors.text}));
    return {date: this.formatLabel(labels[k], true), lines, note: this.shareNote(), layers: rows,
      values: this.restValues() || this.active() !== null};
  });

  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly i18n = inject(I18nService);
  private readonly theme = inject(ThemeService);
  private chart?: Chart;
  private readonly viewReady = signal(false);

  /** the layers as they read from the top of the chart down: the stack from its top, then what is below zero */
  readonly layersFromTop = computed(() => {
    const layers = this.layers();
    return [...layers.filter(l => !l.below).reverse(), ...layers.filter(l => l.below)];
  });

  readonly legendItems = computed(() => {
    const colors = this.colorsFor(this.theme.dark());
    const layers = this.layersFromTop().map(l => ({name: l.name, color: token(l.color), kind: 'layer'}));
    const items = this.series().filter(s => !s.hidden).map((s, i) => {
      const dash = s.dash ?? s.color ?? i;
      return {name: s.name, color: s.ink ? (s.ink === 'muted' ? colors.muted : colors.text)
          : colors.series[(s.color ?? i) % colors.series.length],
        kind: s.marks ? 'mark' : dash === 0 ? 'line' : dash === 2 ? 'dot' : 'dash'};
    });
    const band = this.band();
    return [...layers, ...items, ...(band ? [{name: band.name, color: colors.band, kind: 'box'}] : [])];
  });

  /** the columns of the table: the layers from the top, then the lines */
  readonly tableSeries = computed<{ name: string; values: (number | null)[] }[]>(() =>
    [...this.layersFromTop(), ...this.series().filter(s => !s.hidden)]);

  readonly tableRows = computed(() => {
    this.i18n.lang();
    const labels = this.labels();
    const picks = sample(labels.length, TABLE_ROWS);
    const band = this.band();
    return picks.map(i => ({
      label: this.formatLabel(labels[i], true),
      values: [
        ...this.tableSeries().map(s => this.formatValue(s.values[i])),
        ...(band ? [`${this.formatValue(band.lo[i])} – ${this.formatValue(band.hi[i])}`] : [])
      ]
    }));
  });

  constructor() {
    // redraw when the data, the theme or the language change
    effect(() => {
      this.labels();
      this.series();
      this.layers();
      this.monthTicks();
      this.band();
      this.format();
      this.type();
      this.theme.dark();
      this.i18n.lang();
      if (this.viewReady()) {
        this.draw();
      }
    });
  }

  ngAfterViewInit(): void {
    this.viewReady.set(true);
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
  }

  /** the colours of the theme now (the argument only makes the computed depend on the theme) */
  private colorsFor(_dark: boolean) {
    return chartColors();
  }

  formatValue(value: number | null | undefined): string {
    if (value === null || value === undefined || isNaN(value)) {
      return '–';
    }
    switch (this.format()) {
      case 'money':
        // a real minus, as everywhere else in the app
        return this.i18n.money(value, this.currency(), Math.abs(value) >= 1000 ? 0 : 2).replace('-', '−');
      case 'percent':
        return this.i18n.percent(value);
      default:
        return this.i18n.number(value, 0, 2);
    }
  }

  /** an axis value, short: 12k, 1.2M */
  private formatTick(value: number): string {
    if (this.format() === 'percent') {
      return this.i18n.percent(value, 0);
    }
    return new Intl.NumberFormat(this.i18n.locale(), {notation: 'compact', maximumFractionDigits: 1}).format(value);
  }

  formatLabel(label: string, long = false): string {
    if (/^\d{4}-\d{2}-\d{2}/.test(label)) {
      const date = new Date(label.substring(0, 10) + 'T00:00:00');
      return new Intl.DateTimeFormat(this.i18n.locale(), long ? {dateStyle: 'medium'} : {day: 'numeric', month: 'short', year: '2-digit'}).format(date);
    }
    if (/^\d{4}-\d{2}$/.test(label)) {
      const date = new Date(label + '-01T00:00:00');
      return new Intl.DateTimeFormat(this.i18n.locale(), {month: long ? 'long' : 'short', year: long ? 'numeric' : '2-digit'}).format(date);
    }
    return label;
  }

  private draw(): void {
    const canvas = this.canvas()?.nativeElement;
    if (!canvas) {
      return;
    }
    this.chart?.destroy();
    this.active.set(null);
    const colors = chartColors();
    const labels = this.labels();
    const line = this.type() === 'line';
    const datasets: any[] = [];
    const band = this.band();
    if (band) {
      datasets.push({label: '', data: band.lo, borderWidth: 0, pointRadius: 0, fill: false, spanGaps: true, hidden: false,
        isBand: true});
      datasets.push({label: band.name, data: band.hi, borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: colors.band,
        spanGaps: true, isBand: true});
    }
    const layers = line ? this.layers() : [];
    // the stack: each layer is the area between its top (the sum of it and the layers under it) and the top of the
    // layer before it; a hairline of the surface on its top keeps neighbours apart; below zero the same, downwards
    let top = 0;
    let bottom = 0;
    for (const below of [false, true]) {
      let edge = labels.map(() => 0);
      layers.filter(l => !!l.below === below).forEach((l, i) => {
        edge = edge.map((e, k) => e + (l.values[k] ?? 0));
        edge.forEach(e => { top = Math.max(top, e); bottom = Math.min(bottom, e); });
        datasets.push({label: l.name, data: edge, layer: l, backgroundColor: token(l.color), borderColor: colors.surface,
          borderWidth: 2, fill: i === 0 ? 'origin' : '-1', pointRadius: 0, pointHoverRadius: 0, tension: 0,
          spanGaps: true, order: 2});
      });
    }
    this.series().forEach((s, i) => {
      const color = s.ink ? (s.ink === 'muted' ? colors.muted : colors.text)
        : colors.series[(s.color ?? i) % colors.series.length];
      s.values.forEach(v => { if (v !== null) { top = Math.max(top, v); bottom = Math.min(bottom, v); } });
      datasets.push({
        label: s.name,
        data: s.values,
        borderColor: color,
        backgroundColor: line ? (s.area ? colors.band : color) : color,
        borderDash: line ? SERIES_DASH[(s.dash ?? s.color ?? i) % SERIES_DASH.length] : undefined,
        borderWidth: line ? (s.width ?? 2) : 0,
        fill: line && s.area ? 'origin' : false,
        pointRadius: s.marks ? 5 : 0,
        pointStyle: s.marks ? 'rectRot' : undefined,
        pointBackgroundColor: s.marks ? color : undefined,
        showLine: !s.marks,
        stepped: s.stepped ? 'before' : false,
        pointHoverRadius: line ? (s.marks ? 7 : 4) : 0,
        pointHoverBorderColor: s.ink ? colors.surface : undefined,
        pointHoverBorderWidth: s.ink ? 2 : undefined,
        pointHoverBackgroundColor: s.ink ? color : undefined,
        spanGaps: true,
        tension: 0,
        isHidden: s.hidden,
        // over a stack: a band of the surface under the line, so a dashed or dotted one stays readable on the colours
        halo: layers.length > 0 && line && !s.marks && !s.stepped
      });
    });
    const longLabels = labels.map(l => this.formatLabel(l, true));
    // with layers the axis has round steps from the debts to the top, the same step on both sides of zero, about eight
    // of them over the whole height: the debts take no more room than they need
    const step = layers.length ? niceStep(Math.max(top - bottom, 1) / 8) : 0;
    // below zero only as far as the debts go, to a fifth of a step: a few thousand of debts under a stack of hundreds of
    // thousands do not take a whole step (the bound has no label, the round steps keep theirs)
    const bounds = layers.length ? {min: bottom < 0 ? -Math.ceil(-bottom / (step / 5)) * (step / 5) : 0,
      max: Math.ceil(top / step) * step} : {};
    // with layers: a hairline at the day under the pointer, whose values the readout shows
    const crosshair = {
      id: 'crosshair',
      afterDatasetsDraw: (chart: Chart) => {
        const active = chart.tooltip?.getActiveElements?.() ?? [];
        if (!layers.length || !active.length) {
          return;
        }
        const x = active[0].element.x;
        const {top, bottom} = chart.chartArea;
        const ctx = chart.ctx;
        ctx.save();
        ctx.strokeStyle = colors.text;
        ctx.globalAlpha = .5;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        ctx.restore();
      }
    };
    const halo = {
      id: 'halo',
      beforeDatasetDraw: (chart: Chart, args: {index: number; meta: {hidden?: boolean | null; data: {x: number; y: number; skip?: boolean}[]}}) => {
        const ds = chart.data.datasets[args.index] as {halo?: boolean; isHidden?: boolean};
        if (!ds.halo || ds.isHidden || args.meta.hidden) {
          return;
        }
        const points = args.meta.data.filter(p => !p.skip && Number.isFinite(p.y));
        const ctx = chart.ctx;
        ctx.save();
        ctx.strokeStyle = colors.surface;
        ctx.globalAlpha = .85;
        ctx.lineWidth = 6;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        points.forEach((p, j) => j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
        ctx.stroke();
        ctx.restore();
      }
    };
    this.chart = new Chart(canvas, {
      type: this.type(),
      data: {labels, datasets},
      plugins: [crosshair, halo],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        color: colors.muted,
        interaction: {mode: 'index', intersect: false},
        layout: {padding: {top: 4, right: 4}},
        scales: {
          x: {
            ticks: {color: colors.muted, maxRotation: 0, autoSkip: true, autoSkipPadding: 16,
              // by month: a month said once, also when the period starts in the middle of it
              callback: (_v, index) => this.monthTicks()
                ? (index > 0 && (labels[index - 1] ?? '').substring(0, 7) === (labels[index] ?? '').substring(0, 7)
                  ? null : this.formatLabel((labels[index] ?? '').substring(0, 7)))
                : this.formatLabel(labels[index] ?? '')},
            grid: {display: false},
            border: {color: colors.grid}
          },
          y: {
            beginAtZero: this.zero() || layers.length > 0,
            ...bounds,
            // with layers the labels on the round steps only, not on the bound under the debts
            ...(step ? {afterBuildTicks: (scale: {ticks: {value: number}[]}) => {
              scale.ticks = roundTicks(bounds.min ?? 0, bounds.max ?? 0, step).map(value => ({value}));
            }} : {}),
            ticks: {color: colors.muted, maxTicksLimit: layers.length ? 10 : 6, ...(step ? {stepSize: step} : {}),
              callback: v => this.formatTick(Number(v))},
            grid: {color: colors.grid},
            border: {display: false}
          }
        },
        plugins: {
          legend: {display: false},
          tooltip: {
            backgroundColor: colors.surface,
            titleColor: colors.text,
            bodyColor: colors.text,
            borderColor: colors.grid,
            borderWidth: 1,
            padding: 8,
            // with layers no box over the chart: the readout beside or under it shows the day under the pointer
            enabled: !layers.length,
            external: layers.length ? ({tooltip}) => {
              this.active.set(tooltip.opacity === 0 || !tooltip.dataPoints?.length ? null : tooltip.dataPoints[0].dataIndex);
            } : undefined,
            filter: item => !(item.dataset as any).isHidden && !((item.dataset as any).isBand && !item.dataset.label),
            callbacks: {
              title: items => longLabels[items[0]?.dataIndex ?? 0] ?? '',
              label: item => `${item.dataset.label}: ${this.formatValue(item.parsed.y as number)}`
            }
          }
        }
      }
    });
  }
}

/** a round step at least `raw`: 1, 2, 2.5 or 5 times a power of ten */
/** The multiples of a step between two bounds, both included: the labels of the axis of a stack. */
export function roundTicks(min: number, max: number, step: number): number[] {
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step / 1e6; v += step) {
    ticks.push(Math.abs(v) < step / 1e6 ? 0 : v);
  }
  return ticks;
}

export function niceStep(raw: number): number {
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  return ([1, 2, 2.5, 5, 10].find(m => m * power >= raw) ?? 10) * power;
}

/** indexes of at most `max` points out of `n`, evenly spread, the last one always included, newest first */
export function sample(n: number, max: number): number[] {
  if (n <= 0) {
    return [];
  }
  if (n <= max) {
    return Array.from({length: n}, (_, i) => n - 1 - i);
  }
  const out = new Set<number>();
  for (let k = 0; k < max; k++) {
    out.add(n - 1 - Math.round(k * (n - 1) / (max - 1)));
  }
  return [...out];
}
