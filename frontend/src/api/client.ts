import axios from 'axios'

const API_URL = import.meta.env.VITE_API_URL || ''

export const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
})

// Types matching backend schemas
export interface CaseResponse {
  id: string
  case_id: string
  organ_system: string
  clinical_notes: string | null
  impression: string | null
  ca_type_classification: string | null
  tnm_staging: string | null
  created_at: string
  updated_at: string
  block_count: number
  slide_count: number
}

export interface SlideSummary {
  id: string
  slide_id: string
  test_name: string
  stain: string
  annotation_count?: number
}

export interface BlockWithSlides {
  id: string
  block_id: string
  storage_location: string | null
  slide_count: number
  slides: SlideSummary[]
}

export interface CaseDetailResponse extends CaseResponse {
  blocks: BlockWithSlides[]
}

export interface SlideResponse {
  id: string
  slide_id: string
  block_id: string
  case_id: string
  case_case_id?: string | null
  test_name: string
  stain: string
  file_path: string | null
  file_format: string | null
  width_pixels: number | null
  height_pixels: number | null
  magnification: number | null
  um_per_pixel: number | null
  max_zoom_level: number | null
  upload_status: string
  created_at: string
}

export interface LatestSlidePrefill {
  test_name: string
  stain: string
  organ_system: string
  clinical_notes: string | null
  impression: string | null
  ca_type_classification: string | null
  tnm_staging: string | null
}

export const casesApi = {
  list: (params?: { search?: string; sort?: string; page?: number; limit?: number }) =>
    api.get<CaseResponse[]>('/api/cases', { params }),
  get: (caseId: string) => api.get<CaseDetailResponse>(`/api/cases/${caseId}`),
  getLatestSlidePrefill: (caseId: string) =>
    api.get<LatestSlidePrefill>(`/api/cases/${caseId}/latest-slide`),
  create: (data: { case_id: string; organ_system: string; clinical_notes?: string; impression?: string; ca_type_classification?: string; tnm_staging?: string }) =>
    api.post<CaseResponse>('/api/cases', data),
  update: (caseId: string, data: Partial<{ organ_system: string; clinical_notes: string; impression: string; ca_type_classification: string; tnm_staging: string }>) =>
    api.put<CaseResponse>(`/api/cases/${caseId}`, data),
}

