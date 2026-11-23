// Executable v2 audit contract. No CRM writes and no inference of Ezus authorship.
// The server adapter must supply authenticated identities and durable receipts.
export const SYNC_AUDIT_VERSION = 2;
// Activity_Logs.Name is unique as well as Audit_Key. Keep the full key so
// intent/result events and their individual fragments cannot share a name.
export function auditRecordName(auditKey) {
  if (!/^[a-f0-9]{64}$/.test(auditKey)) throw new Error("A complete SHA-256 audit key is required");
  return "Sync audit v2 - " + auditKey;
}
// Actual Booking_Services API names verified against CRM metadata, 2026-11-17.
// Formula outputs are compared as numbers, never recomputed as writer evidence.
export const SERVICE_AUDIT_FIELDS = Object.freeze({
  Name: "text", Supplier: "lookup", Service: "lookup", Supplier_Name: "text",
  Ezus_Item_Reference: "text", Ezus_Step_Reference: "text", Ezus_Product_Reference: "text", Ezus_Supplier_Reference: "text",
  Purchase_Price: "currency", Sales_Price: "currency", Quantity: "integer", Currency: "picklist",
  Total_Purchase_Price: "currency", Total_Sales_Price: "currency", Final_Purchase_Cost: "currency",
  Service_Date: "date", Service_Date_Time: "datetime", Pickup_Date: "datetime", Dropoff_Date: "datetime",
  Hotel_Check_In: "date", Hotel_Check_Out: "date", Status: "picklist", Status_EZUS: "picklist", Delete: "boolean",
  Service_Notes: "textarea", Item_Notes: "textarea", Important_Notes: "textarea", Product_Description: "textarea"
});
const own = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
const clone = value => JSON.parse(JSON.stringify(value));

// Exact decimal comparison: do not round away differences or pass IDs through Number.
export function auditDecimal(value) {
  const match = String(value).match(/^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
  if (!match) throw new Error("Invalid decimal");
  const exponent = Number(match[4] || 0);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 1000) throw new Error("Decimal exponent out of range");
  let digits = (match[2] + (match[3] || "")).replace(/^0+/, "") || "0";
  let scale = (match[3] || "").length - exponent;
  while (digits.endsWith("0") && scale > 0) { digits = digits.slice(0, -1); scale--; }
  if (!digits || /^0+$/.test(digits)) return "0";
  if (scale < 0) { digits += "0".repeat(-scale); scale = 0; }
  if (scale >= digits.length) digits = "0".repeat(scale - digits.length + 1) + digits;
  const result = scale ? digits.slice(0, -scale) + "." + digits.slice(-scale) : digits;
  return (match[1] === "-" ? "-" : "") + result;
}

export function normalizeAuditValue(value, type) {
  if (value === null || value === "") return { state: "empty", value };
  if (value === undefined) return { state: "not_retrieved" };
  try {
    if (typeof value === "string" && value.includes("ZCRMTAREA")) throw new Error("CRM returned a long-text placeholder");
    let normalized;
    if (["currency", "integer", "double", "decimal", "number"].includes(type)) {
      normalized = auditDecimal(value);
      if (type === "integer" && normalized.includes(".")) throw new Error("Invalid integer");
    } else if (["lookup", "userlookup", "ownerlookup"].includes(type)) {
      const id = typeof value === "object" ? value.id : value;
      if (typeof id !== "string" || !/^\d+$/.test(id)) throw new Error("Lookup ID is missing or unsafe");
      normalized = id;
    } else if (type === "boolean") {
      if (![true, false, "true", "false"].includes(value)) throw new Error("Invalid boolean");
      normalized = value === true || value === "true";
    } else if (type === "date") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
          new Date(value).toISOString().slice(0, 10) !== value) throw new Error("Invalid date");
      normalized = value;
    } else if (type === "datetime") {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
          !Number.isFinite(Date.parse(value))) throw new Error("Timezone required");
      if (normalizeAuditValue(value.slice(0, 10), "date").state === "invalid" ||
          Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59 || Number(value.slice(17, 19)) > 59) throw new Error("Invalid datetime");
      normalized = new Date(value).toISOString();
    } else if (type === "multiselectpicklist") {
      if (!Array.isArray(value) || value.some(v => typeof v !== "string")) throw new Error("Invalid multiselect");
      normalized = [...new Set(value)].sort();
    } else if (["text", "textarea", "picklist", "email", "website", "time"].includes(type)) {
      if (typeof value !== "string") throw new Error("Invalid text");
      normalized = value; // Whitespace and case in notes may be meaningful.
    } else throw new Error("Unsupported field type");
    return { state: "value", value: clone(value), normalized };
  } catch (error) { return { state: "invalid", value: clone(value), reason: error.message }; }
}

