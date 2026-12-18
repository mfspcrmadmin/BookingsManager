import { QUEUE_ROLE_LABELS, renderQueueFilters } from "./booking-queue-filters.js";
import { configureUserPreferences } from "./user-preferences.js";
import { renderSpecialHandling, loadSpecialHandling, renderSpecialStatus } from "./booking-special-handling.js";
import { renderBookingLoading, renderBookingRailLoading } from "./booking-loading.js";
import { getWidgetPermissions } from "./widget-permissions.js";
import { renderBookingFinancial } from "./booking-financial.js";
import { renderBookingOverview, loadOverviewConsortia } from "./booking-overview.js";
import { renderBookingCommunication } from "./booking-communication.js";
import { updateBookingQueueOverlay } from "./booking-queue-overlay.js";
import { observeQueueDeskCells } from "./booking-queue-desk.js";
import { observeQueueTaskCells, loadQueueTasks } from "./booking-queue-tasks.js";
import { sortTableRows, queueSortValue, sortableHeader, bindTableSort, nextTableSort } from "./table-sorting.js";
import { renderBookingTags } from "./booking-tags.js";
import { getQueueTablePreferences, getQueueVisibleColumns, queueColumnButton, configureQueueTable, configureQueueTextSize } from "./booking-queue-table.js";
import {
  escapeHtml,
  formatCurrency,
  formatDate,
  formatDateTime,
  getBookingOwnerInfo,
  getBookingStageValue,
  getLookupName,
  normalizeComparableText
} from "./utils.js";

export function renderBookingSummary(elements, state) {
  const booking = state.selectedBooking;
  if (elements.bookingPersonalTags) elements.bookingPersonalTags.innerHTML = renderBookingTags(booking, false);
  const summaryView = state.summaryView || "basic";
  const switchButtons = {
    basic: elements.summaryViewBasic,
    financial: elements.summaryViewFinancial,
    special: elements.summaryViewSpecial,
    travelers: elements.summaryViewTravelers
  };

  Object.keys(switchButtons).forEach(function (viewKey) {
    const button = switchButtons[viewKey];

    if (!button) {
      return;
    }

    button.classList.toggle("active", summaryView === viewKey);
    button.classList.toggle("is-active", summaryView === viewKey);
    button.setAttribute("aria-selected", summaryView === viewKey ? "true" : "false");
  });

  if (!booking) {
    elements.summaryBookingHero.innerHTML = "";
    elements.summaryContent.hidden = false;
    elements.summaryContent.innerHTML = renderSummaryEmptyState();
    if (elements.summaryTravelersView) {
      elements.summaryTravelersView.hidden = true;
    }
    return;
  }

  if (state.activeTab === "communication") {
    elements.summaryContent.hidden = false;
    elements.summaryContent.innerHTML = renderBookingCommunication(booking, state.communicationNotesView);
    if (elements.summaryTravelersView) {
      elements.summaryTravelersView.hidden = true;
    }
    return;
  }

  /* Shared context lives in the Active booking surface, not in the detail panel. */
  elements.summaryBookingHero.innerHTML = "";
  elements.summaryContent.hidden = summaryView === "travelers";
  elements.summaryContent.innerHTML = summaryView === "travelers" ? "" : renderSummaryMainPanel(booking, summaryView);
  if (summaryView === "special") void loadSpecialHandling(elements.summaryContent, booking);
  else void loadOverviewConsortia(elements.summaryContent, booking);
  if (elements.summaryTravelersView) {
    elements.summaryTravelersView.hidden = summaryView !== "travelers";
  }
}

export function renderBookingWorkspace(elements, state) {
  const booking = state.selectedBooking;
  const loading = !booking && Boolean(state.bookingWorkspaceLoadingLabel);
  const wasLoading = elements.bookingMainShell?.classList.contains("is-loading-booking");
  elements.bookingMainShell?.classList.toggle("is-loading-booking", loading);
  if (loading) elements.bookingMainShell?.classList.remove("is-booking-revealed");
  else if (wasLoading && booking) elements.bookingMainShell?.classList.add("is-booking-revealed");
  applyBookingBrowserLayoutState(elements, state);
  applyBookingRailLayoutState(elements, state);
  if (elements.bookingRail?.querySelector) {
    let placeholder = elements.bookingRail.querySelector('[data-rail-loading]');
    if (loading && !placeholder) {
      placeholder = document.createElement('div');
      placeholder.dataset.railLoading = '';
      placeholder.innerHTML = renderBookingRailLoading();
      elements.bookingRail.appendChild(placeholder);
    }
    if (placeholder) placeholder.hidden = !loading;
  }
  renderBookingAdminActions(elements, state, booking);

  if (!booking) {
    state.workspaceFocusMode = false;
    if (elements.bookingMainShell) {
      elements.bookingMainShell.classList.toggle("is-empty-workspace", !loading);
      elements.bookingMainShell.classList.remove("is-workspace-focus");
    }
    if (elements.toggleWorkspaceFocus) {
      elements.toggleWorkspaceFocus.disabled = true;
      elements.toggleWorkspaceFocus.setAttribute("aria-pressed", "false");
      elements.toggleWorkspaceFocus.setAttribute("title", "Focus workspace");
      elements.toggleWorkspaceFocus.setAttribute("aria-label", "Focus workspace");
    }
    elements.summaryDashboard.innerHTML = renderWorkspaceEmptyState(state);
    elements.summaryBlueprintPanel.innerHTML = renderBookingBlueprintPlaceholder(
      "Workflow",
      "Load a booking to review its current state and next actions."
    );
    elements.summarySearchShell.classList.remove("is-booking-loaded");
    renderBookingActionArea(elements, null, state);
    if (elements.clearBooking) {
      elements.clearBooking.disabled = true;
    }
    elements.createAxus.disabled = true;
    elements.syncEzus.disabled = true;
    elements.openBookingReportDialog.disabled = true;
    elements.createPaymentRequest.disabled = true;
    return;
  }

  if (elements.bookingMainShell) {
    elements.bookingMainShell.classList.remove("is-empty-workspace");
  }
  if (elements.toggleWorkspaceFocus) {
    elements.toggleWorkspaceFocus.disabled = false;
  }
  elements.summaryDashboard.innerHTML = renderWorkspaceDashboard(booking, state);
  elements.summaryBlueprintPanel.innerHTML = renderBookingBlueprintPanel(state);
  const workflowSlot = elements.summaryDashboard.querySelector(".workspace-workflow-slot");
  if (workflowSlot) {
    workflowSlot.appendChild(elements.summaryBlueprintPanel);
  }
  elements.summarySearchShell.classList.add("is-booking-loaded");
  renderBookingActionArea(elements, booking, state);
  if (elements.clearBooking) {
    elements.clearBooking.disabled = false;
  }
  elements.createAxus.disabled = false;
  elements.syncEzus.disabled = state.syncingEzus;
  elements.openBookingReportDialog.disabled = false;
  elements.createPaymentRequest.disabled = false;
}

function applyBookingRailLayoutState(elements, state) {
  const isCollapsed = Boolean(state.bookingRailCollapsed);

  if (elements.bookingMainShell) {
    elements.bookingMainShell.classList.toggle("is-rail-collapsed", isCollapsed);
  }
  if (elements.bookingRail) {
    elements.bookingRail.classList.toggle("is-collapsed", isCollapsed);
  }
  if (elements.bookingRailToggle) {
    elements.bookingRailToggle.hidden = !isCollapsed;
  }
}

function renderBookingAdminActions(elements, state, booking) {
  if (!elements.bookingAdminActions || !elements.openNativeBooking) {
    return;
  }

  const isAdministrator = getWidgetPermissions(state).adminActions;
  const bookingId = String(booking && (booking.id || booking.Id) || "").trim();

  elements.bookingAdminActions.hidden = !isAdministrator;
  elements.openNativeBooking.classList.toggle("is-disabled", !bookingId);
  elements.openNativeBooking.setAttribute("aria-disabled", bookingId ? "false" : "true");

  if (bookingId) {
    elements.openNativeBooking.href = "https://crm.zoho.eu/crm/org20093299576/tab/Potentials/" + encodeURIComponent(bookingId);
  } else {
    elements.openNativeBooking.removeAttribute("href");
  }
}

