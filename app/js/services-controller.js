import { runBulkServiceStatus, bulkServiceStatusSummary } from "./bulk-service-status.js";
import { showServiceStatusProgress } from "./service-status-progress.js";
import { crmExecuteFunction, crmUpdateRecord, crmGetFields, crmGetRecord, crmGetPendingServiceWrite } from "./api.js";
import { startDraftLoading, stopDraftLoading } from "./draft-loading.js";
import { MODULES, SERVICE_TABLE_COLUMNS, SERVICE_TABLE_COLUMNS_STORAGE_KEY } from "./constants.js";
import { buildGroupedRows } from "./data.js";
import { isBookingSyncRequired } from "./booking-shell.js";
import { resetServiceColumnWidths } from "./service-column-resizing.js";
import { elements } from "./dom.js";
import {
  applyStatusSelectAppearance,
  clearLoading,
  renderActiveTab,
  renderSelectionPanel,
  renderServicePaymentStatus,
  renderServicesTable,
  setError,
  setNotice,
  showLoading
} from "./render.js";
import { state } from "./state.js";
import { escapeHtml, getServiceSupplierName, normalizeComparableText } from "./utils.js";

let reloadBookingWorkspaceHandler = null;
let syncBookingHandler = null;
let serviceStatusPreviewFeedbackTimeout = 0;
let draggedServiceColumnKey = "";
let paymentStatusOptionsRequest = null;

export async function loadServicePaymentStatusOptions() {
  if (state.servicePaymentStatusOptions?.length) return;
  if (paymentStatusOptionsRequest) return paymentStatusOptionsRequest;
  paymentStatusOptionsRequest = (async () => {
    try {
      const fields = await crmGetFields(MODULES.bookingServices);
      const field = fields.find(item => item.api_name === "Payment_Status");
      const options = (field?.pick_list_values || []).filter(option => option.type !== "unused").map(option => ({
        value: String(option.actual_value ?? option.display_value ?? ""),
        label: String(option.display_value ?? option.actual_value ?? "")
      }));
      if (!options.length) throw new Error("Could not load the Payment Status options from CRM. Reopen the service to retry.");
      state.servicePaymentStatusOptions = options;
      state.servicePaymentStatusError = "";
    } catch (error) {
      state.servicePaymentStatusError = error.message || "Could not load payment statuses.";
    } finally {
      paymentStatusOptionsRequest = null;
      renderServicePaymentStatus(elements, state);
    }
  })();
  return paymentStatusOptionsRequest;
}

export async function onSelectedServicePaymentStatusChange() {
  const service = state.selectedService;
  const bookingId = state.selectedBookingId, workspaceRequestId = state.bookingWorkspaceRequestId;
  const isCurrent = () => state.selectedService === service && state.selectedBookingId === bookingId && state.bookingWorkspaceRequestId === workspaceRequestId;
  const value = elements.fieldPaymentStatus.value;
  if (!service || state.syncingEzus || state.serviceLockLoading || state.serviceStatusSaving || state.bulkStatusSaving || state.servicePaymentStatusSaving || state.serviceUnconfirmedSaves?.[service.id] || value === (service.Payment_Status ?? "") || !state.servicePaymentStatusOptions?.some(option => option.value === value)) return;
  state.servicePaymentStatusSaving = true;
  renderServicePaymentStatus(elements, state);
  showLoading(elements, state, "Saving payment status...");
  try {
    const result = await crmUpdateRecord(MODULES.bookingServices, { id: service.id, Payment_Status: value }, { expectedRecord: service });
    if (String(result?.code || "").toUpperCase() !== "SUCCESS" || result?.status === "error") {
      throw new Error(result?.message || "CRM did not confirm the payment status update.");
    }
    service.Payment_Status = value;
    const current = state.services.find(item => item.id === service.id);
    if (current) current.Payment_Status = value;
    if (!isCurrent()) return;
    renderServicesWorkspace();
    setNotice(elements, "");
  } catch (error) {
    if (!isCurrent()) return;
    if (error.resultUncertain === true) {
      (state.serviceUnconfirmedSaves ||= {})[service.id] = error.pendingPayload || { id: service.id, Payment_Status: value };
      if (elements.saveService) { elements.saveService.hidden = false; elements.saveService.textContent = 'Check save'; }
    }
    if (error.code === 'CRM_VERSION_CONFLICT') {
      try { const fresh = await crmGetRecord(MODULES.bookingServices, service.id); if (fresh && String(fresh.id) === String(service.id)) Object.assign(service, fresh); } catch (_) { /* Reopening also reloads the baseline. */ }
    }
    setError(elements, error.message || "Could not save payment status.");
  } finally {
    state.servicePaymentStatusSaving = false;
    if (isCurrent()) { clearLoading(elements, state); renderServicePaymentStatus(elements, state); }
  }
}

export function configureServicesController(config) {
  const settings = config || {};
  syncBookingHandler = typeof settings.syncBooking === "function" ? settings.syncBooking : null;
  reloadBookingWorkspaceHandler = typeof settings.reloadBookingWorkspace === "function"
    ? settings.reloadBookingWorkspace
    : null;
}

export function renderServicesWorkspace() {
  renderServicesTable({
    elements: elements,
    state: state,
    onSelectService: selectService,
    onSelectStep: selectStep,
    onToggleStepCollapsed: toggleStepCollapsed,
    onToggleServiceSelection: toggleServiceSelection,
    onToggleGroupSelection: toggleGroupSelection,
    onSortChanged: syncSelectAllCheckbox
  });
  syncSelectAllCheckbox();
  renderSelectionPanel(elements, state);
  renderActiveTab(elements, state);
}

export function initializeServiceTableColumns() {
  state.serviceTableColumns = sanitizeServiceTableColumns(readStoredServiceTableColumns());
}

export function setServiceView(view) {
  state.serviceView = view;
  renderServicesWorkspace();
}

export function setServiceDetailTab(tabName) {
  if (tabName !== "basic" && tabName !== "financial" && tabName !== "step") {
    return;
  }

  const currentNotes = elements.fieldServiceNotes ? elements.fieldServiceNotes.value : "";
  state.serviceDetailTab = tabName;
  renderSelectionPanel(elements, state);
  if (elements.fieldServiceNotes) {
    elements.fieldServiceNotes.value = currentNotes;
  }
}

export function syncBulkPanels() {
  syncBulkStatusActionState();
}

export function toggleBulkStatusPopover() {
  const shouldOpen = elements.bulkStatusPopover.hidden;
  elements.bulkStatusPopover.hidden = !shouldOpen;
  elements.bulkStatusToggle.setAttribute("aria-expanded", shouldOpen ? "true" : "false");
  elements.bulkDraftsMenu.hidden = true;
  elements.bulkDraftsToggle.setAttribute("aria-expanded", "false");
}

