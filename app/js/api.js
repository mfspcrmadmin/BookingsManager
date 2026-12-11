import { extractRecords } from "./utils.js";
import { recordEditLocks } from "./record-edit-locks.js";
import { executeNativeBlueprint } from "./blueprint-native.js";
import { executeWorkflowOperation, executeSimpleSync, workflowBlocksResources } from "./workflow-operation-api.js";

// A deadline never cancels a CRM write. Keep uncertain writes separate
// from rejected requests and reconcile them by reading CRM before any retry.
export async function boundedCrmRequest(request, timeoutMs = 30000, writing = false) {
  let timer;
  try {
    return await (globalThis.setTimeout ? Promise.race([request, new Promise((_, reject) => {
      timer = globalThis.setTimeout(() => {
        const error = new Error(writing ? "CRM did not confirm the save in time. Check the saved result before trying again." : "CRM did not respond in time. Try loading the record again.");
        error.code = "CRM_REQUEST_TIMEOUT"; error.resultUncertain = writing;
        if (writing) error.pendingRequest = request;
        reject(error);
      }, timeoutMs);
    })]) : request);
  } finally { globalThis.clearTimeout?.(timer); }
}

const recordWriteRecovery = new Map();
// Local ownership is never reconstructed from storage. A stale checkpoint must
// not clear a different in-flight operation's parent reservation.
const recordWriteOwners = new Map();
function recordRecovery(entity, id, value) {
  const key = entity === 'Booking_Services' ? 'bookingsManager.serviceWrite:' + String(id)
    : 'bookingsManager.recordWrite:' + entity + ':' + String(id);
  const storage = typeof window !== 'undefined' ? window.sessionStorage : null;
  if (arguments.length > 2) {
    if (value) { storage?.setItem(key, JSON.stringify(value)); recordWriteRecovery.set(key, value); }
    else { storage?.removeItem(key); recordWriteRecovery.delete(key); recordWriteOwners.delete(entity + ':' + id); }
    return;
  }
  const raw = storage?.getItem(key);
  return raw ? JSON.parse(raw) : recordWriteRecovery.get(key);
}
function serviceRecovery(id, value) {
  return arguments.length > 1 ? recordRecovery('Booking_Services', id, value) : recordRecovery('Booking_Services', id);
}
export function crmGetPendingServiceWrite(id) { return serviceRecovery(id) || null; }

export async function crmGetRecord(entity, recordId, options = {}) {
  if (entity === "Deals" && options.reviewNotesOnly) {
    return { id: String(recordId), Review_Notes: await crmReadFullReviewNotes(recordId) };
  }
  const request = ZOHO.CRM.API.getRecord({
    Entity: entity,
    RecordID: recordId
  });
  const response = entity === 'Booking_Services' ? await boundedCrmRequest(request, options.timeoutMs) : await request;

  const record = extractRecords(response)[0] || null;
  // Rich-text projections can be only a prefix of the stored document.
  // Never parse or save Review Notes from that partial projection.
  if (entity === "Deals" && record && typeof record.Review_Notes === "string" && record.Review_Notes !== "") {
    record.Review_Notes = await crmReadFullReviewNotes(recordId);
  }
  return record;
}

export async function crmReadFullReviewNotes(recordId) {
  let value = await crmExecuteFunction("widget_recordlease", {
    action: "widget_operation",
    requestBody: JSON.stringify({ operation: "reviewnotes_read", bookingId: String(recordId) })
  });
  for (let depth = 0; depth < 8; depth++) {
    if (typeof value === "string") {
      try { value = JSON.parse(value); } catch (_) { break; }
      continue;
    }
    if (!value || value.success === false || value.error === true || value.status === "error" ||
        value.code && String(value.code).toUpperCase() !== "SUCCESS") break;
    if (value.details?.output !== undefined) { value = value.details.output; continue; }
    if (value.success === true && String(value.booking_id) === String(recordId) && typeof value.notesJson === "string") return value.notesJson;
    break;
  }
  throw new Error("The complete Review Notes could not be loaded. No notes were changed. " + (value?.message || "Refresh the booking before editing notes."));
}

