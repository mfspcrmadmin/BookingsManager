import { escapeHtml } from "./utils.js";

const bar = width => '<span class="booking-skeleton-bar" style="width:' + width + '%"></span>';

export function renderBookingRailLoading() {
  return '<div class="booking-loading-rail" aria-hidden="true">' +
    [5, 3, 3].map((rows, index) => '<section class="booking-loading-rail-card">' +
      '<strong>' + ['Booking status', 'Quick access', 'Booking actions'][index] + '</strong>' +
      Array.from({ length: rows }, () => '<div>' + bar(38) + bar(76) + '</div>').join('') + '</section>').join('') + '</div>';
}

export function renderBookingLoading(state) {
  const context = state.bookingWorkspaceLoadingContext || {};
  return '<section class="booking-loading-preview" aria-busy="true" aria-label="Loading booking">' +
    '<header class="workspace-surface booking-loading-header"><span class="workspace-section-eyebrow">' + escapeHtml(context.reference || "Booking") + '</span>' +
    (context.name ? '<h2>' + escapeHtml(context.name) + '</h2>' : '<div class="booking-skeleton-title" aria-hidden="true">' + bar(48) + '</div>') +
    '<p class="booking-loading-status" role="status" aria-live="polite"><span aria-hidden="true"></span><span data-booking-loading-status>' + escapeHtml(state.bookingWorkspaceLoadingStatus || "Preparing your booking…") + '</span></p>' +
    '<div class="booking-skeleton-facts" aria-hidden="true">' + bar(22) + bar(18) + bar(16) + '</div>' +
    '<div class="booking-skeleton-workflow" aria-hidden="true">' + bar(26) + bar(17) + bar(20) + '</div></header>' +
    '<div class="booking-skeleton-tabs" aria-hidden="true">' + [12, 12, 10, 10, 12, 10].map(bar).join("") + '</div>' +
    '<div class="booking-skeleton-services workspace-surface" aria-hidden="true"><div class="booking-skeleton-toolbar">' + bar(24) + bar(16) + '</div>' +
    '<div class="booking-skeleton-filters">' + bar(25) + bar(20) + bar(20) + '</div>' +
    '<div class="booking-skeleton-table-heading">' + [32, 18, 18, 14].map(bar).join("") + '</div>' +
    Array.from({ length: 5 }, (_, i) => '<div class="booking-skeleton-service"><div>' + bar(i % 2 ? 60 : 78) + bar(42) + '</div>' + bar(16) + bar(13) + '</div>').join("") +
    '</div></section>';
}
