import { breakdownGroups, breakdownMoney } from "./trip-breakdown-model.js";

let assetsPromise;
function base64(buffer) {
  const bytes = new Uint8Array(buffer);
  let result = '';
  for (let i = 0; i < bytes.length; i += 8192) result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
}
async function loadAssets() {
  if (!assetsPromise) assetsPromise = (async () => {
    if (!window.jspdf?.jsPDF) await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const timer = setTimeout(() => { script.remove(); reject(new Error('The PDF renderer timed out. Please try again.')); }, 20000);
      script.src = './vendor/jspdf.umd.min.js';
      script.onload = () => { clearTimeout(timer); if (window.jspdf?.jsPDF) resolve(); else reject(new Error('The PDF renderer is unavailable.')); };
      script.onerror = () => { clearTimeout(timer); script.remove(); reject(new Error('Could not load the PDF renderer. Please try again.')); };
      document.head.appendChild(script);
    });
    return Promise.all(['./vendor/fonts/NotoSans-Regular.ttf', './vendor/fonts/NotoSans-Bold.ttf', './assets/trip-breakdown-logo.png'].map(async url => {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error('Could not load the PDF fonts or MFSP logo. Please try again.');
      return base64(await response.arrayBuffer());
    }));
  })().catch(error => { assetsPromise = null; throw error; });
  return assetsPromise;
}

export async function createTripBreakdownPdf(model) {
  if (!model || model.blocked) throw new Error('Resolve the highlighted prices before downloading.');
  const assets = await loadAssets();
  return renderTripBreakdownPdf(model, window.jspdf.jsPDF, assets);
}