export async function crmGetAllRecords(entity, page, perPage, options) {
  const settings = options || {};
  const request = {
    Entity: entity,
    page: page || 1,
    per_page: perPage || 200
  };

  if (settings.fields) {
    request.fields = settings.fields;
  }

  if (settings.sort_by) {
    request.sort_by = settings.sort_by;
  }

  if (settings.sort_order) {
    request.sort_order = settings.sort_order;
  }

  const response = await ZOHO.CRM.API.getAllRecords(request);

  const records = readCrmRecords(response);
  return settings.withPageInfo ? { records, moreRecords: readCrmMoreRecords(response) } : records;
}

export async function crmGetAllUsers(type, page, perPage) {
  const response = await ZOHO.CRM.API.getAllUsers({
    Type: type || "ActiveUsers",
    page: page || 1,
    per_page: perPage || 200
  });

  if (response && Array.isArray(response.users)) {
    return response.users;
  }

  if (Array.isArray(response)) {
    return response;
  }

  return [];
}

export async function crmGetFields(entity) {
  const readers = [
    function () {
      return ZOHO.CRM && ZOHO.CRM.META && typeof ZOHO.CRM.META.getFields === "function"
        ? ZOHO.CRM.META.getFields({
            Entity: entity
          })
        : null;
    },
    function () {
      return ZOHO.CRM && ZOHO.CRM.API && typeof ZOHO.CRM.API.getFields === "function"
        ? ZOHO.CRM.API.getFields({
            Entity: entity
          })
        : null;
    }
  ];

  for (var index = 0; index < readers.length; index += 1) {
    var response = await boundedCrmRequest(Promise.resolve(readers[index]()));

    if (Array.isArray(response)) {
      return response;
    }

    if (response && Array.isArray(response.fields)) {
      return response.fields;
    }

    if (response && Array.isArray(response.data)) {
      return response.data;
    }
  }

  return [];
}

export async function crmGetRelatedRecords(entity, recordId, relatedList, options) {
  const settings = options || {};
  const response = await ZOHO.CRM.API.getRelatedRecords({
    Entity: entity,
    RecordID: recordId,
    RelatedList: relatedList,
    page: settings.page || 1,
    per_page: settings.perPage || 200,
    user_id: settings.userId,
    type: settings.type,
    deals_mail: settings.dealsMail
  });

  return readCrmRecords(response);
}

export async function crmSearchRecord(entity, criteria, page, perPage, options) {
  const request = ZOHO.CRM.API.searchRecord({
    Entity: entity,
    Type: "criteria",
    Query: criteria,
    page: page || 1,
    per_page: perPage || 200
  }, page || 1, perPage || 200);
  const response = entity === 'Booking_Services' ? await boundedCrmRequest(request) : await request;

  const records = readCrmRecords(response);
  return options?.withPageInfo ? { records, moreRecords: readCrmMoreRecords(response) } : records;
}

export async function crmSearchWord(entity, word) {
  const response = await ZOHO.CRM.API.searchRecord({
    Entity: entity,
    Type: "word",
    Query: word
  }, 1, 50);

  return readCrmRecords(response);
}

