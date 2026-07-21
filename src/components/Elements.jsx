import { Text, Edges } from '@react-three/drei';
import { ZONE_TYPES, PATH_KINDS } from '../studio/config.js';

function SelRect({ w, d }) {
  return (
    <mesh position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
      <planeGeometry args={[w, d]} />
      <meshBasicMaterial color="#4f8cff" transparent opacity={0.12} depthWrite={false} side={2} />
      <Edges color="#4f8cff" />
    </mesh>
  );
}

export function RackFrame({ el, H, selected, bind, onBox }) {
  const levels = Math.max(1, Math.floor((H - 0.6) / el.levelPitch));
  const width = el.bays * el.bayW;
  const depth = el.bayD;
  const rackH = levels * el.levelPitch;
  const halfW = width / 2;
  const halfD = depth / 2;

  const posts = [];
  for (let i = 0; i <= el.bays; i++) {
    const x = -halfW + i * el.bayW;
    posts.push([x, halfD], [x, -halfD]);
  }

  return (
    <group position={[el.x, 0, el.z]} rotation={[0, el.rot, 0]} {...bind}>
      <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial color="#2c5fc7" transparent opacity={0.3} roughness={0.9} side={2} depthWrite={false} />
        <Edges color="#4f8cff" />
      </mesh>
      {posts.map(([x, z], i) => (
        <mesh key={i} position={[x, rackH / 2, z]} castShadow>
          <boxGeometry args={[0.1, rackH, 0.1]} />
          <meshStandardMaterial color="#1f54c0" roughness={0.45} metalness={0.55} />
        </mesh>
      ))}
      {Array.from({ length: levels }).map((_, lv) =>
        [-1, 1].map((sz) => (
          <mesh key={`${lv}-${sz}`} position={[0, lv * el.levelPitch + 0.1, sz * halfD]} castShadow>
            <boxGeometry args={[width, 0.1, 0.08]} />
            <meshStandardMaterial color="#f2a900" roughness={0.5} metalness={0.35} />
          </mesh>
        ))
      )}
      {/* stored cartons: per-level XYZ boxes take priority, else uniform fill % */}
      {Array.from({ length: levels }).map((_, lv) => {
        const shelfY = lv * el.levelPitch + 0.16;
        const ld = el.levels && el.levels[lv];
        if (ld && ld.count > 0) {
          const bx = Math.max(0.1, ld.x || 0.6);
          const by = Math.max(0.1, ld.y || 0.5);
          const bz = Math.max(0.1, ld.z || 0.8);
          const perRow = Math.max(1, Math.floor(width / (bx + 0.08)));
          const n = Math.min(ld.count, perRow);
          const cellW = width / perRow;
          return Array.from({ length: n }).map((__, j) => (
            <mesh key={`l-${lv}-${j}`} position={[-halfW + (j + 0.5) * cellW, shelfY + by / 2, 0]} castShadow
              onPointerDown={(e) => { e.stopPropagation(); onBox?.(el, lv, j, ld); }}
              onPointerOver={() => (document.body.style.cursor = 'pointer')}
              onPointerOut={() => (document.body.style.cursor = '')}
            >
              <boxGeometry args={[Math.min(bx, cellW * 0.92), by, Math.min(bz, depth * 0.95)]} />
              <meshStandardMaterial color={(lv + j) % 2 ? '#c89262' : '#b07d4f'} roughness={0.85} />
            </mesh>
          ));
        }
        if (el.fill > 0) {
          const perRow = Math.max(1, Math.floor(width / 0.7));
          const filled = Math.round((perRow * el.fill) / 100);
          const cellW = width / perRow;
          const boxH = Math.min(el.levelPitch * 0.6, 1.4);
          const boxD = depth * 0.78;
          return Array.from({ length: filled }).map((__, j) => (
            <mesh key={`f-${lv}-${j}`} position={[-halfW + (j + 0.5) * cellW, shelfY + boxH / 2, 0]} castShadow
              onPointerDown={(e) => { e.stopPropagation(); onBox?.(el, lv, j, null); }}
              onPointerOver={() => (document.body.style.cursor = 'pointer')}
              onPointerOut={() => (document.body.style.cursor = '')}
            >
              <boxGeometry args={[cellW * 0.82, boxH, boxD]} />
              <meshStandardMaterial color={(lv + j) % 2 ? '#c89262' : '#b07d4f'} roughness={0.85} />
            </mesh>
          ));
        }
        return null;
      })}
      {/* invisible click volume so the whole rack is easy to grab */}
      <mesh position={[0, rackH / 2, 0]}>
        <boxGeometry args={[width, rackH, depth]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <Text position={[0, 0.07, 0]} rotation={[-Math.PI / 2, 0, 0]} fontSize={Math.min(0.7, depth * 0.42)} color="#cfe0ff" anchorX="center" anchorY="middle" outlineWidth={0.012} outlineColor="#0c0f14">
        {el.name || 'Rack'}
      </Text>
      {selected && (
        <>
          <mesh position={[0, rackH / 2, 0]} raycast={() => null}>
            <boxGeometry args={[width + 0.15, rackH + 0.15, depth + 0.15]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            <Edges color="#4f8cff" />
          </mesh>
          <SelRect w={width + 0.3} d={depth + 0.3} />
        </>
      )}
    </group>
  );
}

export function ZoneEl({ el, selected, bind }) {
  const color = ZONE_TYPES[el.ztype] || '#4f8cff';
  return (
    <group position={[el.x, 0, el.z]} {...bind}>
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[el.w, el.d]} />
        <meshStandardMaterial color={color} transparent opacity={0.22} roughness={0.9} side={2} depthWrite={false} />
        <Edges color={color} />
      </mesh>
      <Text position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]} fontSize={Math.min(0.7, el.w * 0.12)} color={color} anchorX="center" anchorY="middle">
        {(el.name || el.ztype).toUpperCase()}
      </Text>
      {selected && <SelRect w={el.w + 0.2} d={el.d + 0.2} />}
    </group>
  );
}

