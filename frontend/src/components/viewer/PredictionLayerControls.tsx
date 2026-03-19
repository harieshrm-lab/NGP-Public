import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { predictionsApi } from '../../api/client'

interface PredictionLayerControlsProps {
  slideId: string
  visibleIds: Set<string>
  onToggle: (id: string) => void
  opacity: number
  onOpacityChange: (v: number) => void
}

export default function PredictionLayerControls({
  slideId,
  visibleIds,
  onToggle,
  opacity,
  onOpacityChange,
}: PredictionLayerControlsProps) {
  const queryClient = useQueryClient()
  const { data: predictions = [] } = useQuery({
    queryKey: ['predictions', slideId],
    queryFn: () => predictionsApi.list(slideId).then((r) => r.data),
    enabled: !!slideId,
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => predictionsApi.delete(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['predictions', slideId] }),
  })

  const completed = predictions.filter((p) => p.status === 'completed')
  const totalCells = completed.reduce(
    (sum, p) => sum + (p.result_summary?.total_objects ?? 0),
    0
  )

  if (predictions.length === 0) return null

  return (
    <div className="rounded-lg border border-slate-200 bg-white/95 p-3 shadow-sm">
      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
        AI Results
      </h4>
      <div className="mb-2 flex items-center gap-2">
        <span className="text-xs text-slate-600">Opacity</span>
        <input
          type="range"
          min="0"
          max="1"
          step="0.1"
          value={opacity}
          onChange={(e) => onOpacityChange(parseFloat(e.target.value))}
          className="flex-1"
        />
      </div>
      <ul className="space-y-1">
        {predictions.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 text-xs">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={visibleIds.has(p.id)}
                onChange={() => onToggle(p.id)}
                className="h-3 w-3"
              />
              <div>
                <div className={p.status === 'completed' ? 'text-slate-700' : 'text-slate-400'}>
                  <span className="font-medium">{p.model_name ?? 'Model'}</span> — <span className="lowercase">{p.status}</span>
                </div>
                <div className="text-xs text-slate-500 flex items-center gap-2">
                  <span>{new Date(p.created_at).toLocaleString()}</span>
                  {p.status === 'completed' && p.result_summary?.total_objects != null ? (
                    <span>{`${p.result_summary.total_objects} cells`}</span>
                  ) : p.status === 'running' || p.status === 'pending' ? (
                    <span className="inline-flex items-center gap-1">
                      <svg className="h-3 w-3 animate-spin text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <circle cx="12" cy="12" r="10" strokeWidth="2" stroke="currentColor" strokeDasharray="31.4" strokeDashoffset="0" />
                      </svg>
                      <span>{p.status}</span>
                    </span>
                  ) : null}
                </div>
                {/* small progress bar */}
                {(p.status === 'running' || p.status === 'pending') && (
                  <div className="mt-1 h-1 w-24 overflow-hidden rounded bg-slate-700">
                    <div className="h-1 w-8 animate-[progress_1.5s_linear_infinite] bg-emerald-400" />
                  </div>
                )}
              </div>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  // show modal with details
                  const details = { summary: p.result_summary, logs: p.logs, created_at: p.created_at }
                  alert(JSON.stringify(details, null, 2))
                }}
                className="text-slate-400 hover:text-slate-700 text-xs"
                title="View details"
              >
                Details
              </button>
              <button
                type="button"
                onClick={() => deleteMutation.mutate(p.id)}
                className="text-slate-400 hover:text-red-500"
                title="Remove"
              >
                ×
              </button>
            </div>
          </li>
        ))}
      </ul>
      {totalCells > 0 && (
        <p className="mt-2 text-xs text-slate-500">
          Total: {totalCells} cells detected
        </p>
      )}
    </div>
  )
}