export async function crmUpdateRecord(entity, payload, options = {}) {
  // Status-only edits deliberately use last-write-wins. Keep this exception
  // narrow so notes, money and other broad forms retain their existing rules.
  const simpleServiceStatus = options.simpleServiceStatus === true;
  if (simpleServiceStatus && (entity !== 'Booking_Services' || !payload?.id ||
      typeof payload.Status_EZUS !== 'string' || !payload.Status_EZUS ||
      Object.keys(payload).some(key => !['id', 'Status_EZUS'].includes(key)))) {
    const error = new Error('Direct service updates may only change the service status.');
    error.resultUncertain = false;
    throw error;
  }
  const writeOwner = {};
  // Do not submit unchanged fields from broad forms. Keep recovery payloads
  // intact: they describe a previous request, not a new user's intention.
  if (options.expectedRecord && !recordRecovery(entity, payload.id)) {
    payload = Object.fromEntries(Object.entries(payload).filter(([field, value]) => field === 'id' ||
      !Object.prototype.hasOwnProperty.call(options.expectedRecord, field) ||
      JSON.stringify(value ?? '') !== JSON.stringify(options.expectedRecord[field] ?? '')));
    if (Object.keys(payload).length === 1 && !options.reconcileOnly) return {
      code: 'SUCCESS', status: 'success', unchanged: true,
      details: { id: String(payload.id), Modified_Time: options.expectedRecord.Modified_Time }
    };
  }
  const reconcileOnly = options.reconcileOnly || Boolean(recordRecovery(entity, payload.id));
  if (reconcileOnly) options = { ...options, reconcileOnly: true };
  const save = async () => {
    const expected = options.expectedRecord;
    {
      const pending = recordRecovery(entity, payload.id);
      if (!pending && options.reconcileOnly) {
        const fresh = await crmGetRecord(entity, payload.id);
        if (fresh && String(fresh.id) === String(payload.id) && Object.keys(payload).every(key => key === 'id' || JSON.stringify(payload[key] ?? '') === JSON.stringify(fresh[key] ?? ''))) {
          await resolveRecordPendingWrite(entity, fresh, payload.id);
          if (expected) expected.Modified_Time = fresh.Modified_Time || '';
          return { code: 'SUCCESS', status: 'success', details: { id: String(payload.id), Modified_Time: fresh.Modified_Time }, reconciled: true };
        }
        const error = new Error('The previous attempt was rejected or is no longer pending. Review the current record before submitting a new save.');
        error.code = 'CRM_RECOVERY_NOT_SAVED'; error.resultUncertain = false;
        throw error;
      }
      if (pending) {
        const fresh = await crmGetRecord(entity, payload.id);
        const matches = fresh && String(fresh.id) === String(payload.id) && Object.keys(pending).every(key => key === 'id' || JSON.stringify(fresh[key] ?? '') === JSON.stringify(pending[key] ?? ''));
        if (!matches) {
          const error = new Error("A previous record save is still unconfirmed. Check CRM before saving again. No write was repeated.");
          error.code = 'CRM_WRITE_UNCONFIRMED'; error.resultUncertain = true;
          error.pendingPayload = pending;
          throw error;
        }
        await resolveRecordPendingWrite(entity, fresh, payload.id);
        recordRecovery(entity, payload.id, null);
        if (Object.keys(payload).every(key => key === 'id' || JSON.stringify(payload[key] ?? '') === JSON.stringify(fresh[key] ?? ''))) {
          if (expected) expected.Modified_Time = fresh.Modified_Time || '';
          return { code: 'SUCCESS', status: 'success', details: { id: String(payload.id), Modified_Time: fresh.Modified_Time }, reconciled: true };
        }
        const error = new Error("The previous save is confirmed. Reload this record and review the current values before making another change.");
        error.code = 'CRM_VERSION_CONFLICT'; error.resultUncertain = false;
        throw error;
      }
    }
    if (expected && !simpleServiceStatus) {
      const rejectVersion = message => { const error = new Error(message); error.code = "CRM_VERSION_CONFLICT"; error.resultUncertain = false; throw error; };
      if (!expected.Modified_Time) rejectVersion("The record version is missing. Keep your changes, refresh and review before saving.");
      const fresh = await crmGetRecord(entity, payload.id);
      if (!fresh || String(fresh.id) !== String(payload.id)) rejectVersion('The current record could not be verified. Your entered changes are kept. Try saving again.');
      // Compare the submitted fields, not unrelated changes to the record.
      // This SDK path is NOT an atomic conditional write (see crm/editing-recovery.md).
      const sameTargetFields = Object.keys(payload).every(key => key === 'id' ||
        Object.prototype.hasOwnProperty.call(fresh, key) && Object.prototype.hasOwnProperty.call(expected, key) &&
        JSON.stringify(fresh[key] ?? '') === JSON.stringify(expected[key] ?? ''));
      if (!sameTargetFields) rejectVersion("The values you are editing changed in CRM. Your entered changes are kept. Review the current values before saving.");
    }
    let response;
    {
      try {
        recordRecovery(entity, payload.id, payload);
        recordWriteOwners.set(entity + ':' + payload.id, writeOwner);
      }
      catch (_) { const error = new Error('Save recovery is unavailable. No record write was started.'); error.resultUncertain = false; throw error; }
    }
    try {
      const request = ZOHO.CRM.API.updateRecord({ Entity: entity, APIData: payload, Trigger: options.trigger || ["workflow"] });
      {
        // A late explicit rejection proves that this attempt did not save.
        // A late success still requires readback before another business write.
        const rejectCheckpoint = error => {
          if (error.resultUncertain !== false) return;
          try {
            if (recordWriteOwners.get(entity + ':' + payload.id) === writeOwner &&
                JSON.stringify(recordRecovery(entity, payload.id)) === JSON.stringify(payload)) recordRecovery(entity, payload.id, null);
          } catch (_) { /* Retaining recovery is conservative. */ }
        };
        void Promise.resolve(request).then(value => {
          try { confirmCrmWrite(value, entity, 'update', payload.id); } catch (error) { rejectCheckpoint(error); }
        }, cause => rejectCheckpoint(crmWriteError(cause, entity, 'update')));
      }
      try { response = await boundedCrmRequest(request, options.timeoutMs, true); }
      catch (error) { if (error.code === 'CRM_REQUEST_TIMEOUT') error.pendingRequest = request; throw error; }
    } catch (cause) {
      const error = cause.code === 'CRM_REQUEST_TIMEOUT' ? cause : crmWriteError(cause, entity, "update");
      if (error.resultUncertain === false) recordRecovery(entity, payload.id, null);
      throw error;
    }
    let confirmed;
    try { confirmed = confirmCrmWrite(response, entity, "update", payload?.id); }
    catch (error) { if (error.resultUncertain === false) recordRecovery(entity, payload.id, null); throw error; }
    { try { recordRecovery(entity, payload.id, null); } catch (_) { /* A retained checkpoint can only reconcile the confirmed write. */ } }
    if (expected) expected.Modified_Time = confirmed.details?.Modified_Time || "";
    return confirmed;
  };
  const guardedSave = () => recordEditLocks.write(entity, payload.id, save, { recover: Boolean(options.expectedRecord), owner: writeOwner });
  try {
    if (reconcileOnly) return await save(); // Readback never needs to acquire a write reservation.
    if (simpleServiceStatus) return await save();
    if (entity !== 'Booking_Services') return await guardedSave();
    const record = options.expectedRecord?.Booking?.id ? options.expectedRecord : await crmGetRecord(entity, payload.id);
    const bookingId = record?.Booking?.id;
    if (!bookingId) throw new Error('The service booking could not be verified. Your changes are kept.');
    // Same key as old sync clients: no parallel mechanism that ignores their lock.
    // This short parent reservation also closes the local sync/service race.
    return await recordEditLocks.write('Deals', String(bookingId), async () => {
      await assertBookingServiceOperationAvailable(bookingId);
      const current = await crmGetRecord(entity, payload.id);
      if (String(current?.id) !== String(payload.id) || String(current?.Booking?.id) !== String(bookingId)) {
        const error = new Error('This service changed booking. Your text is kept. Reload and review its current booking before saving.');
        error.code = 'CRM_VERSION_CONFLICT'; error.resultUncertain = false; throw error;
      }
      return guardedSave();
    }, { owner: writeOwner });
  }
  catch (error) {
    if (error.resultUncertain === true) {
      error.pendingPayload ||= recordRecovery(entity, payload.id);
      if (!reconcileOnly && error.pendingPayload) recordWriteOwners.set(entity + ':' + payload.id, writeOwner);
    }
    throw error;
  }
}

