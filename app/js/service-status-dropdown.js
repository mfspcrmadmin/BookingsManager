// Progressive enhancement: the native select remains the integration's value source.
const controls = new WeakMap();
function tone(value) {
  const text = String(value).toLowerCase().replace(/-/g, ' ');
  if (/refund/.test(text)) return '#806291';
  if (/fully paid|confirmed/.test(text)) return '#43805b';
  if (/prepayment requested|pre payment requested|on request/.test(text)) return '#527e9a';
  if (/paid|optional/.test(text)) return '#a97822';
  if (/cancel|alert|blocked/.test(text)) return '#b35b58';
  return '#87918c';
}
function caption(option) { return !option || !option.value || option.text === '-None-' ? 'Not set' : option.text; }

export function syncServiceStatusDropdown(select, settings = {}) {
  if (!select?.ownerDocument || (!settings.enhance && !['field-status-ezus', 'field-payment-status'].includes(select.id))) return;
  if (controls.has(select)) { const control = controls.get(select); control.sync(); return control; }
  const doc = select.ownerDocument;
  const events = new AbortController();
  if (!select.id) select.id = 'prepayment-' + select.name;
  const trigger = doc.createElement('button');
  // Keep native UI as a fallback on browsers without the top-layer API.
  const menu = doc.createElement('div');
  if (!menu.showPopover) return;
  trigger.type = 'button';
  trigger.className = 'service-state-trigger';
  trigger.id = select.id + '-trigger';
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-label', settings.label || select.getAttribute('aria-label') || 'Status');
  trigger.setAttribute('aria-haspopup', settings.searchable ? 'dialog' : 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  menu.id = select.id + '-options';
  menu.className = 'service-state-menu' + (settings.multiline ? ' service-state-menu--multiline' : '');
  menu.setAttribute('popover', 'manual');
  menu.setAttribute('role', settings.searchable ? 'dialog' : 'listbox');
  menu.setAttribute('aria-label', trigger.getAttribute('aria-label'));
  trigger.setAttribute('aria-controls', menu.id);
  select.after(trigger, menu);
  select.hidden = true;
  doc.querySelector('label[for="' + select.id + '"]')?.setAttribute('for', trigger.id);
  let opened = false, active = 0, searchText = '', lastTyped = 0;
  const options = () => Array.from(select.options);
  const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let search, list = menu;
  const visibleOptions = () => options().map((option, index) => ({ option, index })).filter(({option}) =>
    !settings.searchable || normalize(option.text).includes(normalize(search?.value || '')));
  const close = () => {
    if (opened) menu.hidePopover();
    opened = false;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.removeAttribute('aria-activedescendant');
    search?.removeAttribute('aria-activedescendant');
  };
  const position = () => {
    if (!opened) return;
    const rect = trigger.getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
    const width = viewport?.width || window.innerWidth, height = viewport?.height || window.innerHeight;
    if (!trigger.getClientRects().length || rect.bottom < top || rect.top > top + height) { close(); return; }
    const below = Math.max(0, top + height - rect.bottom - 12), above = Math.max(0, rect.top - top - 12);
    const up = below < Math.min(300, options().length * 36 + 10) && above > below;
    menu.style.width = Math.min(rect.width, width - 16) + 'px';
    menu.style.maxHeight = Math.min(300, up ? above : below) + 'px';
    menu.style.left = Math.max(left + 8, Math.min(rect.left, left + width - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(top + 8, up ? rect.top - menu.offsetHeight - 4 : rect.bottom + 4) + 'px';
  };
  const highlight = () => {
    Array.from(list.children).forEach(item => item.classList.toggle('is-active', Number(item.dataset.optionIndex) === active));
    const item = list.querySelector('[data-option-index="' + active + '"]');
    const input = search || trigger;
    if (item) { input.setAttribute('aria-activedescendant', item.id); item.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };
  const sync = () => {
    trigger.disabled = select.matches(':disabled');
    trigger.setAttribute('aria-busy', select.dataset.saving === 'true' ? 'true' : 'false');
    trigger.title = select.title || caption(select.selectedOptions[0]);
    trigger.replaceChildren();
    const dot = doc.createElement('span'); dot.className = 'service-state-dot'; dot.style.backgroundColor = tone(select.value); dot.setAttribute('aria-hidden', 'true');
    const label = doc.createElement('span'); label.className = 'service-state-label'; label.textContent = caption(select.selectedOptions[0]);
    const arrow = doc.createElement('span'); arrow.className = 'service-state-chevron'; arrow.setAttribute('aria-hidden', 'true');
    trigger.append(...(settings.plain ? [label, arrow] : [dot, label, arrow]));
    if (trigger.disabled) close();
  };
  const renderOptions = () => {
    list.replaceChildren();
    visibleOptions().forEach(({option, index}) => {
      const row = doc.createElement('div'); row.className = 'service-state-option'; row.id = menu.id + '-' + index;
      row.dataset.optionIndex = index;
      row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(option.selected)); row.setAttribute('aria-disabled', String(option.disabled));
      const dot = doc.createElement('span'); dot.className = 'service-state-dot'; dot.style.backgroundColor = tone(option.value); dot.setAttribute('aria-hidden', 'true');
      const label = doc.createElement('span'); label.className = 'service-state-label'; label.textContent = caption(option); row.title = caption(option);
      const check = doc.createElement('span'); check.className = 'service-state-check'; check.textContent = '✓'; check.setAttribute('aria-hidden', 'true');
      row.append(...(settings.plain ? [label, check] : [dot, label, check])); row.addEventListener('click', () => choose(index)); list.append(row);
    });
    if (!list.children.length) {
      const empty = doc.createElement('p'); empty.className = 'card-account-empty'; empty.setAttribute('role', 'status');
      empty.textContent = 'No cards found'; list.append(empty);
    }
  };
  const open = () => {
    if (select.matches(':disabled') || opened) return;
    menu.replaceChildren(); search = null; list = menu;
    if (settings.searchable) {
      const header = doc.createElement('div'); header.className = 'card-account-search';
      header.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>';
      search = doc.createElement('input'); search.type = 'text'; search.placeholder = 'Search card or cardholder…';
      search.autocomplete = 'off'; search.setAttribute('aria-label', 'Search card or cardholder');
      search.setAttribute('role', 'combobox'); search.setAttribute('aria-autocomplete', 'list'); search.setAttribute('aria-expanded', 'true');
      list = doc.createElement('div'); list.id = menu.id + '-list'; list.className = 'card-account-list';
      list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Card accounts'); search.setAttribute('aria-controls', list.id);
      header.append(search); menu.append(header, list);
      search.addEventListener('input', () => { renderOptions(); active = visibleOptions().find(({option}) => !option.disabled)?.index ?? -1; position(); highlight(); });
    }
    renderOptions();
    opened = true; active = Math.max(0, select.selectedIndex); menu.showPopover();
    trigger.setAttribute('aria-expanded', 'true'); position(); highlight();
    search?.focus({ preventScroll: true });
  };
  const choose = index => {
    const option = options()[index];
    if (select.matches(':disabled') || !option || option.disabled) return;
    close(); trigger.focus();
    if (select.value === option.value) return;
    select.value = option.value; sync();
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  trigger.addEventListener('click', () => opened ? close() : open());
  const onKeydown = event => {
    const editing = event.target === search;
    if (event.key === 'Escape' && opened) { event.preventDefault(); event.stopPropagation(); close(); trigger.focus(); return; }
    if (event.key === 'Tab') { if (editing) trigger.focus(); close(); return; }
    if (event.key === 'Enter' || (!editing && event.key === ' ')) { event.preventDefault(); opened ? choose(active) : open(); return; }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && (!editing || event.key.startsWith('Arrow'))) {
      event.preventDefault();
      if (!opened) { open(); return; }
      const enabled = visibleOptions().filter(({option}) => !option.disabled).map(({index}) => index);
      const index = enabled.indexOf(active);
      active = event.key === 'Home' ? enabled[0] : event.key === 'End' ? enabled.at(-1) : enabled[(index + (event.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length];
      highlight();
      return;
    }
    if (!editing && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault(); open();
      searchText = Date.now() - lastTyped > 700 ? event.key : searchText + event.key;
      lastTyped = Date.now();
      const match = options().findIndex(option => !option.disabled && caption(option).toLowerCase().startsWith(searchText.toLowerCase()));
      if (match >= 0) { active = match; highlight(); }
    }
  };
  trigger.addEventListener('keydown', onKeydown);
  menu.addEventListener('keydown', onKeydown);
  menu.addEventListener('pointerdown', event => { if (event.target !== search) event.preventDefault(); });
  trigger.addEventListener('blur', event => { if (!menu.contains(event.relatedTarget)) close(); });
  menu.addEventListener('focusout', event => { if (!menu.contains(event.relatedTarget) && event.relatedTarget !== trigger) close(); });
  doc.addEventListener('pointerdown', event => { if (!menu.contains(event.target) && !trigger.contains(event.target)) close(); }, { signal: events.signal });
  doc.addEventListener('scroll', event => { if (!menu.contains(event.target)) position(); }, { capture: true, signal: events.signal });
  window.addEventListener('resize', position, { signal: events.signal });
  window.visualViewport?.addEventListener('resize', position, { signal: events.signal });
  select.addEventListener('change', sync);
  const observer = new MutationObserver(() => { close(); sync(); });
  observer.observe(select, { attributes: true, childList: true, subtree: true });
  const fieldset = select.closest('fieldset');
  if (fieldset) observer.observe(fieldset, { attributes: true, attributeFilter: ['disabled'] });
  const control = { sync, open() { trigger.focus(); open(); }, destroy() { close(); observer.disconnect(); events.abort(); trigger.remove(); menu.remove(); select.hidden = false; controls.delete(select); } };
  controls.set(select, control); sync();
  return control;
}
