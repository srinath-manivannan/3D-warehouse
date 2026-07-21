import * as THREE from 'three';
import { PRODUCT_MAP } from './inventory.js';

// Cache one carton-label texture per product so we don't redraw per box.
const cache = new Map();

function drawBarcode(ctx, x, y, w, h) {
  ctx.fillStyle = '#111';
  let px = x;
  while (px < x + w) {
    const bw = 1 + Math.floor(Math.random() * 4);
    if (Math.random() > 0.35) ctx.fillRect(px, y, bw, h);
    px += bw + 1 + Math.floor(Math.random() * 2);
  }
}

// Yellow/black diagonal hazard stripes for column collision guards.
export function getHazardTexture() {
  if (cache.has('hazard')) return cache.get('hazard');
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f2c200';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#16181c';
  for (let i = -128; i < 256; i += 40) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 20, 0);
    ctx.lineTo(i + 20 - 128, 128);
    ctx.lineTo(i - 128, 128);
    ctx.closePath();
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  cache.set('hazard', t);
  return t;
}

// Builds a kraft-brown carton face with a printed Poorvika shipping label.
export function getCartonTexture(pid) {
  if (cache.has(pid)) return cache.get(pid);
  const product = PRODUCT_MAP[pid];

  const W = 512, H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Kraft cardboard base with subtle vertical fluting
  ctx.fillStyle = '#c39a6b';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < W; i += 6) {
    ctx.fillStyle = i % 12 === 0 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.03)';
    ctx.fillRect(i, 0, 3, H);
  }
  // packing-tape strip across the middle
  ctx.fillStyle = 'rgba(190,170,120,0.55)';
  ctx.fillRect(0, H / 2 - 26, W, 52);
  ctx.strokeStyle = 'rgba(120,100,60,0.4)';
  ctx.strokeRect(0, H / 2 - 26, W, 52);

  // White shipping label
  const lx = 40, ly = 60, lw = W - 80, lh = 230;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(lx, ly, lw, lh);
  ctx.strokeStyle = '#d0d0d0';
  ctx.lineWidth = 2;
  ctx.strokeRect(lx, ly, lw, lh);

  // Poorvika brand header band
  ctx.fillStyle = '#e2231a';
  ctx.fillRect(lx, ly, lw, 56);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px Arial';
  ctx.textBaseline = 'middle';
  ctx.fillText('POORVIKA', lx + 18, ly + 29);
  ctx.font = '16px Arial';
  ctx.fillText('Logistics', lx + lw - 110, ly + 29);

  // Product info
  ctx.fillStyle = '#111';
  ctx.font = 'bold 26px Arial';
  ctx.fillText(product.brand, lx + 18, ly + 92);
  ctx.font = '22px Arial';
  ctx.fillStyle = '#333';
  const name = product.name.length > 24 ? product.name.slice(0, 23) + '…' : product.name;
  ctx.fillText(name, lx + 18, ly + 124);
  ctx.font = '18px monospace';
  ctx.fillStyle = '#555';
  ctx.fillText('SKU: ' + pid.toUpperCase() + '-IN', lx + 18, ly + 154);
  ctx.fillStyle = '#777';
  ctx.font = '14px Arial';
  ctx.fillText(product.category.toUpperCase() + ' DIVISION', lx + 18, ly + 178);

  // Barcode
  drawBarcode(ctx, lx + 18, ly + 196, lw - 36, 26);

  // Handling stamps
  if (product.fragile) {
    ctx.strokeStyle = '#b3001b';
    ctx.lineWidth = 4;
    ctx.strokeRect(40, 330, 200, 70);
    ctx.fillStyle = '#b3001b';
    ctx.font = 'bold 34px Arial';
    ctx.fillText('FRAGILE', 60, 366);
  }
  // This way up arrows
  ctx.fillStyle = '#222';
  ctx.font = 'bold 22px Arial';
  ctx.fillText('↑↑ THIS WAY UP', W - 250, 360);
  ctx.font = '16px Arial';
  ctx.fillStyle = '#444';
  ctx.fillText('Made in India', W - 250, 392);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(pid, tex);
  return tex;
}
