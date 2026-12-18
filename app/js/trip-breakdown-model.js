// Customer-facing projection only. Never include supplier costs or internal notes.
export function breakdownText(value) {
  if (value == null) return "";
  if (typeof value === "object") return breakdownText(value.name || value.Name || "");
  return String(value).replace(/\s+/g, " ").trim();
}

export function breakdownCents(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (String(value).trim() === "") return null;
  const number = Number(value);
  const cents = Math.round((number + Math.sign(number) * Number.EPSILON) * 100);
  return Number.isFinite(number) && Number.isSafeInteger(cents) ? cents : null;
}

function normalized(value) { return breakdownText(value).toLowerCase().replace(/\s+/g, " "); }
function cancellation(status) {
  if (/^(?:cancelled|canceled)(?:\s+(?:with|w\/?)\s*charges)?$/.test(status) || /^(?:cx|cg)\s*-/.test(status)) {
    return /charges|^cg\s*-/.test(status) ? "charged" : "free";
  }
  return "";
}

function groupFor(service) {
  const category = [service.Category, service.Service_Category, service.Subcategory].map(breakdownText).join(" ").toLowerCase();
  if (service.Hotel_Check_In || /hotel|accomm?odation|\bac\s*-/.test(category)) return "Accommodations";
  if (/transfer|transport|car at disposal|taxi|\b(?:tb|td|tj|to|tp|tr|tt|tv|tx|ef|eh)\s*-|train|flight|airport|arrival\/departure/.test(category)) return "Transport";
  if (/discount|adjustment|supplement|fee|complementar/.test(category)) return "Other services & adjustments";
  return "Experiences & services";
}

