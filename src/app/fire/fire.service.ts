import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable, timeout} from 'rxjs';
import {InflationInfo} from '../plan/plan.service';

const CALL_TIMEOUT_MS = 30 * 1000;

/** The FIRE settings (GET/PUT /api/fire): rates in percent, amounts in euro of today. */
export interface FireSettings {
  birthDate: string | null;
  /** the yearly expenses expected in FI; null: the fixed costs plus the variable spending found */
  expectedExpenses: number | null;
  months: 12 | 24;
  withdrawalRate: number;
  /** a month; null: the PAC default (1000) */
  monthlySaving: number | null;
  savingIncrease: number;
  ratePrudent: number;
  rateBase: number;
  rateOptimistic: number;
  includeRealEstate: boolean;
  includeOtherAssets: boolean;
  includeDebts: boolean;
  excludedCategories: number[];
  excludedMovements: number[];
  pensionMonthly: number | null;
  pensionAge: number | null;
}

export interface CategorySpend {
  categoryId: number | null;
  category: string | null;
  yearly: number;
  excluded: boolean;
}

export interface FixedCheck {
  categoryId: number;
  category: string;
  planned: number;
  paid: number;
}

export interface FireFacts {
  months: number;
  fixedYearly: number;
  variableYearly: number;
  /** the planned expenses (every N years), a year in euro of today; in computedExpenses (absent from older servers) */
  plannedYearly?: number;
  computedExpenses: number;
  variableByCategory: CategorySpend[];
  fixedCheck: FixedCheck[];
  investments: number;
  cash: number;
  realEstate: number;
  otherAssets: number;
  debts: number;
  investable: number;
  gainShare: number | null;
  actualMonthlySaving: number;
  historicalXirr: number | null;
  historicalRealXirr: number | null;
  inflation: InflationInfo | null;
  /** the pension funds: not investable before `accessAge`, then they count (absent from older servers) */
  pensionFund?: { value: number; monthlyContribution: number; accessAge: number; ageKnown: boolean } | null;
  /** credits (money lent, coming back) and cash-like other assets: always in the investable money */
  liquidOtherAssets?: number;
}

export interface FireScenario {
  key: 'PRUDENT' | 'BASE' | 'OPTIMISTIC';
  rate: number;
  /** yyyy-MM, null: not within 60 years */
  fiMonth: string | null;
  age: number | null;
  fiNumber: number | null;
}

export interface FireLever {
  key: 'SAVE_100_MORE' | 'EXPENSES_10_LESS' | 'HALF_FROM_WORK';
  fiMonth: string | null;
  age: number | null;
}

export interface FireResult {
  expenses: number;
  fiNumber: number;
  fiNumbers: { rate: number; fiNumber: number }[];
  scenarios: FireScenario[];
  levers: FireLever[];
  /** yyyy-MM, one a year */
  labels: string[];
  prudent: number[];
  base: number[];
  optimistic: number[];
  target: number[];
}

export interface FireAnswer {
  settings: FireSettings;
  facts: FireFacts;
  result: FireResult;
}

@Injectable({providedIn: 'root'})
export class FireService {
  private http = inject(HttpClient);

  get(): Observable<FireAnswer> {
    return this.http.get<FireAnswer>('/api/fire').pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** what if: the numbers with these settings, nothing saved */
  preview(settings: FireSettings): Observable<FireAnswer> {
    return this.http.post<FireAnswer>('/api/fire/preview', settings).pipe(timeout(CALL_TIMEOUT_MS));
  }

  save(settings: FireSettings): Observable<FireAnswer> {
    return this.http.put<FireAnswer>('/api/fire/settings', settings).pipe(timeout(CALL_TIMEOUT_MS));
  }
}
