import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable, timeout} from 'rxjs';
import {CALL_TIMEOUT_MS} from '../accounts/accounts.service';
import {I18nService} from '../i18n/i18n.service';
import {MessageKey} from '../i18n/messages.en';

export type TaxCategory = 'SECURITIES' | 'CRYPTO';
export type TaxRegime = 'DECLARATIVE' | 'ADMINISTERED';
export const TAX_REGIMES: readonly TaxRegime[] = ['DECLARATIVE', 'ADMINISTERED'];

/**
 * The tax on the gains realised in one year and category, at the sources in the declarative regime: gains and losses
 * netted, times the rate. ACCRUING: the year is not over; DUE: over and not paid; PAID: by the F24 payment found among
 * the movements (`paymentId`) or by hand (`manual`). `manual` with an open state: kept open by hand.
 */
export interface TaxLiability {
  year: number;
  category: TaxCategory;
  sales: number;
  gains: number;
  losses: number;
  net: number;
  /** 0.26 = 26% */
  rate: number;
  amount: number;
  dueDate: string;
  state: 'ACCRUING' | 'DUE' | 'PAID';
  manual: boolean;
  paidOn: string | null;
  paymentId: number | null;
  paymentText: string | null;
}

/** the regime of a source of sales; `set`: chosen by the user, else the default (declarative) */
export interface TaxRegimeView {
  source: string;
  category: TaxCategory;
  regime: TaxRegime;
  set: boolean;
}

/** what selling everything today would cost in taxes, for information only (not in the net worth) */
export interface LatentTaxes {
  securitiesGain: number;
  securitiesTax: number;
  cryptoGain: number;
  cryptoRate: number;
  cryptoTax: number;
  total: number;
}

export type CryptoAssetClass = 'FIAT' | 'CRYPTO' | 'EMT_STABLECOIN' | 'OTHER_STABLECOIN';
export type CryptoOperation = 'CRYPTO_TO_EUR' | 'STABLE_TO_EUR' | 'CRYPTO_TO_EMT' | 'CRYPTO_TO_OTHER_STABLE'
  | 'CRYPTO_TO_CRYPTO' | 'STABLE_TO_CRYPTO' | 'STABLE_TO_STABLE';

/**
 * Which crypto exchanges the user counts as taxable, beyond the sure cases (to euro: always; between crypto: never):
 * with e-money tokens (USDC, EURC...) and with the other stablecoins (USDT, BUSD...: uncertain). `set`: chosen by the
 * user, else the Agenzia's reading (`agenzia`); `differsOnEmt`: e-money tokens not taxable here, unlike that reading.
 */
export interface CryptoRuleView {
  cryptoToEmt: boolean;
  cryptoToOtherStable: boolean;
  set: boolean;
  agenzia: { cryptoToEmt: boolean; cryptoToOtherStable: boolean };
  differsOnEmt: boolean;
  assets: { asset: string; assetClass: CryptoAssetClass }[];
}

/** the crypto disposals of a year of one kind of operation, taxable or not: what they realised (or would have) */
export interface CryptoOperationTotal {
  year: number;
  operation: CryptoOperation;
  taxable: boolean;
  count: number;
  value: number;
  cost: number;
  gains: number;
  losses: number;
  net: number;
}

/** GET /api/taxes */
export interface TaxesOverview {
  today: string;
  liabilities: TaxLiability[];
  /** owed today on the open liabilities together */
  open: number;
  regimes: TaxRegimeView[];
  latent: LatentTaxes;
  cryptoRule?: CryptoRuleView | null;
  cryptoOperations?: CryptoOperationTotal[];
}

@Injectable({providedIn: 'root'})
export class TaxesService {
  private http = inject(HttpClient);

  overview(): Observable<TaxesOverview> {
    return this.http.get<TaxesOverview>('/api/taxes').pipe(timeout(CALL_TIMEOUT_MS));
  }

  setRegime(source: string, regime: TaxRegime): Observable<TaxRegimeView> {
    return this.http.put<TaxRegimeView>(`/api/taxes/regimes/${encodeURIComponent(source)}`, {regime})
      .pipe(timeout(CALL_TIMEOUT_MS));
  }

  setCryptoRule(cryptoToEmt: boolean, cryptoToOtherStable: boolean): Observable<CryptoRuleView> {
    return this.http.put<CryptoRuleView>('/api/taxes/crypto-rule', {cryptoToEmt, cryptoToOtherStable})
      .pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** paid on a day, or kept open (`paidOn` null) */
  setLiability(l: TaxLiability, paidOn: string | null): Observable<TaxesOverview> {
    return this.http.put<TaxesOverview>(`/api/taxes/liabilities/${l.year}/${l.category}`,
      paidOn ? {paid: true, paidOn} : {paid: false}).pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** back to automatic: closed by its F24 payment when one is found */
  reset(l: TaxLiability): Observable<TaxesOverview> {
    return this.http.delete<TaxesOverview>(`/api/taxes/liabilities/${l.year}/${l.category}`)
      .pipe(timeout(CALL_TIMEOUT_MS));
  }
}

/** "Taxes on 2026 gains: securities" */
export function liabilityName(i18n: I18nService, l: TaxLiability): string {
  return i18n.t('taxes.name', {year: l.year, category: i18n.t(('taxes.category.' + l.category) as MessageKey)});
}

/**
 * The crypto taxes of the current year are provisional: the year is not over and how exchanges into stablecoins are
 * taxed is a choice of the user (with the accountant).
 */
export function liabilityProvisional(l: TaxLiability, today: string): boolean {
  return l.category === 'CRYPTO' && l.state !== 'PAID' && String(l.year) === today.slice(0, 4);
}

/** "gains €120.00, losses −€50.00, net €70.00 at 26% · 2 sales" */
export function liabilityMeta(i18n: I18nService, l: TaxLiability): string {
  const m = (v: number) => i18n.money(v, 'EUR', 2);
  return i18n.t('taxes.meta', {gains: m(l.gains), losses: i18n.signedMoney(l.losses, 'EUR', 2), net: m(l.net),
    rate: i18n.percent(l.rate, 1), sales: l.sales});
}

/**
 * Where a liability is, in words, and whether it needs a hand: due on a day (late when the day is past), paid by an
 * F24 found among the movements, paid by hand, kept open by hand.
 */
export function liabilityStatus(i18n: I18nService, l: TaxLiability, today: string): { text: string; warn: boolean } {
  if (l.state === 'PAID') {
    if (l.paymentId !== null) {
      return {text: i18n.t('taxes.paid.payment', {date: i18n.date(l.paidOn), text: l.paymentText ?? ''}), warn: false};
    }
    return {text: i18n.t('taxes.paid.manual', {date: i18n.date(l.paidOn)}), warn: false};
  }
  const late = l.dueDate < today;
  const due = i18n.t(late ? 'taxes.late' : l.state === 'ACCRUING' ? 'taxes.accruing' : 'taxes.due',
    {date: i18n.date(l.dueDate)});
  return {text: l.manual ? due + ' ' + i18n.t('taxes.keptOpen') : due, warn: late};
}
