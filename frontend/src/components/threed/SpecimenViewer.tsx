import { Suspense, useRef, useState, useEffect, useCallback } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Environment, OrbitControls, useGLTF, Html } from '@react-three/drei'
import type { Group } from 'three'
import type { CutPlaneResponse } from '../../api/client'
import type { BlockWithSlides } from '../../api/client'
import * as THREE from 'three'
import ViewerErrorBoundary from './ViewerErrorBoundary'

interface SpecimenViewerProps {
  /** URL to GLB model (API endpoint, blob URL, or /models/xxx.glb). */
  modelUrl: string
  cutPlanes: CutPlaneResponse[]
  blocks: BlockWithSlides[]
  onCutPlaneClick?: (cp: CutPlaneResponse) => void
  selectedCutPlaneId?: string | null
  /** Called when GLB fails to load (e.g. invalid file). */
  onLoadError?: () => void
  /** When set, adding a new cut by picking start and end points (two clicks). */
  addCutMode?: { step: 1 | 2 } | null
  /** When set, next two clicks on the model report points to define cut diameter (distance = diameter). */
  diameterMode?: { cutPlaneId: string; step: 1 | 2 } | null
  /** When set, next two clicks set start & end; cut moves to midpoint and diameter = distance. */
  startEndMode?: { cutPlaneId: string; step: 1 | 2 } | null
  onDiameterPoint?: (point: [number, number, number]) => void
}

function SpecimenModel({ url, modelRef }: { url: string; modelRef: React.RefObject<Group | null> }) {
  const { scene } = useGLTF(url)
  const ref = useRef<Group>(null)
  useEffect(() => {
    if (!ref.current) return
    scene.traverse((child) => {
      if ('isMesh' in child && child.isMesh) {
        child.castShadow = true
        child.receiveShadow = true
      }
    })
  }, [scene])
  useEffect(() => {
    if (modelRef && typeof modelRef === 'object') (modelRef as React.MutableRefObject<Group | null>).current = ref.current
    return () => {
      if (modelRef && typeof modelRef === 'object') (modelRef as React.MutableRefObject<Group | null>).current = null
    }
  }, [modelRef, scene])
  return (
    <group ref={ref}>
      <primitive object={scene} />
    </group>
  )
}

/** Default diameter (width) for a new cut plane in scene units. */
const DEFAULT_CUT_DIAMETER = 0.5
const RING_THICKNESS = 0.02

function CutPlaneMarker({
  cutPlane,
  blocks,
  isSelected,
  onClick,
}: {
  cutPlane: CutPlaneResponse
  blocks: BlockWithSlides[]
  isSelected: boolean
  onClick: () => void
}) {
  const meshRef = useRef<THREE.Mesh>(null)
  const [hovered, setHovered] = useState(false)

  const [px, py, pz] = cutPlane.position
  const [nx, ny, nz] = cutPlane.normal

  const quat = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 0, 1)
  const normalVec = new THREE.Vector3(nx, ny, nz).normalize()
  quat.setFromUnitVectors(up, normalVec)

  const block = blocks.find((b) => b.id === cutPlane.block_id)
  const label = cutPlane.label || (block ? `Block ${block.block_id}` : 'Cut Plane')

  // Diameter from dimensions.width; radius = diameter/2. Same look from any angle (thin ring = slice).
  const diameter = cutPlane.dimensions?.width ?? DEFAULT_CUT_DIAMETER
  const radius = Math.max(0.05, diameter / 2)
  const innerRadius = Math.max(0.02, radius - RING_THICKNESS)

  return (
    <group position={[px, py, pz]} quaternion={quat}>
      {/* Clickable hit target: thin ring only (no big filled plane) so it looks like Cut 1 from any angle */}
      <mesh
        ref={meshRef}
        onClick={(e) => {
          e.stopPropagation()
          onClick()
        }}
        onPointerOver={() => setHovered(true)}
        onPointerOut={() => setHovered(false)}
      >
        <ringGeometry args={[innerRadius, radius, 48]} />
        <meshBasicMaterial
          color={cutPlane.color}
          transparent
          opacity={isSelected ? 0.9 : hovered ? 0.8 : 0.6}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      {/* Subtle fill so the slice is visible but not a big solid disc */}
      <mesh>
        <ringGeometry args={[0.01, innerRadius, 32]} />
        <meshBasicMaterial
          color={cutPlane.color}
          transparent
          opacity={isSelected ? 0.12 : hovered ? 0.1 : 0.06}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      {/* Label */}
      {(hovered || isSelected) && (
        <Html center distanceFactor={3} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded-lg bg-slate-900/95 px-3 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-sm">
            <div>{label}</div>
            {block && (
              <div className="mt-0.5 text-[10px] text-slate-400">
                {block.slide_count} slide{block.slide_count !== 1 ? 's' : ''}
              </div>
            )}
          </div>
        </Html>
      )}
    </group>
  )
}

