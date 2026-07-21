// Read-only 3D preview of the 2D layout — Amazon-warehouse style.
// Clickable racks, products on category-coloured trays, zone banners, info labels.
import React, { useMemo, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, Grid, Html, Edges } from '@react-three/drei';
import { ZONE_TYPES, PATH_KINDS, RACK_TYPES } from './config.js';
import { LEVEL_HEIGHT as LEVEL_H, shelfCapacity, bayFreeSpace, bayRemainderFit, palletLots, rackStored, rackCategories } from './binPacking.js';
import { buildAddressBook, rackCodeOf, binCodeOf } from './addressing.js';
import { SAMPLE_INVENTORY, colorFor } from './inventory.js';
import LevelBinCard, { PalletEditor } from './LevelBinCard.jsx';

const round2 = (v) => Math.round(v * 100) / 100;

// r3f sizes its canvas with ResizeObserver; in some environments (frozen debug
// tabs, odd zoom states) RO never fires and the canvas sticks at 300x150.
// This guard measures the wrapper directly and fixes the size when they differ.
function SizeGuard() {
  const gl = useThree((s) => s.gl);
  const setSize = useThree((s) => s.setSize);
  React.useEffect(() => {
    const el = gl.domElement.parentElement;
    if (!el) return undefined;
    const apply = () => {
      const r = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      // compare the DRAWING BUFFER (canvas.width/height) — CSS can stretch the
      // element while the buffer is still the 300x150 default
      if (r.width > 4 && r.height > 4 &&
          (Math.abs(gl.domElement.width - r.width * dpr) > 4 || Math.abs(gl.domElement.height - r.height * dpr) > 4)) {
        setSize(r.width, r.height);
      }
    };
    apply();
    const t = setInterval(apply, 700);
    window.addEventListener('resize', apply);
    return () => { clearInterval(t); window.removeEventListener('resize', apply); };
  }, [gl, setSize]);
  return null;
}

const CARTON = '#b5772f';        // brown product carton (tray shows the category colour)

// Decorative meshes must NOT catch pointer rays — otherwise glows/shells sit in
// front of the pallets and swallow clicks (the "can't pick the next pallet" bug).
const NO_RAY = () => null;

// Material props for "maybe dimmed" meshes. Only ACTUALLY transparent meshes may
// enter three.js' transparency-sorting pass — flagging opaque meshes as transparent
// makes shelves/cartons draw in the wrong order and vanish while orbiting.
const fade = (op) => (op >= 1
  ? { transparent: false, opacity: 1 }
  : { transparent: true, opacity: op, depthWrite: false });

const clampN = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const zoneOf = (r, zones) => zones.find((z) => Math.abs(r.x - z.x) <= z.w / 2 && Math.abs(r.y - z.y) <= z.h / 2) || null;

// A category-coloured tray + brown cartons for one column (bay) on a shelf.
function BayLoad({ lvl, count, bayW, depth, shelfTop, dimmed }) {
  const cat = lvl.color || '#7f8ea3';
  const op = dimmed ? 0.25 : 1;
  const trayW = bayW * 0.9, trayD = depth * 0.9, gap = 0.04;
  const trayY = shelfTop + 0.03;
  // carton size: driven by product dims but kept clearly visible
  const cw = clampN(lvl.x || 0.3, 0.16, trayW * 0.45);
  const cd = clampN(lvl.y || 0.3, 0.16, trayD * 0.45);
  const ch = clampN(lvl.z || 0.3, 0.22, LEVEL_H * 0.7);
  const cols = Math.max(1, Math.floor(trayW / (cw + gap)));
  const rows = Math.max(1, Math.floor(trayD / (cd + gap)));
  const n = clampN(count, 1, cols * rows);
  const cartons = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    const px = -trayW / 2 + (c + 0.5) * (trayW / cols);
    const pz = -trayD / 2 + (r + 0.5) * (trayD / rows);
    cartons.push(
      <mesh key={i} position={[px, trayY + 0.06 + ch / 2, pz]} castShadow>
        <boxGeometry args={[cw, ch, cd]} />
        <meshStandardMaterial color={CARTON} roughness={0.9} {...fade(op)} />
      </mesh>
    );
  }
  return (
    <group>
      <mesh position={[0, trayY, 0]}>
        <boxGeometry args={[trayW, 0.06, trayD]} />
        <meshStandardMaterial color={cat} roughness={0.5} metalness={0.15} {...fade(op)} />
      </mesh>
      {cartons}
    </group>
  );
}

