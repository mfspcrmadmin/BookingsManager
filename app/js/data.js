import { crmSearchRecord, crmSearchWord } from "./api.js";
import { MODULES } from "./constants.js";
import {
  buildBookingLabel,
  dedupeBookings,
  escapeCriteriaValue,
  normalizeBookingCandidate
} from "./utils.js";

export function indexBookings(state, bookings) {
  const index = {};

  bookings.forEach(function (booking) {
    index[booking.id] = booking;
    index[buildBookingLabel(booking)] = booking;
    index[(booking.MFSP_Reference || "").toLowerCase()] = booking;
    index[(booking.Deal_Name || "").toLowerCase()] = booking;
  });

  state.bookingIndex = index;
}

export function cacheBookingLookup(state, booking) {
  state.bookingIndex[booking.id] = booking;
  state.bookingIndex[buildBookingLabel(booking)] = booking;
  state.bookingIndex[String(booking.MFSP_Reference || "").toLowerCase()] = booking;
  state.bookingIndex[String(booking.Deal_Name || "").toLowerCase()] = booking;
}

// Only publish confirmed records here; never insert a booking into an unrelated
// search or replace another booking's row when the detail selection changes.
export function updateBookingQueueRecord(state, booking) {
  if (!booking?.id) return;
  const id = String(booking.id);
  const index = (state.bookings || []).findIndex(row => String(row.id) === id);
  if (index !== -1) state.bookings[index] = normalizeBookingCandidate(booking);
  state.bookingIndex ||= {};
  for (const [key, record] of Object.entries(state.bookingIndex)) {
    if (String(record?.id) === id) delete state.bookingIndex[key];
  }
  cacheBookingLookup(state, booking);
}

export function indexSteps(state, steps) {
  const index = {};

  steps.forEach(function (step) {
    index[step.id] = step;
  });

  state.stepIndex = index;
}

export async function searchBookingByInput(rawValue) {
  const queryValue = String(rawValue || "").trim();

  if (!queryValue) {
    return [];
  }

  const escapedValue = escapeCriteriaValue(queryValue);
  const searches = [
    { label: "reference", run: () => crmSearchRecord(MODULES.bookings, "(MFSP_Reference:equals:" + escapedValue + ")") }
  ];
  if (queryValue.length >= 2) searches.push(
    { label: "name", run: () => crmSearchRecord(MODULES.bookings, "(Deal_Name:starts_with:" + escapedValue + ")") },
    { label: "text", run: () => crmSearchWord(MODULES.bookings, queryValue) }
  );
  const results = await Promise.allSettled(searches.map(search => search.run()));
  const failures = results.flatMap((result, index) => result.status === "rejected" ? [{ label: searches[index].label, cause: result.reason }] : []);
  if (failures.length) {
    const error = new Error("Booking search could not be completed. " + failures.map(failure => failure.label + ": " + [failure.cause?.code, failure.cause?.message || "CRM request failed"].filter(Boolean).join(" - ")).join("; ") + ". Try again.");
    error.code = failures[0].cause?.code || "BOOKING_SEARCH_FAILED";
    error.cause = failures[0].cause;
    throw error;
  }
  if (results.some(result => !Array.isArray(result.value) || result.value.some(record => !record?.id))) {
    throw new Error("CRM returned an invalid booking search result. Refresh and try again.");
  }
  return dedupeBookings(results.flatMap(result => result.value.map(normalizeBookingCandidate)));
}

