import { useEffect, useMemo, useState } from 'react'
import type OpenSeadragon from 'openseadragon'
import type { PredictionResponse } from '../../api/client'

interface PredictionOverlayProps {
  viewer: OpenSeadragon.Viewer | null
  predictions: PredictionResponse[]
  visibleIds: Set<string>
  opacity: number
  focusedPredictionId?: string | null
}

/** Max cell markers to render; subsample when exceeded to keep pan/zoom smooth */
const MAX_RENDER_DOTS = 2500

const CELL_PALETTE: { key: string; color: string; label: string }[] = [
  { key: 'cancer cell', color: '#ef4444', label: 'Cancer' },
  { key: 'lymphocytes', color: '#22c55e', label: 'Lymphocyte' },
  { key: 'fibroblasts', color: '#a855f7', label: 'Fibroblast' },
  { key: 'muscle cell', color: '#ec4899', label: 'Muscle' },
  { key: 'epithelial', color: '#8b5cf6', label: 'Epithelial' },
  { key: 'endothelial cell', color: '#14b8a6', label: 'Endothelial' },
  { key: 'macrophages', color: '#f97316', label: 'Macrophage' },
  { key: 'neutrophils', color: '#eab308', label: 'Neutrophil' },
  { key: 'eosinophils', color: '#f59e0b', label: 'Eosinophil' },
  { key: 'plasmocytes', color: '#3b82f6', label: 'Plasmocyte' },
  { key: 'minor stromal cell', color: '#a78bfa', label: 'Stromal' },
  { key: 'red blood cell', color: '#dc2626', label: 'RBC' },
  { key: 'apoptotic body', color: '#6b7280', label: 'Apoptotic' },
  { key: 'mitotic figures', color: '#fbbf24', label: 'Mitotic' },
  { key: 'positive', color: '#b45309', label: 'Positive' },
  { key: 'negative', color: '#60a5fa', label: 'Negative' },
  { key: 'background', color: '#94a3b8', label: 'Background' },
]

function getColorForClass(className: string | undefined): string {
  const c = (className ?? '').toLowerCase()
  for (const entry of CELL_PALETTE) {
    if (c.includes(entry.key) || c === entry.key) return entry.color
  }
  return '#06b6d4'
}

export function getLabelForClass(className: string): string {
  const c = className.toLowerCase()
  for (const entry of CELL_PALETTE) {
    if (c.includes(entry.key) || c === entry.key) return entry.label
  }
  return className
}

export function getClassColor(className: string): string {
  return getColorForClass(className)
}

interface CellDot {
  x: number
  y: number
  color: string
  className: string
}

