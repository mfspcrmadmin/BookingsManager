// Rich note editor shared in behavior and storage format with 24hManager.
function element(tag, className = '') { const node = document.createElement(tag); node.className = className; return node; }
function button(text, click) { const node = element('button'); node.type = 'button'; node.textContent = text; node.onclick = click; return node; }
function noteColor(value) {
  if (/^#[0-9a-f]{6}$/i.test(value || '')) return value.toLowerCase();
  const rgb = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(value || '');
  return rgb ? '#' + rgb.slice(1).map(v => Math.min(255, Number(v)).toString(16).padStart(2, '0')).join('') : '';
}
export function renderNote(target, note) {
  target.replaceChildren();
  let cursor = 0;
  for (const span of note.formatting ?? []) {
    target.append(document.createTextNode(note.body.slice(cursor, span.start)));
    let node = document.createTextNode(note.body.slice(span.start, span.end));
    if (span.bold) { const strong = element('strong'); strong.append(node); node = strong; }
    if (span.underline) { const underline = element('u'); underline.append(node); node = underline; }
    if (noteColor(span.color) || noteColor(span.backgroundColor)) {
      const colored = element('span');
      colored.style.color = noteColor(span.color);
      colored.style.backgroundColor = noteColor(span.backgroundColor);
      colored.append(node); node = colored;
    }
    target.append(node); cursor = span.end;
  }
  target.append(document.createTextNode(note.body.slice(cursor)));
}
export function noteEditor(label, note = { body: '' }) {
  const node = element('div', 'note-editor'), toolbar = element('div', 'note-format-toolbar');
  toolbar.setAttribute('role', 'group'); toolbar.setAttribute('aria-label', 'Note formatting');
  const input = element('div', 'note-rich-input'); input.contentEditable = 'true'; input.setAttribute('role', 'textbox'); input.setAttribute('aria-multiline', 'true'); input.setAttribute('aria-label', label); input.dataset.placeholder = 'Add an internal note...';
  renderNote(input, note);
  let savedRange;
  const rememberSelection = () => {
    const selection = window.getSelection();
    if (selection.rangeCount && input.contains(selection.getRangeAt(0).commonAncestorContainer)) savedRange = selection.getRangeAt(0).cloneRange();
  };
  input.addEventListener('keyup', rememberSelection);
  input.addEventListener('mouseup', rememberSelection);
  input.addEventListener('focusout', rememberSelection);
  toolbar.addEventListener('pointerdown', rememberSelection);
  const applyColor = (command, value) => {
    if (input.contentEditable !== 'true') return;
    input.focus();
    if (savedRange) { const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(savedRange); }
    document.execCommand(command, false, value);
    rememberSelection();
  };
  const emphasis = element('div', 'note-format-group');
  emphasis.setAttribute('role', 'group'); emphasis.setAttribute('aria-label', 'Text style');
  const toggles = [];
  const syncStyles = () => {
    const selection = window.getSelection();
    if (!selection?.rangeCount || !input.contains(selection.getRangeAt(0).commonAncestorContainer)) return;
    for (const { command, control } of toggles) control.setAttribute('aria-pressed', String(document.queryCommandState(command)));
  };
  for (const [command, title, text] of [['bold', 'Bold', 'B'], ['underline', 'Underline', 'U']]) {
    const control = button(text, () => { applyColor(command, ''); syncStyles(); });
    control.className = `note-format-${command}`; control.title = `${title} (Ctrl+${text})`; control.setAttribute('aria-label', title);
    control.setAttribute('aria-pressed', 'false');
    control.addEventListener('mousedown', event => event.preventDefault()); emphasis.append(control); toggles.push({ command, control });
  }
  input.addEventListener('keyup', syncStyles); input.addEventListener('mouseup', syncStyles); input.addEventListener('input', syncStyles);
  const separator = element('span', 'note-format-separator'); separator.setAttribute('aria-hidden', 'true');
  const colors = element('div', 'note-format-group'); colors.setAttribute('role', 'group'); colors.setAttribute('aria-label', 'Text colors');
  toolbar.append(emphasis, separator, colors);
  for (const [command, title, initial] of [['foreColor', 'Text color', '#233731'], ['hiliteColor', 'Highlight', '#fff59d']]) {
    const palette = element('div', 'note-color-palette'); palette.popover = 'auto';
    palette.id = 'note-palette-' + crypto.randomUUID(); palette.setAttribute('role', 'group'); palette.setAttribute('aria-label', `${title} palette`);
    const control = button('', () => {
      if (palette.matches(':popover-open')) { palette.hidePopover(); return; }
      rememberSelection(); palette.showPopover();
      const anchor = control.getBoundingClientRect();
      palette.style.left = `${Math.max(8, Math.min(anchor.left, innerWidth - palette.offsetWidth - 8))}px`;
      palette.style.top = `${Math.max(8, Math.min(anchor.bottom + 6, innerHeight - palette.offsetHeight - 8))}px`;
      palette.querySelector('button')?.focus();
    }, 'note-color-control');
    control.title = title; control.setAttribute('aria-label', title); control.setAttribute('aria-expanded', 'false');
    control.setAttribute('aria-controls', palette.id);
    const symbol = element('span', 'note-color-symbol'); symbol.setAttribute('aria-hidden', 'true');
    symbol.innerHTML = command === 'foreColor'
      ? '<svg viewBox="0 0 24 24"><path d="m6 18 6-14 6 14M8 13h8"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="m13 3 8 8-9 9H4v-8l9-9ZM7 9l8 8M3 21h9"/></svg>';
    control.style.setProperty('--note-swatch', initial); control.append(symbol);
    control.addEventListener('mousedown', event => event.preventDefault());
    const swatches = element('div', 'note-palette-swatches');
    const entries = [];
    let selected = initial;
    const choose = (value) => {
      selected = value; control.style.setProperty('--note-swatch', value);
      control.classList.toggle('is-no-highlight', value === 'transparent');
      for (const entry of entries) entry.button.setAttribute('aria-pressed', String(entry.value === value));
      applyColor(command, value); palette.hidePopover(); syncStyles();
    };
    const choices = command === 'foreColor'
      ? [['#233731', 'Default'], ['#c62828', 'Red'], ['#a65c14', 'Amber'], ['#17654e', 'Green'], ['#2563eb', 'Blue'], ['#7c3aed', 'Purple'], ['#be185d', 'Pink'], ['#64748b', 'Grey']]
      : [['#fff59d', 'Yellow'], ['#fed7aa', 'Orange'], ['#fecaca', 'Red'], ['#bbf7d0', 'Green'], ['#bfdbfe', 'Blue'], ['#ddd6fe', 'Purple'], ['#fbcfe8', 'Pink'], ['#e2e8f0', 'Grey']];
    palette.append(element('strong', 'note-palette-title', title));
    for (const [value, name] of choices) {
      const swatch = button('', () => choose(value), 'note-palette-swatch');
      swatch.style.setProperty('--note-swatch', value); swatch.title = `${name} (${value})`;
      swatch.setAttribute('aria-label', `${name} (${value})`); swatch.setAttribute('aria-pressed', String(value === selected));
      entries.push({ value, button: swatch }); swatches.append(swatch);
    }
    palette.append(swatches);
    const custom = element('label', 'note-palette-custom'), picker = element('input');
    custom.append(document.createTextNode('Custom color'));
    picker.type = 'color'; picker.value = initial; picker.title = `Custom ${title.toLowerCase()}`; picker.setAttribute('aria-label', `Custom ${title.toLowerCase()}`);
    picker.addEventListener('input', () => choose(picker.value)); custom.append(picker); palette.append(custom);
    if (command === 'hiliteColor') {
      const clear = button('No highlight', () => choose('transparent'), 'note-palette-clear'); clear.title = 'Remove highlight from selected text';
      clear.setAttribute('aria-pressed', 'false'); entries.push({ value: 'transparent', button: clear }); palette.append(clear);
    }
    palette.addEventListener('toggle', () => control.setAttribute('aria-expanded', String(palette.matches(':popover-open'))));
    palette.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); palette.hidePopover(); control.focus(); }
    });
    palette.addEventListener('pointerdown', rememberSelection);
    colors.append(control); node.append(palette);
  }
  const resizeIcon = expanded => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (expanded ? 'M9 3v6H3M3 3l6 6M15 21v-6h6M21 21l-6-6' : 'M8 3H3v5M3 3l6 6M16 21h5v-5M21 21l-6-6') + '"/></svg>';
  const resize = button('Expand editor', () => {
    const expanded = resize.getAttribute('aria-expanded') !== 'true';
    input.style.height = expanded ? '45dvh' : '';
    resize.setAttribute('aria-label', expanded ? 'Reduce editor' : 'Expand editor');
    resize.innerHTML = resizeIcon(expanded);
    resize.setAttribute('aria-expanded', String(expanded));
  });
  resize.className = 'note-editor-resize';
  resize.innerHTML = resizeIcon(false);
  resize.setAttribute('aria-label', 'Expand editor');
  resize.setAttribute('aria-expanded', 'false');
  resize.title = 'Show more writing space. You can also drag the bottom-right corner.';
  toolbar.append(resize);
  input.addEventListener('paste', event => { event.preventDefault(); document.execCommand('insertText', false, event.clipboardData?.getData('text/plain') ?? ''); });
  input.addEventListener('drop', event => event.preventDefault());
  node.append(toolbar, input);
  return { node, input, read() {
    let body = ''; const formatting = [];
    const append = (text, bold, underline, color = '', backgroundColor = '') => {
      const start = body.length; body += text;
      if (text && (bold || underline || color || backgroundColor)) formatting.push({ start, end: body.length, ...(bold ? { bold: true } : {}), ...(underline ? { underline: true } : {}), ...(color ? { color } : {}), ...(backgroundColor ? { backgroundColor } : {}) });
    };
    const walk = (node, bold = false, underline = false, color = '', backgroundColor = '') => {
      if (node.nodeType === Node.TEXT_NODE) { append(node.textContent ?? '', bold, underline, color, backgroundColor); return; }
      if (!(node instanceof HTMLElement)) return;
      const block = node !== input && ['DIV', 'P'].includes(node.tagName);
      if (block && body && !body.endsWith('\n')) append('\n', false, false);
      if (node.tagName === 'BR') { append('\n', false, false); return; }
      const weight = node.style.fontWeight;
      bold ||= ['B', 'STRONG'].includes(node.tagName) || weight === 'bold' || Number(weight) >= 600;
      underline ||= node.tagName === 'U' || node.style.textDecoration.includes('underline');
      color = noteColor(node.style.color || node.getAttribute('color')) || color;
      if (node.style.backgroundColor) backgroundColor = noteColor(node.style.backgroundColor);
      node.childNodes.forEach(child => walk(child, bold, underline, color, backgroundColor));
      if (block && !body.endsWith('\n')) append('\n', false, false);
    };
    walk(input);
    const trimStart = body.length - body.trimStart().length; body = body.trim();
    if (body.length > 10000) throw new Error('Notes can contain up to 10,000 characters.');
    return { body, formatting: formatting.map(span => ({ ...span, start: Math.max(0, span.start - trimStart), end: Math.min(body.length, span.end - trimStart) })).filter(span => span.end > span.start) };
  } };
}
