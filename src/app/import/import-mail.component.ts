import {Component, DestroyRef, inject, OnInit, output, signal} from '@angular/core';
import {HttpErrorResponse} from '@angular/common/http';
import {forkJoin} from 'rxjs';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {apiErrorText} from '../i18n/api-errors';
import {IconComponent, IconName} from '../ui/icon.component';
import {LoadStateComponent} from '../ui/load-state.component';
import {isKind, kindLabel} from './import-kinds';
import {ImportMailService, MailFile, MailOrigin, PendingMail} from './import-mail.service';

/** a file of a mail handed to the list of the page, with where it came from */
export interface MailFileOpened {
  file: File;
  origin: MailOrigin;
}

const REASONS: Record<string, MessageKey> = {
  UNKNOWN: 'import.mail.reason.UNKNOWN',
  NOT_SURE: 'import.mail.reason.NOT_SURE',
  SEVERAL_KINDS: 'import.mail.reason.NOT_SURE',
  SEVERAL_ACCOUNTS: 'import.mail.reason.SEVERAL_ACCOUNTS',
  NO_ACCOUNT: 'import.mail.reason.NOT_SURE',
  NOT_RECONCILED: 'import.mail.reason.NOT_RECONCILED',
  CHOOSE_SECURITY: 'import.mail.reason.CHOOSE_SECURITY',
  CHECK_ONLY: 'import.mail.reason.CHECK_ONLY'
};

/**
 * The card "Arrived by e-mail" of the import page: the mails sent to the import address whose files wait, what the
 * server found in each file on arrival, and two actions per mail: put its files in the list below (where they are
 * checked and imported like files dropped, one yes at a time) or discard them. Nothing is written here. Not shown at
 * all when the feature is off for the account (404).
 */
