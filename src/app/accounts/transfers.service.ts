import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable, timeout} from 'rxjs';
import {CALL_TIMEOUT_MS} from './accounts.service';

/** a transfer between own accounts (another bank, a pocket, oneself) or to and from a broker */
export type TransferKind = 'OWN' | 'INVESTMENT';
/** why a movement is a transfer */
export type TransferReason = 'DERIVED' | 'BROKER' | 'SAVINGS' | 'PAIR' | 'OWN_NAME' | 'RULE' | 'MANUAL';
/** the choice on one movement; AUTO: back to what the app finds */
export type TransferChoice = 'OWN' | 'INVESTMENT' | 'NONE' | 'AUTO';
/** where a rule looks: the whole text, or the other side of the movement (the name after "To", "From"...) */
export type TransferMatch = 'TEXT' | 'NAME';
export type TransferRuleKind = 'OWN' | 'INVESTMENT' | 'NONE';

export interface TransferRule {
  id: number;
  pattern: string;
  match: TransferMatch;
  kind: TransferRuleKind;
  /** the rule counts from this day on; null: always */
  validFrom?: string | null;
}

/** GET /api/transfers: how many movements are transfers, the names recognised as the user's, his rules */
export interface TransfersOverview {
  own: number;
  investment: number;
  byHand: number;
  byReason: Record<string, number>;
  ownNames: string[];
  rules: TransferRule[];
}

/** PUT /api/movements/{id}/transfer */
export interface TransferAnswer {
  id: number;
  internalTransfer: boolean;
  transferKind: TransferKind | null;
  transferReason: TransferReason | null;
  transferByHand: boolean;
}

@Injectable({providedIn: 'root'})
export class TransfersService {
  private http = inject(HttpClient);

  overview(): Observable<TransfersOverview> {
    return this.http.get<TransfersOverview>('/api/transfers').pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** the detection on every movement again */
  detect(): Observable<TransfersOverview> {
    return this.http.post<TransfersOverview>('/api/transfers/detect', null).pipe(timeout(CALL_TIMEOUT_MS));
  }

  addRule(rule: { pattern: string; match: TransferMatch; kind: TransferRuleKind; validFrom?: string | null }):
    Observable<TransfersOverview> {
    return this.http.post<TransfersOverview>('/api/transfers/rules', rule).pipe(timeout(CALL_TIMEOUT_MS));
  }

  deleteRule(id: number): Observable<TransfersOverview> {
    return this.http.delete<TransfersOverview>(`/api/transfers/rules/${id}`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  choose(movementId: number, kind: TransferChoice): Observable<TransferAnswer> {
    return this.http.put<TransferAnswer>(`/api/movements/${movementId}/transfer`, {kind}).pipe(timeout(CALL_TIMEOUT_MS));
  }
}
