import { useEffect, useMemo, useState } from 'react'
import type OpenSeadragon from 'openseadragon'
import type { PredictionResponse } from '../../api/client'

const EXCLUDE_CHANNELS = new Set(['TRITC', 'Cy5'])

export type GigatimeRenderMode = 'mif' | 'overlay'

interface GigatimeOverlayProps {
  viewer: OpenSeadragon.Viewer | null
  predictions: PredictionResponse[]
  visibleIds: Set<string>
  renderMode?: GigatimeRenderMode
  onRenderModeChange?: (mode: GigatimeRenderMode) => void
}

export default function GigatimeOverlay({ viewer, predictions, visibleIds, renderMode = 'mif', onRenderModeChange }: GigatimeOverlayProps) {
  const [selectedPredId, setSelectedPredId] = useState<string | null>(null)
  const [selectedChannel, setSelectedChannel] = useState<string>('DAPI')
  const [opacity, setOpacity] = useState(0.4)  // Max 0.7 for subtle mIF overlay
  const [imgViewBox, setImgViewBox] = useState<{
    x: number; y: number; width: number; height: number
  } | null>(null)

  const gigatimePreds = useMemo(
    () =>
      predictions.filter(
        (p) =>
          visibleIds.has(p.id) &&
          p.status === 'completed' &&
          (p.model_name ?? '').toLowerCase() === 'gigatime' &&
          (p.result_summary as { heatmaps?: Record<string, string> } | null)?.heatmaps,
      ),
    [predictions, visibleIds],
  )

  useEffect(() => {
    if (gigatimePreds.length > 0 && !selectedPredId) {
      setSelectedPredId(gigatimePreds[0].id)
    }
  }, [gigatimePreds, selectedPredId])

  const activePred = useMemo(
    () => gigatimePreds.find((p) => p.id === selectedPredId) ?? null,
    [gigatimePreds, selectedPredId],
  )

  const summary = activePred?.result_summary as {
    heatmaps?: Record<string, string>
    channels?: string[]
    region?: { x: number; y: number; w: number; h: number; roi_x?: number; roi_y?: number }
    stats?: Record<string, { mean?: number; min?: number; max?: number; p95?: number }>
  } | null

  const channels = useMemo(
    () => (summary?.channels ?? []).filter((c) => !EXCLUDE_CHANNELS.has(c)),
    [summary],
  )

  const heatmapUrl = useMemo(() => {
    const fn = summary?.heatmaps?.[selectedChannel]
    if (!fn || !activePred) return null
    return `/api/predictions/${activePred.id}/gigatime/heatmaps/${fn}`
  }, [activePred, selectedChannel, summary])

  useEffect(() => {
    if (!viewer || !summary?.region) {
      setImgViewBox(null)
      return
    }
    // roi_x, roi_y = top-left in WSI pixels (use x,y as fallback)
    const roi_x = summary.region.roi_x ?? summary.region.x
    const roi_y = summary.region.roi_y ?? summary.region.y
    const roi_w = summary.region.w
    const roi_h = summary.region.h

    const update = () => {
      const viewport = viewer.viewport
      const bounds = viewport.getBounds()
      // Map ROI from image coords to viewport coords, then to visible viewport space (0–100)
      // Same transform as base image — overlay follows identical scale and translation
      const tl = viewport.imageToViewportCoordinates(roi_x, roi_y)
      const br = viewport.imageToViewportCoordinates(roi_x + roi_w, roi_y + roi_h)
      const x = ((tl.x - bounds.x) / bounds.width) * 100
      const y = ((tl.y - bounds.y) / bounds.height) * 100
      const width = ((br.x - tl.x) / bounds.width) * 100
      const height = ((br.y - tl.y) / bounds.height) * 100
      setImgViewBox({ x, y, width, height })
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
  }, [viewer, summary?.region])

  if (gigatimePreds.length === 0) return null

  const st = summary?.stats?.[selectedChannel]

  return (
    <>
      {heatmapUrl && imgViewBox && (
        <div className="pointer-events-none absolute inset-0 z-[12]">
          <svg
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            viewBox="0 0 100 100"
            className="absolute left-0 top-0"
          >
            <image
              href={heatmapUrl}
              x={imgViewBox.x}
              y={imgViewBox.y}
              width={imgViewBox.width}
              height={imgViewBox.height}
              preserveAspectRatio="none"
              style={{ opacity }}
            />
          </svg>
        </div>
      )}

      <div className="absolute bottom-12 right-4 z-20 max-h-[420px] w-60 overflow-y-auto rounded-xl border border-slate-600 bg-slate-900 px-3 py-3 shadow-xl">
        <div className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-300">
          GigaTIME — virtual mIF
        </div>

        {onRenderModeChange && (
          <div className="mb-2 flex items-center gap-2">
            <span className="text-xs text-slate-400">Next run</span>
            <div className="flex rounded-md overflow-hidden border border-slate-600">
              <button
                type="button"
                onClick={() => onRenderModeChange('mif')}
                className={`px-2 py-1 text-xs font-medium ${renderMode === 'mif' ? 'bg-purple-700 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
              >
                mIF
              </button>
              <button
                type="button"
                onClick={() => onRenderModeChange('overlay')}
                className={`px-2 py-1 text-xs font-medium ${renderMode === 'overlay' ? 'bg-purple-700 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
              >
                Overlay
              </button>
            </div>
          </div>
        )}

        {gigatimePreds.length > 1 && (
          <select
            value={selectedPredId ?? ''}
            onChange={(e) => setSelectedPredId(e.target.value)}
            className="mb-2 w-full rounded bg-slate-800 px-2 py-1 text-xs text-slate-200 outline-none"
          >
            {gigatimePreds.map((p) => (
              <option key={p.id} value={p.id}>
                Run {p.id.slice(0, 6)}
              </option>
            ))}
          </select>
        )}

        <div className="mb-2 flex items-center gap-2">
          <span className="text-xs text-slate-400">Alpha</span>
          <input
            type="range"
            min={0}
            max={0.7}
            step={0.05}
            value={opacity}
            onChange={(e) => setOpacity(parseFloat(e.target.value))}
            className="flex-1 accent-purple-500"
          />
          <span className="w-8 text-right text-xs text-slate-400">{Math.round(opacity * 100)}%</span>
        </div>

        {st && (
          <div className="mb-2 rounded-lg bg-slate-800 px-2 py-1.5 text-xs text-slate-300">
            <span className="font-semibold text-slate-100">{selectedChannel}</span>
            <span className="ml-2">mean {st.mean?.toFixed(3)}</span>
            <span className="ml-2">p95 {st.p95?.toFixed(3)}</span>
          </div>
        )}

        <div className="flex flex-col gap-0.5">
          {channels.map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setSelectedChannel(ch)}
              className={`rounded-md px-2 py-1 text-left text-xs font-medium transition-colors ${
                ch === selectedChannel
                  ? 'bg-purple-700 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {ch}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
