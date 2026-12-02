import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable, timeout} from 'rxjs';
import {CALL_TIMEOUT_MS} from '../accounts/accounts.service';

/** the default age a pension fund opens at, when neither the fund nor the FIRE settings say one */
export const DEFAULT_ACCESS_AGE = 67;

export interface PensionFundRow {
  day: string;
  /** paid in from the start up to this day; null: not known */
  contributed: number | null;
  value: number;
  /** ESTIMATE: rebuilt from what the user remembers; STATEMENT: from the fund's statement */
  source: 'ESTIMATE' | 'STATEMENT';
}

/** GET /api/pension-funds: a fund with its latest value, what was paid in, the growth, and its rows (oldest first) */
export interface PensionFund {
  id: number;
  name: string;
  provider: string | null;
  currency: string;
  /** null: the age of the state pension of the FIRE settings, or 67 */
  accessAge: number | null;
  /** what goes in every month from now on */
  monthlyContribution: number | null;
  valueDay: string | null;
  value: number | null;
  contributed: number | null;
  growth: number | null;
  /** the latest value is an estimate */
  estimate: boolean;
  rows: PensionFundRow[];
}

export interface PensionFundRequest {
  name: string;
  provider: string | null;
  currency: string | null;
  accessAge: number | null;
  monthlyContribution: number | null;
}

@Injectable({providedIn: 'root'})
export class PensionService {
  private http = inject(HttpClient);

  list(): Observable<PensionFund[]> {
    return this.http.get<PensionFund[]>('/api/pension-funds').pipe(timeout(CALL_TIMEOUT_MS));
  }

  create(request: PensionFundRequest): Observable<PensionFund> {
    return this.http.post<PensionFund>('/api/pension-funds', request).pipe(timeout(CALL_TIMEOUT_MS));
  }

  update(id: number, request: PensionFundRequest): Observable<PensionFund> {
    return this.http.put<PensionFund>(`/api/pension-funds/${id}`, request).pipe(timeout(CALL_TIMEOUT_MS));
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`/api/pension-funds/${id}`).pipe(timeout(CALL_TIMEOUT_MS));
  }
}