export function renderBookingBrowser(options) {
  const elements = options.elements;
  const state = options.state;
  configureUserPreferences(elements.bookingBrowserPanel, state);
  const onBookingSelected = options.onBookingSelected;
  const onSyncBooking = options.onSyncBooking;
  // Disconnect observations from the previous render, including empty states.
  observeQueueDeskCells(elements.bookingBrowserBody, null, null);
  observeQueueTaskCells(elements.bookingBrowserBody, null);
  const compact = elements.bookingBrowserPanel?.querySelector("#booking-queue-compact");
  if (compact) observeQueueTaskCells(compact, null);
  const ownerOptions = buildBookingBrowserOwnerOptions(state);
  const stageOptions = buildBookingBrowserStageOptions(state.bookings, state.bookingBrowserStageOptions);
  const hasStageOptions = stageOptions.length > 0;
  const filteredBookings = sortTableRows(filterBookingsForBrowser(state.bookings, state), state.bookingQueueSort, (booking, key) => queueSortValue(booking, key, state));
  const pendingOwnerId = state.bookingBrowserPendingOwnerId || "";
  const pendingStages = Array.isArray(state.bookingBrowserPendingStages) ? state.bookingBrowserPendingStages : [];
  const isWide = Boolean(state.bookingBrowserWide);
  const tablePreferences = getQueueTablePreferences(state);
  if (elements.bookingBrowserPanel?.querySelector("#queue-text-size-controls")) configureQueueTextSize(elements, tablePreferences, () => renderBookingBrowser(options));
  const visibleColumns = getQueueVisibleColumns(tablePreferences, isWide);
  const columnCount = visibleColumns.length + 1;
  const isWorkspaceLoading = !state.initialized || state.bookingBrowserLoading || state.bookingBrowserLoadingMore;
  const filterSummary = elements.bookingBrowserPanel?.querySelector("#queue-filter-summary");
  const roleLabel = QUEUE_ROLE_LABELS[state.bookingBrowserPendingSearchField || state.bookingBrowserSearchField] || "Owner";
  const ownerLabel = elements.bookingBrowserOwner?.closest("label")?.querySelector("span");
  if (ownerLabel) ownerLabel.textContent = roleLabel;
  if (filterSummary) {
    const pending = !state.bookingBrowserFiltersApplied || pendingOwnerId !== String(state.bookingBrowserOwnerId || "") ||
      JSON.stringify([...pendingStages].sort()) !== JSON.stringify([...(state.bookingBrowserStages || [])].sort());
    const ownerName = ownerOptions.find(option => String(option.value) === String(state.bookingBrowserOwnerId))?.label || "";
    const applied = state.bookingBrowserFiltersApplied ? "Showing: " + (ownerName || "All users") + " · " + getBookingBrowserStagesLabel(stageOptions, state.bookingBrowserStages || []) : "Choose the filters to apply.";
    filterSummary.textContent = (pending && state.bookingBrowserFiltersApplied ? "Changes not applied. " : "") + applied;
    filterSummary.dataset.pending = String(pending);
  }

  applyBookingBrowserLayoutState(elements, state);
  if (isWide || !compact) {
  elements.bookingBrowserHead.innerHTML = visibleColumns.map(column => sortableHeader(column, state.bookingQueueSort)).join("") + queueColumnButton();
  configureQueueTable(elements, tablePreferences, isWide, () => renderBookingBrowser(options));
  bindTableSort(elements.bookingBrowserHead, async key => {
    const sort = state.bookingQueueSort = nextTableSort(state.bookingQueueSort, key);
    if (key === "tasks") {
      elements.bookingBrowserHead.setAttribute("aria-busy", "true");
      await Promise.all(filteredBookings.map(async booking => {
        let count = null;
        try { count = (await loadQueueTasks(booking.id)).filter(task => task.Status !== "Completed").length; } catch (_) { /* Unavailable counts sort last. */ }
        state.queueTaskCounts ||= {};
        state.queueTaskCounts[booking.id] = count;
      }));
      if (state.bookingQueueSort !== sort) return;
    }
    if (key === "desk" && options.onLoadDeskTicket) {
      elements.bookingBrowserHead.setAttribute("aria-busy", "true");
      const indicator = elements.bookingBrowserHead.querySelector('[data-table-sort="desk"] .table-sort-indicator');
      if (indicator) indicator.textContent = "…";
      await Promise.all(filteredBookings.map(async booking => {
        const ticketId = firstTextValue(booking.Desk_Ticket_ID, booking.Desk_Ticket_Id, booking.DeskTicketID, booking["Desk Ticket ID"]);
        let value = null;
        if (ticketId && ticketId !== "-") {
          try { value = (await options.onLoadDeskTicket(ticketId))?.latest_interaction?.created_time; } catch (_) { /* Unavailable interactions sort last. */ }
        }
        state.queueDeskSortValues = state.queueDeskSortValues || {};
        state.queueDeskSortValues[booking.id] = value;
      }));
      if (state.bookingQueueSort !== sort) return;
    }
    renderBookingBrowser(options);
    elements.bookingBrowserHead.querySelector('[data-table-sort="' + key + '"]')?.focus();
  });
  elements.bookingBrowserHead.removeAttribute("aria-busy");
  }

  elements.bookingBrowserSearchBy.innerHTML = buildBookingBrowserSearchByOptions(
    state.bookingBrowserPendingSearchField || state.bookingBrowserSearchField
  );
  elements.bookingBrowserOwner.innerHTML = buildBookingBrowserOwnerOptionMarkup(
    ownerOptions,
    pendingOwnerId
  );

  elements.bookingBrowserStagesMenu.innerHTML = hasStageOptions
    ? [
      '<label class="booking-stage-option booking-stage-option--toggle-all">',
      '  <input type="checkbox" data-stage-filter-toggle-all' + (pendingStages.length === stageOptions.length ? " checked" : "") + '>',
      '  <span>Select / deselect all</span>',
      "</label>",
      stageOptions.map(function (stageValue) {
        const isSelected = pendingStages.indexOf(stageValue) !== -1;
        return [
          '<label class="booking-stage-option">',
          '  <input type="checkbox" data-stage-filter value="' + escapeHtml(stageValue) + '"' + (isSelected ? " checked" : "") + '>',
          '  <span>' + escapeHtml(queueStageLabel(stageValue)) + "</span>",
          "</label>"
        ].join("");
      }).join("")
    ].join("")
    : '<div class="booking-stage-empty">No stages available.</div>';
  elements.bookingBrowserStagesMenu.hidden = !state.bookingBrowserStagesMenuOpen;
  elements.bookingBrowserStagesToggle.textContent = hasStageOptions
    ? getBookingBrowserStagesLabel(stageOptions, pendingStages)
    : "No stages available";
  elements.bookingBrowserSearchBy.disabled = isWorkspaceLoading;
  elements.bookingBrowserOwner.disabled = isWorkspaceLoading;
  elements.bookingBrowserStagesToggle.disabled = isWorkspaceLoading || !hasStageOptions;
  if (elements.bookingBrowserLoad) {
    elements.bookingBrowserLoad.disabled = isWorkspaceLoading || !pendingStages.length;
  }
  if (elements.bookingBrowserRefresh) {
    elements.bookingBrowserRefresh.disabled = isWorkspaceLoading;
    elements.bookingBrowserRefresh.classList.toggle("is-loading", Boolean(state.bookingBrowserLoading));
  }
  if (elements.bookingBrowserSizeToggle) {
    elements.bookingBrowserSizeToggle.disabled = isWorkspaceLoading;
  }
  if (elements.bookingBrowserCollapseToggle) {
    elements.bookingBrowserCollapseToggle.disabled = isWorkspaceLoading;
  }
  if (elements.bookingBrowserRailToggle) {
    elements.bookingBrowserRailToggle.disabled = isWorkspaceLoading;
  }
  elements.bookingBrowserStagesToggle.setAttribute("aria-expanded", state.bookingBrowserStagesMenuOpen ? "true" : "false");
  elements.bookingBrowserStagesMenu.setAttribute("aria-hidden", state.bookingBrowserStagesMenuOpen ? "false" : "true");

  var stageFilterContainer = elements.bookingBrowserStagesToggle.closest(".booking-stage-filter");

  if (stageFilterContainer) {
    stageFilterContainer.classList.toggle("is-open", state.bookingBrowserStagesMenuOpen);
    stageFilterContainer.classList.toggle("is-empty", !hasStageOptions);
  }

  elements.bookingBrowserCount.textContent = state.bookingBrowserLoading ? "Loading bookings..." : state.bookingBrowserError ? "Search failed" : filteredBookings.length + " bookings loaded" + (state.bookingBrowserHasMore ? " \u00b7 More available" : "");

  if (elements.bookingBrowserPanel?.querySelector("#queue-primary-search")) renderQueueFilters(elements, state, stageOptions, ownerOptions, isWorkspaceLoading);
  const secondary = elements.bookingBrowserPanel?.querySelector(".queue-secondary-filters");
  if (secondary) {
    secondary.open = isWide ? state.bookingBrowserWideFiltersOpen !== false : Boolean(state.bookingBrowserFiltersOpen);
    const fields = elements.bookingBrowserPanel.querySelector("#queue-filter-fields");
    const syncDisclosure = () => {
      if (fields) fields.hidden = !secondary.open;
      secondary.querySelector("summary").setAttribute("aria-expanded", String(secondary.open));
    };
    syncDisclosure();
    secondary.ontoggle = () => {
      if (state.bookingBrowserWide) state.bookingBrowserWideFiltersOpen = secondary.open;
      else state.bookingBrowserFiltersOpen = secondary.open;
      syncDisclosure();
    };
  }
  if (compact) {
    compact.hidden = isWide;
    elements.bookingBrowserHead.closest("table").hidden = !isWide;
    if (!isWide) {
      renderCompactBookingQueue(compact, filteredBookings, state, onBookingSelected);
      elements.bookingBrowserBody.innerHTML = "";
      return;
    }
    compact.innerHTML = "";
  }

  if (state.bookingBrowserLoading) {
    elements.bookingBrowserBody.innerHTML = [
      '<tr>',
       '  <td colspan="' + columnCount + '" class="table-empty table-empty-loading" aria-label="Loading bookings">',
       '    <span class="table-loading-indicator" aria-hidden="true"></span>',
      "  </td>",
      "</tr>"
    ].join("");
    return;
  }

  if (state.bookingBrowserError || !filteredBookings.length) {
    const query = state.bookingBrowserQueryDebug;
    const diagnostic = query
      ? 'CRM records received: ' + query.received + '. ' + query.ownerField + ': ' + query.ownerId + '. ' + query.stageField + ': ' + query.stages.join(', ')
      : 'Loaded records: ' + state.bookings.length + '. Filters applied: ' + Boolean(state.bookingBrowserFiltersApplied);
    elements.bookingBrowserBody.innerHTML = [
      '<tr class="booking-browser-empty-row">',
      '  <td colspan="' + columnCount + '" class="table-empty booking-browser-empty">',
      '    <strong>' + (state.bookingBrowserError ? 'Could not load bookings' : 'No bookings found') + '</strong>',
      '    <span>' + escapeHtml(state.bookingBrowserError || (state.bookings.length ? 'The loaded bookings do not match these filters.' : 'No bookings match this search.')) + '</span>',
      '    <details class="booking-queue-search-details"><summary>Search details</summary><p>' + escapeHtml(diagnostic) + '</p></details>',
      '  </td>',
      '</tr>'
    ].join("");
    return;
  }

  elements.bookingBrowserBody.innerHTML = filteredBookings.map(function (booking) {
    const activeId = state.bookingWorkspaceLoadingContext?.id || state.selectedBookingId;
    const isActive = String(booking.id) === String(activeId || "") ? " active-row" : "";

    return [
      '<tr tabindex="0" class="booking-browser-row' + isActive + '"' + (isActive ? ' aria-current="true"' : '') + ' data-browser-booking-id="' + escapeHtml(booking.id) + '">',
      visibleColumns.map(function (column) {
        return '<td data-queue-column="' + column.key + '"' + (column.key === "sync" ? ' class="booking-browser-sync-cell"' : '') + '>' + renderQueueCell(column.key, booking, state) + '</td>';
      }).join(""),
      '<td class="queue-columns-spacer"></td>',
      "</tr>"
    ].join("");
  }).join("");

  if (filteredBookings.length >= 20 && state.bookingBrowserHasMore) {
    elements.bookingBrowserBody.insertAdjacentHTML("beforeend", '<tr><td colspan="' + columnCount + '" class="table-empty" role="status">' +
      (state.bookingBrowserLoadingMore ? '<span class="table-loading-indicator" aria-hidden="true"></span> Loading more bookings...' :
        (state.bookingBrowserMoreError ? escapeHtml(state.bookingBrowserMoreError) + ' ' : '') + '<button type="button" class="button tertiary compact" data-queue-more>Load 20 more</button>') + '</td></tr>');
  }

  observeQueueDeskCells(elements.bookingBrowserBody, options.onLoadDeskTicket, formatDeskLatestInteraction);
  observeQueueTaskCells(elements.bookingBrowserBody, state);
  Array.prototype.forEach.call(elements.bookingBrowserBody.querySelectorAll("tr[data-browser-booking-id]"), function (row) {
    row.addEventListener("keydown", event => {
      if (event.target === row && ["Enter", " "].includes(event.key)) { event.preventDefault(); row.click(); }
    });
    row.addEventListener("click", function () {
      const bookingId = row.getAttribute("data-browser-booking-id");
      const booking = state.bookings.find(function (entry) {
        return entry.id === bookingId;
      });

      if (booking) {
        onBookingSelected(booking);
      }
    });
  });

  Array.prototype.forEach.call(elements.bookingBrowserBody.querySelectorAll("[data-browser-sync-booking-id]"), function (button) {
    button.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      const bookingId = button.getAttribute("data-browser-sync-booking-id");
      const booking = state.bookings.find(function (entry) { return String(entry.id) === String(bookingId); });
      if (booking && onSyncBooking) onSyncBooking(booking);
    });
  });
}

