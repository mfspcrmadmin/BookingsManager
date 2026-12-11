// Text entry is always day/month/year, independent of browser locale.
export function bookingDateFromText(value) {
  const text = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const match = /^(\d{2})\/?(\d{2})\/?(\d{4})$/.exec(text);
  return match ? match[3] + '-' + match[2] + '-' + match[1] : text;
}

export function bookingDateToText(value) {
  return String(value || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1');
}

export function formatBookingDateEntry(value) {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 8);
  return digits.slice(0, 2) + (digits.length > 2 ? '/' + digits.slice(2, 4) : '') + (digits.length > 4 ? '/' + digits.slice(4) : '');
}

export function validateBookingDates(values, maxDays) {
  const invalid = (field, message) => Object.assign(new Error(message), {
    field, stage: "validate_dates", code: "BOOKING_DATES_REQUIRED", requires_input: true
  });
  const arrival = values?.Arrival_Date;
  const departure = values?.Departure_Date;
  for (const [field, value, label] of [["Arrival_Date", arrival, "arrival"], ["Departure_Date", departure, "departure"]]) {
    if (!value) throw invalid(field, "Enter the " + label + " date in the booking details before continuing.");
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
      throw invalid(field, "Enter a valid " + label + " date in the booking details before continuing.");
    }
  }
  if (departure < arrival) throw invalid("Departure_Date", "Departure date cannot be before arrival date. Correct the booking dates before continuing.");
  const days = (Date.parse(departure) - Date.parse(arrival)) / 86400000 + 1;
  if (maxDays && days > maxDays) throw invalid("Departure_Date", "Ezus creation supports up to " + maxDays + " days, including arrival and departure. For a longer trip, arrange creation directly in Ezus.");
  return { Arrival_Date: arrival, Departure_Date: departure };
}
