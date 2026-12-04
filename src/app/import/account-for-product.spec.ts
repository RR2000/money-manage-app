import {describe, expect, it} from 'vitest';
import {accountForProduct} from './import-files.component';

describe('the account of a Revolut section', () => {
  const accounts = ['Revolut', 'Revolut Bills', 'Revolut Gift', 'Revolut NOK', 'Revolut Spare'];

  it('a pocket goes into the account named after it', () => {
    expect(accountForProduct('Bills (EUR)', accounts)).toBe('Revolut Bills');
    expect(accountForProduct('Spare (EUR)', accounts)).toBe('Revolut Spare');
  });

  it('another currency goes into the account named after the currency', () => {
    expect(accountForProduct('Personal Account (NOK)', accounts)).toBe('Revolut NOK');
  });

  it('the main account is not named after a word of its section: the server keeps the choice', () => {
    expect(accountForProduct('Personal Account (EUR)', accounts)).toBeNull();
    expect(accountForProduct('Current', accounts)).toBeNull();
  });

  it('no account or more than one named after it: no choice made here', () => {
    expect(accountForProduct('Vacanze (EUR)', accounts)).toBeNull();
    expect(accountForProduct('Bills (EUR)', ['Revolut Bills', 'Bills old'])).toBeNull();
  });
});