// One hand-mixed pallet: several products side by side, front-to-back lots,
// each lot on a strip of its own category colour so the mix is readable.
// Hovering a lot's cartons reports THAT product only (onHoverLot).
function MixedBayLoad({ lots, bayW, depth, shelfTop, dimmed, onHoverLot }) {
  const op = dimmed ? 0.25 : 1;
  const trayW = bayW * 0.9, trayD = depth * 0.9;
  const trayY = shelfTop + 0.03;
  const groups = [];
  let dOff = 0;
  lots.forEach((lot, li) => {
    if (!lot || !lot.count) return;
    const cw = clampN(lot.x || 0.3, 0.1, trayW);
    const cd = clampN(lot.y || 0.3, 0.1, trayD);
    const ch = clampN(lot.z || 0.3, 0.12, LEVEL_H * 0.85);
    const cols = Math.max(1, Math.floor(trayW / cw));
    const rows = Math.max(1, Math.ceil(lot.count / cols));
    const stripD = Math.min(rows * cd, Math.max(0.05, trayD - dOff));
    const nodes = [
      <mesh key={`t${li}`} position={[0, trayY, -trayD / 2 + dOff + stripD / 2]}>
        <boxGeometry args={[trayW, 0.06, stripD]} />
        <meshStandardMaterial color={lot.color || '#7f8ea3'} roughness={0.5} metalness={0.15} {...fade(op)} />
      </mesh>,
    ];
    for (let i = 0; i < lot.count; i++) {
      const c = i % cols, r = Math.floor(i / cols);
      const px = -trayW / 2 + (c + 0.5) * cw + Math.max(0, (trayW - cols * cw) / 2);
      const pz = Math.min(-trayD / 2 + dOff + (r + 0.5) * cd, trayD / 2 - cd / 2);
      nodes.push(
        <mesh key={`${li}-${i}`} position={[px, trayY + 0.06 + ch / 2, pz]} castShadow>
          <boxGeometry args={[cw * 0.92, ch, cd * 0.92]} />
          <meshStandardMaterial color={lot.color || CARTON} roughness={0.85} {...fade(op)} />
        </mesh>
      );
    }
    groups.push(
      <group key={`lot${li}`}
        onPointerOver={onHoverLot ? (e) => { e.stopPropagation(); onHoverLot(lot); } : undefined}
        onPointerOut={onHoverLot ? () => onHoverLot(null) : undefined}>
        {nodes}
      </group>
    );
    dOff += rows * cd;
  });
  return <group>{groups}</group>;
}

function Level({ lvl, bays, bayW, depth, shelfTop, dimmed, onBayClick, onBayHover, onBayDouble }) {
  if (!lvl) return null;
  const claimed = lvl.bays || {};
  const bayNodes = [];
  const at = (c) => -(bays * bayW) / 2 + bayW * (c + 0.5);
  const click = (c) => (onBayClick ? (e) => { e.stopPropagation(); onBayClick(c); } : undefined);
  const dbl = (c) => (onBayDouble ? (e) => { e.stopPropagation(); onBayDouble(c); } : undefined);

  // background single-SKU stock spreads over the UNCLAIMED bays only
  if (lvl.item && lvl.count) {
    const unclaimed = [];
    for (let c = 0; c < bays; c++) if (claimed[c] == null) unclaimed.push(c);
    const per = Math.ceil(lvl.count / Math.max(1, unclaimed.length));
    let remaining = lvl.count;
    for (const c of unclaimed) {
      const inBay = Math.min(remaining, per); remaining -= inBay;
      if (inBay <= 0) continue;
      const single = { item: lvl.item, sku: lvl.sku, category: lvl.category, color: lvl.color, count: inBay, x: lvl.x, y: lvl.y, z: lvl.z };
      bayNodes.push(
        <group key={c} position={[at(c), 0, 0]} onClick={click(c)} onDoubleClick={dbl(c)}
          onPointerOver={onBayHover ? (e) => { e.stopPropagation(); onBayHover(c, single); } : undefined}
          onPointerOut={onBayHover ? () => onBayHover(c, null) : undefined}>
          <BayLoad lvl={lvl} count={inBay} bayW={bayW} depth={depth} shelfTop={shelfTop} dimmed={dimmed} />
        </group>
      );
    }
  }
  // hand-mixed pallets: each lot reports its own product on hover
  for (const [cs, lots] of Object.entries(claimed)) {
    const c = +cs;
    if (c >= bays || !lots || !lots.length) continue;
    bayNodes.push(
      <group key={`m${c}`} position={[at(c), 0, 0]} onClick={click(c)} onDoubleClick={dbl(c)}>
        <MixedBayLoad lots={lots} bayW={bayW} depth={depth} shelfTop={shelfTop} dimmed={dimmed}
          onHoverLot={onBayHover ? (lot) => onBayHover(c, lot) : null} />
      </group>
    );
  }
  return bayNodes.length ? <group>{bayNodes}</group> : null;
}