export default function PredictionOverlay({
  viewer,
  predictions,
  visibleIds,
  opacity,
  focusedPredictionId: _focusedPredictionId = null,
}: PredictionOverlayProps) {
  void _focusedPredictionId
  const [dots, setDots] = useState<CellDot[]>([])
  const [totalInView, setTotalInView] = useState(0)
  const [hoverTag, setHoverTag] = useState<{ x: number; y: number; label: string; color: string } | null>(null)
  const [markerSizePx, setMarkerSizePx] = useState<number>(18)

  const activePredictions = useMemo(
    () => predictions.filter((p) => visibleIds.has(p.id) && p.status === 'completed' && p.result_geojson),
    [predictions, visibleIds],
  )

  // Compute legend from the actual visible dots so header count and per-type breakdown always match
  const legendEntries = useMemo(() => {
    const counts = new Map<string, number>()
    for (const dot of dots) {
      const cls = dot.className
      counts.set(cls, (counts.get(cls) ?? 0) + 1)
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cls, count]) => ({ cls, count, color: getColorForClass(cls), label: getLabelForClass(cls) }))
  }, [dots])

  useEffect(() => {
    if (!viewer) return

    const update = () => {
      const viewport = viewer.viewport
      const bounds = viewport.getBounds()
      const containerSize = viewport.getContainerSize()

      // Scale marker size with zoom so it’s not huge at 1× and still readable at high magnification.
      // Use zoom relative to home zoom (≈ “fit to screen”).
      const homeZoom = viewport.getHomeZoom()
      const z = viewport.getZoom(true)
      const rel = homeZoom > 0 ? z / homeZoom : 1
      // Empirical curve: slow growth with zoom, with strict clamps.
      const size = Math.max(4, Math.min(36, 8 * Math.pow(rel, 0.55)))
      setMarkerSizePx(size)

      // Viewport culling in image space: skip cells outside visible region (with margin)
      const imageRect = viewport.viewportToImageRectangle(bounds)
      const margin = 100
      const vxMin = imageRect.x - margin
      const vyMin = imageRect.y - margin
      const vxMax = imageRect.x + imageRect.width + margin
      const vyMax = imageRect.y + imageRect.height + margin

      const nextDots: CellDot[] = []
      for (const pred of activePredictions) {
        const fc = pred.result_geojson as { type?: string; features?: { geometry?: { type?: string; coordinates?: unknown }; properties?: Record<string, unknown> }[] }
        if (fc?.type !== 'FeatureCollection' || !Array.isArray(fc.features)) continue

        for (const f of fc.features) {
          const props = f.properties ?? {}
          // Skip cluster region features (added as polygons) — dots are only for individual cells
          if (typeof props.label === 'string' && props.label.toLowerCase() === 'cluster') continue
          const geom = f.geometry
          if (!geom || geom.type !== 'Polygon') continue
          const ring = (geom.coordinates as number[][][] | undefined)?.[0]
          if (!ring || ring.length < 3) continue

          let sx = 0, sy = 0
          for (const [px, py] of ring) { sx += px; sy += py }
          const cx = sx / ring.length
          const cy = sy / ring.length

          // Early cull: skip if centroid is outside visible image region
          if (cx < vxMin || cy < vyMin || cx > vxMax || cy > vyMax) continue

          const vp = viewport.imageToViewportCoordinates(cx, cy)
          const screenX = ((vp.x - bounds.x) / bounds.width) * containerSize.x
          const screenY = ((vp.y - bounds.y) / bounds.height) * containerSize.y

          if (screenX < -30 || screenY < -30 || screenX > containerSize.x + 30 || screenY > containerSize.y + 30) continue

          const className = typeof f.properties?.class === 'string' ? f.properties.class : 'unknown'
          nextDots.push({ x: screenX, y: screenY, color: getColorForClass(className), className })
        }
      }
      setTotalInView(nextDots.length)
      // Subsample when over limit to keep pan/zoom smooth
      const toRender =
        nextDots.length <= MAX_RENDER_DOTS
          ? nextDots
          : nextDots.filter((_, i) => i % Math.ceil(nextDots.length / MAX_RENDER_DOTS) === 0).slice(0, MAX_RENDER_DOTS)
      setDots(toRender)
    }

    update()
    viewer.addHandler('animation', update)
    viewer.addHandler('zoom', update)
    viewer.addHandler('pan', update)
    viewer.addHandler('resize', update)
    return () => {
      viewer.removeHandler('animation', update)
      viewer.removeHandler('zoom', update)
      viewer.removeHandler('pan', update)
      viewer.removeHandler('resize', update)
    }
  }, [viewer, activePredictions])

  // Hover tooltip: show cell type when pointer is near a visible square
  useEffect(() => {
    if (!viewer) return
    const el = viewer.container as HTMLElement
    if (!el) return
    const findNearest = (x: number, y: number) => {
      // Snap radius tied to current marker size
      const snap = Math.max(10, markerSizePx * 0.75)
      let best: { dot: CellDot; d2: number } | null = null
      for (const d of dots) {
        const dx = d.x - x
        const dy = d.y - y
        const d2 = dx * dx + dy * dy
        if (d2 <= snap * snap && (!best || d2 < best.d2)) best = { dot: d, d2 }
      }
      return best?.dot ?? null
    }
    const onMove = (e: MouseEvent) => {
      const rect = el.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      const d = findNearest(x, y)
      if (!d) {
        setHoverTag(null)
        return
      }
      setHoverTag({ x: x + 12, y: y + 12, label: getLabelForClass(d.className), color: d.color })
    }
    el.addEventListener('mousemove', onMove)
    el.addEventListener('mouseleave', () => setHoverTag(null))
    return () => {
      el.removeEventListener('mousemove', onMove)
    }
  }, [viewer, dots, markerSizePx])

  if (dots.length === 0 && legendEntries.length === 0) return null

  return (
    <>
      {/* Cell markers — squares, 3× the old circle size */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full"
        style={{ opacity, zIndex: 10 }}
      >
        {dots.map((dot, i) => (
          <rect
            key={i}
            x={dot.x - markerSizePx / 2}
            y={dot.y - markerSizePx / 2}
            width={markerSizePx}
            height={markerSizePx}
            fill={dot.color}
            stroke="#fff"
            strokeWidth={1.5}
            opacity={0.9}
            rx={Math.max(2, Math.min(6, markerSizePx * 0.08))}
          />
        ))}
      </svg>

      {/* Floating legend: per-region when focused, else visible count */}
      {legendEntries.length > 0 && (
        <div className="absolute bottom-12 left-4 z-20 rounded-xl border border-slate-600 bg-slate-900 px-4 py-3 shadow-xl">
          <div className="mb-2 text-xs font-semibold text-slate-300">
            Cell types — {totalInView > MAX_RENDER_DOTS ? `${dots.length} of ${totalInView.toLocaleString()} visible` : `${dots.length} visible`}
          </div>
          <div className="flex flex-col gap-1.5">
            {legendEntries.map(({ cls, count, color, label }) => (
              <div key={cls} className="flex items-center gap-2 text-sm">
                <span
                  className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-white/40"
                  style={{ backgroundColor: color }}
                />
                <span className="text-slate-100">{label}</span>
                <span className="ml-auto font-mono text-sm font-medium text-slate-300">{count}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Hover tag under pointer */}
      {hoverTag && (
        <div
          className="absolute z-30 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-slate-100 shadow-xl"
          style={{ left: hoverTag.x, top: hoverTag.y, pointerEvents: 'none' }}
        >
          <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: hoverTag.color }} />
          {hoverTag.label}
        </div>
      )}
    </>
  )
}
