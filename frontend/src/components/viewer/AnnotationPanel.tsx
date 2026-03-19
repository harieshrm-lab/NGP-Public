import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { predictionsApi } from '../../api/client'
import type { AnnotationResponse } from '../../api/client'
import { getClassColor, getLabelForClass } from './PredictionOverlay'

const getCellColor = getClassColor
const getCellLabel = getLabelForClass

const ALGORITHM_OPTIONS: { id: string; label: string; desc: string }[] = [
  { id: 'histoplus', label: 'HistoPLUS (CellViT)', desc: 'AI cell type classification (tumor, lymphocyte, etc.)' },
  { id: 'gigatime', label: 'GigaTIME', desc: 'Virtual mIF (23-channel proteomics) from H&E' },
  { id: 'cellpose-sam', label: 'Cellpose-SAM', desc: 'Deep learning cell segmentation' },
  { id: 'watershed', label: 'Watershed', desc: 'Classical watershed segmentation' },
  { id: 'voronoi-cv', label: 'Voronoi', desc: 'Fast centroid detection (OpenCV)' },
  { id: 'ki67', label: 'Ki67 index', desc: 'H-DAB positive/negative nuclei' },
]

const PRESET_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4',
  '#3b82f6', '#8b5cf6', '#ec4899', '#f1f5f9',
]

const TYPE_LABELS: Record<string, string> = {
  polygon: 'Poly',
  rectangle: 'Region',
  freehand: 'Brush',
  measure: 'Meas.',
}

const STATUS_CONFIG: Record<string, { label: string; color: string; dot: string }> = {
  completed: { label: 'Done', color: 'text-emerald-400', dot: 'bg-emerald-400' },
  running: { label: 'Running', color: 'text-blue-400', dot: 'bg-blue-400' },
  pending: { label: 'Pending', color: 'text-amber-400', dot: 'bg-amber-400' },
  failed: { label: 'Failed', color: 'text-red-400', dot: 'bg-red-400' },
  cancelled: { label: 'Cancelled', color: 'text-slate-500', dot: 'bg-slate-500' },
  cancel_requested: { label: 'Stopping…', color: 'text-amber-400', dot: 'bg-amber-300' },
}

interface PredictionItem {
  id: string
  model_name?: string | null
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'cancel_requested'
  created_at: string
  progress?: string | null
  result_summary?: {
    total_objects?: number
    ki67_index?: number
    class_counts?: Record<string, number>
    error?: string
    traceback?: string
    note?: string
    channels?: string[]
    stats?: Record<string, { mean?: number; p50?: number; p95?: number }>
    heatmaps?: Record<string, string>
  } | null
  logs?: string | null
}

interface AnnotationPanelProps {
  annotations: AnnotationResponse[]
  visibleIds: Set<string>
  allVisible: boolean
  onToggleAnnotation: (id: string) => void
  onToggleAll: () => void
  onSelectAnnotation: (ann: AnnotationResponse) => void
  onDeleteAnnotation: (id: string) => void
  onUpdateAnnotation: (id: string, data: { label?: string; color?: string; opacity?: number }) => void
  selectedAnnotationId: string | null
  onSetSelected: (id: string | null) => void
  slideWidth: number
  slideHeight: number
  slideId: string
  predictions: PredictionItem[]
  predictionVisibleIds: Set<string>
  onTogglePrediction: (id: string) => void
  predictionOpacity: number
  onPredictionOpacityChange: (v: number) => void
  onDeletePrediction: (id: string) => void
  onNavigateToPrediction?: (predictionId: string) => void
  focusedPredictionId: string | null
  gigatimeRenderMode?: 'mif' | 'overlay'
  onFocusPrediction: (id: string | null) => void
  annotationIdsToDelete: Set<string>
  onAnnotationIdsToDeleteChange: (ids: Set<string>) => void
  onBatchDeleteAnnotations: () => void
}

// Icon components
const EyeIcon = ({ visible }: { visible: boolean }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    {visible ? (
      <>
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ) : (
      <>
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </>
    )}
  </svg>
)

const ChevronIcon = ({ open }: { open: boolean }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
    style={{ transition: 'transform 0.15s', transform: open ? 'rotate(90deg)' : 'rotate(0deg)' }}>
    <path d="M9 18l6-6-6-6" />
  </svg>
)

const TrashIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  </svg>
)