export function toggleBulkDraftsMenu() {
  const shouldOpen = elements.bulkDraftsMenu.hidden;
  elements.bulkDraftsMenu.hidden = !shouldOpen;
  elements.bulkDraftsToggle.setAttribute("aria-expanded", shouldOpen ? "true" : "false");
  elements.bulkStatusPopover.hidden = true;
  elements.bulkStatusToggle.setAttribute("aria-expanded", "false");
}

export function closeBulkActionMenus() {
  if (elements.bulkStatusPopover) {
    elements.bulkStatusPopover.hidden = true;
  }
  if (elements.bulkStatusToggle) {
    elements.bulkStatusToggle.setAttribute("aria-expanded", "false");
  }
  if (elements.bulkDraftsMenu) {
    elements.bulkDraftsMenu.hidden = true;
  }
  if (elements.bulkDraftsToggle) {
    elements.bulkDraftsToggle.setAttribute("aria-expanded", "false");
  }
}

export function syncBulkStatusActionState() {
  const hasSelectedServices = Object.keys(state.selectedServiceIds).length > 0;
  elements.applyBulkStatus.disabled = state.bulkStatusSaving || !hasSelectedServices || !elements.bulkStatusEzus.value;
  applyStatusSelectAppearance(elements.bulkStatusEzus, elements.bulkStatusEzus.value);
}

export function onSelectedServiceStatusChange() {
  if (!state.selectedService || state.serviceStatusSaving || state.servicePaymentStatusSaving || state.bulkStatusSaving || state.serviceUnconfirmedSaves?.[state.selectedService.id] || elements.fieldStatusEzus.value === state.selectedService.Status_EZUS || !elements.fieldStatusEzus.value) {
    return;
  }

  state.serviceStatusDraftValue = elements.fieldStatusEzus.value || "";
  if (state.serviceSaveReviews?.[state.selectedService.id]) {
    elements.saveService.hidden = false;
    elements.saveService.textContent = 'Save reviewed changes';
    return;
  }
  onSaveService({ preventDefault: function () {} });
}

export function onRecordRenfePrepayment() {
  if (!state.selectedService || !state.selectedBooking) {
    return;
  }

  openRenfePrepaymentDialog();
}

export function onServiceFilterToggleClick(filterKey, event) {
  event.preventDefault();
  event.stopPropagation();
  state.serviceFilterMenuOpen = state.serviceFilterMenuOpen === filterKey ? "" : filterKey;
  renderServicesWorkspace();
}

export function onServiceMultiFilterChange(filterKey, menuElement, event) {
  const changedInput = event && event.target;

  if (changedInput && changedInput.matches("input[data-service-filter-toggle-all]")) {
    Array.prototype.forEach.call(menuElement.querySelectorAll("input[data-service-filter-option]"), function (input) {
      input.checked = changedInput.checked;
    });
  }

  state.serviceFilters[filterKey] = Array.prototype.map.call(
    menuElement.querySelectorAll("input[data-service-filter-option]:checked"),
    function (input) {
      return input.value;
    }
  );
  applyServiceFilter();
}

export function onServiceSupplierFilterChange() {
  state.serviceFilters.supplier = elements.serviceFilterSupplier.value || "";
  applyServiceFilter();
}

export function onHideNonOperationalServicesChange() {
  state.hideNonOperationalServices = Boolean(elements.hideNonOperationalServices.checked);
  applyServiceFilter();
}

export function onServicesHeadRowChange(event) {
  if (event.target && event.target.id === "services-select-all") {
    toggleAllVisibleServices(event.target.checked);
  }
}

export function onToggleServiceColumnsPanel() {
  state.serviceColumnsPanelOpen = !state.serviceColumnsPanelOpen;
  renderServicesWorkspace();
}

export function onResetServiceColumns() {
  resetServiceColumnWidths();
  state.serviceTableColumns = getDefaultServiceTableColumns();
  saveServiceTableColumns();
  renderServicesWorkspace();
}

export function onServiceColumnsListChange(event) {
  const columnKey = event.target && event.target.getAttribute("data-column-visibility");

  if (!columnKey) {
    return;
  }

  const column = state.serviceTableColumns.find(function (entry) {
    return entry.key === columnKey;
  });

  if (!column) {
    return;
  }

  if (!event.target.checked && getVisibleServiceColumnCount() === 1) {
    event.target.checked = true;
    return;
  }

  column.visible = event.target.checked;
  saveServiceTableColumns();
  renderServicesWorkspace();
}

export function onServiceColumnsListDragStart(event) {
  const row = getColumnEditorRow(event.target);

  if (!row) {
    return;
  }

  draggedServiceColumnKey = row.getAttribute("data-column-key") || "";
  row.classList.add("is-dragging");

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", draggedServiceColumnKey);
  }
}

export function onServiceColumnsListDragOver(event) {
  const row = getColumnEditorRow(event.target);

  if (!row || !draggedServiceColumnKey || row.getAttribute("data-column-key") === draggedServiceColumnKey) {
    return;
  }

  event.preventDefault();
  clearColumnDragIndicators();
  row.classList.add(event.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2
    ? "is-drag-over-after"
    : "is-drag-over-before");

  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "move";
  }
}

export function onServiceColumnsListDrop(event) {
  const targetRow = getColumnEditorRow(event.target);
  const targetKey = targetRow && targetRow.getAttribute("data-column-key");
  const sourceKey = draggedServiceColumnKey || (event.dataTransfer && event.dataTransfer.getData("text/plain"));

  event.preventDefault();
  clearColumnDragIndicators();

  if (!sourceKey || !targetKey || sourceKey === targetKey) {
    return;
  }

  const sourceIndex = state.serviceTableColumns.findIndex(function (column) {
    return column.key === sourceKey;
  });
  const targetIndex = state.serviceTableColumns.findIndex(function (column) {
    return column.key === targetKey;
  });

  if (sourceIndex === -1 || targetIndex === -1) {
    return;
  }

  const insertAfterTarget = event.clientY > targetRow.getBoundingClientRect().top + targetRow.offsetHeight / 2;
  const reordered = state.serviceTableColumns.slice();
  const movedColumn = reordered.splice(sourceIndex, 1)[0];
  const adjustedTargetIndex = reordered.findIndex(function (column) {
    return column.key === targetKey;
  });
  reordered.splice(adjustedTargetIndex + (insertAfterTarget ? 1 : 0), 0, movedColumn);
  state.serviceTableColumns = reordered;
  saveServiceTableColumns();
  renderServicesWorkspace();
}

export function onServiceColumnsListDragEnd() {
  draggedServiceColumnKey = "";
  clearColumnDragIndicators();
}