@Component({
  selector: 'app-import-mail',
  imports: [TPipe, IconComponent, LoadStateComponent],
  template: `
    @if (state() !== 'off' && state() !== 'first') {
      <section class="card" aria-labelledby="import-mail">
        <h2 id="import-mail">{{ 'import.mail.title' | t }}</h2>
        @if (state() === 'ready') {
          @if (!mails().length) {
            <p class="text">{{ 'import.mail.none' | t: {address: address()} }}</p>
          } @else {
            <p class="text">{{ 'import.mail.text' | t }}</p>
            <ul class="mails">
              @for (m of mails(); track m.id) {
                <li class="mail" [attr.aria-labelledby]="'imp-mail-' + m.id">
                  <div class="head">
                    <p class="from" [id]="'imp-mail-' + m.id">{{ m.subject || ('import.mail.noSubject' | t) }}</p>
                    <p class="meta">{{ 'import.mail.from' | t: {sender: m.sender, when: i18n.dateTime(m.receivedAt)} }}</p>
                  </div>
                  @if (!m.checked) {
                    <p class="wait" role="status"><span class="spinner" aria-hidden="true"></span>{{ 'import.mail.checking' | t }}</p>
                  }
                  <ul class="files">
                    @for (f of pendingFiles(m); track f.id) {
                      <li>
                        <span class="name">{{ f.name }}</span>
                        <span class="kind">{{ kindText(f) }}@if (f.account) {<span aria-hidden="true"> &rarr; </span><span class="sr-only"> {{ 'import.recent.into' | t }} </span>{{ f.account }}}</span>
                        @if (f.outcome) {
                          <span class="outcome" [class.good]="f.outcome === 'NEW'" [class.flag]="f.outcome === 'LOOK'">
                            <app-icon [name]="outcomeIcon(f)"/><span>{{ outcomeText(f) }}</span></span>
                        }
                      </li>
                    }
                  </ul>
                  @if (m.skipped.length) {
                    <p class="small">{{ 'import.mail.skipped' | t: {list: m.skipped.join('; ')} }}</p>
                  }
                  <p class="small">{{ 'import.mail.expires' | t: {day: i18n.date(m.expiresAt)} }}</p>
                  <div class="buttons">
                    @if (asking() === m.id) {
                      <div class="confirm" role="group" [attr.aria-labelledby]="'imp-mail-ask-' + m.id">
                        <p class="q" [id]="'imp-mail-ask-' + m.id">{{ 'import.mail.discard.ask' | t: {count: pendingFiles(m).length} }}</p>
                        <button type="button" class="btn danger" [disabled]="busy() === m.id" (click)="discard(m)">
                          {{ (busy() === m.id ? 'common.wait' : 'import.mail.discard.yes') | t }}</button>
                        <button type="button" class="btn" [disabled]="busy() === m.id" (click)="asking.set(null)">{{ 'common.cancel' | t }}</button>
                      </div>
                    } @else {
                      <button type="button" class="btn primary" [disabled]="busy() !== null" (click)="open(m)">
                        @if (busy() === m.id) {<span class="spinner" aria-hidden="true"></span>}
                        <app-icon name="import"/>{{ 'import.mail.open' | t: {count: pendingFiles(m).length} }}<span class="sr-only"> · {{ m.subject || m.sender }}</span></button>
                      <button type="button" class="btn" [disabled]="busy() !== null" (click)="asking.set(m.id)">
                        <app-icon name="trash"/>{{ 'import.mail.discard' | t }}<span class="sr-only"> · {{ m.subject || m.sender }}</span></button>
                    }
                  </div>
                  <div aria-live="polite">
                    @if (busy() === m.id && asking() !== m.id) {
                      <p class="wait" role="status"><span class="spinner" aria-hidden="true"></span>{{ 'import.mail.opening' | t }}</p>
                    } @else if (notes()[m.id]; as n) {
                      <p class="line" [class.good]="!n.error" [class.bad]="n.error" [attr.role]="n.error ? 'alert' : 'status'">
                        <app-icon [name]="n.error ? 'error' : 'ok'"/><span>{{ n.text }}</span></p>
                    }
                  </div>
                </li>
              }
            </ul>
          }
        } @else {
          <app-load-state [state]="state() === 'error' ? 'error' : 'loading'" (retry)="load()"/>
        }
      </section>
    }`,
  styles: [`
    .text { margin: 0; color: var(--muted); font-size: .9rem; overflow-wrap: anywhere; }
    .mails { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; min-width: 0; }
    .mail { display: grid; gap: 8px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px;
      background: var(--surface); min-width: 0; }
    .head { display: grid; gap: 2px; min-width: 0; }
    .from { margin: 0; font-weight: 700; overflow-wrap: anywhere; }
    .meta, .small { margin: 0; color: var(--muted); font-size: .86rem; overflow-wrap: anywhere; }
    .files { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; min-width: 0; }
    .files li { display: flex; flex-wrap: wrap; gap: 2px 10px; align-items: baseline; min-width: 0; }
    .name { font-weight: 600; overflow-wrap: anywhere; }
    .kind { color: var(--muted); font-size: .88rem; overflow-wrap: anywhere; }
    .outcome { display: inline-flex; gap: 6px; align-items: center; font-weight: 600; font-size: .88rem;
      --icon-size: 16px; color: var(--muted); }
    .outcome.good { color: var(--good); }
    .outcome.flag { color: var(--warn); }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .btn { min-height: 44px; }
    .confirm { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .q { margin: 0; flex: 1 1 100%; font-weight: 600; }
    .wait, .line { display: flex; gap: 8px; align-items: center; margin: 0; font-weight: 600; --icon-size: 16px;
      overflow-wrap: anywhere; }
    .line.good { color: var(--good); }
    .line.bad { color: var(--bad); }
    .spinner { display: inline-block; flex: none; width: 1em; height: 1em; border: 2px solid currentColor;
      border-right-color: transparent; border-radius: 50%; animation: spin .8s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2.4s; } }
    @media (max-width: 600px) { .buttons .btn { flex: 1 1 100%; } }
  `]
})
export class ImportMailComponent implements OnInit {
  /** while a mail is being checked on the server, the list is read again every few seconds (at most a few minutes) */
  static readonly RECHECK_MS = 3000;
  static readonly RECHECK_TIMES = 40;

  readonly i18n = inject(I18nService);
  private service = inject(ImportMailService);
  private recheck: ReturnType<typeof setTimeout> | null = null;
  private rechecks = 0;

  /** the files of a mail, for the list of the page */
  readonly opened = output<MailFileOpened[]>();

