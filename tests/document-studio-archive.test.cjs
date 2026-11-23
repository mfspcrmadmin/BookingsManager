const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const archive = path.join(root, 'archive/document-studio');
const manifest = JSON.parse(fs.readFileSync(path.join(archive, 'manifest.json'), 'utf8'));
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

test('parked Studio sources and tests retain their original bytes outside the active app', () => {
  assert.equal(manifest.state, 'completed');
  assert.equal(manifest.modules, 34);
  assert.equal(manifest.styles, 3);
  for (const entry of manifest.files) {
    const source = path.resolve(root, entry.archived);
    assert.ok(source.startsWith(archive + path.sep));
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex'), entry.sha256, entry.original);
    assert.equal(fs.existsSync(path.join(root, entry.original)), false, entry.original);
  }
});

test('active widget has no Studio entry, controller, pending-edit dependency or styles', () => {
  const html = read('app/widget.html');
  assert.doesNotMatch(html, /tab-documents|manage-documents-panel|booking-documents\.css/);
  const controller = read('app/js/booking-controller.js');
  assert.doesNotMatch(controller, /bookingDocuments|canManageDocuments|createBookingDocumentsController|refreshWorkspaceAfterStudio/);
  assert.doesNotMatch(read('app/js/ezus-sync-guard.js'), /documents\?\.hasPendingChanges|bookingDocuments/);
  assert.doesNotMatch(read('app/styles/interface-system.css'), /document-studio|documents-library|document-create-dialog/);
});

test('all active relative module imports and local HTML resources still resolve', () => {
  const files = [path.join(root, 'app/widget.js'), ...fs.readdirSync(path.join(root, 'app/js')).filter(name => name.endsWith('.js')).map(name => path.join(root, 'app/js', name))];
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)) {
      if (!match[1].startsWith('.')) continue;
      const target = path.resolve(path.dirname(file), match[1]);
      assert.ok(fs.existsSync(target), path.basename(file) + ': ' + match[1]);
      assert.ok(!target.startsWith(archive + path.sep), 'An active module imports archived code');
    }
  }
  for (const match of read('app/widget.html').matchAll(/(?:src|href)="(\.\/[^"?#]+)"/g)) {
    assert.ok(fs.existsSync(path.resolve(root, 'app', match[1])), match[1]);
  }
});

test('operational email and payment attachment entry points remain in the widget', () => {
  const html = read('app/widget.html');
  for (const id of ['mail-attachments-button', 'card-purchase-supporting-documents', 'card-purchases-body']) assert.ok(html.includes('id="' + id + '"'), id);
  for (const name of ['communication-attachments.js', 'prepayments-controller.js', 'card-purchase-management.js']) assert.ok(fs.existsSync(path.join(root, 'app/js', name)), name);
});
