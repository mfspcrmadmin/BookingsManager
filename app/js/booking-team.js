import { crmGetRecord, crmGetAllRecords, crmUpdateRecord } from "./api.js";
import { escapeHtml, getLookupName } from "./utils.js";
import { enhanceLookup } from "./interface-system.js";

const AUTO_ROLES = { Accounting_Rep: "Accounting", Guest_Relations_Rep: "Guest relations", Hour_Rep: "24h" };
const id = value => String(value && typeof value === "object" ? value.id || "" : value || "").trim();
const active = row => row.Status === "Active" && (!row.Record_Status__s || row.Record_Status__s === "Available");
const eligible = (row, role) => active(row) && /^\d+$/.test(id(row.User_ID)) && (role === "Owner" ? row.Role && row.Role !== "N/A" :
  role === "Sales_Rep" ? ["Sales Rep", "Sales-Reservations Rep"].includes(row.Role) : ["Reservations Rep", "Sales-Reservations Rep"].includes(row.Role));

export async function loadTeamRelationships() {
  const records = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await crmGetAllRecords("User_Relationships", page, 200, {
      fields: "User_ID,Full_Name,User_Alias,Role,Status,Record_Status__s,Accounting_Rep,Guest_Relations_Rep,Hour_Rep"
    });
    records.push(...batch);
    if (batch.length < 200) return records;
  }
  throw new Error("The full team directory could not be loaded.");
}

export function resolveReservationGuestRelations(reservationRep, records) {
  const selected = id(reservationRep);
  if (!selected) return null;
  const matches = records.filter(row => id(row.User_ID) === selected && eligible(row, "Reservation_Rep"));
  if (matches.length !== 1) throw new Error("Select a valid reservations rep. Review User Relationships.");
  const guest = matches[0].Guest_Relations_Rep;
  if (guest && !/^\d+$/.test(id(guest))) throw new Error("The reservations rep's Guest relations assignment is invalid. Review User Relationships.");
  return id(guest) ? { id: id(guest) } : null;
}

export function buildBookingTeamPayload(booking, values, records) {
  const payload = { id: id(booking.id) };
  for (const field of ["Owner", "Sales_Rep", "Reservation_Rep"]) {
    const selected = id(values[field]);
    // Keep an existing inactive assignment until the user explicitly replaces it.
    if (selected === id(booking[field])) continue;
    if (field === "Reservation_Rep" && !selected) { payload[field] = null; continue; }
    const matches = records.filter(row => id(row.User_ID) === selected && eligible(row, field));
    if (matches.length !== 1) throw new Error("Select a valid " + ({ Owner: "owner", Sales_Rep: "sales rep", Reservation_Rep: "reservations rep" })[field] + ".");
    payload[field] = { id: selected };
  }
  const sales = records.find(row => id(row.User_ID) === id(values.Sales_Rep) && eligible(row, "Sales_Rep"));
  if (sales) {
    for (const field of ["Accounting_Rep", "Hour_Rep"]) {
      if (sales[field] && !/^\d+$/.test(id(sales[field]))) throw new Error("The sales rep's assigned team is invalid. Review User Relationships.");
      payload[field] = id(sales[field]) ? { id: id(sales[field]) } : null;
    }
  }
  if (id(values.Reservation_Rep) !== id(booking.Reservation_Rep)) {
    payload.Guest_Relations_Rep = resolveReservationGuestRelations(values.Reservation_Rep, records);
  }
  return payload;
}

function openTeamSavingPopup(checking = false) {
  const popup = document.createElement("dialog");
  popup.className = "team-saving-popup";
  popup.setAttribute("aria-labelledby", "team-saving-title");
  popup.setAttribute("aria-describedby", "team-saving-description");
  popup.setAttribute("aria-busy", "true");
  popup.innerHTML = '<div role="status" aria-live="polite"><span class="team-spinner" aria-hidden="true"></span><h2 id="team-saving-title">' + (checking ? 'Checking saved team…' : 'Saving trip team…') + '</h2><p id="team-saving-description">' + (checking ? 'We are confirming the team saved in CRM.' : 'Updating the trip team and confirming your changes.') + '</p></div>';
  popup.addEventListener("cancel", event => event.preventDefault());
  document.body.append(popup);
  popup.showModal();
  return () => { if (popup.open) popup.close(); popup.remove(); };
}