// Rendering accepts an immutable reviewed model; no CRM reads or writes here.
export function renderTripBreakdownPdf(model, Pdf, assets) {
  if (!model || model.blocked) throw new Error('The reviewed breakdown is incomplete.');
  const doc = new Pdf({ unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true });
  for (const [index, weight] of ['normal', 'bold'].entries()) {
    const file = 'NotoSans-' + weight + '.ttf';
    doc.addFileToVFS(file, assets[index]); doc.addFont(file, 'BreakdownSans', weight);
  }
  doc.setFont('BreakdownSans', 'normal');
  const font = doc.getFont().metadata;
  // Fail explicitly instead of silently dropping unsupported customer names.
  if (typeof font.characterToGlyph === 'function') {
    const visible = [model.title, model.reference, model.agency, model.contact, model.guests, ...model.rows.flatMap(row => [row.title, row.details])].join('');
    for (const c of visible) if (c.codePointAt(0) > 31 && !font.characterToGlyph(c.codePointAt(0))) throw new Error('The PDF font does not support a character in this booking. Review the service text before downloading.');
  }
  doc.setProperties({ title: 'Trip breakdown | ' + model.reference, subject: model.title, author: 'Made for Spain & Portugal', creator: 'Reservations Manager' });
  const money = cents => breakdownMoney(cents, model.currency);
  let y = 55, section = '';
  function style(size = 9, bold = false, color = '#303431') { doc.setFont('BreakdownSans', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(color); }
  function text(value, x, at, size = 9, bold = false, color, options) { style(size, bold, color); doc.text(Array.isArray(value) ? value : String(value || ''), x, at, options || {}); }
  function price(cents, at) {
    const value = money(cents); style(9, true);
    const size = Math.min(9, 9 * 38 / Math.max(38, doc.getTextWidth(value)));
    text(value, 194, at, size, true, '#303431', { align: 'right' });
  }
  function header() {
    const image = 'data:image/png;base64,' + assets[2];
    const props = doc.getImageProperties(image), width = 64;
    doc.addImage(image, 'PNG', 13, 7, width, width * props.height / props.width, 'mfsp', 'FAST');
    text('TRIP BREAKDOWN', 194, 25, 16, true, '#303431', { align: 'right' });
    // Keep arbitrarily long references inside their header area.
    style(8); const ref = doc.splitTextToSize(model.reference, 95);
    text(ref.slice(0, 2), 194, 32, 8, false, '#646964', { align: 'right' });
    doc.setDrawColor('#a32b3b'); doc.setLineWidth(.6); doc.line(16, 45, 194, 45);
    y = 55;
  }
  function newPage() { doc.addPage(); header(); if (section) sectionHeader(true); }
  function ensure(height) { if (y + height > 270) newPage(); }
  function paragraph(value, x = 16, width = 178, size = 9, bold = false, color = '#646964', lineHeight = 5) {
    if (!value) return;
    style(size, bold, color);
    const lines = doc.splitTextToSize(String(value), width);
    for (const line of lines) { ensure(lineHeight); text(line, x, y, size, bold, color); y += lineHeight; }
  }
  function sectionHeader(continued = false) {
    text(section + (continued ? ' (continued)' : ''), 16, y, 11, true); y += 7;
    text('DATE', 16, y, 7, true, '#646964'); text('SERVICE & DETAILS', 47, y, 7, true, '#646964');
    text('SALES PRICE', 194, y, 7, true, '#646964', { align: 'right' }); y += 3;
    doc.setDrawColor('#dedbd6'); doc.setLineWidth(.2); doc.line(16, y, 194, y); y += 6;
  }
  header();
  paragraph('YOUR JOURNEY', 16, 178, 8, true, '#a32b3b'); y += 2;
  paragraph(model.title, 16, 178, 22, true, '#303431', 10); y += 2;
  paragraph([model.arrival || 'Dates TBC', model.departure, model.guests ? model.guests + ' guests' : ''].filter(Boolean).join(' · '));
  if (model.agency) paragraph('In collaboration with ' + [model.agency, model.contact].filter(Boolean).join(' · '));
  paragraph('Prepared ' + model.issued + ' · All amounts in ' + model.currency, 16, 178, 8); y += 8;
  for (const group of breakdownGroups(model)) {
    section = ''; ensure(35); section = group.label; sectionHeader();
    for (const row of group.rows) {
      ensure(19);
      text(row.date || 'TBC', 16, y, 8, false, '#646964');
      price(row.cents, y);
      paragraph(row.title, 47, 105, 10, true, '#303431', 5);
      if (row.details) paragraph(row.details, 47, 105, 8, false, '#646964', 4.5);
      if (row.status) paragraph(row.status, 47, 105, 8, true, '#9d2938', 4.5);
      y += 3; ensure(3); doc.setDrawColor('#e8e4de'); doc.line(16, y, 194, y); y += 7;
    }
    ensure(10);
    text(group.label.startsWith('Optional') ? 'Optional subtotal (excluded)' : 'Subtotal', 47, y, 9, true);
    price(group.total, y); y += 15;
  }
  section = ''; ensure(32);
  doc.setFillColor('#303431'); doc.roundedRect(16, y - 5, 178, 25, 2, 2, 'F');
  text('TOTAL TRIP PRICE', 23, y + 6, 10, true, '#ffffff');
  text(money(model.total), 187, y + 7, 18, true, '#ffffff', { align: 'right' }); y += 30;
  paragraph('Optional services are excluded from the trip total. Prices reflect the total customer sales amount for each service, with the recorded quantity already applied.', 16, 178, 8);
  if (model.rows.some(row => row.pending)) paragraph('Services marked Pending confirmation remain subject to confirmation.', 16, 178, 8);
  paragraph('This document is a price breakdown, not an invoice. Prepared for the recipient and confidential.', 16, 178, 8);
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page); doc.setDrawColor('#dedbd6'); doc.line(16, 279, 194, 279);
    text('MADE FOR SPAIN & PORTUGAL', 16, 285, 7, true, '#646964');
    text('Prepared ' + model.issued, 16, 289, 7, false, '#646964');
    text(page + ' / ' + pages, 194, 285, 8, false, '#646964', { align: 'right' });
  }
  return doc;
}

export function saveTripBreakdownPdf(doc, reference) {
  const filename = 'Trip breakdown - ' + String(reference).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) + '.pdf';
  const blob = doc.output('blob'), url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
