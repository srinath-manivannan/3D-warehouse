// Vector PDF export of the 2D warehouse plan (crisp, to-scale, aligned).
import { jsPDF } from 'jspdf';
import { ZONE_TYPES, PATH_KINDS } from './config.js';
import { buildAddressBook, rackCodeOf, zoneCodeOf, miniCodeOf } from './addressing.js';

const hexRgb = (hex) => {
  const h = (hex || '#000').replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const foot = (el) => {
  if (el.type === 'rack') {
    const w = el.bays * el.bayW, h = el.depth;
    return el.rot ? { w: h, h: w } : { w, h };
  }
  return { w: el.w, h: el.h };
};

export function exportPlanPDF(bld, elements, meta = {}) {
  const landscape = bld.W >= bld.L;
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  const margin = 12, topArea = 26, botArea = 20;
  const contentW = pageW - margin * 2;
  const contentH = pageH - topArea - botArea;
  const scale = Math.min(contentW / bld.W, contentH / bld.L);      // mm per metre
  const ox = margin + (contentW - bld.W * scale) / 2;
  const oy = topArea + (contentH - bld.L * scale) / 2;
  const X = (mx) => ox + mx * scale;
  const Y = (my) => oy + my * scale;
  const withOpacity = (a, fn) => { doc.setGState(new doc.GState({ opacity: a })); fn(); doc.setGState(new doc.GState({ opacity: 1 })); };

  // ---- header ----
  doc.setTextColor(20, 26, 34);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
  doc.text(meta.title || 'Warehouse Layout Plan', margin, 14);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(110, 120, 135);
  const stamp = new Date().toLocaleString();
  doc.text(`${bld.W} m × ${bld.L} m  ·  ${Math.round(bld.W * bld.L)} m²  ·  Generated ${stamp}`, margin, 20);

  // ---- floor ----
  doc.setFillColor(247, 249, 252); doc.setDrawColor(150, 162, 178); doc.setLineWidth(0.4);
  doc.rect(X(0), Y(0), bld.W * scale, bld.L * scale, 'FD');

  // ---- grid every 2 m ----
  doc.setDrawColor(224, 230, 238); doc.setLineWidth(0.15);
  for (let x = 0; x <= bld.W; x += 2) doc.line(X(x), Y(0), X(x), Y(bld.L));
  for (let y = 0; y <= bld.L; y += 2) doc.line(X(0), Y(y), X(bld.W), Y(y));

  const drawRect = (el, rgb, fillA, lineW = 0.4) => {
    const f = foot(el);
    withOpacity(fillA, () => { doc.setFillColor(...rgb); doc.rect(X(el.x - f.w / 2), Y(el.y - f.h / 2), f.w * scale, f.h * scale, 'F'); });
    doc.setDrawColor(...rgb); doc.setLineWidth(lineW);
    doc.rect(X(el.x - f.w / 2), Y(el.y - f.h / 2), f.w * scale, f.h * scale, 'S');
  };

  // ---- mini warehouses (buildings) ----
  const book0 = buildAddressBook(elements);
  elements.filter((e) => e.type === 'mini').forEach((m) => {
    doc.setFillColor(143, 182, 255);
    withOpacity(0.05, () => doc.rect(X(m.x - m.w / 2), Y(m.y - m.h / 2), m.w * scale, m.h * scale, 'F'));
    doc.setDrawColor(90, 120, 170); doc.setLineWidth(0.8);
    doc.rect(X(m.x - m.w / 2), Y(m.y - m.h / 2), m.w * scale, m.h * scale, 'S');
    doc.setTextColor(90, 120, 170); doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
    doc.text(`${miniCodeOf(book0, m)} · ${m.name || 'Mini WH'}`, X(m.x - m.w / 2) + 1.5, Y(m.y + m.h / 2) - 1.5);
  });

  // ---- zones ----
  elements.filter((e) => e.type === 'zone').forEach((z) => drawRect(z, hexRgb(ZONE_TYPES[z.ztype] || '#4f8cff'), 0.12, 0.5));
  // ---- paths ----
  elements.filter((e) => e.type === 'walk' || e.type === 'car').forEach((p) => drawRect(p, hexRgb(PATH_KINDS[p.type].color), 0.35, 0.3));

  // ---- racks (label = location code, so the print matches the bin labels) ----
  const book = buildAddressBook(elements);
  elements.filter((e) => e.type === 'rack').forEach((r) => {
    const f = foot(r);
    doc.setFillColor(22, 35, 61); doc.rect(X(r.x - f.w / 2), Y(r.y - f.h / 2), f.w * scale, f.h * scale, 'F');
    doc.setDrawColor(79, 140, 255); doc.setLineWidth(0.3);
    doc.rect(X(r.x - f.w / 2), Y(r.y - f.h / 2), f.w * scale, f.h * scale, 'S');
    doc.setLineWidth(0.15);
    for (let i = 1; i < r.bays; i++) {
      if (r.rot) { const gy = Y(r.y - f.h / 2 + i * r.bayW); doc.line(X(r.x - f.w / 2), gy, X(r.x + f.w / 2), gy); }
      else { const gx = X(r.x - f.w / 2 + i * r.bayW); doc.line(gx, Y(r.y - f.h / 2), gx, Y(r.y + f.h / 2)); }
    }
    const code = rackCodeOf(book, r);
    if (Math.max(f.w, f.h) * scale > 12) {
      doc.setTextColor(230, 238, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(6);
      if (r.rot) doc.text(code, X(r.x), Y(r.y), { align: 'center', angle: 90 });
      else doc.text(code, X(r.x), Y(r.y) + 1, { align: 'center' });
    }
  });

  // ---- doors ----
  elements.filter((e) => e.type === 'door').forEach((d) => {
    doc.setFillColor(242, 194, 0); doc.rect(X(d.x - d.w / 2), Y(d.y - d.h / 2), d.w * scale, d.h * scale, 'F');
  });

  // ---- zone name tags (on top) ----
  elements.filter((e) => e.type === 'zone').forEach((z) => {
    const label = `${zoneCodeOf(book, z)} · ${z.name || z.ztype}`; const rgb = hexRgb(ZONE_TYPES[z.ztype] || '#4f8cff');
    doc.setFillColor(...rgb); doc.circle(X(z.x - z.w / 2) + 2.5, Y(z.y - z.h / 2) + 3, 1, 'F');
    doc.setTextColor(...rgb); doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
    doc.text(label, X(z.x - z.w / 2) + 4.5, Y(z.y - z.h / 2) + 4);
  });

  // ---- footer: legend + counts ----
  const usedZones = [...new Set(elements.filter((e) => e.type === 'zone').map((e) => e.ztype))];
  let lx = margin; const ly = pageH - 11;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(60, 70, 84);
  doc.text('LEGEND', lx, ly); lx += 16;
  usedZones.forEach((k) => { doc.setFillColor(...hexRgb(ZONE_TYPES[k])); doc.rect(lx, ly - 2.6, 3, 3, 'F'); doc.setTextColor(60, 70, 84); doc.setFont('helvetica', 'normal'); doc.text(k, lx + 4, ly); lx += 8 + doc.getTextWidth(k); });
  Object.entries(PATH_KINDS).forEach(([k, v]) => { doc.setFillColor(...hexRgb(v.color)); doc.rect(lx, ly - 2.6, 3, 3, 'F'); doc.text(v.label, lx + 4, ly); lx += 8 + doc.getTextWidth(v.label); });

  const c = { rack: 0, zone: 0, path: 0, door: 0 };
  elements.forEach((e) => { const k = (e.type === 'walk' || e.type === 'car') ? 'path' : e.type; c[k] = (c[k] || 0) + 1; });
  doc.setFont('helvetica', 'bold'); doc.setTextColor(20, 26, 34);
  doc.text(`Racks ${c.rack}   Zones ${c.zone}   Lanes ${c.path}   Gates ${c.door}`, pageW - margin, ly, { align: 'right' });

  // scale bar (10 m)
  const barY = pageH - 5, bar = 10 * scale;
  doc.setDrawColor(60, 70, 84); doc.setLineWidth(0.5); doc.line(margin, barY, margin + bar, barY);
  doc.line(margin, barY - 1, margin, barY + 1); doc.line(margin + bar, barY - 1, margin + bar, barY + 1);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.text('10 m', margin + bar + 2, barY + 1);

  doc.save(`${(meta.title || 'warehouse-layout').replace(/\s+/g, '-').toLowerCase()}.pdf`);
}
