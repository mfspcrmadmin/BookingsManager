// Reviewing never saves or acquires a reservation. The next Save still checks
// the reviewed value against CRM, so a further change produces another conflict.
export function offerFieldConflictReview(host, currentValue, onReviewed, isCurrent = () => host.isConnected) {
  host.querySelector('[data-field-conflict]')?.remove();
  const panel = document.createElement('section');
  panel.setAttribute('data-field-conflict', '');
  panel.setAttribute('aria-label', 'Review changed field');
  const heading = document.createElement('p');
  heading.textContent = 'Current value in CRM. Your entered text is kept above.';
  const value = document.createElement('pre');
  value.style.whiteSpace = 'pre-wrap'; value.style.overflowWrap = 'anywhere';
  value.textContent = String(currentValue ?? '') || '(Empty)';
  const review = document.createElement('button');
  review.type = 'button'; review.className = 'button secondary compact';
  review.textContent = 'I reviewed this value; keep my text';
  review.onclick = () => {
    if (!isCurrent()) return;
    onReviewed(); panel.remove();
  };
  panel.append(heading, value, review); host.append(panel);
}

export function offerPendingWriteCheck(host, check, report, isCurrent = () => host.isConnected) {
  host.querySelector('[data-pending-write-check]')?.remove();
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'button secondary compact';
  button.setAttribute('data-pending-write-check', ''); button.textContent = 'Check save status';
  button.onclick = async () => {
    if (button.disabled || !isCurrent()) return;
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    try { await check(); }
    catch (error) { if (isCurrent()) report(error.message || 'The result is still unconfirmed. Your text is kept.'); }
    finally { button.disabled = false; button.setAttribute('aria-busy', 'false'); }
  };
  host.append(button);
}