function Rack({ el, cx, cz, zone, code, book, selected, dimmed, onSelect, selCell, onSelectCell, onFocusCell }) {
  const [hoverBay, setHoverBay] = useState(null);   // { level, bay, lot } under the cursor
  const cats = rackCategories(el);
  const w = el.bays * el.bayW, d = el.depth, levels = el.levelCount || 3, h = levels * LEVEL_H;
  const x = el.x - cx, z = el.y - cz;
  const zc = zone ? (ZONE_TYPES[zone.ztype] || '#4f8cff') : '#5b6b82';
  const stored = rackStored(el);
  const rtype = el.rtype || 'Longspan Shelving';
  const spec = RACK_TYPES[rtype] || RACK_TYPES['Longspan Shelving'];
  const frame = selected ? '#ffb020' : spec.frame;
  const postW = rtype === 'Type 1 Heavy Duty Shelving' ? 0.1 : 0.05;
  const cantilever = rtype === 'Cantilever Arm Racking';
  const mobile = rtype === 'Mobile Shelving Trolley';
  const flowTilt = rtype === 'Carton Flow Racks' ? -0.055 : 0;
  const longBox = rtype === 'Long Box Storage Racking';
  const op = dimmed ? 0.25 : 1;

  return (
    <group position={[x, 0, z]} rotation={[0, el.rot ? -Math.PI / 2 : 0, 0]} onClick={(e) => { e.stopPropagation(); onSelect(el.id); }} onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; }} onPointerOut={() => { document.body.style.cursor = 'default'; }}>
      {Array.from({ length: levels }).map((_, i) => {
        const shelfY = LEVEL_H * i;
        return (
          <group key={i}>
            <mesh position={[0, shelfY + 0.06, 0]} rotation={flowTilt ? [flowTilt, 0, 0] : undefined}>
              <boxGeometry args={[w, 0.08, d]} />
              <meshStandardMaterial color={flowTilt ? '#7a8aa0' : '#9a7b46'} {...fade(op)} />
            </mesh>
            {/* cantilever arms: horizontal arms carrying each shelf from the back spine */}
            {cantilever && Array.from({ length: el.bays + 1 }).map((_, ai) => (
              <mesh key={`arm${ai}`} position={[-w / 2 + ai * el.bayW, shelfY - 0.01, 0]}>
                <boxGeometry args={[0.06, 0.06, d]} />
                <meshStandardMaterial color={frame} {...fade(op)} />
              </mesh>
            ))}
            <Level lvl={el.levels?.[i]} bays={el.bays} bayW={el.bayW} depth={d} shelfTop={shelfY + 0.1} dimmed={dimmed}
              onBayClick={onSelectCell ? (b) => { onSelect(el.id); onSelectCell({ rackId: el.id, level: i, bay: b }); } : null}
              onBayDouble={onFocusCell ? (b) => onFocusCell({ rackId: el.id, level: i, bay: b }) : null}
              onBayHover={onSelectCell ? (b, lot) => {
                if (lot) { setHoverBay({ level: i, bay: b, lot }); document.body.style.cursor = 'pointer'; }
                else { setHoverBay(null); document.body.style.cursor = 'default'; }
              } : null} />
            {/* per-bay pallet pickers: full-height hit boxes + hover card + selection highlight */}
            {onSelectCell && Array.from({ length: el.bays }).map((_, b) => {
              const px = -w / 2 + el.bayW * (b + 0.5);
              const isSel = selCell && selCell.rackId === el.id && selCell.level === i && selCell.bay === b;
              const isHover = hoverBay && hoverBay.level === i && hoverBay.bay === b;
              const { lots } = isHover ? palletLots(el.levels?.[i], el.bays, b) : { lots: null };
              const free = isHover ? bayFreeSpace(el.bayW, d, lots) : null;
              return (
                <group key={`bay${b}`} position={[px, 0, 0]}>
                  {/* thin pallet plate: catches clicks/hover on the tray & empty pallets,
                      while cartons above it report their own product on hover */}
                  <mesh position={[0, shelfY + 0.15, 0]}
                    onClick={(e) => { e.stopPropagation(); onSelect(el.id); onSelectCell({ rackId: el.id, level: i, bay: b }); }}
                    onDoubleClick={onFocusCell ? (e) => { e.stopPropagation(); onFocusCell({ rackId: el.id, level: i, bay: b }); } : undefined}
                    onPointerOver={(e) => { e.stopPropagation(); setHoverBay({ level: i, bay: b, lot: null }); document.body.style.cursor = 'pointer'; }}
                    onPointerOut={() => { setHoverBay((hb) => (hb && hb.level === i && hb.bay === b && !hb.lot ? null : hb)); document.body.style.cursor = 'default'; }}>
                    <boxGeometry args={[el.bayW * 0.94, 0.12, d * 0.94]} />
                    <meshBasicMaterial transparent opacity={0} depthWrite={false} />
                  </mesh>
                  {(isSel || isHover) && (
                    <mesh position={[0, shelfY + LEVEL_H / 2 + 0.06, 0]} renderOrder={11} raycast={NO_RAY}>
                      <boxGeometry args={[el.bayW * 0.98, LEVEL_H * 0.92, d * 1.04]} />
                      <meshStandardMaterial color={isSel ? '#8fd3ff' : '#ffffff'} transparent opacity={isSel ? 0.18 : 0.08} depthWrite={false} />
                    </mesh>
                  )}
                  {/* hover card: hovering a carton shows ONLY that product; the tray shows a one-line summary */}
                  {isHover && (
                    <Html position={[0, shelfY + LEVEL_H + 0.25, 0]} center distanceFactor={10} zIndexRange={[40, 30]} style={{ pointerEvents: 'none' }}>
                      <div className="palletTip">
                        <div className="ptCode">{book ? binCodeOf(book, el, i, b) : `L${i + 1}·B${b + 1}`}</div>
                        <div className="ptSub">{el.name} · Level {i + 1} · Bay {b + 1}</div>
                        {hoverBay.lot ? (
                          <>
                            <div className="ptRow big">
                              <i style={{ background: hoverBay.lot.color || '#7f8ea3' }} />
                              <span>{hoverBay.lot.item}</span><b>×{hoverBay.lot.count}</b>
                            </div>
                            <div className="ptDims">{hoverBay.lot.category || ''} · box {hoverBay.lot.x}×{hoverBay.lot.y}×{hoverBay.lot.z} m</div>
                            {lots && lots.length > 1 && <div className="ptMore">+{lots.length - 1} more product{lots.length > 2 ? 's' : ''} on this pallet</div>}
                          </>
                        ) : (
                          lots && lots.length
                            ? <div className="ptEmpty">{lots.length} product{lots.length > 1 ? 's' : ''} · {lots.reduce((s, l) => s + l.count, 0)} boxes — point at a carton</div>
                            : <div className="ptEmpty">Empty pallet</div>
                        )}
                        {free && <div className="ptFree">{free.freeD > 0.01 ? `Free: ${Math.round(free.W * 100) / 100} × ${Math.round(free.freeD * 100) / 100} m` : 'Pallet full'} · click to inspect</div>}
                      </div>
                    </Html>
                  )}
                </group>
              );
            })}
          </group>
        );
      })}
      {Array.from({ length: el.bays + 1 }).map((_, i) => {
        const px = -w / 2 + i * el.bayW;
        return [
          // cantilever racks have NO front posts — arms reach out from the back spine
          !cantilever && <mesh key={`uf${i}`} position={[px, h / 2, d / 2]}><boxGeometry args={[postW, h, postW]} /><meshStandardMaterial color={frame} {...fade(op)} /></mesh>,
          <mesh key={`ub${i}`} position={[px, h / 2, -d / 2]}><boxGeometry args={[cantilever ? 0.12 : postW, h, cantilever ? 0.12 : postW]} /><meshStandardMaterial color={frame} {...fade(op)} /></mesh>,
          // long-box racking: full-height divider panel at each bay boundary
          longBox && i > 0 && i < el.bays && (
            <mesh key={`dv${i}`} position={[px, h / 2, 0]}>
              <boxGeometry args={[0.03, h * 0.96, d * 0.88]} />
              <meshStandardMaterial color={frame} transparent opacity={0.35 * op} depthWrite={false} />
            </mesh>
          ),
        ];
      })}
      {/* mobile shelving trolley: wheels under the frame */}
      {mobile && [[-w / 2 + 0.15, d / 2 - 0.1], [w / 2 - 0.15, d / 2 - 0.1], [-w / 2 + 0.15, -d / 2 + 0.1], [w / 2 - 0.15, -d / 2 + 0.1]].map(([wx, wz], wi) => (
        <mesh key={`wh${wi}`} position={[wx, 0.07, wz]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.07, 0.07, 0.06, 14]} />
          <meshStandardMaterial color="#1f2733" {...fade(op)} />
        </mesh>
      ))}
      {selected && (
        <mesh position={[0, h / 2, 0]} renderOrder={10} raycast={NO_RAY}>
          <boxGeometry args={[w + 0.2, h + 0.2, d + 0.2]} />
          {/* glow shell: never writes depth and never catches clicks */}
          <meshStandardMaterial color="#ffb020" transparent opacity={0.08} depthWrite={false} />
        </mesh>
      )}
      {/* zone banner + rack name on top */}
      <Html position={[0, h + 0.55, 0]} center distanceFactor={16} zIndexRange={[20, 0]}>
        <div className={`rackBanner ${selected ? 'sel' : ''} ${dimmed ? 'dim' : ''}`}>
          <span className="rbZone" style={{ background: zc }}>{code || (zone ? (zone.name || zone.ztype) : 'No zone')}</span>
          <span className="rbName">{el.name}</span>
          {cats.length > 0 && (
            <span className="rbCat" style={{ background: colorFor(cats[0].category) }}
              title={cats.map((c) => `${c.category}: ${c.count}`).join(' · ')}>
              {cats[0].category}{cats.length > 1 ? ` +${cats.length - 1}` : ''}
            </span>
          )}
          <span className="rbCount">{stored} boxes</span>
        </div>
      </Html>
    </group>
  );
}

