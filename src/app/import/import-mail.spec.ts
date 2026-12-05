import {TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {ImportPageComponent} from './import-page.component';
import {ImportFilesComponent} from './import-files.component';
import {InboundMailSettingsComponent} from './inbound-mail-settings.component';
import {MailFile, PendingMail, PendingMails} from './import-mail.service';
import {DetectedFile, MergeResult} from './import-types';
import {I18nService} from '../i18n/i18n.service';

// made-up data only: no real mail, file or account
const tick = () => new Promise(r => setTimeout(r));
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const button = (el: Element, label: string) =>
  Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(b => text(b).startsWith(label));
const NOT_FOUND = {status: 404, statusText: 'Not Found'};

function mailFile(id: number, name: string, extra: Partial<MailFile> = {}): MailFile {
  return {id, name, size: 120, sha256: 'ab'.repeat(32), status: 'PENDING', kind: 'REVOLUT', sure: true,
    account: 'Revolut prova', fresh: 12, there: 3, look: 0, outcome: 'NEW', note: null, ...extra};
}

function mail(extra: Partial<PendingMail> = {}): PendingMail {
  return {id: 7, receivedAt: '2026-12-04T10:00:00Z', expiresAt: '2026-12-11T10:00:00Z', sender: 'owner@example.org',
    subject: 'Estratti di prova', checked: true, skipped: ['photo.png: TYPE'],
    files: [mailFile(11, 'revolut.csv'),
      mailFile(12, 'mystery.pdf', {kind: null, sure: null, account: null, fresh: null, there: null, look: null,
        outcome: 'LOOK', note: 'UNKNOWN'})], ...extra};
}

function merge(extra: Partial<MergeResult> = {}): MergeResult {
  return {dryRun: true, account: 'Revolut prova', product: 'Current', products: {Current: 12}, rows: 15, matched: 3,
    fresh: 12, ambiguous: 0, skipped: {}, firstFresh: '2026-11-01', lastFresh: '2026-11-30', freshIn: 100,
    freshOut: 50, freshRows: [], added: 0, ambiguousRows: [], ...extra};
}

function detected(file: string, extra: Partial<DetectedFile> = {}): DetectedFile {
  return {file, kind: null, sure: false, others: [], account: null, reason: 'UNKNOWN', ...extra};
}

describe('Import by e-mail', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function open(pending: PendingMails | null) {
    const fixture = TestBed.createComponent(ImportPageComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    // nothing drawn while the first read goes: most accounts do not have the feature
    expect(el.querySelector('app-import-mail section')).toBeNull();
    http.expectOne('/api/banks/transactions/accounts').flush(['Revolut prova']);
    http.expectOne(r => r.url === '/api/imports/recent').flush([]);
    const call = http.expectOne('/api/inbound-mail/imports');
    if (pending) {
      call.flush(pending);
    } else {
      call.flush(null, NOT_FOUND);
    }
    fixture.detectChanges();
    const files = fixture.debugElement.query(By.directive(ImportFilesComponent)).componentInstance as ImportFilesComponent;
    return {fixture, el, files};
  }

  it('off for the account (404): no card at all', () => {
    const {el} = open(null);
    expect(el.querySelector('app-import-mail section')).toBeNull();
    expect(Array.from(el.querySelectorAll('h2')).map(text)).not.toContain('Arrived by e-mail');
  });

  it('on, nothing waiting: the address and that nothing is written before a yes', () => {
    const {el} = open({address: 'money@example.org', mails: []});
    const card = el.querySelector('app-import-mail section')!;
    expect(text(card.querySelector('h2'))).toBe('Arrived by e-mail');
    expect(text(card)).toContain('Files sent to money@example.org from an authorised address show up here');
  });

  it('a mail waiting: each file with its kind, account and outcome in words and icon, what was not taken, the expiry', () => {
    const {el} = open({address: 'money@example.org', mails: [mail()]});
    const card = el.querySelector('app-import-mail section')!;
    expect(text(card.querySelector('.from'))).toBe('Estratti di prova');
    expect(text(card.querySelector('.meta'))).toContain('From owner@example.org');
    const items = Array.from(card.querySelectorAll('.files li'));
    expect(items.length).toBe(2);
    expect(text(items[0])).toContain('revolut.csv');
    expect(text(items[0])).toContain('Revolut prova');
    expect(text(items[0].querySelector('.outcome'))).toBe('12 new, 3 already there');
    expect(items[0].querySelector('.outcome app-icon')).not.toBeNull();
    expect(text(items[1].querySelector('.outcome'))).toBe('To look at: not recognised');
    expect(text(card)).toContain('Not taken: photo.png: TYPE');
    expect(text(card)).toContain('If not imported, the files are deleted on');
    expect(text(button(card, 'Check and import'))).toContain('Check and import (2)');
  });

  it('check and import: the files go in the list like files dropped, then the write tells the server', async () => {
    const {fixture, el, files} = open({address: 'money@example.org',
      mails: [mail({files: [mailFile(11, 'revolut.csv')]})]});
    const card = el.querySelector('app-import-mail section')!;
    button(card, 'Check and import')!.click();
    fixture.detectChanges();
    expect(text(card.querySelector('[role=status]'))).toBe('Getting the files...');
    http.expectOne('/api/inbound-mail/imports/7/files/11').flush(new Blob(['made,up\n1,2\n'], {type: 'text/csv'}));
    fixture.detectChanges();
    expect(text(card.querySelector('.line'))).toBe('The files are in the list below.');
    // the same detect and dry run as a file dropped: nothing written yet
    const detect = http.expectOne('/api/imports/detect');
    const sent = (detect.request.body as FormData).getAll('files') as File[];
    expect(sent.map(f => f.name)).toEqual(['revolut.csv']);
    detect.flush({files: [detected('revolut.csv', {kind: 'REVOLUT', sure: true, reason: null,
      account: {name: 'Revolut prova', id: 'p-revolut', suggestedNew: null, candidates: ['Revolut prova'],
        candidateIds: ['p-revolut'], fixed: false}})]});
    fixture.detectChanges();
    const dry = http.expectOne('/api/imports/revolut/merge');
    expect((dry.request.body as FormData).get('dryRun')).toBe('true');
    dry.flush(merge());
    fixture.detectChanges();
    const row = el.querySelector('li.row')!;
    expect(text(row.querySelector('.tag.mail'))).toBe('By e-mail');
    http.expectNone('/api/inbound-mail/imports/7/files/11/imported');
    // a second click does not add the same file twice
    files.addFromMail([]);
    el.querySelector<HTMLButtonElement>('button.all')!.click();
    fixture.detectChanges();
    const real = http.expectOne('/api/imports/revolut/merge');
    expect((real.request.body as FormData).get('dryRun')).toBe('false');
    real.flush(merge({dryRun: false, added: 12}));
    await tick();
    fixture.detectChanges();
    const done = http.expectOne('/api/inbound-mail/imports/7/files/11/imported');
    expect(done.request.method).toBe('POST');
    expect(done.request.body).toEqual({added: 12});
    done.flush(null);
    // the card reads the list again: nothing waits any more
    http.expectOne('/api/inbound-mail/imports').flush({address: 'money@example.org', mails: []});
    http.match(r => r.url === '/api/imports/recent').forEach(r => r.flush([]));
    http.match('/api/banks/transactions/accounts').forEach(r => r.flush(['Revolut prova']));
    fixture.detectChanges();
    expect(text(el.querySelector('app-import-mail section'))).toContain('Nothing waiting');
  });

  it('a mail still being checked: the list is read again until it is checked', () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    try {
      const {fixture, el} = open({address: 'money@example.org', mails: [mail({checked: false,
        files: [mailFile(11, 'revolut.csv', {kind: null, sure: null, account: null, fresh: null, there: null,
          look: null, outcome: null})]})]});
      expect(text(el.querySelector('app-import-mail .wait'))).toContain('Checking');
      vi.advanceTimersByTime(3000);
      http.expectOne('/api/inbound-mail/imports').flush({address: 'money@example.org', mails: [mail()]});
      fixture.detectChanges();
      expect(el.querySelector('app-import-mail .wait')).toBeNull();
      expect(text(el.querySelector('app-import-mail .outcome'))).toBe('12 new, 3 already there');
      // checked: no more reads
      vi.advanceTimersByTime(10000);
      http.expectNone('/api/inbound-mail/imports');
    } finally {
      vi.useRealTimers();
    }
  });

  it('the same mail opened twice: its files are in the list once', () => {
    const {fixture, el} = open({address: 'money@example.org', mails: [mail({files: [mailFile(11, 'revolut.csv')]})]});
    const card = el.querySelector('app-import-mail section')!;
    for (let i = 0; i < 2; i++) {
      button(card, 'Check and import')!.click();
      fixture.detectChanges();
      http.expectOne('/api/inbound-mail/imports/7/files/11').flush(new Blob(['made,up\n']));
      fixture.detectChanges();
    }
    http.expectOne('/api/imports/detect').flush({files: [detected('revolut.csv')]});
    fixture.detectChanges();
    expect(el.querySelectorAll('li.row').length).toBe(1);
  });

  it('discard: a yes first, then the files are deleted on the server and the card read again', () => {
    const {fixture, el} = open({address: 'money@example.org', mails: [mail()]});
    const card = el.querySelector('app-import-mail section')!;
    button(card, 'Discard')!.click();
    fixture.detectChanges();
    expect(text(card.querySelector('.q'))).toBe('Delete the 2 files of this mail? Nothing is imported.');
    http.expectNone(r => r.method === 'DELETE');
    button(card, 'Cancel')!.click();
    fixture.detectChanges();
    expect(card.querySelector('.q')).toBeNull();
    button(card, 'Discard')!.click();
    fixture.detectChanges();
    button(card, 'Yes, delete them')!.click();
    fixture.detectChanges();
    const del = http.expectOne('/api/inbound-mail/imports/7');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);
    http.expectOne('/api/inbound-mail/imports').flush({address: 'money@example.org', mails: []});
    fixture.detectChanges();
    expect(text(card)).toContain('Nothing waiting');
  });

  it('in Italian: the words of the card', () => {
    TestBed.inject(I18nService).setLang('it');
    const {el} = open({address: 'money@example.org', mails: [mail()]});
    const card = el.querySelector('app-import-mail section')!;
    expect(text(card.querySelector('h2'))).toBe('Arrivati per e-mail');
  });
});