function formatCompactTravelDates(arrival, departure) {
  const start = arrival ? new Date(String(arrival).slice(0, 10) + "T00:00:00Z") : null;
  const end = departure ? new Date(String(departure).slice(0, 10) + "T00:00:00Z") : null;
  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return formatQueueDate(arrival) + " \u2013 " + formatQueueDate(departure);
  }
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).formatRange(start, end);
}

function renderCompactBookingQueue(root, bookings, state, onSelect) {
  const focused = root.querySelector("[data-browser-booking-id]:focus")?.dataset.browserBookingId;
  const scroll = root.closest(".booking-browser-results-scroll");
  const top = scroll?.scrollTop || 0;
  const active = String(state.bookingWorkspaceLoadingContext?.id || state.selectedBookingId || "");
  if (state.bookingBrowserLoading) root.innerHTML = '<div class="queue-list-message" role="status"><span class="table-loading-indicator" aria-hidden="true"></span> Loading bookings...</div>';
  else if (state.bookingBrowserError) root.innerHTML = '<div class="queue-list-message" role="alert"><strong>Could not load bookings</strong><span>' + escapeHtml(state.bookingBrowserError) + '</span></div>';
  else if (!bookings.length) root.innerHTML = '<div class="queue-list-message"><strong>No bookings found</strong><span>Try another search or change the filters.</span></div>';
  else root.innerHTML = bookings.map(booking => {
    const owner = getBookingOwnerInfo(booking);
    const showOwner = owner?.label && (String(owner.value) !== String(state.bookingBrowserOwnerId || "") || state.bookingBrowserSearchField !== "booking_owner");
    const travelers = Number(booking.Travelers_Number || 0);
    return '<div role="listitem"><button type="button" class="queue-booking-card' + (String(booking.id) === active ? ' is-selected' : '') + '" data-browser-booking-id="' + escapeHtml(booking.id) + '"' + (String(booking.id) === active ? ' aria-current="true"' : '') + '>' +
      '<span class="queue-card-title"><strong>' + escapeHtml(booking.Deal_Name || 'Untitled booking') + '</strong><span aria-hidden="true">&rsaquo;</span></span>' +
      '<span class="queue-card-reference">' + escapeHtml(booking.MFSP_Reference || '\u2014') + (showOwner ? '<span class="queue-card-owner">Owner: ' + escapeHtml(owner.label) + '</span>' : '') + '</span>' +
      '<span class="queue-card-meta"><span>' + escapeHtml(formatCompactTravelDates(booking.Arrival_Date, booking.Departure_Date)) + '</span><span>' + travelers + (travelers === 1 ? ' traveler' : ' travelers') + '</span></span>' +
      '<span class="queue-card-footer">' + renderBookingBrowserStage(booking.Stage) + renderQueueSyncNotice(booking, state) + '<span data-queue-tasks="' + escapeHtml(booking.id) + '" data-queue-task-compact></span></span></button></div>';
  }).join('');
  if (!state.bookingBrowserLoading && !state.bookingBrowserError && bookings.length >= 20 && state.bookingBrowserHasMore) root.insertAdjacentHTML('beforeend', '<div class="queue-load-more" role="status">' +
    (state.bookingBrowserLoadingMore ? '<span class="table-loading-indicator" aria-hidden="true"></span> Loading more bookings...' : (state.bookingBrowserMoreError ? '<p>' + escapeHtml(state.bookingBrowserMoreError) + '</p>' : '') + '<button type="button" class="button tertiary compact" data-queue-more>Load 20 more</button>') + '</div>');
  root.querySelectorAll('[data-browser-booking-id]').forEach(button => button.onclick = () => {
    const booking = bookings.find(entry => String(entry.id) === button.dataset.browserBookingId);
    if (booking) onSelect(booking);
  });
  observeQueueTaskCells(root, state);
  if (scroll) scroll.scrollTop = top;
  if (focused) root.querySelector('[data-browser-booking-id="' + focused + '"]')?.focus({ preventScroll: true });
}