// ---- pallet isolate view: ONLY the double-clicked pallet, in its own room ----
function PalletFocus({ el, cell, book, onChange, onClose }) {
  const [tipLot, setTipLot] = useState(null);   // product under the cursor
  const lvl = el.levels?.[cell.level];
  const { lots } = palletLots(lvl, el.bays || 1, cell.bay);
  const code = book ? binCodeOf(book, el, cell.level, cell.bay) : `L${cell.level + 1}·B${cell.bay + 1}`;
  const W = el.bayW, D = el.depth;
  const cam = Math.max(W, D) * 1.9 + 0.6;
  return (
    <div className="palletFocus">
      <div className="pfBar">
        <span className="pfCode">🎯 {code}</span>
        <span className="v3dTag">Slotting Simulator</span>
        <span className="pfSub">{el.name} · Level {cell.level + 1} · Bay {cell.bay + 1} · one pallet only</span>
        <span className="pfHint">drag to orbit · scroll to zoom</span>
        <button className="v3dClose" onClick={onClose}>✕ Back</button>
      </div>
      <div className="pfBody">
        <Canvas shadows camera={{ position: [cam, cam * 0.75, cam], fov: 40 }}
          style={{ flex: 1, minWidth: 0, height: '100%' }} resize={{ scroll: false, debounce: 0 }}>
          <SizeGuard />
          <color attach="background" args={['#10141c']} />
          <ambientLight intensity={0.8} />
          <directionalLight position={[4, 6, 5]} intensity={1.2} castShadow />
          <hemisphereLight args={['#dfe8f5', '#232a35', 0.5]} />
          {/* pedestal shelf board */}
          <mesh position={[0, -0.07, 0]} receiveShadow raycast={NO_RAY}>
            <boxGeometry args={[W * 1.02, 0.1, D * 1.02]} />
            <meshStandardMaterial color="#9a7b46" />
          </mesh>
          <mesh position={[0, -0.4, 0]} raycast={NO_RAY}>
            <boxGeometry args={[W * 0.35, 0.56, D * 0.35]} />
            <meshStandardMaterial color="#2a3240" />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.68, 0]} receiveShadow raycast={NO_RAY}>
            <circleGeometry args={[Math.max(W, D) * 2.2, 48]} />
            <meshStandardMaterial color="#1a212c" />
          </mesh>
          {/* the bin envelope (usable space outline) */}
          <mesh position={[0, LEVEL_H / 2, 0]} raycast={NO_RAY}>
            <boxGeometry args={[W, LEVEL_H, D]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            <Edges color="#3f5a7d" />
          </mesh>
          {/* the pallet's stock — hovering a carton reports its product */}
          {lots.length > 0 && <MixedBayLoad lots={lots} bayW={W} depth={D} shelfTop={-0.02} dimmed={false}
            onHoverLot={(lot) => { setTipLot(lot); document.body.style.cursor = lot ? 'pointer' : 'default'; }} />}
          <OrbitControls makeDefault target={[0, LEVEL_H / 2 - 0.2, 0]} maxPolarAngle={Math.PI / 2.02} />
        </Canvas>
        {tipLot && (
          <div className="pfTip">
            <i style={{ background: tipLot.color || '#7f8ea3' }} />
            <div className="pfTipBody">
              <div className="pfTipName">{tipLot.item} <b>×{tipLot.count}</b></div>
              <div className="pfTipSub">{tipLot.category || ''} · box {tipLot.x} × {tipLot.y} × {tipLot.z} m</div>
            </div>
          </div>
        )}
        <div className="pfPanel">
          <PalletEditor sel={el} lv={cell.level} b={cell.bay} code={code}
            onChange={onChange} onClose={onClose} />
        </div>
      </div>
    </div>
  );
}