export function resetServiceFilters() {
  state.serviceFilters = {
    status: [],
    supplier: "",
    category: [],
    subcategory: [],
    serviceDate: [],
    subdestination: []
  };
  state.hideNonOperationalServices = true;
  if (elements.hideNonOperationalServices) {
    elements.hideNonOperationalServices.checked = true;
  }
  state.serviceFilterMenuOpen = "";
}

export function createSelectionSnapshot() {
  return {
    selectedServiceIds: Object.keys(state.selectedServiceIds),
    selectedServiceId: state.selectedServiceId,
    selectedStepId: state.selectedStepId,
    selectedItemType: state.selectedItemType
  };
}

export function restoreSelectionSnapshot(snapshot) {
  state.selectedServiceIds = {};

  snapshot.selectedServiceIds.forEach(function (serviceId) {
    if (state.services.some(function (service) {
      return service.id === serviceId;
    })) {
      state.selectedServiceIds[serviceId] = true;
    }
  });

  if (snapshot.selectedItemType === "service" && snapshot.selectedServiceId) {
    state.selectedService = state.services.find(function (service) {
      return service.id === snapshot.selectedServiceId;
    }) || null;

    if (state.selectedService) {
      state.selectedServiceId = snapshot.selectedServiceId;
      state.selectedItemType = "service";
      state.selectedStepId = state.selectedService.Step && state.selectedService.Step.id ? state.selectedService.Step.id : "";
      state.selectedStep = state.selectedStepId ? state.stepIndex[state.selectedStepId] || null : null;
      return;
    }
  }

  if (snapshot.selectedStepId === "__no_step__") {
    state.selectedStepId = "__no_step__";
    state.selectedStep = null;
    state.selectedServiceId = "";
    state.selectedService = null;
    state.selectedItemType = "step";
    return;
  }

  if (snapshot.selectedItemType === "step" && snapshot.selectedStepId) {
    state.selectedStep = state.stepIndex[snapshot.selectedStepId] || null;

    if (state.selectedStep) {
      state.selectedStepId = snapshot.selectedStepId;
      state.selectedServiceId = "";
      state.selectedService = null;
      state.selectedItemType = "step";
      return;
    }
  }
}

export function applyServiceFilter() {
  const normalizedStatuses = state.serviceFilters.status.map(normalizeComparableText);
  const normalizedSupplier = normalizeComparableText(state.serviceFilters.supplier);
  const normalizedCategories = state.serviceFilters.category.map(normalizeComparableText);
  const normalizedSubcategories = state.serviceFilters.subcategory.map(normalizeComparableText);
  const normalizedSubdestinations = state.serviceFilters.subdestination.map(normalizeComparableText);

  state.filteredServices = state.services.filter(function (service) {
    const matchesOperationalFilter = !state.hideNonOperationalServices || serviceRequiresOperationalManagement(service);
    const matchesStatus = !normalizedStatuses.length ||
      normalizedStatuses.indexOf(normalizeComparableText(service.Status_EZUS || "")) !== -1;
    const matchesSupplier = !normalizedSupplier ||
      normalizeComparableText(getServiceSupplierName(service)) === normalizedSupplier;
    const matchesCategory = !normalizedCategories.length ||
      normalizedCategories.indexOf(normalizeComparableText(service.Category || "")) !== -1;
    const matchesSubcategory = !normalizedSubcategories.length ||
      normalizedSubcategories.indexOf(normalizeComparableText(service.Subcategory || "")) !== -1;
    const matchesSubdestination = !normalizedSubdestinations.length ||
      normalizedSubdestinations.indexOf(normalizeComparableText(service.Subdestination || "")) !== -1;

    const selectedDates = state.serviceFilters.serviceDate || [];
    const matchesDate = !selectedDates.length || selectedDates.indexOf(String(service.Service_Date || "").slice(0, 10)) !== -1;

    return matchesDate && matchesOperationalFilter && matchesStatus && matchesSupplier && matchesCategory && matchesSubcategory && matchesSubdestination;
  });

  buildGroupedRows(state);
  renderServicesWorkspace();
}

function serviceRequiresOperationalManagement(service) {
  const fieldNames = [
    "Requires_Operational_Management",
    "Requires_Operational_Management_",
    "Requires_Operational",
    "Operational_Management_Required"
  ];

  for (let index = 0; index < fieldNames.length; index += 1) {
    const value = service && service[fieldNames[index]];

    // Do not use truthiness here: an unchecked CRM checkbox is `false`.
    if (value !== undefined && value !== null && value !== "") {
      return ["true", "yes", "1", "required"].indexOf(normalizeComparableText(value)) !== -1;
    }
  }

  // If the checkbox is absent, it is not marked and therefore non-operational.
  return false;
}

export async function selectService(serviceId) {
  if (state.serviceLockLoading || state.serviceStatusSaving || state.servicePaymentStatusSaving || state.bulkStatusSaving) return;
  state.serviceLockLoading = true;
  const bookingId = state.selectedBookingId;
  const workspaceRequestId = state.bookingWorkspaceRequestId;
  const selectionRequestId = state.serviceSelectionRequestId = (state.serviceSelectionRequestId || 0) + 1;
  const isCurrent = () => state.selectedBookingId === bookingId && state.bookingWorkspaceRequestId === workspaceRequestId && state.serviceSelectionRequestId === selectionRequestId;
  try {
    const previousId = state.serviceEditLeaseId || state.selectedService?.id;
    if (state.selectedService && elements.fieldServiceNotes && elements.fieldServiceNotes.value !== String(state.selectedService.Service_Notes || '')) {
      (state.serviceNoteBaselines ||= {})[state.selectedService.id] ??= String(state.selectedService.Service_Notes || '');
      (state.serviceNoteDrafts ||= {})[state.selectedService.id] = elements.fieldServiceNotes.value;
    }
    state.serviceEditLeaseId = '';
    // Reading and typing do not reserve the service. Saving acquires its own short lease.
    globalThis.document?.querySelector?.('#services-workspace .detail-panel')?.setAttribute('data-edit-resource', MODULES.bookingServices + ':' + serviceId);
  const fresh = await crmGetRecord(MODULES.bookingServices, serviceId);
  if (!isCurrent()) return;
  if (!fresh || String(fresh.id) !== String(serviceId) || String(fresh.Booking?.id) !== String(bookingId)) throw new Error("The service could not be loaded for this booking. Try opening it again.");
  const cached = state.services.find(service => String(service.id) === String(serviceId));
  const draftNotes = state.serviceNoteDrafts?.[serviceId];
  if (draftNotes !== undefined && draftNotes !== String(fresh.Service_Notes || '') && String(fresh.Service_Notes || '') !== state.serviceNoteBaselines?.[serviceId]) {
    (state.serviceSaveReviews ||= {})[serviceId] = 'Current notes in CRM\n' + (fresh.Service_Notes || 'Not provided') + '\nYour entered notes are kept. Review them before saving.';
  }
  if (cached) Object.assign(cached, fresh);
  const recovery = crmGetPendingServiceWrite(serviceId);
  if (recovery) (state.serviceUnconfirmedSaves ||= {})[serviceId] = recovery;
  void loadServicePaymentStatusOptions();
  state.selectedServiceId = serviceId;
  state.selectedService = state.services.find(function (service) {
    return service.id === serviceId;
  }) || null;
  state.selectedItemType = "service";
  state.serviceDetailTab = "basic";
  state.serviceStatusDraftValue = "";
  state.selectedStepId = state.selectedService && state.selectedService.Step && state.selectedService.Step.id ? state.selectedService.Step.id : "";
  state.selectedStep = state.selectedStepId ? state.stepIndex[state.selectedStepId] || null : null;

  renderServicesWorkspace();
  } catch (error) {
    if (isCurrent()) {
      if (state.serviceEditLeaseId === serviceId) state.serviceEditLeaseId = '';
      setError(elements, error.message);
    }
  }
  finally { if (isCurrent()) { state.serviceLockLoading = false; state.serviceAcquiringId = ''; } }
}