/** When point-pick mode is on, raycast on model click and report the point for step 1 or 2. */
function DiameterHandler({
  modelRef,
  diameterMode,
  onDiameterPoint,
}: {
  modelRef: React.RefObject<Group | null>
  diameterMode: { cutPlaneId: string; step: 1 | 2 } | null
  onDiameterPoint?: (point: [number, number, number]) => void
}) {
  const { raycaster, camera, gl } = useThree()
  const pointer = useRef(new THREE.Vector2())
  const handler = useCallback(
    (e: PointerEvent) => {
      if (!diameterMode || !onDiameterPoint || !modelRef?.current) return
      const canvas = gl.domElement
      const rect = canvas.getBoundingClientRect()
      pointer.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.current.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer.current, camera)
      const hits = raycaster.intersectObject(modelRef.current, true)
      const hit = hits[0]
      if (hit?.point) {
        onDiameterPoint([hit.point.x, hit.point.y, hit.point.z])
      }
    },
    [diameterMode, onDiameterPoint, modelRef, raycaster, camera, gl.domElement]
  )
  useEffect(() => {
    const canvas = gl.domElement
    canvas.addEventListener('pointerdown', handler)
    return () => canvas.removeEventListener('pointerdown', handler)
  }, [gl.domElement, handler])
  return null
}

function LoadingFallback() {
  return (
    <Html center>
      <div className="flex flex-col items-center gap-2">
        <div className="h-8 w-8 animate-spin rounded-full border-3 border-blue-500 border-t-transparent" />
        <span className="text-xs text-slate-400">Loading 3D model...</span>
      </div>
    </Html>
  )
}

function ModelLoadFailure({ onRetry }: { onRetry?: () => void }) {
  return (
    <Html center>
      <div className="flex flex-col items-center gap-2 rounded-lg bg-slate-900/90 px-4 py-3 text-center">
        <span className="text-sm text-slate-300">Unable to load 3D model</span>
        <span className="text-xs text-slate-500">The file may not be a valid GLB.</span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-1 rounded bg-slate-600 px-2 py-1 text-xs text-white hover:bg-slate-500"
          >
            Dismiss
          </button>
        )}
      </div>
    </Html>
  )
}

export default function SpecimenViewer({
  modelUrl,
  cutPlanes,
  blocks,
  onCutPlaneClick,
  selectedCutPlaneId,
  onLoadError,
  addCutMode = null,
  diameterMode = null,
  startEndMode = null,
  onDiameterPoint,
}: SpecimenViewerProps) {
  const modelRef = useRef<Group>(null)
  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl bg-slate-950">
      <Canvas
        shadows
        camera={{ position: [0, 0, 3], fov: 50 }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          preserveDrawingBuffer: true,
        }}
      >
        <color attach="background" args={['#0f172a']} />
        <Environment preset="studio" />
        <ambientLight intensity={0.4} />
        <directionalLight position={[5, 5, 5]} intensity={0.8} castShadow />
        <directionalLight position={[-3, 3, -3]} intensity={0.3} />

        <Suspense fallback={<LoadingFallback />}>
          <ViewerErrorBoundary onError={onLoadError} fallback={<ModelLoadFailure />}>
            <SpecimenModel url={modelUrl} modelRef={modelRef} />
          </ViewerErrorBoundary>
        </Suspense>

        {(addCutMode || diameterMode || startEndMode) && (
          <DiameterHandler
            modelRef={modelRef}
            diameterMode={diameterMode ?? startEndMode ?? (addCutMode ? { cutPlaneId: '', step: addCutMode.step } : null)!}
            onDiameterPoint={onDiameterPoint}
          />
        )}

        {cutPlanes.map((cp) => (
          <CutPlaneMarker
            key={cp.id}
            cutPlane={cp}
            blocks={blocks}
            isSelected={cp.id === selectedCutPlaneId}
            onClick={() => onCutPlaneClick?.(cp)}
          />
        ))}

        <OrbitControls
          enablePan
          enableZoom
          enableRotate
          minDistance={1}
          maxDistance={10}
          makeDefault
        />
      </Canvas>

      {/* Controls hint */}
      <div className="absolute bottom-2 left-2 rounded bg-slate-900/70 px-2 py-1 text-[10px] text-slate-500">
        {addCutMode ? (
          <span className="text-amber-300">
            {addCutMode.step === 1 ? 'Click start point' : 'Click end point'}
          </span>
        ) : startEndMode ? (
          <span className="text-amber-300">
            {startEndMode.step === 1 ? 'Click start point' : 'Click end point'}
          </span>
        ) : diameterMode ? (
          <span className="text-amber-300">
            {diameterMode.step === 1 ? 'Click first point for diameter' : 'Click second point for diameter'}
          </span>
        ) : (
          'Drag to rotate &middot; Scroll to zoom &middot; Right-drag to pan'
        )}
      </div>
    </div>
  )
}