function Scene({ bld, elements, selId, setSel, center, book, selCell, onSelectCell, onFocusCell }) {
  const cx = center ? center.x : bld.W / 2, cz = center ? center.y : bld.L / 2;
  const zones = elements.filter((e) => e.type === 'zone');
  const paths = elements.filter((e) => e.type === 'walk' || e.type === 'car');
  const racks = elements.filter((e) => e.type === 'rack');
  const doors = elements.filter((e) => e.type === 'door');
  const minis = elements.filter((e) => e.type === 'mini');

  return (
    <>
      <ambientLight intensity={0.75} />
      <directionalLight position={[bld.W, 40, bld.L]} intensity={1.05} castShadow />
      <directionalLight position={[-bld.W, 30, -bld.L]} intensity={0.35} />
      <hemisphereLight args={['#dfe8f5', '#2a3240', 0.55]} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow raycast={NO_RAY}><planeGeometry args={[bld.W, bld.L]} /><meshStandardMaterial color="#e7ecf3" /></mesh>
      <Grid args={[bld.W, bld.L]} cellSize={2} cellColor="#c2ccda" sectionSize={10} sectionColor="#9fb0c3" position={[0, 0.01, 0]} fadeDistance={220} raycast={NO_RAY} />

      {zones.map((zn) => (
        <mesh key={zn.id} rotation={[-Math.PI / 2, 0, 0]} position={[zn.x - cx, 0.02, zn.y - cz]} raycast={NO_RAY}>
          <planeGeometry args={[zn.w, zn.h]} /><meshStandardMaterial color={ZONE_TYPES[zn.ztype] || '#4f8cff'} transparent opacity={0.2} depthWrite={false} />
        </mesh>
      ))}
      {paths.map((p) => (
        <mesh key={p.id} rotation={[-Math.PI / 2, 0, 0]} position={[p.x - cx, 0.03, p.y - cz]} raycast={NO_RAY}>
          <planeGeometry args={[p.w, p.h]} /><meshStandardMaterial color={PATH_KINDS[p.type].color} transparent opacity={0.5} depthWrite={false} />
        </mesh>
      ))}
      {doors.map((dr) => {
        // draw a real entrance: two posts + header + dark opening + floor stripe
        const along = dr.w >= dr.h;                 // true → door runs along X (N/S wall)
        const len = Math.max(dr.w, dr.h), H = 2.6, T = 0.22;
        return (
          <group key={dr.id} position={[dr.x - cx, 0, dr.y - cz]} rotation={[0, along ? 0 : Math.PI / 2, 0]}>
            <mesh position={[0, H / 2, 0]}><boxGeometry args={[len, H, 0.1]} /><meshStandardMaterial color="#232a35" /></mesh>
            <mesh position={[-len / 2 - T / 2, H / 2, 0]}><boxGeometry args={[T, H, T + 0.15]} /><meshStandardMaterial color="#f2c200" /></mesh>
            <mesh position={[len / 2 + T / 2, H / 2, 0]}><boxGeometry args={[T, H, T + 0.15]} /><meshStandardMaterial color="#f2c200" /></mesh>
            <mesh position={[0, H + T / 2, 0]}><boxGeometry args={[len + T * 2, T, T + 0.15]} /><meshStandardMaterial color="#f2c200" /></mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.035, 0]}>
              <planeGeometry args={[len, 1.1]} /><meshStandardMaterial color="#f2c200" transparent opacity={0.5} depthWrite={false} />
            </mesh>
          </group>
        );
      })}
      {racks.map((r) => <Rack key={r.id} el={r} cx={cx} cz={cz} zone={zoneOf(r, zones)} code={rackCodeOf(book, r)} book={book} selected={r.id === selId} dimmed={selId != null && r.id !== selId} onSelect={setSel} selCell={selCell} onSelectCell={onSelectCell} onFocusCell={onFocusCell} />)}

      {/* mini warehouses: translucent building shells with a roof, racks stay visible inside */}
      {minis.map((m) => {
        const H = 5.2, T = 0.15;
        return (
          <group key={m.id} position={[m.x - cx, 0, m.y - cz]}>
            {[[0, -m.h / 2], [0, m.h / 2]].map(([dx, dz], i) => (
              <mesh key={`wz${i}`} position={[dx, H / 2, dz]} raycast={NO_RAY}>
                <boxGeometry args={[m.w, H, T]} />
                <meshStandardMaterial color="#8fb6ff" transparent opacity={0.1} depthWrite={false} />
              </mesh>
            ))}
            {[[-m.w / 2, 0], [m.w / 2, 0]].map(([dx, dz], i) => (
              <mesh key={`wx${i}`} position={[dx, H / 2, dz]} raycast={NO_RAY}>
                <boxGeometry args={[T, H, m.h]} />
                <meshStandardMaterial color="#8fb6ff" transparent opacity={0.1} depthWrite={false} />
              </mesh>
            ))}
            <mesh position={[0, H + 0.06, 0]} raycast={NO_RAY}>
              <boxGeometry args={[m.w + 0.4, 0.12, m.h + 0.4]} />
              <meshStandardMaterial color="#5b7db1" transparent opacity={0.28} depthWrite={false} />
            </mesh>
            <Html position={[0, H + 0.9, 0]} center distanceFactor={22} zIndexRange={[10, 0]}>
              <div className="rackBanner"><span className="rbZone" style={{ background: '#5b7db1' }}>{book ? (book.miniCode.get(m.id) || 'MW') : 'MW'}</span><span className="rbName">{m.name || 'Mini WH'}</span></div>
            </Html>
          </group>
        );
      })}
    </>
  );
}

