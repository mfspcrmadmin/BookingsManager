const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

function harness() {
  const state = { currentUserId: 'laura', currentUserRelationshipUserId: 'other', paymentAccountsLoaded: true };
  const elements = { cardPurchasePaymentAccount: {}, cardPurchaseAccountStatus: {} };
  const context = vm.createContext({ state, elements, MODULES: { paymentAccounts: 'Payment_Accounts' },
    normalizeComparableText: value => String(value || '').trim().toLowerCase(), escapeHtml: value => value,
    window: { setTimeout, clearTimeout } });
  vm.runInContext(fs.readFileSync(require.resolve('../app/js/dialogs-controller.js'), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''), context);
  return { context, state, elements };
}

test('only own Card accounts are offered, including cards assigned to other users', () => {
  const { context } = harness();
  const rows = [
    { id: 'new', Name: 'Laura card', Owner_Type: 'Own', Method_Type: 'Card', Card_Holder: { id: 'laura' } },
    { id: 'other', Owner_Type: 'Own', Method_Type: 'Card' },
    { id: 'bank', Owner_Type: 'Own', Method_Type: 'Bank Transfer' },
    { id: 'supplier', Owner_Type: 'Supplier', Method_Type: 'Card' },
    { id: 'trash', Owner_Type: 'Own', Method_Type: 'Card', Record_Status__s: 'Trash' }
  ];
  assert.deepEqual(Array.from(context.buildPaymentAccountOptions(rows), row => row.value).sort(), ['new', 'other']);
});

test('defaults to the signed-in card holder ID and leaves unassigned users blank', () => {
  const { context, state } = harness();
  const options = [{ value: 'wrong', cardHolderId: 'other', cardHolderName: 'Laura' }, { value: 'right', cardHolderId: 'laura' }];
  assert.equal(context.resolveDefaultPaymentAccountValue(options), 'right');
  state.currentUserId = 'unassigned';
  state.currentUserName = 'Laura';
  assert.equal(context.resolveDefaultPaymentAccountValue(options), '');
});

test('opening refreshes cached accounts and selects a newly added assigned card', async () => {
  const { context, state, elements } = harness();
  let calls = 0;
  context.crmSearchRecord = async (_, criteria, page) => {
    calls++;
    assert.equal(criteria, '(Owner_Type:equals:Own)and(Method_Type:equals:Card)');
    return [{ id: 'new', Name: 'New card', Owner_Type: 'Own', Method_Type: 'Card', Card_Holder: { id: 'laura' } }];
  };
  await context.hydrateCardPurchaseAccounts();
  assert.equal(calls, 1);
  assert.match(elements.cardPurchasePaymentAccount.innerHTML, /value="new" selected/);
  assert.equal(elements.cardPurchasePaymentAccount.disabled, false);
  assert.equal(state.paymentAccountsError, '');
  await context.hydrateCardPurchaseAccounts();
  assert.equal(calls, 2);
});

test('paginates the filtered cards rather than scanning a limited prefix of all payment accounts', async () => {
  const { context } = harness();
  const pages = [];
  context.crmGetAllRecords = () => { throw new Error('Must not scan all payment accounts'); };
  context.crmSearchRecord = async (_, criteria, page, perPage) => {
    pages.push(page);
    assert.equal(criteria, '(Owner_Type:equals:Own)and(Method_Type:equals:Card)');
    return page === 1 ? Array.from({ length: perPage }, (_, i) => ({ id: String(i) })) : [{ id: 'older-card' }];
  };
  const rows = await context.loadAllPaymentAccountRecords();
  assert.equal(rows.length, 101);
  assert.equal(rows[100].id, 'older-card');
  assert.deepEqual(pages, [1, 2]);
});