function renderQueueCell(key, booking, state) {
  switch (key) {
    case "booking": return '<strong class="queue-booking-name">' + escapeHtml(booking.Deal_Name || "-") + '</strong><span class="queue-booking-reference">' + escapeHtml(booking.MFSP_Reference || "-") + "</span>";
    case "tasks": return '<span data-queue-tasks="' + escapeHtml(booking.id) + '">Loading tasks...</span>';
    case "salesTags": return renderBookingTags(booking, true, "Sales_Tags_JSON");
    case "reservationsTags": return renderBookingTags(booking, true, "Reservations_Tags_JSON");
    case "mfsp": return escapeHtml(booking.MFSP_Reference || "-");
    case "arrival": return escapeHtml(formatCompactTravelDates(booking.Arrival_Date, booking.Departure_Date));
    case "departure": return escapeHtml(formatQueueDate(booking.Departure_Date));
    case "stage": return renderBookingBrowserStage(booking.Stage);
    case "travelers": return escapeHtml(booking.Travelers_Number || "-");
    case "agency": return escapeHtml(getLookupName(booking.Account_Name) || "-");
    case "contact": return escapeHtml(getLookupName(booking.Primary_Contact) || "-");
    case "sales": return escapeHtml(formatCurrency(booking.Sales_Price));
    case "sync": return renderBookingBrowserSync(booking, state);
    case "desk": {
      const ticketId = firstTextValue(booking.Desk_Ticket_ID, booking.Desk_Ticket_Id, booking.DeskTicketID, booking["Desk Ticket ID"]);
      if (!ticketId || ticketId === "-") return "No Desk ticket";
      const selectedTicket = String(booking.id) === String(state.selectedBookingId) && state.deskTicketLoadedBookingId === state.selectedBookingId ? state.deskTicket : null;
      return '<strong data-queue-desk-ticket="' + escapeHtml(ticketId) + '" data-queue-desk-party="' + escapeHtml(selectedTicket?.latest_interaction?.party || "system") + '">' + escapeHtml(selectedTicket ? formatDeskLatestInteraction(selectedTicket) : "Loading latest interaction...") + '</strong>';
    }
    default: return "";
  }
}

function formatQueueDate(value) {
  if (!value) return "-";
  const date = new Date(String(value).slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-GB", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
  }).format(date);
}

function renderQueueSyncNotice(booking, state) {
  if (state.syncingEzusBookingIds?.[String(booking.id)]) return '<span class="queue-sync-notice is-syncing" role="status">Syncing...</span>';
  const last = getBookingRawValue(booking, ["Last_Ezus_Sync_At", "Last EZUS Sync At", "Last_EZUS_Sync_At"]);
  return buildEzusSyncMessage(booking, last) ? '<span class="queue-sync-notice"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16 7a6.5 6.5 0 0 0-11-2L3 7m0-4v4h4M4 13a6.5 6.5 0 0 0 11 2l2-2m0 4v-4h-4"/></svg>Sync pending</span>' : "";
}

function renderBookingBrowserSync(booking, state) {
  const raw = getBookingRawValue(booking, ["Last_Ezus_Sync_At", "Last EZUS Sync At", "Last_EZUS_Sync_At"]);
  const by = getBookingValue(booking, ["Last_Ezus_Sync_By", "Last EZUS Sync By", "Last_EZUS_Sync_By"]);
  const last = raw ? new Date(raw) : null;
  const when = last && !Number.isNaN(last.getTime()) ? new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" }).format(last) : "No sync recorded";
  const syncing = Boolean(state.syncingEzusBookingIds?.[String(booking.id)]);
  const canSync = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(String(booking.Ezus_Project_ID || "").trim()) && !syncing;
  return '<div class="booking-browser-sync">' + renderQueueSyncNotice(booking, state) +
    '<span class="queue-sync-time" title="' + escapeHtml("Last synchronized by: " + (by || "Unknown")) + '">' + escapeHtml(when) + '</span>' +
    '<button class="button tertiary compact booking-browser-sync-button" type="button" data-browser-sync-booking-id="' + escapeHtml(booking.id) + '"' + (canSync ? '' : ' disabled') + (syncing ? ' aria-busy="true"' : '') + '>' + (syncing ? '<span class="booking-browser-sync-spinner" aria-hidden="true"></span>Syncing...' : 'Sync EZUS') + '</button></div>';
}

function queueStageLabel(stage) { return String(stage || "No stage"); }

function renderBookingBrowserStage(stage) {
  const label = queueStageLabel(stage);
  const color = getBookingBrowserStageColor(String(stage || ""));

  if (!color) {
    return '<span class="booking-browser-stage">' + escapeHtml(label) + "</span>";
  }

  const textColor = queueStageTextColor(color);
  const background = textColor === '#ffffff' ? 'color-mix(in srgb, ' + color + ' 80%, #17251d)' : 'color-mix(in srgb, ' + color + ' 75%, white)';
  return '<span class="booking-browser-stage" style="--queue-stage-color:' + color + ';--queue-stage-background:' + background + ';--queue-stage-text:' + textColor + '">' +
    escapeHtml(label) +
    "</span>";
}

