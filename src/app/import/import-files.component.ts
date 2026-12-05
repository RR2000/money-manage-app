import {Component, computed, inject, input, OnDestroy, OnInit, output, signal} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {ActivatedRoute, RouterLink} from '@angular/router';
import {Subscription, timeout} from 'rxjs';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {MessageKey} from '../i18n/messages.en';
import {apiErrorCode, apiErrorText} from '../i18n/api-errors';
import {IconComponent, IconName} from '../ui/icon.component';
import {CALL_TIMEOUT_MS} from '../accounts/accounts.service';
import {InstrumentsAnswer, Instrument} from '../instruments/instruments.component';
import {
  ImportKind, ImportMode, isKind, KINDS, kindLabel, kindMeta, kindsOf, MODE_GROUPS, modeLabel, modeOf
} from './import-kinds';
import {DetectedFile, MergeResult} from './import-types';
import {addedOf, mergesOf, outlookOf} from './import-outlook';
import {DETECT_MAX_FILES, ImportRequest, ImportService, REQUEST_MAX_BYTES} from './import.service';
import {ImportPreviewComponent} from './import-preview.component';
import {MailOrigin} from './import-mail.service';
import {MailFileOpened} from './import-mail.component';
import {doneText} from './import-outlook';

export type RowState = 'detecting' | 'waiting' | 'checking' | 'ready' | 'failed' | 'importing' | 'done';

/** where the rows of a file go */
export interface AccountPick {
  /** fixed: the importer picks it; existing: an account there; new: a new one named newName */
  mode: 'fixed' | 'existing' | 'new';
  name: string;
  newName: string;
  /** the accounts the server found fitting, the best first */
  candidates: string[];
  /** a sure guess, or one the user said yes to: until then the row is not imported with the others */
  confirmed: boolean;
  /** the select to change it is open */
  editing: boolean;
}

/** one line of the list: a file, or the files that one request takes together (Hype, Intesa, payslips) */
export interface ImportRow {
  id: number;
  files: File[];
  /** what the server said of each file; null: not asked yet, or the call failed */
  detected: (DetectedFile | null)[];
  /** the kind of each file (one for the row, also in a group) */
  kind: ImportKind | null;
  /** the kinds the file could be, the best first */
  kindOptions: ImportKind[];
  kindConfirmed: boolean;
  /** the kind was chosen by the user (at the top or on the row), not recognised by the server */
  kindByUser: boolean;
  /** a kind the server knows and this page does not (a newer server): shown, never imported */
  unsupported: string;
  account: AccountPick | null;
  isin: string;
  product: string;
  state: RowState;
  /** the answer of the dry run */
  result: unknown;
  /** the answer of the import */
  written: unknown;
  error: string;
  done: string;
}

const NEW_ACCOUNT = '\u0000new';
const SAVINGS = /saving|risparm/i;
const SALVADANAIO_NAME = /salvadanaio/i;

/**
 * The card "Add files" of the import page. Every file dropped is sent to the server, which says what it is and where
 * it would go (detect: nothing written); then each one is checked with a dry run on the endpoint of its kind and shows
 * what would happen. Nothing is written before the user imports a row, or all the ready ones. A guess the server is
 * not sure of (several accounts, two kinds, a weak match) waits for a yes; an unknown file waits for a choice.
 */
