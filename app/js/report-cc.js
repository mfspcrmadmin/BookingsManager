export function parseCcEmails(value) {
  const emails = String(value || "").split(/[;,\s]+/).filter(Boolean);
  if (emails.some(email => !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(email))) {
    throw new Error("Enter a valid email address for each recipient.");
  }
  const unique = [...new Set(emails.map(email => email.toLowerCase()))];
  if (unique.length > 20) throw new Error("Add up to 20 additional recipients.");
  return unique;
}

export function mountReportCc(dialog) {
  const form = dialog.querySelector("form");
  const field = document.createElement("div");
  field.className = "field report-cc-field";
  field.innerHTML = '<label>Additional CC emails <span class="report-cc-optional">(optional)</span></label><div class="report-cc-editor"><div class="report-cc-tags"></div><input type="text" inputmode="email" autocomplete="off" placeholder="Add an email address" aria-label="Additional CC email" aria-describedby="report-cc-help"></div><small id="report-cc-help">Press Enter or separate emails with commas. You will also receive a copy.</small><input type="hidden" name="additional_cc">';
  form.querySelector(".change-request-form-grid").appendChild(field);
  const input = field.querySelector('input[type="text"]');
  field.querySelector("label").addEventListener("click", () => input.focus());
  const hidden = field.querySelector('input[type="hidden"]');
  const tags = field.querySelector(".report-cc-tags");
  let emails = [];
  function draw() {
    hidden.value = emails.join(",");
    tags.replaceChildren();
    emails.forEach(email => {
      const tag = document.createElement("span");
      tag.className = "report-cc-tag";
      const text = document.createElement("span");
      text.textContent = email;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.setAttribute("aria-label", "Remove " + email);
      remove.addEventListener("click", () => { emails = emails.filter(item => item !== email); draw(); input.focus(); });
      tag.append(text, remove);
      tags.appendChild(tag);
    });
  }
  function commit() {
    try {
      const previous = emails.join(",");
      emails = parseCcEmails([...emails, input.value].join(","));
      input.value = "";
      input.setCustomValidity("");
      if (emails.join(",") !== previous) draw();
      return true;
    } catch (error) {
      input.setCustomValidity(error.message);
      return false;
    }
  }
  input.addEventListener("input", () => input.setCustomValidity(""));
  input.addEventListener("keydown", event => {
    if (["Enter", ",", ";"].includes(event.key)) {
      event.preventDefault();
      if (!commit()) input.reportValidity();
    }
  });
  input.addEventListener("blur", commit);
  form.addEventListener("submit", event => {
    if (!commit()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      input.reportValidity();
    }
  }, true);
}
