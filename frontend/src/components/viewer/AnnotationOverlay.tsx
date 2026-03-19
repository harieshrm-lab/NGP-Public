import { useEffect, useState } from 'react'
import { predictionsApi } from '../../api/client'
import type OpenSeadragon from 'openseadragon'
import type { AnnotationResponse } from '../../api/client'

// Simple point-in-polygon using ray-casting
function pointInPolygon(pt: [number, number], vs: number[][]) {
  const x = pt[0], y = pt[1]
  let inside = false
  for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
    const xi = vs[i][0], yi = vs[i][1]
    const xj = vs[j][0], yj = vs[j][1]
    const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi + 0.0) + xi)
    if (intersect) inside = !inside
  }
  return inside
}

interface AnnotationOverlayProps {
  viewer: OpenSeadragon.Viewer | null
  annotations: AnnotationResponse[]
  visibleIds: Set<string>
  polygon: number[][] | null
  measurementPoints: [number, number][] | null
  measurementUm: number | null
  selectedAnnotationId?: string | null
}

export default function AnnotationOverlay({
  viewer,
  annotations,
  visibleIds,
  polygon,
  measurementPoints,
  measurementUm,
  selectedAnnotationId,
}: AnnotationOverlayProps) {
  const [pathD, setPathD] = useState<string | null>(null)
  const [annPaths, setAnnPaths] = useState<Map<string, string>>(new Map())
  const [measLines, setMeasLines] = useState<Map<string, { pts: { x: number; y: number }[]; distUm: number }>>(new Map())
  const [contextMenu, setContextMenu] = useState<{ visible: boolean; x: number; y: number; annId: string | null }>({
    visible: false,
    x: 0,
    y: 0,
    annId: null,
  })
  const [resultSummary, setResultSummary] = useState<any | null>(null)

  const runPredictionForAnnotation = async (modelId: string) => {
    const ann = annotations.find((a) => a.id === contextMenu.annId)
    if (!ann) return
    try {
      // Create prediction record but DO NOT start automatically.
      const createRes = await predictionsApi.create({
        slide_id: ann.slide_id,
        model_id: modelId,
        region_geojson: ann.geojson,
      })
      const predId = createRes.data.id
      setContextMenu({ visible: false, x: 0, y: 0, annId: null })
      setResultSummary({ pending: true, prediction_id: predId })
    } catch (err) {
      setResultSummary({ error: (err as any).message ?? String(err) })
    }
  }

  const toViewportCoords = (coords: number[][]) => {
    if (!viewer) return []
    const viewport = viewer.viewport
    const bounds = viewport.getBounds()
    return coords.map(([x, y]) => {
      const vp = viewport.imageToViewportCoordinates(x, y)
      return {
        x: ((vp.x - bounds.x) / bounds.width) * 100,
        y: ((vp.y - bounds.y) / bounds.height) * 100,
      }
    })
  }

  useEffect(() => {
    if (!viewer) return
    const update = () => {
      if (polygon && polygon.length >= 3) {
        const pts = toViewportCoords(polygon)
        setPathD(pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ') + ' Z')
      } else {
        setPathD(null)
      }
      const next = new Map<string, string>()
      const nextMeas = new Map<string, { pts: { x: number; y: number }[]; distUm: number }>()
      annotations.forEach((ann) => {
        if (!visibleIds.has(ann.id)) return
        // Hide prediction-generated annotations and common green pointer colors.
        // Normalize color and check for known green hex or rgb used previously.
        const col = (ann.color || '').toString().toLowerCase()
        const isOldGreen = col.includes('22c55e') || col.includes('rgb(34,197,94)') || col.includes('lime') || col.includes('green')
        if ((ann.annotation_type && ann.annotation_type.startsWith('prediction')) || isOldGreen) {
          return
        }
        const geojson = ann.geojson as { type?: string; geometry?: { type?: string; coordinates?: unknown }; coordinates?: unknown; properties?: Record<string, unknown> } | undefined
        const geom = (geojson?.type === 'Feature' ? geojson.geometry : geojson) as { type?: string; coordinates?: unknown } | undefined
        if (geom?.type === 'LineString') {
          const coords = geom.coordinates as number[][] | undefined
          if (coords && coords.length === 2) {
            const pts = toViewportCoords(coords)
            const props = (geojson?.type === 'Feature' ? geojson.properties : undefined) || {}
            const distUm = typeof props.distance_um === 'number' ? props.distance_um : 0
            // Only show saved measurement lines when they are the selected annotation.
            // This prevents cluttering the viewer with many long green lines.
            if (pts.length === 2 && ann.id === selectedAnnotationId) {
              nextMeas.set(ann.id, { pts, distUm })
            }
          }
          return
        }

        const ring = geom?.type === 'Polygon'
          ? (geom.coordinates as number[][][] | undefined)?.[0]
          : (geom?.coordinates as number[][] | undefined)
        if (ring && Array.isArray(ring) && ring.length >= 3) {
          const pts = toViewportCoords(ring as number[][])
          if (pts.length >= 2) {
            next.set(ann.id, pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ') + ' Z')
          }
        }
      })
      setAnnPaths(next)
      setMeasLines(nextMeas)
    }
    update()
    viewer.addHandler('animation', update)
    viewer.addHandler('zoom', update)
    viewer.addHandler('pan', update)
    return () => {
      viewer.removeHandler('animation', update)
      viewer.removeHandler('zoom', update)
      viewer.removeHandler('pan', update)
    }
  }, [viewer, polygon, annotations, visibleIds])

  const showMeasurement = measurementPoints && measurementPoints.length === 2 && measurementUm != null
  const measPts = showMeasurement && viewer ? toViewportCoords(measurementPoints) : []

  // Keep overlay pointer-events none so viewer (OpenSeadragon) receives pan/zoom events.
  // We listen for the global contextmenu event to detect right-clicks and map them to annotations,
  // avoiding blocking normal viewer interactions.
  useEffect(() => {
    if (!viewer) return
    const handleContext = (e: MouseEvent) => {
      // Only react to real right-click contextmenu events
      if (!(e instanceof MouseEvent) || e.button !== 2) return
      try {
        const rect = (viewer.container as HTMLElement).getBoundingClientRect()
        const clientX = e.clientX
        const clientY = e.clientY
        // Convert client pixel to viewport point then to image coordinates
        const relX = clientX - rect.left
        const relY = clientY - rect.top
        const vpPoint = viewer.viewport.pointFromPixel(new (window as any).OpenSeadragon.Point(relX, relY))
        const imgPt = viewer.viewport.viewportToImageCoordinates(vpPoint.x, vpPoint.y)
        const px = imgPt.x
        const py = imgPt.y
        // Find annotation whose polygon contains this point (simple winding/ray-cast)
        for (const ann of annotations) {
          const geojson = ann.geojson as any
          const geom = geojson?.type === 'Feature' ? geojson.geometry : geojson
          if (!geom) continue
          let rings: number[][] = []
          if (geom.type === 'Polygon') rings = (geom.coordinates?.[0] ?? []) as number[][]
          else if (geom.type === 'MultiPolygon') rings = (geom.coordinates?.[0]?.[0] ?? []) as number[][]
          else continue
          if (pointInPolygon([px, py], rings)) {
            // Position menu at client coords
            setContextMenu({ visible: true, x: clientX, y: clientY, annId: ann.id })
            e.preventDefault()
            return
          }
        }
      } catch {
        // ignore
      }
    }
    const handleDbl = (e: MouseEvent) => {
      try {
        const rect = (viewer.container as HTMLElement).getBoundingClientRect()
        const clientX = e.clientX
        const clientY = e.clientY
        const relX = clientX - rect.left
        const relY = clientY - rect.top
        const vpPoint = viewer.viewport.pointFromPixel(new (window as any).OpenSeadragon.Point(relX, relY))
        const imgPt = viewer.viewport.viewportToImageCoordinates(vpPoint.x, vpPoint.y)
        const px = imgPt.x
        const py = imgPt.y
        for (const ann of annotations) {
          const geojson = ann.geojson as any
          const geom = geojson?.type === 'Feature' ? geojson.geometry : geojson
          if (!geom) continue
          let rings: number[][] = []
          if (geom.type === 'Polygon') rings = (geom.coordinates?.[0] ?? []) as number[][]
          else if (geom.type === 'MultiPolygon') rings = (geom.coordinates?.[0]?.[0] ?? []) as number[][]
          else continue
          if (pointInPolygon([px, py], rings)) {
            setContextMenu({ visible: true, x: clientX, y: clientY, annId: ann.id })
            e.preventDefault()
            return
          }
        }
      } catch {
        // ignore
      }
    }
    // Use capture so we intercept events before native handlers (prevents browser context menu)
    document.addEventListener('contextmenu', handleContext, true)
    document.addEventListener('dblclick', handleDbl, true)
    return () => {
      document.removeEventListener('contextmenu', handleContext, true)
      document.removeEventListener('dblclick', handleDbl, true)
    }
  }, [viewer, annotations])

  return (
    <div className="pointer-events-none absolute inset-0 z-[15]">
      <svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100" className="absolute left-0 top-0">
        {pathD && (
          <path d={pathD} fill="#ef444480" stroke="#ef4444" strokeWidth="0.6" />
        )}
        {Array.from(annPaths.entries()).map(([id, d]) => {
          const ann = annotations.find((a) => a.id === id)
          const color = ann?.color || '#ef4444'
          const isSelected = id === selectedAnnotationId
          return (
            <path
              key={id}
              d={d}
              fill="none"
              stroke={color}
              strokeWidth={isSelected ? '1.2' : '0.5'}
              style={{ pointerEvents: 'none' }}
            />
          )
        })}
        {/* Saved measurement annotations */}
        {Array.from(measLines.entries()).map(([id, { pts: mp, distUm }]) => {
          const mx = (mp[0].x + mp[1].x) / 2
          const my = (mp[0].y + mp[1].y) / 2
          const ddx = mp[1].x - mp[0].x
          const ddy = mp[1].y - mp[0].y
          let aD = Math.atan2(ddy, ddx) * (180 / Math.PI)
          if (aD > 90) aD -= 180
          if (aD < -90) aD += 180
          const lbl = distUm >= 1000 ? `${(distUm / 1000).toFixed(2)} mm` : `${distUm.toFixed(1)} \u00B5m`
          const isSel = id === selectedAnnotationId
          const lineColor = isSel ? '#4ade80' : '#22c55e'
          return (
            <g key={id}>
              <line x1={mp[0].x} y1={mp[0].y} x2={mp[1].x} y2={mp[1].y}
                stroke={lineColor} strokeWidth={isSel ? '0.8' : '0.5'} strokeDasharray="1.5,1" />
              <circle cx={mp[0].x} cy={mp[0].y} r={0.6} fill={lineColor} />
              <circle cx={mp[1].x} cy={mp[1].y} r={0.6} fill={lineColor} />
          <g transform={`translate(${mx}, ${my}) rotate(${aD})`}>
                <rect x={-lbl.length * 0.9} y={-3.2} width={lbl.length * 1.8} height={6}
                  rx={3} fill="rgba(0,0,0,0.75)" />
                <text x={0} y={0} textAnchor="middle" dominantBaseline="central"
                  fill="#fff" fontSize="3.2" fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial" fontWeight="700">
                  {lbl}
                </text>
              </g>
            </g>
          )
        })}
        {/* Live in-progress measurement */}
        {showMeasurement && measPts.length === 2 && (() => {
          const mx = (measPts[0].x + measPts[1].x) / 2
          const my = (measPts[0].y + measPts[1].y) / 2
          const dx = measPts[1].x - measPts[0].x
          const dy = measPts[1].y - measPts[0].y
          let angleDeg = Math.atan2(dy, dx) * (180 / Math.PI)
          if (angleDeg > 90) angleDeg -= 180
          if (angleDeg < -90) angleDeg += 180
          const label = measurementUm != null
            ? (measurementUm >= 1000 ? `${(measurementUm / 1000).toFixed(2)} mm` : `${measurementUm.toFixed(1)} \u00B5m`)
            : ''
          return (
            <g>
              {/* Line */}
              <line
                x1={measPts[0].x}
                y1={measPts[0].y}
                x2={measPts[1].x}
                y2={measPts[1].y}
                stroke="#22c55e"
                strokeWidth="0.5"
                strokeDasharray="1.5,1"
              />
              {/* End caps */}
              <circle cx={measPts[0].x} cy={measPts[0].y} r={0.6} fill="#22c55e" />
              <circle cx={measPts[1].x} cy={measPts[1].y} r={0.6} fill="#22c55e" />
              {/* Label background + text on top of the line */}
          <g transform={`translate(${mx}, ${my}) rotate(${angleDeg})`}>
                <rect
                  x={-label.length * 0.9}
                  y={-3.2}
                  width={label.length * 1.8}
                  height={6}
                  rx={3}
                  fill="rgba(0,0,0,0.75)"
                />
                <text
                  x={0}
                  y={0}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#fff"
                  fontSize="3.2"
                  fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial"
                  fontWeight="700"
                >
                  {label}
                </text>
              </g>
            </g>
          )
        })()}
      </svg>
      {/* Context menu for annotation actions */}
      {contextMenu.visible && contextMenu.annId && (() => {
        const left = contextMenu.x
        const top = contextMenu.y
        return (
          <div
            className="absolute z-50 rounded bg-white shadow-lg border"
            style={{
              left: `${left}px`,
              top: `${top}px`,
              transform: 'translate(-6px, -6px)',
              minWidth: 160,
              pointerEvents: 'auto',
            }}
            onMouseLeave={() => setContextMenu({ visible: false, x: 0, y: 0, annId: null })}
          >
            <div className="px-3 py-2 text-xs font-semibold text-slate-600">Run Algos</div>
            <button
              className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50"
              onClick={async () => {
                await runPredictionForAnnotation('cellpose-sam')
              }}
            >
              Cellpose-SAM (Cell Count)
            </button>
            <button
              className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50"
              onClick={async () => {
                await runPredictionForAnnotation('watershed')
              }}
            >
              Watershed (Cell Count)
            </button>
            <button
              className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50"
              onClick={async () => {
                await runPredictionForAnnotation('voronoi')
              }}
            >
              Voronoi (blob)
            </button>
            <button
              className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50"
              onClick={async () => {
                await runPredictionForAnnotation('voronoi-cv')
              }}
            >
              Voronoi (OpenCV)
            </button>
          </div>
        )
      })()}

      {/* Modal popup showing result summary */}
      { (resultSummary && resultSummary.pending) && (
        <div className="fixed inset-0 z-60 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => { setResultSummary(null) }} />
          <div className="relative z-70 max-w-lg rounded bg-white p-4 shadow-lg">
            <h3 className="mb-2 text-sm font-semibold">Pending Prediction</h3>
            <div className="text-sm text-slate-600 mb-3">A prediction has been created but not started.</div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded border px-3 py-1 text-sm"
                onClick={() => {
                  if (!resultSummary?.prediction_id) { setResultSummary(null); return }
                  predictionsApi.delete(resultSummary.prediction_id).catch(() => {})
                  setResultSummary(null)
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded bg-emerald-600 px-3 py-1 text-sm text-white"
                onClick={async () => {
                  if (!resultSummary?.prediction_id) return
                  const pid = resultSummary.prediction_id
                  try {
                    await predictionsApi.start(pid)
                    let status = 'pending'
                    while (status === 'pending' || status === 'running') {
                      // eslint-disable-next-line no-await-in-loop
                      const r = await predictionsApi.get(pid)
                      status = r.data.status
                      if (status === 'completed' || status === 'failed' || status === 'cancelled') {
                        setResultSummary(r.data.result_summary)
                        break
                      }
                      // eslint-disable-next-line no-await-in-loop
                      await new Promise((res) => setTimeout(res, 1000))
                    }
                  } catch (err) {
                    setResultSummary({ error: (err as any).message ?? String(err) })
                  }
                }}
              >
                Start
              </button>
            </div>
          </div>
        </div>
      )}
      {resultSummary && (
        <div className="fixed inset-0 z-60 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setResultSummary(null)} />
          <div className="relative z-70 max-w-lg rounded bg-white p-4 shadow-lg">
            <h3 className="mb-2 text-sm font-semibold">Cell Count Result</h3>
            <div className="text-sm text-slate-700 mb-2">
              {resultSummary.error ? (
                <><strong>Error:</strong> {resultSummary.error}</>
              ) : (
                <><strong>Total cells:</strong> {resultSummary.total_objects ?? 0}</>
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                className="rounded bg-emerald-600 px-3 py-1 text-white text-sm"
                onClick={() => setResultSummary(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