  /**
   * first: the first read, nothing drawn (most accounts do not have the feature: no card that comes and goes);
   * off: the feature is not there for this account (404), the card is not drawn
   */
  readonly state = signal<'first' | 'loading' | 'ready' | 'error' | 'off'>('first');
  readonly address = signal('');
  readonly mails = signal<PendingMail[]>([]);
  /** the mail being opened or discarded */
  readonly busy = signal<number | null>(null);
  /** the mail whose discard waits for a yes */
  readonly asking = signal<number | null>(null);
  readonly notes = signal<Record<number, { text: string; error: boolean }>>({});

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopRecheck());
  }

  ngOnInit(): void {
    this.load();
  }

  private stopRecheck(): void {
    if (this.recheck !== null) {
      clearTimeout(this.recheck);
      this.recheck = null;
    }
  }

  /** a mail still being checked: read the list again in a while, so that its kinds and outcomes appear */
  private recheckLater(mails: PendingMail[]): void {
    this.stopRecheck();
    if (!mails.some(m => !m.checked) || this.rechecks >= ImportMailComponent.RECHECK_TIMES) {
      return;
    }
    this.rechecks++;
    this.recheck = setTimeout(() => {
      this.recheck = null;
      this.load();
    }, ImportMailComponent.RECHECK_MS);
  }

  load(): void {
    if (this.state() === 'error') {
      this.state.set('loading');
    }
    this.service.pending().subscribe({
      next: p => {
        this.address.set(p.address);
        this.mails.set(p.mails);
        this.state.set('ready');
        this.recheckLater(p.mails);
      },
      error: (err: unknown) => this.state.set(err instanceof HttpErrorResponse && err.status === 404 ? 'off' : 'error')
    });
  }

  pendingFiles(m: PendingMail): MailFile[] {
    return m.files.filter(f => f.status === 'PENDING');
  }

  kindText(f: MailFile): string {
    if (!f.outcome) {
      return '';
    }
    return isKind(f.kind) ? this.i18n.t(kindLabel(f.kind)) : this.i18n.t('import.unknown');
  }

  outcomeIcon(f: MailFile): IconName {
    return f.outcome === 'NEW' ? 'ok' : f.outcome === 'LOOK' ? 'warn' : 'info';
  }

  /** "12 new, 3 already there", "nothing new", "to look at: more than one account could take it" */
  outcomeText(f: MailFile): string {
    if (f.outcome === 'LOOK') {
      const why = f.note ? REASONS[f.note] ?? (f.note.startsWith('CHECK_') ? 'import.mail.reason.CHECK' : null) : null;
      return why ? this.i18n.t('import.mail.look.why', {why: this.i18n.t(why)}) : this.i18n.t('import.mail.look');
    }
    if (f.outcome === 'THERE') {
      return this.i18n.t('import.mail.nothingNew');
    }
    if (f.fresh === null) {
      // a file of a group: the counts are on the first one
      return this.i18n.t('import.mail.new');
    }
    return f.there ? this.i18n.t('import.mail.counts', {fresh: f.fresh, there: f.there})
      : this.i18n.t('import.mail.fresh', {fresh: f.fresh});
  }

  /** the files of the mail downloaded and put in the list below (once: the list skips a file already in it) */
  open(m: PendingMail): void {
    const files = this.pendingFiles(m);
    if (!files.length || this.busy() !== null) {
      return;
    }
    this.busy.set(m.id);
    this.note(m.id, null);
    forkJoin(files.map(f => this.service.file(m.id, f))).subscribe({
      next: list => {
        this.busy.set(null);
        this.note(m.id, {text: this.i18n.t('import.mail.inList'), error: false});
        this.opened.emit(list.map((file, i) => ({file, origin: {mailId: m.id, fileId: files[i].id}})));
      },
      error: (err: unknown) => {
        this.busy.set(null);
        this.note(m.id, {text: apiErrorText(this.i18n, err), error: true});
        this.load();
      }
    });
  }

  discard(m: PendingMail): void {
    this.busy.set(m.id);
    this.service.discardAll(m.id).subscribe({
      next: () => {
        this.busy.set(null);
        this.asking.set(null);
        this.load();
      },
      error: (err: unknown) => {
        this.busy.set(null);
        this.asking.set(null);
        this.note(m.id, {text: apiErrorText(this.i18n, err), error: true});
      }
    });
  }

  /** a file of a mail was imported on the page: the server deletes its bytes; the list is read again */
  imported(origin: MailOrigin, added: number | null): void {
    this.service.imported(origin, added).subscribe({
      next: () => this.load(),
      // already resolved or expired: the list says how it is now
      error: () => this.load()
    });
  }

  private note(id: number, n: { text: string; error: boolean } | null): void {
    this.notes.update(all => {
      const next = {...all};
      if (n) {
        next[id] = n;
      } else {
        delete next[id];
      }
      return next;
    });
  }
}