// ---- one selected pallet (bay × level): existing stock, free space, what still fits ----
function PalletCard({ el, cell, book, onClose }) {
  const bays = el.bays || 1;
  const lvl = el.levels?.[cell.level] || null;
  const { lots } = palletLots(lvl, bays, cell.bay);
  const { freeD, usedD, W, D } = bayFreeSpace(el.bayW, el.depth, lots);
  const pct = D > 0 ? Math.round((usedD / D) * 100) : 0;
  const code = binCodeOf(book, el, cell.level, cell.bay);
  return (
    <div className="palletCard">
      <div className="pcHead">
        <div>
          <div className="pcCode">🎯 {code}</div>
          <div className="pcSub">Level {cell.level + 1} · Bay {cell.bay + 1} · pallet {round2(W)} × {round2(D)} m · {LEVEL_H} m high</div>
        </div>
        <button className="rdClose" onClick={onClose} title="Close pallet view">✕</button>
      </div>
      {lots.length
        ? lots.map((l, i) => <div key={i} className="pcRow">On it: <b>{l.item}</b> ×{l.count}</div>)
        : <div className="pcRow">This pallet is <b>empty</b> — whole {round2(W)} × {round2(D)} m floor is free</div>}
      <div className={`pcRow free ${freeD <= 0 ? 'full' : ''}`}>
        {freeD > 0 ? <>Free strip left: <b>{round2(W)} × {round2(freeD)} m</b> ({pct}% used)</> : <>No free space on this pallet</>}
      </div>
      <div className="pcTitle">Prediction — what can still go on this pallet:</div>
      <div className="leFitList">
        {SAMPLE_INVENTORY.map((p) => {
          const n = bayRemainderFit(el.bayW, el.depth, lots, p.box);
          const reason = p.box.z > LEVEL_H ? 'too tall' : (freeD <= 0 ? 'pallet full' : 'no space');
          return (
            <div key={p.sku} className={`leFitChip ${n ? '' : 'no'}`}
              title={`${p.name}: box ${p.box.x} × ${p.box.y} × ${p.box.z} m`}>
              <i style={{ background: colorFor(p.category) }} />
              <span className="fcName">{p.name}</span>
              {n ? <b>+{n}</b> : <b className="fcNo">{reason}</b>}
            </div>
          );
        })}
      </div>
      <div className="leMixHint">
        To PLACE products on this pallet, use the level cards below (or the 2D sidebar):
        pick the pallet (B{cell.bay + 1}) and tap ➕ on a product.
      </div>
    </div>
  );
}

