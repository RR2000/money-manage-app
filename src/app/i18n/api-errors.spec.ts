import {TestBed} from '@angular/core/testing';
import {HttpErrorResponse} from '@angular/common/http';
import {apiErrorCode, apiErrorText} from './api-errors';
import {I18nService} from './i18n.service';
import {en} from './messages.en';
import {it as itMessages} from './messages.it';

// made-up data only
describe('API errors', () => {
  beforeEach(() => localStorage.clear());

  const error = (status: number, body: unknown) => new HttpErrorResponse({status, error: body});

  it('reads the code from `code`, or from a `message` that is a code, never from a sentence', () => {
    expect(apiErrorCode(error(400, {code: 'LINK_INVALID', message: 'This link is not valid or has expired'})))
      .toBe('LINK_INVALID');
    expect(apiErrorCode(error(404, {message: 'ACCOUNT_NOT_FOUND'}))).toBe('ACCOUNT_NOT_FOUND');
    expect(apiErrorCode(error(400, {message: 'This link is not valid or has expired'}))).toBeNull();
    // a call made with responseType 'text' gets the body as text
    expect(apiErrorCode(error(400, '{"code":"CSV_EMPTY","message":"The CSV is empty"}'))).toBe('CSV_EMPTY');
    expect(apiErrorCode(error(502, '<html>Bad Gateway</html>'))).toBeNull();
    expect(apiErrorCode(new Error('x'))).toBeNull();
  });

  it('says a known code in the language of the app, with the values of the body', () => {
    const i18n = TestBed.inject(I18nService);
    const err = error(400, {code: 'CSV_LINE_INVALID', line: 7, message: 'Line 7 is not valid: a date and a price are needed'});
    expect(apiErrorText(i18n, err)).toBe('Line 7 is not valid: a date and a price are needed (e.g. 2024-01-31,80.5).');
    i18n.setLang('it');
    expect(apiErrorText(i18n, err)).toBe('La riga 7 non e\' valida: servono una data e un prezzo (per esempio 2024-01-31,80.5).');
    expect(apiErrorText(i18n, error(400, {code: 'FILE_UNREADABLE', bank: 'Revolut', message: 'Cannot read the Revolut file'})))
      .toBe('Non sono riuscito a leggere il file come export di Revolut: controlla la banca scelta e il file.');
    expect(apiErrorText(i18n, error(404, {message: 'ACCOUNT_NOT_FOUND'}))).toBe('Il conto non c\'e\' piu\'.');
  });

  it('keeps the server\'s message only for a code it does not know, then a generic text', () => {
    const i18n = TestBed.inject(I18nService);
    i18n.setLang('it');
    expect(apiErrorText(i18n, error(400, {code: 'SOMETHING_NEW', message: 'Something new went wrong'})))
      .toBe('Errore: Something new went wrong');
    expect(apiErrorText(i18n, error(500, null))).toBe('Richiesta non riuscita, riprova.');
    expect(apiErrorText(i18n, error(0, null))).toBe('Server non raggiungibile, riprova tra poco.');
    // a demo sandbox keeps its own words
    expect(apiErrorText(i18n, error(403, {code: 'DEMO_NO_PRICES', message: 'DEMO_NO_PRICES'})))
      .toBe(itMessages['demo.blocked.prices']);
  });

  it('has the Italian of every code it has in English', () => {
    const codes = Object.keys(en).filter(k => k.startsWith('apiError.'));
    expect(codes.length).toBeGreaterThan(10);
    for (const key of codes) {
      expect(itMessages[key as keyof typeof en]).toBeTruthy();
      expect(itMessages[key as keyof typeof en]).not.toBe(en[key as keyof typeof en]);
    }
  });
});
