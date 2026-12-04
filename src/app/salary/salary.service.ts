import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable, timeout} from 'rxjs';
import {CALL_TIMEOUT_MS} from '../accounts/accounts.service';


/**
 * what happens to a file: NEW (added, or to be added), THERE (already there, or earlier in the same batch), DIFFERENT
 * (another one for that month or year is there: not written over), NOT_ADDING_UP (its lines do not make its totals),
 * UNREADABLE
 */
export type SalaryFileStatus = 'NEW' | 'THERE' | 'DIFFERENT' | 'NOT_ADDING_UP' | 'UNREADABLE';

export interface SalaryFile {
  name: string;
  kind: 'PAYSLIP' | 'CERTIFICATE' | null;
  /** '2026-03', '2025-12-13' (the thirteenth month), '2025' (a certificate) */
  period: string | null;
  status: SalaryFileStatus;
  gross: number | null;
  net: number | null;
  problems: string[];
}

/** POST /api/salary/import (on the import page) */
export interface SalaryImport {
  dryRun: boolean;
  files: SalaryFile[];
  payslipsAdded: number;
  certificatesAdded: number;
}

/** the bank credit of a pay day; difference: the bank less the net pay */
export interface SalaryBankMatch {
  transactionId: number;
  account: string;
  day: string;
  amount: number;
  difference: number;
}

export interface SalaryMonth {
  id: number;
  employer: string;
  year: number;
  month: number;
  thirteenth: boolean;
  payDay: string | null;
  gross: number;
  deductions: number;
  net: number;
  taxable: number | null;
  incomeTax: number | null;
  social: number;
  regionalTax: number;
  municipalTax: number;
  tfrToFund: number;
  tfrToTreasury: number;
  overtime: number;
  bonus: number;
  thirteenthPay: number;
  benefits: number;
  bank: SalaryBankMatch | null;
  /** the net pay of every payslip paid that day (a December and its thirteenth) */
  netOfPayDay: number | null;
  /** the monthly pay of the contract that month (no overtime, one-offs, holidays paid out or arrears); 0: none */
  basePay: number;
}

/** a figure of the certificate against the same one from the payslips; difference: payslips less certificate */
export interface SalaryCheck {
  name: 'income' | 'incomeTax' | 'social' | 'regionalTax' | 'municipalBalance';
  payslips: number | null;
  certificate: number | null;
  difference: number | null;
}

export interface SalaryYear {
  year: number;
  payslips: number;
  gross: number;
  net: number;
  taxable: number;
  incomeTax: number;
  social: number;
  regionalTax: number;
  municipalTax: number;
  tfrToFund: number;
  tfrToTreasury: number;
  overtime: number;
  bonus: number;
  thirteenthPay: number;
  certificateId: number | null;
  checks: SalaryCheck[];
}

/**
 * RECEIVED: the fund got the same amount, lag months later; RECEIVED_TOGETHER: with the next month's in one payment;
 * AMOUNT_DIFFERENT: another amount (difference: fund less payslips); NOT_COVERED: due outside the statements imported;
 * MISSING: not at the fund although a statement covers it
 */
export type TfrMonthStatus = 'RECEIVED' | 'RECEIVED_TOGETHER' | 'AMOUNT_DIFFERENT' | 'NOT_COVERED' | 'MISSING';

export interface TfrMonth {
  /** '2026-03' */
  month: string;
  payslips: number;
  fundDay: string | null;
  fund: number | null;
  status: TfrMonthStatus;
  lag: number | null;
  difference: number | null;
}

/** a TFR row of the fund no payslip matches: NO_PAYSLIP (none imported for that month) or NOT_MATCHED */
export interface TfrUnmatched {
  day: string;
  amount: number;
  pending: boolean;
  status: 'NO_PAYSLIP' | 'NOT_MATCHED';
}

/**
 * One year: the payslips' TFR, the TFR the fund received in it, what reached the fund in a later year, what came from
 * earlier years' payslips, not covered by a statement, received for a month with no payslip, and what is left
 * unexplained; then the fund's own and employer contributions, other, fees, pending at the end, value at the end.
 */
export interface TfrYear {
  year: number;
  payslips: number;
  fund: number;
  toLaterYears: number;
  fromEarlierYears: number;
  notCovered: number;
  noPayslip: number;
  unexplained: number;
  employee: number;
  employer: number;
  other: number;
  fees: number;
  pending: number;
  valueDay: string | null;
  value: number | null;
}

export interface TfrStatement {
  year: number;
  startDay: string | null;
  day: string;
  value: number;
  tfrTotal: number | null;
  employeeTotal: number | null;
  employerTotal: number | null;
  otherTotal: number | null;
}

/** the payslips' TFR to the fund against the fund's statements */
export interface TfrCheck {
  coveredFrom: string;
  coveredTo: string;
  usualLag: number;
  payslips: number;
  fund: number;
  notCovered: number;
  noPayslip: number;
  unexplained: number;
  employee: number;
  employer: number;
  other: number;
  fees: number;
  pending: number;
  latest: TfrStatement;
  years: TfrYear[];
  months: TfrMonth[];
  unmatched: TfrUnmatched[];
}

/** GET /api/salary */
export interface SalaryOverview {
  months: SalaryMonth[];
  years: SalaryYear[];
  tfrToFund: number;
  /** null: no statement of a fund imported (absent from an older backend) */
  tfrCheck?: TfrCheck | null;
}

export interface PensionEstimateRow {
  day: string;
  paidIn: number;
  fromPayslips: boolean;
  contributed: number;
  value: number;
}

/** POST /api/salary/pension-estimate/{fundId} */
export interface PensionEstimate {
  dryRun: boolean;
  fundId: number;
  statementDay: string | null;
  statementValue: number | null;
  statementContributed: number | null;
  /** paid in up to the statement: the payslips, and the fund's monthly contribution after the last payslip */
  contributed: number;
  fromPayslips: number;
  /** contributed less the statement's */
  difference: number | null;
  monthlyRate: number;
  yearlyRate: number;
  rows: PensionEstimateRow[];
}

@Injectable({providedIn: 'root'})
export class SalaryService {
  private http = inject(HttpClient);

  overview(): Observable<SalaryOverview> {
    return this.http.get<SalaryOverview>('/api/salary').pipe(timeout(CALL_TIMEOUT_MS));
  }

  deletePayslip(id: number): Observable<void> {
    return this.http.delete<void>(`/api/salary/payslips/${id}`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  pensionEstimate(fundId: number, dryRun: boolean): Observable<PensionEstimate> {
    return this.http.post<PensionEstimate>(`/api/salary/pension-estimate/${fundId}?dryRun=${dryRun}`, null)
      .pipe(timeout(CALL_TIMEOUT_MS));
  }
}