export function closeServiceDetails() {
  if (state.serviceStatusSaving || state.servicePaymentStatusSaving || state.bulkStatusSaving) return;
  if (!state.serviceUnconfirmedSaves?.[state.selectedService?.id]) {
    delete state.serviceNoteDrafts?.[state.selectedService?.id];
    delete state.serviceNoteBaselines?.[state.selectedService?.id];
    delete state.serviceSaveReviews?.[state.selectedService?.id];
  }
  state.serviceSelectionRequestId = (state.serviceSelectionRequestId || 0) + 1;
  state.serviceLockLoading = false;
  state.serviceAcquiringId = '';
  state.serviceEditLeaseId = "";
  state.selectedServiceId = "";
  state.selectedService = null;
  state.selectedStepId = "";
  state.selectedStep = null;
  state.selectedItemType = "";
  state.serviceStatusDraftValue = "";

  renderServicesWorkspace();
}

export function selectStep(stepId, rawStepId) {
  if (state.serviceStatusSaving || state.servicePaymentStatusSaving || state.bulkStatusSaving) return;
  if (state.selectedService && elements.fieldServiceNotes && elements.fieldServiceNotes.value !== String(state.selectedService.Service_Notes || '')) {
    (state.serviceNoteBaselines ||= {})[state.selectedService.id] ??= String(state.selectedService.Service_Notes || '');
    (state.serviceNoteDrafts ||= {})[state.selectedService.id] = elements.fieldServiceNotes.value;
  }
  state.serviceSelectionRequestId = (state.serviceSelectionRequestId || 0) + 1;
  state.serviceLockLoading = false;
  state.serviceAcquiringId = '';
  state.serviceEditLeaseId = '';
  state.selectedStepId = rawStepId || stepId || "";
  state.selectedStep = stepId ? state.stepIndex[stepId] || null : null;
  state.selectedServiceId = "";
  state.selectedService = null;
  state.selectedItemType = "step";
  state.serviceStatusDraftValue = "";

  renderServicesWorkspace();
}

export async function onApplyBulkStatus() {
  if (state.bulkStatusSaving || state.syncingEzus || state.serviceStatusSaving || state.servicePaymentStatusSaving || state.serviceLockLoading) return;
  if (state.selectedService && elements.fieldServiceNotes && elements.fieldServiceNotes.value !== String(state.selectedService.Service_Notes || '')) {
    (state.serviceNoteBaselines ||= {})[state.selectedService.id] ??= String(state.selectedService.Service_Notes || '');
    (state.serviceNoteDrafts ||= {})[state.selectedService.id] = elements.fieldServiceNotes.value;
  }
  const selectedIds = Object.keys(state.selectedServiceIds).filter(id => state.selectedServiceIds[id]);
  const nextStatus = elements.bulkStatusEzus.value;
  const bookingId = String(state.selectedBookingId || "");
  const workspaceRequestId = state.bookingWorkspaceRequestId;
  const isCurrent = () => String(state.selectedBookingId || "") === bookingId && state.bookingWorkspaceRequestId === workspaceRequestId;
  if (!selectedIds.length || !nextStatus || !bookingId) return;
  const serviceSnapshots = new Map(state.services.map(service => [String(service.id), { ...service }]));
  state.bulkStatusSaving = true;
  closeBulkActionMenus();
  renderServicesWorkspace();
  syncBulkStatusActionState();
  showServiceStatusProgress("Updating " + selectedIds.length + " services. Keep this widget open.");
  const displayed = new Set();
  try {
    const operation = await runBulkServiceStatus({
      userId: state.currentUserId, bookingId, serviceIds: selectedIds, target: nextStatus,
      storage: window.sessionStorage, isCurrent,
      read: (id, { recovery } = {}) => !recovery && serviceSnapshots.has(id) ? serviceSnapshots.get(id) : crmGetRecord(MODULES.bookingServices, id),
      update: (id, target, record) => crmUpdateRecord(MODULES.bookingServices, { id, Status_EZUS: target }, { expectedRecord: record, simpleServiceStatus: true }),
      reconcile: (id, target, record) => crmUpdateRecord(MODULES.bookingServices, { id, Status_EZUS: target }, { expectedRecord: record, reconcileOnly: true, simpleServiceStatus: true }),
      onProgress: (operation, { activeServiceId = '' } = {}) => {
        showServiceStatusProgress("Updating services to " + nextStatus + ". " + bulkServiceStatusSummary(operation));
        if (!isCurrent()) return;
        const activeRow = operation.rows.find(row => row.id === activeServiceId);
        const nextActiveId = activeRow && !['confirmed', 'failed'].includes(activeRow.status) ? activeServiceId : '';
        let changed = state.bulkStatusActiveServiceId !== nextActiveId;
        state.bulkStatusActiveServiceId = nextActiveId;
        for (const row of operation.rows) {
          if (row.status !== 'confirmed' || displayed.has(row.id)) continue;
          displayed.add(row.id);
          const service = state.services.find(record => String(record.id) === row.id);
          if (service) { service.Status_EZUS = operation.target; service.Modified_Time = row.modifiedTime || ''; }
          if (String(state.selectedService?.id) === row.id) { state.selectedService.Status_EZUS = operation.target; state.selectedService.Modified_Time = row.modifiedTime || ''; }
          delete state.selectedServiceIds[row.id];
          changed = true;
        }
        if (changed) renderServicesWorkspace();
      }
    });
    showServiceStatusProgress(bulkServiceStatusSummary(operation) + (operation.complete ? '' : ' Update stopped. Return to this booking to review pending services.'), { busy: false });
    if (!isCurrent()) return;
    const pending = {};
    for (const row of operation.rows) {
      if (row.status === "confirmed") {
        const service = state.services.find(record => String(record.id) === row.id);
        if (service) { service.Status_EZUS = operation.target; service.Modified_Time = row.modifiedTime || ''; }
        if (String(state.selectedService?.id) === row.id) { state.selectedService.Status_EZUS = operation.target; state.selectedService.Modified_Time = row.modifiedTime || ''; }
      } else pending[row.id] = true;
    }
    state.selectedServiceIds = pending;
    renderServicesWorkspace();
    const summary = bulkServiceStatusSummary(operation);
    if (operation.complete) {
      closeBulkActionMenus();
    } else {
      setError(elements, summary + " Confirmed services will not be repeated. Apply again to retry rejected saves and check unconfirmed saves. " + operation.rows.filter(row => row.status !== "confirmed").map(row => row.id + ": " + row.message).join(" "));
    }
  } catch (error) {
    showServiceStatusProgress(error.message || "Could not update the selected services.", { busy: false });
    if (isCurrent()) setError(elements, error.message || "Could not update the selected services.");
  } finally {
    state.bulkStatusSaving = false;
    state.bulkStatusActiveServiceId = '';
    if (isCurrent()) { renderServicesWorkspace(); syncBulkStatusActionState(); }
  }
}

