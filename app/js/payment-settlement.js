import { simplifyErrorMessage } from "./app-feedback.js";
import { crmGetRecord, crmExecuteFunction } from "./api.js";

const lookupId = value => String(value?.id || "").trim();

// Always read CRM: services cached before synchronization may lack their new lookup.
export async function resolvePaymentSettlement(bookingId, supplierId, services, deps = {}) {
  const read = deps.read || crmGetRecord;
  const execute = deps.execute || crmExecuteFunction;
  const pause = deps.pause || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const waiting = deps.waiting || (() => {});
  const deadline = Date.now() + (deps.timeoutMs || 90000);
  async function bounded(operation) {
    let timer;
    try {
      return await Promise.race([operation, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("La preparación está tardando más de lo esperado. El registro no ha continuado. Vuelve a intentarlo en unos momentos.")), Math.max(1, deadline - Date.now()));
      })]);
    } finally { clearTimeout(timer); }
  }
  async function inspect() {
    if (!services.length) throw new Error("Selecciona al menos un servicio.");
    const records = [];
    for (const service of services) {
      const record = await bounded(read("Booking_Services", service.id));
      if (String(record?.id || "") !== String(service.id) || lookupId(record.Booking) !== String(bookingId) || lookupId(record.Supplier) !== String(supplierId)) {
        throw new Error("No se pudo verificar el viaje y proveedor de los servicios. Actualiza el viaje antes de continuar.");
      }
      records.push(record);
    }
    const ids = records.map(record => lookupId(record.Supplier_Settlement));
    if (ids.some(id => !id)) return null;
    if (new Set(ids).size !== 1) return null;
    const settlement = await bounded(read("Supplier_Settlements", ids[0]));
    if (String(settlement?.id || "") !== ids[0] || lookupId(settlement.Booking) !== String(bookingId) || lookupId(settlement.Supplier) !== String(supplierId) || settlement.Settlement_Type !== "Supplier Services") return null;
    return ids[0];
  }
  let id = await inspect();
  if (id) return id;
  waiting();
  for (;;) {
    const response = await bounded(execute("recalculatesuppliersettlementsforbooking", { bookingId: "recover:" + bookingId }));
    let output = response?.details?.output;
    if (typeof output === "string") { try { output = JSON.parse(output); } catch (_) { output = null; } }
    const busy = output?.error === true && /already running|Recovery blocked by recent modification|Recovery blocked by lock expiry/i.test(output.message || "");
    if (output?.error !== false && !busy) throw new Error(output?.message || "No se pudo confirmar la preparación de los pagos del proveedor.");
    // A lookup can appear before totals and queue reconciliation finish.
    // Keep the modal open until the calculation itself confirms success.
    if (busy) {
      await bounded(pause(3000));
      continue;
    }
    // Allow a short propagation delay after the confirmed recalculation.
    // Only reread here: never repeat the recalculation or create a payment
    // merely because an association is still missing or inconsistent.
    for (let attempt = 0; attempt < 3; attempt++) {
      id = await inspect();
      if (id) return id;
      if (attempt < 2) await bounded(pause(1000));
    }
    throw new Error("No se pudo vincular correctamente los servicios con los pagos del proveedor. Contacta con Administración para poder continuar.");
  }
}

export async function requirePaymentSettlement(bookingId, supplierId, services) {
  const dialog = document.createElement("dialog");
  dialog.className = "payment-settlement-dialog";
  dialog.innerHTML = '<h3>Preparando el registro</h3><div class="payment-settlement-progress" role="status" aria-live="polite"><span class="booking-browser-sync-spinner" aria-hidden="true"></span><p data-message>Faltaba vincular correctamente los servicios con la información de pagos del proveedor. Estamos corrigiéndolo; puede tardar unos segundos. Después continuaremos con tu registro automáticamente. No cierres esta ventana.</p></div><button type="button" class="button tertiary compact" hidden>Cerrar</button>';
  let failed = false;
  dialog.addEventListener("cancel", event => { if (!failed) event.preventDefault(); });
  dialog.addEventListener("close", () => dialog.remove());
  dialog.querySelector("button").addEventListener("click", () => dialog.close());
  function show() {
    if (!dialog.isConnected) { document.body.appendChild(dialog); dialog.showModal(); }
  }
  try {
    const id = await resolvePaymentSettlement(bookingId, supplierId, services, { waiting: show });
    dialog.remove();
    return id;
  } catch (error) {
    failed = true;
    show();
    dialog.querySelector("h3").textContent = "No se pudo completar la preparación";
    dialog.querySelector(".booking-browser-sync-spinner").hidden = true;
    dialog.querySelector("[role=status]").setAttribute("role", "alert");
    // Keep provider diagnostics as the cause; users need the next step rather
    // than function names, job IDs or accounting terminology.
    const notice = new Error("No hemos podido preparar los pagos del proveedor. El registro no ha continuado. Vuelve a intentarlo en unos momentos; si vuelve a ocurrir, contacta con Administración.");
    notice.cause = error;
    notice.code = "PAYMENT_PREPARATION_FAILED";
    dialog.querySelector("[data-message]").textContent = simplifyErrorMessage(notice.message);
    const close = dialog.querySelector("button");
    close.hidden = false;
    close.focus();
    throw notice;
  }
}
