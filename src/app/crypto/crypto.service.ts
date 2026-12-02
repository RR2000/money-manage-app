import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable, timeout} from 'rxjs';
import {CALL_TIMEOUT_MS} from '../accounts/accounts.service';

export interface CryptoHolding {
  /** the exchange or app: REVOLUT, BINANCE... */
  source: string;
  asset: string;
  units: number;
  /** euro a unit; null: no price known */
  price: number | null;
  value: number | null;
  cost: number;
  unrealised: number | null;
}

/** GET /api/crypto */
export interface CryptoOverview {
  currency: string;
  today: string;
  totals: { value: number; cost: number; unrealised: number; realised: number; income: number };
  holdings: CryptoHolding[];
  history: { date: string; value: number }[];
  sources: string[];
  prices: { source: string; fetchedAt: string | null; lastError: string | null };
}

/** POST /api/crypto/import */
export interface CryptoImportResult {
  dryRun: boolean;
  source: string;
  rows: number;
  existing: number;
  fresh: number;
  byKind: Record<string, number>;
  firstFresh: string | null;
  lastFresh: string | null;
  added: number;
}

/** an asset of a wallet at its last reading; price and value: today's, null when no price is known */
export interface WalletBalance {
  asset: string;
  units: number;
  price: number | null;
  value: number | null;
}

/** a watch-only wallet: only its public address */
export interface CryptoWallet {
  id: number;
  chain: string;
  /** lowercase 0x + 40 hex */
  address: string;
  label: string;
  /** its holdings in the overview: "BSC <label>" */
  source: string;
  createdAt: string;
  /** the last reading that worked; null: never read */
  lastRefreshAt: string | null;
  /** what went wrong at the last reading (UNREACHABLE, RPC_ERROR, BAD_DATA...) */
  lastError: string | null;
  firstDay: string | null;
  lastDay: string | null;
  balances: WalletBalance[];
  value: number;
}

/** GET /api/crypto/wallets */
export interface CryptoWallets {
  /** false: this server does not read the chains */
  enabled: boolean;
  /** false: no indexer, the history of a wallet starts at its first reading */
  historyConfigured: boolean;
  chains: string[];
  /** what is read: the coin and the tokens of the list */
  assets: string[];
  wallets: CryptoWallet[];
}

export interface CryptoWalletRequest {
  chain: string;
  address: string;
  label: string | null;
}

/** the exchanges whose files can be read */
export const CRYPTO_SOURCES = ['REVOLUT', 'BINANCE'] as const;

@Injectable({providedIn: 'root'})
export class CryptoService {
  private http = inject(HttpClient);

  overview(): Observable<CryptoOverview> {
    return this.http.get<CryptoOverview>('/api/crypto').pipe(timeout(CALL_TIMEOUT_MS));
  }

  importFile(file: File, source: string, dryRun: boolean): Observable<CryptoImportResult> {
    const form = new FormData();
    form.append('file', file);
    form.append('source', source);
    form.append('dryRun', String(dryRun));
    return this.http.post<CryptoImportResult>('/api/crypto/import', form).pipe(timeout(120 * 1000));
  }

  wallets(): Observable<CryptoWallets> {
    return this.http.get<CryptoWallets>('/api/crypto/wallets').pipe(timeout(CALL_TIMEOUT_MS));
  }

  addWallet(request: CryptoWalletRequest): Observable<CryptoWallet> {
    return this.http.post<CryptoWallet>('/api/crypto/wallets', request).pipe(timeout(CALL_TIMEOUT_MS));
  }

  deleteWallet(id: number): Observable<void> {
    return this.http.delete<void>(`/api/crypto/wallets/${id}`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** every wallet read now by the server: a few seconds a wallet */
  refreshWallets(): Observable<CryptoWallets> {
    return this.http.post<CryptoWallets>('/api/crypto/wallets/refresh', null).pipe(timeout(120 * 1000));
  }
}
