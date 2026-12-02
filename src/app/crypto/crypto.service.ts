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
}
