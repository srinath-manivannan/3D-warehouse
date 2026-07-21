import { Text, MeshReflectorMaterial, Edges } from '@react-three/drei';
import Rack from './Rack.jsx';
import { ROW_COLORS, rowLabel } from '../data/inventory.js';

function Column({ position, height }) {
  return (
    <mesh position={[position[0], height / 2, position[2]]} raycast={() => null}>
      <boxGeometry args={[0.6, height, 0.6]} />
      <meshStandardMaterial color="#aeb6c0" transparent opacity={0.07} depthWrite={false} roughness={0.6} metalness={0} />
      <Edges color="#8b97a6" />
    </mesh>
  );
}

export default function Warehouse({ cfg, racks, dims, selectedId, onSelect, heatmap, activeZones }) {
  const { rows, spanX, spanZ, floorW, floorD, wallH, rowGap, rowZ0, rackH, labelX } = dims;

  const aisles = Array.from({ length: rows }, (_, r) => ({
    label: rowLabel(r),
    color: ROW_COLORS[r % ROW_COLORS.length],
    name: `Aisle ${rowLabel(r)}`,
    z: rowZ0 + r * rowGap,
  }));

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[floorW, floorD]} />
        <MeshReflectorMaterial resolution={768} blur={[300, 100]} mixBlur={1} mixStrength={10}
          roughness={0.85} depthScale={1} minDepthThreshold={0.4} maxDepthThreshold={1.2}
          color="#5b626b" metalness={0.4} />
      </mesh>

      {aisles.map((a, r) =>
        r === 0 ? null : (
          <mesh key={'line-' + r} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, a.z - rowGap / 2]}>
            <planeGeometry args={[spanX + 3, 0.16]} />
            <meshStandardMaterial color="#f2c200" roughness={0.8} />
          </mesh>
        )
      )}

      {aisles.map((a) => (
        <Text key={'flab-' + a.label} position={[labelX, 0.02, a.z]} rotation={[-Math.PI / 2, 0, 0]}
          fontSize={Math.min(0.5, rowGap * 0.16)} color={a.color} anchorX="right" anchorY="middle">
          {a.name.toUpperCase()}
        </Text>
      ))}

      {aisles.map((a) => (
        <group key={'sign-' + a.label} position={[spanX / 2 + 1.2, rackH + 1.0, a.z]}>
          <mesh position={[0, 0.5, 0]}><boxGeometry args={[0.04, 1.0, 0.04]} /><meshStandardMaterial color="#333" /></mesh>
          <mesh><boxGeometry args={[0.12, 0.62, 1.7]} /><meshStandardMaterial color="#11151b" /></mesh>
          <Text position={[0.08, 0, 0]} rotation={[0, Math.PI / 2, 0]} fontSize={0.28} color={a.color} anchorX="center">
            {a.name}
          </Text>
        </group>
      ))}

      {/* transparent shell */}
      <mesh position={[0, wallH / 2, -floorD / 2]} receiveShadow>
        <planeGeometry args={[floorW, wallH]} />
        <meshStandardMaterial color="#3c434d" roughness={0.95} side={2} transparent opacity={0.12} depthWrite={false} />
      </mesh>
      <mesh position={[-floorW / 2, wallH / 2, 0]} rotation={[0, Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[floorD, wallH]} />
        <meshStandardMaterial color="#444b56" roughness={0.95} side={2} transparent opacity={0.12} depthWrite={false} />
      </mesh>
      <mesh position={[floorW / 2, wallH / 2, 0]} rotation={[0, Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[floorD, wallH]} />
        <meshStandardMaterial color="#444b56" roughness={0.95} side={2} transparent opacity={0.12} depthWrite={false} />
      </mesh>
      <mesh position={[0, wallH, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[floorW, floorD]} />
        <meshStandardMaterial color="#21262d" roughness={1} side={2} transparent opacity={0.12} depthWrite={false} />
      </mesh>

      {/* loading-dock shutter doors */}
      {[-1, 0, 1].map((i) => (
        <group key={'dock-' + i} position={[i * Math.min(6, spanX / 3), 0, -floorD / 2 + 0.06]}>
          <mesh position={[0, 2.1, 0]}><boxGeometry args={[3.0, 4.2, 0.15]} /><meshStandardMaterial color="#2b3038" metalness={0.4} roughness={0.6} /></mesh>
          {Array.from({ length: 8 }).map((_, k) => (
            <mesh key={k} position={[0, 0.55 + k * 0.5, 0.09]}>
              <boxGeometry args={[2.8, 0.42, 0.04]} />
              <meshStandardMaterial color={k % 2 ? '#3a414b' : '#333941'} metalness={0.5} roughness={0.5} />
            </mesh>
          ))}
          <mesh position={[0, 4.5, 0.1]}><boxGeometry args={[3.2, 0.5, 0.2]} /><meshStandardMaterial color="#f2c200" roughness={0.7} /></mesh>
        </group>
      ))}

      {/* ceiling LED strips */}
      {Array.from({ length: 3 }).map((_, ix) =>
        Array.from({ length: 5 }).map((_, iz) => (
          <mesh key={`${ix}-${iz}`} position={[(ix - 1) * (floorW / 3.4), wallH - 0.18, (iz - 2) * (floorD / 5.4)]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[Math.min(3, spanX / 4), 0.5]} />
            <meshStandardMaterial color="#ffffff" emissive="#fff4dc" emissiveIntensity={3} toneMapped={false} />
          </mesh>
        ))
      )}

      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
        <Column key={i} position={[sx * (floorW / 2 - 0.5), 0, sz * (floorD / 2 - 0.5)]} height={wallH} />
      ))}

      {racks.map((rack) => (
        <Rack key={rack.id} rack={rack} dims={cfg}
          selected={selectedId === rack.id} onSelect={onSelect}
          heatmap={heatmap} dim={activeZones && !activeZones.has(rack.zoneCode)} />
      ))}
    </group>
  );
}
