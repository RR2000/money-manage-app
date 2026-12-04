import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable, timeout} from 'rxjs';
import {CALL_TIMEOUT_MS} from '../accounts/accounts.service';

export const SALARY_MAX_FILES = 60;
/** all the files of one import together: the server takes requests of 20 MB at most */
export const SALARY_MAX_BYTES = 19 * 1024 * 1024;
const IMPORT_TIMEOUT_MS = 3 * 60 * 1000;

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

/** POST /api/salary/import */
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

/** GET /api/salary */
export interface SalaryOverview {
  months: SalaryMonth[];
  years: SalaryYear[];
  tfrToFund: number;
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

  importFiles(files: File[], dryRun: boolean): Observable<SalaryImport> {
    const form = new FormData();
    files.forEach(f => form.append('files', f, f.name));
    form.append('dryRun', String(dryRun));
    return this.http.post<SalaryImport>('/api/salary/import', form).pipe(timeout(IMPORT_TIMEOUT_MS));
  }

  deletePayslip(id: number): Observable<void> {
    return this.http.delete<void>(`/api/salary/payslips/${id}`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  pensionEstimate(fundId: number, dryRun: boolean): Observable<PensionEstimate> {
    return this.http.post<PensionEstimate>(`/api/salary/pension-estimate/${fundId}?dryRun=${dryRun}`, null)
      .pipe(timeout(CALL_TIMEOUT_MS));
  }
}