async function resolveRecordPendingWrite(entity, record, recordId) {
  const key = entity + ':' + recordId, owner = recordWriteOwners.get(key);
  if (!owner) return; // A checkpoint from an earlier page cannot own a current lease.
  await recordEditLocks.resolvePendingWrite?.(entity, recordId, owner).catch(() => {});
  if (entity === 'Booking_Services' && record?.Booking?.id) await recordEditLocks.resolvePendingWrite?.('Deals', record.Booking.id, owner).catch(() => {});
  recordWriteOwners.delete(key);
}

async function assertBookingServiceOperationAvailable(bookingId) {
  let result = await crmExecuteFunction('widget_workflowrecovery', { requestBody: JSON.stringify({ action: 'status', bookingId: String(bookingId) }) });
  for (let depth = 0; depth < 8; depth++) {
    if (typeof result === 'string') { result = JSON.parse(result); continue; }
    if (!result || result.success === false || result.error === true || result.status === 'error' ||
        result.code && result.code !== 'SUCCESS') break;
    if (result.details?.output === undefined) break;
    result = result.details.output;
  }
  if (!result || !Array.isArray(result.operations) || result.success === false || result.error === true) {
    throw new Error('The booking operation status could not be checked. Your changes are kept. Check Pending operations before saving.');
  }
  const operation = result.operations.find(op => workflowBlocksResources(op, ['services']));
  if (operation) {
    const error = new Error(operation.may_be_running
      ? 'A booking operation may still be updating services. Your changes are kept. Check Pending operations before saving.'
      : 'A booking operation has unfinished service changes. Your changes are kept. Check Pending operations and recover it before saving.');
    error.code = 'BOOKING_OPERATION_PENDING'; error.resultUncertain = false; error.recovery = operation;
    throw error;
  }
}