// `retrieved` is the verified projection, never inferred from the requested fields.
// `absent` is explicit evidence of absence; an omitted API key is not evidence of empty.
export function auditField(snapshot, field, type) {
  if (!snapshot || snapshot.verified !== true || !snapshot.retrieved?.includes(field)) return { state: "not_retrieved" };
  if (!own(snapshot.record, field)) return { state: snapshot.absent?.includes(field) ? "absent" : "not_retrieved" };
  return normalizeAuditValue(snapshot.record[field], type);
}

function comparable(cell) { return ["value", "empty"].includes(cell.state); }
function equal(a, b) {
  if (a.state === "empty" && b.state === "empty") return true;
  return a.state === b.state && JSON.stringify(a.normalized) === JSON.stringify(b.normalized);
}

export function compareAuditFields(before, after, schema, { created = false } = {}) {
  return Object.entries(schema).flatMap(([field, type]) => {
    const previous = created ? { state: "record_absent" } : auditField(before, field, type);
    const next = auditField(after, field, type);
    if (!created && comparable(previous) && comparable(next) && equal(previous, next)) return [];
    return [{ field, before: previous, after: next,
      certainty: comparable(next) && (created || comparable(previous)) ? "confirmed" : "unverified" }];
  });
}

// Only the executed writer supplies a mutation. Missing source rows never create deletes.
export function buildAuditMutation({ operationId, attemptId, module, recordId, references = {}, kind,
  origin, detectedAt, initiator = null, executor = null, originalChange = null, process, options = {},
  before, requested, after, schema, receipt }) {
  if (!operationId || !attemptId || !recordId || !process || !["Deals", "Booking_Services", "Booking_Steps"].includes(module) ||
      !["create", "update", "delete", "deactivate"].includes(kind) || !["ezus_import", "crm_direct", "automation"].includes(origin)) {
    throw new Error("Incomplete audit mutation identity");
  }
  if (normalizeAuditValue(detectedAt, "datetime").state !== "value") throw new Error("Detection timestamp required");
  const confirmed = receipt?.confirmed === true && String(receipt.recordId) === String(recordId) &&
    ["write_response", "read_after_write"].includes(receipt.evidence);
  const failure = receipt?.rejected === true && !confirmed;
  const changes = kind === "delete" || failure ? [] : compareAuditFields(before, after, schema, { created: kind === "create" && confirmed });
  const requestedFields = Object.keys(requested || {});
  const original = originalChange?.evidenceRef && originalChange?.author && originalChange?.changedAt &&
    normalizeAuditValue(originalChange.changedAt, "datetime").state === "value" ? clone(originalChange) : null;
  return {
    version: SYNC_AUDIT_VERSION, operationId: String(operationId), attemptId: String(attemptId),
    mutationId: [operationId, process, module, recordId, kind].join(":"),
    module, recordId: String(recordId), references: clone(references), kind, origin, detectedAt,
    initiator: clone(initiator), executor: clone(executor), originalChange: original,
    process, options: clone(options), requested: clone(requested || {}),
    outcome: confirmed ? "confirmed" : failure ? "failed" : "uncertain",
    receipt: clone(receipt || {}), changes,
    // A later read proves an observation, not who caused a divergent value.
    applied: changes.filter(c => c.certainty === "confirmed" && confirmed),
    requestedButUnverified: requestedFields.filter(field => !confirmed || !comparable(auditField(after, field, schema[field]))),
    divergence: requestedFields.filter(field => {
      const observed = auditField(after, field, schema[field]);
      const intended = normalizeAuditValue(requested[field], schema[field]);
      return comparable(observed) && comparable(intended) && !equal(observed, intended);
    })
  };
}

