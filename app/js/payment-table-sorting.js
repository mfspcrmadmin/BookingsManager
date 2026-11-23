const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function tableSortValue(text, label) {
  const value = String(text || '').trim();
  if (!value || /^[—–-]$/.test(value)) return null;
  if (/amount|^%$|pvp|cost|commission|cancellation fee/i.test(label)) {
    let number = value.replace(/[^\d.,+-]/g, '');
    if (number.includes(',')) number = number.replace(/\./g, '').replace(',', '.');
    const parsed = Number(number);
    if (number && Number.isFinite(parsed)) return parsed;
  }
  if (/date|received/i.test(label)) {
    const parsed = Date.parse(value.replace(/\s*[·]\s*/, ' '));
    if (Number.isFinite(parsed)) return parsed;
  }
  return value;
}

export function compareTableValues(left, right, descending) {
  if (left === null) return right === null ? 0 : 1;
  if (right === null) return -1;
  const comparison = typeof left === 'number' && typeof right === 'number' ? left - right : collator.compare(String(left), String(right));
  return descending ? -comparison : comparison;
}

// Delegated handlers and an observer cover the tables rebuilt by async reads.
// Sorting moves existing rows, preserving their actions and record associations.
export function initializePaymentTableSorting(elements, state) {
  const roots = [elements.managePaymentsPanel, elements.manageReportsPanel].filter(Boolean);
  const sorts = new Map();
  let context;
  const observer = new MutationObserver(enhance);
  function watch() { roots.forEach(root => observer.observe(root, { childList: true, subtree: true })); }
  function enhance() {
    observer.disconnect();
    try {
      const nextContext = String(state.selectedBookingId || '') + ':' + state.bookingWorkspaceRequestId;
      if (context !== nextContext) { sorts.clear(); context = nextContext; }
      roots.forEach((root, rootIndex) => root.querySelectorAll('table.services-table').forEach((table, index) => {
        const key = rootIndex + ':' + index + ':' + (table.closest('[data-creator-report]')?.dataset.creatorReport || table.closest('.prepayment-request-card')?.querySelector('.prepayment-request-reference')?.textContent || table.id || 'table');
        const headers = Array.from(table.tHead?.rows[0]?.cells || []);
        headers.forEach((header, column) => {
          const label = header.dataset.sortLabel || header.textContent.trim();
          if (!label || /^actions?$/i.test(label)) return;
          if (!header.querySelector('[data-table-sort]')) {
            const controls = Array.from(header.querySelectorAll('button, [data-service-resize]'));
            controls.forEach(control => control.remove());
            const button = document.createElement('button');
            button.type = 'button'; button.className = 'payment-table-sort'; button.dataset.tableSort = String(column);
            const caption = document.createElement('span'); caption.textContent = label;
            const arrows = document.createElement('span'); arrows.className = 'payment-table-sort-arrows'; arrows.setAttribute('aria-hidden', 'true');
            arrows.innerHTML = '<svg viewBox="0 0 10 14" focusable="false"><path class="sort-arrow-up" d="m5 1 4 4H1z"/><path class="sort-arrow-down" d="m5 13 4-4H1z"/></svg>';
            button.append(caption, arrows);
            header.replaceChildren(button, ...controls); header.dataset.sortLabel = label;
          }
        });
        const sort = sorts.get(key);
        headers.forEach((header, column) => {
          const button = header.querySelector('[data-table-sort]');
          if (!button) return;
          const active = sort?.column === column;
          header.setAttribute('aria-sort', active ? sort.descending ? 'descending' : 'ascending' : 'none');
          button.title = 'Sort ' + header.dataset.sortLabel + (active && !sort.descending ? ' descending' : ' ascending');
        });
        if (sort && table.tBodies[0]) {
          const rows = Array.from(table.tBodies[0].rows);
          if (rows.every(row => row.cells.length === headers.length)) {
            const label = headers[sort.column]?.dataset.sortLabel || '';
            rows.map((row, index) => ({ row, index, value: tableSortValue(row.cells[sort.column]?.textContent, label) }))
              .sort((a, b) => compareTableValues(a.value, b.value, sort.descending) || a.index - b.index)
              .forEach(({ row }) => table.tBodies[0].appendChild(row));
          }
        }
        table.dataset.paymentSortKey = key;
      }));
    } finally { watch(); }
  }
  roots.forEach(root => root.addEventListener('click', event => {
    const button = event.target.closest('[data-table-sort]');
    if (!button || !root.contains(button)) return;
    const table = button.closest('table'), key = table.dataset.paymentSortKey;
    const column = Number(button.dataset.tableSort), previous = sorts.get(key);
    sorts.set(key, { column, descending: previous?.column === column ? !previous.descending : false });
    enhance();
  }));
  enhance();
  return () => observer.disconnect();
}
