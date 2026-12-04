const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../app/js/record-edit-locks.js'), 'utf8').replace(/^export /gm, '');
function server() {
  const rows = new Map(), calls = [];
  let sequence = 0, now = 0;
  const execute = async args => {
    calls.push(args);
    const key = args.moduleApiName + ':' + args.recordId;
    let row = rows.get(key);
    if (args.action === 'acquire_active') {
      if (row && row.until <= now) { rows.delete(key); row = null; }
      if (!row) { row = { id: String(++sequence), token: args.leaseToken, until: now + 100 }; rows.set(key, row); }
      if (row.token !== args.leaseToken) return { success: false, locked: true, message: 'Another session is editing this record' };
      return { success: true, lease_id: row.id, lease_until: row.until };
    }
    if (!row || row.id !== args.leaseId || row.token !== args.leaseToken) return { success: false, message: 'Lease does not belong to this session' };
    if (args.action === 'release') { rows.delete(key); return { success: true }; }
    if (args.action === 'renew' && row.until > now) row.until = now + 100;
    return row.until > now ? { success: true, lease_id: row.id } : { success: false, message: 'Lease expired. Reopen the editor' };
  };
  const client = () => {
    const context = vm.createContext({}); vm.runInContext(source, context);
    return context.createRecordEditLocks({ execute, token: () => 'token-' + (++sequence) });
  };
  return { rows, calls, execute, client, expire: () => { now += 101; } };
}
test('two sessions cannot edit one record, but different records remain independent', async () => {
  const s = server(), first = s.client(), second = s.client();
  await first.begin('Booking_Services', '1');
  await assert.rejects(second.begin('Booking_Services', '1'), /Another session/);
  await second.begin('Booking_Services', '2');
  assert.equal(s.rows.size, 2);
  await first.release('Booking_Services', '1');
  await second.begin('Booking_Services', '1');
});
test('expired owners cannot save or release the replacement owner lock', async () => {
  const s = server(), old = s.client(), next = s.client();
  await old.begin('Deals', '1'); s.expire(); await next.begin('Deals', '1');
  let writes = 0;
  await assert.rejects(old.write('Deals', '1', () => writes++), /does not belong/);
  await assert.rejects(old.release('Deals', '1'), /does not belong/);
  assert.equal(writes, 0);
  await next.check('Deals', '1');
});
test('unknown lock acquisition reuses its nonce before any business save', async () => {
  const s = server(), context = vm.createContext({}); vm.runInContext(source, context);
  let lose = true, tokens = 0, writes = 0;
  const locks = context.createRecordEditLocks({ token: () => 'token-' + (++tokens), execute: async args => { const result = await s.execute(args); if (args.action === 'acquire_active' && lose) { lose = false; throw new Error('Response lost'); } return result; } });
  await assert.rejects(locks.write('Deals', '1', () => writes++), /Response lost/);
  assert.equal(writes, 0);
  await locks.write('Deals', '1', () => writes++);
  assert.equal(tokens, 1);
  assert.equal(writes, 1);
  assert.equal(s.rows.size, 0);
});
test('expired and malformed lock checks block saves, without changing business data', async () => {
  const s = server(), locks = s.client();
  await locks.begin('Tasks', '1'); s.expire();
  await assert.rejects(locks.write('Tasks', '1', () => assert.fail('Expired lock cannot save')), /expired/);
  const c = vm.createContext({}); vm.runInContext(source, c);
  const malformed = c.createRecordEditLocks({ token: () => 'token', execute: async () => ({ success: true }) });
  await assert.rejects(malformed.write('Tasks', '1', () => assert.fail('Unconfirmed lock cannot save')), /could not be confirmed/);
});
test('closing while acquire is in flight releases the late lock', async () => {
  const s = server(), c = vm.createContext({}); vm.runInContext(source, c);
  let resolve;
  const locks = c.createRecordEditLocks({ token: () => 'token', execute: async args => { const result = await s.execute(args); return args.action === 'acquire_active' ? new Promise(done => { resolve = () => done(result); }) : result; } });
  const pending = locks.begin('Tasks', '1');
  await new Promise(done => setImmediate(done));
  await locks.release('Tasks', '1'); resolve();
  await assert.rejects(pending, /editor closed/);
  assert.equal(s.rows.size, 0);
});
test('duplicate saves and closing during a save cannot release the active lock', async () => {
  const s = server(), locks = s.client(); let finish;
  await locks.begin('Deals', '1');
  const pending = locks.write('Deals', '1', () => new Promise(resolve => { finish = resolve; }));
  await new Promise(done => setImmediate(done));
  await assert.rejects(locks.write('Deals', '1', () => {}), /already being saved/);
  await assert.rejects(locks.release('Deals', '1'), /save to finish/);
  finish(); await pending;
  await locks.release('Deals', '1');
  assert.equal(s.rows.size, 0);
});
test('multiple-record editors release earlier acquisitions when a related record is locked', async () => {
  const s = server(), first = s.client(), second = s.client();
  await first.begin('Prepayment_Requests', '1');
  await assert.rejects(second.beginMany([['Prepayments', '2'], ['Prepayment_Requests', '1']]), /Another session/);
  assert.equal(s.rows.size, 1);
});
test('reopening during release waits for that release, with no false same-session lock', async () => {
  const s = server(), context = vm.createContext({}); vm.runInContext(source, context);
  let finishRelease;
  const locks = context.createRecordEditLocks({ token: () => 'token-' + s.calls.length,
    execute: async args => {
      if (args.action === 'release') await new Promise(resolve => { finishRelease = resolve; });
      return s.execute(args);
    } });
  await locks.begin('Tasks', '1');
  const closing = locks.release('Tasks', '1');
  const opening = locks.begin('Tasks', '1');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.calls.filter(call => call.action === 'acquire_active').length, 1);
  finishRelease(); await closing; await opening;
  await locks.check('Tasks', '1');
  assert.equal(s.rows.size, 1);
});
test('lost release before or after the server write reuses the nonce and recovers safely', async () => {
  for (const applied of [false, true]) {
    const s = server(), context = vm.createContext({}); vm.runInContext(source, context);
    let fail = true, nonce = 0;
    const locks = context.createRecordEditLocks({ token: () => 'token-' + (++nonce), execute: async args => {
      if (args.action === 'release' && fail) {
        fail = false; if (applied) await s.execute(args); throw Error('Release response lost');
      }
      return s.execute(args);
    } });
    await locks.begin('Deals', '1');
    await assert.rejects(locks.release('Deals', '1'), /response lost/);
    await locks.begin('Deals', '1'); await locks.check('Deals', '1');
    assert.equal(nonce, 1);
    await locks.release('Deals', '1'); assert.equal(s.rows.size, 0);
  }
});
test('closing after an unknown acquisition recovers and releases only its own technical lease', async () => {
  const s = server(), context = vm.createContext({}); vm.runInContext(source, context);
  let lose = true;
  const locks = context.createRecordEditLocks({ token: () => 'same-token', execute: async args => {
    const result = await s.execute(args);
    if (lose) { lose = false; throw Error('Lost acquire'); }
    return result;
  } });
  await assert.rejects(locks.begin('Tasks', '1'), /Lost acquire/);
  await locks.release('Tasks', '1'); assert.equal(s.rows.size, 0);
});
test('same module and different IDs, and different modules with the same ID, do not interfere', async () => {
  const s = server(), a = s.client(), b = s.client();
  await a.begin('Booking_Services', '1');
  await b.begin('Booking_Services', '2');
  await b.begin('Deals', '1');
  await assert.rejects(b.begin('Booking_Services', '1'), /Another session/);
  await b.write('Deals', '2', async () => {});
  assert.equal(s.rows.size, 3);
});
test('duplicate resources in a multi-record editor acquire once and outer errors block writes', async () => {
  const s = server(), locks = s.client();
  await locks.beginMany([['Tasks', '1'], ['Tasks', '1']]);
  assert.equal(s.calls.filter(call => call.action === 'acquire_active').length, 1);
  const context = vm.createContext({}); vm.runInContext(source, context);
  const denied = context.createRecordEditLocks({ token: () => 'token', execute: async () => ({ code: 'DENIED', details: { output: JSON.stringify({ success: true, lease_id: '1' }) } }) });
  await assert.rejects(denied.write('Tasks', '2', () => assert.fail('Denied envelope cannot save')));
});
function heartbeatClient(backend, extra = {}) {
  const timers = new Map(), notices = [], context = vm.createContext({});
  vm.runInContext(source, context);
  let timerId = 0, nonce = 0;
  const locks = context.createRecordEditLocks({ execute: backend.execute, token: () => 'heartbeat-' + (++nonce),
    schedule: (callback, delay) => { assert.equal(delay, 25000); const id = ++timerId; timers.set(id, callback); return id; },
    unschedule: id => timers.delete(id), onLost: error => notices.push(error.message), ...extra });
  return { locks, timers, notices, tick: async () => {
    const entry = timers.entries().next().value; assert.ok(entry, 'heartbeat is scheduled');
    timers.delete(entry[0]); await entry[1]();
  } };
}
test('active editor renews periodically and closing removes its timer', async () => {
  const s = server(), f = heartbeatClient(s);
  await f.locks.begin('Tasks', '1');
  assert.equal(f.timers.size, 1);
  await f.tick(); await f.tick();
  assert.equal(s.calls.filter(call => call.action === 'renew').length, 2);
  assert.equal(f.timers.size, 1);
  await f.locks.release('Tasks', '1');
  assert.equal(f.timers.size, 0); assert.equal(s.rows.size, 0);
});
test('suspended editor cannot renew or save after replacement; different records still work', async () => {
  const s = server(), old = heartbeatClient(s), next = s.client();
  await old.locks.begin('Tasks', '1'); s.expire();
  await next.begin('Tasks', '1'); await old.tick();
  assert.equal(old.timers.size, 0); assert.equal(old.notices.length, 1);
  let writes = 0;
  await assert.rejects(old.locks.write('Tasks', '1', () => writes++), /lost its editing lock/);
  await next.check('Tasks', '1'); assert.equal(writes, 0);
  await old.locks.begin('Tasks', '2'); await old.locks.write('Tasks', '2', () => writes++);
  assert.equal(writes, 1);
});
test('lost renewal response freezes saves even if the server applied renewal', async () => {
  const s = server();
  const f = heartbeatClient(s, { execute: async args => { const result = await s.execute(args); if (args.action === 'renew') throw Error('Lost renewal response'); return result; } });
  await f.locks.begin('Tasks', '1'); await f.tick();
  const acquires = s.calls.filter(call => call.action === 'acquire_active').length;
  await assert.rejects(f.locks.write('Tasks', '1', () => assert.fail('lost lease cannot save')), /lost its editing lock/);
  assert.equal(s.calls.filter(call => call.action === 'acquire_active').length, acquires);
  assert.equal(f.notices.length, 2); // A new save attempt offers recovery again after dismissal.
  await f.locks.release('Tasks', '1');
  await f.locks.begin('Tasks', '1'); // Explicit reopen, followed by the editor's fresh-record read.
  assert.equal(f.timers.size, 1);
});
test('heartbeat and save check share a single renewal and release waits for it', async () => {
  const s = server(); let finish;
  const f = heartbeatClient(s, { execute: async args => {
    if (args.action === 'renew') await new Promise(resolve => { finish = resolve; });
    return s.execute(args);
  } });
  await f.locks.begin('Tasks', '1');
  const heartbeat = f.tick(), check = f.locks.check('Tasks', '1');
  const release = f.locks.release('Tasks', '1');
  assert.equal(s.calls.filter(call => call.action === 'release').length, 0);
  finish(); await heartbeat;
  await assert.rejects(check, /lost its editing lock/); await release;
  assert.equal(s.calls.filter(call => call.action === 'renew').length, 1);
  assert.equal(s.rows.size, 0); assert.equal(f.timers.size, 0);
});
test('heartbeat keeps running during an outstanding save; close does not drop its protection', async () => {
  const s = server(), f = heartbeatClient(s); let finish;
  await f.locks.begin('Tasks', '1');
  const saving = f.locks.write('Tasks', '1', () => new Promise(resolve => { finish = resolve; }));
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(f.locks.release('Tasks', '1'), /save to finish/);
  await f.tick(); assert.equal(s.rows.size, 1);
  finish(); await saving;
  assert.equal(s.rows.size, 0); assert.equal(f.timers.size, 0);
});