export function openBookingTeamDialog({ bookingId, isCurrent, onSaved }) {
  if (document.querySelector(".booking-team-dialog")) return;
  const previousFocus = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "booking-team-dialog";
  dialog.setAttribute("aria-labelledby", "booking-team-title");
  dialog.innerHTML = '<form><header><div><span class="team-eyebrow">TRIP MANAGEMENT</span><h2 id="booking-team-title">Edit trip team</h2><p data-context></p></div><button type="button" class="team-dismiss" data-close aria-label="Close dialog">&times;</button></header><div class="team-body"><div class="team-loading" role="status"><span class="team-spinner" aria-hidden="true"></span>Loading trip team…</div><div data-fields hidden>' +
    [["Owner", "Booking owner"], ["Sales_Rep", "Sales rep"], ["Reservation_Rep", "Reservations rep"]].map(([key, label]) => '<label class="team-field"><span>' + label + '</span><select name="' + key + '"' + (key !== "Reservation_Rep" ? ' required' : '') + '></select></label>').join("") +
    '<section class="team-auto"><h3>Associated team</h3><p>Guest relations follows Reservations rep. Accounting and 24h follow Sales rep.</p><dl data-preview></dl></section></div><p data-status role="status" aria-live="polite"></p></div><footer><button type="button" class="button tertiary compact" data-close>Cancel</button><button type="submit" class="button compact" data-save disabled>Save team</button></footer></form>';
  document.body.append(dialog);
  const form = dialog.querySelector("form"), status = dialog.querySelector("[data-status]"), save = dialog.querySelector("[data-save]");
  const loading = dialog.querySelector(".team-loading"), fields = dialog.querySelector("[data-fields]");
  let busy = false, booking, records, closed = false, writeConfirmed = false, pendingPayload;
  const assertCurrent = () => { if (!isCurrent() || closed) throw new Error("The selected booking changed. Reopen the team editor."); };
  dialog.querySelectorAll("[data-close]").forEach(button => button.onclick = () => { if (!busy) dialog.close(); });
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    closed = true; dialog.remove();
    if (previousFocus?.isConnected) previousFocus.focus();
    else document.querySelector("[data-edit-booking-team]")?.focus();
  });
  const values = () => Object.fromEntries(new FormData(form));
  const preview = () => {
    const selected = records.find(row => id(row.User_ID) === values().Sales_Rep && eligible(row, "Sales_Rep"));
    const team = { ...(selected || booking), Guest_Relations_Rep: booking.Guest_Relations_Rep };
    if (values().Reservation_Rep !== id(booking.Reservation_Rep)) {
      const reservations = records.find(row => id(row.User_ID) === values().Reservation_Rep && eligible(row, "Reservation_Rep"));
      team.Guest_Relations_Rep = reservations?.Guest_Relations_Rep || null;
    }
    dialog.querySelector("[data-preview]").innerHTML = Object.entries(AUTO_ROLES).map(([field, label]) => '<div><dt>' + label + '</dt><dd>' + escapeHtml(getLookupName(team[field]) || "Not assigned") + '</dd></div>').join("");
  };
  form.addEventListener("change", preview);
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || save.disabled) return;
    const entered = values();
    busy = true;
    form.querySelectorAll("button, select").forEach(control => control.disabled = true);
    dialog.setAttribute("aria-busy", "true");
    status.textContent = "";
    let closeSavingPopup;
    try {
      closeSavingPopup = openTeamSavingPopup(Boolean(pendingPayload || writeConfirmed));
      assertCurrent();
      const payload = pendingPayload || buildBookingTeamPayload(booking, entered, await loadTeamRelationships());
      assertCurrent();
      if (!writeConfirmed) {
        // Same guarded writer and pending-write reconciliation used by other booking edits.
        pendingPayload = payload;
        // Legacy assignment workflows derive Accounting/24h from Owner. This
        // explicit editor derives them from Sales, and saves all fields together.
        await crmUpdateRecord("Deals", payload, { expectedRecord: booking, trigger: [] });
        writeConfirmed = true;
      }
      const fresh = await crmGetRecord("Deals", bookingId);
      if (id(fresh?.id) !== bookingId || !Object.keys(payload).every(field => field === "id" || id(fresh[field]) === id(payload[field]))) {
        throw new Error("The saved team could not be verified. Refresh the booking before making another change.");
      }
      assertCurrent();
      closeSavingPopup();
      onSaved(fresh);
      dialog.close();
    } catch (error) {
      status.textContent = (writeConfirmed ? "The save was accepted. " : "") + (error.message || "Could not save the trip team.");
      if (error.resultUncertain === false && !writeConfirmed) pendingPayload = null;
      save.textContent = writeConfirmed || pendingPayload ? "Check saved team" : "Save team";
    } finally {
      closeSavingPopup?.();
      busy = false;
      dialog.setAttribute("aria-busy", "false");
      form.querySelectorAll("button").forEach(control => control.disabled = false);
      form.querySelectorAll("select").forEach(control => control.disabled = Boolean(pendingPayload || writeConfirmed));
      if (!closed && dialog.open) save.focus({ preventScroll: true });
    }
  };
  dialog.showModal();
  void (async () => {
    try {
      [booking, records] = await Promise.all([crmGetRecord("Deals", bookingId), loadTeamRelationships()]);
      assertCurrent();
      if (id(booking?.id) !== bookingId) throw new Error("The booking could not be loaded.");
      dialog.querySelector("[data-context]").textContent = [booking.MFSP_Reference, booking.Deal_Name].filter(Boolean).join(" · ");
      for (const field of ["Owner", "Sales_Rep", "Reservation_Rep"]) {
        const select = form.elements[field], current = id(booking[field]);
        const options = records.filter(row => eligible(row, field)).map(row => ({ id: id(row.User_ID), name: row.Full_Name?.trim() || row.User_Alias || id(row.User_ID) }));
        if (current && !options.some(row => row.id === current)) {
          const relationship = records.find(row => id(row.User_ID) === current);
          options.push({ id: current, name: relationship?.Full_Name?.trim() || getLookupName(booking[field]) || current });
        }
        select.innerHTML = '<option value="">' + (field === "Reservation_Rep" ? "Not assigned" : "Select a user") + '</option>' + options.sort((a, b) => a.name.localeCompare(b.name)).map(row => '<option value="' + escapeHtml(row.id) + '">' + escapeHtml(row.name) + '</option>').join("");
        select.value = current;
        enhanceLookup(select);
      }
      preview(); fields.hidden = false; save.disabled = false;
      (form.elements.Owner.nextElementSibling?.matches(".lookup-trigger") ? form.elements.Owner.nextElementSibling : form.elements.Owner).focus();
    } catch (error) { if (!closed) status.textContent = error.message || "Could not load the trip team."; }
    finally { loading.hidden = true; }
  })();
}
