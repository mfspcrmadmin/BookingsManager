// Legacy draft API requires a complete payload. Preserve current independent
// fields while sending only the user's intended changes into that payload.
// The server still needs a conditional draft endpoint for atomic protection.
export function mergeCommunicationChanges(initial, entered, current) {
  const result = {};
  const changed = [];
  const normalize = (key, value) => key === 'email_content' ? String(value ?? '') : String(value ?? '').trim();
  for (const key of ['email_from', 'email_to', 'email_cc', 'email_subject', 'email_content']) {
    if (!Object.hasOwn(initial, key) || !Object.hasOwn(current, key)) throw new Error('The complete draft could not be checked. Your changes are kept. Check status before saving.');
    const before = normalize(key, initial[key]), next = normalize(key, entered[key]);
    const latest = normalize(key, current[key]);
    if (next !== before) {
      if (latest !== before && latest !== next) {
        const error = new Error('This email field changed in CRM: ' + key.replace('email_', '') + '. Your text is kept. Review the current draft before saving.');
        error.code = 'CRM_VERSION_CONFLICT'; error.resultUncertain = false;
        throw error;
      }
      changed.push(key);
      result[key] = next;
    } else result[key] = current[key];
  }
  return { fields: result, changed };
}