describe('Import by e-mail: settings', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('off (404): nothing drawn', () => {
    const fixture = TestBed.createComponent(InboundMailSettingsComponent);
    fixture.detectChanges();
    http.expectOne('/api/inbound-mail/settings').flush(null, NOT_FOUND);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('section')).toBeNull();
  });

  it('the senders one per line, the language, the done mail; saved, and the code of a refusal in words', async () => {
    const fixture = TestBed.createComponent(InboundMailSettingsComponent);
    fixture.detectChanges();
    http.expectOne('/api/inbound-mail/settings').flush(
      {address: 'money@example.org', senders: ['owner@example.org'], language: 'it', doneMail: true});
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(text(el.querySelector('h2'))).toBe('Import by e-mail');
    expect(text(el)).toContain('money@example.org');
    const area = el.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(area.value).toBe('owner@example.org');
    area.value = 'owner@example.org\nother@example.org';
    area.dispatchEvent(new Event('input'));
    const select = el.querySelector<HTMLSelectElement>('select')!;
    select.value = 'en';
    select.dispatchEvent(new Event('change'));
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    fixture.detectChanges();
    const put = http.expectOne('/api/inbound-mail/settings');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({senders: ['owner@example.org', 'other@example.org'], language: 'en', doneMail: true});
    put.flush({address: 'money@example.org', senders: ['owner@example.org', 'other@example.org'], language: 'en',
      doneMail: true});
    fixture.detectChanges();
    expect(text(el.querySelector('[role=status]'))).toBe('Saved.');

    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    fixture.detectChanges();
    http.expectOne('/api/inbound-mail/settings').flush({code: 'MAIL_SENDERS', max: 20},
      {status: 400, statusText: 'Bad Request'});
    fixture.detectChanges();
    expect(text(el.querySelector('[role=alert]'))).toBe('One valid e-mail address per line, at most 20.');
    expect(area.getAttribute('aria-invalid')).toBe('true');
  });
});
