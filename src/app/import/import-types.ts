import {ImportKind} from './import-kinds';
import {BrokerRow} from '../investments/degiro-review.component';

/** POST /api/imports/detect: one file, what it is and where it would go */
export interface DetectedFile {
  file: string;
  /** a kind of the server; one this page does not know yet (a newer server) is never imported */
  kind: ImportKind | string | null;
  sure: boolean;
  /** the other kinds that matched too, strongest first */
  others: (ImportKind | string)[];
  account: DetectedAccount | null;
  /** UNKNOWN, SEVERAL_KINDS, SEVERAL_ACCOUNTS, NO_ACCOUNT; null with sure=false: a weak match */
  reason: string | null;
}

export interface DetectedAccount {
  name: string | null;
  /** the id of the page of name (/accounts/:id); null when name is */
  id?: string | null;
  suggestedNew: string | null;
  candidates: string[];
  /** the page ids of the candidates, in the same order */
  candidateIds?: string[];
  /** the importer picks the account itself */
  fixed: boolean;
}

/** GET /api/imports/recent */
export interface RecentImport {
  id: number;
  at: string;
  kind: string;
  files: number;
  fileNames: string[];
  account: string | null;
  added: number | null;
  matched: number | null;
  ambiguous: number | null;
  ok: boolean;
  note: string | null;
}

/** POST /api/imports/revolut/merge (also the account part of Hype and Intesa) */
export interface MergeRow {
  line: number;
  day: string;
  description: string;
  amount: number;
  currency: string;
}

export interface MergeResult {
  dryRun: boolean;
  account: string;
  product: string;
  /** the products (sections) of the file, with their rows */
  products: Record<string, number>;
  rows: number;
  matched: number;
  fresh: number;
  ambiguous: number;
  skipped: Record<string, number>;
  firstFresh: string | null;
  lastFresh: string | null;
  freshIn: number;
  freshOut: number;
  freshRows: MergeRow[];
  ambiguousRows: MergeRow[];
  added: number;
  /** a savings statement into an estimated savings account: the statement replaces the estimate from this day */
  estimateFrom?: string | null;
  /** after the merge: the days of the statement checked against the account's balance, and the ones that differ */
  balanceDays?: number;
  balanceMismatches?: number;
  firstMismatch?: { day: string; statement: number; account: number } | null;
}

/** POST /api/imports/hype/statements: one file read and checked */
export interface HypeFile {
  file: string;
  /** YEARLY statement or MOVEMENTS list */
  format: 'YEARLY' | 'MOVEMENTS' | null;
  from: string | null;
  to: string | null;
  opening: number | null;
  closing: number | null;
  totalIn: number | null;
  totalOut: number | null;
  movements: number;
  sum: number | null;
  ok: boolean;
  /** UNREADABLE, NO_MOVEMENTS, DOES_NOT_ADD_UP, OVERLAPS */
  error: string | null;
}

/** the balance the account starts with, against what a list's earlier movements make */
export interface HypeOpening {
  accountFirst: string;
  accountOpening: number;
  fromFiles: number;
  matches: boolean;
}

export interface HypeResult {
  dryRun: boolean;
  files: HypeFile[];
  filesOk: number;
  account: MergeResult | null;
  opening: HypeOpening | null;
}

/** POST /api/imports/intesa/statements */
export interface IntesaDoubt {
  day: string | null;
  page: number;
  reason: string;
  description: string;
}

export interface IntesaSection {
  part: 'ACCOUNT' | 'SALVADANAIO';
  movements: number;
  opening: number | null;
  debits: number;
  credits: number;
  bankDebits: number | null;
  bankCredits: number | null;
  closing: number | null;
  /** false: the statement does not print it readably, it is worked out */
  closingPrinted: boolean;
  totalsOk: boolean | null;
  balanceOk: boolean | null;
  chainOk: boolean | null;
  doubtful: IntesaDoubt[];
}

export interface IntesaQuarter {
  file: string;
  quarter: string | null;
  from: string | null;
  to: string | null;
  kind: 'TEXT' | 'IMAGE_AMOUNTS' | 'PRIVATE_FONT' | null;
  ok: boolean;
  problems: string[];
  sections: IntesaSection[];
}

export interface IntesaResult {
  dryRun: boolean;
  quarters: IntesaQuarter[];
  quartersOk: number;
  account: MergeResult | null;
  salvadanaio: MergeResult | null;
}

/** POST /api/brokers/transactions/check: a Degiro transactions export checked before the upload */
export interface BrokerCheck {
  rows: number;
  matched: number;
  fresh: number;
  freshRows: BrokerRow[];
  lookalikes: {fresh: BrokerRow; there: BrokerRow}[];
  conversions: {out: BrokerRow; in: BrokerRow}[];
  fileFrom: string | null;
  fileTo: string | null;
  thereFrom: string | null;
  thereTo: string | null;
}

/** POST /api/banks/transactions/{bank}/upload?dryRun=true */
export interface BankPreview {
  dryRun: boolean;
  bank: string;
  accounts: string[];
  rows: number;
  /** already there (same account, moment and description): the upload updates them */
  existing: number;
  fresh: number;
  firstDay: string | null;
  lastDay: string | null;
}

/** POST /api/instruments/{isin}/prices?dryRun=true */
export interface PricesPreview {
  dryRun: boolean;
  rows: number;
  from: string | null;
  to: string | null;
  /** imported prices in that span that the import would replace */
  replaced: number;
}

/**
 * POST /api/pension-funds/statements: per file its year, day, status (NEW, THERE, DIFFERENT, OTHER_FUND,
 * NOT_ADDING_UP, UNREADABLE) and value; the fund they go to (a new one named after the statement when there is none)
 */
export interface PensionStatementsImport {
  dryRun: boolean;
  fundId: number | null;
  fund: string | null;
  newFund: boolean;
  files: {name: string; year: number | null; day: string | null; status: string; value: number | null;
    tfrInYear: number | null; movements: number; movementsAdded: number; movementsThere: number; problems: string[]}[];
  statementsAdded: number;
  movementsAdded: number;
  movementsThere: number;
}
