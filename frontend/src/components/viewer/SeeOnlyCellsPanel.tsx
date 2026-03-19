import { useCallback, useState } from 'react'
import type OpenSeadragon from 'openseadragon'
import { slidesApi } from '../../api/client'
import type { AnnotationResponse } from '../../api/client'

function getPolygonRingsFromAnnotation(ann: AnnotationResponse): number[][][] | null {
  const geojson = ann.geojson as { type?: string; geometry?: { type?: string; coordinates?: number[][][] }; coordinates?: number[][][] } | undefined
  const geom = geojson?.type === 'Feature' ? geojson.geometry : geojson
  if (!geom?.coordinates) return null
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates[0])) {
    return [geom.coordinates[0] as number[][]]
  }
  if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    return (geom.coordinates as unknown as number[][][][]).map((p) => p[0] as number[][])
  }
  return null
}

interface SeeOnlyCellsPanelProps {
  slideId: string
  viewer: OpenSeadragon.Viewer | null
  annotations: AnnotationResponse[]
  selectedAnnotationId: string | null
  onResult: (dataUrl: string | null) => void
  onClose: () => void
}

export default function SeeOnlyCellsPanel({
  slideId,
  viewer,
  annotations,
  selectedAnnotationId,
  onResult,
  onClose,
}: SeeOnlyCellsPanelProps) {
  const [normalizeBg, setNormalizeBg] = useState(true)
  const [normalizeBgScale, setNormalizeBgScale] = useState(70)
  const [pinkAdjust, setPinkAdjust] = useState(true)
  const [pinkScale, setPinkScale] = useState(0)
  const [cellsOnly, setCellsOnly] = useState(58)
  const [progressPct, setProgressPct] = useState(0)
  const [progressStep, setProgressStep] = useState('')
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(() => {
    if (!viewer) return
    const viewport = viewer.viewport
    const bounds = viewport.getBounds()
    const imageRect = viewport.viewportToImageRectangle(bounds)
    const x = Math.max(0, Math.floor(imageRect.x))
    const y = Math.max(0, Math.floor(imageRect.y))
    const w = Math.max(1, Math.ceil(imageRect.width))
    const h = Math.max(1, Math.ceil(imageRect.height))

    const drawer = (viewer as unknown as { drawer?: { canvas?: HTMLCanvasElement } }).drawer
    const canvas = drawer?.canvas
    const outWidth = canvas ? Math.min(2048, canvas.width) : 800
    const outHeight = canvas ? Math.min(2048, canvas.height) : 600

    setError(null)
    setRunning(true)
    setProgressStep('Capturing view…')
    setProgressPct(10)

    void (async () => {
      try {
        setProgressStep('Processing…')
        setProgressPct(30)

        let polygons: number[][][] | null = null
        if (selectedAnnotationId) {
          const ann = annotations.find((a) => a.id === selectedAnnotationId)
          if (ann) polygons = getPolygonRingsFromAnnotation(ann)
        }

        const { data } = await slidesApi.seeOnlyCells(slideId, {
          x,
          y,
          w,
          h,
          out_width: outWidth,
          out_height: outHeight,
          normalize_bg: normalizeBg,
          normalize_bg_scale: normalizeBgScale,
          pink_adjust: pinkAdjust,
          pink_scale: pinkScale,
          cells_only: cellsOnly,
          polygons: polygons ?? undefined,
        })

        setProgressStep('Done')
        setProgressPct(100)
        const url = URL.createObjectURL(data as Blob)
        onResult(url)
      } catch (e) {
        let errMsg = 'Processing failed'
        const res = e && typeof e === 'object' && 'response' in e ? (e as { response?: { data?: unknown; status?: number } }).response : null
        if (res?.data instanceof Blob) {
          try {
            const text = await (res.data as Blob).text()
            const json = JSON.parse(text) as { detail?: string }
            if (typeof json.detail === 'string') errMsg = json.detail
          } catch {
            if (res.status) errMsg = `Request failed (${res.status})`
          }
        } else if (typeof res?.data === 'string') {
          errMsg = res.data
        } else if (e instanceof Error) {
          errMsg = e.message
        }
        setError(errMsg)
        onResult(null)
      } finally {
        setRunning(false)
      }
    })()
  }, [slideId, viewer, annotations, selectedAnnotationId, normalizeBg, normalizeBgScale, pinkAdjust, pinkScale, cellsOnly, onResult])

  const clear = useCallback(() => {
    onResult(null)
    setProgressPct(0)
    setProgressStep('')
  }, [onResult])

  return (
    <div className="absolute right-4 top-14 z-30 w-72 rounded-xl border border-slate-200 bg-white shadow-xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h3 className="text-sm font-semibold text-slate-800">See Only Cells</h3>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          aria-label="Close"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      <div className="space-y-4 p-4">
        {selectedAnnotationId ? (
          <p className="text-xs text-indigo-600">Filter will apply only inside the selected annotation.</p>
        ) : (
          <p className="text-xs text-slate-500">Select an annotation to apply filter only inside it.</p>
        )}
        {/* Normalize BG */}
        <div className="space-y-2">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={normalizeBg}
              onChange={(e) => setNormalizeBg(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <span className="text-sm font-medium text-slate-700">Normalize BG</span>
          </label>
          <p className="text-xs text-slate-500">Push whitish background to pure white</p>
          {normalizeBg && (
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={100}
                value={normalizeBgScale}
                onChange={(e) => setNormalizeBgScale(Number(e.target.value))}
                className="h-2 flex-1 accent-indigo-600"
                aria-label="Normalize strength"
              />
              <span className="w-8 text-right text-xs text-slate-500">{normalizeBgScale}%</span>
            </div>
          )}
        </div>

        {/* Pink / rose */}
        <div className="space-y-2">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={pinkAdjust}
              onChange={(e) => setPinkAdjust(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-pink-600"
            />
            <span className="text-sm font-medium text-slate-700">Pink / rose</span>
          </label>
          <p className="text-xs text-slate-500">Left = remove pink (eosin), right = enhance</p>
          {pinkAdjust && (
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={pinkScale}
                  onChange={(e) => setPinkScale(Number(e.target.value))}
                  className="h-2 flex-1 accent-pink-600"
                  aria-label="Pink removal (left) or enhance (right)"
                />
                <span className="w-10 text-right text-xs text-slate-500">
                  {pinkScale < 100 ? `−${100 - pinkScale}` : pinkScale === 100 ? '0' : `+${pinkScale - 100}`}%
                </span>
              </div>
              <p className="text-[10px] text-slate-400">Drag left for maximum pink removal</p>
            </div>
          )}
        </div>

        {/* Cells only (remove stroma) */}
        <div className="space-y-2">
          <span className="text-sm font-medium text-slate-700">Cells only</span>
          <p className="text-xs text-slate-500">Remove stroma (light blue); keep nuclei and cells</p>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={100}
              value={cellsOnly}
              onChange={(e) => setCellsOnly(Number(e.target.value))}
              className="h-2 flex-1 accent-indigo-600"
              aria-label="Remove stroma strength"
            />
            <span className="w-8 text-right text-xs text-slate-500">{cellsOnly}</span>
          </div>
          <p className="text-[10px] text-slate-400">Higher = more stroma removed, only cells shown</p>
        </div>

        {/* Progress */}
        {(running || progressStep) && (
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-slate-600">
              <span>{progressStep}</span>
              <span>{progressPct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={run}
            disabled={running}
            className="flex-1 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {running ? 'Processing…' : 'Apply'}
          </button>
          <button
            type="button"
            onClick={clear}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Clear
          </button>
        </div>
      </div>
    </div>
  )
}
