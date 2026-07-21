import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';

// A primitive-built forklift that patrols an aisle along the X axis.
// Model is authored facing +X (forks point +X).
export default function Forklift({ z = 0, xMin = -6, xMax = 6, speed = 2, startX = 0, carrying = true }) {
  const ref = useRef();
  const dir = useRef(1);

  useFrame((_, delta) => {
    const g = ref.current;
    if (!g) return;
    g.position.x += dir.current * speed * Math.min(delta, 0.05);
    if (g.position.x >= xMax) { g.position.x = xMax; dir.current = -1; }
    if (g.position.x <= xMin) { g.position.x = xMin; dir.current = 1; }
    g.rotation.y = dir.current > 0 ? 0 : Math.PI;
  });

  const tyre = '#1b1b1f';
  return (
    <group ref={ref} position={[startX, 0, z]}>
      {/* counterweight body */}
      <mesh position={[-0.35, 0.55, 0]} castShadow>
        <boxGeometry args={[1.1, 0.7, 0.92]} />
        <meshStandardMaterial color="#f57c00" roughness={0.5} metalness={0.3} />
      </mesh>
      {/* hood / engine */}
      <mesh position={[-0.35, 1.0, 0]} castShadow>
        <boxGeometry args={[0.7, 0.35, 0.8]} />
        <meshStandardMaterial color="#e06f00" roughness={0.55} />
      </mesh>
      {/* operator overhead guard */}
      {[[-0.75, 0.4], [-0.75, -0.4], [0.0, 0.4], [0.0, -0.4]].map(([x, zz], i) => (
        <mesh key={i} position={[x, 1.45, zz]} castShadow>
          <boxGeometry args={[0.07, 1.0, 0.07]} />
          <meshStandardMaterial color="#222" metalness={0.6} roughness={0.4} />
        </mesh>
      ))}
      <mesh position={[-0.37, 1.97, 0]} castShadow>
        <boxGeometry args={[0.95, 0.07, 0.95]} />
        <meshStandardMaterial color="#2b2b2b" metalness={0.5} roughness={0.5} />
      </mesh>
      {/* seat + operator */}
      <mesh position={[-0.45, 1.05, 0]}>
        <boxGeometry args={[0.35, 0.1, 0.45]} />
        <meshStandardMaterial color="#111" />
      </mesh>
      <mesh position={[-0.45, 1.45, 0]} castShadow>
        <capsuleGeometry args={[0.18, 0.4, 4, 8]} />
        <meshStandardMaterial color="#3457a8" roughness={0.8} />
      </mesh>
      <mesh position={[-0.45, 1.78, 0]} castShadow>
        <sphereGeometry args={[0.15, 12, 12]} />
        <meshStandardMaterial color="#d9a06b" roughness={0.9} />
      </mesh>
      {/* mast */}
      {[0.32, -0.32].map((zz, i) => (
        <mesh key={i} position={[0.5, 1.15, zz]} castShadow>
          <boxGeometry args={[0.1, 2.3, 0.1]} />
          <meshStandardMaterial color="#3a3a3a" metalness={0.7} roughness={0.35} />
        </mesh>
      ))}
      {/* carriage + forks */}
      <mesh position={[0.55, 0.55, 0]}>
        <boxGeometry args={[0.08, 0.5, 0.7]} />
        <meshStandardMaterial color="#555" metalness={0.6} roughness={0.4} />
      </mesh>
      {[0.26, -0.26].map((zz, i) => (
        <mesh key={i} position={[0.95, 0.18, zz]} castShadow>
          <boxGeometry args={[0.85, 0.06, 0.12]} />
          <meshStandardMaterial color="#cfcf3a" metalness={0.4} roughness={0.5} />
        </mesh>
      ))}
      {/* carried pallet + carton */}
      {carrying && (
        <>
          <mesh position={[1.0, 0.32, 0]} castShadow>
            <boxGeometry args={[0.75, 0.12, 0.7]} />
            <meshStandardMaterial color="#9c6b3f" roughness={0.95} />
          </mesh>
          <mesh position={[1.0, 0.7, 0]} castShadow>
            <boxGeometry args={[0.65, 0.6, 0.6]} />
            <meshStandardMaterial color="#c39a6b" roughness={0.85} />
          </mesh>
        </>
      )}
      {/* wheels */}
      {[[-0.7, 0.46], [-0.7, -0.46], [0.25, 0.46], [0.25, -0.46]].map(([x, zz], i) => (
        <mesh key={i} position={[x, 0.28, zz]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.28, 0.28, 0.22, 16]} />
          <meshStandardMaterial color={tyre} roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}