export function summarizeAuditOperation(mutations, { complete = false, readsComplete = false } = {}) {
  const uncertain = mutations.some(m => m.outcome !== "failed" && (m.outcome === "uncertain" || m.divergence.length || m.requestedButUnverified.length || m.changes.some(c => c.certainty !== "confirmed")));
  const confirmed = [...new Map(mutations.filter(m => m.outcome === "confirmed").map(m => [m.mutationId, m])).values()];
  const failures = mutations.some(m => m.outcome === "failed");
  const changed = confirmed.filter(m => m.kind === "create" || m.kind === "delete" || m.applied.length);
  const status = uncertain ? "uncertain" : failures ? (confirmed.length ? "partial" : "failed") :
    !complete || !readsComplete ? "partial" : changed.length ? "completed" : "no_changes";
  return { version: SYNC_AUDIT_VERSION, status,
    servicesCreated: changed.filter(m => m.module === "Booking_Services" && m.kind === "create").length,
    servicesModified: changed.filter(m => m.module === "Booking_Services" && ["update", "deactivate"].includes(m.kind)).length,
    servicesDeleted: changed.filter(m => m.module === "Booking_Services" && m.kind === "delete").length,
    confirmedMutations: changed.length, attempts: mutations.map(m => m.attemptId) };
}

// Preserve complete JSON including long notes across independent persistent rows.
// The adapter must commit/reconcile each unique Audit_Key and verify all parts.
export function splitAuditEvidence(detail, key, maxLength = 32000) {
  if (!key || maxLength < 512 || maxLength > 32000) throw new Error("Invalid evidence bounds");
  const json = JSON.stringify(detail);
  const fragments = [];
  let offset = 0;
  while (offset < json.length) {
    let low = 1, high = Math.min(json.length - offset, maxLength), accepted = 0;
    while (low <= high) {
      const size = Math.floor((low + high) / 2);
      const envelope = { version: 2, key, index: fragments.length, fragment: json.slice(offset, offset + size) };
      if (JSON.stringify(envelope).length <= maxLength) { accepted = size; low = size + 1; } else high = size - 1;
    }
    if (!accepted) throw new Error("Evidence key exceeds capacity");
    // Avoid splitting UTF-16 surrogate pairs.
    if (accepted > 1 && /[\uD800-\uDBFF]/.test(json[offset + accepted - 1])) accepted--;
    fragments.push({ version: 2, key, index: fragments.length, fragment: json.slice(offset, offset + accepted) });
    offset += accepted;
  }
  return { manifest: { version: 2, key, parts: fragments.length, characters: json.length, truncated: false }, fragments };
}

export function joinAuditEvidence(manifest, fragments) {
  if (manifest.version !== 2 || fragments.length !== manifest.parts || manifest.parts < 1) throw new Error("Incomplete audit evidence");
  const sorted = [...fragments].sort((a, b) => a.index - b.index);
  if (sorted.some((part, index) => part.version !== 2 || part.key !== manifest.key || part.index !== index)) throw new Error("Inconsistent audit evidence");
  const json = sorted.map(part => part.fragment).join("");
  if (json.length !== manifest.characters) throw new Error("Truncated audit evidence");
  return JSON.parse(json);
}

// A retry must use the same content key. Never blindly retry a lost create response.
export async function persistAuditEvidence(adapter, key, payload) {
  const existing = await adapter.find(key);
  if (existing) {
    if (existing.confirmed !== true || JSON.stringify(existing.payload) !== JSON.stringify(payload)) throw new Error("Audit key conflict or uncertain evidence");
    return existing;
  }
  const result = await adapter.create(key, clone(payload));
  if (result?.confirmed !== true || result.key !== key) throw new Error("Audit persistence uncertain; reconcile before retry");
  return result;
}

