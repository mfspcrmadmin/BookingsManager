const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('welcome sender is offered only to the four requested users', () => {
  const source = fs.readFileSync(require.resolve('../app/js/render.js'), 'utf8');
  const start = source.indexOf('const COMMUNICATION_SENDER_EMAILS');
  const end = source.indexOf('export function hideSearchResults', start);
  const context = vm.createContext({});
  vm.runInContext(source.slice(start, end).replace(/^export /gm, ''), context);
  const welcome = 'welcome@madeforspainandportugal.com';
  for (const name of ['laura', 'paloma', 'natalia', 'martinez']) {
    assert.ok(context.communicationSenderEmails({ currentUserEmail: ' ' + name.toUpperCase() + '@MADEFORSPAINANDPORTUGAL.COM ' }).includes(welcome));
  }
  for (const currentUserEmail of ['', 'other@madeforspainandportugal.com', welcome]) {
    assert.equal(context.communicationSenderEmails({ currentUserEmail }).includes(welcome), false);
  }
});