export function PathEl({ el, selected, bind }) {
  const kind = PATH_KINDS[el.kind] || PATH_KINDS.walk;
  return (
    <group position={[el.x, 0, el.z]} {...bind}>
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[el.w, el.d]} />
        <meshStandardMaterial color={kind.color} transparent opacity={el.kind === 'forklift' ? 0.5 : 0.35} roughness={0.95} side={2} depthWrite={false} />
        <Edges color={kind.color} />
      </mesh>
      {/* centre dashes for forklift lane */}
      {el.kind === 'forklift' && Array.from({ length: Math.max(1, Math.floor(Math.max(el.w, el.d) / 1.2)) }).map((_, i, arr) => {
        const along = Math.max(el.w, el.d);
        const horizontal = el.w >= el.d;
        const t = -along / 2 + (i + 0.5) * (along / arr.length);
        return (
          <mesh key={i} position={[horizontal ? t : 0, 0.03, horizontal ? 0 : t]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={horizontal ? [0.5, 0.12] : [0.12, 0.5]} />
            <meshBasicMaterial color="#1a1a1a" />
          </mesh>
        );
      })}
      <Text position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]} fontSize={Math.min(0.6, Math.min(el.w, el.d) * 0.5)} color={kind.color} anchorX="center" anchorY="middle" outlineWidth={0.01} outlineColor="#0c0f14">
        {(el.name || kind.label).toUpperCase()}
      </Text>
      {selected && <SelRect w={el.w + 0.2} d={el.d + 0.2} />}
    </group>
  );
}

export function EntranceEl({ el, selected, bind }) {
  const w = el.w ?? 3.2;
  const h = el.h ?? 2.8;
  const half = w / 2;
  return (
    <group position={[el.x, 0, el.z]} rotation={[0, el.rot, 0]} {...bind}>
      {/* top-down footprint + label so the entrance is clear in plan view */}
      <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w, 1.4]} />
        <meshStandardMaterial color="#f2c200" transparent opacity={0.28} side={2} depthWrite={false} />
        <Edges color="#f2c200" />
      </mesh>
      <Text position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]} fontSize={Math.min(0.7, w * 0.16)} color="#ffd84d" anchorX="center" anchorY="middle" outlineWidth={0.012} outlineColor="#0c0f14">
        {(el.name || 'GATE')}
      </Text>
      {/* arrow showing the opening direction */}
      <mesh position={[0, 0.05, 1.1]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.45, 0.7, 3]} />
        <meshBasicMaterial color="#f2c200" />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (half - 0.1), h / 2, 0]} castShadow>
          <boxGeometry args={[0.2, h, 0.3]} />
          <meshStandardMaterial color="#3a414b" metalness={0.4} roughness={0.6} />
        </mesh>
      ))}
      <mesh position={[0, h + 0.15, 0]}>
        <boxGeometry args={[w + 0.2, 0.3, 0.35]} />
        <meshStandardMaterial color="#f2c200" roughness={0.7} />
      </mesh>
      {/* roller-shutter slats inside the opening */}
      {Array.from({ length: Math.max(3, Math.round(h / 0.45)) }).map((_, i) => (
        <mesh key={i} position={[0, 0.25 + i * 0.45, -0.05]}>
          <boxGeometry args={[w - 0.2, 0.36, 0.06]} />
          <meshStandardMaterial color={i % 2 ? '#2b323c' : '#353d48'} metalness={0.5} roughness={0.5} />
        </mesh>
      ))}
      <Text position={[0, h + 0.15, 0.28]} fontSize={Math.min(0.5, w * 0.13)} color="#f2c200" anchorX="center">{el.name || 'GATE'}</Text>
      {selected && <SelRect w={w + 0.3} d={1.2} />}
    </group>
  );
}