export default function AnnotationPanel({
  annotations,
  visibleIds,
  allVisible,
  onToggleAnnotation,
  onToggleAll,
  onSelectAnnotation,
  onDeleteAnnotation,
  onUpdateAnnotation,
  selectedAnnotationId,
  onSetSelected,
  slideId,
  predictions,
  predictionVisibleIds,
  onTogglePrediction,
  predictionOpacity,
  onPredictionOpacityChange,
  onDeletePrediction,
  onNavigateToPrediction,
  focusedPredictionId,
  gigatimeRenderMode = 'mif',
  onFocusPrediction,
  annotationIdsToDelete,
  onAnnotationIdsToDeleteChange,
  onBatchDeleteAnnotations,
}: AnnotationPanelProps) {
  const queryClient = useQueryClient()

  const [collapsed, setCollapsed] = useState(false)
  const [activeTab, setActiveTab] = useState<'annotations' | 'analysis'>('annotations')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLabel, setEditLabel] = useState('')
  const [colorPickerId, setColorPickerId] = useState<string | null>(null)
  const [selectedAlgo, setSelectedAlgo] = useState<Record<string, string>>({})

  // AI run state
  const [runResult, setRunResult] = useState<{ pending?: boolean; prediction_id?: string; error?: string; total?: number } | null>(null)
  const [isPollingRun, setIsPollingRun] = useState(false)
  const [runningPredictionId, setRunningPredictionId] = useState<string | null>(null)
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const cancelPredictionMutation = useMutation({
    mutationFn: (id: string) => predictionsApi.cancel(id),
  })

  // Annotation editing handlers
  const handleStartRename = useCallback((ann: AnnotationResponse, e: React.MouseEvent) => {
    e.stopPropagation()
    setEditingId(ann.id)
    setEditLabel(ann.label || '')
  }, [])

  const handleFinishRename = useCallback((id: string) => {
    if (editLabel.trim()) onUpdateAnnotation(id, { label: editLabel.trim() })
    setEditingId(null)
  }, [editLabel, onUpdateAnnotation])

  const handleDelete = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    onDeleteAnnotation(id)
    if (selectedAnnotationId === id) onSetSelected(null)
    if (expandedId === id) setExpandedId(null)
    onAnnotationIdsToDeleteChange(new Set([...annotationIdsToDelete].filter((x) => x !== id)))
  }, [onDeleteAnnotation, selectedAnnotationId, onSetSelected, expandedId, annotationIdsToDelete, onAnnotationIdsToDeleteChange])

  const handleColorChange = useCallback((id: string, color: string) => {
    onUpdateAnnotation(id, { color })
    setColorPickerId(null)
  }, [onUpdateAnnotation])

  // Run AI prediction
  const runPrediction = async (ann: AnnotationResponse, modelId: string) => {
    try {
      setRunResult(null)
      const createRes = await predictionsApi.create({
        slide_id: ann.slide_id,
        model_id: modelId,
        region_geojson: ann.geojson,
        parameters: modelId.toLowerCase() === 'gigatime' ? { render_mode: gigatimeRenderMode } : undefined,
      })
      const predId = createRes.data.id
      setRunningPredictionId(predId)
      setIsPollingRun(false)
      setRunResult({ pending: true, prediction_id: predId })
    } catch (err) {
      setRunResult({ error: (err as Error).message ?? String(err) })
    }
  }

  const startAndPollPrediction = async (predId: string) => {
    try {
      await predictionsApi.start(predId)
      setIsPollingRun(true)
      setRunResult(null)
      if (pollingRef.current) clearInterval(pollingRef.current)
      pollingRef.current = setInterval(async () => {
        try {
          const res = await predictionsApi.get(predId)
          const p = res.data
          if (p.status === 'completed') {
            clearInterval(pollingRef.current!)
            pollingRef.current = null
            setIsPollingRun(false)
            setRunResult({ total: p.result_summary?.total_objects ?? 0 })
            queryClient.invalidateQueries({ queryKey: ['predictions', slideId] })
            queryClient.invalidateQueries({ queryKey: ['annotations', slideId] })
          } else if (p.status === 'failed' || (p.status as string) === 'cancelled') {
            clearInterval(pollingRef.current!)
            pollingRef.current = null
            setIsPollingRun(false)
            const summary = p.result_summary as { error?: string; traceback?: string } | null | undefined
            const errMsg = (p.status as string) === 'cancelled'
              ? 'Cancelled by user'
              : (summary?.error ?? `Analysis ${p.status}`)
            setRunResult({ error: errMsg })
            queryClient.invalidateQueries({ queryKey: ['predictions', slideId] })
          }
        } catch {}
      }, 2500)
    } catch (err) {
      setIsPollingRun(false)
      setRunResult({ error: (err as Error).message ?? String(err) })
    }
  }

  useEffect(() => () => { if (pollingRef.current) clearInterval(pollingRef.current) }, [])

  // Build parent/child tree for grouping
  const parentMap = (() => {
    const m = new Map<string | null, AnnotationResponse[]>()
    annotations.forEach((a) => {
      const key = (a as AnnotationResponse & { parent_id?: string | null }).parent_id ?? null
      if (!m.has(key)) m.set(key, [])
      m.get(key)!.push(a)
    })
    return m
  })()
  const topLevel = parentMap.get(null) || []

  const completedPredictions = predictions.filter((p) => p.status === 'completed')
  const activePredictions = predictions.filter((p) => p.status === 'running' || p.status === 'pending')
  const totalCells = completedPredictions.reduce((s, p) => s + (p.result_summary?.total_objects ?? 0), 0)
  const focusedPrediction = focusedPredictionId ? predictions.find((p) => p.id === focusedPredictionId) : null
  const displayTotal = focusedPrediction?.result_summary?.total_objects ?? totalCells
  const isFocusedRegion = !!focusedPredictionId

  return (
    <>
      {/* Panel */}
      <div
        className={`absolute right-3 top-14 z-20 flex flex-col rounded-xl bg-slate-900 shadow-xl transition-all duration-200 ${
          collapsed ? 'w-10' : 'w-80'
        }`}
        style={{ maxHeight: 'calc(100% - 7rem)', border: '1px solid rgba(255,255,255,0.12)' }}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center border-b border-slate-700/40 px-2 py-2">
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
            title={collapsed ? 'Expand panel' : 'Collapse panel'}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              {collapsed ? <path d="M9 18l6-6-6-6" /> : <path d="M15 18l-6-6 6-6" />}
            </svg>
          </button>

          {!collapsed && (
            <div className="flex flex-1 items-center gap-1 px-1">
              {/* Tabs */}
              <button
                type="button"
                onClick={() => setActiveTab('annotations')}
                className={`flex-1 rounded-md py-1 text-[11px] font-semibold transition-all ${
                  activeTab === 'annotations'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                Annotations
                {topLevel.length > 0 && (
                  <span className={`ml-1 rounded-full px-1.5 text-[9px] font-bold ${activeTab === 'annotations' ? 'bg-blue-500 text-white' : 'bg-slate-700 text-slate-400'}`}>
                    {topLevel.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('analysis')}
                className={`flex-1 rounded-md py-1 text-[11px] font-semibold transition-all ${
                  activeTab === 'analysis'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                AI Analysis
                {activePredictions.length > 0 && (
                  <span className="ml-1 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-blue-500 text-[8px] font-bold text-white">
                    {activePredictions.length}
                  </span>
                )}
              </button>
            </div>
          )}
        </div>

        {collapsed ? null : (
          <div className="flex-1 overflow-y-auto">
            {/* ── ANNOTATIONS TAB ── */}
            {activeTab === 'annotations' && (
              <>
                {/* Toolbar row: show/hide all, batch delete */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 px-3 py-2">
                  <span className="text-xs font-semibold text-slate-400">
                    {annotations.length} annotation{annotations.length !== 1 ? 's' : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    {annotationIdsToDelete.size > 0 && (
                      <button
                        type="button"
                        onClick={onBatchDeleteAnnotations}
                        className="rounded-md bg-red-900/60 px-2 py-1 text-xs font-medium text-red-300 hover:bg-red-900"
                      >
                        Delete {annotationIdsToDelete.size} selected
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onToggleAll}
                      className="rounded-md px-2 py-1 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-white"
                    >
                      {allVisible ? 'Hide all' : 'Show all'}
                    </button>
                  </div>
                </div>

                {topLevel.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-800">
                      <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-slate-600">
                        <path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-400">No annotations yet</p>
                      <p className="mt-0.5 text-[11px] text-slate-600">Select a tool from the left to start annotating</p>
                    </div>
                  </div>
                ) : (
                  <ul className="py-1">
                    {topLevel.map((ann) => {
                      const children = parentMap.get(ann.id) || []
                      const isVisible = visibleIds.has(ann.id)
                      const isSelected = selectedAnnotationId === ann.id
                      const isExpanded = expandedId === ann.id
                      const label = ann.label || `Annotation ${ann.id.slice(0, 6)}`
                      const typeLabel = TYPE_LABELS[ann.annotation_type || ''] ?? 'Ann.'
                      const algo = selectedAlgo[ann.id] ?? 'cellpose-sam'

                      return (
                        <li key={ann.id} className="mx-1.5 mb-0.5">
                          {/* Main row */}
                          <div
                            className={`flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 transition-all ${
                              isSelected
                                ? 'bg-blue-600/20 ring-1 ring-blue-500/30'
                                : 'hover:bg-slate-800/70'
                            }`}
                            onClick={() => {
                              onSetSelected(ann.id)
                              onSelectAnnotation(ann)
                              setExpandedId(isExpanded ? null : ann.id)
                            }}
                          >
                            {/* Batch-delete checkbox */}
                            <input
                              type="checkbox"
                              checked={annotationIdsToDelete.has(ann.id)}
                              onChange={(e) => {
                                e.stopPropagation()
                                const next = new Set(annotationIdsToDelete)
                                if (e.target.checked) next.add(ann.id)
                                else next.delete(ann.id)
                                onAnnotationIdsToDeleteChange(next)
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className="h-4 w-4 rounded border-slate-600 accent-blue-500"
                              title="Select for batch delete"
                            />
                            {/* Visibility toggle */}
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); onToggleAnnotation(ann.id) }}
                              className={`shrink-0 rounded-md p-1 transition-colors ${
                                isVisible ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-400'
                              }`}
                              title={isVisible ? 'Hide' : 'Show'}
                            >
                              <EyeIcon visible={isVisible} />
                            </button>

                            {/* Color dot */}
                            <span
                              className="h-3 w-3 shrink-0 rounded-full border border-white/20 shadow-sm"
                              style={{ backgroundColor: ann.color }}
                            />

                            {/* Label */}
                            {editingId === ann.id ? (
                              <input
                                autoFocus
                                title="Annotation label"
                                aria-label="Annotation label"
                                value={editLabel}
                                onChange={(e) => setEditLabel(e.target.value)}
                                onBlur={() => handleFinishRename(ann.id)}
                                onKeyDown={(e) => { if (e.key === 'Enter') handleFinishRename(ann.id); if (e.key === 'Escape') setEditingId(null) }}
                                onClick={(e) => e.stopPropagation()}
                                className="flex-1 rounded bg-slate-700 px-1.5 py-0.5 text-xs text-white outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            ) : (
                              <span
                                className="flex-1 truncate text-sm font-medium text-slate-200"
                                title={label}
                                onDoubleClick={(e) => handleStartRename(ann, e)}
                              >
                                {label}
                              </span>
                            )}

                            {/* Type badge */}
                            <span className="shrink-0 rounded-md bg-slate-700/80 px-1.5 py-0.5 text-[9px] font-medium text-slate-400">
                              {typeLabel}
                            </span>

                            {/* Expand chevron */}
                            <span className="shrink-0 text-slate-600">
                              <ChevronIcon open={isExpanded} />
                            </span>
                          </div>

                          {/* Expanded details */}
                          {isExpanded && (
                            <div className="mx-1 mb-1 rounded-lg bg-slate-800/60 px-3 py-3">
                              {/* Opacity */}
                              <div className="mb-3">
                                <div className="mb-1 flex items-center justify-between">
                                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Opacity</span>
                                  <span className="text-[10px] text-slate-400">
                                    {Math.round(((ann as AnnotationResponse & { opacity?: number }).opacity ?? 1) * 100)}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min="0"
                                  max="1"
                                  step="0.05"
                                  value={(ann as AnnotationResponse & { opacity?: number }).opacity ?? 1}
                                  onChange={(e) => onUpdateAnnotation(ann.id, { opacity: parseFloat(e.target.value) })}
                                  className="w-full accent-blue-500"
                                  title="Annotation opacity"
                                  aria-label="Annotation opacity"
                                  onClick={(e) => e.stopPropagation()}
                                />
                              </div>

                              {/* Run Analysis */}
                              <div className="mb-3">
                                <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                  Run Analysis
                                </span>
                                <div className="flex items-center gap-2">
                                  <select
                                    value={algo}
                                    onChange={(e) => setSelectedAlgo((prev) => ({ ...prev, [ann.id]: e.target.value }))}
                                    onClick={(e) => e.stopPropagation()}
                                    title="Select analysis algorithm"
                                    aria-label="Select analysis algorithm"
                                    className="flex-1 rounded-md bg-slate-700 px-2 py-1.5 text-[11px] text-slate-200 outline-none focus:ring-1 focus:ring-blue-500"
                                  >
                                    {ALGORITHM_OPTIONS.map((opt) => (
                                      <option key={opt.id} value={opt.id}>{opt.label}</option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); runPrediction(ann, algo) }}
                                    className="flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 active:scale-95"
                                  >
                                    Run
                                    <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                                      <path d="M8 5v14l11-7z" />
                                    </svg>
                                  </button>
                                </div>
                                <p className="mt-1 text-[9px] text-slate-600">
                                  {ALGORITHM_OPTIONS.find((o) => o.id === algo)?.desc}
                                </p>
                              </div>

                              {/* Bottom actions row */}
                              <div className="flex items-center gap-2 border-t border-slate-700/50 pt-2">
                                {/* Color picker */}
                                <div className="relative">
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); setColorPickerId(colorPickerId === ann.id ? null : ann.id) }}
                                    className="flex items-center gap-1.5 rounded-md bg-slate-700 px-2 py-1 text-[10px] text-slate-300 hover:bg-slate-600"
                                  >
                                    <span className="h-3 w-3 rounded-full border border-white/20" style={{ backgroundColor: ann.color }} />
                                    Color
                                  </button>
                                  {colorPickerId === ann.id && (
                                    <div
                                      className="absolute left-0 top-full z-50 mt-1 flex flex-wrap gap-1 rounded-lg bg-slate-800 p-2 shadow-xl ring-1 ring-slate-700"
                                      style={{ width: 132 }}
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      {PRESET_COLORS.map((c) => (
                                        <button
                                          key={c}
                                          type="button"
                                          onClick={() => handleColorChange(ann.id, c)}
                                          className={`h-6 w-6 rounded-full border-2 transition-transform hover:scale-110 ${ann.color === c ? 'border-white' : 'border-transparent'}`}
                                          style={{ backgroundColor: c }}
                                          title={c}
                                        />
                                      ))}
                                    </div>
                                  )}
                                </div>

                                {/* Rename */}
                                <button
                                  type="button"
                                  onClick={(e) => handleStartRename(ann, e)}
                                  className="flex items-center gap-1.5 rounded-md bg-slate-700 px-2 py-1 text-[10px] text-slate-300 hover:bg-slate-600"
                                >
                                  <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                  </svg>
                                  Rename
                                </button>

                                {/* Delete */}
                                <button
                                  type="button"
                                  onClick={(e) => handleDelete(ann.id, e)}
                                  className="ml-auto flex items-center gap-1.5 rounded-md bg-red-900/40 px-2 py-1 text-[10px] text-red-400 hover:bg-red-900/70"
                                >
                                  <TrashIcon />
                                  Delete
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Child annotations (cell detections) — collapsed summary */}
                          {children.length > 0 && !isExpanded && (
                            <div className="ml-6 mb-1 rounded-md bg-slate-800/40 px-2.5 py-1.5">
                              <span className="text-[10px] text-slate-500">
                                {children.length} detected cells
                              </span>
                            </div>
                          )}
                          {/* Child list when expanded */}
                          {children.length > 0 && isExpanded && (
                            <div className="ml-6 mb-1 max-h-40 overflow-y-auto rounded-md bg-slate-800/40">
                              <div className="px-2.5 py-1 border-b border-slate-700/40">
                                <span className="text-[10px] font-semibold text-slate-500">{children.length} detected cells</span>
                              </div>
                              {children.slice(0, 100).map((child) => {
                                const isVisibleC = visibleIds.has(child.id)
                                return (
                                  <div key={child.id} className="flex items-center gap-2 px-2.5 py-1">
                                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: child.color }} />
                                    <span className="flex-1 truncate text-[10px] text-slate-400">{child.label || 'cell'}</span>
                                    <button
                                      type="button"
                                      onClick={() => onToggleAnnotation(child.id)}
                                      className="text-slate-600 hover:text-slate-300"
                                      title={isVisibleC ? 'Hide cell' : 'Show cell'}
                                      aria-label={isVisibleC ? 'Hide cell' : 'Show cell'}
                                    >
                                      <EyeIcon visible={isVisibleC} />
                                    </button>
                                  </div>
                                )
                              })}
                              {children.length > 100 && (
                                <p className="px-2.5 py-1 text-[10px] text-slate-600">+{children.length - 100} more…</p>
                              )}
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </>
            )}

            {/* ── AI ANALYSIS TAB ── */}
            {activeTab === 'analysis' && (
              <div className="flex flex-col">
                {/* Summary header: show focused region or total */}
                {(displayTotal > 0 || isFocusedRegion) && (
                  <div className="flex items-center gap-3 border-b border-slate-700 bg-slate-800/80 px-3 py-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-900/70">
                      <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2">
                        <circle cx="12" cy="12" r="10" />
                        <path d="M9 12l2 2 4-4" />
                      </svg>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-semibold text-white">{displayTotal.toLocaleString()} cells</p>
                      <p className="text-xs text-slate-400">
                        {isFocusedRegion ? 'In selected region' : 'Total across all runs'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Global overlay opacity */}
                {predictions.length > 0 && (
                  <div className="border-b border-slate-800/60 px-3 py-2.5">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Overlay Opacity</span>
                      <span className="text-[10px] text-slate-400">{Math.round(predictionOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={predictionOpacity}
                      onChange={(e) => onPredictionOpacityChange(parseFloat(e.target.value))}
                      className="w-full accent-blue-500"
                      title="AI overlay opacity"
                      aria-label="AI overlay opacity"
                    />
                  </div>
                )}

                {/* Predictions list */}
                {predictions.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-800">
                      <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-slate-600">
                        <circle cx="12" cy="12" r="10" /><path d="M12 8v4l3 3" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-400">No analysis runs yet</p>
                      <p className="mt-0.5 text-[11px] text-slate-600">Select an annotation, then click Run to analyze</p>
                    </div>
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-800/60">
                    {[...predictions].reverse().map((p) => {
                      const cfg = STATUS_CONFIG[p.status] ?? STATUS_CONFIG.failed
                      const isVisible = predictionVisibleIds.has(p.id)
                      const ts = new Date(p.created_at)
                      const timeStr = ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                      const dateStr = ts.toLocaleDateString([], { month: 'short', day: 'numeric' })
                      return (
                        <li
                          key={p.id}
                          className={`cursor-pointer px-3 py-3 ${focusedPredictionId === p.id ? 'bg-slate-800/90 ring-1 ring-cyan-500/40' : ''}`}
                          onClick={() => {
                            onFocusPrediction(p.id)
                            if (p.status === 'completed' && onNavigateToPrediction) onNavigateToPrediction(p.id)
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              onFocusPrediction(p.id)
                              if (p.status === 'completed' && onNavigateToPrediction) onNavigateToPrediction(p.id)
                            }
                          }}
                        >
                          {/* Row 1: Icon + metadata + actions — no tags here */}
                          <div className="flex items-start gap-2.5">
                            {p.status === 'completed' ? (
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); onTogglePrediction(p.id) }}
                                className={`mt-0.5 shrink-0 rounded-md p-1 transition-colors ${
                                  isVisible ? 'bg-blue-600/30 text-blue-300' : 'bg-slate-800 text-slate-600'
                                } hover:bg-blue-600/40`}
                                title={isVisible ? 'Hide overlay' : 'Show overlay'}
                              >
                                <EyeIcon visible={isVisible} />
                              </button>
                            ) : (
                              <div className="mt-0.5 shrink-0 flex h-6 w-6 items-center justify-center">
                                {(p.status === 'running' || p.status === 'pending') ? (
                                  <svg className="h-4 w-4 animate-spin text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <circle cx="12" cy="12" r="10" strokeDasharray="31" strokeDashoffset="10" />
                                  </svg>
                                ) : (
                                  <span className={`h-2.5 w-2.5 rounded-full ${cfg.dot}`} />
                                )}
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline gap-2">
                                <span className="truncate text-sm font-semibold text-slate-100">{p.model_name ?? 'Model'}</span>
                                <span className={`shrink-0 text-xs font-semibold uppercase ${cfg.color}`}>{cfg.label}</span>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                                <span>{dateStr} · {timeStr}</span>
                                {p.status === 'completed' && p.result_summary?.total_objects != null && (
                                  <span className="font-semibold text-slate-300">
                                    {p.result_summary.total_objects.toLocaleString()} cells
                                  </span>
                                )}
                                {p.status === 'completed' && (p.model_name ?? '').toLowerCase() === 'ki67' && p.result_summary?.ki67_index != null && (
                                  <span className="font-semibold text-amber-400">Ki67: {p.result_summary.ki67_index}%</span>
                                )}
                                {p.status === 'completed' && (p.model_name ?? '').toLowerCase() === 'ki67' && p.result_summary?.class_counts && (
                                  <span className="text-slate-400">
                                    +{String(p.result_summary.class_counts.positive ?? 0)} / −{String(p.result_summary.class_counts.negative ?? 0)}
                                  </span>
                                )}
                              </div>
                              {p.status === 'failed' && (p.result_summary as { error?: string } | null)?.error && (
                                <p className="mt-1 text-xs text-red-400 truncate" title={(p.result_summary as { error?: string }).error}>
                                  {(p.result_summary as { error?: string }).error}
                                </p>
                              )}
                              {p.status === 'completed' && (p.result_summary?.total_objects ?? 0) === 0 && (p.result_summary as { note?: string })?.note && (
                                <p className="mt-1 text-xs text-amber-400" title={(p.result_summary as { note?: string }).note}>
                                  {(p.result_summary as { note?: string }).note}
                                </p>
                              )}
                              {(p.status === 'running' || p.status === 'pending') && (
                                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-700">
                                  {p.progress != null && p.progress !== '' ? (
                                    <div
                                      className="h-1 rounded-full bg-blue-500 transition-[width] duration-300"
                                      style={{ width: `${Math.max(0, Math.min(100, Number(p.progress) || 0))}%` }}
                                    />
                                  ) : (
                                    <div className="h-1 w-1/3 animate-[progress_1.5s_ease-in-out_infinite] rounded-full bg-blue-500" />
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex shrink-0 flex-col gap-1" onClick={(e) => e.stopPropagation()}>
                              {p.status === 'completed' && onNavigateToPrediction && (
                                <button
                                  type="button"
                                  onClick={() => onNavigateToPrediction(p.id)}
                                  className="rounded-md bg-cyan-900/40 px-2 py-0.5 text-xs font-semibold text-cyan-400 hover:bg-cyan-900/70"
                                  title="Navigate to region"
                                >
                                  Go to
                                </button>
                              )}
                              {(p.status === 'running' || p.status === 'pending') && (
                                <button
                                  type="button"
                                  onClick={() => cancelPredictionMutation.mutate(p.id)}
                                  className="rounded-md bg-amber-900/40 px-2 py-0.5 text-xs font-semibold text-amber-400 hover:bg-amber-900/70"
                                  title="Stop analysis"
                                >
                                  Stop
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onDeletePrediction(p.id)}
                                className="rounded-md p-1 text-slate-500 hover:bg-red-900/30 hover:text-red-400"
                                title="Remove"
                              >
                                <TrashIcon />
                              </button>
                            </div>
                          </div>

                          {/* Row 2: Cell type tags — full width, own row so no overlap */}
                          {p.status === 'completed' && p.result_summary?.class_counts && Object.keys(p.result_summary.class_counts).length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-700/60 pt-2">
                              {Object.entries(p.result_summary.class_counts as Record<string, number>)
                                .sort(([, a], [, b]) => (b as number) - (a as number))
                                .map(([cls, count]) => {
                                  const color = getCellColor(cls)
                                  return (
                                    <span
                                      key={cls}
                                      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium"
                                      style={{ backgroundColor: `${color}28`, color, border: `1px solid ${color}66` }}
                                    >
                                      <span className="inline-block h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                                      {getCellLabel(cls)} {count}
                                    </span>
                                  )
                                })}
                            </div>
                          )}

                          {/* Row 2 (GigaTIME): heatmap links + quick stats */}
                          {p.status === 'completed' && (p.model_name ?? '').toLowerCase() === 'gigatime' && p.result_summary?.heatmaps && p.result_summary?.channels && (
                            <div className="mt-2 space-y-2 border-t border-slate-700/60 pt-2">
                              <div className="flex flex-wrap gap-1.5">
                                {p.result_summary.channels.slice(0, 10).map((ch) => {
                                  const fn = p.result_summary?.heatmaps?.[ch]
                                  if (!fn) return null
                                  const url = `/api/predictions/${p.id}/gigatime/heatmaps/${fn}`
                                  const st = p.result_summary?.stats?.[ch]
                                  return (
                                    <a
                                      key={ch}
                                      href={url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="rounded-full bg-slate-800 px-2 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                                      title={st ? `${ch} mean=${st.mean?.toFixed?.(3) ?? ''}` : ch}
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      {ch}
                                    </a>
                                  )
                                })}
                              </div>
                              <div className="text-xs text-slate-400">
                                Opens heatmaps as PNG (per channel). Overlay viewer coming next.
                              </div>
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Run prediction modal (pending → start) ── */}
      {runResult?.pending && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setRunResult(null)} />
          <div className="relative z-10 w-full max-w-sm rounded-2xl bg-slate-900 p-6 shadow-2xl ring-1 ring-white/10">
            <h3 className="mb-1 text-base font-semibold text-white">Analysis Ready</h3>
            <p className="mb-4 text-sm text-slate-400">
              The analysis job has been queued. Click <strong className="text-white">Start</strong> to begin processing.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  try { if (runningPredictionId) await predictionsApi.cancel(runningPredictionId) } catch {}
                  setRunResult(null)
                  setRunningPredictionId(null)
                  queryClient.invalidateQueries({ queryKey: ['predictions', slideId] })
                }}
                className="rounded-xl bg-slate-800 px-4 py-2 text-sm text-slate-300 hover:bg-slate-700"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={() => {
                  if (runningPredictionId) {
                    setRunResult(null)
                    startAndPollPrediction(runningPredictionId)
                    setActiveTab('analysis')
                  }
                }}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
              >
                Start Analysis
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Running modal ── */}
      {isPollingRun && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
          <div className="relative z-10 w-full max-w-sm rounded-2xl bg-slate-900 p-6 shadow-2xl ring-1 ring-white/10">
            <div className="mb-4 flex items-center gap-3">
              <svg className="h-8 w-8 animate-spin text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" strokeDasharray="31" strokeDashoffset="10" />
              </svg>
              <div>
                <h3 className="text-base font-semibold text-white">Analyzing…</h3>
                <p className="text-sm text-slate-400">Processing image region</p>
              </div>
            </div>
            <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-700">
              {(() => {
                const running = runningPredictionId ? predictions.find((p) => p.id === runningPredictionId) : null
                const pct = running?.progress != null && running.progress !== '' ? Math.max(0, Math.min(100, Number(running.progress) || 0)) : null
                return pct != null ? (
                  <div
                    className="h-1.5 rounded-full bg-blue-500 transition-[width] duration-300"
                    style={{ width: `${pct}%` }}
                  />
                ) : (
                  <div className="h-1.5 animate-[progress_1.5s_ease-in-out_infinite] rounded-full bg-blue-500" style={{ width: '40%' }} />
                )
              })()}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={async () => {
                  if (pollingRef.current) clearInterval(pollingRef.current)
                  try { if (runningPredictionId) await predictionsApi.cancel(runningPredictionId) } catch {}
                  setIsPollingRun(false)
                  setRunningPredictionId(null)
                  setRunResult({ error: 'Cancelled by user' })
                }}
                className="rounded-xl bg-red-900/50 px-4 py-2 text-sm font-semibold text-red-300 hover:bg-red-900/80"
              >
                Stop Analysis
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Result modal ── */}
      {runResult && !runResult.pending && !isPollingRun && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setRunResult(null)} />
          <div className="relative z-10 w-full max-w-sm rounded-2xl bg-slate-900 p-6 shadow-2xl ring-1 ring-white/10">
            {runResult.error ? (
              <>
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-red-900/50">
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" />
                  </svg>
                </div>
                <h3 className="mb-1 text-base font-semibold text-white">Analysis Error</h3>
                <p className="mb-4 max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-sm text-slate-400">{runResult.error}</p>
              </>
            ) : (
              <>
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-900/50">
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" /><path d="M9 12l2 2 4-4" />
                  </svg>
                </div>
                <h3 className="mb-1 text-base font-semibold text-white">Analysis Complete</h3>
                <p className="mb-1 text-3xl font-bold text-emerald-400">{(runResult.total ?? 0).toLocaleString()}</p>
                <p className="mb-4 text-sm text-slate-400">
                  cells detected in selected region
                  {(runResult.total ?? 0) === 0 && (
                    <span className="mt-2 block text-[11px] text-slate-500">Tip: Analysis uses a tile (up to 2048×2048 px). Draw a smaller, tissue-rich region for better detection.</span>
                  )}
                </p>
              </>
            )}
            <button
              type="button"
              onClick={() => { setRunResult(null); setActiveTab('analysis') }}
              className="w-full rounded-xl bg-slate-700 py-2 text-sm font-semibold text-white hover:bg-slate-600"
            >
              View in AI Analysis
            </button>
          </div>
        </div>
      )}

    </>
  )
}