@Component({
  selector: 'app-import-files',
  imports: [TPipe, IconComponent, RouterLink, ImportPreviewComponent],
  template: `
    <section class="card" aria-labelledby="import-add">
      <h2 id="import-add">{{ 'import.add.title' | t }}</h2>
      <div class="field mode">
        <label for="import-mode">{{ 'import.mode' | t }}</label>
        <select id="import-mode" [value]="mode()" (change)="setMode($any($event.target).value)" [disabled]="importing()">
          <option value="AUTO" [selected]="mode() === 'AUTO'">{{ 'import.mode.AUTO' | t }}</option>
          @for (g of groups; track g.label) {
            <optgroup [label]="g.label | t">
              @for (m of g.modes; track m) {<option [value]="m" [selected]="mode() === m">{{ modeLabel(m) | t }}</option>}
            </optgroup>
          }
        </select>
      </div>
      <div class="drop" [class.over]="dragging()" (dragover)="dragOver($event)" (dragleave)="dragging.set(false)"
           (drop)="dropped($event)">
        <app-icon name="import" class="drop-icon"/>
        <p class="drop-title">{{ 'import.drop' | t }}</p>
        <p class="drop-text">{{ 'import.drop.text' | t }}</p>
        <button type="button" class="btn primary choose" (click)="fileInput.click()">
          <app-icon name="file"/>{{ 'import.choose' | t }}</button>
        <input #fileInput class="sr-only" type="file" multiple tabindex="-1" [attr.aria-label]="'import.choose' | t"
               (change)="picked($any($event.target))">
      </div>
      <p class="sr-only" role="status" aria-live="polite">{{ message() }}</p>
      @if (message()) {<p class="note" aria-hidden="true"><app-icon name="info"/><span>{{ message() }}</span></p>}

      @if (rows().length) {
        <ul class="rows" [attr.aria-label]="'import.list' | t">
          @for (r of rows(); track r.id) {
            <li class="row" [class.done]="r.state === 'done'" [class.turn]="yourTurn(r)">
              <div class="head">
                <div class="names">
                  @for (f of r.files; track $index) {<span class="name">{{ f.name }}</span>}
                </div>
                @if (r.state !== 'detecting') {
                  <div class="badges">
                    <p class="kind" [class.sure]="r.state === 'done' || eligible(r)" [class.flag]="!!r.kind && !r.kindConfirmed"
                       [class.unknown]="!r.kind && !r.unsupported">
                      <app-icon [name]="kindIcon(r)"/>
                      <span>{{ r.unsupported ? ('import.unsupported' | t) : r.kind ? (rowKindLabel(r) | t) : ('import.unknown' | t) }}</span>
                    </p>
                    @if (fromMail(r)) {<p class="tag mail"><app-icon name="file"/><span>{{ 'import.mail.tag' | t }}</span></p>}
                    @if (yourTurn(r)) {<p class="tag"><app-icon name="hand"/><span>{{ 'import.turn' | t }}</span></p>}
                  </div>
                }
              </div>
              @if (isCheckOnly(r) && r.state !== 'detecting') {<p class="small only">{{ 'import.portfolio.nothing' | t }}</p>}

              @if (editable(r)) {
                @if (r.unsupported) {
                  <p class="small">{{ 'import.unsupported.text' | t }}</p>
                } @else if (!r.kind) {
                  <div class="field">
                    <label [for]="'imp-' + r.id + '-kind'">{{ 'import.field.kind' | t }}</label>
                    <select [id]="'imp-' + r.id + '-kind'" (change)="setKind(r, $any($event.target).value)">
                      <option value="" selected>{{ 'import.field.kind.choose' | t }}</option>
                      @for (k of kinds; track k) {<option [value]="k">{{ kindKey(k) | t }}</option>}
                    </select>
                  </div>
                  <p class="small">{{ 'import.unknown.text' | t }}</p>
                } @else if (!r.kindConfirmed) {
                  <div class="field">
                    <label [for]="'imp-' + r.id + '-kind'">{{ 'import.kind.check' | t }}</label>
                    <div class="pick">
                      <select [id]="'imp-' + r.id + '-kind'" (change)="setKind(r, $any($event.target).value)">
                        @for (k of r.kindOptions; track k) {<option [value]="k" [selected]="k === r.kind">{{ kindKey(k) | t }}</option>}
                        <optgroup [label]="'import.kind.other' | t">
                          @for (k of otherKinds(r); track k) {<option [value]="k">{{ kindKey(k) | t }}</option>}
                        </optgroup>
                      </select>
                      <button type="button" class="btn primary" (click)="confirmKind(r)">{{ 'import.yes' | t: {name: (kindKey(r.kind) | t)} }}</button>
                    </div>
                  </div>
                }

                @if (r.account; as a) {
                  @if (a.mode === 'fixed') {
                    <p class="into"><app-icon name="accounts"/><span>{{ a.name ? ('import.account.intoFixed' | t: {account: a.name}) : ('import.account.fromFile' | t) }}</span></p>
                  } @else if (!a.confirmed) {
                    <div class="field">
                      <label [for]="'imp-' + r.id + '-account'">{{ 'import.account.which' | t }}</label>
                      @if (a.candidates.length > 1) {<p class="small flagged"><app-icon name="warn"/><span>{{ 'import.account.several' | t }}</span></p>}
                      <div class="pick">
                        <select [id]="'imp-' + r.id + '-account'" (change)="setAccount(r, $any($event.target).value)">
                          @for (n of accountChoices(a); track n) {<option [value]="n" [selected]="a.mode === 'existing' && n === a.name">{{ n }}</option>}
                          <option [value]="newAccount" [selected]="a.mode === 'new'">{{ 'import.account.new' | t }}</option>
                        </select>
                        <button type="button" class="btn" [class.primary]="r.kindConfirmed" (click)="confirmAccount(r)">{{ 'import.yes' | t: {name: a.mode === 'new' ? a.newName : a.name} }}</button>
                      </div>
                    </div>
                  } @else if (a.editing) {
                    <div class="field">
                      <label [for]="'imp-' + r.id + '-account'">{{ 'import.account.label' | t }}</label>
                      <select [id]="'imp-' + r.id + '-account'" (change)="setAccount(r, $any($event.target).value)">
                        @for (n of accountChoices(a); track n) {<option [value]="n" [selected]="a.mode === 'existing' && n === a.name">{{ n }}</option>}
                        <option [value]="newAccount" [selected]="a.mode === 'new'">{{ 'import.account.new' | t }}</option>
                      </select>
                    </div>
                  }
                  @if (a.confirmed && a.mode === 'new') {
                    <div class="field">
                      <label [for]="'imp-' + r.id + '-name'">{{ 'import.account.newName' | t }}</label>
                      <div class="pick">
                        <input [id]="'imp-' + r.id + '-name'" type="text" maxlength="100" autocomplete="off" [value]="a.newName"
                               (change)="setNewName(r, $any($event.target).value)">
                        @if (!a.editing) {
                          <button type="button" class="btn" (click)="editAccount(r)">{{ 'import.account.change' | t }}<span class="sr-only"> · {{ r.files[0].name }}</span></button>
                        }
                      </div>
                    </div>
                  } @else if (a.confirmed && a.mode === 'existing' && !a.editing) {
                    <p class="into"><app-icon name="accounts"/><span>{{ 'import.account.into' | t: {account: a.name} }}</span><span aria-hidden="true"> · </span><button type="button" class="link" (click)="editAccount(r)">{{ 'import.account.change' | t }}<span class="sr-only"> · {{ r.files[0].name }}</span></button></p>
                  }
                }

                @if (r.kind === 'PRICES') {
                  <div class="field">
                    <label [for]="'imp-' + r.id + '-isin'">{{ 'import.prices.isin' | t }}</label>
                    @if (instruments(); as list) {
                      @if (list.length) {
                        <select [id]="'imp-' + r.id + '-isin'" (change)="setIsin(r, $any($event.target).value)">
                          <option value="" [selected]="!r.isin">{{ 'import.prices.choose' | t }}</option>
                          @for (i of list; track i.isin) {<option [value]="i.isin" [selected]="i.isin === r.isin">{{ i.name || i.isin }} ({{ i.isin }})</option>}
                        </select>
                      } @else {
                        <p class="small" [id]="'imp-' + r.id + '-isin'">{{ 'import.prices.none' | t }}</p>
                      }
                    } @else {
                      <p class="wait" [id]="'imp-' + r.id + '-isin'" role="status"><span class="spinner" aria-hidden="true"></span>{{ 'common.loading' | t }}</p>
                    }
                  </div>
                }
              }

              <div class="state">
                @switch (r.state) {
                  @case ('detecting') {<p class="wait" role="status"><span class="spinner" aria-hidden="true"></span>{{ 'import.state.detecting' | t }}</p>}
                  @case ('checking') {<p class="wait" role="status"><span class="spinner" aria-hidden="true"></span>{{ 'import.state.checking' | t }}</p>}
                  @case ('importing') {<p class="wait" role="status"><span class="spinner" aria-hidden="true"></span>{{ 'import.state.importing' | t }}</p>}
                  @case ('failed') {
                    <p class="bad" role="alert"><app-icon name="error"/><span>{{ r.error }}</span></p>
                  }
                  @case ('ready') {
                    <app-import-preview [kind]="r.kind!" [result]="r.result" [id]="'imp-' + r.id" [accountIds]="accountIds()"
                                        (product)="setProduct(r, $event)"/>
                  }
                  @case ('done') {
                    <p class="good" role="status"><app-icon name="ok"/><span>{{ 'import.row.done' | t: {result: r.done} }}</span></p>
                    @for (b of balanceChecks(r); track $index) {
                      <p [class.good]="b.ok" [class.bad]="!b.ok"><app-icon [name]="b.ok ? 'ok' : 'warn'"/><span>{{ b.text }}</span></p>
                    }
                    @for (m of lookAfter(r); track m.account) {
                      <p class="small"><a [routerLink]="pageLink(m.account)">{{ 'import.look.open' | t: {account: m.account} }}</a></p>
                    }
                  }
                }
              </div>

              <div class="actions">
                @if (r.state === 'failed' && r.kind) {
                  <button type="button" class="btn" (click)="check(r)">{{ 'import.retry' | t }}</button>
                }
                @if (r.kind && !isCheckOnly(r) && (r.state === 'ready' || (r.state === 'waiting' && blocked(r)))) {
                  <button type="button" class="btn" (click)="importOne(r)" [disabled]="!eligible(r) || importing()"
                          [attr.aria-describedby]="blocked(r) ? 'imp-' + r.id + '-hint' : null">
                    <app-icon name="import"/>{{ (r.files.length > 1 ? 'import.importRow.many' : 'import.importRow') | t }}</button>
                  @if (blocked(r); as hint) {<p class="hint" [id]="'imp-' + r.id + '-hint'">{{ hint | t }}</p>}
                }
                @if (r.state === 'done') {
                  <button type="button" class="btn" (click)="remove(r)">{{ 'import.hide' | t }}<span class="sr-only"> · {{ r.files[0].name }}</span></button>
                } @else if (r.state !== 'importing') {
                  <button type="button" class="btn" (click)="remove(r)">
                    <app-icon name="close"/>{{ 'import.remove' | t }}<span class="sr-only"> · {{ r.files[0].name }}</span></button>
                }
              </div>
            </li>
          }
        </ul>

        <div class="foot">
          <p class="summary">{{ summary() }}</p>
          <div class="foot-buttons">
            @if (confirmClear()) {
              <p class="confirm" role="alert">{{ 'import.clear.confirm' | t }}</p>
              <button type="button" class="btn danger" (click)="clear()">{{ 'import.clear.yes' | t }}</button>
              <button type="button" class="btn" (click)="confirmClear.set(false)">{{ 'common.cancel' | t }}</button>
            } @else {
              <button type="button" class="btn" (click)="confirmClear.set(true)" [disabled]="importing()">{{ 'import.clear' | t }}</button>
            }
            <button type="button" class="btn primary all" (click)="importAll()" [disabled]="busy() || !readyFiles()">
              @if (busy()) {<span class="spinner" aria-hidden="true"></span>}
              {{ allLabel() }}</button>
          </div>
        </div>
      }
    </section>`,
  styles: [`
    .field { display: grid; gap: 4px; min-width: 0; }
    .mode { max-width: 36rem; }
    label { font-size: .84rem; font-weight: 600; overflow-wrap: anywhere; }
    select, input[type=text] { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; font-size: 1rem;
      border-radius: 8px; }
    .pick { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; min-width: 0; }
    .pick select, .pick input { flex: 1 1 14rem; width: auto; }
    .btn { min-height: 44px; }
    .drop { display: grid; justify-items: center; gap: 6px; padding: 20px 16px; text-align: center;
      border: 2px dashed var(--line-strong); border-radius: var(--radius); background: var(--surface-2); min-width: 0; }
    .drop.over { border-color: var(--accent); border-style: solid; background: var(--accent-soft); }
    .drop-icon { --icon-size: 28px; color: var(--accent); }
    .drop p { margin: 0; overflow-wrap: anywhere; }
    .drop-title { font-weight: 700; }
    .drop-text { color: var(--muted); font-size: .88rem; }
    .choose { margin-top: 4px; }
    /* a finger cannot drop files: only the button */
    @media (hover: none), (max-width: 600px) {
      .drop { padding: 12px; border-style: solid; border-width: 1px; }
      .drop-icon, .drop-title { display: none; }
      .choose { width: 100%; }
    }
    .note { display: flex; gap: 6px; align-items: flex-start; margin: 0; color: var(--muted); font-size: .9rem;
      --icon-size: 16px; }
    .rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; min-width: 0; }
    .row { display: grid; gap: 8px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px;
      background: var(--surface); min-width: 0; }
    .row.done { background: var(--surface-2); }
    /* a row that waits for the user: an accent on the left, and the tag */
    .row.turn { border-left: 4px solid var(--warn); padding-left: 11px; }
    .head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 4px 12px;
      min-width: 0; }
    .names { display: grid; gap: 2px; min-width: 0; flex: 1 1 14rem; }
    .name { font-weight: 700; overflow-wrap: anywhere; }
    .badges { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; min-width: 0; }
    .kind { display: flex; gap: 6px; align-items: flex-start; margin: 0; font-weight: 600; font-size: .9rem;
      --icon-size: 16px; overflow-wrap: anywhere; color: var(--muted); }
    .kind app-icon { margin-top: 2px; }
    .tag { display: inline-flex; gap: 6px; align-items: center; margin: 0; padding: 2px 10px; border-radius: 999px;
      border: 1px solid var(--warn); color: var(--warn); font-weight: 700; font-size: .84rem; --icon-size: 16px; }
    .hint { margin: 0; align-self: center; color: var(--muted); font-size: .88rem; overflow-wrap: anywhere; }
    .kind.sure { color: var(--good); }
    .kind.flag { color: var(--warn); }
    .kind.unknown { color: var(--bad); }
    .into { display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center; margin: 0; --icon-size: 16px;
      overflow-wrap: anywhere; }
    .into app-icon { color: var(--muted); }
    .link { border: 0; background: none; padding: 0 4px; min-height: 44px; color: var(--accent); font-weight: 600;
      text-decoration: underline; cursor: pointer; }
    .small { margin: 0; color: var(--muted); font-size: .88rem; overflow-wrap: anywhere; }
    .flagged { display: flex; gap: 6px; align-items: flex-start; color: var(--warn); font-weight: 600; --icon-size: 16px; }
    .state:empty { display: none; }
    .state p { margin: 0; }
    .wait { display: flex; gap: 8px; align-items: center; margin: 0; font-weight: 600; }
    .good, .bad { display: flex; gap: 6px; align-items: flex-start; margin: 0; font-weight: 600; overflow-wrap: anywhere;
      --icon-size: 16px; }
    .good { color: var(--good); }
    .bad { color: var(--bad); }
    .good app-icon, .bad app-icon { margin-top: 2px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .foot { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; justify-content: space-between;
      padding-top: 4px; }
    .summary { margin: 0; flex: 1 1 18rem; color: var(--fg); font-size: .92rem; overflow-wrap: anywhere; }
    .foot-buttons { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-end; }
    .confirm { margin: 0; flex: 1 1 100%; font-weight: 600; }
    .all { min-height: 48px; font-size: 1rem; }
    @media (max-width: 600px) {
      /* on the phone: what will be imported, then the main action, full width, then the rest */
      .foot { flex-direction: column; align-items: stretch; }
      .foot-buttons { display: contents; }
      .foot .summary { flex: none; order: -1; }
      .all { order: 0; width: 100%; }
      .foot-buttons > :not(.all) { order: 1; }
    }
    .spinner { display: inline-block; flex: none; width: 1em; height: 1em; border: 2px solid currentColor;
      border-right-color: transparent; border-radius: 50%; animation: spin .8s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2.4s; } }
  `]
})
export class ImportFilesComponent implements OnInit, OnDestroy {
  readonly i18n = inject(I18nService);
  private service = inject(ImportService);
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);

  /** the names of the money accounts there are */
  readonly accounts = input<string[]>([]);
  /** something was written: the history and the accounts are to be read again */
  readonly imported = output<void>();
  /** a file that came by e-mail was written: the server deletes its bytes (added: on the first of a row) */
  readonly mailFileDone = output<{ origin: MailOrigin; added: number | null }>();

  readonly groups = MODE_GROUPS;
  readonly kinds = KINDS;
  readonly newAccount = NEW_ACCOUNT;
  readonly mode = signal<ImportMode>('AUTO');
  readonly rows = signal<ImportRow[]>([]);
  readonly dragging = signal(false);
  readonly message = signal('');
  readonly confirmClear = signal(false);
  readonly importing = signal(false);
  /** the securities, for a CSV of prices; null until read */
  readonly instruments = signal<Instrument[] | null>(null);
  /** the page ids of the accounts /detect named, by name in lower case */
  readonly accountIds = signal<Record<string, string>>({});

  /** ?isin= of a link from a security: the one its prices go to */
  private isin = '';
  private nextId = 1;
  private calls = new Map<number, Subscription>();
  private instrumentsAsked = false;
  /** the files that came by e-mail, and which file of which mail each one is */
  private origins = new Map<File, MailOrigin>();

  /** something is still being read, checked or written: the import of all waits */
  readonly busy = computed(() => this.importing()
    || this.rows().some(r => r.state === 'detecting' || r.state === 'checking' || r.state === 'importing'));
  readonly readyRows = computed(() => this.rows().filter(r => this.eligible(r)));
  readonly readyFiles = computed(() => this.readyRows().reduce((n, r) => n + r.files.length, 0));

  readonly allLabel = computed(() => {
    this.i18n.lang();
    if (this.importing()) {
      return this.i18n.t('import.state.importing');
    }
    if (this.busy()) {
      return this.i18n.t('import.importAll.wait');
    }
    const n = this.readyFiles();
    if (!n) {
      return this.i18n.t('import.importAll.none');
    }
    const files = this.i18n.t(n === 1 ? 'import.importAll.one' : 'import.importAll', {count: n});
    // "Import 3 files (4 movements)": the total only when every row counts movements
    const rows = this.readyRows();
    if (!rows.every(r => kindMeta(r.kind!).unit === 'movements')) {
      return files;
    }
    const movements = rows.reduce((sum, r) => sum + outlookOf(r.kind!, r.result).fresh, 0);
    return `${files} (${this.i18n.t(movements === 1 ? 'import.unit.movements.one' : 'import.unit.movements',
      {count: movements})})`;
  });

  /**
   * "Ready: 4 movements from 3 files. Still to do: 1 account to confirm, 2 choices. 1 file still being checked."
   */
  readonly summary = computed(() => {
    this.i18n.lang();
    const t = (key: MessageKey, count: number) => this.i18n.t(count === 1 ? `${key}.one` as MessageKey : key, {count});
    const totals = {movements: 0, trades: 0, crypto: 0, payslips: 0, certificates: 0, pension: 0, prices: 0};
    for (const r of this.readyRows()) {
      const o = outlookOf(r.kind!, r.result);
      if (o.unit === 'salary') {
        totals.payslips += o.payslips;
        totals.certificates += o.certificates;
      } else if (o.unit !== 'none') {
        totals[o.unit] += o.fresh;
      }
    }
    const ready = [
      totals.movements ? t('import.unit.movements', totals.movements) : '',
      totals.trades ? t('import.unit.trades', totals.trades) : '',
      totals.crypto ? t('import.unit.crypto', totals.crypto) : '',
      totals.payslips ? t('salary.import.payslips', totals.payslips) : '',
      totals.certificates ? t('salary.import.certificates', totals.certificates) : '',
      totals.pension ? t('import.unit.pension', totals.pension) : '',
      totals.prices ? t('import.unit.prices', totals.prices) : ''
    ].filter(Boolean);
    const rows = this.rows().filter(r => r.state !== 'done');
    const files = (list: ImportRow[]) => list.reduce((n, r) => n + r.files.length, 0);
    const checking = files(rows.filter(r => r.state === 'detecting' || r.state === 'checking' || r.state === 'importing'));
    // what the user still has to do: an account to say yes to; a choice (what it is, the security, a name)
    const open = rows.filter(r => r.state !== 'detecting' && r.state !== 'failed' && !r.unsupported);
    const choose = open.filter(r => this.toChoose(r) || (!!r.kind && !r.kindConfirmed)).length;
    const confirm = open.filter(r => !this.toChoose(r) && !!r.kind && r.kindConfirmed && !!r.account
      && !r.account.confirmed).length;
    const failed = rows.filter(r => r.state === 'failed').length;
    const nothing = rows.filter(r => r.state === 'ready' && !this.isCheckOnly(r) && !outlookOf(r.kind!, r.result).something).length;
    const todo = [
      confirm ? t('import.summary.toConfirm', confirm) : '',
      choose ? t('import.summary.toChoose', choose) : ''
    ].filter(Boolean);
    const rest = [
      checking ? t('import.summary.checking', checking) : '',
      failed ? this.i18n.t('import.summary.failed', {count: failed}) : '',
      nothing ? this.i18n.t('import.summary.nothingNew', {count: nothing}) : ''
    ].filter(Boolean);
    const n = this.readyFiles();
    return [
      ready.length ? this.i18n.t(n === 1 ? 'import.summary.ready.one' : 'import.summary.ready', {list: ready.join(', '), count: n})
        : this.i18n.t('import.summary.none'),
      todo.length ? this.i18n.t('import.summary.todo', {list: todo.join(', ')}) : '',
      rest.length ? `${rest.join(', ')}.` : ''
    ].filter(Boolean).join(' ');
  });

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.mode.set(modeOf(q.get('type')));
    this.isin = q.get('isin') ?? '';
    if (this.mode() === 'PRICES') {
      this.loadInstruments();
    }
  }

  ngOnDestroy(): void {
    this.calls.forEach(s => s.unsubscribe());
  }

  modeLabel(mode: ImportMode): MessageKey {
    return modeLabel(mode);
  }

  kindKey(kind: ImportKind): MessageKey {
    return kindLabel(kind);
  }

  /** the label of a row: its kind; a group of both Hype files or of payslips and certificates: the two together */
  rowKindLabel(r: ImportRow): MessageKey {
    const kinds = new Set(r.detected.map(d => d?.kind).filter(k => isKind(k) && kindMeta(k).family === kindMeta(r.kind!).family));
    if (kinds.size > 1) {
      return kindMeta(r.kind!).family === 'HYPE' ? 'import.mode.HYPE' : 'import.kind.SALARY';
    }
    return kindLabel(r.kind!);
  }

  otherKinds(r: ImportRow): ImportKind[] {
    return KINDS.filter(k => !r.kindOptions.includes(k));
  }

  /** the accounts in a select: the ones that fit first */
  accountChoices(a: AccountPick): string[] {
    return [...new Set([...a.candidates, ...this.accounts()])];
  }

  isCheckOnly(r: ImportRow): boolean {
    return !!r.kind && !!kindMeta(r.kind).checkOnly;
  }

  editable(r: ImportRow): boolean {
    return r.state !== 'detecting' && r.state !== 'importing' && r.state !== 'done';
  }

  /** a choice is missing before the file can be checked: what it is, the security, the name of a new account */
  toChoose(r: ImportRow): boolean {
    return (!r.kind && !r.unsupported) || (r.kind === 'PRICES' && !r.isin)
      || (r.account?.mode === 'new' && !r.account.newName.trim());
  }

  /** the row waits for the user: an accent and the tag "Your turn" */
  yourTurn(r: ImportRow): boolean {
    return this.editable(r) && r.state !== 'failed' && !r.unsupported && (this.toChoose(r) || this.toCheck(r));
  }

  /** the tick only for a row ready to import (or imported); a kind recognised but not ready: a neutral icon */
  kindIcon(r: ImportRow): IconName {
    if (r.unsupported) {
      return 'info';
    }
    if (!r.kind || !r.kindConfirmed) {
      return 'warn';
    }
    return r.state === 'done' || this.eligible(r) ? 'ok' : 'file';
  }

  /** why the import of the row waits for the user, next to its button; '' when it does not */
  blocked(r: ImportRow): MessageKey | '' {
    if (!r.kind) {
      return '';
    }
    if (!r.kindConfirmed) {
      return 'import.hint.kind';
    }
    if (r.kind === 'PRICES' && !r.isin) {
      return 'import.hint.isin';
    }
    if (r.account?.mode === 'new' && !r.account.newName.trim()) {
      return 'import.wait.name';
    }
    if (r.account && !r.account.confirmed) {
      return 'import.hint.account';
    }
    return '';
  }

  /** the page of an account: by the id /detect gave; one it did not name (made by an import): the list of accounts */
  pageLink(account: string): string[] {
    const id = this.accountIds()[account.toLowerCase()];
    return id ? ['/accounts', id] : ['/accounts'];
  }

  /** a guess the server was not sure of: a yes first */
  toCheck(r: ImportRow): boolean {
    return !!r.kind && (!r.kindConfirmed || (!!r.account && !r.account.confirmed));
  }

  /** ready to be imported with the others: checked, nothing to confirm, something new */
  eligible(r: ImportRow): boolean {
    return r.state === 'ready' && !!r.kind && !this.isCheckOnly(r) && !this.toCheck(r) && !this.toChoose(r)
      && outlookOf(r.kind, r.result).something;
  }

  // the files

  dragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  dropped(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    this.add(Array.from(event.dataTransfer?.files ?? []));
  }

  picked(input: HTMLInputElement): void {
    const list = input.files;
    const files = list ? Array.from({length: list.length}, (_, i) => list.item(i) ?? list[i]).filter(f => !!f) : [];
    input.value = '';
    this.add(files);
  }

  /** the files asked to the server (a few requests if they are many), then each one checked */
  add(files: File[]): void {
    if (!files.length) {
      return;
    }
    this.message.set('');
    this.confirmClear.set(false);
    for (const chunk of chunks(files)) {
      const waiting = chunk.map(f => this.row(f, null, 'detecting'));
      this.rows.update(list => [...list, ...waiting]);
      const ids = new Set(waiting.map(r => r.id));
      this.service.detect(chunk).subscribe({
        next: found => {
          this.keepIds(found);
          const built = chunk.map((f, i) => this.build(f, found.find(d => d.file === f.name) ?? found[i] ?? null));
          this.replace(ids, built);
        },
        error: (err: unknown) => {
          const text = apiErrorText(this.i18n, err);
          this.replace(ids, chunk.map(f => ({...this.build(f, null), state: 'failed' as RowState, error: text})));
        }
      });
    }
  }

  /** the files of a mail, like files dropped; a file of a mail already in the list (not imported yet) is not added again */
  addFromMail(items: MailFileOpened[]): void {
    const there = new Set([...this.origins.entries()]
      .filter(([f]) => this.rows().some(r => r.state !== 'done' && r.files.includes(f)))
      .map(([, o]) => `${o.mailId}/${o.fileId}`));
    const fresh = items.filter(i => !there.has(`${i.origin.mailId}/${i.origin.fileId}`));
    fresh.forEach(i => this.origins.set(i.file, i.origin));
    this.add(fresh.map(i => i.file));
  }

  /** a row with files that came by e-mail */
  fromMail(r: ImportRow): boolean {
    return r.files.some(f => this.origins.has(f));
  }

  remove(r: ImportRow): void {
    this.calls.get(r.id)?.unsubscribe();
    this.calls.delete(r.id);
    this.rows.update(list => list.filter(x => x.id !== r.id));
  }

  clear(): void {
    this.calls.forEach(s => s.unsubscribe());
    this.calls.clear();
    this.rows.set([]);
    this.confirmClear.set(false);
    this.message.set(this.i18n.t('import.cleared'));
  }

  // the choices

  /** another choice at the top: every file not imported yet is taken again with it, and checked again */
  setMode(value: string): void {
    const mode = modeOf(value);
    this.mode.set(mode);
    if (mode === 'PRICES') {
      this.loadInstruments();
    }
    const keep = this.rows().filter(r => !this.editable(r));
    const again = this.rows().filter(r => this.editable(r));
    again.forEach(r => this.calls.get(r.id)?.unsubscribe());
    const rebuilt = again.flatMap(r => r.files.map((f, i) => this.build(f, r.detected[i] ?? null, r.isin)));
    this.rows.set(this.group([...keep, ...rebuilt]));
    this.checkAll();
    if (again.length) {
      this.message.set(mode === 'AUTO' ? this.i18n.t('import.mode.changed.auto')
        : this.i18n.t('import.mode.changed', {kind: this.i18n.t(modeLabel(mode))}));
    }
  }

  setKind(r: ImportRow, value: string): void {
    if (!isKind(value)) {
      return;
    }
    const d = r.detected[0] ?? null;
    r.kind = value;
    if (!r.kindOptions.includes(value)) {
      r.kindOptions = [value, ...r.kindOptions];
    }
    r.kindConfirmed = true;
    r.kindByUser = true;
    r.account = this.accountFor(value, d);
    if (value === 'PRICES') {
      r.isin ||= this.isin;
      this.loadInstruments();
    }
    this.changed(r);
  }

  confirmKind(r: ImportRow): void {
    r.kindConfirmed = true;
    this.touch();
  }

  setAccount(r: ImportRow, value: string): void {
    const a = r.account;
    if (!a) {
      return;
    }
    if (value === NEW_ACCOUNT) {
      a.mode = 'new';
      a.newName ||= (r.kind && kindMeta(r.kind).newName) || '';
    } else {
      a.mode = 'existing';
      a.name = value;
      a.editing = false;
    }
    a.confirmed = true;
    this.changed(r);
  }

  confirmAccount(r: ImportRow): void {
    if (r.account) {
      r.account.confirmed = true;
      this.touch();
    }
  }

  editAccount(r: ImportRow): void {
    if (r.account) {
      r.account.editing = true;
      this.touch();
    }
  }

  setNewName(r: ImportRow, value: string): void {
    if (r.account) {
      r.account.newName = value.trim();
      this.changed(r);
    }
  }

  setIsin(r: ImportRow, isin: string): void {
    r.isin = isin;
    this.changed(r);
  }

  /**
   * Another section of a Revolut statement (a pocket like "Bills (EUR)"): the account follows it when one of the
   * accounts is named after it ("Revolut Bills"), else the best one the server found; the user says yes again.
   */
  setProduct(r: ImportRow, product: string): void {
    r.product = product;
    const a = r.account;
    if (a && a.mode !== 'fixed') {
      const named = accountForProduct(product, a.candidates.length ? a.candidates : this.accounts());
      const name = named ?? a.candidates[0] ?? a.name;
      if (name && (a.mode !== 'existing' || a.name !== name)) {
        a.mode = 'existing';
        a.name = name;
        a.confirmed = false;
        a.editing = false;
      }
    }
    this.check(r);
  }

  // the checks and the imports

  /** the dry run of a row: what would happen, nothing written */
  check(r: ImportRow): void {
    this.calls.get(r.id)?.unsubscribe();
    r.result = null;
    r.error = '';
    if (!r.kind || this.toChoose(r)) {
      r.state = 'waiting';
      this.touch();
      return;
    }
    if (r.files.length > DETECT_MAX_FILES || r.files.reduce((n, f) => n + f.size, 0) > REQUEST_MAX_BYTES) {
      r.state = 'failed';
      r.error = this.i18n.t('import.error.tooBig');
      this.touch();
      return;
    }
    r.state = 'checking';
    this.touch();
    this.calls.set(r.id, this.service.run(this.request(r), true).subscribe({
      next: result => {
        r.result = result;
        r.state = 'ready';
        if (r.kind === 'REVOLUT' || r.kind === 'REVOLUT_SAVINGS') {
          r.product = (result as MergeResult).product ?? r.product;
        }
        this.touch();
      },
      error: (err: unknown) => {
        r.state = 'failed';
        r.error = this.errorText(r, err);
        this.touch();
      }
    }));
  }

  importOne(r: ImportRow): void {
    if (!this.eligible(r) || this.importing()) {
      return;
    }
    this.importing.set(true);
    this.write(r).then(() => {
      this.importing.set(false);
      this.imported.emit();
    });
  }

  /** every row ready, one after the other (a new account made by one is there for the next) */
  async importAll(): Promise<void> {
    if (this.busy()) {
      return;
    }
    const list = this.readyRows();
    if (!list.length) {
      return;
    }
    this.importing.set(true);
    this.message.set('');
    for (const r of list) {
      if (this.eligible(r)) {
        await this.write(r);
      }
    }
    this.importing.set(false);
    this.message.set(this.i18n.t('import.imported.all'));
    this.imported.emit();
  }

  /** after an import: the checks of the balance it made (Revolut, Hype, Intesa) */
  balanceChecks(r: ImportRow): { ok: boolean; text: string }[] {
    return mergesOf(r.kind!, r.written).filter(m => m.balanceDays).map(m => m.balanceMismatches
      ? {ok: false, text: this.i18n.t('merge.balance.bad', {days: m.balanceDays!, bad: m.balanceMismatches,
          day: this.i18n.date(m.firstMismatch!.day), statement: this.i18n.money(m.firstMismatch!.statement, 'EUR'),
          account: this.i18n.money(m.firstMismatch!.account, 'EUR')})}
      : {ok: true, text: this.i18n.t('merge.balance.ok', {days: m.balanceDays!})});
  }

  /** after an import: the accounts with rows not added, to look at in their movements */
  lookAfter(r: ImportRow): MergeResult[] {
    return mergesOf(r.kind!, r.written).filter(m => m.ambiguous > 0);
  }

  private write(r: ImportRow): Promise<void> {
    return new Promise(resolve => {
      this.calls.get(r.id)?.unsubscribe();
      r.state = 'importing';
      r.error = '';
      this.touch();
      const madeNew = r.account?.mode === 'new' ? r.account.newName : null;
      this.calls.set(r.id, this.service.run(this.request(r), false).subscribe({
        next: written => {
          r.written = written;
          r.state = 'done';
          const {added, look} = addedOf(r.kind!, written, r.result);
          r.done = doneText(this.i18n, added, look);
          this.mailDone(r, added);
          if (madeNew) {
            this.accountMade(r, madeNew);
          }
          this.touch();
          resolve();
        },
        error: (err: unknown) => {
          r.state = 'failed';
          r.error = this.errorText(r, err);
          this.touch();
          resolve();
        }
      }));
    });
  }

  /** the files of the row that came by e-mail are written: the server is told (the count on the first of them) */
  private mailDone(r: ImportRow, added: number): void {
    let first = true;
    for (const f of r.files) {
      const origin = this.origins.get(f);
      if (origin) {
        this.mailFileDone.emit({origin, added: first ? added : null});
        this.origins.delete(f);
        first = false;
      }
    }
  }

  /** a new account was made: the other rows that wanted one with that name now go into it, checked again */
  private accountMade(done: ImportRow, name: string): void {
    for (const r of this.rows()) {
      if (r !== done && this.editable(r) && r.account?.mode === 'new' && r.account.newName.toLowerCase() === name.toLowerCase()) {
        r.account.mode = 'existing';
        r.account.name = name;
        this.check(r);
      }
    }
  }

  private request(r: ImportRow): ImportRequest {
    const a = r.account;
    return {
      kind: r.kind!,
      files: r.files,
      target: {account: a?.mode === 'existing' ? a.name : null, newAccount: a?.mode === 'new' ? a.newName : null},
      product: r.product || undefined,
      isin: r.isin || undefined
    };
  }

  /** the page ids /detect gave with the accounts, for the links to their movements */
  private keepIds(found: DetectedFile[]): void {
    const ids = {...this.accountIds()};
    for (const a of found.map(d => d.account)) {
      if (a?.name && a.id) {
        ids[a.name.toLowerCase()] = a.id;
      }
      a?.candidates.forEach((name, i) => {
        const id = a.candidateIds?.[i];
        if (id) {
          ids[name.toLowerCase()] = id;
        }
      });
    }
    this.accountIds.set(ids);
  }

  private errorText(r: ImportRow, err: unknown): string {
    const kind = r.kind!;
    const code = apiErrorCode(err);
    // the server could not read a file it recognised itself: no bank was chosen, so not "check the bank chosen"
    if (code === 'FILE_UNREADABLE' && !r.kindByUser) {
      return this.i18n.t('import.error.unreadable');
    }
    const own = kind === 'INTESA_PDF' ? ['intesa.error.', 'merge.error.']
      : kind === 'REVOLUT_CRYPTO' || kind === 'BINANCE' ? ['crypto.error.']
        : kindMeta(kind).account === 'choose' ? ['merge.error.'] : [];
    for (const prefix of own) {
      const key = prefix + code;
      if (code && this.i18n.has(key)) {
        return this.i18n.t(key);
      }
    }
    return apiErrorText(this.i18n, err);
  }

  // the rows

  private row(file: File, detected: DetectedFile | null, state: RowState): ImportRow {
    return {id: this.nextId++, files: [file], detected: [detected], kind: null, kindOptions: [], kindConfirmed: false,
      kindByUser: false, unsupported: '', account: null, isin: '', product: '', state, result: null, written: null,
      error: '', done: ''};
  }

  /**
   * A file as the server found it, with the choice at the top: a kind forced (the user's), or the server's guess. A
   * kind of the server this page does not know is kept apart and never imported.
   */
  private build(file: File, d: DetectedFile | null, isin = ''): ImportRow {
    const r = this.row(file, d, 'waiting');
    const forced = kindsOf(this.mode());
    if (forced.length) {
      const match = [d?.kind, ...(d?.others ?? [])].filter(isKind).find(k => forced.includes(k));
      r.kind = match ?? forced[0];
      r.kindOptions = forced;
      r.kindByUser = true;
      // both Hype files go to one endpoint, which tells them apart; the two exchanges do not
      r.kindConfirmed = !!match || forced.length === 1 || this.mode() === 'HYPE';
    } else if (d?.kind && !isKind(d.kind)) {
      r.unsupported = d.kind;
    } else if (isKind(d?.kind)) {
      const kind = d.kind;
      r.kind = kind;
      r.kindOptions = [kind, ...d.others.filter(isKind).filter(k => k !== kind)];
      r.kindConfirmed = d.sure || d.reason === 'SEVERAL_ACCOUNTS' || d.reason === 'NO_ACCOUNT' || kind === 'PRICES';
    }
    r.account = r.kind ? this.accountFor(r.kind, d) : null;
    if (r.kind === 'PRICES') {
      r.isin = isin || this.isin;
      this.loadInstruments();
    }
    return r;
  }

  /** where a file of this kind goes: what the server said, if it said it for this kind; else a guess by the names */
  private accountFor(kind: ImportKind, d: DetectedFile | null): AccountPick | null {
    const meta = kindMeta(kind);
    if (meta.account === 'none') {
      return null;
    }
    const same = isKind(d?.kind) && (d.kind === kind || (!!meta.family && kindMeta(d.kind).family === meta.family));
    const a = same ? d!.account : null;
    const pick: AccountPick = {mode: 'existing', name: '', newName: '', candidates: [], confirmed: true, editing: false};
    if (meta.account === 'fixed') {
      return {...pick, mode: 'fixed', name: a?.name ?? ''};
    }
    if (a) {
      if (a.name) {
        return {...pick, name: a.name, candidates: a.candidates, confirmed: d!.reason !== 'SEVERAL_ACCOUNTS'};
      }
      return {...pick, mode: 'new', newName: a.suggestedNew ?? meta.newName ?? ''};
    }
    const words = meta.words ?? [];
    const fitting = this.accounts().filter(n => words.some(w => n.toLowerCase().includes(w))
      && !(kind === 'REVOLUT' && SAVINGS.test(n)) && !(kind === 'INTESA_PDF' && SALVADANAIO_NAME.test(n)));
    if (!fitting.length) {
      return {...pick, mode: 'new', newName: meta.newName ?? ''};
    }
    return {...pick, name: fitting[0], candidates: fitting, confirmed: fitting.length === 1};
  }

  /** the files one request takes together (Hype, Intesa PDFs, payslips) into one row, by kind family and account */
  private group(rows: ImportRow[]): ImportRow[] {
    const out: ImportRow[] = [];
    for (const r of rows) {
      const family = r.kind ? kindMeta(r.kind).family : undefined;
      const into = family && this.editable(r)
        ? out.find(o => this.editable(o) && o.kind && kindMeta(o.kind).family === family && groupKey(o) === groupKey(r))
        : undefined;
      if (!into) {
        out.push(r);
        continue;
      }
      this.calls.get(r.id)?.unsubscribe();
      into.files = [...into.files, ...r.files];
      into.detected = [...into.detected, ...r.detected];
      into.kindConfirmed &&= r.kindConfirmed;
      if (into.account && r.account) {
        into.account.confirmed &&= r.account.confirmed;
        into.account.candidates = [...new Set([...into.account.candidates, ...r.account.candidates])];
      }
      into.state = 'waiting';
    }
    return out;
  }

  /** the rows read by the server take the place of their "Recognising..." ones, grouped, then checked */
  private replace(ids: Set<number>, built: ImportRow[]): void {
    const list = this.rows();
    const at = list.findIndex(r => ids.has(r.id));
    const rest = list.filter(r => !ids.has(r.id));
    rest.splice(at < 0 ? rest.length : at, 0, ...built);
    this.rows.set(this.group(rest));
    this.checkAll();
  }

  /** a choice changed on a row: grouped again (it may now go with others), then checked */
  private changed(r: ImportRow): void {
    this.rows.set(this.group(this.rows()));
    const now = this.rows().find(x => x === r) ?? this.rows().find(x => x.files.includes(r.files[0]));
    if (now) {
      this.check(now);
    }
  }

  private checkAll(): void {
    for (const r of this.rows()) {
      if (r.state === 'waiting') {
        this.check(r);
      }
    }
  }

  /** the rows are changed in place: a new list, so the page sees it */
  private touch(): void {
    this.rows.update(list => [...list]);
  }

  private loadInstruments(): void {
    if (this.instrumentsAsked) {
      return;
    }
    this.instrumentsAsked = true;
    this.http.get<InstrumentsAnswer>('/api/instruments').pipe(timeout(CALL_TIMEOUT_MS)).subscribe({
      next: a => this.instruments.set(a.instruments),
      error: () => {
        this.instrumentsAsked = false;
        this.instruments.set([]);
      }
    });
  }
}