// Search only within this booking. Never recover by scanning an arbitrary
// portion of the complete module: that cannot establish an empty or full list.
async function loadBookingRows(module, bookingId, label) {
  const id = String(bookingId || "").trim();
  if (!id) throw new Error("Select a booking before loading " + label + ".");
  const records = [];
  const seen = new Set();
  const pageSize = 200;
  for (let page = 1; page <= 10; page++) {
    let rows;
    try {
      rows = await crmSearchRecord(module, "(Booking:equals:" + escapeCriteriaValue(id) + ")", page, pageSize);
    } catch (cause) {
      const error = new Error("Could not load all booking " + label + " (page " + page + "). " + (cause.message || "CRM search failed."));
      error.code = cause.code;
      error.cause = cause;
      throw error;
    }
    if (!Array.isArray(rows) || rows.length > pageSize) throw new Error("CRM returned an invalid page of booking " + label + ". Refresh and try again.");
    for (const row of rows) {
      const rowId = String(row?.id || "");
      if (!rowId || String(row.Booking?.id || "") !== id) throw new Error("CRM returned " + label + " without a valid booking association. The list could not be confirmed.");
      if (seen.has(rowId)) throw new Error("Booking " + label + " changed or CRM repeated a page. Refresh to load a complete list.");
      seen.add(rowId);
      records.push(row);
    }
    if (rows.length < pageSize) return records;
  }
  // Search is limited to 2,000 rows. A full last page does not prove completion.
  throw new Error("The booking " + label + " reached the CRM search limit. The complete list could not be confirmed; no partial list was loaded.");
}

export async function loadBookingServicesForBooking(bookingId) {
  return loadBookingRows(MODULES.bookingServices, bookingId, "services");
}

export async function loadBookingStepsForBooking(bookingId) {
  return loadBookingRows(MODULES.bookingSteps, bookingId, "steps");
}

function extractDateKey(value) {
  if (!value) {
    return "";
  }

  var match = String(value).match(/\d{4}-\d{2}-\d{2}/);

  if (match) {
    return match[0];
  }

  var date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toISOString().slice(0, 10);
}

function getGroupedRowDateValue(step, services) {
  if (step && step.Start_Date_Time) {
    return step.Start_Date_Time;
  }

  for (var index = 0; index < services.length; index += 1) {
    if (services[index].Service_Date_Time) {
      return services[index].Service_Date_Time;
    }
  }

  for (var serviceIndex = 0; serviceIndex < services.length; serviceIndex += 1) {
    if (services[serviceIndex].Service_Date) {
      return services[serviceIndex].Service_Date;
    }
  }

  return "";
}

export function buildGroupedRows(state) {
  const servicesByStepId = {};

  state.filteredServices.forEach(function (service) {
    const stepId = service.Step && service.Step.id ? service.Step.id : "__no_step__";

    if (!servicesByStepId[stepId]) {
      servicesByStepId[stepId] = [];
    }

    servicesByStepId[stepId].push(service);
  });

  const groupedEntries = Object.keys(servicesByStepId).map(function (stepId) {
    const step = stepId === "__no_step__" ? null : state.stepIndex[stepId];
    const services = servicesByStepId[stepId];
    const dayValue = getGroupedRowDateValue(step, services);

    return {
      stepId: stepId,
      step: step,
      services: services,
      dayValue: dayValue,
      dayKey: extractDateKey(dayValue)
    };
  }).sort(function (left, right) {
    if (!left.dayKey && right.dayKey) {
      return 1;
    }

    if (left.dayKey && !right.dayKey) {
      return -1;
    }

    if (left.dayKey !== right.dayKey) {
      return left.dayKey.localeCompare(right.dayKey);
    }

    if (left.stepId === "__no_step__" && right.stepId !== "__no_step__") {
      return 1;
    }

    if (left.stepId !== "__no_step__" && right.stepId === "__no_step__") {
      return -1;
    }

    const leftDate = left.step && left.step.Start_Date_Time ? left.step.Start_Date_Time : left.dayValue;
    const rightDate = right.step && right.step.Start_Date_Time ? right.step.Start_Date_Time : right.dayValue;

    if (leftDate === rightDate) {
      return String(left.step && left.step.Name || "").localeCompare(String(right.step && right.step.Name || ""));
    }

    return String(leftDate || "").localeCompare(String(rightDate || ""));
  });

  state.groupedRows = groupedEntries.map(function (entry) {
    const services = entry.services;
    return {
      stepId: entry.stepId,
      step: entry.step,
      services: services,
      dayKey: entry.dayKey,
      dayValue: entry.dayValue,
      totalSales: services.reduce(function (sum, service) {
        return sum + (Number(service.Total_Sales_Price) || 0);
      }, 0),
      totalPurchase: services.reduce(function (sum, service) {
        return sum + (Number(service.Total_Purchase_Price) || 0);
      }, 0)
    };
  });
}
