// Non-modal feedback: CRM confirmation remains the source of displayed statuses.
export function showServiceStatusProgress(message, { busy = true } = {}) {
  let notice = document.getElementById('service-status-progress');
  if (!notice) {
    notice = document.createElement('aside');
    notice.id = 'service-status-progress';
    notice.className = 'service-status-progress';
    const spinner = document.createElement('span');
    spinner.className = 'service-status-progress-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.setAttribute('role', 'status');
    text.setAttribute('aria-live', 'polite');
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Dismiss status update');
    close.onclick = () => notice.remove();
    notice.append(spinner, text, close);
    document.body.append(notice);
  }
  notice.children[0].hidden = !busy;
  notice.children[1].textContent = message;
  notice.children[2].hidden = busy;
}