export async function onCreateDraftForSelection(purpose, draftLabel) {
  if (state.syncingEzus) return;
  const selectedIds = getSelectedServiceIdsForAction();

  if (!selectedIds.length) {
    return;
  }

  if ((purpose === "Check Availability" || purpose === "Reservation") && isBookingSyncRequired(state.selectedBooking)) {
    closeBulkActionMenus();
    showDraftSyncRequiredDialog();
    return;
  }

  const loadingMessage = "Creating " + draftLabel + " draft...";
  // Draft creation has its own progress and result dialog.
  showLoading(elements, state, "");
  closeBulkActionMenus();
  showCreateDraftModal(loadingMessage, false);

  try {
    const response = await crmExecuteFunction("comm_createcommunicationsforselection", {
      serviceIds: formatSelectedServiceIds(selectedIds),
      communicationPurpose: purpose,
      actingUserJson: JSON.stringify({
        name: state.currentUserName || "",
        email: state.currentUserEmail || ""
      })
    });

    const result = extractCrmFunctionResult(response);
    const resultErrors = Array.isArray(result.errors) ? result.errors.filter(Boolean) : [];
    if (result.success !== true || resultErrors.length) {
      throw new Error(result.message || resultErrors.join(" ") || "CRM could not create all drafts for the selected services.");
    }

    state.selectedServiceIds = {};
    closeBulkActionMenus();
    if (reloadBookingWorkspaceHandler) {
      await reloadBookingWorkspaceHandler(state.selectedBookingId, {
        preserveNotice: true,
        preserveSelection: false
      });
    } else {
      renderServicesWorkspace();
    }
    showCreateDraftModal("All drafts were created successfully.", false, true);
  } catch (error) {
    const errorMessage = error.message || "Could not create drafts for the selected services.";
    showCreateDraftModal(errorMessage, true);
  } finally {
    clearLoading(elements, state);
  }
}

function showDraftSyncRequiredDialog() {
  if (document.getElementById("draft-sync-required-dialog")) return;
  const bookingId = state.selectedBookingId;
  const dialog = document.createElement("dialog");
  dialog.id = "draft-sync-required-dialog";
  dialog.className = "draft-sync-required-dialog";
  dialog.setAttribute("aria-labelledby", "draft-sync-required-title");
  dialog.setAttribute("aria-describedby", "draft-sync-required-description");
  dialog.innerHTML = '<h3 id="draft-sync-required-title">You must sync</h3>' +
    '<p id="draft-sync-required-description">Sync this booking with EZUS before creating an availability or reservation draft. After syncing, select the services and create the draft again.</p>' +
    '<div class="draft-sync-required-actions"><button class="button success" type="button" data-draft-sync>Sync</button>' +
    '<button class="button tertiary" type="button" data-draft-sync-close>Close</button></div>';
  const syncButton = dialog.querySelector("[data-draft-sync]");
  syncButton.disabled = !syncBookingHandler;
  syncButton.addEventListener("click", function () {
    dialog.close();
    dialog.remove();
    if (state.selectedBookingId === bookingId && !state.syncingEzus && syncBookingHandler) {
      syncBookingHandler({ fromCreateDraft: true });
    }
  });
  dialog.querySelector("[data-draft-sync-close]").addEventListener("click", function () { dialog.close(); });
  dialog.addEventListener("close", function () { dialog.remove(); });
  document.body.appendChild(dialog);
  dialog.showModal();
}

function showCreateDraftModal(message, isError, isSuccess = false) {
  stopDraftLoading(elements.createDraftModal);
  const completed = Boolean(isError || isSuccess);
  elements.createDraftModal.hidden = false;
  elements.createDraftSpinner.hidden = completed;
  elements.createDraftModalTitle.hidden = !completed;
  elements.createDraftModalTitle.textContent = isError ? "Error occurred" : "Drafts created";
  elements.createDraftModalTitle.classList.toggle("is-success", isSuccess && !isError);
  const dialog = elements.createDraftModal.querySelector('[role="dialog"]');
  dialog.setAttribute("aria-labelledby", completed ? "create-draft-modal-title" : "create-draft-modal-message");
  if (completed) dialog.setAttribute("aria-describedby", "create-draft-modal-message");
  else dialog.removeAttribute("aria-describedby");
  elements.createDraftModalMessage.textContent = message;
  elements.createDraftModalMessage.classList.toggle("is-error", Boolean(isError));
  elements.createDraftModalClose.hidden = !completed;
  elements.createDraftModalEmails.hidden = !isSuccess || Boolean(isError);
  if (completed) elements.createDraftModalClose.focus();
  else startDraftLoading(elements.createDraftModal, elements.createDraftSpinner);
}

function closeCreateDraftModal() {
  stopDraftLoading(elements.createDraftModal);
  elements.createDraftModal.hidden = true;
}