// An explicit EOF is required. API errors, duplicate IDs and exhausted bounds
// must never become an empty snapshot that could authorize removals.
export async function readCompleteAuditPages(fetchPage, { maxPages = 100, belongsTo = () => true } = {}) {
  const records = [], ids = new Set(), cursors = new Set();
  let cursor = null;
  for (let page = 0; page < maxPages; page++) {
    const response = await fetchPage(cursor);
    if (response?.verified !== true || !Array.isArray(response.records) || typeof response.more !== "boolean") throw new Error("Unverified audit page");
    for (const record of response.records) {
      if (typeof record.id !== "string" || !record.id || ids.has(record.id) || !belongsTo(record)) throw new Error("Inconsistent audit snapshot");
      ids.add(record.id); records.push(clone(record));
    }
    if (!response.more) return { verified: true, complete: true, records };
    if (!response.next || cursors.has(response.next)) throw new Error("Incomplete audit pagination");
    cursor = response.next; cursors.add(cursor);
  }
  throw new Error("Audit pagination bound reached");
}

function decimalParts(value) {
  const normalized = auditDecimal(value);
  return { digits: BigInt(normalized.replace(".", "")), scale: normalized.split(".")[1]?.length || 0 };
}

function subtractDecimal(after, before) {
  const a = decimalParts(after), b = decimalParts(before), scale = Math.max(a.scale, b.scale);
  const delta = a.digits * 10n ** BigInt(scale - a.scale) - b.digits * 10n ** BigInt(scale - b.scale);
  return auditDecimal(delta.toString() + "e-" + scale);
}

const labels = { Purchase_Price: "Coste unitario", Sales_Price: "Venta unitaria", Quantity: "Cantidad",
  Total_Purchase_Price: "Total de compra", Total_Sales_Price: "Total de venta", Supplier: "Proveedor",
  Service: "Producto", Service_Date: "Fecha del servicio", Service_Date_Time: "Fecha y hora del servicio",
  Status_EZUS: "Estado Ezus", Status: "Estado", Service_Notes: "Notas del servicio", Item_Notes: "Notas de la línea" };

export function describeAuditMutation(mutation) {
  if (mutation.outcome !== "confirmed") return [mutation.outcome === "failed" ? "Escritura rechazada." : "Resultado de escritura incierto; revisar antes de reintentar."];
  if (mutation.kind === "delete") return ["Baja confirmada del registro " + mutation.recordId + "."];
  const display = cell => cell.state === "empty" ? "vacío" : cell.state !== "value" ? "desconocido" :
    typeof cell.value === "object" && !Array.isArray(cell.value) ? (cell.value.name || "Sin nombre") + " [" + cell.normalized + "]" : String(cell.value);
  const lines = mutation.applied.map(change => (labels[change.field] || change.field) + ": " +
    (mutation.kind === "create" ? display(change.after) : display(change.before) + " → " + display(change.after)) + ".");
  if (mutation.kind === "create") lines.unshift("Nueva línea " + mutation.recordId + ". Valores iniciales confirmados:");
  if (mutation.changes.some(c => c.certainty !== "confirmed")) lines.push("Hay campos sin comparación verificable; no se conoce su antes o su después.");
  if (mutation.divergence.length) lines.push("Valores observados distintos de los solicitados: " + mutation.divergence.join(", ") + ". Su causa no está acreditada.");
  return lines.length ? lines : ["Sin cambios reales confirmados."];
}

// Deltas from observed CRM totals only. Never force project-level reconciliation,
// or infer totals from price*quantity where adjustments/formulas may intervene.
export function auditEconomicDelta(before, after) {
  const result = {};
  for (const field of ["Purchase_Price", "Sales_Price", "Quantity", "Total_Purchase_Price", "Total_Sales_Price"]) {
    const type = field === "Quantity" ? "integer" : "currency";
    const a = auditField(before, field, type), b = auditField(after, field, type);
    result[field] = a.state === "value" && b.state === "value" ? subtractDecimal(b.normalized, a.normalized) : null;
  }
  return result;
}
