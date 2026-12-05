import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable, timeout} from 'rxjs';
import {MovementSource} from '../ui/source-tag.component';
import {BankLink} from '../banks/banking.service';
import type {TransferKind, TransferReason} from './transfers.service';

export const CALL_TIMEOUT_MS = 30 * 1000;

/** A money account (GET /api/money-accounts): rows by source, first and last day, a bank importing into it. */
export interface MoneyAccount {
  /** id of its page, a hash of the name: the name never goes in a URL */
  id: string;
  name: string;
  rows: number;
  fileRows: number;
  manualRows: number;
  bankRows: number;
  firstDate: string | null;
  lastDate: string | null;
  linked: boolean;
  balance: number | null;
  currency: string;
  /** another currency: the balance in euro at today's ECB rate (null for euro, or without a rate) */
  balanceEur?: number | null;
  /** a derived savings account: rebuilt from the transfers of another account */
  derived?: boolean;
}

/** GET /api/money-accounts/{id} */
export interface AccountDetail {
  id: string;
  name: string;
  currency: string;
  balance: number | null;
  balanceDate: string | null;
  monthIn: number;
  monthOut: number;
  rows: number;
  firstDate: string | null;
  lastDate: string | null;
  linked: boolean;
}

export interface Movement {
  id: number;
  datetime: string;
  description: string;
  amount: number;
  currency: string | null;
  source: MovementSource;
  balance: number | null;
  /** its account and the id of its page */
  accountId?: string;
  account?: string;
  /** its category, null: none; who gave it */
  categoryId?: number | null;
  category?: string | null;
  categorySource?: 'RULE' | 'MANUAL' | null;
  /** a transfer (between own accounts, to or from a broker): not spending, not income */
  internalTransfer?: boolean;
  /** what transfer, why the app says so, and whether the user chose it on this movement */
  transferKind?: TransferKind | null;
  transferReason?: TransferReason | null;
  transferByHand?: boolean;
  /** a row of a derived savings account: the mirror of a transfer, estimated interest, a correction, the opening */
  derivedKind?: 'MIRROR' | 'INTEREST' | 'CORRECTION' | 'OPENING' | null;
}

/** A derived savings account (GET /api/derived-accounts): a pocket the bank does not share, rebuilt from transfers. */
export interface DerivedAccount {
  id: number;
  name: string;
  /** ids of the pages of the account and of its source */
  accountId: string;
  sourceAccount: string;
  sourceAccountId: string;
  /** a transfer's description contains one of these (any case) */
  patterns: string[];
  /** yearly interest in %, null: none */
  annualRate: number | null;
  openingBalance: number | null;
  openingDate: string | null;
  currency: string;
  balance: number;
  /** transfers found in the source */
  transfers: number;
  /** the estimated interest added so far */
  estimatedInterest: number;
  /** the real balances given (a correction on each day) */
  realBalances: { id: number; day: string; balance: number }[];
}

export interface DerivedAccountRequest {
  name: string;
  sourceAccount: string;
  patterns: string[];
  annualRate: number | null;
  openingBalance: number | null;
  openingDate: string | null;
}

export interface MovementPage {
  items: Movement[];
  hasMore: boolean;
}

export type MovementKind = 'ALL' | 'IN' | 'OUT';
export type TransferFilter = 'ALL' | 'ONLY' | 'NONE';

export interface MovementQuery {
  q?: string;
  kind?: MovementKind;
  /** only the ones without a category */
  uncategorized?: boolean;
  /** with the transfers (ALL), only them, or without them */
  transfers?: TransferFilter;
  offset?: number;
  limit?: number;
}

export interface BalancePoint {
  date: string;
  balance: number;
}

/**
 * The reminder to import a new statement (GET /api/money-accounts/reminders), of an account fed by files: on or off,
 * after how many days; `automatic`: no choice made (on for an account updated in the last year, after 30 days);
 * `lastDate`: its newest movement from a file, `lastImport`: its latest import, `since`: the later of the two;
 * `due`: on and `since` older than its days; `kind`: the import kind of its latest import.
 */