/** rows that go in one request: the same family, the same account */
function groupKey(r: ImportRow): string {
  const family = r.kind ? kindMeta(r.kind).family ?? r.kind : '';
  const a = r.account;
  return `${family}|${!a ? '' : a.mode === 'new' ? 'new:' + a.newName.trim().toLowerCase() : a.name}`;
}

/** the files in requests the server takes: at most 60 and about 19 MB each */
function chunks(files: File[]): File[][] {
  const out: File[][] = [];
  let current: File[] = [];
  let bytes = 0;
  for (const f of files) {
    if (current.length && (current.length >= DETECT_MAX_FILES || bytes + f.size > REQUEST_MAX_BYTES)) {
      out.push(current);
      current = [];
      bytes = 0;
    }
    current.push(f);
    bytes += f.size;
  }
  if (current.length) {
    out.push(current);
  }
  return out;
}

/** words of a Revolut section that say nothing about the pocket ("Personal Account (EUR)" names the main account) */
const GENERIC_PRODUCT_WORDS = new Set(['personal', 'account', 'current', 'eur', 'pocket']);

/**
 * The account named after a section of a Revolut statement: "Bills (EUR)" -> "Revolut Bills", "Personal Account (NOK)"
 * -> "Revolut NOK"; null when none or more than one is named after it.
 */
export function accountForProduct(product: string, accounts: readonly string[]): string | null {
  const words = product.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !GENERIC_PRODUCT_WORDS.has(w));
  if (!words.length) {
    return null;
  }
  const named = accounts.filter(n => {
    const name = n.toLowerCase().split(/[^a-z0-9]+/);
    return words.some(w => name.includes(w));
  });
  return named.length === 1 ? named[0] : null;
}
