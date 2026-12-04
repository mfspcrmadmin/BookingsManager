// Leases are server records with a unique resource key. No browser storage
// value is treated as proof that this session owns a record.
export function createRecordEditLocks({ execute, token, holder = () => "Widget user",
  schedule = (callback, delay) => globalThis.setTimeout?.(callback, delay),
  unschedule = timer => globalThis.clearTimeout?.(timer), onLost = () => {}, onBlocked = () => {},
  requestTimeoutMs = 15000, recoverAcquire = false }) {
  const leases = new Map(), writes = new Set(), pendingReleases = new Set();
  const pendingWrites = new Map();
  const recoveries = new Map();
  const probes = new Map();
  const key = (module, id) => {
    if (!module || id == null || !String(id).trim() || ['undefined', 'null', '[object Object]'].includes(String(id))) {
      throw new Error('The record identity is missing. Reload this record before saving.');
    }
    return module + ":" + String(id);
  };
  const call = async (action, lease) => {
    try {
    let timeout;
    const request = Promise.resolve(execute({ action: action === "acquire" ? "acquire_active" : action, moduleApiName: lease.module, recordId: lease.id, leaseToken: lease.token, holderLabel: holder(), leaseId: lease.leaseId || "" }));
    let response;
    try {
      response = await (globalThis.setTimeout ? Promise.race([request, new Promise((_, reject) => {
        timeout = globalThis.setTimeout(() => reject(new Error("The editing lock did not respond in time. No new save was started. Check the record before trying again.")), requestTimeoutMs);
      })]) : request);
    } finally { globalThis.clearTimeout?.(timeout); }
    let result = response;
    for (let depth = 0; depth < 8; depth++) {
      if (typeof result === "string") { result = JSON.parse(result); continue; }
      if (!result || result.success === false || result.error === true || result.status === "error" ||
          result.code && String(result.code).toUpperCase() !== "SUCCESS") break;
      const nested = result.details?.output ?? result.output;
      if (nested === undefined) break;
      result = nested;
    }
    if (!result || result.success !== true || (action !== "release" && !result.lease_id)) {
      const error = new Error(result?.message || "The editing lock could not be confirmed. Your entered changes are kept. Try saving again to reconnect.");
      error.locked = result?.locked === true;
      error.holder = typeof result?.holder === "string" ? result.holder : "";
      throw error;
    }
    return result;
    } catch (error) {
      // The technical lease request may be uncertain, but no business write
      // has started when acquire/check fails.
      error.resultUncertain = false;
      error.code ||= "RECORD_EDIT_LOCK_UNCONFIRMED";
      throw error;
    }
  };
  // A separate nonce can only release its own short-lived technical probe.
  // Keep it after an uncertain response so another check reconciles that same
  // attempt. Never use a probe as permission to save an existing form.
  const inspectAvailability = (module, id) => {
    const resource = key(module, id);
    let probe = probes.get(resource);
    if (probe?.checking) return probe.checking;
    if (!probe) {
      probe = { module, id: String(id), token: token() };
      probes.set(resource, probe);
    }
    probe.checking = (async () => {
      try {
        const result = await call("acquire", probe);
        probe.leaseId = String(result.lease_id);
        await call("release", probe);
        probes.delete(resource);
        return { available: true };
      } catch (error) {
        if (error.locked) {
          probes.delete(resource);
          return { available: false, holder: error.holder };
        }
        throw error;
      } finally { probe.checking = null; }
    })();
    return probe.checking;
  };
  const recoveryTarget = lease => ({ module: lease.module, id: lease.id,
    checkAvailability: () => inspectAvailability(lease.module, lease.id),
    resumeEditing: async () => {
      if (writes.has(key(lease.module, lease.id)) || pendingWrites.has(key(lease.module, lease.id))) throw new Error('A save is still pending. Check its result before reconnecting.');
      await recoverLease(lease.module, lease.id);
      // Recovery is a technical check, not a new indefinitely open editor.
      await api.release(lease.module, lease.id);
      return { available: true, resumed: true };
    } });
  const stopHeartbeat = lease => { unschedule(lease.timer); lease.timer = undefined; };
  const lostError = () => new Error("This editor lost its editing lock. Your entered changes are kept. Try saving again to reconnect and check the latest CRM values.");
  const reportLost = (lease, error) => {
    const notice = lostError();
    notice.cause = error;
    if (!lease.cancelled) {
      try { onLost(notice, recoveryTarget(lease)); } catch (_) { /* Reporting cannot restore ownership. */ }
    }
    return notice;
  };
  const markLost = (lease, error) => {
    stopHeartbeat(lease);
    if (!lease.lost) {
      lease.lost = true;
      reportLost(lease, error);
    }
  };
  const renew = lease => {
    if (lease.renewing) return lease.renewing;
    lease.renewing = (async () => {
      try {
        const result = await call("renew", lease);
        if (String(result.lease_id) !== lease.leaseId) throw lostError();
      } catch (error) {
        markLost(lease, error);
        const failure = lostError(); failure.cause = error;
        failure.message += " " + error.message;
        throw failure;
      }
      finally { lease.renewing = null; }
    })();
    return lease.renewing;
  };
  const startHeartbeat = lease => {
    stopHeartbeat(lease);
    if (!lease.ready || lease.cancelled || lease.lost) return;
    lease.timer = schedule(async () => {
      if (!lease.ready || lease.cancelled || lease.lost) return;
      try { await renew(lease); startHeartbeat(lease); } catch (_) { /* A guarded save can reconnect and revalidate its draft. */ }
    }, 25000);
    lease.timer?.unref?.();
  };
  // Recover only the technical reservation. The caller still validates the
  // current CRM data before writing; acquiring a lease never validates a draft.
  const recoverLease = (module, id) => {
    const resource = key(module, id);
    if (recoveries.has(resource)) return recoveries.get(resource);
    if (pendingWrites.has(resource)) return Promise.reject(new Error('A previous save is unconfirmed. Check its result before reconnecting.'));
    const lease = leases.get(resource) || { module, id: String(id), token: token(), ready: false };
    if (lease.cancelled) return Promise.reject(new Error('This editor was closed. Open the record to continue editing.'));
    leases.set(resource, lease);
    stopHeartbeat(lease);
    const request = (async () => {
      if (lease.renewing) await lease.renewing.catch(() => {});
      let result;
      try { result = await call('acquire', lease); }
      catch (error) {
        if (error.locked) {
          try { onBlocked(error, { ...recoveryTarget(lease), canResume: true }); } catch (_) { /* Feedback cannot grant ownership. */ }
          throw error;
        }
        // Retire only our own old reservation when it is too old to renew.
        if (!lease.leaseId || !/expired|about to expire|version|does not match|active editing lock/i.test(error.message)) throw error;
        await call('release', lease).catch(() => {});
        if (lease.cancelled || leases.get(resource) !== lease) throw new Error('This editor was closed.');
        result = await call('acquire', lease);
      }
      if (lease.cancelled || leases.get(resource) !== lease) {
        await call('release', { ...lease, leaseId: String(result.lease_id) }).catch(() => {});
        throw new Error('This editor was closed.');
      }
      lease.leaseId = String(result.lease_id);
      result = await call('renew', lease);
      if (lease.cancelled || leases.get(resource) !== lease) throw new Error('This editor was closed.');
      lease.leaseId = String(result.lease_id); lease.ready = true; lease.lost = false;
      startHeartbeat(lease);
      return lease;
    })();
    recoveries.set(resource, request);
    void request.finally(() => { if (recoveries.get(resource) === request) recoveries.delete(resource); }).catch(() => {});
    return request;
  };
  const api = {
    async begin(module, id) {
      const resource = key(module, id);
      let previous = leases.get(resource);
      if (pendingWrites.has(resource)) {
        const error = new Error('A previous save is unconfirmed. Check its result before acquiring another reservation.');
        error.code = 'CRM_WRITE_UNCONFIRMED'; error.resultUncertain = true; throw error;
      }
      // A closing editor still owns its nonce until release is acknowledged.
      if (previous?.releasing) {
        await previous.releasing.catch(() => {});
        previous = leases.get(resource);
      }
      if (previous?.pending && previous.cancelled) {
        await previous.acquiring.catch(() => {});
        previous = leases.get(resource);
      }
      if (previous?.ready || previous?.pending) {
        const error = new Error("This record is already open for editing in this widget.");
        try { onBlocked(error, recoveryTarget(previous)); } catch (_) { /* UI cannot grant ownership. */ }
        throw error;
      }
      const lease = previous || { module, id: String(id), token: token(), ready: false };
      lease.cancelled = false;
      lease.lost = false;
      lease.pending = true;
      leases.set(resource, lease);
      lease.acquiring = (async () => {
        try {
          let result;
          try { result = await call('acquire', lease); }
          catch (error) {
            if (!recoverAcquire || error.locked || lease.cancelled) throw error;
            result = await call('acquire', lease); // Same nonce; technical recovery only.
          }
          lease.leaseId = String(result.lease_id);
          lease.pending = false;
          lease.ready = true;
          if (lease.cancelled) {
            await this.release(module, id);
            throw new Error("The editor closed before its editing lock was ready.");
          }
          startHeartbeat(lease);
          return lease;
        } catch (error) {
          lease.pending = false;
          if (error.locked && leases.get(resource) === lease) {
            leases.delete(resource);
            try { onBlocked(error, recoveryTarget(lease)); } catch (_) { /* UI cannot grant ownership. */ }
          }
          throw error;
        }
      })();
      return lease.acquiring;
    },
    async check(module, id, options = {}) {
      let lease = leases.get(key(module, id));
      if (lease?.lost && !options.recover) throw reportLost(lease);
      if (lease?.lost || lease && !lease.ready && !lease.cancelled) {
        if (!options.recover) throw reportLost(lease);
        lease = await recoverLease(module, id);
        return;
      }
      if (!lease?.ready || lease.cancelled || lease.releasing) throw new Error("Wait for the record editing lock before saving, or reopen the editor.");
      try { await renew(lease); }
      catch (error) {
        if (!options.recover || lease.cancelled || leases.get(key(module, id)) !== lease) throw error;
        await recoverLease(module, id);
        return;
      }
      if (lease.lost || lease.cancelled || lease.releasing || leases.get(key(module, id)) !== lease) throw lostError();
      startHeartbeat(lease);
    },
    async release(module, id) {
      const resource = key(module, id), lease = leases.get(resource);
      if (writes.has(resource) || pendingWrites.has(resource)) {
        pendingReleases.add(resource);
        if (pendingWrites.has(resource) && lease) stopHeartbeat(lease);
        throw new Error("Wait for this record's save to finish before closing its editor.");
      }
      if (!lease) return;
      lease.cancelled = true;
      stopHeartbeat(lease);
      if (lease.pending) return; // Its acquisition will release the late result.
      if (lease.releasing) return lease.releasing;
      lease.releasing = (async () => {
        try {
          if (lease.renewing) await lease.renewing.catch(() => {});
          // Recover a lost technical acquire with the same nonce before release.
          if (!lease.ready) {
            const result = await call("acquire", lease);
            lease.leaseId = String(result.lease_id);
          }
          await call("release", lease);
          if (leases.get(resource) === lease) leases.delete(resource);
        } finally {
          lease.ready = false;
          lease.releasing = null;
        }
      })();
      return lease.releasing;
    },
    async beginMany(resources) {
      const acquired = [];
      try {
        for (const [module, id] of [...new Map(resources.map(([module, id]) => [key(module, id), [module, String(id)]])).values()].sort((a, b) => key(...a).localeCompare(key(...b)))) {
          await this.begin(module, id); acquired.push([module, id]);
        }
      } catch (error) { await Promise.allSettled(acquired.map(([module, id]) => this.release(module, id))); throw error; }
    },
    async releaseMany(resources) { await Promise.allSettled(resources.map(([module, id]) => this.release(module, id))); },
    async releaseAll() {
      await Promise.allSettled([...leases.values()].map(lease => this.release(lease.module, lease.id)));
    },
    async resolvePendingWrite(module, id, expectedOwner) {
      const resource = key(module, id), pending = pendingWrites.get(resource);
      if (!pending) return;
      if (expectedOwner && pending.owner !== expectedOwner) return;
      pendingWrites.delete(resource);
      const shouldRelease = pending.temporary || pendingReleases.has(resource);
      pendingReleases.delete(resource);
      if (shouldRelease) await this.release(module, id);
    },
    async write(module, id, save, options = {}) {
      const resource = key(module, id);
      if (pendingWrites.has(resource)) {
        const error = new Error('A previous save is unconfirmed. Check its result in CRM before saving again.');
        error.resultUncertain = true; error.code = 'CRM_WRITE_UNCONFIRMED'; throw error;
      }
      if (writes.has(resource)) throw new Error("This record is already being saved. Wait for the current result.");
      if (leases.get(resource)?.lost && !options.recover) throw reportLost(leases.get(resource));
      writes.add(resource);
      const temporary = !leases.get(resource)?.ready;
      try {
        if (temporary) await this.begin(module, id);
        await this.check(module, id, options);
        return await save();
      } catch (error) {
        if (error.resultUncertain === true) {
          const pending = { temporary, owner: options.owner };
          pendingWrites.set(resource, pending);
          const settled = async () => {
            if (pendingWrites.get(resource) === pending) await this.resolvePendingWrite(module, id);
          };
          if (error.pendingRequest) void Promise.resolve(error.pendingRequest).then(settled, settled).catch(() => {});
        }
        throw error;
      } finally {
        writes.delete(resource);
        const shouldRelease = temporary || pendingReleases.has(resource);
        pendingReleases.delete(resource);
        if (pendingWrites.has(resource)) { if (shouldRelease) pendingReleases.add(resource); }
        else if (shouldRelease && leases.get(resource)?.ready) { try { await this.release(module, id); } catch (_) { /* Server expiry recovers an unconfirmed release. */ } }
      }
    }
  };
  return api;
}

export const recordEditLocks = createRecordEditLocks({
  recoverAcquire: true,
  execute: args => window.ZOHO.CRM.FUNCTIONS.execute("widget_recordlease", { arguments: JSON.stringify(args) }),
  onLost: (error, target) => {
    globalThis.dispatchEvent?.(new CustomEvent("record-edit-lock-lost", { detail: { message: error.message, ...target } }));
  },
  onBlocked: (error, target) => {
    globalThis.dispatchEvent?.(new CustomEvent("record-edit-lock-blocked", { detail: { message: error.message, holder: error.holder, ...target } }));
  },
  token: () => {
    if (!globalThis.crypto?.randomUUID) throw new Error("Secure editing locks are unavailable. Reload the widget in a supported browser.");
    return globalThis.crypto.randomUUID();
  }
});

// Best effort only: the fixed server expiry still protects against a crash or
// a browser that cancels network requests while unloading. Never release a save.
globalThis.addEventListener?.("pagehide", event => {
  if (!event.persisted) void recordEditLocks.releaseAll();
});