function DetailPanel({ el, zone, editable, onPatch, patchEl, onClose, cell, book, onCloseCell }) {
  const f = { w: el.bays * el.bayW, d: el.depth, h: (el.levelCount || 3) * LEVEL_H };
  const lvls = el.levels ? Object.entries(el.levels).filter(([, l]) => l && l.item) : [];
  const stored = rackStored(el);
  const cap = el.bays * el.levelCount;
  const util = cap ? Math.min(100, Math.round((stored / cap) * 100 / 4)) : 0; // cap ~4 boxes/cell
  return (
    <div className="rackDetail">
      <div className="rdHead">
        <div>
          <div className="rdName">{el.name}</div>
          <div className="rdZone">{zone ? (zone.name || zone.ztype) : 'Unzoned'} · {el.bays} cols × {el.levelCount} levels · {el.rtype || 'Longspan Shelving'}</div>
        </div>
        <button className="rdClose" onClick={onClose}>✕</button>
      </div>
      <div className="rdStats">
        <div><b>{f.w.toFixed(1)}×{f.d.toFixed(1)}×{f.h.toFixed(1)}</b><span>W×D×H m</span></div>
        <div><b>{stored}</b><span>Boxes</span></div>
        <div><b>{lvls.length}</b><span>SKUs</span></div>
        <div><b>{util}%</b><span>Utilised</span></div>
      </div>
      <div className="rdLevels">
        {cell && book && (patchEl
          ? <PalletEditor sel={el} lv={cell.level} b={cell.bay}
              code={binCodeOf(book, el, cell.level, cell.bay)}
              onChange={(p) => patchEl(el.id, p)} onClose={onCloseCell} />
          : <PalletCard el={el} cell={cell} book={book} onClose={onCloseCell} />)}
        {editable ? (
          Array.from({ length: el.levelCount }).map((_, lv) => (
            <LevelBinCard key={lv} sel={el} lv={lv} onChange={onPatch}
              codeFor={book ? (l, b) => binCodeOf(book, el, l, b) : null} />
          ))
        ) : (
          <>
            {lvls.length === 0 && <div className="rdEmpty">No stock yet — run Sync Inventory.</div>}
            {lvls.sort((a, b) => a[0] - b[0]).map(([k, l]) => {
              const shelfCap = shelfCapacity(el.bayW, el.depth, l.x, l.y, l.z) * (el.bays || 1);
              return (
                <div className="rdLevel" key={k}>
                  <span className="rdDot" style={{ background: l.color || '#7f8ea3' }} />
                  <div className="rdLvlInfo">
                    <div className="rdLvlTop"><b>L{+k + 1} · {l.item}</b><span>×{l.count}</span></div>
                    <div className="rdLvlSub">{l.sku ? `${l.sku} · ` : ''}{l.category || ''} · box {l.x}×{l.y}×{l.z} m</div>
                    <div className={`rdLvlFit ${l.count > shelfCap ? 'over' : ''}`}>
                      {shelfCap > 0 ? `Fits ${shelfCap} on this level${l.count > shelfCap ? ' · over capacity' : ''}` : 'Too large for this shelf'}
                    </div>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}

export default function View3D({ bld, elements, title, editable = false, initialSelId = null, center = null, focusSize = null, onPatch, onPatchEl = null, onClose, addressElements = null }) {
  const dist = useMemo(() => focusSize ?? Math.max(bld.W, bld.L) * 0.9, [bld, focusSize]);
  const [selId, setSel] = useState(initialSelId);
  const [selCell, setSelCell] = useState(null);     // { rackId, level, bay } — one pallet selected
  const [focusCell, setFocusCell] = useState(null); // double-clicked pallet → isolate view
  // codes must match the whole warehouse even when only one rack is rendered (rack focus)
  const book = useMemo(() => buildAddressBook(addressElements || elements), [addressElements, elements]);
  const selEl = elements.find((e) => e.id === selId && e.type === 'rack');
  const zones = elements.filter((e) => e.type === 'zone');
  const selZone = selEl ? zoneOf(selEl, zones) : null;

  return (
    <div className="view3d">
      <div className="view3dBar">
        <span className="v3dTitle">{title ? `3D · ${title}` : '3D Warehouse'} <span className="v3dTag">{editable ? 'Slotting Simulator' : 'view only'}</span></span>
        <span className="v3dHint">{editable ? 'click a pallet to inspect & place products · drag to orbit · scroll to zoom' : 'hover a pallet for details · click it to inspect & place products · drag to orbit'}</span>
        <button className="v3dClose" onClick={onClose}>✕ Close 3D</button>
      </div>
      <Canvas shadows camera={{ position: [dist, dist * 0.85, dist], fov: 45 }}
        style={{ width: '100%', height: '100%' }} resize={{ scroll: false, debounce: 0 }}
        onPointerMissed={() => { setSelCell(null); if (!editable) setSel(null); }}>
        <SizeGuard />
        <color attach="background" args={['#0d1017']} />
        <Scene bld={bld} elements={elements} selId={selId} setSel={setSel} center={center} book={book} selCell={selCell} onSelectCell={setSelCell} onFocusCell={setFocusCell} />
        <OrbitControls makeDefault target={[0, 1, 0]} maxPolarAngle={Math.PI / 2.05} />
      </Canvas>
      {selEl && <DetailPanel el={selEl} zone={selZone} editable={editable} onPatch={onPatch}
        patchEl={onPatchEl || (onPatch ? (_id, p) => onPatch(p) : null)}
        onClose={() => { setSel(null); setSelCell(null); }}
        cell={selCell && selCell.rackId === selEl.id ? selCell : null} book={book}
        onCloseCell={() => setSelCell(null)} />}
      {focusCell && (() => {
        const fr = elements.find((e) => e.id === focusCell.rackId && e.type === 'rack');
        if (!fr) return null;
        const patchFn = onPatchEl || (onPatch ? (_id, p) => onPatch(p) : null);
        return (
          <PalletFocus el={fr} cell={focusCell} book={book}
            onChange={patchFn ? (p) => patchFn(fr.id, p) : () => {}}
            onClose={() => setFocusCell(null)} />
        );
      })()}
    </div>
  );
}