export interface AccountReminder {
  accountId: string;
  account: string;
  enabled: boolean;
  days: number;
  automatic: boolean;
  lastDate: string | null;
  lastImport: string | null;
  since: string | null;
  daysSince: number | null;
  due: boolean;
  kind: string | null;
}

/** the days a reminder can wait, as the server takes them */
export const REMINDER_MAX_DAYS = 365;

/** The bank link of a money account, when a bank imports into it. */
export interface AccountBank {
  link: BankLink;
  accountId: number | string;
}

@Injectable({providedIn: 'root'})
export class AccountsService {
  private http = inject(HttpClient);

  list(): Observable<MoneyAccount[]> {
    return this.http.get<MoneyAccount[]>('/api/money-accounts').pipe(timeout(CALL_TIMEOUT_MS));
  }

  detail(id: string): Observable<AccountDetail> {
    return this.http.get<AccountDetail>(`/api/money-accounts/${encodeURIComponent(id)}`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  balances(id: string, from: string | null): Observable<BalancePoint[]> {
    return this.http.get<BalancePoint[]>(`/api/money-accounts/${encodeURIComponent(id)}/balances`,
      from ? {params: {from}} : {}).pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** the search travels in the body: descriptions and amounts never go in a URL; `id` empty: every account */
  movements(id: string, query: MovementQuery): Observable<MovementPage> {
    const url = id ? `/api/money-accounts/${encodeURIComponent(id)}/movements` : '/api/money-accounts/movements';
    return this.http.post<MovementPage>(url, query).pipe(timeout(CALL_TIMEOUT_MS));
  }

  derived(): Observable<DerivedAccount[]> {
    return this.http.get<DerivedAccount[]>('/api/derived-accounts').pipe(timeout(CALL_TIMEOUT_MS));
  }

  createDerived(request: DerivedAccountRequest): Observable<DerivedAccount> {
    return this.http.post<DerivedAccount>('/api/derived-accounts', request).pipe(timeout(CALL_TIMEOUT_MS));
  }

  updateDerived(id: number, request: DerivedAccountRequest): Observable<DerivedAccount> {
    return this.http.put<DerivedAccount>(`/api/derived-accounts/${id}`, request).pipe(timeout(CALL_TIMEOUT_MS));
  }

  deleteDerived(id: number): Observable<void> {
    return this.http.delete<void>(`/api/derived-accounts/${id}`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** the real balance at the end of a day (today if null): a correction is added on that day */
  setDerivedBalance(id: number, day: string | null, balance: number): Observable<DerivedAccount> {
    return this.http.post<DerivedAccount>(`/api/derived-accounts/${id}/balance`, {day, balance})
      .pipe(timeout(CALL_TIMEOUT_MS));
  }

  deleteDerivedBalance(id: number, balanceId: number): Observable<DerivedAccount> {
    return this.http.delete<DerivedAccount>(`/api/derived-accounts/${id}/balance/${balanceId}`)
      .pipe(timeout(CALL_TIMEOUT_MS));
  }

  reminders(): Observable<AccountReminder[]> {
    return this.http.get<AccountReminder[]>('/api/money-accounts/reminders').pipe(timeout(CALL_TIMEOUT_MS));
  }

  setReminder(id: string, enabled: boolean, days: number | null): Observable<AccountReminder> {
    return this.http.put<AccountReminder>(`/api/money-accounts/${encodeURIComponent(id)}/reminder`, {enabled, days})
      .pipe(timeout(CALL_TIMEOUT_MS));
  }

  delete(name: string, confirm: string): Observable<{ name: string; rows: number }> {
    return this.http.post<{ name: string; rows: number }>('/api/money-accounts/delete', {name, confirm})
      .pipe(timeout(CALL_TIMEOUT_MS));
  }
}

/** whole days before a consent ends (0: today), null without a date */
export function consentDaysLeft(link: BankLink, now = new Date()): number | null {
  if (!link.validUntil) {
    return null;
  }
  const end = new Date(link.validUntil);
  if (isNaN(end.getTime())) {
    return null;
  }
  return Math.max(0, Math.floor((end.getTime() - now.getTime()) / 86400000));
}
