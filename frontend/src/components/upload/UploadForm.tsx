import { useMutation, useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { useNavigate, useSearchParams } from 'react-router-dom'
import axios from 'axios'
import { casesApi, uploadApi } from '../../api/client'

const MANDATORY_FIELDS = [
  'case_id',
  'block_id',
  'slide_id',
  'test_name',
  'stain',
  'organ_system',
] as const

export default function UploadForm() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const prefillCaseId = searchParams.get('caseId') || ''

  const [file, setFile] = useState<File | null>(null)
  const [formData, setFormData] = useState({
    case_id: prefillCaseId,
    block_id: '',
    slide_id: '',
    test_name: '',
    stain: '',
    organ_system: '',
    clinical_notes: '',
    impression: '',
    ca_type_classification: '',
    tnm_staging: '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [uploadProgress, setUploadProgress] = useState(0)
  const abortControllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (prefillCaseId) {
      setFormData((prev) => ({ ...prev, case_id: prefillCaseId }))
    }
  }, [prefillCaseId])

  const { data: existingCase } = useQuery({
    queryKey: ['case-prefill', formData.case_id],
    queryFn: async () => {
      if (!formData.case_id.trim()) return null
      try {
        const res = await casesApi.get(formData.case_id.trim())
        return res.data
      } catch {
        return null
      }
    },
    enabled: formData.case_id.length >= 2,
  })

  const { data: latestSlidePrefill } = useQuery({
    queryKey: ['latest-slide-prefill', formData.case_id],
    queryFn: async () => {
      if (!formData.case_id.trim()) return null
      try {
        const res = await casesApi.getLatestSlidePrefill(formData.case_id.trim())
        return res.data
      } catch {
        return null
      }
    },
    enabled: formData.case_id.length >= 2,
  })

  const onDrop = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles.length > 0) {
      setFile(acceptedFiles[0])
    }
  }, [])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'image/jp2': ['.jp2'],
      'image/jpx': ['.jp2'],
      'image/jpeg2000': ['.jp2'],
      'application/octet-stream': ['.jp2', '.svs', '.tiff', '.tif', '.ndpi'],
    },
    maxFiles: 1,
    disabled: false,
  })

  const updateField = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: '' }))
  }

  const validate = () => {
    const newErrors: Record<string, string> = {}
    for (const field of MANDATORY_FIELDS) {
      if (!formData[field]?.trim()) {
        newErrors[field] = 'Required'
      }
    }
    if (!file) {
      newErrors.file = 'Please select a .jp2 file'
    }
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const uploadMutation = useMutation({
    mutationFn: async ({
      signal,
      onProgress,
    }: {
      signal: AbortSignal
      onProgress: (percent: number) => void
    }): Promise<{ slide_id: string; case_id: string; status: string }> => {
      if (!file) throw new Error('No file')
      const fd = new FormData()
      fd.append('file', file)
      for (const [k, v] of Object.entries(formData)) {
        if (v) fd.append(k, v)
      }
      const res = await uploadApi.upload(fd, {
        signal,
        onUploadProgress: (e) => {
          const percent = e.total ? Math.round((e.loaded / e.total) * 100) : 0
          onProgress(percent)
        },
      })
      return res.data
    },
    onSuccess: (data: { slide_id: string }) => {
      navigate(`/viewer/${data.slide_id}`)
    },
    onSettled: () => {
      setUploadProgress(0)
      abortControllerRef.current = null
    },
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate()) return
    abortControllerRef.current = new AbortController()
    uploadMutation.mutate({
      signal: abortControllerRef.current.signal,
      onProgress: setUploadProgress,
    })
  }

  const handleCancelUpload = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-6 text-2xl font-bold text-gray-900">Upload Slide</h1>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div
          {...getRootProps()}
          className={`cursor-pointer rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
            isDragActive ? 'border-blue-500 bg-blue-50' : 'border-gray-300 hover:border-gray-400'
          }`}
        >
          <input {...getInputProps()} />
          {file ? (
            <p className="text-gray-700">{file.name}</p>
          ) : (
            <p className="text-gray-500">
              Drag and drop a .jp2 file here, or click to select
            </p>
          )}
          {errors.file && (
            <p className="mt-2 text-sm text-red-600">{errors.file}</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {MANDATORY_FIELDS.map((field) => (
            <div key={field}>
              <label className="block text-sm font-medium text-gray-700">
                {field.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}{' '}
                <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={formData[field]}
                onChange={(e) => updateField(field, e.target.value)}
                onBlur={() => {
                  if (field === 'case_id') {
                    if (latestSlidePrefill) {
                      setFormData((prev) => ({
                        ...prev,
                        test_name: latestSlidePrefill.test_name || prev.test_name,
                        stain: latestSlidePrefill.stain || prev.stain,
                        organ_system: latestSlidePrefill.organ_system || prev.organ_system,
                        clinical_notes: latestSlidePrefill.clinical_notes || prev.clinical_notes,
                        impression: latestSlidePrefill.impression || prev.impression,
                        ca_type_classification: latestSlidePrefill.ca_type_classification || prev.ca_type_classification,
                        tnm_staging: latestSlidePrefill.tnm_staging || prev.tnm_staging,
                      }))
                    } else if (existingCase) {
                      setFormData((prev) => ({
                        ...prev,
                        organ_system: existingCase.organ_system || prev.organ_system,
                        clinical_notes: existingCase.clinical_notes || prev.clinical_notes,
                        impression: existingCase.impression || prev.impression,
                        tnm_staging: existingCase.tnm_staging || prev.tnm_staging,
                      }))
                    }
                  }
                }}
                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              {errors[field] && (
                <p className="mt-1 text-sm text-red-600">{errors[field]}</p>
              )}
            </div>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {(['clinical_notes', 'impression', 'ca_type_classification', 'tnm_staging'] as const).map(
            (field) => (
              <div key={field} className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700">
                  {field.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                </label>
                <input
                  type="text"
                  value={formData[field]}
                  onChange={(e) => updateField(field, e.target.value)}
                  className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            )
          )}
        </div>

        {uploadMutation.isPending && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm text-gray-600">
              <span>Uploading...</span>
              <span>{uploadProgress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200">
              <div
                className="h-full bg-blue-600 transition-all duration-300"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
            <button
              type="button"
              onClick={handleCancelUpload}
              className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={uploadMutation.isPending}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {uploadMutation.isPending ? 'Uploading...' : 'Upload'}
          </button>
          {uploadMutation.isError && !axios.isCancel(uploadMutation.error) && (
            <p className="text-sm text-red-600">
              {uploadMutation.error && typeof uploadMutation.error === 'object' && 'response' in uploadMutation.error
                ? String((uploadMutation.error as { response?: { data?: { detail?: unknown } } }).response?.data?.detail ?? 'Upload failed')
                : uploadMutation.error instanceof Error
                  ? uploadMutation.error.message
                  : 'Upload failed'}
            </p>
          )}
        </div>
      </form>
    </div>
  )
}
