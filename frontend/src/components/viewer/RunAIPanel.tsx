import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { predictionsApi, type ModelRegistryResponse, type PredictionResponse } from '../../api/client'
import type { AnnotationResponse } from '../../api/client'

interface RunAIPanelProps {
  slideId: string
  selectedAnnotation: AnnotationResponse | null
  onPredictionComplete?: (pred: PredictionResponse) => void
}

export default function RunAIPanel({ slideId, selectedAnnotation, onPredictionComplete }: RunAIPanelProps) {
  const queryClient = useQueryClient()
  const [showModal, setShowModal] = useState(false)
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null)

  const { data: models = [] } = useQuery({
    queryKey: ['models'],
    queryFn: () => predictionsApi.listModels().then((r) => r.data),
  })

  const { data: predictions = [] } = useQuery({
    queryKey: ['predictions', slideId],
    queryFn: () => predictionsApi.list(slideId).then((r) => r.data),
    enabled: !!slideId,
  })

  const hasValidRegion =
    selectedAnnotation?.geojson &&
    ((selectedAnnotation.geojson as { type?: string; geometry?: { type?: string } }).type === 'Feature'
      ? (selectedAnnotation.geojson as { geometry?: { type?: string } }).geometry?.type === 'Polygon'
      : (selectedAnnotation.geojson as { type?: string }).type === 'Polygon')

  const createMutation = useMutation({
    mutationFn: (modelId: string) =>
      predictionsApi.create({
        slide_id: slideId,
        model_id: modelId,
        region_geojson: hasValidRegion ? (selectedAnnotation!.geojson as object) : undefined,
      }),
    onSuccess: (res) => {
      // Create prediction record but do not start analysis automatically.
      // Start only when the user explicitly confirms (here we start immediately since user clicked Run).
      setShowModal(false)
      setSelectedModelId(null)
      const pred = res.data
      // start the prediction explicitly
      predictionsApi.start(pred.id).then(() => {
        queryClient.invalidateQueries({ queryKey: ['predictions', slideId] })
        onPredictionComplete?.(pred)
      })
    },
  })

  const handleRun = () => {
    if (selectedModelId) {
      createMutation.mutate(selectedModelId)
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setShowModal(true)}
        className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-lg hover:bg-emerald-700"
      >
        Run AI
      </button>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 className="mb-4 text-lg font-semibold text-slate-800">Run AI (Cellpose-SAM)</h3>
            {!selectedAnnotation ? (
              <div className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                Select a region annotation first — click a polygon or rectangle in the annotation panel. Cellpose-SAM will count cells in that region.
              </div>
            ) : !hasValidRegion ? (
              <div className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                Selected annotation must be a polygon or rectangle. Draw one with the Polygon or Rectangle tool.
              </div>
            ) : (
              <p className="mb-4 text-sm text-slate-600">
                Running on: <span className="font-medium text-emerald-700">{selectedAnnotation.label || 'Region'}</span>
              </p>
            )}
            <div className="mb-4 space-y-2">
              {models.map((m: ModelRegistryResponse) => (
                <label
                  key={m.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${
                    selectedModelId === m.id ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'
                  }`}
                >
                  <input
                    type="radio"
                    name="model"
                    value={m.id}
                    checked={selectedModelId === m.id}
                    onChange={() => setSelectedModelId(m.id)}
                    className="h-4 w-4"
                  />
                  <div>
                    <span className="font-medium text-slate-800">{m.name}</span>
                    {m.description && (
                      <p className="text-xs text-slate-500">{m.description}</p>
                    )}
                  </div>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRun}
                disabled={!hasValidRegion || !selectedModelId || createMutation.isPending}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {createMutation.isPending ? 'Starting...' : 'Run on Region'}
              </button>
            </div>
          </div>
        </div>
      )}

      {predictions.some((p) => p.status === 'pending' || p.status === 'running') && (
        <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Analysis in progress...
        </div>
      )}
    </div>
  )
}