function recoveryClient(execute, callbacks = {}) {
  const context = vm.createContext({}); vm.runInContext(source, context);
  let sequence = 0;
  return context.createRecordEditLocks({ execute, token: () => 'probe-client-' + (++sequence), ...callbacks });
}

test('blocked-session recovery reports the holder, probes availability and releases only its own lease', async () => {
  const s = server(), owner = s.client(); let target, blocked;
  await owner.begin('Tasks', '1');
  const client = recoveryClient(async args => {
    const result = await s.execute(args);
    return result.locked ? { ...result, holder: 'Ana' } : result;
  }, { onBlocked(error, detail) { blocked = error; target = detail; } });
  await assert.rejects(client.begin('Tasks', '1'), /Another session/);
  assert.equal(blocked.holder, 'Ana');
  assert.equal((await target.checkAvailability()).available, false);
  assert.equal(s.rows.size, 1);
  assert.equal(s.calls.filter(call => call.action === 'release').length, 0);
  await owner.release('Tasks', '1');
  assert.equal((await target.checkAvailability()).available, true);
  assert.equal(s.rows.size, 0);
  await assert.rejects(client.check('Tasks', '1'), /Wait for/);
});

test('availability checks share pending work and reconcile an uncertain release using the same nonce', async () => {
  const s = server(), owner = s.client(); let target, failRelease = true, finish;
  await owner.begin('Tasks', '1');
  const client = recoveryClient(async args => {
    if (args.action === 'release' && failRelease) { failRelease = false; throw new Error('lost release response'); }
    if (args.action === 'acquire_active' && finish === null) await new Promise(resolve => { finish = resolve; });
    return s.execute(args);
  }, { onBlocked(_, detail) { target = detail; } });
  await assert.rejects(client.begin('Tasks', '1'));
  await owner.release('Tasks', '1');
  await assert.rejects(target.checkAvailability(), /lost release response/);
  assert.equal(s.rows.size, 1);
  const nonce = s.rows.get('Tasks:1').token;
  finish = null;
  const a = target.checkAvailability(), b = target.checkAvailability();
  finish();
  assert.equal((await a).available, true); assert.equal((await b).available, true);
  assert.equal(s.rows.size, 0);
  const acquire = s.calls.filter(call => call.action === 'acquire_active').at(-1);
  assert.equal(acquire.leaseToken, nonce);
});

