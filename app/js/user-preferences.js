const backgrounds = [
  ['default', 'Original', '#f5f7f6'],
  ['mint', 'Mint', '#eaf3ed'],
  ['blue', 'Sky', '#eaf1f8'],
  ['sand', 'Sand', '#f5f0e5'],
  ['lavender', 'Lavender', '#f0edf8'],
  ['rose', 'Rose', '#f8edef']
];
let currentKey = null;
let selected = 'default';
let customColor = '#eaf3ed';

export function configureUserPreferences(panel, state) {
  const host = panel?.querySelector('#queue-user-preferences');
  if (!host) return;
  const identity = state.currentUserId ? 'id:' + state.currentUserId : state.currentUserEmail ? 'email:' + state.currentUserEmail.trim().toLowerCase() : '';
  const key = identity ? 'bookingsManager.appearance.' + identity : '';
  if (key !== currentKey) {
    currentKey = key;
    selected = 'default';
    customColor = '#eaf3ed';
    try {
      const saved = key && JSON.parse(window.localStorage.getItem(key));
      if (/^#[0-9a-f]{6}$/i.test(saved?.customColor || '')) customColor = saved.customColor;
      if (backgrounds.some(([id]) => id === saved?.background) || saved?.background === 'custom' && /^#[0-9a-f]{6}$/i.test(saved.customColor || '')) selected = saved.background;
    } catch (_) { /* Invalid or unavailable storage uses the original background. */ }
    applyBackground();
  }
  if (!host.querySelector('[data-background-options]')) {
    host.innerHTML = '<summary>User preferences <span class="user-preferences-chevron" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m7 10 5 5 5-5"/></svg></span></summary>' +
      '<div class="user-preferences-body"><fieldset><legend>Workspace background</legend><div class="user-background-options" data-background-options>' +
      backgrounds.map(([id, label, color]) => '<button type="button" class="user-background-option" data-background="' + id + '" aria-label="' + label + ' background" aria-pressed="false"><span style="background:' + color + '" aria-hidden="true"></span>' + label + '</button>').join('') +
      '</div></fieldset><label class="user-background-custom"><span>Custom color</span><input type="color" data-background-custom aria-label="Custom workspace background color"></label><button type="button" class="button tertiary compact" data-background-reset>Restore original</button>' +
      '<p class="user-preferences-status" data-preferences-status role="status">Saved for your user in this browser.</p></div>';
    bindPreferencesDisclosure(host);
    host.addEventListener('click', event => {
      const button = event.target.closest('[data-background], [data-background-reset]');
      if (!button || !currentKey) return;
      selected = button.dataset.background || 'default';
      saveSelection();
    });
    host.querySelector('[data-background-custom]').addEventListener('input', event => {
      if (!currentKey || !/^#[0-9a-f]{6}$/i.test(event.target.value)) return;
      customColor = event.target.value;
      selected = 'custom';
      saveSelection();
    });
    function saveSelection() {
      applyBackground();
      let message = 'Saved for your user in this browser.';
      try {
        if (selected === 'default') window.localStorage.removeItem(currentKey);
        else window.localStorage.setItem(currentKey, JSON.stringify({ background: selected, customColor }));
      } catch (_) { message = 'Applied for now. Browser storage is unavailable.'; }
      updateControls();
      host.querySelector('[data-preferences-status]').textContent = message;
    }
  }
  updateControls();

  function updateControls() {
    host.querySelectorAll('[data-background]').forEach(button => {
      button.disabled = !currentKey;
      button.setAttribute('aria-pressed', String(button.dataset.background === selected));
    });
    host.querySelector('[data-background-reset]').disabled = !currentKey;
    const custom = host.querySelector('[data-background-custom]');
    custom.disabled = !currentKey;
    custom.value = customColor;
    custom.closest('label').classList.toggle('is-selected', selected === 'custom');
  }
}

function bindPreferencesDisclosure(host) {
  const summary = host.querySelector('summary');
  let animation, expanded = host.open;
  summary.addEventListener('click', event => {
    event.preventDefault();
    const from = host.getBoundingClientRect().height;
    expanded = !expanded;
    animation?.cancel();
    host.classList.toggle('is-closing', !expanded);
    if (!host.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      host.open = expanded;
      host.style.overflow = '';
      host.classList.remove('is-closing');
      return;
    }
    host.open = true;
    host.style.overflow = 'hidden';
    const to = expanded ? host.getBoundingClientRect().height : summary.getBoundingClientRect().height + 1;
    animation = host.animate([{ height: from + 'px' }, { height: to + 'px' }], {
      duration: 240, easing: 'cubic-bezier(.2,.75,.3,1)'
    });
    animation.onfinish = () => {
      host.open = expanded;
      host.style.overflow = '';
      host.classList.remove('is-closing');
      animation = null;
    };
  });
}

function applyBackground() {
  const root = document.documentElement;
  if (selected === 'default') root.style.removeProperty('--booking-user-background');
  else root.style.setProperty('--booking-user-background', selected === 'custom' ? customColor : backgrounds.find(([id]) => id === selected)[2]);
}
