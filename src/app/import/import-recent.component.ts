import {ChangeDetectionStrategy, Component, computed, inject, OnInit, signal} from '@angular/core';
import {I18nService} from '../i18n/i18n.service';
import {TPipe} from '../i18n/t.pipe';
import {LoadState, LoadStateComponent} from '../ui/load-state.component';
import {IconComponent} from '../ui/icon.component';
import {isKind, kindLabel} from './import-kinds';
import {RecentImport} from './import-types';
import {ImportService} from './import.service';
import {doneText} from './import-outlook';

/** the lines shown first; one more is asked, to know whether "Show all" has more to show */
const FEW = 3;
const ALL = 100;

/**
 * The card "Recent imports": the latest real imports (dry runs are not recorded), newest first, with what each one
 * added. There is no undo: the backend has none.
 */
@Component({
  selector: 'app-import-recent',
  imports: [TPipe, LoadStateComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card" aria-labelledby="import-recent">
      <div class="card-head">
        <h2 id="import-recent">{{ 'import.recent.title' | t }}</h2>
        @if (state() === 'ready' && !all() && items().length > few) {
          <button type="button" class="btn" (click)="showAll()">{{ 'import.recent.all' | t }}</button>
        }
      </div>
      @if (state() === 'ready') {
        <ul class="list">
          @for (i of shown(); track i.id) {
            <li>
              <span class="files">{{ i.fileNames.join(', ') || ('import.recent.files' | t: {count: i.files}) }}@if (i.account) {<span aria-hidden="true"> &rarr; </span><span class="sr-only"> {{ 'import.recent.into' | t }} </span>{{ i.account }}}</span>
              <span class="meta">{{ kind(i.kind) }}</span>
              <span class="line"><span class="when">{{ i18n.dateTime(i.at) }}</span><span aria-hidden="true" class="dot">·</span>
                <span class="result" [class.bad]="!i.ok"><app-icon [name]="i.ok ? 'ok' : 'error'"/><span>{{ result(i) }}</span></span></span>
            </li>
          }
        </ul>
      } @else {
        <app-load-state [state]="state()" [emptyText]="'import.recent.empty' | t" (retry)="load()"/>
      }
    </section>`,
  styles: [`
    .list { list-style: none; margin: 0; padding: 0; }
    .list li { display: grid; gap: 2px; padding: 10px 0; border-bottom: 1px solid var(--line); min-width: 0; }
    .list li:last-child { border-bottom: 0; }
    .when, .meta, .dot { color: var(--muted); font-size: .84rem; }
    .files { font-weight: 600; overflow-wrap: anywhere; }
    .meta { overflow-wrap: anywhere; }
    .line { display: flex; flex-wrap: wrap; gap: 2px 8px; align-items: center; min-width: 0; }
    .result { display: inline-flex; gap: 6px; align-items: center; color: var(--good); font-weight: 600;
      font-size: .9rem; --icon-size: 16px; }
    .result.bad { color: var(--bad); }
  `]
})
export class ImportRecentComponent implements OnInit {
  readonly i18n = inject(I18nService);
  private service = inject(ImportService);
  readonly few = FEW;
  readonly items = signal<RecentImport[]>([]);
  readonly state = signal<LoadState>('loading');
  readonly all = signal(false);
  /** the lines shown: a few, or all once asked */
  readonly shown = computed(() => this.all() ? this.items() : this.items().slice(0, FEW));

  ngOnInit(): void {
    this.load();
  }

  /** read again: after an import, and on "Show all" */
  load(): void {
    if (!this.items().length) {
      this.state.set('loading');
    }
    this.service.recent(this.all() ? ALL : FEW + 1).subscribe({
      next: list => {
        this.items.set(list);
        this.state.set(list.length ? 'ready' : 'empty');
      },
      error: () => this.state.set('error')
    });
  }

  showAll(): void {
    this.all.set(true);
    this.load();
  }

  kind(kind: string): string {
    return isKind(kind) ? this.i18n.t(kindLabel(kind)) : kind;
  }

  /** "94 added", "12 added, 2 to look at", "Failed" */
  result(i: RecentImport): string {
    if (!i.ok) {
      return this.i18n.t('import.failed');
    }
    return doneText(this.i18n, i.added ?? 0, i.ambiguous ?? 0);
  }
}
