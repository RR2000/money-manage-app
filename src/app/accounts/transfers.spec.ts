import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {Movement} from './accounts.service';
import {MovementsComponent} from './movements.component';
import {TransfersComponent} from './transfers.component';
import {TransfersOverview} from './transfers.service';

// made-up data only
function movement(id: number, description: string, amount: number, extra: Partial<Movement> = {}): Movement {
  return {id, datetime: '2026-11-20T10:00:00', description, amount, currency: 'EUR', source: 'BANK', balance: null,
    accountId: 'a1b2c3d4e5f6', account: 'Conto', categoryId: null, category: null, categorySource: null,
    internalTransfer: false, derivedKind: null, transferKind: null, transferReason: null, transferByHand: false, ...extra};
}

function overview(extra: Partial<TransfersOverview> = {}): TransfersOverview {
  return {own: 12, investment: 3, byHand: 1, byReason: {PAIR: 4, SAVINGS: 8, BROKER: 3}, ownNames: ['mario esempio'],
    rules: [{id: 5, pattern: 'satispay', match: 'TEXT', kind: 'NONE'}], ...extra};
}

describe('Transfers', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const buttons = (el: HTMLElement, label: string) =>
    Array.from(el.querySelectorAll('button')).filter(b => text(b) === label);

  it('a transfer is marked on its row; the filter asks for them; a choice by hand changes the row', () => {
    const fixture = TestBed.createComponent(MovementsComponent);
    fixture.componentRef.setInput('accountId', 'a1b2c3d4e5f6');
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    http.expectOne('/api/money-accounts/a1b2c3d4e5f6/movements').flush({items: [
      movement(3, 'Mario Esempio To Stichting Degiro', -1000,
        {internalTransfer: true, transferKind: 'INVESTMENT', transferReason: 'BROKER'}),
      movement(2, 'To Instant Access Savings', -400, {internalTransfer: true, transferKind: 'OWN', transferReason: 'SAVINGS'}),
      movement(1, 'Cena To Mario Esempio', -25, {internalTransfer: true, transferKind: 'OWN', transferReason: 'PAIR'})],
      hasMore: false});
    fixture.detectChanges();
    const rows = Array.from(el.querySelectorAll('.row'));
    expect(text(rows[0].querySelector('.xfer'))).toContain('investment');
    expect(text(rows[1].querySelector('.xfer'))).toContain('transfer');
    expect(rows[0].querySelector('.cat')).toBeNull();

    buttons(el, 'Only transfers')[0].click();
    const only = http.expectOne('/api/money-accounts/a1b2c3d4e5f6/movements');
    expect(only.request.body.transfers).toBe('ONLY');
    only.flush({items: [movement(1, 'Cena To Mario Esempio', -25,
      {internalTransfer: true, transferKind: 'OWN', transferReason: 'PAIR'})], hasMore: false});
    fixture.detectChanges();

    // the dinner was not a transfer: it leaves the list of the transfers
    (el.querySelector('.row .xfer') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(text(el.querySelector('.choose'))).toContain('Is this money moved between your own accounts');
    buttons(el, 'Not a transfer')[0].click();
    const put = http.expectOne('/api/movements/1/transfer');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({kind: 'NONE'});
    put.flush({id: 1, internalTransfer: false, transferKind: null, transferReason: 'MANUAL', transferByHand: true});
    fixture.detectChanges();
    expect(el.querySelectorAll('.row').length).toBe(0);
    expect(text(el.querySelector('[role=status]'))).toBe('Saved: not a transfer.');
  });

  it('the section: counts, the names recognised, the rules; a rule added; a refused one says why', () => {
    const fixture = TestBed.createComponent(TransfersComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    http.expectOne('/api/transfers').flush(overview());
    fixture.detectChanges();
    expect(text(el)).toContain('12 between your accounts, 3 to or from investments · 1 chosen by you');
    expect(text(el)).toContain('Recognised as you: mario esempio');
    expect(text(el.querySelector('.rules li .p'))).toBe('"satispay"');
    expect(text(el.querySelector('.rules li .k'))).toBe('The description has → Not a transfer');

    const section = fixture.componentInstance;
    section.pattern = 'Stichting Degiro';
    section.match = 'NAME';
    section.kind = 'INVESTMENT';
    section.add();
    const add = http.expectOne('/api/transfers/rules');
    expect(add.request.body).toEqual({pattern: 'Stichting Degiro', match: 'NAME', kind: 'INVESTMENT', validFrom: null});
    add.flush(overview({rules: [...overview().rules, {id: 6, pattern: 'stichting degiro', match: 'NAME', kind: 'INVESTMENT'}]}));
    fixture.detectChanges();
    expect(el.querySelectorAll('.rules li').length).toBe(2);
    expect(text(el.querySelector('[role=status]'))).toBe('Rule "Stichting Degiro" added; transfers found again.');

    section.pattern = 'satispay';
    section.match = 'TEXT';
    section.add();
    http.expectOne('/api/transfers/rules').flush({code: 'TRANSFER_RULE_EXISTS', message: 'TRANSFER_RULE_EXISTS'},
      {status: 409, statusText: 'Conflict'});
    fixture.detectChanges();
    expect(text(el.querySelector('[role=alert]'))).toBe('There is already a rule for this.');
  });
});