export async function onSaveService(event) {
  event.preventDefault();

  if (!state.selectedService || state.serviceStatusSaving || state.servicePaymentStatusSaving || state.bulkStatusSaving || state.serviceLockLoading || state.syncingEzus) {
    return;
  }

  const service = state.selectedService;
  const bookingId = state.selectedBookingId, workspaceRequestId = state.bookingWorkspaceRequestId;
  const isCurrent = () => state.selectedService === service && state.selectedBookingId === bookingId && state.bookingWorkspaceRequestId === workspaceRequestId;
  state.serviceStatusSaving = true;
  elements.fieldStatusEzus.dataset.saving = "true";
  showLoading(elements, state, "Saving booking service...");

  const recoveryPayload = state.serviceUnconfirmedSaves?.[service.id];
  const payload = recoveryPayload || {
    id: service.id,
    ...(elements.fieldStatusEzus.value ? { Status_EZUS: elements.fieldStatusEzus.value } : {}),
    ...(elements.fieldServiceNotes.value !== String(service.Service_Notes || '') ? { Service_Notes: elements.fieldServiceNotes.value } : {})
  };

  try {
    const result = await crmUpdateRecord(MODULES.bookingServices, payload, {
      expectedRecord: service, reconcileOnly: Boolean(recoveryPayload),
      simpleServiceStatus: typeof payload.Status_EZUS === 'string' && Object.keys(payload).every(key => ['id', 'Status_EZUS'].includes(key))
    });
    const status = String(result.status || result.code || "").toLowerCase();

    if (status !== "success") {
      throw new Error(result.message || "Zoho CRM did not confirm the update.");
    }

    if (payload.Status_EZUS !== undefined) service.Status_EZUS = payload.Status_EZUS;
    if (payload.Payment_Status !== undefined) service.Payment_Status = payload.Payment_Status;
    if (payload.Service_Notes !== undefined) service.Service_Notes = payload.Service_Notes;
    delete state.serviceUnconfirmedSaves?.[service.id];
    delete state.serviceNoteDrafts?.[service.id];
    delete state.serviceNoteBaselines?.[service.id];
    delete state.serviceSaveReviews?.[service.id];
    if (!isCurrent()) return;
    if (elements.serviceSaveReview) elements.serviceSaveReview.hidden = true;
    if (elements.saveService) { elements.saveService.hidden = true; elements.saveService.textContent = 'Update status'; }
    state.serviceStatusDraftValue = "";

    renderServicesWorkspace();
    playServiceStatusSavedFeedback();
    setNotice(elements, "");
  } catch (error) {
    if (!isCurrent()) return;
    if (payload.Service_Notes !== undefined) {
      (state.serviceNoteBaselines ||= {})[service.id] ??= String(service.Service_Notes || '');
      (state.serviceNoteDrafts ||= {})[service.id] = payload.Service_Notes;
    }
    if (error.resultUncertain === true) {
      (state.serviceUnconfirmedSaves ||= {})[service.id] = error.pendingPayload || payload;
      if (elements.saveService) { elements.saveService.hidden = false; elements.saveService.textContent = 'Check save'; }
    }
    if (error.code === 'CRM_RECOVERY_NOT_SAVED') {
      delete state.serviceUnconfirmedSaves?.[service.id];
      if (elements.saveService) { elements.saveService.hidden = true; elements.saveService.textContent = 'Update status'; }
    }
    if (error.code === 'CRM_VERSION_CONFLICT') {
      if (recoveryPayload) delete state.serviceUnconfirmedSaves?.[service.id];
      try { const fresh = await crmGetRecord(MODULES.bookingServices, service.id); if (fresh && String(fresh.id) === String(service.id)) Object.assign(service, fresh); } catch (_) { /* Keep the draft for review. */ }
      if (!isCurrent()) return;
      if (elements.serviceSaveReview) {
        elements.serviceSaveReview.textContent = 'Current values in CRM\nStatus: ' + (service.Status_EZUS || 'Not provided') + '\nNotes: ' + (service.Service_Notes || 'Not provided') + '\nYour entered values are kept. Review them before saving.';
        (state.serviceSaveReviews ||= {})[service.id] = elements.serviceSaveReview.textContent;
        elements.serviceSaveReview.hidden = false;
      }
    }
    state.serviceStatusDraftValue = error.code === "CRM_VERSION_CONFLICT" || error.code === 'CRM_RECOVERY_NOT_SAVED' || error.resultUncertain === true ? payload.Status_EZUS || "" : "";
    if (elements.saveService && error.code === 'CRM_VERSION_CONFLICT') { elements.saveService.hidden = false; elements.saveService.textContent = 'Save reviewed changes'; }
    if (state.selectedService === service && error.code !== "CRM_VERSION_CONFLICT" && error.resultUncertain !== true) {
      elements.fieldStatusEzus.value = service.Status_EZUS || "-None-";
      applyStatusSelectAppearance(elements.fieldStatusEzus, elements.fieldStatusEzus.value);
    }
    setError(elements, error.message || "Could not save the booking service.");
  } finally {
    state.serviceStatusSaving = false;
    if (isCurrent()) {
      elements.fieldStatusEzus.dataset.saving = "false";
      clearLoading(elements, state);
      renderServicePaymentStatus(elements, state);
    }
  }
}

export async function onUpdateServiceNotes() {
  if (!state.selectedService || state.syncingEzus || state.serviceLockLoading || state.serviceStatusSaving || state.servicePaymentStatusSaving || state.bulkStatusSaving || state.serviceUnconfirmedSaves?.[state.selectedService.id]) {
    return;
  }

  const service = state.selectedService;
  const bookingId = state.selectedBookingId, workspaceRequestId = state.bookingWorkspaceRequestId;
  const isCurrent = () => state.selectedService === service && state.selectedBookingId === bookingId && state.bookingWorkspaceRequestId === workspaceRequestId;
  state.serviceStatusSaving = true;
  const notes = elements.fieldServiceNotes.value;
  showLoading(elements, state, "Updating service notes...");

  try {
    const result = await crmUpdateRecord(MODULES.bookingServices, {
      id: service.id,
      Service_Notes: notes
    }, { expectedRecord: service });
    const status = String(result.status || result.code || "").toLowerCase();

    if (status && status !== "success") {
      throw new Error(result.message || "Zoho CRM did not confirm the notes update.");
    }

    service.Service_Notes = notes;
    delete state.serviceNoteDrafts?.[service.id];
    delete state.serviceNoteBaselines?.[service.id];
    delete state.serviceSaveReviews?.[service.id];
    if (!isCurrent()) return;
    if (elements.serviceSaveReview) elements.serviceSaveReview.hidden = true;
    renderServicesWorkspace();
    setNotice(elements, "");
  } catch (error) {
    if (!isCurrent()) return;
    (state.serviceNoteDrafts ||= {})[service.id] = notes;
    (state.serviceNoteBaselines ||= {})[service.id] ??= String(service.Service_Notes || '');
    if (error.resultUncertain === true) {
      (state.serviceUnconfirmedSaves ||= {})[service.id] = error.pendingPayload || { id: service.id, Service_Notes: notes };
      if (elements.saveService) { elements.saveService.hidden = false; elements.saveService.textContent = 'Check save'; }
    }
    if (error.code === 'CRM_VERSION_CONFLICT') {
      try { const fresh = await crmGetRecord(MODULES.bookingServices, service.id); if (fresh && String(fresh.id) === String(service.id)) Object.assign(service, fresh); } catch (_) { /* Reopening reloads the baseline. */ }
      if (isCurrent() && elements.serviceSaveReview) {
        elements.serviceSaveReview.textContent = 'Current notes in CRM\n' + (service.Service_Notes || 'Not provided') + '\nYour entered notes are kept. Review them before saving.';
        (state.serviceSaveReviews ||= {})[service.id] = elements.serviceSaveReview.textContent;
        elements.serviceSaveReview.hidden = false;
      }
    }
    setError(elements, error.message || "Could not update service notes.");
  } finally {
    state.serviceStatusSaving = false;
    if (isCurrent()) clearLoading(elements, state);
  }
}