export function buildTripBreakdown(booking, services, steps = [], issued = new Date()) {
  if (!booking?.id || !Array.isArray(services) || !Array.isArray(steps)) throw new Error("The complete booking data is required.");
  const stepIndex = new Map(steps.map(step => [String(step.id), step]));
  const stepCounts = new Map();
  for (const service of services) if (service?.Step?.id) stepCounts.set(String(service.Step.id), (stepCounts.get(String(service.Step.id)) || 0) + 1);
  const rows = [], warnings = [], excluded = { cancelled: 0, deleted: 0, descriptive: 0 };
  const seen = new Set();
  const currency = breakdownText(booking.Currency);
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("The booking currency is missing or invalid. Review it in CRM.");
  // Also verifies that Intl can format this currency consistently.
  new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(0);
  for (const service of services) {
    if (!service?.id || seen.has(String(service.id)) || String(service.Booking?.id || "") !== String(booking.id)) {
      throw new Error("The service list contains duplicate records or an invalid booking association.");
    }
    seen.add(String(service.id));
    if (service.Delete === true || normalized(service.Delete) === "true" || ["trash", "draft"].includes(normalized(service.Record_Status__s))) {
      excluded.deleted++; continue;
    }
    const modern = normalized(service.Status_EZUS);
    const legacy = normalized(service.Status);
    const modernPresent = modern && modern !== "-none-";
    const cancel = cancellation(modernPresent ? modern : legacy);
    if (cancel === "free") { excluded.cancelled++; continue; }
    const cents = breakdownCents(service.Total_Sales_Price);
    if (cancel === "charged" && cents === 0) { excluded.cancelled++; continue; }
    const descriptive = /^(?:dd|dt)\s*-/.test(normalized(service.Service_Category));
    if (descriptive && (cents === null || cents === 0)) { excluded.descriptive++; continue; }
    const step = stepIndex.get(String(service.Step?.id || ""));
    const title = breakdownText(service.Product_Description) || breakdownText(service.Service) || breakdownText(step?.Name) || "Service " + breakdownText(service.Name || service.id);
    // Included belongs to the whole step; do not repeat it for each component service.
    const detail = [];
    if (service.Service_Date_Time && /T\d{2}:\d{2}/.test(service.Service_Date_Time)) detail.push("Time: " + service.Service_Date_Time.slice(11, 16));
    if (service.Location) detail.push(breakdownText(service.Location));
    if (service.Hotel_Check_In || service.Hotel_Check_Out) detail.push("Stay: " + (breakdownText(service.Hotel_Check_In) || "TBC") + " to " + (breakdownText(service.Hotel_Check_Out) || "TBC"));
    if (service.Distribution) detail.push("Room: " + breakdownText(service.Distribution));
    if (service.Bedding) detail.push("Bedding: " + breakdownText(service.Bedding));
    if (breakdownText(service.Quantity)) detail.push("Quantity: " + breakdownText(service.Quantity));
    if (breakdownText(service.Number_of_Pax)) detail.push("Guests: " + breakdownText(service.Number_of_Pax));
    if (step && stepCounts.get(String(step.id)) === 1 && breakdownText(step.Included)) detail.push("Included: " + breakdownText(step.Included));
    const optional = modern === "optional" || (!modernPresent && /optional/.test(legacy));
    const confirmed = /^(confirmed|nbtm-confirmed|pre-paid|pre-payment requested|partially pre-paid)$/.test(modern) || (!modernPresent && /^(?:ok|cf)\s*-|^confirmed$/.test(legacy));
    const issues = [];
    if (cents === null) issues.push("Price pending");
    if (service.Currency && service.Currency !== currency) issues.push("Currency differs from booking");
    if (modernPresent && cancellation(legacy) && cancellation(legacy) !== cancel) issues.push("Conflicting cancellation statuses");
    if (descriptive) issues.push("Description-only record has a price");
    const row = {
      id: String(service.id), title, details: detail.join(" · "),
      date: breakdownText(service.Service_Date || service.Hotel_Check_In || step?.Start_Date_Time).slice(0, 10),
      group: cancel === "charged" ? "Cancellation fees" : groupFor(service),
      cents, optional, cancellation: cancel === "charged", pending: !confirmed && !optional && !cancel,
      status: cancel === "charged" ? "Cancellation fee" : optional ? "Optional" : confirmed ? "" : "Pending confirmation",
      issues
    };
    rows.push(row);
  }
  rows.sort((a, b) => Number(a.optional) - Number(b.optional) || (a.date || "9999").localeCompare(b.date || "9999") || a.title.localeCompare(b.title));
  const included = rows.filter(row => !row.optional);
  const total = included.reduce((sum, row) => sum + (row.cents ?? 0), 0);
  if (!Number.isSafeInteger(total)) throw new Error("The breakdown total exceeds the supported amount.");
  const incomplete = included.some(row => row.issues.length) || rows.some(row => row.issues.some(issue => issue !== "Price pending"));
  const bookingTotal = breakdownCents(booking.Sales_Price_inc_Taxes);
  if (incomplete) warnings.push("Some included services have missing prices or data issues. Resolve them in CRM before downloading.");
  if (rows.some(row => row.pending)) warnings.push("Services pending confirmation are included and labelled in the PDF.");
  if (bookingTotal === null) warnings.push("The booking sales total is unavailable; reconciliation is pending.");
  else if (!incomplete && total !== bookingTotal) warnings.push("The included services total differs from the booking sales total. Review the difference before downloading.");
  if (rows.some(row => row.cancellation)) warnings.push("Confirm that each cancellation amount is the applicable customer charge. CRM has no separate cancellation sales field.");
  return {
    bookingId: String(booking.id), reference: breakdownText(booking.MFSP_Reference) || String(booking.id),
    title: breakdownText(booking.Deal_Name) || "Your journey", currency,
    arrival: breakdownText(booking.Arrival_Date), departure: breakdownText(booking.Departure_Date),
    guests: breakdownText(booking.Travellers_Number || booking.Travelers_Number || booking.Number_of_Travelers),
    agency: breakdownText(booking.Account_Name), contact: breakdownText(booking.Contact_Name),
    issued: issued.toISOString().slice(0, 10), rows, excluded, warnings, total, bookingTotal,
    difference: bookingTotal === null || incomplete ? null : total - bookingTotal,
    blocked: incomplete || included.length === 0,
    partial: incomplete
  };
}

export function breakdownMoney(cents, currency) {
  return cents === null ? "TBC" : new Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "code", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
}

export function breakdownGroups(model) {
  const groups = [];
  for (const label of ["Accommodations", "Experiences & services", "Transport", "Other services & adjustments", "Cancellation fees", "Optional services - excluded from trip total"]) {
    const rows = model.rows.filter(row => label.startsWith("Optional") ? row.optional : !row.optional && row.group === label);
    if (rows.length) groups.push({ label, rows, total: rows.some(row => row.cents === null) ? null : rows.reduce((sum, row) => sum + row.cents, 0) });
  }
  return groups;
}
