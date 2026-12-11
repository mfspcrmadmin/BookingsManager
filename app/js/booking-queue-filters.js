import { escapeHtml } from "./utils.js";

export const QUEUE_ROLE_LABELS = {
  booking_owner: "Owner", sales_rep: "Sales rep", reservations_rep: "Reservations rep",
  accounting_rep: "Accounting rep", guest_relations_rep: "Guest relations rep", hour_rep: "24h rep"
};
const sameStages = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
export function queueFilterSummary(state, stages) {
  const selected = state.bookingBrowserStages || [];
  const partialStages = state.bookingBrowserFiltersApplied && !sameStages(selected, stages);
  const owner = Boolean(state.bookingBrowserFiltersApplied && state.bookingBrowserOwnerId);
  const pending = String(state.bookingBrowserPendingOwnerId || "") !== String(state.bookingBrowserOwnerId || "") ||
    !sameStages(state.bookingBrowserPendingStages, selected) ||
    (state.bookingBrowserPendingSearchField || state.bookingBrowserSearchField || "booking_owner") !== (state.bookingBrowserSearchField || "booking_owner");
  return { owner, partialStages, count: Number(owner) + Number(partialStages), pending };
}

export function renderQueueFilters(elements, state, stages, owners, disabled) {
  const panel = elements.bookingBrowserPanel;
  const form = panel.querySelector("#queue-primary-search");
  if (!form) return;
  const summary = queueFilterSummary(state, stages);
  panel.querySelector("[data-queue-filters-label]").textContent = "Filters" + (summary.count ? " \u00b7 " + summary.count : "");
  const reset = panel.querySelector("[data-queue-reset-filters]");
  reset.hidden = !(summary.count || summary.pending || elements.bookingBrowserMfsp.value || state.bookingBrowserMfsp);
  reset.disabled = disabled;
  form.querySelector("[type=submit]").disabled = disabled;
  const clear = form.querySelector("[data-queue-clear-search]");
  clear.hidden = !elements.bookingBrowserMfsp.value;
  clear.disabled = disabled;
  const owner = owners.find(option => String(option.value) === String(state.bookingBrowserOwnerId));
  const chip = (kind, text) => '<button type="button" class="queue-filter-chip" data-queue-clear-' + kind + (disabled ? ' disabled' : '') + ' aria-label="Remove filter: ' + escapeHtml(text) + '">' + escapeHtml(text) + ' <span aria-hidden="true">&times;</span></button>';
  const chips = panel.querySelector("#queue-filter-chips");
  chips.innerHTML = (summary.owner && owner ? chip("owner", (QUEUE_ROLE_LABELS[state.bookingBrowserSearchField] || "Owner") + ": " + owner.label) : "") +
    (summary.partialStages ? chip("stages", selectedStageLabel(state.bookingBrowserStages || [])) : "");
  chips.hidden = !chips.childElementCount;
}
function selectedStageLabel(stages) { return stages.length === 1 ? "1 stage" : stages.length + " stages"; }

export function bindQueueFilters(elements, state, apply) {
  const panel = elements.bookingBrowserPanel;
  const form = panel.querySelector("#queue-primary-search");
  const input = elements.bookingBrowserMfsp;
  const busy = () => state.bookingBrowserLoading || state.bookingBrowserLoadingMore;
  const search = () => {
    if (busy()) return;
    return apply({ refresh: Boolean(state.bookingBrowserFiltersApplied), query: input.value });
  };
  form.addEventListener("submit", event => { event.preventDefault(); void search(); });
  input.addEventListener("input", () => {
    form.querySelector("[data-queue-clear-search]").hidden = !input.value;
    const summary = queueFilterSummary(state, state.bookingBrowserStageOptions || []);
    panel.querySelector("[data-queue-reset-filters]").hidden = !(input.value || state.bookingBrowserMfsp || summary.count || summary.pending);
  });
  form.querySelector("[data-queue-clear-search]").addEventListener("click", () => {
    if (busy()) return;
    input.value = ""; form.querySelector("[data-queue-clear-search]").hidden = true;
    input.focus(); void search();
  });
  panel.querySelector("[data-queue-reset-filters]").addEventListener("click", () => {
    if (busy()) return;
    input.value = "";
    state.bookingBrowserPendingOwnerId = "";
    state.bookingBrowserPendingStages = [...(state.bookingBrowserStageOptions || [])];
    state.bookingBrowserPendingSearchField = "booking_owner";
    void apply({ closeFilters: true });
  });
  elements.bookingBrowserLoad.addEventListener("click", () => { if (!busy()) void apply({ closeFilters: true }); });
  panel.querySelector("#queue-filter-chips").addEventListener("click", event => {
    if (busy()) return;
    const clearOwner = event.target.closest("[data-queue-clear-owner]");
    const clearStages = event.target.closest("[data-queue-clear-stages]");
    if (!clearOwner && !clearStages) return;
    state.bookingBrowserPendingOwnerId = clearOwner ? "" : state.bookingBrowserOwnerId;
    state.bookingBrowserPendingStages = clearStages ? [...state.bookingBrowserStageOptions] : [...state.bookingBrowserStages];
    state.bookingBrowserPendingSearchField = state.bookingBrowserSearchField;
    void apply({ closeFilters: true });
  });
}
