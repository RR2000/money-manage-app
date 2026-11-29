import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {ResetPasswordComponent} from './reset-password.component';
import {I18nService} from '../i18n/i18n.service';

// made-up data only
describe('ResetPasswordComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    window.location.hash = '#token=made-up-token';
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  function submit(body: object, status: number) {
    const fixture = TestBed.createComponent(ResetPasswordComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    expect(page.linkBroken()).toBe(false);
    page.password = 'new-password-1';
    page.confirm = 'new-password-1';
    page.submit();
    http.expectOne('/api/auth/password/reset').flush(body, {status, statusText: 'Bad Request'});
    fixture.detectChanges();
    return {page, el: fixture.nativeElement as HTMLElement};
  }

  it('a link unknown, used or expired (code LINK_INVALID) offers to ask for a new one, in the language of the app', () => {
    TestBed.inject(I18nService).setLang('it');
    const {page, el} = submit({code: 'LINK_INVALID', message: 'This link is not valid or has expired'}, 400);
    expect(page.linkBroken()).toBe(true);
    expect(text(el.querySelector('[role=alert]'))).toContain('Il link non e\' valido');
  });

  it('the words of the message do not count: only the code', () => {
    const {page, el} = submit({message: 'Password: at most 72 bytes, not a link problem'}, 400);
    expect(page.linkBroken()).toBe(false);
    expect(text(el.querySelector('[role=alert]'))).toBe('Password not valid: at least 8 characters, at most 72 bytes.');
  });
});