function unwrapCrmWrite(value) {
  for (let depth = 0; depth < 8; depth++) {
    if (typeof value === "string") {
      try { value = JSON.parse(value); } catch (_) { return value; }
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    // An explicit envelope error overrides any nested success.
    if (String(value.status || "").toLowerCase() === "error" ||
        (value.code && String(value.code).toUpperCase() !== "SUCCESS")) return value;
    const nested = value.responseJSON ?? value.responseText ?? value.response ?? value.body ?? value.data ?? value.records;
    if (nested == null) return value;
    value = nested;
  }
  return null;
}

function crmWriteError(source, entity, action) {
  let result = unwrapCrmWrite(source);
  if (Array.isArray(result)) result = result.find(item => String(item?.status).toLowerCase() === "error" || (item?.code && String(item.code).toUpperCase() !== "SUCCESS")) || result[0];
  const explicit = result && typeof result === "object" && String(result.status || "").toLowerCase() === "error";
  const error = new Error(explicit ? formatCrmCreateError(result, entity, action) : entity + ": CRM did not confirm the " + action + ". Check CRM before trying again.");
  error.code = explicit ? result.code || "CRM_WRITE_REJECTED" : "CRM_WRITE_UNCONFIRMED";
  error.details = explicit ? result.details || {} : {};
  error.resultUncertain = !explicit;
  error.cause = source;
  return error;
}

function confirmCrmWrite(response, entity, action, expectedId) {
  const value = unwrapCrmWrite(response);
  const results = Array.isArray(value) ? value : [value];
  // These adapters write one record. Do not hide extra or mixed results.
  if (results.length !== 1) throw crmWriteError(response, entity, action);
  const result = results[0];
  const id = result?.details?.id || result?.id;
  if (!result || String(result.code || "").toUpperCase() !== "SUCCESS" ||
      (result.status != null && String(result.status).toLowerCase() !== "success") ||
      !id || (expectedId != null && String(id) !== String(expectedId))) {
    throw crmWriteError(response, entity, action);
  }
  return result;
}

export function formatCrmCreateError(error, entity, action = "create") {
  let source = error;
  for (let depth = 0; depth < 8; depth += 1) {
    if (typeof source === "string") {
      try { source = JSON.parse(source); } catch (_) { break; }
    }
    if (!source || typeof source !== "object") break;
    const nested = source.responseJSON || source.responseText || source.response || source.body || source.data;
    if (Array.isArray(source)) { source = source[0]; continue; }
    if (nested) { source = nested; continue; }
    break;
  }
  const message = source?.message || (typeof source === "string" ? source : "") || error?.message || "CRM could not " + action + " the record.";
  const code = source?.code ? " [" + source.code + "]" : "";
  const details = source?.details;
  const field = details?.api_name || details?.field?.api_name;
  const expected = details?.expected_data_type;
  return entity + ": " + message + code + (field ? " Field: " + field + "." : "") + (expected ? " Expected type: " + expected + "." : "");
}

export async function crmCreateRecord(entity, payload) {
  let response;
  try {
    response = await ZOHO.CRM.API.insertRecord({ Entity: entity, APIData: payload, Trigger: ["workflow"] });
  } catch (error) {
    throw crmWriteError(error, entity, "create");
  }
  return confirmCrmWrite(response, entity, "create");
}

export async function crmExecuteFunction(functionName, args, options = {}) {
  // Zoho supplies this reserved identity context. Never serialize a caller's
  // replacement into the request, including case variants of the reserved key.
  if (Object.keys(args || {}).some(key => key.toLowerCase() === "crmapirequest")) {
    throw new Error("The authenticated CRM context must be supplied by Zoho. Reload the widget.");
  }
  const privateOperations = ["comm_reconcilecommunicationdelivery", "servicepax_manage", "widget_workflowrecovery", "reviewnotes_repair"];
  const execute = async () => {
    // Preparation runs INSIDE the short write reservation, never when opening a form.
    if (options.prepareArgs) {
      args = await options.prepareArgs(args);
      if (args === null) return { success: true, unchanged: true };
    }
    const request = functionName === "widget_workflowrecovery"
    ? executeWorkflowOperation(ZOHO.CRM, JSON.parse(args?.requestBody || "{}"), options)
    : ["syncprojectfromezus", "sync_runprojectfromezus"].includes(functionName)
      ? executeSimpleSync(ZOHO.CRM, functionName, args, options)
      : ZOHO.CRM.FUNCTIONS.execute(privateOperations.includes(functionName) ? "widget_recordlease" : functionName, {
    arguments: JSON.stringify(privateOperations.includes(functionName)
      ? { action: "widget_operation", requestBody: JSON.stringify({ ...(args || {}), operation: functionName }) }
      : args || {})
  });
    return ["comm_sendcommunicationdraft", "comm_reconcilecommunicationdelivery"].includes(functionName)
      ? boundedCrmRequest(request, 60000, true) : request;
  };
  const guarded = ["comm_updatecommunicationdraft", "comm_updatecommunicationservices", "comm_regeneratedraftforcommunication", "comm_deletecommunication", "comm_sendcommunicationdraft", "comm_reconcilecommunicationdelivery"];
  if (guarded.includes(functionName) && args?.communicationId) return recordEditLocks.write("Communications", String(args.communicationId), execute);
  if (functionName === "reviewnotes_repair" && args?.bookingId) return recordEditLocks.write("Deals", String(args.bookingId), execute);
  if (functionName === "widget_workflowrecovery") {
    const request = JSON.parse(args?.requestBody || "{}");
    if (["resume", "prepare_start", "assignment_start", "review", "stop"].includes(request.action) && request.bookingId) return recordEditLocks.write("Deals", String(request.bookingId), execute);
  }
  if (functionName === "blueprint_executetransition") {
    if (!args?.moduleApiName || !args?.recordId) throw new Error("The workflow target is missing. Reload the booking before continuing.");
    return recordEditLocks.write(args.moduleApiName, String(args.recordId), () => executeNativeBlueprint(args, undefined, options));
  }
  const bookingFunctions = ["createprojectinezuswithprefix", "createprojectinezus_1", "syncprojectfromezus", "sync_runprojectfromezus", "sendfullbookingtoaxus"];
  if (bookingFunctions.includes(functionName) && args?.bookingId) return recordEditLocks.write("Deals", String(args.bookingId), execute);
  return execute();
}

function readCrmMoreRecords(response) {
  let value = response;
  for (let depth = 0; depth < 8; depth++) {
    if (typeof value === "string") { try { value = JSON.parse(value); } catch (_) { return null; } }
    if (!value || typeof value !== "object") return null;
    if (typeof value.info?.more_records === "boolean") return value.info.more_records;
    value = value.responseJSON ?? value.responseText ?? value.response ?? value.body;
  }
  return null;
}

function readCrmRecords(response) {
  let value = response;
  for (let depth = 0; depth < 8; depth++) {
    if (typeof value === "string") {
      try { value = JSON.parse(value); } catch (_) { break; }
    }
    if (!value || typeof value !== "object") break;
    if (String(value.status || "").toLowerCase() === "error" ||
        (value.code && !["SUCCESS", "NO_CONTENT"].includes(String(value.code).toUpperCase()))) {
      const error = new Error(value.message || String(value.code) || "CRM could not complete the search.");
      error.code = value.code || "CRM_READ_FAILED";
      error.details = value.details || {};
      throw error;
    }
    const httpStatus = Number(value.statusCode ?? value.responseCode ?? value.status);
    if (httpStatus >= 400) {
      const error = new Error(value.message || "CRM search failed (HTTP " + httpStatus + ").");
      error.code = "HTTP_" + httpStatus;
      throw error;
    }
    const records = Array.isArray(value) ? value : Array.isArray(value.data) ? value.data : Array.isArray(value.records) ? value.records : null;
    if (records) {
      const failure = records.find(row => row && String(row.status).toLowerCase() === "error" && row.code);
      if (failure) { const error = new Error(failure.message || failure.code); error.code = failure.code; error.details = failure.details || {}; throw error; }
      return records;
    }
    if (httpStatus === 204 || String(value.code).toUpperCase() === "NO_CONTENT") return [];
    const nested = value.responseJSON ?? value.responseText ?? value.response ?? value.body;
    if (nested == null) break;
    value = nested;
  }
  const error = new Error("CRM did not return a valid search result. Try again; no empty result was confirmed.");
  error.code = "CRM_READ_UNCONFIRMED";
  throw error;
}