export const blocksApi = {
  create: (data: {
    block_id: string
    case_id: string
    storage_location?: string
    photo?: File
  }) => {
    const formData = new FormData()
    formData.append('block_id', data.block_id)
    formData.append('case_id', data.case_id)
    if (data.storage_location) formData.append('storage_location', data.storage_location)
    if (data.photo) formData.append('photo', data.photo)
    return api.post('/api/blocks', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
}

export interface SeeOnlyCellsParams {
  x: number
  y: number
  w: number
  h: number
  out_width: number
  out_height: number
  normalize_bg: boolean
  normalize_bg_scale: number
  pink_adjust: boolean
  pink_scale: number
  cells_only: number
  polygons?: number[][][] | null
}

export interface DownloadViewportParams {
  x: number
  y: number
  w: number
  h: number
  out_width: number
  out_height: number
}

export const slidesApi = {
  list: (caseId?: string) => api.get<SlideResponse[]>('/api/slides', { params: caseId ? { case_id: caseId } : {} }),
  get: (slideId: string) => api.get<SlideResponse>(`/api/slides/${slideId}`),
  seeOnlyCells: (slideId: string, params: SeeOnlyCellsParams) =>
    api.post<Blob>(`/api/slides/${slideId}/see-only-cells`, params, { responseType: 'blob' }),
  downloadViewport: (slideId: string, params: DownloadViewportParams) =>
    api.post<Blob>(`/api/slides/${slideId}/download-viewport`, params, { responseType: 'blob' }),
}

export interface UploadOptions {
  onUploadProgress?: (progressEvent: { loaded: number; total?: number }) => void
  signal?: AbortSignal | null
}

export const uploadApi = {
  upload: (formData: FormData, options?: UploadOptions) =>
    api.post<{ slide_id: string; case_id: string; status: string }>('/api/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: options?.onUploadProgress,
      ...(options?.signal && { signal: options.signal }),
    }),
}

export function getIiifInfoUrl(slideId: string): string {
  return `${API_URL}/iiif/${slideId}/info.json`
}

export interface WandSegmentRequest {
  slide_id: string
  x: number
  y: number
  tau?: number
  channel?: 'hematoxylin' | 'eosin' | 'mean_od'
}

export interface WandSegmentResponse {
  type: string
  geometry: { type: string; coordinates: number[][][] }
  properties: { tau: number; channel: string }
}

export interface WandMergeRequest {
  annotation_id: string
  slide_id: string
  x: number
  y: number
  tau?: number
  channel?: 'hematoxylin' | 'eosin' | 'mean_od'
  operation: 'union' | 'difference'
}

export const wandApi = {
  segment: (data: WandSegmentRequest, options?: { signal?: AbortSignal }) =>
    api.post<WandSegmentResponse>('/api/wand/segment', data, {
      ...(options?.signal && { signal: options.signal }),
    }),
  segmentAndSave: (data: WandSegmentRequest) =>
    api.post<AnnotationResponse>('/api/wand/segment-and-save', data),
  merge: (data: WandMergeRequest) =>
    api.post<AnnotationResponse>('/api/wand/merge', data),
}

export interface AnnotationResponse {
  id: string
  slide_id: string
  geojson: { type: string; geometry?: { type: string; coordinates: unknown }; properties?: Record<string, unknown> }
  label: string | null
  description: string | null
  annotation_type: string | null
  color: string
  opacity?: number
  parent_id?: string | null
  creator: string | null
  version: number
  created_at: string
}

export const annotationsApi = {
  list: (slideId: string) => api.get<AnnotationResponse[]>(`/api/annotations`, { params: { slide_id: slideId } }),
  create: (data: { slide_id: string; geojson: object; label?: string; description?: string; annotation_type?: string; color?: string; opacity?: number }) =>
    api.post<AnnotationResponse>('/api/annotations', data),
  update: (id: string, data: { geojson?: object; label?: string; description?: string; color?: string; opacity?: number }) =>
    api.put<AnnotationResponse>(`/api/annotations/${id}`, data),
  delete: (id: string) => api.delete(`/api/annotations/${id}`),
  /** Import annotations from a GeoJSON file (FeatureCollection). */
  import: (slideId: string, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return api.post<{ imported: number }>(`/api/annotations/import/${slideId}`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
}

export const hotspotsApi = {
  get: (slideId: string) => api.get<{ hotspots: { x: number; y: number; score: number }[] }>(`/api/hotspots/${slideId}`),
}

export function getExportUrl(slideId: string, format: 'qupath' | 'dsa' | 'geojson'): string {
  return `${API_URL}/api/export/${format}/${slideId}`
}

// ── Phase 4: AI Predictions ────────────────────────────────────────

export interface ModelRegistryResponse {
  id: string
  name: string
  version: string
  description: string | null
  model_type: string | null
  target: string
  parameters: string | null
}

export interface PredictionResponse {
  id: string
  slide_id: string
  model_name: string | null
  model_version: string | null
  status: 'pending' | 'running' | 'completed' | 'failed'
  result_geojson: { type: string; features: unknown[] } | null
  result_summary: { total_objects?: number; class_counts?: Record<string, number>; ki67_index?: number; error?: string } | null
  progress?: string | null
  logs?: string | null
  created_at: string
}

export const predictionsApi = {
  listModels: () => api.get<ModelRegistryResponse[]>('/api/models'),
  getModel: (id: string) => api.get<ModelRegistryResponse>(`/api/models/${id}`),
  create: (data: { slide_id: string; model_id: string; region_geojson?: object; parameters?: object }) =>
    api.post<PredictionResponse>('/api/predictions', data),
  get: (id: string) => api.get<PredictionResponse>(`/api/predictions/${id}`),
  list: (slideId?: string) => api.get<PredictionResponse[]>('/api/predictions', { params: slideId ? { slide_id: slideId } : {} }),
  delete: (id: string) => api.delete(`/api/predictions/${id}`),
  start: (id: string) => api.post<{ status: string; prediction_id: string }>(`/api/predictions/${id}/start`, {}),
  cancel: (id: string) => api.post<{ status: string; prediction_id: string }>(`/api/predictions/${id}/cancel`, {}),
}

// ── HistoPLUS tile inference (CellViT overlay) ───────────────────────

export interface HistoPLUSCell {
  x: number
  y: number
  type: string
  confidence: number
}

export interface InferTileResponse {
  cells: HistoPLUSCell[]
  mask: string | null
}

export const histoplusApi = {
  inferTile: (formData: FormData) =>
    api.post<InferTileResponse>('/api/infer_tile', formData),
}

// ── Phase 3: Gross Specimens & 3D ──────────────────────────────────

export interface GrossSpecimenResponse {
  id: string
  case_id: string
  photos: string[]
  model_3d_path: string | null
  model_format: string | null
  status: 'no_model' | 'processing' | 'ready' | 'error'
  error_message: string | null
  created_at: string
  updated_at: string
}

export interface ReconstructionStatus {
  status: string
  error_message: string | null
  model_path: string | null
}

export interface CutPlaneResponse {
  id: string
  case_id: string
  block_id: string | null
  gross_specimen_id: string | null
  position: [number, number, number]
  normal: [number, number, number]
  dimensions: { width?: number; height?: number } | null
  label: string | null
  color: string
  created_at: string
}

export const grossApi = {
  get: (caseId: string) =>
    api.get<GrossSpecimenResponse>(`/api/gross/${caseId}`),
  uploadPhotos: (caseId: string, files: File[]) => {
    const fd = new FormData()
    files.forEach((f) => fd.append('files', f))
    return api.post<GrossSpecimenResponse>(`/api/gross/${caseId}/photos`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
  generate3D: (caseId: string) =>
    api.post<ReconstructionStatus>(`/api/gross/${caseId}/generate`),
  getStatus: (caseId: string) =>
    api.get<ReconstructionStatus>(`/api/gross/${caseId}/status`),
  uploadModel: (caseId: string, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return api.post<GrossSpecimenResponse>(`/api/gross/${caseId}/upload-model`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
  getModelUrl: (caseId: string) => `${API_URL}/api/gross/${caseId}/model`,
  getPhotoUrl: (caseId: string, filename: string) =>
    `${API_URL}/api/gross/${caseId}/photos/${filename}`,
}

export const cutPlanesApi = {
  list: (caseId: string) =>
    api.get<CutPlaneResponse[]>('/api/cut-planes', { params: { case_id: caseId } }),
  create: (data: {
    case_id: string
    block_id?: string
    position: [number, number, number]
    normal: [number, number, number]
    dimensions?: { width?: number; height?: number }
    label?: string
    color?: string
  }) => api.post<CutPlaneResponse>('/api/cut-planes', data),
  update: (id: string, data: {
    block_id?: string
    position?: [number, number, number]
    normal?: [number, number, number]
    dimensions?: { width?: number; height?: number }
    label?: string
    color?: string
  }) => api.put<CutPlaneResponse>(`/api/cut-planes/${id}`, data),
  delete: (id: string) => api.delete(`/api/cut-planes/${id}`),
}

// ── Grossing Mode ───────────────────────────────────────────────────

export interface GrossingSessionResponse {
  id: string
  case_id: string
  image_path: string
  mask_path: string | null
  fragment_data: { id: string; bbox: number[]; centroid: number[]; area: number }[]
  features: { avg_rgb?: number[]; avg_hsv?: number[]; contrast?: number; entropy?: number; variance?: number }
  specimen_details: { pieces_count?: number; length_mm?: number; width_mm?: number; depth_mm?: number }
  block_assignments: { block_id: string; box: { x: number; y: number; w: number; h: number }; fragment_ids?: string[] }[]
  tiny_fragment_mode: boolean
  created_at: string
  updated_at: string
}

export const grossingApi = {
  upload: (caseId: string, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return api.post<GrossingSessionResponse>(`/api/grossing?case_id=${caseId}`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
  list: (caseId: string) =>
    api.get<GrossingSessionResponse[]>(`/api/grossing/case/${caseId}`),
  get: (sessionId: string) =>
    api.get<GrossingSessionResponse>(`/api/grossing/${sessionId}`),
  update: (sessionId: string, data: {
    specimen_details?: Record<string, unknown>
    block_assignments?: { block_id: string; box: { x: number; y: number; w: number; h: number }; fragment_ids?: string[] }[]
    tiny_fragment_mode?: boolean
    pieces_count_override?: number
  }) => api.patch<GrossingSessionResponse>(`/api/grossing/${sessionId}`, data),
  getImageUrl: (sessionId: string) => `${API_URL}/api/grossing/${sessionId}/image`,
  saveBlocks: (sessionId: string) =>
    api.post<{ created: { id: string; block_id: string; box: object }[]; message: string }>(
      `/api/grossing/${sessionId}/save-blocks`
    ),
}
