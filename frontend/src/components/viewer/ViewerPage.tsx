import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import OpenSeadragon from 'openseadragon'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import {
  annotationsApi,
  hotspotsApi,
  predictionsApi,
  slidesApi,
  wandApi,
} from '../../api/client'
import type { AnnotationResponse } from '../../api/client'
import type { AnnotationTool } from './AnnotationToolbar'
import AnnotationOverlay from './AnnotationOverlay'
import AnnotationPanel from './AnnotationPanel'
import AnnotationToolbar from './AnnotationToolbar'
import ExportButton from './ExportButton'
import HotspotMarkers from './HotspotMarkers'
import GigatimeOverlay from './GigatimeOverlay'
import PredictionOverlay from './PredictionOverlay'
// RunAIPanel removed — use right-click on annotations to run algorithms
import ScaleBar from './ScaleBar'
import SlideInfo from './SlideInfo'
import ViewerControls from './ViewerControls'
import WSIViewer from './WSIViewer'

function getImagePoint(viewer: OpenSeadragon.Viewer, pos: { x: number; y: number }) {
  const vpPoint = viewer.viewport.pointFromPixel(new OpenSeadragon.Point(pos.x, pos.y))
  return viewer.viewport.viewportToImageCoordinates(vpPoint.x, vpPoint.y)
}

function pointInPolygon(pt: [number, number], ring: number[][]): boolean {
  const x = pt[0]
  const y = pt[1]
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0]
    const yi = ring[i][1]
    const xj = ring[j][0]
    const yj = ring[j][1]
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi + 1e-10) + xi)) inside = !inside
  }
  return inside
}

function getAnnotationBbox(ann: AnnotationResponse): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const geojson = ann.geojson as { type?: string; geometry?: { type?: string; coordinates?: number[][][] }; coordinates?: number[][][] } | undefined
  const geom = geojson?.type === 'Feature' ? geojson.geometry : geojson
  const ring = geom?.type === 'Polygon' ? (geom.coordinates?.[0] as number[][] | undefined) : undefined
  if (!ring || ring.length < 3) return null
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [px, py] of ring) {
    if (px < minX) minX = px
    if (py < minY) minY = py
    if (px > maxX) maxX = px
    if (py > maxY) maxY = py
  }
  return isFinite(minX) ? { minX, minY, maxX, maxY } : null
}

