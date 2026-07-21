import { useState } from 'react';
import { Edges, Html } from '@react-three/drei';
import { PRODUCT_MAP } from '../data/inventory.js';

const POST = 0.12;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function utilColor(pct) {
  if (pct >= 100) return '#ff3b3b';
  if (pct >= 85) return '#ff7a45';
  if (pct >= 60) return '#f5c542';
  return '#3fb950';
}

// One shelf level: beams + deck + pallet + a grid of category-coloured cartons.
function Level({ level, bayW, bayD }) {
  const halfD = bayD / 2 - POST / 2;
  const beamY = level.y + 0.06;
  const out = [
    <mesh key="bf" position={[0, beamY, halfD]} castShadow><boxGeometry args={[bayW, 0.12, 0.1]} /><meshStandardMaterial color="#f2a900" roughness={0.5} metalness={0.35} /></mesh>,
    <mesh key="bb" position={[0, beamY, -halfD]} castShadow><boxGeometry args={[bayW, 0.12, 0.1]} /><meshStandardMaterial color="#f2a900" roughness={0.5} metalness={0.35} /></mesh>,
    <mesh key="deck" position={[0, level.y + 0.13, 0]} receiveShadow><boxGeometry args={[bayW - 0.08, 0.04, bayD - 0.08]} /><meshStandardMaterial color="#5b6675" roughness={0.85} /></mesh>,
  ];

  if (!level.empty) {
    const p = PRODUCT_MAP[level.pid];
    out.push(
      <mesh key="pal" position={[0, level.y + 0.22, 0]} castShadow receiveShadow>
        <boxGeometry args={[bayW - 0.3, 0.13, bayD - 0.2]} />
        <meshStandardMaterial color="#9c6b3f" roughness={0.95} />
      </mesh>
    );
    const baseY = level.y + 0.29;
    const stepX = (bayW - 0.3) / level.nx;
    const stepZ = (bayD - 0.2) / level.nz;
    const bw = clamp(p.w, 0.2, stepX - 0.05);
    const bd = clamp(p.d, 0.2, stepZ - 0.05);
    for (let ix = 0; ix < level.nx; ix++) {
      for (let iz = 0; iz < level.nz; iz++) {
        const x = -((level.nx - 1) / 2) * stepX + ix * stepX;
        const z = -((level.nz - 1) / 2) * stepZ + iz * stepZ;
        out.push(
          <mesh key={`b${ix}-${iz}`} position={[x, baseY + p.h / 2, z]} castShadow receiveShadow>
            <boxGeometry args={[bw, p.h, bd]} />
            <meshStandardMaterial color={p.color} roughness={0.72} metalness={0.04} />
          </mesh>
        );
      }
    }
  }
  return <group>{out}</group>;
}

export default function Rack({ rack, dims, selected, onSelect, heatmap = false, dim = false }) {
  const [hover, setHover] = useState(false);
  const { bayW, bayD } = dims;
  const rackH = rack.topY;
  const halfW = bayW / 2 - POST / 2;
  const halfD = bayD / 2 - POST / 2;

  const posts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) posts.push([sx * halfW, sz * halfD]);

  const utilPct = Math.round((rack.usedKg / rack.capacityKg) * 100);
  const heatCol = utilColor(utilPct);

  const groupProps = !dim
    ? {
        onClick: (e) => { e.stopPropagation(); onSelect(rack); },
        onPointerOver: (e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer'; },
        onPointerOut: () => { setHover(false); document.body.style.cursor = 'auto'; },
      }
    : {};

  return (
    <group position={rack.position} {...groupProps}>
      {posts.map(([px, pz], i) => (
        <mesh key={i} position={[px, rackH / 2, pz]} castShadow>
          <boxGeometry args={[POST, rackH, POST]} />
          <meshStandardMaterial color="#1f54c0" roughness={0.45} metalness={0.55} />
        </mesh>
      ))}

      {rack.levels.map((lv, i) => <Level key={i} level={lv} bayW={bayW} bayD={bayD} />)}

      {heatmap && (
        <mesh position={[0, rackH / 2, 0]} raycast={() => null}>
          <boxGeometry args={[bayW + 0.14, rackH + 0.1, bayD + 0.14]} />
          <meshBasicMaterial transparent opacity={0.32} color={heatCol} depthWrite={false} />
        </mesh>
      )}

      {dim && (
        <mesh position={[0, rackH / 2, 0]} raycast={() => null}>
          <boxGeometry args={[bayW + 0.16, rackH + 0.2, bayD + 0.16]} />
          <meshBasicMaterial transparent opacity={0.66} color="#070a0f" depthWrite={false} />
        </mesh>
      )}

      {hover && !selected && !dim && (
        <mesh position={[0, rackH / 2, 0]} raycast={() => null}>
          <boxGeometry args={[bayW + 0.12, rackH + 0.15, bayD + 0.12]} />
          <meshBasicMaterial transparent opacity={0.04} color="#ffffff" depthWrite={false} />
          <Edges color="#9fbcff" />
        </mesh>
      )}

      {selected && !dim && (
        <group raycast={() => null}>
          <mesh position={[0, rackH / 2, 0]} raycast={() => null}>
            <boxGeometry args={[bayW + 0.16, rackH + 0.2, bayD + 0.16]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            <Edges color="#4f8cff" />
          </mesh>
          <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
            <ringGeometry args={[bayW * 0.55, bayW * 0.7, 40]} />
            <meshBasicMaterial color="#4f8cff" transparent opacity={0.85} side={2} depthWrite={false} />
          </mesh>
        </group>
      )}

      {(selected || hover) && !dim && (
        <Html position={[0, rackH + 0.6, 0]} center distanceFactor={14} zIndexRange={[5, 0]}>
          <div style={{
            background: 'rgba(12,15,20,0.9)',
            border: `1px solid ${heatmap ? heatCol : rack.zoneColor}`,
            color: '#fff', padding: '4px 10px', borderRadius: 8,
            fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap',
            fontFamily: 'Inter, sans-serif', pointerEvents: 'none',
          }}>
            Rack {rack.id} · {heatmap ? `${utilPct}% load` : `${rack.levels.length} levels`}
          </div>
        </Html>
      )}
    </group>
  );
}
