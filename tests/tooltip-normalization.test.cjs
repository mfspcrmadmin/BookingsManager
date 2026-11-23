const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function control(attributes = {}) {
  const attrs = new Map(Object.entries(attributes));
  return { textContent: '', style: {}, dataset: {},
    getAttribute: key => attrs.get(key) ?? null,
    setAttribute: (key, value) => attrs.set(key, value),
    hasAttribute: key => attrs.has(key), removeAttribute: key => attrs.delete(key),
    closest: () => null,
    matches: () => true,
    getBoundingClientRect: () => ({ top: 100, bottom: 130, left: 100, width: 150, height: 30 }) };
}
function setup() {
  let tooltip;
  const body = { appendChild(node) { tooltip = node; node.parentElement = body; } };
  const context = vm.createContext({ document: { body, createElement: () => control() }, window: { innerWidth: 1000 } });
  for (const file of ['interface-system.js', 'floating-layer.js']) {
    vm.runInContext(fs.readFileSync('app/js/' + file, 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''), context);
  }
  return { context, tooltip: () => tooltip };
}

test('custom tooltip replaces the native title and follows later title changes', () => {
  const { context } = setup();
  const link = control({ title: 'Opens in a new tab' });
  link.textContent = 'WorkDrive Folder';
  context.normalizeTooltip(link);
  assert.equal(link.hasAttribute('title'), false);
  assert.equal(link.getAttribute('data-tooltip'), 'Opens in a new tab');
  link.setAttribute('title', 'New help');
  context.normalizeTooltip(link);
  assert.equal(link.getAttribute('data-tooltip'), 'New help');
  assert.equal(link.hasAttribute('title'), false);
});

test('explicit custom help wins and icon-only controls keep an accessible name', () => {
  const { context } = setup();
  const icon = control({ title: 'Edit', 'data-tooltip': 'Edit this booking' });
  context.normalizeTooltip(icon);
  assert.equal(icon.getAttribute('data-tooltip'), 'Edit this booking');
  assert.equal(icon.getAttribute('aria-label'), 'Edit');
  assert.equal(icon.hasAttribute('title'), false);
});

test('hover normalizes a late title change and preserves existing accessible descriptions', () => {
  const f = setup();
  const link = control({ title: 'Browser help', 'data-tooltip': 'Custom help', 'aria-describedby': 'existing-help' });
  f.context.showTooltip(link);
  assert.equal(link.hasAttribute('title'), false);
  assert.equal(f.tooltip().hidden, false);
  assert.equal(f.tooltip().textContent, 'Custom help');
  assert.equal(link.getAttribute('aria-describedby'), 'existing-help app-floating-tooltip');
  f.context.hideTooltip(link);
  assert.equal(f.tooltip().hidden, true);
  assert.equal(link.getAttribute('aria-describedby'), 'existing-help');
});