function queueStageTextColor(color) {
  // Classify the original stage colour before any pastel background mixing.
  const luminance = channels => channels.map(value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const rgb = color.slice(1).match(/../g).map(value => parseInt(value, 16));
  const background = luminance(rgb);
  return background < 0.30 ? '#ffffff' : '#17251d';
}

function getBookingBrowserStageColor(stage) {
  const normalizedStage = normalizeComparableText(stage);
  const colors = {
    "quotation": "#add9ff",
    "quotation1": "#add9ff",
    "copy quote": "#f5c72f",
    "in progress": "#25b52a",
    "in review": "#25b52a",
    "closed won": "#25b52a",
    "confirmed": "#25b52a",
    "closed": "#25b52a",
    "cancelled w/charges": "#eb4d4d",
    "cancelled w/charges1": "#177ba0",
    "closed lost": "#eb4d4d",
    "dead": "#eb4d4d",
    "dead1": "#f00707",
    "pending assignation": "#5d4ffb",
    "reservation in progress": "#ffda62",
    "changes requested": "#f27e22",
    "all services confirmed": "#98d681",
    "cancelled": "#9a2e47",
    "fid in review": "#e972fd",
    "fid sent": "#25b52a",
    "on tour": "#578c42",
    "trip accounting closure": "#168aef",
    "booking closed": "#25b52a",
    "pending review": "#f6c1ff",
    "review done": "#34a617",
    "request qualified": "#8a37be",
    "proposal sent": "#98d681",
    "mi - migrated": "#f27e22",
    "testing": "#4137be"
  };

  if (colors[normalizedStage]) {
    return colors[normalizedStage];
  }

  const displayStageAliases = {
    "qu - quotation": "quotation",
    "cc - copy quote": "copy quote",
    "ip - in progress": "in progress",
    "ir - in review": "in review",
    "ac - accepted": "closed won",
    "cf - confirmed": "confirmed",
    "cl - closed": "closed",
    "cg - cancelled w/charges": "cancelled w/charges",
    "cx - cancelled": "closed lost",
    "de - dead": "dead",
    "ir - migrated": "mi - migrated"
  };

  return colors[displayStageAliases[normalizedStage]] || "";
}

export function isSmallBookingViewport() {
  return Boolean(window.matchMedia?.("(max-width: 1080px)").matches);
}

export function isBookingQueueCollapsed(state) {
  return Boolean(state.bookingBrowserCollapsed || (isSmallBookingViewport() &&
    (state.selectedBookingId || state.bookingWorkspaceLoadingLabel) &&
    !state.bookingBrowserSmallQueueOpen && !state.bookingBrowserWide));
}

function applyBookingBrowserLayoutState(elements, state) {
  var isWide = Boolean(state.bookingBrowserWide);
  var isCollapsed = isBookingQueueCollapsed(state);
  const queueHadFocus = elements.bookingBrowserPanel?.contains(document.activeElement);

  if (elements.bookingHubShell) {
    elements.bookingHubShell.classList.toggle("is-browser-collapsed", isCollapsed);
  }

  if (elements.bookingBrowserPanel) {
    updateBookingQueueOverlay(elements.bookingBrowserPanel, isWide && !isCollapsed);
    elements.bookingBrowserPanel.classList.toggle("is-wide", isWide && !isCollapsed);
    elements.bookingBrowserPanel.classList.toggle("is-collapsed", isCollapsed);
  }

  if (elements.bookingBrowserHead) {
    elements.bookingBrowserHead.closest("table").classList.toggle("is-wide", isWide);
  }

  if (elements.bookingBrowserSizeToggle) {
    elements.bookingBrowserSizeToggle.innerHTML = isWide
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3v6H3M3 3l6 6M15 3v6h6M21 3l-6 6M9 21v-6H3M3 21l6-6M15 21v-6h6M21 21l-6-6"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M3 3l6 6M16 3h5v5M21 3l-6 6M8 21H3v-5M3 21l6-6M16 21h5v-5M21 21l-6-6"/></svg>';
    elements.bookingBrowserSizeToggle.setAttribute("aria-label", isWide ? "Make booking queue compact" : "Expand booking queue");
    elements.bookingBrowserSizeToggle.setAttribute("title", isWide ? "Make compact" : "Expand");
    elements.bookingBrowserSizeToggle.setAttribute("aria-expanded", String(isWide && !isCollapsed));
    elements.bookingBrowserSizeToggle.disabled = isCollapsed;
  }

  if (elements.bookingBrowserCollapseToggle) {
    elements.bookingBrowserCollapseToggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
    elements.bookingBrowserCollapseToggle.setAttribute("aria-label", "Close booking queue");
    elements.bookingBrowserCollapseToggle.setAttribute("title", "Close booking queue");
  }

  if (elements.bookingBrowserRailToggle) {
    elements.bookingBrowserRailToggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5.5h14v13H5zM8 9h7M8 13h7"/></svg><span>Bookings</span>';
    elements.bookingBrowserRailToggle.setAttribute("aria-label", "Open booking queue");
    elements.bookingBrowserRailToggle.setAttribute("title", "Open booking queue");
    elements.bookingBrowserRailToggle.hidden = !isCollapsed;
    elements.bookingBrowserRailToggle.setAttribute("aria-expanded", String(!isCollapsed));
  }
  if (isCollapsed && isSmallBookingViewport() && queueHadFocus &&
      document.activeElement !== elements.bookingBrowserRailToggle) {
    elements.bookingMainShell?.focus({ preventScroll: true });
    elements.bookingHubShell?.scrollIntoView({ block: "start" });
  }
}

function renderSummaryEmptyState() {
  return [
    '<section class="summary-empty-state">',
    '  <span class="summary-empty-eyebrow">No booking loaded</span>',
    '  <strong>Select a booking to see its operational context.</strong>',
    '  <p>Use the queue on the left or the search field above to load a record and continue working without leaving the workspace.</p>',
    "</section>"
  ].join("");
}

function renderSummaryMainPanel(booking, viewName) {
  if (viewName === "special") return renderSpecialHandling(booking);
  if (viewName === "financial") {
    return renderFinancialSummaryView(booking);
  }

  return renderBookingOverview(booking, getTripDurationLabel(booking));
}

function renderFinancialSummaryView(booking) {
  return renderBookingFinancial(booking, getGrossMarginValue(booking), getNetMarginValue(booking));
}

function renderSummaryHero(booking) {
  return [
    '<section class="summary-overview-hero">',
    '  <div class="summary-overview-bar">',
    '    <span class="summary-overview-kicker">Booking reference</span>',
    '    <strong class="summary-overview-bar-title">MFSP ' + escapeHtml(booking.MFSP_Reference || "-") + "</strong>",
    "  </div>",
    '  <div class="summary-overview-meta summary-overview-meta-inline">',
    '    <article class="summary-overview-meta-item">',
    '      <span class="label">Arrival</span>',
    '      <strong>' + escapeHtml(formatDate(booking.Arrival_Date)) + "</strong>",
    "    </article>",
    '    <article class="summary-overview-meta-item">',
    '      <span class="label">Departure</span>',
    '      <strong>' + escapeHtml(formatDate(booking.Departure_Date)) + "</strong>",
    "    </article>",
    '    <article class="summary-overview-meta-item">',
    '      <span class="label">Trip Duration</span>',
    '      <strong>' + escapeHtml(getTripDurationLabel(booking)) + "</strong>",
    "    </article>",
    '    <article class="summary-overview-meta-item">',
    '      <span class="label">Travelers</span>',
    '      <strong>' + escapeHtml(firstTextValue(booking.Travelers_Number, booking.Travellers_Number)) + "</strong>",
    "    </article>",
    "  </div>",
    "</section>"
  ].join("");
}

function renderWorkspaceEmptyState(state) {
  if (state.bookingWorkspaceLoadingLabel) {
    return renderBookingLoading(state);
  }
  const isBookingQueueLoading = !state.initialized || state.bookingBrowserLoading;

  if (isBookingQueueLoading) {
    return [
      '<section class="workspace-surface workspace-empty-state workspace-empty-state--loading" aria-live="polite">',
      '  <div class="workspace-empty-state-copy">',
      '    <span class="table-loading-indicator" aria-hidden="true"></span>',
      '    <strong>Please wait, loading your workspace…</strong>',
      '  </div>',
      '</section>'
    ].join("");
  }

  return [
    '<section class="workspace-surface workspace-empty-state">',
    '  <div class="workspace-empty-state-copy">',
      '    <span class="workspace-welcome-mark" aria-hidden="true">↗</span>',
    '    <span class="workspace-section-eyebrow">Booking workspace</span>',
    '    <strong>Choose a booking to start working</strong>',
    "  </div>",
    "</section>"
  ].join("");
}

function renderWorkspaceDashboard(booking) {
  const tripContactLabel = normalizeComparableText(getBookingValue(booking, ["Client_Type"])) === "direct client"
    ? "Trip main contact"
    : "Agent";

  return [
    '<section class="workspace-surface workspace-hero-card booking-header">',
    '  <div class="workspace-hero-top booking-header-top">',
    '    <div class="workspace-hero-copy">',
    '      <h2 class="booking-header-title"><span>' + escapeHtml(booking.Deal_Name || "Booking") + '</span><span class="booking-header-reference-group"><span class="booking-header-title-separator" aria-hidden="true">|</span><span class="booking-header-reference">' + escapeHtml(booking.MFSP_Reference || "-") + '</span></span></h2>',
    '      <div class="booking-header-team-line"><span>Owner</span><strong>' + escapeHtml(getLookupName(booking.Owner) || "Not assigned") + '</strong><button type="button" class="booking-team-edit" data-edit-booking-team aria-label="Edit trip team" title="Edit trip team"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m15 5 4 4M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15Z"/></svg></button></div>',
    '      <p class="booking-header-agency-contact-line"><span>' + escapeHtml(getLookupName(booking.Account_Name) || "No agency linked") + '</span><span class="booking-header-agent-inline" aria-label="' + escapeHtml(tripContactLabel) + '"><b aria-hidden="true">|</b><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.5-3 2.4-5 5.5-5s5 2 5.5 5M16 5.5a3 3 0 0 1 0 5.7M17.5 14c1.8.4 3 1.8 3.4 4"/></svg>' + escapeHtml(getLookupName(booking.Contact_Name) || "-") + "</span></p>",
    '      <p class="booking-header-agency-line"><span>' + escapeHtml(booking.MFSP_Reference || "-") + " · " + escapeHtml(getLookupName(booking.Account_Name) || "No agency linked") + '</span><span class="booking-header-agent-inline" aria-label="' + escapeHtml(tripContactLabel) + '"><b aria-hidden="true">|</b><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.5-3 2.4-5 5.5-5s5 2 5.5 5M16 5.5a3 3 0 0 1 0 5.7M17.5 14c1.8.4 3 1.8 3.4 4"/></svg>' + escapeHtml(getLookupName(booking.Contact_Name) || "-") + "</span></p>",
    '  <div class="booking-header-metadata" aria-label="Booking details">',
    '    <span class="booking-header-metadata-item"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"/></svg>' + escapeHtml(formatDate(booking.Arrival_Date)) + " - " + escapeHtml(formatDate(booking.Departure_Date)) + "</span>",
    '    <span class="booking-header-metadata-item"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>' + escapeHtml(getTripDurationLabel(booking)) + "</span>",
    '    <span class="booking-header-metadata-item"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.5-3 2.4-5 5.5-5s5 2 5.5 5M16 5.5a3 3 0 0 1 0 5.7M17.5 14c1.8.4 3 1.8 3.4 4"/></svg>' + escapeHtml(firstTextValue(booking.Travelers_Number, booking.Travellers_Number)) + " travelers</span>",
    "  </div>",
    "    </div>",
    "  </div>",
    '  <div class="booking-header-trip-line">' + escapeHtml(formatDate(booking.Arrival_Date)) + " → " + escapeHtml(formatDate(booking.Departure_Date)) + "<span>·</span>" + escapeHtml(getTripDurationLabel(booking)) + "<span>·</span>" + escapeHtml(firstTextValue(booking.Travelers_Number, booking.Travellers_Number)) + " travelers</div>",
    '  <div class="workspace-workflow-slot"></div>',
    "</section>"
  ].join("");
}

function buildWorkspaceContextItem(label, value) {
  return [
    '<article class="workspace-context-item">',
    '  <span class="label">' + escapeHtml(label) + "</span>",
    '  <strong>' + escapeHtml(value || "-") + "</strong>",
    "</article>"
  ].join("");
}

function renderBookingActionArea(elements, booking, state) {
  renderSpecialStatus(elements, state, () => document.dispatchEvent(new CustomEvent("booking-open-wow")));
  if (!booking) {
    elements.actionEzusSyncAt.textContent = "-";
    if (elements.bookingTravelStatus) {
      elements.bookingTravelStatus.textContent = "-";
    }
    if (elements.bookingDeskStatus) {
      elements.bookingDeskStatus.textContent = "-";
    }
    if (elements.bookingSyncInfo) {
      elements.bookingSyncInfo.removeAttribute("data-tooltip");
      elements.bookingSyncInfo.hidden = true;
    }
    if (elements.actionHasAxus) {
      elements.actionHasAxus.textContent = "Not set";
      elements.actionHasAxus.className = "";
    }
    renderItineraryLinkControl(elements, "", state);
    renderBookingQuickAccess(elements, null, "");
    elements.actionEzusSyncWarning.hidden = true;
    elements.actionEzusSyncWarning.textContent = "";
    elements.actionEzusSyncWarning.className = "booking-status-note";
    return;
  }

  const lastSyncAtRaw = getBookingRawValue(booking, [
    "Last_Ezus_Sync_At",
    "Last EZUS Sync At",
    "Last_EZUS_Sync_At"
  ]);
  const lastSyncBy = getBookingValue(booking, [
    "Last_Ezus_Sync_By",
    "Last EZUS Sync By",
    "Last_EZUS_Sync_By"
  ]);
  const hasAxus = getBookingValue(booking, [
    "Has_Axus",
    "Has AXUS",
    "Has_Axus_",
    "AXUS_Created"
  ]);
  const hasAxusState = resolveHasAxusState(hasAxus);
  const syncMessage = buildEzusSyncMessage(booking, lastSyncAtRaw);
  const travelStatus = getBookingTravelStatus(booking);

  var lastSyncAt = lastSyncAtRaw ? new Date(lastSyncAtRaw) : null;
  elements.actionEzusSyncAt.textContent = lastSyncAt && !Number.isNaN(lastSyncAt.getTime())
    ? formatElapsedTime(Date.now() - lastSyncAt.getTime()) + " ago"
    : "No sync recorded";
  if (elements.bookingSyncInfo) {
    elements.bookingSyncInfo.hidden = !lastSyncAtRaw;
    elements.bookingSyncInfo.setAttribute(
      "data-tooltip",
      "Last synchronized by: " + (lastSyncBy || "Unknown") + ". When: " + (lastSyncAtRaw ? formatDateTime(lastSyncAtRaw) : "Unknown")
    );
  }
  if (elements.bookingTravelStatus) {
    elements.bookingTravelStatus.textContent = travelStatus ? travelStatus.label : "Dates unavailable";
  }
  if (elements.actionHasAxus) {
    elements.actionHasAxus.textContent = hasAxusState.label;
    elements.actionHasAxus.className = "action-status-badge " + hasAxusState.className;
  }
  renderItineraryLinkControl(elements, getItineraryLinkValue(booking), state);
  renderBookingQuickAccess(elements, booking, hasAxusState.label);
  renderBookingDeskStatus(elements, booking, state);
  elements.actionEzusSyncWarning.hidden = !syncMessage;
  elements.actionEzusSyncWarning.textContent = syncMessage ? syncMessage.text : "";
  elements.actionEzusSyncWarning.className = "booking-status-note " + (syncMessage ? syncMessage.className : "");
}

function renderBookingQuickAccess(elements, booking, itineraryFormat) {
  if (!elements.bookingQuickAccess) {
    return;
  }

  const deskTicketId = getBookingQuickAccessValue(booking, ["Desk Ticket ID", "Desk_Ticket_ID", "Desk_Ticket_Id", "DeskTicketID"]);
  const workdriveFolderId = getBookingQuickAccessValue(booking, ["Booking_Workdrive_Folder_ID", "Booking Workdrive Folder ID", "Booking_WorkDrive_Folder_ID", "BookingWorkdriveFolderID", "Workdrive_Folder_ID"]);
  const ezusProjectApi = getBookingQuickAccessValue(booking, ["Ezus Project API", "Ezus_Project_API", "Ezus_Project_Api", "EzusProjectAPI", "Ezus_Project_ID"]);
  const axusItineraryId = getBookingQuickAccessValue(booking, ["Axus_ID", "Axus Itinerary ID", "Axus_Itinerary_ID", "AXUS_Itinerary_ID", "Axus_Itinerary_Id", "AXUS Itinerary ID"]);
  const isAxus = itineraryFormat === "AXUS";

  setQuickAccessLink(elements.quickAccessDesk, deskTicketId, "https://desk.zoho.eu/agent/madeforspainandportugal/new-request-handling/tickets/details/");
  setQuickAccessLink(elements.quickAccessWorkdrive, workdriveFolderId, "https://workdrive.zoho.eu/folder/");
  if (elements.quickAccessWorkdriveCreate) elements.quickAccessWorkdriveCreate.hidden = !booking || Boolean(workdriveFolderId);
  setQuickAccessLink(elements.quickAccessEzus, ezusProjectApi, "https://pro.ezus.io/project?id=");
  setQuickAccessLink(elements.quickAccessAxus, isAxus ? axusItineraryId : "", "https://axustravelapp.com/admin/itinerary/");

  if (elements.quickAccessBookingLinks) {
    elements.quickAccessBookingLinks.hidden = !booking;
  }
  elements.bookingQuickAccess.hidden = false;
}

function getBookingQuickAccessValue(booking, fieldNames) {
  const value = booking ? getBookingValue(booking, fieldNames) : "";
  return value && value !== "-" ? value : "";
}

function setQuickAccessLink(linkElement, id, urlPrefix) {
  if (!linkElement) {
    return;
  }

  if (urlPrefix === "https://pro.ezus.io/project?id=" && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(String(id || "").trim())) id = "";

  linkElement.hidden = !id;
  if (id) {
    linkElement.href = urlPrefix + encodeURIComponent(id);
  } else {
    linkElement.removeAttribute("href");
  }
}

function renderItineraryLinkControl(elements, itineraryLink, state) {
  if (!elements.actionItineraryOpen || !elements.actionItineraryEdit || !elements.actionItineraryForm) {
    return;
  }

  const hasItineraryLink = Boolean(itineraryLink);
  const salesStandard = String(state?.currentUserRelationshipProfile || "").trim().replace(/\s+/g, " ").toLowerCase() === "sales standard";
  elements.actionItineraryLink.classList.toggle("is-missing", !hasItineraryLink && !salesStandard);
  elements.actionItineraryLink.classList.toggle("is-empty-neutral", !hasItineraryLink && salesStandard);
  elements.actionItineraryOpen.hidden = false;
  elements.actionItineraryOpen.textContent = hasItineraryLink ? "Open itinerary ↗" : salesStandard ? "FID Itinerary link empty" : "FID Itinerary link required";
  elements.actionItineraryOpen.setAttribute("aria-label", hasItineraryLink ? "Open itinerary" : salesStandard ? "FID Itinerary link empty" : "Add required FID itinerary link");
  elements.actionItineraryEdit.hidden = !hasItineraryLink;
  elements.actionItineraryEdit.textContent = "Edit";
  elements.actionItineraryForm.hidden = true;
  elements.actionItineraryLink.classList.remove("is-editing");
}

function getItineraryLinkValue(booking) {
  var fieldNames = ["Axus_Link", "AXUS_Link", "AXUS Link", "Axus Link"];

  for (var index = 0; index < fieldNames.length; index += 1) {
    var rawValue = booking && booking[fieldNames[index]];
    var itineraryLink = rawValue === null || rawValue === undefined ? "" : String(rawValue).trim();
    var normalizedLink = itineraryLink.toLowerCase();

    if (itineraryLink && normalizedLink !== "null" && normalizedLink !== "undefined" && itineraryLink !== "-") {
      return itineraryLink;
    }
  }

  return "";
}

function renderBookingDeskStatus(elements, booking, state) {
  if (!elements.bookingDeskStatus) {
    return;
  }

  var ticketId = firstTextValue(booking.Desk_Ticket_ID, booking.Desk_Ticket_Id, booking.DeskTicketID, booking["Desk Ticket ID"]);
  var ticket = state && state.deskTicket;

  if (!ticketId || ticketId === "-") {
    elements.bookingDeskStatus.textContent = "No Desk ticket";
    return;
  }

  if (state && state.deskTicketLoading) {
    elements.bookingDeskStatus.textContent = "Loading latest interaction…";
    return;
  }

  if (state && state.deskTicketError) {
    elements.bookingDeskStatus.textContent = "Interaction unavailable";
    return;
  }

  if (!ticket) {
    elements.bookingDeskStatus.textContent = "No interaction available";
    return;
  }

  elements.bookingDeskStatus.textContent = formatDeskLatestInteraction(ticket);
}

export function formatDeskLatestInteraction(ticket) {
  if (!ticket) return "No interaction available";
  var interaction = ticket.latest_interaction || {};
  var party = interaction.party === "agent" ? "Our team" : interaction.party === "customer" ? "Client" : "System";
  var author = interaction.author_name ? " · " + interaction.author_name : "";
  var interactionTime = interaction.created_time ? new Date(interaction.created_time) : null;
  var elapsed = interactionTime && !Number.isNaN(interactionTime.getTime())
    ? " · " + formatElapsedTime(Date.now() - interactionTime.getTime()) + " ago"
    : "";

  return party + author + elapsed;
}

function renderBookingBlueprintPanel(state) {
  const blueprintState = state.bookingBlueprint;
  const processInfo = blueprintState && blueprintState.processInfo && typeof blueprintState.processInfo === "object"
    ? blueprintState.processInfo
    : {};
  const currentPicklist = processInfo.current_picklist && typeof processInfo.current_picklist === "object"
    ? processInfo.current_picklist
    : {};
  const transitions = Array.isArray(blueprintState && blueprintState.transitions)
    ? blueprintState.transitions
    : [];
  const orderedTransitions = transitions.slice().sort(function (left, right) {
    return Number(isClosingBookingTransition(left)) - Number(isClosingBookingTransition(right));
  });
  const currentStateLabel = currentPicklist.value || processInfo.field_value || "-";
  const currentStateColor = currentPicklist.colour_code || "#0f766e";

  if (state.bookingBlueprintLoading) {
    return renderBookingBlueprintPlaceholder(
      "Workflow",
      "Fetching the current stage and available actions for this booking.",
      "summary-blueprint-panel--loading"
    );
  }

  if (state.bookingBlueprintError) {
    return renderBookingBlueprintPlaceholder(
      "Workflow",
      state.bookingBlueprintError,
      "summary-blueprint-panel--error"
    );
  }

  return [
    '<section class="booking-workflow">',
    '  <div class="booking-workflow-heading">',
    '    <span class="booking-workflow-title">Workflow</span>',
    "  </div>",
    '  <div class="booking-workflow-row">',
    '    <div class="booking-workflow-timeline" aria-label="Booking workflow status">',
    '        <span class="summary-blueprint-state" style="' + escapeHtml(buildBlueprintStateStyle(currentStateColor)) + '">' + escapeHtml(currentStateLabel) + "</span>",
    "    </div>",
    orderedTransitions.length
      ? '    <div class="booking-workflow-actions">' + renderBookingBlueprintTransitions(orderedTransitions, state.bookingBlueprintExecuting) + "</div>"
      : '    <span class="booking-workflow-empty">No workflow actions are available for your user at this stage.</span>',
    "  </div>",
    "</section>"
  ].join("");
}

function renderBookingBlueprintPlaceholder(title, message, modifierClass) {
  const panelClassName = ["booking-workflow", modifierClass || ""].filter(Boolean).join(" ");

  return [
    '<section class="' + escapeHtml(panelClassName) + '">',
    '  <span class="booking-workflow-title">' + escapeHtml(title || "Workflow") + "</span>",
    '  <span class="booking-workflow-empty">' + escapeHtml(message || "") + "</span>",
    "</section>"
  ].join("");
}

function renderBookingBlueprintTransitions(transitions, busy) {
  return '<div class="summary-blueprint-transition-list">' +
    '<div class="workflow-transition-group">' + renderWorkflowTransitionButtons(transitions, true, busy) + "</div>" +
    "</div>";
}

function renderWorkflowTransitionButtons(transitions, canContainPrimary, busy) {
  return transitions.map(function (transition, index) {
    const transitionId = transition && transition.id ? String(transition.id) : "";
    const transitionName = transition && transition.name ? String(transition.name) : (transition && transition.next_field_value ? String(transition.next_field_value) : "Transition");
    const transitionColor = transition && transition.color_code ? String(transition.color_code) : "#eefaf7";
    const transitionTextColor = transition && transition.text_color_code ? String(transition.text_color_code) : "#132019";
    const transitionFields = Array.isArray(transition && transition.fields) ? transition.fields : [];
    const requiresFields = transitionFields.length > 0;
    const isDisabled = busy || !transitionId || transition && transition.criteria_matched === false;
    const normalizedName = normalizeComparableText(transitionName);
    const isDestructive = normalizedName.indexOf("cancel") !== -1 || normalizedName.indexOf("dead") !== -1;
    const actionClassName = ["blueprint-transition-button", canContainPrimary && index === 0 && !isDisabled ? "blueprint-transition-button--primary" : "", isDestructive ? "blueprint-transition-button--danger" : ""].filter(Boolean).join(" ");
    const helperText = requiresFields
      ? transitionFields.length + (transitionFields.length === 1 ? " transition field" : " transition fields")
      : transition && transition.next_field_value
        ? "Move to: " + transition.next_field_value
        : "Ready to run";

    return [
      '<button class="' + escapeHtml(actionClassName) + '" type="button" title="' + escapeHtml(transitionName) + '" data-blueprint-transition-id="' + escapeHtml(transitionId) + '" data-blueprint-transition-name="' + escapeHtml(transitionName) + '" style="' + escapeHtml(buildBlueprintTransitionStyle(transitionColor, transitionTextColor)) + '"' + (isDisabled ? " disabled" : "") + ">",
      '  <span class="blueprint-transition-button-name">' + escapeHtml(transitionName) + "</span>",
      '  <span class="blueprint-transition-button-meta">' + escapeHtml(helperText) + "</span>",
      "</button>"
    ].join("");
  }).join("");
}

function isClosingBookingTransition(transition) {
  const targetStage = normalizeComparableText(transition && transition.next_field_value || "");
  const transitionState = normalizeComparableText(transition && transition.state || "");

  if (transitionState === "closed") {
    return true;
  }

  return ["closed", "cancelled", "canceled", "dead", "booking completed", "trip accounting closure"].some(function (closingStage) {
    return targetStage.indexOf(closingStage) !== -1;
  });
}

function buildSummaryItem(label, value) {
  const normalizedValue = value !== null && value !== undefined && value !== "" ? String(value) : "-";

  return [
    '<article class="summary-card-item">',
    '  <span class="label">' + escapeHtml(label) + "</span>",
    '  <strong>' + escapeHtml(normalizedValue) + "</strong>",
    "</article>"
  ].join("");
}

function buildSummaryMetricRow(label, value) {
  return [
    '<div class="summary-metric-row">',
    '  <span class="label">' + escapeHtml(label) + "</span>",
    '  <strong>' + escapeHtml(value !== null && value !== undefined && value !== "" ? String(value) : "-") + "</strong>",
    "</div>"
  ].join("");
}

export function isBookingSyncRequired(booking) {
  if (!booking) return false;
  const lastSyncAtRaw = getBookingRawValue(booking, ["Last_Ezus_Sync_At", "Last EZUS Sync At", "Last_EZUS_Sync_At"]);
  return Boolean(buildEzusSyncMessage(booking, lastSyncAtRaw));
}

function buildEzusSyncMessage(booking, lastSyncAtRaw) {
  const stage = String(getBookingStageValue(booking) || "").trim();
  const staleStages = {
    testing: true,
    "reservation in progress": true,
    "reservation in progresss": true,
    "changes requested": true,
    quotation: true
  };
  const normalizedStage = normalizeComparableText(stage);

  if (!lastSyncAtRaw) {
    return staleStages[normalizedStage]
      ? { text: "You must sync", className: "action-sync-message--alert" }
      : null;
  }

  const lastSyncAt = new Date(lastSyncAtRaw);

  if (Number.isNaN(lastSyncAt.getTime())) {
    return null;
  }

  const elapsedMs = Date.now() - lastSyncAt.getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  if (staleStages[normalizedStage] && elapsedMs > dayMs) {
    return {
      text: "You must sync",
      className: "action-sync-message--alert"
    };
  }

  return null;
}

function resolveHasAxusState(value) {
  const normalizedValue = normalizeComparableText(value);

  if (normalizedValue.indexOf("yes") !== -1) {
    return {
      label: "AXUS",
      className: "action-status-badge--axus"
    };
  }

  if (normalizedValue === "no" || normalizedValue.indexOf("no") !== -1) {
    return {
      label: "EZUS",
      className: "action-status-badge--ezus"
    };
  }

  return {
    label: value || "Unknown",
    className: "action-status-badge--neutral"
  };
}

function formatElapsedTime(elapsedMs) {
  var minuteMs = 60 * 1000;
  var hourMs = 60 * minuteMs;
  var dayMs = 24 * hourMs;
  var roundedValue;

  if (elapsedMs < hourMs) {
    roundedValue = Math.max(1, Math.floor(elapsedMs / minuteMs));
    return roundedValue + (roundedValue === 1 ? " minute" : " minutes");
  }

  if (elapsedMs < dayMs) {
    roundedValue = Math.max(1, Math.floor(elapsedMs / hourMs));
    return roundedValue + (roundedValue === 1 ? " hour" : " hours");
  }

  roundedValue = Math.max(1, Math.floor(elapsedMs / dayMs));
  return roundedValue + (roundedValue === 1 ? " day" : " days");
}

function getTripDurationLabel(booking) {
  var explicitDuration = getBookingValue(booking, ["Trip_Duration", "Trip_Duration_Days"]);

  if (explicitDuration && explicitDuration !== "-") {
    const numericDuration = Number(explicitDuration);
    if (!isNaN(numericDuration)) {
      return numericDuration + (numericDuration === 1 ? " day" : " days");
    }

    return explicitDuration;
  }

  var arrival = parseDateOnlyValue(booking.Arrival_Date);
  var departure = parseDateOnlyValue(booking.Departure_Date);

  if (!arrival || !departure) {
    return "-";
  }

  var diffDays = Math.round((departure.getTime() - arrival.getTime()) / (24 * 60 * 60 * 1000));
  var normalizedDays = Math.max(diffDays, 1);

  return normalizedDays + (normalizedDays === 1 ? " day" : " days");
}

function getBookingTravelStatus(booking) {
  var arrival = parseDateOnlyValue(booking.Arrival_Date);
  var departure = parseDateOnlyValue(booking.Departure_Date);

  if (!arrival || !departure) {
    return null;
  }

  var today = new Date();
  today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  var dayMs = 24 * 60 * 60 * 1000;

  if (today < arrival) {
    var daysToArrival = Math.round((arrival.getTime() - today.getTime()) / dayMs);
    return {
      type: "upcoming",
      label: daysToArrival + (daysToArrival === 1 ? " day to arrival" : " days to arrival")
    };
  }

  if (today <= departure) {
    return { type: "on-tour", label: "On Tour" };
  }

  var daysSinceDeparture = Math.round((today.getTime() - departure.getTime()) / dayMs);
  return {
    type: "past",
    label: daysSinceDeparture + (daysSinceDeparture === 1 ? " day since departure" : " days since departure")
  };
}

function parseDateOnlyValue(value) {
  var normalized = String(value || "").trim();

  if (!normalized) {
    return null;
  }

  var match = normalized.match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (!match) {
    return null;
  }

  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function buildBookingBrowserOwnerOptions(state) {
  return Array.isArray(state.bookingBrowserOwnerOptions)
    ? state.bookingBrowserOwnerOptions.slice()
    : [];
}

function buildBookingBrowserSearchByOptions(selectedValue) {
  const options = [
    { value: "booking_owner", label: "Owner" },
    { value: "sales_rep", label: "Sales rep" },
    { value: "reservations_rep", label: "Reservations rep" },
    { value: "accounting_rep", label: "Accounting rep" },
    { value: "guest_relations_rep", label: "Guest relations rep" },
    { value: "hour_rep", label: "24h rep" }
  ];

  return options.map(function (option) {
    return '<option value="' + option.value + '"' + (option.value === selectedValue ? " selected" : "") + ">" +
      escapeHtml(option.label) +
      "</option>";
  }).join("");
}

function buildBookingBrowserOwnerOptionMarkup(ownerOptions, selectedOwnerId) {
  const selectedOption = (ownerOptions || []).find(function (option) {
    return option && option.value === selectedOwnerId;
  });
  const selectedRole = String(selectedOption && selectedOption.role || "").trim();
  const groups = {};

  (ownerOptions || []).forEach(function (option) {
    if (!option || !option.value || !option.label) {
      return;
    }

    const role = String(option.role || "Other").trim() || "Other";
    groups[role] = groups[role] || [];
    groups[role].push(option);
  });

  const roles = Object.keys(groups).sort(function (left, right) {
    if (left === selectedRole) {
      return -1;
    }
    if (right === selectedRole) {
      return 1;
    }
    return left.localeCompare(right);
  });
  const placeholder = '<option value="">All users</option>';

  return placeholder + roles.map(function (role) {
    const options = groups[role].sort(function (left, right) {
      return left.label.localeCompare(right.label);
    }).map(function (option) {
      return '<option value="' + escapeHtml(option.value) + '"' + (option.value === selectedOwnerId ? " selected" : "") + ">" +
        escapeHtml(option.label) +
        "</option>";
    }).join("");

    return '<optgroup label="' + escapeHtml(role) + '">' + options + "</optgroup>";
  }).join("");
}

function buildBookingBrowserStageOptions(bookings, fallbackStages) {
  if (Array.isArray(fallbackStages) && fallbackStages.length) {
    return fallbackStages.slice().sort();
  }

  const seen = {};
  const stages = [];

  bookings.forEach(function (booking) {
    var stage = String(getBookingStageValue(booking) || "").trim();

    if (!stage || seen[stage]) {
      return;
    }

    seen[stage] = true;
    stages.push(stage);
  });

  (fallbackStages || []).forEach(function (stage) {
    var normalizedStage = String(stage || "").trim();

    if (!normalizedStage || seen[normalizedStage]) {
      return;
    }

    seen[normalizedStage] = true;
    stages.push(normalizedStage);
  });

  return stages.sort();
}

function filterBookingsForBrowser(bookings, state) {
  if (!state.bookingBrowserFiltersApplied) return bookings;
  if (!state.bookingBrowserStages.length) return [];

  var selectedStages = state.bookingBrowserStages.map(function (stage) {
    return normalizeComparableText(stage);
  });

  return bookings.filter(function (booking) {
    const stageValue = normalizeComparableText(getBookingStageValue(booking) || "");
    const matchesStage = !selectedStages.length || selectedStages.indexOf(stageValue) !== -1;

    // The API query already applies the selected search field and User ID.
    // Do not re-check Booking Owner here, because the selected field can be a rep lookup.
    return matchesStage;
  }).sort(function (left, right) {
    const leftArrival = left.Arrival_Date || "";
    const rightArrival = right.Arrival_Date || "";

    if (leftArrival === rightArrival) {
      return String(left.Deal_Name || "").localeCompare(String(right.Deal_Name || ""));
    }

    return leftArrival.localeCompare(rightArrival);
  });
}

function getBookingBrowserStagesLabel(allStages, selectedStages) {
  if (!selectedStages.length) {
    return "Select stages";
  }

  if (selectedStages.length === allStages.length) {
    return "All stages";
  }

  if (selectedStages.length === 1) {
    return queueStageLabel(selectedStages[0]);
  }

  return selectedStages.length + " stages selected";
}

function buildBlueprintStateStyle(color) {
  return [
    "background:" + color,
    "border-color:" + color,
    "color:" + getReadableTextColor(color)
  ].join("; ");
}

function buildBlueprintTransitionStyle(backgroundColor, textColor) {
  const softenedBackground = buildSoftenedBlueprintColor(backgroundColor, 0.1);
  const softenedBorder = buildSoftenedBlueprintColor(backgroundColor, 0.72);
  const metaColor = textColor || "rgba(19,32,25,0.72)";

  return [
    "background:" + softenedBackground,
    "border-color:" + softenedBorder,
    "--blueprint-hover-border:" + softenedBorder,
    "color:#132019",
    "--blueprint-meta-color:" + metaColor
  ].join("; ");
}

function getReadableTextColor(color) {
  const hex = String(color || "").replace("#", "").trim();

  if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
    return "#ffffff";
  }

  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4, 6), 16);
  const luminance = (red * 0.299) + (green * 0.587) + (blue * 0.114);

  return luminance > 170 ? "#132019" : "#ffffff";
}

