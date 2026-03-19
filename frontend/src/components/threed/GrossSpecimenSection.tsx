import { useCallback, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { grossApi, cutPlanesApi } from '../../api/client'
import type { BlockWithSlides, CutPlaneResponse } from '../../api/client'
import { createDemoBiopsyBlobUrl } from '../../lib/demoBiopsyModel'
import SpecimenViewer from './SpecimenViewer'

interface GrossSpecimenSectionProps {
  caseId: string
  blocks: BlockWithSlides[]
}

export default function GrossSpecimenSection({ caseId, blocks }: GrossSpecimenSectionProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const modelInputRef = useRef<HTMLInputElement>(null)
  const annotationsInputRef = useRef<HTMLInputElement>(null)
  const [selectedCutPlane, setSelectedCutPlane] = useState<CutPlaneResponse | null>(null)
  /** When set, show 3D viewer with this URL (e.g. /models/mouse.glb or demo blob) instead of case model. */
  const [sampleModelUrl, setSampleModelUrl] = useState<string | null>(null)
  const [modelLoadFailed, setModelLoadFailed] = useState(false)
  const [demoModelLoading, setDemoModelLoading] = useState(false)
  /** When set, user is adding a new cut by picking start and end points (default add flow). */
  const [addCutMode, setAddCutMode] = useState<{
    step: 1 | 2
    firstPoint: [number, number, number] | null
  } | null>(null)
  /** When set, user is picking two points on the model to set cut diameter. */
  const [diameterMode, setDiameterMode] = useState<{
    cutPlaneId: string
    step: 1 | 2
    firstPoint: [number, number, number] | null
  } | null>(null)
  /** When set, user is picking start and end points; cut moves to midpoint and diameter = distance. */
  const [startEndMode, setStartEndMode] = useState<{
    cutPlaneId: string
    step: 1 | 2
    firstPoint: [number, number, number] | null
  } | null>(null)

  const { data: specimen } = useQuery({
    queryKey: ['gross', caseId],
    queryFn: () => grossApi.get(caseId).then((r) => r.data),
  })

  const { data: cutPlanes = [] } = useQuery({
    queryKey: ['cutPlanes', caseId],
    queryFn: () => cutPlanesApi.list(caseId).then((r) => r.data),
  })

  const uploadPhotosMutation = useMutation({
    mutationFn: (files: File[]) => grossApi.uploadPhotos(caseId, files),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gross', caseId] })
    },
  })

  const generate3DMutation = useMutation({
    mutationFn: () => grossApi.generate3D(caseId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gross', caseId] })
      startPolling()
    },
  })

  const uploadModelMutation = useMutation({
    mutationFn: (file: File) => grossApi.uploadModel(caseId, file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gross', caseId] })
    },
  })

  const createCutPlaneMutation = useMutation({
    mutationFn: (data: {
      block_id?: string
      label?: string
      position?: [number, number, number]
      normal?: [number, number, number]
      dimensions?: { width?: number }
    }) =>
      cutPlanesApi.create({
        case_id: caseId,
        block_id: data.block_id,
        position: data.position ?? [0, 0, 0],
        normal: data.normal ?? [0, 1, 0],
        label: data.label,
        dimensions: data.dimensions,
      }),
    onSuccess: (response) => {
      queryClient.invalidateQueries({ queryKey: ['cutPlanes', caseId] })
      setAddCutMode(null)
      setSelectedCutPlane(response.data)
    },
  })

  const updateCutPlaneMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Parameters<typeof cutPlanesApi.update>[1] }) =>
      cutPlanesApi.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cutPlanes', caseId] })
    },
  })

  const deleteCutPlaneMutation = useMutation({
    mutationFn: (id: string) => cutPlanesApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cutPlanes', caseId] })
      if (selectedCutPlane?.id === selectedCutPlane?.id) setSelectedCutPlane(null)
    },
  })

  const startPolling = useCallback(() => {
    const interval = setInterval(async () => {
      try {
        const res = await grossApi.getStatus(caseId)
        if (res.data.status !== 'processing') {
          clearInterval(interval)
          queryClient.invalidateQueries({ queryKey: ['gross', caseId] })
        }
      } catch {
        clearInterval(interval)
      }
    }, 3000)
    return () => clearInterval(interval)
  }, [caseId, queryClient])

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (files && files.length > 0) {
      uploadPhotosMutation.mutate(Array.from(files))
    }
    e.target.value = ''
  }

  const handleModelUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) uploadModelMutation.mutate(file)
    e.target.value = ''
  }

  const handleCutPlaneClick = (cp: CutPlaneResponse) => {
    setSelectedCutPlane(cp)
  }

  const handlePointPick = useCallback(
    (point: [number, number, number]) => {
      if (addCutMode) {
        if (addCutMode.step === 1) {
          setAddCutMode({ step: 2, firstPoint: point })
          return
        }
        const first = addCutMode.firstPoint
        if (!first) return
        const mid: [number, number, number] = [
          (first[0] + point[0]) / 2,
          (first[1] + point[1]) / 2,
          (first[2] + point[2]) / 2,
        ]
        const distance = Math.hypot(point[0] - first[0], point[1] - first[1], point[2] - first[2])
        createCutPlaneMutation.mutate({
          label: `Cut ${cutPlanes.length + 1}`,
          position: mid,
          normal: [0, 1, 0],
          dimensions: { width: Math.max(0.05, distance) },
        })
        setAddCutMode(null)
        return
      }
      if (startEndMode) {
        if (startEndMode.step === 1) {
          setStartEndMode({ ...startEndMode, step: 2, firstPoint: point })
          return
        }
        const first = startEndMode.firstPoint
        if (!first) return
        const mid: [number, number, number] = [
          (first[0] + point[0]) / 2,
          (first[1] + point[1]) / 2,
          (first[2] + point[2]) / 2,
        ]
        const distance = Math.hypot(point[0] - first[0], point[1] - first[1], point[2] - first[2])
        updateCutPlaneMutation.mutate({
          id: startEndMode.cutPlaneId,
          data: { position: mid, dimensions: { width: Math.max(0.05, distance) } },
        })
        setStartEndMode(null)
        return
      }
      if (!diameterMode) return
      if (diameterMode.step === 1) {
        setDiameterMode({ ...diameterMode, step: 2, firstPoint: point })
        return
      }
      const first = diameterMode.firstPoint
      if (!first) return
      const distance = Math.hypot(point[0] - first[0], point[1] - first[1], point[2] - first[2])
      updateCutPlaneMutation.mutate({
        id: diameterMode.cutPlaneId,
        data: { dimensions: { width: Math.max(0.05, distance) } },
      })
      setDiameterMode(null)
    },
    [addCutMode, cutPlanes.length, createCutPlaneMutation, diameterMode, startEndMode, updateCutPlaneMutation]
  )

  const isProcessing = specimen?.status === 'processing'
  const hasModel = specimen?.status === 'ready' && specimen.model_3d_path
  const hasPhotos = specimen && specimen.photos.length > 0
  const modelUrl = sampleModelUrl ?? (hasModel ? grossApi.getModelUrl(caseId) : '')
  const showingSample = sampleModelUrl !== null

  const handleDownloadModel = useCallback(async () => {
    if (!modelUrl) return
    try {
      const res = await fetch(modelUrl)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = showingSample ? 'demo-biopsy-model.glb' : `case-${caseId}-model.glb`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      // ignore
    }
  }, [modelUrl, showingSample, caseId])

  const handleDownloadAnnotations = useCallback(() => {
    const payload = { case_id: caseId, cut_planes: cutPlanes }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `cut-planes-${caseId}.json`
    a.click()
    URL.revokeObjectURL(url)
  }, [caseId, cutPlanes])

  const handleUploadAnnotations = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (!file) return
      try {
        const text = await file.text()
        const data = JSON.parse(text) as { cut_planes?: Array<{ position: [number, number, number]; normal: [number, number, number]; dimensions?: { width?: number }; label?: string; color?: string }> }
        const list = data?.cut_planes ?? (Array.isArray(data) ? data : [])
        for (const cp of cutPlanes) {
          await cutPlanesApi.delete(cp.id)
        }
        queryClient.invalidateQueries({ queryKey: ['cutPlanes', caseId] })
        for (const item of list) {
          await cutPlanesApi.create({
            case_id: caseId,
            position: item.position ?? [0, 0, 0],
            normal: item.normal ?? [0, 1, 0],
            dimensions: item.dimensions,
            label: item.label,
            color: item.color,
          })
        }
        queryClient.invalidateQueries({ queryKey: ['cutPlanes', caseId] })
        setSelectedCutPlane(null)
      } catch {
        // invalid file or API error
      }
    },
    [caseId, cutPlanes, queryClient]
  )

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
        <div className="flex items-center gap-2">
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-indigo-500">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          </svg>
          <h2 className="text-base font-semibold text-slate-800">3D Gross Specimen</h2>
          {hasModel && (
            <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-medium text-green-700">
              Model Available
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-600 hover:bg-indigo-100"
            disabled={uploadPhotosMutation.isPending}
          >
            {uploadPhotosMutation.isPending ? 'Uploading...' : 'Upload Photos'}
          </button>
          <button
            type="button"
            onClick={() => modelInputRef.current?.click()}
            className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200"
          >
            Upload .glb Model
          </button>
          <button
            type="button"
            onClick={async () => {
              setDemoModelLoading(true)
              setModelLoadFailed(false)
              try {
                const url = await createDemoBiopsyBlobUrl()
                if (sampleModelUrl && sampleModelUrl.startsWith('blob:')) URL.revokeObjectURL(sampleModelUrl)
                setSampleModelUrl(url)
              } catch {
                setModelLoadFailed(true)
              } finally {
                setDemoModelLoading(false)
              }
            }}
            disabled={demoModelLoading}
            className="rounded-lg bg-pink-100 px-3 py-1.5 text-xs font-medium text-pink-700 hover:bg-pink-200 disabled:opacity-50"
            title="Load a sample pink biopsy-like 3D shape"
          >
            {demoModelLoading ? 'Loading…' : 'Demo Biopsy model'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handlePhotoUpload}
          />
          <input
            ref={modelInputRef}
            type="file"
            accept=".glb,.gltf,.obj,.stl"
            className="hidden"
            onChange={handleModelUpload}
          />
        </div>
      </div>

      {/* Photo grid */}
      {hasPhotos && !hasModel && (
        <div className="border-b border-slate-100 px-5 py-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              {specimen.photos.length} photo{specimen.photos.length !== 1 ? 's' : ''} uploaded
            </span>
            <button
              type="button"
              onClick={() => generate3DMutation.mutate()}
              disabled={isProcessing || generate3DMutation.isPending}
              className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {isProcessing ? 'Generating...' : 'Generate 3D Model'}
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {specimen.photos.map((photoPath, i) => {
              const filename = photoPath.split('/').pop() || ''
              return (
                <img
                  key={i}
                  src={grossApi.getPhotoUrl(caseId, filename)}
                  alt={`Gross photo ${i + 1}`}
                  className="h-20 w-20 shrink-0 rounded-lg object-cover"
                />
              )
            })}
          </div>
        </div>
      )}

      {/* Processing indicator */}
      {isProcessing && (
        <div className="flex items-center justify-center gap-3 px-5 py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-indigo-500 border-t-transparent" />
          <div>
            <div className="text-sm font-medium text-slate-700">Generating 3D model...</div>
            <div className="text-xs text-slate-400">This may take 15-60 seconds</div>
          </div>
        </div>
      )}

      {/* Error state */}
      {specimen?.status === 'error' && (
        <div className="px-5 py-4">
          <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            <span className="font-medium">Reconstruction failed:</span> {specimen.error_message}
          </div>
        </div>
      )}

      {/* 3D Viewer (case model or sample model) */}
      {(hasModel || showingSample) && modelUrl && (
        <div className="flex">
          <div className="flex-1" style={{ height: '400px' }}>
            <SpecimenViewer
              modelUrl={modelUrl}
              cutPlanes={cutPlanes}
              blocks={blocks}
              onCutPlaneClick={handleCutPlaneClick}
              selectedCutPlaneId={selectedCutPlane?.id}
              onLoadError={() => {
                setModelLoadFailed(true)
                setSampleModelUrl(null)
              }}
              addCutMode={addCutMode ? { step: addCutMode.step } : null}
              diameterMode={diameterMode ? { cutPlaneId: diameterMode.cutPlaneId, step: diameterMode.step } : null}
              startEndMode={startEndMode ? { cutPlaneId: startEndMode.cutPlaneId, step: startEndMode.step } : null}
              onDiameterPoint={handlePointPick}
            />
          </div>

          {/* Cut planes sidebar */}
          <div className="w-64 border-l border-slate-100 p-3 flex flex-col gap-2">
            {showingSample && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
                Showing sample model
                <button
                  type="button"
                  onClick={() => {
                    if (sampleModelUrl?.startsWith('blob:')) URL.revokeObjectURL(sampleModelUrl)
                    setSampleModelUrl(null)
                    setModelLoadFailed(false)
                  }}
                  className="ml-1 font-medium text-amber-700 hover:underline"
                >
                  Close
                </button>
              </div>
            )}
            <div className="mb-1.5 rounded border border-slate-100 bg-slate-50/50 p-2">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Model & annotations
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={handleDownloadModel}
                  disabled={!modelUrl}
                  className="rounded bg-white px-2 py-1 text-[10px] font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100 disabled:opacity-50"
                  title="Download current 3D model (GLB)"
                >
                  Download model
                </button>
                <button
                  type="button"
                  onClick={handleDownloadAnnotations}
                  className="rounded bg-white px-2 py-1 text-[10px] font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100"
                  title="Download cut planes as JSON"
                >
                  Download annotations
                </button>
                <button
                  type="button"
                  onClick={() => annotationsInputRef.current?.click()}
                  className="rounded bg-white px-2 py-1 text-[10px] font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100"
                  title="Upload cut planes from JSON (replaces existing)"
                >
                  Upload annotations
                </button>
                <input
                  ref={annotationsInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={handleUploadAnnotations}
                  aria-label="Upload annotations JSON"
                />
              </div>
            </div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Cut Planes
              </h3>
              <button
                type="button"
                onClick={() => setAddCutMode({ step: 1, firstPoint: null })}
                disabled={!!addCutMode || createCutPlaneMutation.isPending}
                className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-600 hover:bg-indigo-100 disabled:opacity-50"
                title="Set start and end points on the model to add a cut (Transverse by default)"
              >
                {addCutMode ? 'Click start then end…' : '+ Add'}
              </button>
            </div>
            {addCutMode && (
              <button
                type="button"
                onClick={() => setAddCutMode(null)}
                className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
            )}
            {diameterMode && (
              <button
                type="button"
                onClick={() => setDiameterMode(null)}
                className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] text-slate-600 hover:bg-slate-50"
              >
                Cancel diameter
              </button>
            )}
            {startEndMode && (
              <button
                type="button"
                onClick={() => setStartEndMode(null)}
                className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] text-slate-600 hover:bg-slate-50"
              >
                Cancel start/end
              </button>
            )}
            {selectedCutPlane && !addCutMode && !diameterMode && !startEndMode && (
              <>
                <button
                  type="button"
                  onClick={() => setDiameterMode({ cutPlaneId: selectedCutPlane.id, step: 1, firstPoint: null })}
                  className="rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100"
                  title="Click two points on the model to set cut diameter"
                >
                  Set diameter (2 points)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setStartEndMode({ cutPlaneId: selectedCutPlane.id, step: 1, firstPoint: null })
                  }
                  className="rounded border border-slate-300 bg-slate-100 px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-200"
                  title="Click start point, then end point; cut moves to midpoint and diameter = distance"
                >
                  Shift: Set start & end points
                </button>
                <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1.5">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Plane orientation
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[
                      { label: 'Transverse', normal: [0, 1, 0] as const, title: 'Horizontal (top/bottom slice)' },
                      { label: 'Coronal', normal: [0, 0, 1] as const, title: 'Frontal (front/back slice)' },
                      { label: 'Sagittal', normal: [1, 0, 0] as const, title: 'Side (left/right slice)' },
                    ].map(({ label, normal, title }) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() =>
                          updateCutPlaneMutation.mutate({
                            id: selectedCutPlane.id,
                            data: { normal: [...normal] },
                          })
                        }
                        disabled={updateCutPlaneMutation.isPending}
                        className="rounded bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100 disabled:opacity-50"
                        title={title}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            <ul className="space-y-1">
              {cutPlanes.length === 0 ? (
                <li className="py-4 text-center text-xs text-slate-400">
                  No cut planes yet
                </li>
              ) : (
                cutPlanes.map((cp) => {
                  const block = blocks.find((b) => b.id === cp.block_id)
                  const isSelected = selectedCutPlane?.id === cp.id
                  return (
                    <li
                      key={cp.id}
                      className={`group flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${
                        isSelected ? 'bg-indigo-50 ring-1 ring-indigo-200' : 'hover:bg-slate-50'
                      }`}
                      onClick={() => handleCutPlaneClick(cp)}
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: cp.color }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-slate-700">
                          {cp.label || 'Cut Plane'}
                        </div>
                        {block && (
                          <div className="truncate text-[10px] text-slate-400">
                            Block {block.block_id} &middot; {block.slide_count} slide{block.slide_count !== 1 ? 's' : ''}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          deleteCutPlaneMutation.mutate(cp.id)
                        }}
                        className="hidden text-slate-400 hover:text-red-500 group-hover:block"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M18 6L6 18M6 6l12 12" />
                        </svg>
                      </button>
                    </li>
                  )
                })
              )}
            </ul>

            {/* Navigate to slides from selected cut plane */}
            {selectedCutPlane && (() => {
              const block = blocks.find((b) => b.id === selectedCutPlane.block_id)
              if (!block || block.slides.length === 0) return null
              return (
                <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/50 p-2">
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-500">
                    Navigate to Slides
                  </div>
                  <ul className="space-y-1">
                    {block.slides.map((slide) => (
                      <li key={slide.id}>
                        <button
                          type="button"
                          onClick={() => navigate(`/viewer/${slide.id}`)}
                          className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs text-indigo-700 hover:bg-indigo-100"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                            <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                          </svg>
                          <span>{slide.slide_id} — {slide.stain}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })()}
          </div>
        </div>
      )}

      {/* Empty state */}
      {!hasPhotos && !hasModel && !isProcessing && !showingSample && (
        <div className="flex flex-col items-center gap-4 px-5 py-10 text-center">
          <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-slate-300">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
            <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
            <line x1="12" y1="22.08" x2="12" y2="12" />
          </svg>
          <div>
            <p className="text-sm font-medium text-slate-500">No gross specimen yet</p>
            <p className="mt-1 text-xs text-slate-400">
              Upload photos to generate a 3D model, or upload a .glb file directly
            </p>
          </div>
          <div className="flex flex-col items-center gap-2">
            <p className="text-xs text-slate-500">Or load a sample GLB (e.g. exported from B3D):</p>
            <div className="flex flex-wrap justify-center gap-2">
              {['mouse.glb', 'specimen.glb'].map((filename) => (
                <button
                  key={filename}
                  type="button"
                  onClick={() => {
                    setSampleModelUrl(`/models/${filename}`)
                    setModelLoadFailed(false)
                  }}
                  className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200"
                >
                  Load {filename}
                </button>
              ))}
            </div>
            <span className="text-[10px] text-slate-400">
              Place .glb files in frontend/public/models/ (see docs/B3D_MIGRATION.md)
            </span>
          </div>
          {modelLoadFailed && (
            <p className="text-xs text-amber-600">
              Sample model not found or invalid. Export GLB from B3D (Download GLB) and add to frontend/public/models/
            </p>
          )}
        </div>
      )}
    </div>
  )
}
