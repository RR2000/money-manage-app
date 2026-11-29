import {HttpErrorResponse} from '@angular/common/http';
import {demoError, errorBody} from '../demo/demo';
import {I18nService} from './i18n.service';

/** a code of the backend: UPPER_SNAKE_CASE, never a sentence */
const CODE = /^[A-Z][A-Z0-9_]*$/;

/**
 * The code of an API error: `code`, or a `message` that is itself a code (the endpoints that put it there, e.g.
 * ACCOUNT_NOT_FOUND); null when there is none.
 */
export function apiErrorCode(err: unknown): string | null {
  const body = errorBody(err);
  for (const value of [body?.code, body?.message]) {
    if (typeof value === 'string' && CODE.test(value)) {
      return value;
    }
  }
  return null;
}

/**
 * The words of an API error in the language of the app: the text `apiError.<code>`, filled with the values the body
 * carries next to the code ({line}, {max}, {bank}); a demo sandbox says why; the server's own message only for a code
 * the app does not know yet; otherwise a generic text.
 */
export function apiErrorText(i18n: I18nService, err: unknown): string {
  if (err instanceof HttpErrorResponse && err.status === 0) {
    return i18n.t('common.unreachable');
  }
  const demo = demoError(err);
  if (demo) {
    return i18n.t(demo.key, demo.params);
  }
  const body = errorBody(err);
  const code = apiErrorCode(err);
  const key = code === null ? '' : `apiError.${code}`;
  if (i18n.has(key)) {
    const params: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(body ?? {})) {
      if (typeof value === 'string' || typeof value === 'number') {
        params[name] = value;
      }
    }
    return i18n.t(key, params);
  }
  const message = body?.message;
  if (typeof message === 'string' && message) {
    return i18n.t('common.error', {message});
  }
  return i18n.t('common.failed');
}
