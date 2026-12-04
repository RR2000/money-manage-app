import {inject, Injectable} from '@angular/core';
import {HttpClient, HttpHeaders} from '@angular/common/http';
import {from, Observable, switchMap, timeout} from 'rxjs';
import {map} from 'rxjs/operators';
import {CALL_TIMEOUT_MS} from '../accounts/accounts.service';
import {ImportKind, kindMeta} from './import-kinds';
import {DetectedFile, RecentImport} from './import-types';

/** reading many PDFs takes a while */
const FILE_TIMEOUT_MS = 5 * 60 * 1000;
/** as the server and the proxy in front of it: one request */
export const DETECT_MAX_FILES = 60;
export const REQUEST_MAX_BYTES = 19 * 1024 * 1024;
/** the XME Salvadanaio of an Intesa statement: the account with this name, else a new one (as the server's default) */
export const SALVADANAIO = 'Intesa Salvadanaio';
const CSV = new HttpHeaders({'Content-Type': 'text/csv'});

/** where the rows of a file go: an account there (by name), a new one, or none (the kind needs none or picks it) */
export interface ImportTarget {
  account: string | null;
  newAccount: string | null;
}

/** one import call: the files of one row, of one kind, into one account */
export interface ImportRequest {
  kind: ImportKind;
  files: File[];
  target: ImportTarget;
  /** a Revolut statement with sections: the one to merge */
  product?: string;
  /** PRICES: the security */
  isin?: string;
}

/**
 * The import of any file: what it is (detect), the dry run and the real import on the endpoint of its kind (the same
 * endpoints and answers as before the import page was one), and the history of the real imports.
 */
@Injectable({providedIn: 'root'})
export class ImportService {
  private http = inject(HttpClient);

  detect(files: File[]): Observable<DetectedFile[]> {
    const form = new FormData();
    files.forEach(f => form.append('files', f, f.name));
    return this.http.post<{ files: DetectedFile[] }>('/api/imports/detect', form)
      .pipe(timeout(FILE_TIMEOUT_MS), map(r => r.files));
  }

  recent(limit: number): Observable<RecentImport[]> {
    return this.http.get<RecentImport[]>('/api/imports/recent', {params: {limit}}).pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** the dry run (nothing written) or the import; DEGIRO_PORTFOLIO is only ever a check */
  run(req: ImportRequest, dryRun: boolean): Observable<unknown> {
    const call = this.call(req, dryRun);
    return call.pipe(timeout(FILE_TIMEOUT_MS));
  }

  private call(req: ImportRequest, dryRun: boolean): Observable<unknown> {
    const file = req.files[0];
    switch (req.kind) {
      case 'REVOLUT':
      case 'REVOLUT_SAVINGS': {
        const form = this.withTarget(req.target);
        form.append('file', file, file.name);
        if (req.product) {
          form.append('product', req.product);
        }
        form.append('dryRun', String(dryRun));
        return this.http.post('/api/imports/revolut/merge', form);
      }
      case 'REVOLUT_CRYPTO':
      case 'BINANCE': {
        const form = new FormData();
        form.append('file', file, file.name);
        form.append('source', req.kind === 'BINANCE' ? 'BINANCE' : 'REVOLUT');
        form.append('dryRun', String(dryRun));
        return this.http.post('/api/crypto/import', form);
      }
      case 'DEGIRO_TRANSACTIONS':
        return this.csv(file, csv => dryRun
          ? this.http.post('/api/brokers/transactions/check', csv, {headers: CSV})
          : this.http.post('/api/brokers/transactions/upload', csv, {headers: CSV, responseType: 'text'}));
      case 'DEGIRO_PORTFOLIO':
        return this.csv(file, csv => this.http.post('/api/brokers/transactions/reconcile', csv, {headers: CSV}));
      case 'DEGIRO_CASH':
      case 'UNICREDIT':
      case 'INTESA_XLSX': {
        const form = new FormData();
        form.append('multipartFile', file, file.name);
        form.append('dryRun', String(dryRun));
        return this.http.post(`/api/banks/transactions/${kindMeta(req.kind).bank}/upload`, form);
      }
      case 'INTESA_PDF': {
        const form = this.withTarget(req.target);
        req.files.forEach(f => form.append('files', f, f.name));
        form.append('salvadanaioAccount', SALVADANAIO);
        form.append('dryRun', String(dryRun));
        return this.http.post('/api/imports/intesa/statements', form);
      }
      case 'HYPE_YEARLY':
      case 'HYPE_LIST': {
        const form = this.withTarget(req.target);
        req.files.forEach(f => form.append('files', f, f.name));
        form.append('dryRun', String(dryRun));
        return this.http.post('/api/imports/hype/statements', form);
      }
      case 'PAYSLIP':
      case 'TAX_CERTIFICATE': {
        const form = new FormData();
        req.files.forEach(f => form.append('files', f, f.name));
        form.append('dryRun', String(dryRun));
        return this.http.post('/api/salary/import', form);
      }
      case 'PENSION_FUND_STATEMENT': {
        const form = new FormData();
        req.files.forEach(f => form.append('files', f, f.name));
        form.append('dryRun', String(dryRun));
        return this.http.post('/api/pension-funds/statements', form);
      }
      case 'PRICES':
        return this.csv(file, csv => this.http.post(`/api/instruments/${encodeURIComponent(req.isin ?? '')}/prices`, csv,
          {headers: CSV, params: {dryRun}}));
    }
  }

  private withTarget(target: ImportTarget): FormData {
    const form = new FormData();
    if (target.account) {
      form.append('account', target.account);
    } else {
      form.append('newAccount', (target.newAccount ?? '').trim());
    }
    return form;
  }

  /** a CSV that goes as the body of the request */
  private csv(file: File, send: (csv: string) => Observable<unknown>): Observable<unknown> {
    return from(file.text()).pipe(switchMap(send));
  }
}
