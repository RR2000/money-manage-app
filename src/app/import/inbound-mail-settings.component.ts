import {Component, inject, OnInit, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {apiErrorText} from '../i18n/api-errors';
import {IconComponent} from '../ui/icon.component';
import {ImportMailService} from './import-mail.service';

/**
 * The card "Import by e-mail" of the settings: the import address, who may send files to it (one address per line),
 * the language of the replies and the "done" mail. Not drawn when the feature is off for the account (404).
 */
@Component({
  selector: 'app-inbound-mail-settings',
  imports: [FormsModule, TPipe, IconComponent],
  template: `
    @if (state() === 'ready') {
      <section class="card" aria-labelledby="settings-mail">
        <h2 id="settings-mail">{{ 'import.mail.settings.title' | t }}</h2>
        <p class="hint">{{ 'import.mail.settings.text' | t: {address: address()} }}</p>
        <form class="form" novalidate (ngSubmit)="save()">
          <div class="field">
            <label for="settings-mail-senders">{{ 'import.mail.settings.senders' | t }}</label>
            <p class="hint" id="settings-mail-senders-hint">{{ 'import.mail.settings.senders.hint' | t }}</p>
            <textarea id="settings-mail-senders" name="senders" rows="3" autocomplete="off" spellcheck="false"
                      [(ngModel)]="senders" aria-describedby="settings-mail-senders-hint"
                      [attr.aria-invalid]="!!message()?.error"></textarea>
          </div>
          <div class="field">
            <label for="settings-mail-language">{{ 'import.mail.settings.language' | t }}</label>
            <select id="settings-mail-language" name="language" [(ngModel)]="language">
              <option value="it">Italiano</option>
              <option value="en">English</option>
            </select>
          </div>
          <label class="check"><input type="checkbox" name="doneMail" [(ngModel)]="doneMail">
            <span>{{ 'import.mail.settings.done' | t }}</span></label>
          <div class="buttons">
            <button type="submit" class="btn primary" [disabled]="busy()">{{ (busy() ? 'common.wait' : 'common.save') | t }}</button>
          </div>
          <div aria-live="polite">
            @if (message(); as m) {
              <p class="line" [class.ok]="!m.error" [class.bad]="m.error" [attr.role]="m.error ? 'alert' : 'status'">
                <app-icon [name]="m.error ? 'error' : 'ok'"/><span>{{ m.text }}</span></p>
            }
          </div>
        </form>
      </section>
    }`,
  styles: [`
    .hint { margin: 0; color: var(--muted); font-size: .9rem; overflow-wrap: anywhere; }
    .form { display: grid; gap: 12px; max-width: 36rem; }
    .field { display: grid; gap: 4px; min-width: 0; }
    label { font-size: .84rem; font-weight: 600; overflow-wrap: anywhere; }
    textarea, select { width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; font-size: 1rem; border-radius: 8px; }
    textarea { resize: vertical; font-family: inherit; }
    textarea[aria-invalid="true"] { border-color: var(--bad); border-width: 2px; }
    .check { display: flex; gap: 8px; align-items: center; min-height: 44px; font-weight: 400; font-size: .95rem; }
    .check input { width: 20px; height: 20px; flex: none; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
    .btn { min-height: 44px; }
    .line { display: flex; gap: 6px; align-items: center; margin: 0; font-weight: 600; --icon-size: 16px;
      overflow-wrap: anywhere; }
    .line.ok { color: var(--good); }
    .line.bad { color: var(--bad); }
  `]
})
export class InboundMailSettingsComponent implements OnInit {
  private i18n = inject(I18nService);
  private service = inject(ImportMailService);

  /** loading and off draw nothing (off: 404, the feature is not there for this account) */
  readonly state = signal<'loading' | 'ready' | 'off'>('loading');
  readonly address = signal('');
  readonly busy = signal(false);
  readonly message = signal<{ text: string; error: boolean } | null>(null);
  senders = '';
  language: 'it' | 'en' = 'it';
  doneMail = true;

  ngOnInit(): void {
    this.service.settings().subscribe({
      next: s => {
        this.address.set(s.address);
        this.senders = s.senders.join('\n');
        this.language = s.language;
        this.doneMail = s.doneMail;
        this.state.set('ready');
      },
      // off, or not readable now: the rest of the settings is there all the same
      error: () => this.state.set('off')
    });
  }

  save(): void {
    this.busy.set(true);
    this.message.set(null);
    const senders = this.senders.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
    this.service.saveSettings({senders, language: this.language, doneMail: this.doneMail}).subscribe({
      next: s => {
        this.senders = s.senders.join('\n');
        this.busy.set(false);
        this.message.set({text: this.i18n.t('import.mail.settings.saved'), error: false});
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.message.set({text: apiErrorText(this.i18n, err), error: true});
      }
    });
  }
}
