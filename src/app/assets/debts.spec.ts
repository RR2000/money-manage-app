import {AssetDraft, emptyDraft, requestOf, validate} from './assets.service';

// made-up data only
describe('Instalment loans and credits that follow them', () => {
  const today = '2026-12-02';

  it('a plan is all or none; with it the balance is not needed and is sent with the plan', () => {
    const d: AssetDraft = {...emptyDraft(), name: 'Prestito', monthlyPayment: 377.42, annualRate: 5, principal: 20000,
      firstPayment: '2026-03-15', payments: null};
    expect(validate('debt', d, today).principal).toBe('assets.error.plan');
    d.payments = 60;
    expect(validate('debt', d, today)).toEqual({});
    expect(requestOf('debt', d)).toEqual({name: 'Prestito', currency: 'EUR', balance: null, annualRate: 5,
      monthlyPayment: 377.42, endDate: null, principal: 20000, firstPayment: '2026-03-15', payments: 60, disbursedOn: null});
    d.payments = 0;
    expect(validate('debt', d, today).payments).toBe('assets.error.payments');
    // without a plan the balance is needed again
    const plain = {...emptyDraft(), name: 'Debito'};
    expect(validate('debt', plain, today).balance).toBeTruthy();
  });

  it('a credit that follows a debt needs no value and sends only the debt', () => {
    const d: AssetDraft = {...emptyDraft(), name: 'Credito', kind: 'RECEIVABLE', followsDebtId: 3};
    expect(validate('other', d, today)).toEqual({});
    expect(requestOf('other', d)).toEqual({name: 'Credito', currency: 'EUR', kind: 'RECEIVABLE', followsDebtId: 3});
    expect(validate('other', {...d, kind: 'GOLD'}, today).followsDebtId).toBe('assets.error.follows');
  });
});
