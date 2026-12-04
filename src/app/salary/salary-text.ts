import {I18nService} from '../i18n/i18n.service';
import {change} from './salary-figures';

/**
 * How the salary page writes its figures: whole euros in the summaries (the cents only in a month's detail and the
 * certificate checks), estimates to the hundred, changes as an amount then a share, an arrow for the direction so it is
 * never said by the colour only, and a colour only for what is yours.
 */
export class SalaryText {
  constructor(private readonly i18n: I18nService) {
  }

  whole(value: number): string {
    return this.i18n.money(value, 'EUR', 0);
  }

  signedWhole(value: number): string {
    return this.i18n.signedMoney(value, 'EUR', 0);
  }

  /** an estimate: to the hundred euros */
  about(value: number): string {
    return this.whole(Math.round(value / 100) * 100);
  }

  signedAbout(value: number): string {
    return this.signedWhole(Math.round(value / 100) * 100);
  }

  /** a share with its sign always written and one decimal, so shares side by side read alike: "+10.4%", "−0.4%" */
  pct(share: number): string {
    const text = new Intl.NumberFormat(this.i18n.locale(), {style: 'percent', minimumFractionDigits: 1,
      maximumFractionDigits: 1}).format(Math.abs(share));
    return share > 0 ? '+' + text : share < 0 ? '−' + text : text;
  }

  /** a month with its whole year, never read as a day: "dic 2025", "Dec 2025" */
  monthYear(period: string): string {
    return new Intl.DateTimeFormat(this.i18n.locale(), {month: 'short', year: 'numeric'})
      .format(new Date(period + '-01T00:00:00'));
  }

  /** "+10.4%", or the change in euros when what it was is too small for a share */
  share(now: number, before: number): string {
    const c = change(now, before);
    return c.share === null ? this.signedWhole(c.diff) : this.pct(c.share);
  }

  /** "+2,214 € · +10.4%", or "+1,577 € (was 160 €)" when a share would say nothing */
  changeText(now: number, before: number): string {
    const c = change(now, before);
    return c.share === null ? `${this.signedWhole(c.diff)} (${this.i18n.t('salary.was', {before: this.whole(before)})})`
      : `${this.signedWhole(c.diff)} · ${this.pct(c.share)}`;
  }

  arrow(diff: number): string {
    return diff >= 0.5 ? '▲' : diff <= -0.5 ? '▼' : '=';
  }

  /** green up and red down for what is yours (net, gross, pay); taxes, contributions and TFR in a neutral grey */
  tone(diff: number, good: boolean): string {
    return !good || Math.abs(diff) < 0.5 ? 'd flat' : diff > 0 ? 'd up' : 'd down';
  }

  cap(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
}