export default function ViewerPage() {
  const { slideId } = useParams<{ slideId: string }>()
  const queryClient = useQueryClient()
  const viewerRef = useRef<OpenSeadragon.Viewer | null>(null)
  const viewerWrapperRef = useRef<HTMLDivElement>(null)
  const [activeTool, setActiveTool] = useState<AnnotationTool>(null)
  const [tau, setTau] = useState(0.12)
  const [wandPreview, setWandPreview] = useState<number[][] | null>(null)
  const [lastWandAnnotationId, setLastWandAnnotationId] = useState<string | null>(null)
  const [viewerReady, setViewerReady] = useState<OpenSeadragon.Viewer | null>(null)
  const [visibleIds, setVisibleIds] = useState<Set<string>>(new Set())
  const [allVisible, setAllVisible] = useState(true)
  const [polygonPoints, setPolygonPoints] = useState<number[][]>([])
  const [freehandPoints, setFreehandPoints] = useState<number[][]>([])
  const [rectStart, setRectStart] = useState<[number, number] | null>(null)
  const [rectEnd, setRectEnd] = useState<[number, number] | null>(null)
  const [measurePoints, setMeasurePoints] = useState<[number, number][]>([])
  const [measureUm, setMeasureUm] = useState<number | null>(null)
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null)
  const [lastCreatedIds, setLastCreatedIds] = useState<string[]>([]) // for undo
  const [predictionVisibleIds, setPredictionVisibleIds] = useState<Set<string>>(new Set())
  const [predictionOpacity, setPredictionOpacity] = useState(0.6)
  const [focusedPredictionId, setFocusedPredictionId] = useState<string | null>(null)
  const [wsiHistoplusPredictionId, setWsiHistoplusPredictionId] = useState<string | null>(null)
  const [wsiGigatimePredictionId, setWsiGigatimePredictionId] = useState<string | null>(null)
  const [gigatimeRenderMode, setGigatimeRenderMode] = useState<'mif' | 'overlay'>('mif')
  const [pointerPx, setPointerPx] = useState<{ x: number; y: number } | null>(null)
  const [showPointerHud, setShowPointerHud] = useState(false)
  const [downloadSlideLoading, setDownloadSlideLoading] = useState(false)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [_histoplusModalOpen, _setHistoplusModalOpen] = useState(false)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [_histoplusPendingId, _setHistoplusPendingId] = useState<string | null>(null)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [_histoplusPendingError, _setHistoplusPendingError] = useState<string | null>(null)
  const [renameModalAnnotation, setRenameModalAnnotation] = useState<AnnotationResponse | null>(null)
  const [annotationIdsToDelete, setAnnotationIdsToDelete] = useState<Set<string>>(new Set())

  const nextRegionNumberRef = useRef(1)

  const handleKeyDownRef = useRef<((e: KeyboardEvent) => void) | null>(null)
  handleKeyDownRef.current = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
    // Ctrl+Z / Cmd+Z = undo last annotation
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
      e.preventDefault()
      if (lastCreatedIds.length > 0) {
        const lastId = lastCreatedIds[lastCreatedIds.length - 1]
        setLastCreatedIds((prev) => prev.slice(0, -1))
        deleteAnnotationMutation.mutate(lastId)
        if (selectedAnnotationId === lastId) setSelectedAnnotationId(null)
      }
      return
    }
    // Delete / Backspace = delete selected annotation
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnotationId) {
      handleDeleteAnnotation(selectedAnnotationId)
      return
    }
    switch (e.key.toLowerCase()) {
      case 'w': setActiveTool((prev) => (prev === 'wand' ? null : 'wand')); break
      case 'p': setActiveTool((prev) => (prev === 'polygon' ? null : 'polygon')); break
      case 'r': setActiveTool((prev) => (prev === 'rectangle' ? null : 'rectangle')); break
      case 'b': setActiveTool((prev) => (prev === 'freehand' ? null : 'freehand')); break
      case 'm': setActiveTool((prev) => (prev === 'measure' ? null : 'measure')); break
      case 'escape':
        setActiveTool(null)
        setSelectedAnnotationId(null)
        break
    }
  }

  useEffect(() => {
    const handler = (e: KeyboardEvent) => handleKeyDownRef.current?.(e)
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  useEffect(() => {
    setWandPreview(null)
    setLastWandAnnotationId(null)
    setPolygonPoints([])
    setFreehandPoints([])
    setRectStart(null)
    setRectEnd(null)
    setMeasurePoints([])
    setMeasureUm(null)
  }, [slideId])

  const { data: slide, isLoading, error } = useQuery({
    queryKey: ['slide', slideId],
    queryFn: async () => {
      if (!slideId) throw new Error('No slide ID')
      const res = await slidesApi.get(slideId)
      return res.data
    },
    enabled: !!slideId,
  })

  const { data: annotations = [] } = useQuery({
    queryKey: ['annotations', slide?.id],
    queryFn: () => annotationsApi.list(slide!.id).then((r) => r.data),
    enabled: !!slide?.id,
  })

  useEffect(() => {
    nextRegionNumberRef.current = Math.max(nextRegionNumberRef.current, annotations.length + 1)
  }, [annotations.length])

  const { data: hotspotsData } = useQuery({
    queryKey: ['hotspots', slide?.id],
    queryFn: () => hotspotsApi.get(slide!.id).then((r) => r.data),
    enabled: !!slide?.id,
  })
  const hotspots = hotspotsData?.hotspots ?? []

  const { data: predictions = [] } = useQuery({
    queryKey: ['predictions', slide?.id],
    queryFn: () => predictionsApi.list(slide!.id).then((r) => r.data),
    enabled: !!slide?.id,
    refetchInterval: (query) => {
      const data = query.state.data as { status: string }[] | undefined
      const hasRunning = data?.some((p) => p.status === 'pending' || p.status === 'running')
      return hasRunning ? 2000 : false
    },
  })

  const createWholeSlideHistoplusMutation = useMutation({
    mutationFn: async () => {
      if (!slide) throw new Error('Slide not ready')
      const res = await predictionsApi.create({ slide_id: slide.id, model_id: 'histoplus' })
      return res.data
    },
    onSuccess: async (pred) => {
      setWsiHistoplusPredictionId(pred.id)
      setFocusedPredictionId(pred.id)
      setShowPointerHud(true)
      await predictionsApi.start(pred.id)
      queryClient.invalidateQueries({ queryKey: ['predictions', slide?.id] })
    },
  })

  const createWholeSlideGigatimeMutation = useMutation({
    mutationFn: async () => {
      if (!slide) throw new Error('Slide not ready')
      const res = await predictionsApi.create({
        slide_id: slide.id,
        model_id: 'gigatime',
        parameters: { render_mode: gigatimeRenderMode },
      })
      return res.data
    },
    onSuccess: async (pred) => {
      setWsiGigatimePredictionId(pred.id)
      setFocusedPredictionId(pred.id)
      setShowPointerHud(true)
      await predictionsApi.start(pred.id)
      queryClient.invalidateQueries({ queryKey: ['predictions', slide?.id] })
    },
  })

  const wsiHistoplusPrediction = useMemo(() => {
    if (!wsiHistoplusPredictionId) return null
    return predictions.find((p) => p.id === wsiHistoplusPredictionId) ?? null
  }, [predictions, wsiHistoplusPredictionId])

  const wsiGigatimePrediction = useMemo(() => {
    if (!wsiGigatimePredictionId) return null
    return predictions.find((p) => p.id === wsiGigatimePredictionId) ?? null
  }, [predictions, wsiGigatimePredictionId])

  const activeWsiPrediction = wsiHistoplusPrediction ?? wsiGigatimePrediction

  useEffect(() => {
    const viewer = viewerReady ?? viewerRef.current
    if (!viewer) return
    const el = viewer.container as HTMLElement
    if (!el) return
    let hideT: number | null = null
    const showAt = (clientX: number, clientY: number) => {
      const rect = el.getBoundingClientRect()
      setPointerPx({ x: clientX - rect.left, y: clientY - rect.top })
      setShowPointerHud(true)
      if (hideT) window.clearTimeout(hideT)
      hideT = window.setTimeout(() => setShowPointerHud(false), 1200)
    }
    const onMove = (e: MouseEvent) => showAt(e.clientX, e.clientY)
    const onWheel = (e: WheelEvent) => showAt(e.clientX, e.clientY)
    el.addEventListener('mousemove', onMove)
    el.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      if (hideT) window.clearTimeout(hideT)
      el.removeEventListener('mousemove', onMove)
      el.removeEventListener('wheel', onWheel as any)
    }
  }, [viewerReady])

  useEffect(() => {
    const completed = predictions.filter((p) => p.status === 'completed')
    setPredictionVisibleIds((prev) => {
      const next = new Set(prev)
      completed.forEach((p) => next.add(p.id))
      return next
    })
    // If any prediction changed (completed/failed), refresh annotations so newly-created
    // prediction annotations become visible in the viewer.
    if (slide?.id) {
      queryClient.invalidateQueries({ queryKey: ['annotations', slide.id] })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [predictions.length, slide?.id])

  const wandSegmentAndSaveMutation = useMutation({
    mutationFn: (data: { x: number; y: number; tau: number }) =>
      wandApi.segmentAndSave({
        slide_id: slide!.id,
        x: Math.round(data.x),
        y: Math.round(data.y),
        tau: data.tau,
      }),
    onSuccess: (res) => {
      setLastWandAnnotationId(res.data.id)
      setWandPreview(null)
      queryClient.invalidateQueries({ queryKey: ['annotations', slide?.id] })
    },
    onError: () => setWandPreview(null),
  })

  const wandPreviewMutation = useMutation({
    mutationFn: (data: { x: number; y: number; tau: number }) =>
      wandApi.segment({
        slide_id: slide!.id,
        x: Math.round(data.x),
        y: Math.round(data.y),
        tau: data.tau,
      }),
    onSuccess: (res) => {
      const ring = res.data.geometry?.coordinates?.[0]
      if (ring && ring.length >= 3) setWandPreview(ring)
      else setWandPreview(null)
    },
    onError: () => setWandPreview(null),
  })


  const wandMergeMutation = useMutation({
    mutationFn: (data: { annotationId: string; x: number; y: number; tau: number; operation: 'union' | 'difference' }) =>
      wandApi.merge({
        annotation_id: data.annotationId,
        slide_id: slide!.id,
        x: Math.round(data.x),
        y: Math.round(data.y),
        tau: data.tau,
        operation: data.operation,
      }),
    onSuccess: (res) => {
      setLastWandAnnotationId(res.data.id)
      setWandPreview(null)
      queryClient.invalidateQueries({ queryKey: ['annotations', slide?.id] })
    },
    onError: () => setWandPreview(null),
  })

  const wandIsLoading = wandSegmentAndSaveMutation.isPending || wandMergeMutation.isPending || wandPreviewMutation.isPending

  const createAnnotationMutation = useMutation({
    mutationFn: (data: { geojson: object; label?: string; annotation_type?: string }) =>
      annotationsApi.create({
        slide_id: slide!.id,
        geojson: data.geojson,
        label: data.label,
        annotation_type: data.annotation_type,
      }),
    onSuccess: (res) => {
      setLastCreatedIds((prev) => [...prev.slice(-19), res.data.id])
      queryClient.invalidateQueries({ queryKey: ['annotations', slide?.id] })
    },
    onError: (err) => {
      console.error('Failed to create annotation:', err)
    },
  })

  const deleteAnnotationMutation = useMutation({
    mutationFn: (id: string) => annotationsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['annotations', slide?.id] })
    },
  })

  const updateAnnotationMutation = useMutation({
    mutationFn: (data: { id: string; label?: string; color?: string }) =>
      annotationsApi.update(data.id, { label: data.label, color: data.color }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['annotations', slide?.id] })
    },
  })

  const handleDeleteAnnotation = useCallback((id: string) => {
    deleteAnnotationMutation.mutate(id)
    if (selectedAnnotationId === id) setSelectedAnnotationId(null)
    if (lastWandAnnotationId === id) setLastWandAnnotationId(null)
  }, [selectedAnnotationId, lastWandAnnotationId])

  const handleUpdateAnnotation = useCallback((id: string, data: { label?: string; color?: string }) => {
    updateAnnotationMutation.mutate({ id, ...data })
  }, [])

  const handleUndo = useCallback(() => {
    if (lastCreatedIds.length === 0) return
    const lastId = lastCreatedIds[lastCreatedIds.length - 1]
    setLastCreatedIds((prev) => prev.slice(0, -1))
    handleDeleteAnnotation(lastId)
  }, [lastCreatedIds, handleDeleteAnnotation])

  const handleCanvasClick = useCallback(
    (event: { position?: { x: number; y: number }; preventDefaultAction?: boolean; originalEvent?: Event }) => {
      const viewer = viewerRef.current
      if (!viewer || !slide || !event.position) return

      const imgPoint = getImagePoint(viewer, event.position)
      const x = imgPoint.x
      const y = imgPoint.y

      // When no tool is active: click inside annotation → select, navigate, offer rename
      if (activeTool === null) {
        for (const ann of annotations) {
          const geojson = ann.geojson as { type?: string; geometry?: { type?: string; coordinates?: number[][][] }; coordinates?: number[][][] } | undefined
          const geom = geojson?.type === 'Feature' ? geojson.geometry : geojson
          const ring = geom?.type === 'Polygon' ? (geom.coordinates?.[0] as number[][] | undefined) : undefined
          if (!ring || ring.length < 3) continue
          if (pointInPolygon([x, y], ring)) {
            ;(event as { preventDefaultAction?: boolean }).preventDefaultAction = true
            setSelectedAnnotationId(ann.id)
            setRenameModalAnnotation(ann)
            const bbox = getAnnotationBbox(ann)
            if (bbox) {
              const cx = (bbox.minX + bbox.maxX) / 2
              const cy = (bbox.minY + bbox.maxY) / 2
              const vp = viewer.viewport.imageToViewportCoordinates(cx, cy)
              viewer.viewport.panTo(vp)
              const regionW = bbox.maxX - bbox.minX
              const imgW = slide.width_pixels ?? 10000
              const targetZoom = Math.max(1, imgW / Math.max(regionW * 1.5, 100))
              viewer.viewport.zoomTo(Math.min(targetZoom, viewer.viewport.getMaxZoom()))
            }
            return
          }
        }
        setRenameModalAnnotation(null)
        return
      }

      if (activeTool === 'wand') {
        ;(event as { preventDefaultAction?: boolean }).preventDefaultAction = true
        const origEvent = (event as { originalEvent?: Event }).originalEvent as MouseEvent | undefined

        if (origEvent?.shiftKey && lastWandAnnotationId) {
          wandMergeMutation.mutate({ annotationId: lastWandAnnotationId, x, y, tau, operation: 'union' })
        } else if (origEvent?.altKey && lastWandAnnotationId) {
          wandMergeMutation.mutate({ annotationId: lastWandAnnotationId, x, y, tau, operation: 'difference' })
        } else {
          wandSegmentAndSaveMutation.mutate({ x, y, tau })
        }
        return
      }

      if (activeTool === 'measure') {
        ;(event as { preventDefaultAction?: boolean }).preventDefaultAction = true
        if (measurePoints.length < 2) {
          const next: [number, number][] = [...measurePoints, [x, y]]
          setMeasurePoints(next)
          if (next.length === 2) {
            const umPerPx = slide.um_per_pixel ?? 1
            const dx = next[1][0] - next[0][0]
            const dy = next[1][1] - next[0][1]
            const distUm = Math.sqrt(dx * dx + dy * dy) * umPerPx
            setMeasureUm(distUm)
            const distLabel = distUm >= 1000
              ? `${(distUm / 1000).toFixed(2)} mm`
              : `${distUm.toFixed(1)} \u00B5m`
            createAnnotationMutation.mutate({
              geojson: {
                type: 'Feature',
                geometry: { type: 'LineString', coordinates: [next[0], next[1]] },
                properties: { distance_um: distUm },
              },
              label: `Measurement: ${distLabel}`,
              annotation_type: 'measure',
            })
            setTimeout(() => {
              setMeasurePoints([])
              setMeasureUm(null)
            }, 600)
          }
        } else {
          setMeasurePoints([[x, y] as [number, number]])
          setMeasureUm(null)
        }
        return
      }

      if (activeTool === 'polygon') {
        ;(event as { preventDefaultAction?: boolean }).preventDefaultAction = true
        setPolygonPoints((prev) => [...prev, [x, y]])
        return
      }

    },
    [activeTool, slide, measurePoints.length, tau, lastWandAnnotationId, annotations]
  )

  const handleCanvasPress = useCallback(
    (event: { position?: { x: number; y: number }; preventDefaultAction?: boolean }) => {
      if (!viewerRef.current || !slide || !event.position) return
      const imgPoint = getImagePoint(viewerRef.current, event.position)
      const x = imgPoint.x
      const y = imgPoint.y
      if (activeTool === 'freehand') {
        setFreehandPoints([[x, y]])
        return
      }
      if (activeTool === 'rectangle') {
        ;(event as { preventDefaultAction?: boolean }).preventDefaultAction = true
        setRectStart([x, y])
        setRectEnd([x, y])
        return
      }
    },
    [activeTool, slide]
  )

  const handleCanvasDrag = useCallback(
    (event: { position?: { x: number; y: number }; preventDefaultAction?: boolean }) => {
      if (!viewerRef.current || !event.position) return
      const imgPoint = getImagePoint(viewerRef.current, event.position)
      const x = imgPoint.x
      const y = imgPoint.y
      if (activeTool === 'freehand') {
        setFreehandPoints((prev) => (prev.length > 0 ? [...prev, [x, y]] : []))
        return
      }
      if (activeTool === 'rectangle') {
        ;(event as { preventDefaultAction?: boolean }).preventDefaultAction = true
        setRectEnd([x, y])
        return
      }
    },
    [activeTool]
  )

  const handleCanvasRelease = useCallback(
    (_event: { position?: { x: number; y: number } }) => {
      if (activeTool === 'freehand' && slide) {
        setFreehandPoints((prev) => {
          if (prev.length >= 3) {
            const ring = [...prev, prev[0]]
            const n = nextRegionNumberRef.current
            nextRegionNumberRef.current += 1
            createAnnotationMutation.mutate({
              geojson: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] } },
              annotation_type: 'freehand',
              label: `Region ${n}`,
            })
          }
          return []
        })
        return
      }
      if (activeTool === 'rectangle' && slide) {
        if (rectStart && rectEnd) {
          const [x1, y1] = rectStart
          const [x2, y2] = rectEnd
          const ring = [
            [x1, y1],
            [x2, y1],
            [x2, y2],
            [x1, y2],
            [x1, y1],
          ]
          const n = nextRegionNumberRef.current
          nextRegionNumberRef.current += 1
          createAnnotationMutation.mutate({
            geojson: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] } },
            annotation_type: 'rectangle',
            label: `Region ${n}`,
          })
        }
        setRectStart(null)
        setRectEnd(null)
        return
      }
    },
    [activeTool, slide, rectStart, rectEnd]
  )

  const handleCanvasDblClick = useCallback(
    (event: { position?: { x: number; y: number }; preventDefaultAction?: boolean }) => {
      if (activeTool !== 'polygon') return
      const viewer = viewerRef.current
      if (!viewer || !slide || polygonPoints.length < 3) return
      ;(event as { preventDefaultAction?: boolean }).preventDefaultAction = true
      const ring = [...polygonPoints, polygonPoints[0]]
      const n = nextRegionNumberRef.current
      nextRegionNumberRef.current += 1
      createAnnotationMutation.mutate({
        geojson: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] } },
        annotation_type: 'polygon',
        label: `Region ${n}`,
      })
      setPolygonPoints([])
    },
    [activeTool, slide, polygonPoints]
  )

  useEffect(() => {
    const viewer = viewerReady ?? viewerRef.current
    if (!viewer) return
    const gs = (viewer as unknown as {
      gestureSettingsMouse?: { clickToZoom: boolean; dblClickToZoom: boolean; dragToPan: boolean; scrollToZoom: boolean }
    }).gestureSettingsMouse
    if (!gs) return

    const toolActive = activeTool !== null

    // When ANY tool is active: disable drag-to-pan and click-to-zoom
    // but KEEP scroll-to-zoom so users can still zoom in/out
    gs.dragToPan = !toolActive
    gs.clickToZoom = !toolActive
    gs.dblClickToZoom = !toolActive
    gs.scrollToZoom = true

    return () => {
      gs.dragToPan = true
      gs.clickToZoom = true
      gs.dblClickToZoom = true
      gs.scrollToZoom = true
    }
  }, [viewerReady, activeTool])

  useEffect(() => {
    const viewer = viewerReady ?? viewerRef.current
    if (!viewer) return
    const needsClick =
      activeTool === 'wand' || activeTool === 'measure' || activeTool === 'polygon'
    if (needsClick) {
      viewer.addHandler('canvas-click', handleCanvasClick)
      viewer.addHandler('canvas-double-click', handleCanvasDblClick)
    }
    if (activeTool === 'freehand' || activeTool === 'rectangle') {
      viewer.addHandler('canvas-press', handleCanvasPress)
      viewer.addHandler('canvas-drag', handleCanvasDrag)
      viewer.addHandler('canvas-release', handleCanvasRelease)
    }
    return () => {
      viewer.removeHandler('canvas-click', handleCanvasClick)
      viewer.removeHandler('canvas-double-click', handleCanvasDblClick)
      viewer.removeHandler('canvas-press', handleCanvasPress)
      viewer.removeHandler('canvas-drag', handleCanvasDrag)
      viewer.removeHandler('canvas-release', handleCanvasRelease)
    }
  }, [viewerReady, activeTool, handleCanvasClick, handleCanvasDblClick, handleCanvasPress, handleCanvasDrag, handleCanvasRelease])

  const handleToggleAnnotation = useCallback((id: string) => {
    setVisibleIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const handleToggleAll = useCallback(() => {
    if (allVisible) {
      setVisibleIds(new Set())
      setAllVisible(false)
    } else {
      setVisibleIds(new Set(annotations.map((a) => a.id)))
      setAllVisible(true)
    }
  }, [allVisible, annotations])

  // Note: effectiveVisibleIds already handles allVisible=true dynamically via useMemo

  const handleSelectAnnotation = useCallback((ann: AnnotationResponse) => {
    const viewer = viewerRef.current
    if (!viewer) return
    const geom = ann.geojson?.geometry as { type?: string; coordinates?: unknown[][] } | undefined
    const ring = geom?.type === 'Polygon' ? (geom.coordinates?.[0] as number[][] | undefined) : null
    if (!ring || !Array.isArray(ring)) return
    const xs = (ring as number[][]).map((p) => p[0])
    const ys = (ring as number[][]).map((p) => p[1])
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2
    const vp = viewer.viewport.imageToViewportCoordinates(cx, cy)
    viewer.viewport.panTo(vp)
    viewer.viewport.zoomTo(viewer.viewport.getZoom() * 1.5)
  }, [])

  const handleHotspotClick = useCallback((x: number, y: number) => {
    const viewer = viewerRef.current
    if (!viewer) return
    const vp = viewer.viewport.imageToViewportCoordinates(x, y)
    viewer.viewport.panTo(vp)
    viewer.viewport.zoomTo(Math.max(viewer.viewport.getZoom(), 2))
  }, [])


  // Stable visible IDs set - avoids infinite re-render in AnnotationOverlay when allVisible=true
  const effectiveVisibleIds = useMemo(() => {
    if (allVisible) return new Set(annotations.map((a) => a.id))
    return visibleIds
  }, [allVisible, annotations, visibleIds])

  // Memoize derived polygon/measure values to prevent AnnotationOverlay useEffect from looping
  const displayPolygon = useMemo(() => {
    if (wandPreview) return wandPreview
    if (rectStart && rectEnd) {
      return [
        [rectStart[0], rectStart[1]],
        [rectEnd[0], rectStart[1]],
        [rectEnd[0], rectEnd[1]],
        [rectStart[0], rectEnd[1]],
        [rectStart[0], rectStart[1]],
      ]
    }
    if (freehandPoints.length >= 2) return freehandPoints
    if (polygonPoints.length >= 3) return [...polygonPoints, polygonPoints[0]]
    if (polygonPoints.length >= 2) return polygonPoints
    return null
  }, [wandPreview, rectStart, rectEnd, freehandPoints, polygonPoints])

  const measureDisplay = useMemo(
    () => (measurePoints.length >= 1 ? measurePoints : null),
    [measurePoints]
  )

  if (error) {
    return (
      <div className="flex h-full items-center justify-center bg-slate-950">
        <div className="rounded-xl bg-red-950/50 p-6 text-red-300 ring-1 ring-red-800">
          Failed to load slide. {error instanceof Error ? error.message : 'Unknown error'}
        </div>
      </div>
    )
  }

  if (isLoading || !slide) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-slate-950">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-blue-500 border-t-transparent" />
        <p className="text-sm text-slate-500">Loading slide…</p>
      </div>
    )
  }

  return (
    <div
      ref={viewerWrapperRef}
      className="relative h-full w-full [&:fullscreen]:h-screen [&:fullscreen]:min-h-screen [&:fullscreen]:w-screen"
    >
      <div className="absolute left-4 top-4 z-20 flex flex-col gap-2">
        <AnnotationToolbar
          activeTool={activeTool}
          onToolChange={setActiveTool}
          tau={tau}
          onTauChange={setTau}
          isWandLoading={wandIsLoading}
        />
        <ViewerControls viewerRef={viewerRef} fullScreenWrapperRef={viewerWrapperRef} />
      </div>
      <div className="absolute right-4 top-4 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={() => createWholeSlideHistoplusMutation.mutate()}
          disabled={createWholeSlideHistoplusMutation.isPending}
          className="rounded-lg bg-cyan-700 px-4 py-2 text-sm font-semibold text-white shadow-lg hover:bg-cyan-600 disabled:opacity-50"
          title="Run HistoPLUS on the entire slide (tiled) with progress"
        >
          {createWholeSlideHistoplusMutation.isPending ? 'Preparing…' : 'HistoPLUS Whole Slide'}
        </button>
        <div className="flex items-center gap-1">
          <div className="flex rounded-md overflow-hidden border border-slate-600">
            <button
              type="button"
              onClick={() => setGigatimeRenderMode('mif')}
              className={`px-2 py-1.5 text-xs font-medium ${gigatimeRenderMode === 'mif' ? 'bg-purple-700 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
              title="mIF mode: dark background, fluorescence-like"
            >
              mIF
            </button>
            <button
              type="button"
              onClick={() => setGigatimeRenderMode('overlay')}
              className={`px-2 py-1.5 text-xs font-medium ${gigatimeRenderMode === 'overlay' ? 'bg-purple-700 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
              title="Overlay mode: on H&E"
            >
              Overlay
            </button>
          </div>
          <button
            type="button"
            onClick={() => createWholeSlideGigatimeMutation.mutate()}
            disabled={createWholeSlideGigatimeMutation.isPending}
            className="rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold text-white shadow-lg hover:bg-purple-600 disabled:opacity-50"
            title="Run GigaTIME on the entire slide (tiled) with progress"
          >
            {createWholeSlideGigatimeMutation.isPending ? 'Preparing…' : 'GigaTIME Whole Slide'}
          </button>
        </div>
        <button
          type="button"
          disabled={downloadSlideLoading}
          onClick={async () => {
            const viewer = viewerReady ?? viewerRef.current
            if (!viewer) return
            setDownloadSlideLoading(true)
            try {
              const vp = viewer.viewport
              const bounds = vp.getBounds()
              const imageRect = vp.viewportToImageRectangle(bounds)
              const x = Math.max(0, Math.floor(imageRect.x))
              const y = Math.max(0, Math.floor(imageRect.y))
              const w = Math.max(1, Math.ceil(imageRect.width))
              const h = Math.max(1, Math.ceil(imageRect.height))
              const drawer = (viewer as unknown as { drawer?: { canvas?: HTMLCanvasElement } }).drawer
              const canvas = drawer?.canvas
              const outWidth = canvas ? Math.min(2048, canvas.width) : 800
              const outHeight = canvas ? Math.min(2048, canvas.height) : 600
              const { data } = await slidesApi.downloadViewport(slide.id, {
                x,
                y,
                w,
                h,
                out_width: outWidth,
                out_height: outHeight,
              })
              const url = URL.createObjectURL(data as Blob)
              const a = document.createElement('a')
              a.href = url
              a.download = 'slide-viewport.png'
              a.click()
              URL.revokeObjectURL(url)
            } finally {
              setDownloadSlideLoading(false)
            }
          }}
          className="rounded-lg bg-slate-800/90 px-4 py-2 text-sm font-medium text-white shadow-lg hover:bg-slate-700 disabled:opacity-50"
        >
          {downloadSlideLoading ? 'Downloading…' : 'Download Slide'}
        </button>
        <ExportButton slideId={slide.id} />
        <Link
          to={`/cases/${slide.case_case_id || slide.case_id}`}
          className="rounded-lg bg-slate-800/90 px-4 py-2 text-sm font-medium text-white shadow-lg hover:bg-slate-700"
        >
          Back to Case
        </Link>
      </div>
      {renameModalAnnotation && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-xl">
            <h3 className="mb-2 text-sm font-semibold text-white">Rename this annotation?</h3>
            <input
              type="text"
              defaultValue={renameModalAnnotation.label ?? ''}
              className="mb-3 w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:ring-2 focus:ring-cyan-500"
              placeholder="Region name"
              id="rename-annotation-input"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const val = (e.target as HTMLInputElement).value.trim()
                  if (val) {
                    handleUpdateAnnotation(renameModalAnnotation.id, { label: val })
                    setRenameModalAnnotation(null)
                  }
                }
                if (e.key === 'Escape') setRenameModalAnnotation(null)
              }}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRenameModalAnnotation(null)}
                className="flex-1 rounded-lg bg-slate-700 py-2 text-sm font-medium text-slate-200 hover:bg-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const input = document.getElementById('rename-annotation-input') as HTMLInputElement
                  const val = input?.value?.trim()
                  if (val) {
                    handleUpdateAnnotation(renameModalAnnotation.id, { label: val })
                    setRenameModalAnnotation(null)
                  }
                }}
                className="flex-1 rounded-lg bg-cyan-600 py-2 text-sm font-semibold text-white hover:bg-cyan-500"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
      {wandIsLoading && (
        <div className="absolute left-1/2 top-4 z-30 -translate-x-1/2 rounded-lg bg-blue-600/90 px-4 py-2 text-sm font-medium text-white shadow-lg">
          <span className="mr-2 inline-block h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />
          Selecting region...
        </div>
      )}
      <div className="relative h-full w-full">
        <WSIViewer slide={slide} viewerRef={viewerRef} onViewerReady={setViewerReady} />
        <AnnotationOverlay
          viewer={viewerReady ?? viewerRef.current}
          annotations={annotations}
          visibleIds={effectiveVisibleIds}
          polygon={displayPolygon}
          measurementPoints={measureDisplay}
          measurementUm={measureUm ?? null}
          selectedAnnotationId={selectedAnnotationId}
        />
        <PredictionOverlay
          viewer={viewerReady ?? viewerRef.current}
          predictions={predictions}
          visibleIds={predictionVisibleIds}
          opacity={predictionOpacity}
          focusedPredictionId={focusedPredictionId}
        />
        <GigatimeOverlay
          viewer={viewerReady ?? viewerRef.current}
          predictions={predictions}
          visibleIds={predictionVisibleIds}
          renderMode={gigatimeRenderMode}
          onRenderModeChange={setGigatimeRenderMode}
        />
        {activeWsiPrediction && pointerPx && showPointerHud && (activeWsiPrediction.status === 'running' || activeWsiPrediction.status === 'pending') && (
          <div
            className="absolute z-30 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 shadow-xl"
            style={{ left: pointerPx.x + 14, top: pointerPx.y + 14, pointerEvents: 'none' }}
          >
            <div className="mb-1 flex items-center justify-between gap-3">
              <span className="font-semibold text-slate-100">{activeWsiPrediction.model_name ?? 'Analysis'}</span>
              <span className="font-mono text-slate-300">
                {activeWsiPrediction.progress ? `${activeWsiPrediction.progress}%` : '…'}
              </span>
            </div>
            <div className="h-2 w-40 overflow-hidden rounded bg-slate-800">
              <div
                className="h-full bg-cyan-500"
                style={{ width: `${Math.max(0, Math.min(100, Number(activeWsiPrediction.progress ?? 0) || 0))}%` }}
              />
            </div>
            {activeWsiPrediction.logs && (
              <div className="mt-1 max-w-56 truncate text-[11px] text-slate-400" title={activeWsiPrediction.logs}>
                {activeWsiPrediction.logs}
              </div>
            )}
          </div>
        )}
      </div>
      <AnnotationPanel
        annotations={annotations}
        visibleIds={effectiveVisibleIds}
        allVisible={allVisible}
        onToggleAnnotation={handleToggleAnnotation}
        onToggleAll={handleToggleAll}
        onSelectAnnotation={handleSelectAnnotation}
        onDeleteAnnotation={handleDeleteAnnotation}
        onUpdateAnnotation={handleUpdateAnnotation}
        selectedAnnotationId={selectedAnnotationId}
        onSetSelected={setSelectedAnnotationId}
        slideWidth={slide.width_pixels ?? 10000}
        slideHeight={slide.height_pixels ?? 10000}
        slideId={slide.id}
        predictions={predictions}
        predictionVisibleIds={predictionVisibleIds}
        onTogglePrediction={(id) => {
          setPredictionVisibleIds((prev) => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
          })
        }}
        predictionOpacity={predictionOpacity}
        onPredictionOpacityChange={setPredictionOpacity}
        onDeletePrediction={(id) => {
          predictionsApi.delete(id).then(() =>
            queryClient.invalidateQueries({ queryKey: ['predictions', slide.id] })
          )
        }}
        focusedPredictionId={focusedPredictionId}
        onFocusPrediction={setFocusedPredictionId}
        gigatimeRenderMode={gigatimeRenderMode}
        onNavigateToPrediction={(predId) => {
          setFocusedPredictionId(predId)
          const viewer = viewerRef.current
          if (!viewer) return
          const pred = predictions.find((p) => p.id === predId)
          if (!pred?.result_geojson) return
          const fc = pred.result_geojson as { features?: { geometry?: { coordinates?: number[][][] } }[] }
          const feats = fc?.features
          if (!feats || feats.length === 0) return
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
          for (const f of feats) {
            const ring = f.geometry?.coordinates?.[0]
            if (!ring) continue
            for (const [px, py] of ring) {
              if (px < minX) minX = px
              if (py < minY) minY = py
              if (px > maxX) maxX = px
              if (py > maxY) maxY = py
            }
          }
          if (!isFinite(minX)) return
          const cx = (minX + maxX) / 2
          const cy = (minY + maxY) / 2
          const vp = viewer.viewport.imageToViewportCoordinates(cx, cy)
          viewer.viewport.panTo(vp)
          const regionW = maxX - minX
          const imgW = slide.width_pixels ?? 10000
          const targetZoom = Math.max(1, imgW / Math.max(regionW * 1.5, 100))
          viewer.viewport.zoomTo(Math.min(targetZoom, viewer.viewport.getMaxZoom()))
        }}
        annotationIdsToDelete={annotationIdsToDelete}
        onAnnotationIdsToDeleteChange={setAnnotationIdsToDelete}
        onBatchDeleteAnnotations={() => {
          annotationIdsToDelete.forEach((id) => handleDeleteAnnotation(id))
          setAnnotationIdsToDelete(new Set())
        }}
      />
      <HotspotMarkers hotspots={hotspots} onHotspotClick={handleHotspotClick} />
      <SlideInfo
        stain={slide.stain}
        testName={slide.test_name}
        magnification={slide.magnification}
      />
      <ScaleBar
        umPerPixel={slide.um_per_pixel}
        viewerWidthPx={typeof window !== 'undefined' ? window.innerWidth : 1200}
      />
      {/* Status bar */}
      <div className="absolute bottom-0 left-0 right-0 z-20 flex h-9 items-center justify-between border-t border-slate-700 bg-slate-900 px-4 text-xs text-slate-400">
        {/* Left: tool hint */}
        <div className="flex items-center gap-3">
          {activeTool ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                <span className="font-medium text-blue-300">{activeTool.charAt(0).toUpperCase() + activeTool.slice(1)} active</span>
              </span>
              <span className="text-slate-600">·</span>
              {activeTool === 'polygon' && <span>Click vertices · Double-click to close</span>}
              {activeTool === 'rectangle' && <span>Click and drag to draw</span>}
              {activeTool === 'freehand' && <span>Click and drag to paint</span>}
              {activeTool === 'measure' && <span>Click two points to measure</span>}
              <span className="text-slate-600">·</span>
              <span className="text-slate-500">Esc to deselect</span>
            </>
          ) : (
            <span>Scroll to zoom · Drag to pan · P / R / B / M to pick a tool</span>
          )}
        </div>
        {/* Right: counts + undo */}
        <div className="flex items-center gap-3">
          {selectedAnnotationId && (
            <span className="flex items-center gap-1 text-blue-400">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
              1 selected · Del to delete
            </span>
          )}
          {lastCreatedIds.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              title="Undo last annotation (Ctrl+Z)"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
              </svg>
              Undo
            </button>
          )}
          <span className="text-slate-500">{annotations.length} annotation{annotations.length !== 1 ? 's' : ''}</span>
        </div>
      </div>
    </div>
  )
}
