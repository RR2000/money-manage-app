import {MessageKey} from '../i18n/messages.en';

/** the files the backend recognises (GET /api/imports/kinds, in the order of its menu) */
export type ImportKind = 'REVOLUT' | 'REVOLUT_SAVINGS' | 'REVOLUT_CRYPTO' | 'BINANCE' | 'DEGIRO_TRANSACTIONS'
  | 'DEGIRO_PORTFOLIO' | 'DEGIRO_CASH' | 'UNICREDIT' | 'INTESA_XLSX' | 'INTESA_PDF' | 'HYPE_YEARLY' | 'HYPE_LIST'
  | 'PAYSLIP' | 'TAX_CERTIFICATE' | 'PENSION_FUND_STATEMENT' | 'PRICES';

export const KINDS: readonly ImportKind[] = ['REVOLUT', 'REVOLUT_SAVINGS', 'REVOLUT_CRYPTO', 'BINANCE',
  'DEGIRO_TRANSACTIONS', 'DEGIRO_PORTFOLIO', 'DEGIRO_CASH', 'UNICREDIT', 'INTESA_XLSX', 'INTESA_PDF', 'HYPE_YEARLY',
  'HYPE_LIST', 'PAYSLIP', 'TAX_CERTIFICATE', 'PENSION_FUND_STATEMENT', 'PRICES'];

/**
 * what the counts of a file are: movements of an account, trades at the broker, crypto rows, payslips, yearly
 * statements of a pension fund, prices
 */
export type ImportUnit = 'movements' | 'trades' | 'crypto' | 'salary' | 'pension' | 'prices' | 'none';

/**
 * the files that one request takes together: the Hype overlap check and the Intesa quarters need all of them; the
 * statements of a pension fund go to the fund of the first one
 */
export type ImportFamily = 'HYPE' | 'INTESA' | 'SALARY' | 'PENSION';

interface KindMeta {
  /** choose: the user picks the account; fixed: the importer does; none: no account */
  account: 'choose' | 'fixed' | 'none';
  unit: ImportUnit;
  family?: ImportFamily;
  /** only compared with what is here: nothing is written */
  checkOnly?: boolean;
  /** the words an account of this kind has in its name, for a guess when the server made none */
  words?: string[];
  /** the name of a new account of this kind */
  newName?: string;
  /** the bank of the bank upload */
  bank?: string;
}

const META: Record<ImportKind, KindMeta> = {
  REVOLUT: {account: 'choose', unit: 'movements', words: ['revolut'], newName: 'Revolut'},
  REVOLUT_SAVINGS: {account: 'choose', unit: 'movements', words: ['saving', 'risparm'], newName: 'Revolut Savings'},
  REVOLUT_CRYPTO: {account: 'none', unit: 'crypto'},
  BINANCE: {account: 'none', unit: 'crypto'},
  DEGIRO_TRANSACTIONS: {account: 'none', unit: 'trades'},
  DEGIRO_PORTFOLIO: {account: 'none', unit: 'none', checkOnly: true},
  DEGIRO_CASH: {account: 'fixed', unit: 'movements', bank: 'Degiro'},
  UNICREDIT: {account: 'fixed', unit: 'movements', bank: 'Unicredit'},
  INTESA_XLSX: {account: 'fixed', unit: 'movements', bank: 'Sanpaolo'},
  INTESA_PDF: {account: 'choose', unit: 'movements', family: 'INTESA', words: ['intesa'], newName: 'Intesa'},
  HYPE_YEARLY: {account: 'choose', unit: 'movements', family: 'HYPE', words: ['hype'], newName: 'Hype'},
  HYPE_LIST: {account: 'choose', unit: 'movements', family: 'HYPE', words: ['hype'], newName: 'Hype'},
  PAYSLIP: {account: 'none', unit: 'salary', family: 'SALARY'},
  TAX_CERTIFICATE: {account: 'none', unit: 'salary', family: 'SALARY'},
  PENSION_FUND_STATEMENT: {account: 'none', unit: 'pension', family: 'PENSION'},
  PRICES: {account: 'none', unit: 'prices'}
};

export function kindMeta(kind: ImportKind): KindMeta {
  return META[kind];
}

export function isKind(value: string | null | undefined): value is ImportKind {
  return !!value && (KINDS as readonly string[]).includes(value);
}

export function kindLabel(kind: ImportKind): MessageKey {
  return `import.kind.${kind}` as MessageKey;
}

/**
 * The choice "what they are" at the top of the card: AUTO (the server recognises each file) or a kind forced on every
 * file. HYPE takes both Hype files (one endpoint), CRYPTO both exchanges (the row then says which one).
 */
export type ImportMode = 'AUTO' | 'REVOLUT' | 'REVOLUT_SAVINGS' | 'HYPE' | 'INTESA_PDF' | 'INTESA_XLSX' | 'UNICREDIT'
  | 'DEGIRO_TRANSACTIONS' | 'DEGIRO_PORTFOLIO' | 'DEGIRO_CASH' | 'PRICES' | 'PAYSLIP' | 'TAX_CERTIFICATE'
  | 'PENSION_FUND_STATEMENT' | 'CRYPTO';

export const MODE_GROUPS: readonly { label: MessageKey; modes: ImportMode[] }[] = [
  {label: 'import.group.bank', modes: ['REVOLUT', 'REVOLUT_SAVINGS', 'HYPE', 'INTESA_PDF', 'INTESA_XLSX', 'UNICREDIT']},
  {label: 'import.group.investments', modes: ['DEGIRO_TRANSACTIONS', 'DEGIRO_PORTFOLIO', 'DEGIRO_CASH', 'PRICES']},
  {label: 'import.group.salary', modes: ['PAYSLIP', 'TAX_CERTIFICATE', 'PENSION_FUND_STATEMENT']},
  {label: 'import.group.crypto', modes: ['CRYPTO']}
];

const MODES: readonly ImportMode[] = ['AUTO', ...MODE_GROUPS.flatMap(g => g.modes)];

export function modeLabel(mode: ImportMode): MessageKey {
  return `import.mode.${mode}` as MessageKey;
}

/** the kinds a mode stands for, the default first */
export function kindsOf(mode: ImportMode): ImportKind[] {
  switch (mode) {
    case 'AUTO':
      return [];
    case 'HYPE':
      return ['HYPE_YEARLY', 'HYPE_LIST'];
    case 'CRYPTO':
      return ['REVOLUT_CRYPTO', 'BINANCE'];
    default:
      return [mode];
  }
}

/** ?type= of a link to /import: a mode, or a kind that one of the modes covers; anything else: AUTO */
export function modeOf(type: string | null | undefined): ImportMode {
  if (!type) {
    return 'AUTO';
  }
  if ((MODES as readonly string[]).includes(type)) {
    return type as ImportMode;
  }
  return MODES.find(m => m !== 'AUTO' && (kindsOf(m) as string[]).includes(type)) ?? 'AUTO';
}