function buildSoftenedBlueprintColor(color, alpha) {
  const hex = String(color || "").replace("#", "").trim();

  if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
    return color;
  }

  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4, 6), 16);

  return "rgba(" + red + ", " + green + ", " + blue + ", " + alpha + ")";
}

function getBookingValue(booking, keys) {
  var rawValue = getBookingRawValue(booking, keys);

  if (rawValue === null || rawValue === undefined || rawValue === "") {
    return "-";
  }

  if (Array.isArray(rawValue)) {
    var values = rawValue.map(function (value) {
      return getLookupName(value) || String(value || "");
    }).filter(function (value) {
      return value !== "";
    });

    return values.length ? values.join(", ") : "-";
  }

  if (typeof rawValue === "object") {
    return getLookupName(rawValue) || "-";
  }

  return String(rawValue);
}

function getBookingRawValue(booking, keys) {
  for (var index = 0; index < keys.length; index += 1) {
    var value = booking[keys[index]];

    if (value === null || value === undefined || value === "") {
      continue;
    }

    return value;
  }

  return "";
}

function getGrossMarginValue(booking) {
  var rawValue = getBookingRawValue(booking, ["Gross_Margin", "Gross_Margin_Amount"]);

  if (rawValue !== "") {
    return rawValue;
  }

  if (booking.Sales_Price_inc_Taxes != null && String(booking.Sales_Price_inc_Taxes).trim() !== "" &&
      booking.Purchase_Price_inc_Taxes != null && String(booking.Purchase_Price_inc_Taxes).trim() !== "" &&
      Number.isFinite(Number(booking.Sales_Price_inc_Taxes)) && Number.isFinite(Number(booking.Purchase_Price_inc_Taxes))) {
    return Number(booking.Sales_Price_inc_Taxes) - Number(booking.Purchase_Price_inc_Taxes);
  }

  return "";
}

function getNetMarginValue(booking) {
  var rawValue = getBookingRawValue(booking, ["Net_Margin", "Net_Margin_Amount"]);

  if (rawValue !== "") {
    return rawValue;
  }

  return "";
}

function firstTextValue() {
  for (var index = 0; index < arguments.length; index += 1) {
    var candidate = arguments[index];

    if (candidate !== null && candidate !== undefined && String(candidate).trim() !== "") {
      return String(candidate).trim();
    }
  }

  return "-";
}