export function toggleServiceSelection(serviceId, isSelected) {
  if (isSelected) {
    state.selectedServiceIds[serviceId] = true;
  } else {
    delete state.selectedServiceIds[serviceId];
  }

  renderServicesWorkspace();
}

export function toggleGroupSelection(stepId, isSelected) {
  const group = state.groupedRows.find(function (row) {
    return row.stepId === stepId;
  });

  if (!group) {
    return;
  }

  group.services.forEach(function (service) {
    if (isSelected) {
      state.selectedServiceIds[service.id] = true;
    } else {
      delete state.selectedServiceIds[service.id];
    }
  });

  renderServicesWorkspace();
}

export function toggleStepCollapsed(stepId) {
  if (state.collapsedStepIds[stepId]) {
    delete state.collapsedStepIds[stepId];
  } else {
    state.collapsedStepIds[stepId] = true;
  }

  renderServicesWorkspace();
}

export function playServiceStatusSavedFeedback() {
  if (!elements.fieldStatusEzus) {
    return;
  }

  elements.fieldStatusEzus.classList.remove("is-updated");
  void elements.fieldStatusEzus.offsetWidth;
  elements.fieldStatusEzus.classList.add("is-updated");

  if (serviceStatusPreviewFeedbackTimeout) {
    window.clearTimeout(serviceStatusPreviewFeedbackTimeout);
  }

  serviceStatusPreviewFeedbackTimeout = window.setTimeout(function () {
    elements.fieldStatusEzus.classList.remove("is-updated");
    serviceStatusPreviewFeedbackTimeout = 0;
  }, 1600);
}

function openRenfePrepaymentDialog() {
  const service = state.selectedService;
  const booking = state.selectedBooking;
  const requestedBy = state.currentUserEmail || booking.Owner && booking.Owner.email || "";
  const values = {
    service_id: service.id || "",
    requested_date: new Date().toISOString().slice(0, 10),
    requested_by: requestedBy,
    mfsp_reference: booking.MFSP_Reference || service.Booking_Reference || "",
    booking_name: booking.Deal_Name || booking.Name || booking.Booking && booking.Booking.name || "",
    localizador_ticket_renfe: getRenfeServiceValue(service, ["Localizador_Ticket_RENFE", "Localizador_RENFE", "RENFE_Ticket_Locator", "Ticket_Locator"]),
    total_tickets_amount: getRenfeServiceValue(service, ["Total_Tickets_Amount", "Total_Purchase_Price", "Purchase_Price", "Total_Amount"]),
    observations: service.Service_Notes || ""
  };
  const dialog = document.createElement("div");
  dialog.className = "booking-action-dialog";
  dialog.innerHTML = [
    '<div class="booking-action-dialog-backdrop"></div>',
    '<div class="booking-action-dialog-panel booking-action-dialog-panel--wide renfe-payment-dialog-panel" role="dialog" aria-modal="true" aria-labelledby="renfe-payment-dialog-title">',
    '<div class="renfe-payment-dialog-heading"><h4 id="renfe-payment-dialog-title">RENFE Payments Form</h4></div>',
    '<form class="booking-form renfe-payment-form">',
    '<input name="service_id" type="hidden" value="' + escapeHtml(values.service_id) + '">',
    '<section class="record-context" aria-label="Request and booking information"><div class="record-context-section"><h5>Request</h5><dl>',
    renderRenfeField("Requested Date", "requested_date", values.requested_date, { readOnly: true, type: "date" }),
    renderRenfeField("Requested By", "requested_by", values.requested_by, { readOnly: true, type: "email" }),
    '</dl></div><div class="record-context-section"><h5>Booking</h5><dl>',
    renderRenfeField("MFSP Reference", "mfsp_reference", values.mfsp_reference, { readOnly: true, required: true }),
    renderRenfeField("Booking Name", "booking_name", values.booking_name, { readOnly: true, required: true }),
    '</dl></div></section><div class="renfe-payment-form-grid">',
    renderRenfeField("Localizador Ticket RENFE", "localizador_ticket_renfe", values.localizador_ticket_renfe, { required: true }),
    renderRenfeCurrencyField("Total Tickets Amount", "total_tickets_amount", values.total_tickets_amount),
    '<label class="field renfe-payment-observations"><span>Observations</span><textarea name="observations" rows="5">' + escapeHtml(values.observations) + "</textarea></label>",
    "</div>",
    '<div class="booking-action-dialog-footer booking-action-dialog-footer--split"><button class="button tertiary compact" type="button" data-close>Cancel</button><button class="button booking-action-button compact" type="submit">Submit</button></div>',
    "</form></div>"
  ].join("");

  document.body.appendChild(dialog);
  setError(elements, "");
  dialog.querySelector("[data-close]").addEventListener("click", function () { dialog.remove(); });
  dialog.querySelector(".booking-action-dialog-backdrop").addEventListener("click", function () { dialog.remove(); });
  dialog.querySelector("form").addEventListener("submit", async function (event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector('[type="submit"]');
    const payload = Object.fromEntries(new FormData(form));
    const functionName = "customapi_createrenfepayment";

    submitButton.disabled = true;
    submitButton.textContent = "Submitting…";
    try {
      recordRenfePaymentDebug("request", { functionName: functionName, payload: payload });
      const response = await crmExecuteFunction(functionName, {
        requestBody: JSON.stringify(payload)
      });
      recordRenfePaymentDebug("response", { functionName: functionName, payload: payload, response: response });
      const result = extractRenfePaymentResult(response);
      if (result.success === false || result.status === "error" || result.error === true) {
        throw new Error(result.message || "Creator could not record the RENFE payment.");
      }
      dialog.remove();
      setNotice(elements, "RENFE payment recorded successfully.");
    } catch (error) {
      console.error("[RENFE payment] raw CRM SDK error", error);
      recordRenfePaymentDebug("error", { functionName: functionName, payload: payload, error: serializeRenfePaymentError(error) });
      setError(elements, (error && error.message ? error.message : "Could not record the RENFE payment.") + " Check the browser console for [RENFE payment] debug details.");
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "Submit";
    }
  });
}

