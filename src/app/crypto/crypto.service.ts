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
  /** money put into contracts of the wallets (staking, farms, pools, sales) and what came back */
  defi?: DefiPosition[];
}

/** a DeFi position: the contract, what it says of itself, cost in, value back, the gain once closed */
export interface DefiPosition {
  contract: string;
  kind: string | null;
  name: string | null;
  symbol: string | null;
  first: string;
  last: string;
  cost: number;
  returned: number;
  realised: number | null;
  state: 'OPEN' | 'CLOSED';
  assetsIn: string[];
  assetsOut: string[];
  sends: number;
  returns: number;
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
  /** the history from the indexer: the first block not read yet (0: not started), when, what stopped it */
  historyNextBlock?: number;
  historyScannedAt?: string | null;
  historyError?: string | null;
  historyTransfers?: number;
}

/** what the server judged a token of the history: VALUED, ILLIQUID, UNPRICED, SPAM, PENDING */
export type TokenVerdict = 'VALUED' | 'ILLIQUID' | 'UNPRICED' | 'SPAM' | 'PENDING';
/** the user's say on a token, on top of the verdict; null: the verdict */
export type TokenChoice = 'WHITELIST' | 'SPAM' | 'HIDDEN';

/** a token seen in the history of the wallets (name and symbol are the token's own: text only, never a link) */
export interface WalletToken {
  chain: string;
  contract: string;
  symbol: string;
  name: string | null;
  verdict: TokenVerdict | null;
  reason: string | null;
  choice: TokenChoice | null;
  /** in the holdings and the totals */
  counted: boolean;
  /** counted although it has no price or too little liquidity (whitelisted) */
  illiquid: boolean;
  /** its name in the holdings, when counted */
  asset: string | null;
  priceId: string | null;
  liquidityUsd: number | null;
  volumeUsd: number | null;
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
  /** the tokens seen in the history (none without an indexer) */
  tokens?: WalletToken[];
}

export interface CryptoWalletRequest {
  chain: string;
  address: string;
  label: string | null;
}

/** what the user made on one token of his wallets, from his own swaps */
export interface TokenGain {
  contract: string;
  symbol: string;
  name: string | null;
  verdict: string | null;
  reason: string | null;
  spam: boolean;
  countedToday: boolean;
  firstBuy: string | null;
  lastSell: string | null;
  buys: number;
  sells: number;
  inBnb: number;
  inEur: number;
  outBnb: number;
  outEur: number;
  unitsBought: number | null;
  unitsSold: number | null;
  unitsWithoutSwap: number | null;
  held: number | null;
  realisedEur: number;
  realisedBnb: number;
  heldValueEur: number;
}

/** GET /api/crypto/wallets/performance: money in and out of the wallets, and each token, winners first */
export interface TokenGains {
  flows: { inEur: number; outEur: number; inBnb: number; outBnb: number; deposits: number; withdrawals: number };
  realisedEur: number;
  realisedBnb: number;
  heldValueEur: number;
  tokens: TokenGain[];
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

  /** the user's say on a token: WHITELIST, SPAM, HIDDEN, or null for the server's verdict */
  chooseToken(contract: string, choice: TokenChoice | null): Observable<WalletToken> {
    return this.http.put<WalletToken>(`/api/crypto/wallets/tokens/${encodeURIComponent(contract)}`, {choice})
      .pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** what the user made on each token of his wallets */
  tokenGains(): Observable<TokenGains> {
    return this.http.get<TokenGains>('/api/crypto/wallets/performance').pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** the history of every wallet read again by the server, in the background */
  readHistory(): Observable<void> {
    return this.http.post<void>('/api/crypto/wallets/history', null).pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** every wallet read now by the server: a few seconds a wallet */
  refreshWallets(): Observable<CryptoWallets> {
    return this.http.post<CryptoWallets>('/api/crypto/wallets/refresh', null).pipe(timeout(120 * 1000));
  }
}
