import { normalizeTooltip } from "./interface-system.js";

const TOOLTIP_OFFSET = 8;
const VIEWPORT_GUTTER = 8;

let tooltip;
let activeTrigger;

function getTooltip() {
  if (tooltip) {
    return tooltip;
  }

  tooltip = document.createElement("div");
  tooltip.className = "app-floating-tooltip";
  tooltip.id = "app-floating-tooltip";
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;
  document.body.appendChild(tooltip);
  return tooltip;
}

function positionTooltip() {
  if (!activeTrigger || !tooltip || tooltip.hidden) {
    return;
  }

  const triggerRect = activeTrigger.getBoundingClientRect();
  const tooltipRect = tooltip.getBoundingClientRect();
  const roomAbove = triggerRect.top - TOOLTIP_OFFSET;
  const showAbove = roomAbove >= tooltipRect.height + VIEWPORT_GUTTER;
  const top = showAbove
    ? triggerRect.top - tooltipRect.height - TOOLTIP_OFFSET
    : triggerRect.bottom + TOOLTIP_OFFSET;
  const idealLeft = triggerRect.left + (triggerRect.width - tooltipRect.width) / 2;
  const left = Math.max(
    VIEWPORT_GUTTER,
    Math.min(idealLeft, window.innerWidth - tooltipRect.width - VIEWPORT_GUTTER)
  );

  tooltip.style.left = Math.round(left) + "px";
  tooltip.style.top = Math.round(top) + "px";
  tooltip.dataset.placement = showAbove ? "top" : "bottom";
}

function showTooltip(trigger) {
  // Also normalize synchronously if a controller changed the title between
  // the last observer update and this pointer/focus event.
  normalizeTooltip(trigger);
  const message = trigger.getAttribute("data-tooltip");
  if (!message) {
    return;
  }

  activeTrigger = trigger;
  const element = getTooltip();
  const host = trigger.closest("dialog[open]") || document.body;
  if (element.parentElement !== host) host.appendChild(element);
  element.textContent = message;
  element.hidden = false;
  const descriptions = new Set((trigger.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean));
  descriptions.add(element.id);
  trigger.setAttribute("aria-describedby", [...descriptions].join(" "));
  positionTooltip();
}

function hideTooltip(trigger) {
  if (trigger && trigger !== activeTrigger) {
    return;
  }

  if (activeTrigger) {
    const descriptions = (activeTrigger.getAttribute("aria-describedby") || "").split(/\s+/).filter(id => id && id !== tooltip?.id);
    if (descriptions.length) activeTrigger.setAttribute("aria-describedby", descriptions.join(" "));
    else activeTrigger.removeAttribute("aria-describedby");
  }
  activeTrigger = null;
  if (tooltip) {
    tooltip.hidden = true;
  }
}

export function initFloatingLayer() {
  document.addEventListener("pointerover", function (event) {
    const trigger = event.target.closest("[data-tooltip]");
    if (trigger && !trigger.contains(event.relatedTarget)) {
      showTooltip(trigger);
    }
  });

  document.addEventListener("pointerout", function (event) {
    const trigger = event.target.closest("[data-tooltip]");
    if (trigger && !trigger.contains(event.relatedTarget)) {
      hideTooltip(trigger);
    }
  });

  document.addEventListener("focusin", function (event) {
    const trigger = event.target.closest("[data-tooltip]");
    if (trigger) {
      showTooltip(trigger);
    }
  });

  document.addEventListener("focusout", function (event) {
    const trigger = event.target.closest("[data-tooltip]");
    if (trigger) {
      hideTooltip(trigger);
    }
  });

  window.addEventListener("resize", positionTooltip);
  document.addEventListener("scroll", positionTooltip, true);
}