function renderRenfeField(label, name, value, options) {
  const settings = options || {};
  if (settings.readOnly) {
    return '<div><dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(value || "-") + '</dd><input type="hidden" name="' + escapeHtml(name) + '" value="' + escapeHtml(value) + '"></div>';
  }
  const attributes = [
    'name="' + name + '"',
    'value="' + escapeHtml(value) + '"',
    settings.type ? 'type="' + settings.type + '"' : "type=\"text\"",
    settings.readOnly ? "readonly" : "",
    settings.required ? "required" : "",
    settings.step ? 'step="' + settings.step + '"' : "",
    settings.min ? 'min="' + settings.min + '"' : ""
  ].filter(Boolean).join(" ");
  return '<label class="field"><span>' + label + (settings.required ? " <em>*</em>" : "") + "</span><input " + attributes + "></label>";
}

function renderRenfeCurrencyField(label, name, value) {
  return '<label class="field"><span>' + label + ' <em>*</em></span><div class="booking-form-currency"><span class="booking-form-currency-symbol">EUR</span><input name="' + name + '" value="' + escapeHtml(value) + '" type="number" step="0.01" required></div></label>';
}

function getRenfeServiceValue(service, fieldNames) {
  for (let index = 0; index < fieldNames.length; index += 1) {
    const value = service[fieldNames[index]];
    if (value !== null && value !== undefined && String(value).trim() !== "") {
      return typeof value === "object" && value.name ? value.name : String(value);
    }
  }
  return "";
}

function extractRenfePaymentResult(response) {
  const candidate = response && response.details && (response.details.output || response.details.response)
    ? response.details.output || response.details.response
    : response;
  if (typeof candidate === "string") {
    try {
      return JSON.parse(candidate);
    } catch (error) {
      return { status: /error|fail|exception/i.test(candidate) ? "error" : "success", message: candidate };
    }
  }
  return candidate || {};
}

function recordRenfePaymentDebug(eventName, details) {
  const entry = {
    at: new Date().toISOString(),
    event: eventName,
    details: details
  };
  window.__renfePaymentDebug = entry;
  if (eventName === "error") {
    console.error("[RENFE payment]", entry);
  } else {
    console.info("[RENFE payment]", entry);
  }
}

function serializeRenfePaymentError(error) {
  if (!error) {
    return { message: "Unknown error" };
  }
  return {
    name: error.name || "Error",
    message: error.message || String(error),
    code: error.code || "",
    details: error.details || ""
  };
}

function toggleAllVisibleServices(isSelected) {
  getVisibleServiceIds().forEach(function (serviceId) {
    if (isSelected) {
      state.selectedServiceIds[serviceId] = true;
    } else {
      delete state.selectedServiceIds[serviceId];
    }
  });

  renderServicesWorkspace();
}

function getColumnEditorRow(target) {
  return target && target.closest ? target.closest(".column-editor-row[data-column-key]") : null;
}

function clearColumnDragIndicators() {
  if (!elements.serviceColumnsList) {
    return;
  }

  Array.prototype.forEach.call(
    elements.serviceColumnsList.querySelectorAll(".column-editor-row.is-dragging, .column-editor-row.is-drag-over-before, .column-editor-row.is-drag-over-after"),
    function (row) {
      row.classList.remove("is-dragging", "is-drag-over-before", "is-drag-over-after");
    }
  );
}

function getVisibleServiceIds() {
  return state.filteredServices.map(function (service) {
    return service.id;
  });
}

function syncSelectAllCheckbox() {
  if (!elements.serviceSelectAll) {
    return;
  }

  const visibleIds = getVisibleServiceIds();
  const selectedVisibleCount = visibleIds.filter(function (serviceId) {
    return Boolean(state.selectedServiceIds[serviceId]);
  }).length;

  elements.serviceSelectAll.checked = visibleIds.length > 0 && selectedVisibleCount === visibleIds.length;
  elements.serviceSelectAll.indeterminate = selectedVisibleCount > 0 && selectedVisibleCount < visibleIds.length;
  elements.serviceSelectAll.disabled = visibleIds.length === 0;
}

function getVisibleServiceColumnCount() {
  return state.serviceTableColumns.filter(function (entry) {
    return entry.visible;
  }).length;
}

function getDefaultServiceTableColumns() {
  const priority = ["serviceName", "supplier", "date", "status", "paymentStatus", "serviceDateTime", "name"];
  const ordered = [...SERVICE_TABLE_COLUMNS].sort((a, b) =>
    (priority.includes(a.key) ? priority.indexOf(a.key) : priority.length) -
    (priority.includes(b.key) ? priority.indexOf(b.key) : priority.length));
  return ordered.map(function (column) {
    return {
      key: column.key,
      visible: true
    };
  });
}

function readStoredServiceTableColumns() {
  try {
    const rawValue = window.localStorage.getItem(SERVICE_TABLE_COLUMNS_STORAGE_KEY);

    if (!rawValue) {
      return null;
    }

    return JSON.parse(rawValue);
  } catch (error) {
    return null;
  }
}

function saveServiceTableColumns() {
  try {
    window.localStorage.setItem(
      SERVICE_TABLE_COLUMNS_STORAGE_KEY,
      JSON.stringify(state.serviceTableColumns)
    );
  } catch (error) {
    return;
  }
}

function sanitizeServiceTableColumns(value) {
  const defaults = getDefaultServiceTableColumns();

  if (!Array.isArray(value)) {
    return defaults;
  }

  const knownColumns = {};
  SERVICE_TABLE_COLUMNS.forEach(function (column) {
    knownColumns[column.key] = true;
  });

  const normalized = [];
  const seen = {};

  value.forEach(function (entry) {
    const key = entry && entry.key ? String(entry.key) : "";

    if (!key || !knownColumns[key] || seen[key]) {
      return;
    }

    normalized.push({
      key: key,
      visible: entry.visible !== false
    });
    seen[key] = true;
  });

  defaults.forEach(function (entry) {
    if (!seen[entry.key]) {
      const paymentStatusIndex = normalized.findIndex(column => column.key === "paymentStatus");
      if (entry.key === "paymentMethod" && paymentStatusIndex !== -1) {
        normalized.splice(paymentStatusIndex + 1, 0, entry);
      } else {
        normalized.push(entry);
      }
    }
  });

  if (!normalized.some(function (entry) {
    return entry.visible;
  })) {
    normalized[0].visible = true;
  }

  return normalized;
}

function getSelectedServiceIdsForAction() {
  return Object.keys(state.selectedServiceIds);
}

function formatSelectedServiceIds(serviceIds) {
  return serviceIds.join("|||");
}

function extractCrmFunctionResult(response) {
  const candidate = response && response.details && (response.details.output || response.details.response)
    ? response.details.output || response.details.response
    : response;

  if (typeof candidate === "string") {
    try {
      return JSON.parse(candidate);
    } catch (error) {
      return { success: !/error|fail|exception/i.test(candidate), message: candidate };
    }
  }

  return candidate || {};
}
