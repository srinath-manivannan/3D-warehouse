// Printable bin-label sheets (PDF): one QR label per bay per level,
// colour-coded by level — ready to stick on the racking.
import { jsPDF } from 'jspdf';
import qrcode from 'qrcode-generator';
import { allBins } from './addressing.js';

// Level colour code (bottom → top), same idea as standard warehouse level colours.
export const LEVEL_COLORS = ['#f2c200', '#8e44ad', '#2f7de1', '#27ae60', '#e67e22', '#e84393'];
export const levelColor = (l) => LEVEL_COLORS[l % LEVEL_COLORS.length];

const hexRgb = (hex) => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};

// Draw a QR as crisp vector squares (no canvas, no raster blur).
function drawQR(doc, text, x, y, size) {
  const qr = qrcode(0, 'M');   // type 0 = auto-size
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cell = size / n;
  doc.setFillColor(15, 18, 24);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.isDark(r, c)) doc.rect(x + c * cell, y + r * cell, cell + 0.02, cell + 0.02, 'F');
}

// One label: colour band · QR · big code · ZONE/RACK/LEVEL/BAY breakdown.
function drawLabel(doc, bin, x, y, w, h, meta) {
  const band = 7;
  const rgb = hexRgb(levelColor(bin.level));

  // frame + level colour band on the left
  doc.setDrawColor(120, 130, 145); doc.setLineWidth(0.25);
  doc.rect(x, y, w, h, 'S');
  doc.setFillColor(...rgb);
  doc.rect(x, y, band, h, 'F');
  // level number inside the band, rotated
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
  doc.text(`L${bin.level + 1}`, x + band / 2, y + h / 2, { align: 'center', baseline: 'middle', angle: 90 });

  // QR on the right
  const qsize = h - 12;
  const qx = x + w - qsize - 5, qy = y + 6;
  drawQR(doc, bin.code, qx, qy, qsize);

  // text block
  const tx = x + band + 4;
  doc.setTextColor(15, 18, 24); doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(bin.code, tx, y + 11);

  // breakdown table: ZONE · RACK · LEVEL · BAY
  const cols = [
    ['ZONE', bin.zoneCode], ['RACK', bin.rackCode], ['LEVEL', String(bin.level + 1)], ['BAY', `B${String(bin.bay + 1).padStart(2, '0')}`],
  ];
  const cw = (w - band - qsize - 16) / 4;
  cols.forEach(([label, val], i) => {
    const cxp = tx + i * cw;
    doc.setFontSize(6.5); doc.setTextColor(110, 120, 135); doc.setFont('helvetica', 'normal');
    doc.text(label, cxp, y + 19);
    doc.setFontSize(11); doc.setTextColor(15, 18, 24); doc.setFont('helvetica', 'bold');
    doc.text(val, cxp, y + 25);
  });

  // footer: zone name · rack name · warehouse
  doc.setFontSize(7); doc.setTextColor(110, 120, 135); doc.setFont('helvetica', 'normal');
  doc.text(`${bin.zoneName} · ${bin.rackName} · ${meta.title || ''}`.slice(0, 60), tx, y + h - 4);
}

// Build the A4 label sheet document (separated from save so it can be tested).
export function buildLabelSheet(elements, meta = {}) {
  const bins = allBins(elements).filter((b) => !meta.rackId || b.rackId === meta.rackId);
  if (!bins.length) return { doc: null, count: 0 };

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 10, gap = 4;
  const cols = 2, rows = 7;
  const lw = (pageW - margin * 2 - gap * (cols - 1)) / cols;
  const lh = (pageH - margin * 2 - 8 - gap * (rows - 1)) / rows;

  const header = (page) => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(15, 18, 24);
    doc.text(`${meta.title || 'Warehouse'} — bin labels`, margin, margin);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(110, 120, 135);
    doc.text(`${bins.length} labels · generated ${new Date().toLocaleString()} · page ${page}`, pageW - margin, margin, { align: 'right' });
  };

  let page = 1; header(page);
  bins.forEach((bin, i) => {
    const k = i % (cols * rows);
    if (i > 0 && k === 0) { doc.addPage(); page++; header(page); }
    const c = k % cols, r = Math.floor(k / cols);
    drawLabel(doc, bin, margin + c * (lw + gap), margin + 4 + r * (lh + gap), lw, lh, meta);
  });

  return { doc, count: bins.length };
}

// Export every bin of the layout (or one rack) as an A4 label sheet PDF download.
export function exportBinLabelsPDF(elements, meta = {}) {
  const { doc, count } = buildLabelSheet(elements, meta);
  if (!doc) return 0;
  doc.save(`${(meta.title || 'warehouse').replace(/\s+/g, '-').toLowerCase()}-bin-labels.pdf`);
  return count;
}