test('availability after lease loss never restores permission to save stale form values', async () => {
  const s = server(); let lost;
  const client = recoveryClient(s.execute, { onLost(_, target) { lost = target; } });
  await client.begin('Tasks', '1'); s.expire();
  await assert.rejects(client.check('Tasks', '1'), /lost its editing lock/);
  assert.equal((await lost.checkAvailability()).available, true);
  let saves = 0;
  await assert.rejects(client.write('Tasks', '1', () => saves++), /lost its editing lock/);
  assert.equal(saves, 0); assert.equal(s.rows.size, 0);
});
test('guarded writes automatically recover an expired technical reservation without replaying business writes', async () => {
  const s = server(), locks = s.client();
  await locks.begin('Booking_Services', '1'); s.expire();
  let saves = 0;
  await locks.write('Booking_Services', '1', async () => { saves++; }, { recover: true });
  assert.equal(saves, 1);
  await locks.release('Booking_Services', '1');
});
test('automatic recovery never takes over another user active reservation', async () => {
  const s = server(), old = s.client(), current = s.client();
  await old.begin('Booking_Services', '1'); s.expire(); await current.begin('Booking_Services', '1');
  let saves = 0;
  await assert.rejects(old.write('Booking_Services', '1', () => { saves++; }, { recover: true }), error => error.locked === true);
  assert.equal(saves, 0); await current.check('Booking_Services', '1');
});
test('one lost renewal response reconnects before a guarded save and keeps the editor open', async () => {
  const s = server(); let failOnce = true;
  const context = vm.createContext({}); vm.runInContext(source, context);
  const locks = context.createRecordEditLocks({ token: () => 'owner', execute: async args => {
    const result = await s.execute(args);
    if (args.action === 'renew' && failOnce) { failOnce = false; throw new Error('Lost renewal response'); }
    return result;
  } });
  await locks.begin('Deals', '1');
  let saves = 0; await locks.write('Deals', '1', () => { saves++; }, { recover: true });
  assert.equal(saves, 1); await locks.check('Deals', '1');
});
test('configured runtime reconciles a lost acquire response using the same nonce before opening an editor', async () => {
  const s = server(), context = vm.createContext({}); vm.runInContext(source, context);
  let loseOnce = true, tokens = 0;
  const locks = context.createRecordEditLocks({ recoverAcquire: true, token: () => 'token-' + (++tokens), execute: async args => {
    const result = await s.execute(args);
    if (args.action === 'acquire_active' && loseOnce) { loseOnce = false; throw new Error('Response lost'); }
    return result;
  } });
  await locks.begin('Deals', '1'); await locks.check('Deals', '1');
  assert.equal(tokens, 1); assert.equal(s.rows.size, 1);
});
