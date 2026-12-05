import {ImportKind, ImportUnit, kindMeta} from './import-kinds';
import {
  BankPreview, BrokerCheck, HypeResult, IntesaResult, MergeResult, PensionStatementsImport, PricesPreview
} from './import-types';
import {CryptoImportResult} from '../crypto/crypto.service';
import {SalaryImport} from '../salary/salary.service';
import {I18nService} from '../i18n/i18n.service';

/** what a dry run says will happen, the same words for every kind: new, already there, to look at by hand */
export interface Outlook {
  unit: ImportUnit;
  fresh: number;
  there: number;
  look: number;
  /** salary: the two kinds of document apart */
  payslips: number;
  certificates: number;
  /** the import would write something (new rows, or a savings statement that replaces an estimate) */
  something: boolean;
}

/** the merges of an answer that has them: Revolut, Hype, Intesa (the account, then the Salvadanaio) */
export function mergesOf(kind: ImportKind, result: unknown): MergeResult[] {
  switch (kind) {
    case 'REVOLUT':
    case 'REVOLUT_SAVINGS':
      return result ? [result as MergeResult] : [];
    case 'HYPE_YEARLY':
    case 'HYPE_LIST': {
      const m = (result as HypeResult | null)?.account;
      return m ? [m] : [];
    }
    case 'INTESA_PDF': {
      const r = result as IntesaResult | null;
      return [r?.account, r?.salvadanaio].filter((m): m is MergeResult => !!m);
    }
    default:
      return [];
  }
}

export function outlookOf(kind: ImportKind, result: unknown): Outlook {
  const o: Outlook = {unit: kindMeta(kind).unit, fresh: 0, there: 0, look: 0, payslips: 0, certificates: 0,
    something: false};
  switch (kind) {
    case 'REVOLUT':
    case 'REVOLUT_SAVINGS':
    case 'HYPE_YEARLY':
    case 'HYPE_LIST':
    case 'INTESA_PDF':
      for (const m of mergesOf(kind, result)) {
        o.fresh += m.fresh;
        o.there += m.matched;
        o.look += m.ambiguous;
        o.something ||= m.fresh > 0 || !!m.estimateFrom;
      }
      break;
    case 'REVOLUT_CRYPTO':
    case 'BINANCE': {
      const r = result as CryptoImportResult;
      o.fresh = r.fresh;
      o.there = r.existing;
      break;
    }
    case 'DEGIRO_TRANSACTIONS': {
      const r = result as BrokerCheck;
      o.fresh = r.fresh;
      o.there = r.matched;
      break;
    }
    case 'DEGIRO_CASH':
    case 'UNICREDIT':
    case 'INTESA_XLSX': {
      const r = result as BankPreview;
      o.fresh = r.fresh;
      o.there = r.existing;
      break;
    }
    case 'PAYSLIP':
    case 'TAX_CERTIFICATE': {
      const r = result as SalaryImport;
      o.payslips = r.payslipsAdded;
      o.certificates = r.certificatesAdded;
      o.fresh = r.payslipsAdded + r.certificatesAdded;
      o.there = r.files.filter(f => f.status === 'THERE').length;
      o.look = r.files.filter(f => f.status !== 'THERE' && f.status !== 'NEW').length;
      break;
    }
    case 'PENSION_FUND_STATEMENT': {
      const r = result as PensionStatementsImport;
      o.fresh = r.statementsAdded;
      o.there = r.files.filter(f => f.status === 'THERE').length;
      o.look = r.files.filter(f => f.status !== 'THERE' && f.status !== 'NEW').length;
      // a statement that is there can still bring operations it did not have
      o.something = r.movementsAdded > 0;
      break;
    }
    case 'PRICES': {
      const r = result as PricesPreview;
      o.fresh = r.rows;
      o.there = r.replaced;
      break;
    }
    case 'DEGIRO_PORTFOLIO':
      return o;
  }
  o.something ||= o.fresh > 0;
  return o;
}

/** after the real import: how many were added and how many are left to look at, from its answer and its dry run */
export function addedOf(kind: ImportKind, written: unknown, dry: unknown): { added: number; look: number } {
  switch (kind) {
    case 'REVOLUT':
    case 'REVOLUT_SAVINGS':
    case 'HYPE_YEARLY':
    case 'HYPE_LIST':
    case 'INTESA_PDF': {
      const merges = mergesOf(kind, written);
      return {added: merges.reduce((n, m) => n + m.added, 0), look: merges.reduce((n, m) => n + m.ambiguous, 0)};
    }
    case 'REVOLUT_CRYPTO':
    case 'BINANCE':
      return {added: (written as CryptoImportResult).added, look: 0};
    case 'PAYSLIP':
    case 'TAX_CERTIFICATE': {
      const r = written as SalaryImport;
      return {added: r.payslipsAdded + r.certificatesAdded, look: outlookOf(kind, written).look};
    }
    case 'PENSION_FUND_STATEMENT':
      return {added: (written as PensionStatementsImport).statementsAdded, look: outlookOf(kind, written).look};
    case 'PRICES':
      return {added: (written as { imported: number }).imported, look: 0};
    default:
      // the Degiro upload and the bank upload answer with the rows, not a count: the dry run's new ones
      return {added: outlookOf(kind, dry).fresh, look: 0};
  }
}

/** "94 added", "1 added", "12 added, 2 to look at" */
export function doneText(i18n: I18nService, added: number, look: number): string {
  if (look) {
    return i18n.t(added === 1 ? 'import.done.look.one' : 'import.done.look', {count: added, look});
  }
  return i18n.t(added === 1 ? 'import.done.one' : 'import.done', {count: added});
}
