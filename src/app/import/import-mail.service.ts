import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable, timeout} from 'rxjs';
import {map} from 'rxjs/operators';
import {CALL_TIMEOUT_MS} from '../accounts/accounts.service';

/** a file of a mail, as the server checked it on arrival (its bytes are asked apart) */
export interface MailFile {
  id: number;
  name: string;
  size: number;
  sha256: string;
  /** PENDING until imported or discarded */
  status: string;
  kind: string | null;
  sure: boolean | null;
  account: string | null;
  /** the counts of the dry run on arrival, on the first file of a group (null on the others) */
  fresh: number | null;
  there: number | null;
  look: number | null;
  /** NEW, THERE, LOOK; null while checked */
  outcome: 'NEW' | 'THERE' | 'LOOK' | null;
  /** why it is to look at: UNKNOWN, NOT_SURE, SEVERAL_KINDS, SEVERAL_ACCOUNTS, NOT_RECONCILED, CHOOSE_SECURITY... */
  note: string | null;
}

/** a mail with files still waiting */
export interface PendingMail {
  id: number;
  receivedAt: string;
  expiresAt: string;
  sender: string;
  subject: string | null;
  /** false while the server checks the files */
  checked: boolean;
  /** the attachments not taken, "name: reason" */
  skipped: string[];
  files: MailFile[];
}

/** GET /api/inbound-mail/imports */
export interface PendingMails {
  address: string;
  mails: PendingMail[];
}

/** GET|PUT /api/inbound-mail/settings */
export interface InboundMailSettings {
  address: string;
  senders: string[];
  language: 'it' | 'en';
  doneMail: boolean;
}

/** where a file of the import page came from: a file of a mail */
export interface MailOrigin {
  mailId: number;
  fileId: number;
}

/**
 * Import by e-mail: the files sent to the import address wait on the server, nothing written. The page takes each
 * one like a file dropped (detect, dry run, the user's yes, the write with the endpoint of its kind) and then tells
 * the server it was imported or discarded: only then its bytes are deleted. 404 everywhere: the feature is off for
 * this account.
 */
@Injectable({providedIn: 'root'})
export class ImportMailService {
  private http = inject(HttpClient);

  pending(): Observable<PendingMails> {
    return this.http.get<PendingMails>('/api/inbound-mail/imports').pipe(timeout(CALL_TIMEOUT_MS));
  }

  /** a file still waiting, as a File for the import page */
  file(mailId: number, f: MailFile): Observable<File> {
    return this.http.get(`/api/inbound-mail/imports/${mailId}/files/${f.id}`, {responseType: 'blob'})
      .pipe(timeout(CALL_TIMEOUT_MS), map(blob => new File([blob], f.name, {type: blob.type})));
  }

  imported(origin: MailOrigin, added: number | null): Observable<unknown> {
    return this.http.post(`/api/inbound-mail/imports/${origin.mailId}/files/${origin.fileId}/imported`,
      {added}).pipe(timeout(CALL_TIMEOUT_MS));
  }

  discard(origin: MailOrigin): Observable<unknown> {
    return this.http.post(`/api/inbound-mail/imports/${origin.mailId}/files/${origin.fileId}/discard`, null)
      .pipe(timeout(CALL_TIMEOUT_MS));
  }

  discardAll(mailId: number): Observable<unknown> {
    return this.http.delete(`/api/inbound-mail/imports/${mailId}`).pipe(timeout(CALL_TIMEOUT_MS));
  }

  settings(): Observable<InboundMailSettings> {
    return this.http.get<InboundMailSettings>('/api/inbound-mail/settings').pipe(timeout(CALL_TIMEOUT_MS));
  }

  saveSettings(s: Partial<InboundMailSettings>): Observable<InboundMailSettings> {
    return this.http.put<InboundMailSettings>('/api/inbound-mail/settings',
      {senders: s.senders, language: s.language, doneMail: s.doneMail}).pipe(timeout(CALL_TIMEOUT_MS));
  }
}
