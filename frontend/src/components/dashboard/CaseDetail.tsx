import { Suspense, lazy } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { casesApi } from '../../api/client'
import BlockForm from '../blocks/BlockForm'

const GrossSpecimenSection = lazy(() => import('../threed/GrossSpecimenSection'))
const GrossingSection = lazy(() => import('../grossing/GrossingSection'))

export default function CaseDetail() {
  const { caseId } = useParams<{ caseId: string }>()
  const queryClient = useQueryClient()

  const { data: caseData, isLoading, error } = useQuery({
    queryKey: ['case', caseId],
    queryFn: async () => {
      if (!caseId) throw new Error('No case ID')
      const res = await casesApi.get(caseId)
      return res.data
    },
    enabled: !!caseId,
  })

  if (error) {
    return (
      <div className="rounded-lg bg-red-50 p-4 text-red-700">
        Failed to load case. {error instanceof Error ? error.message : 'Unknown error'}
      </div>
    )
  }

  if (isLoading || !caseData) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-8 w-48 bg-gray-200 rounded" />
        <div className="h-32 bg-gray-200 rounded" />
        <div className="h-64 bg-gray-200 rounded" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link to="/" className="text-blue-600 hover:text-blue-800">
          ← Back to Dashboard
        </Link>
        <Link
          to={`/upload?caseId=${caseData.case_id}`}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Upload Slide
        </Link>
      </div>

      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <h1 className="text-2xl font-bold text-gray-900">Case {caseData.case_id}</h1>
        <dl className="mt-4 grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-sm font-medium text-gray-500">Organ System</dt>
            <dd className="text-gray-900">{caseData.organ_system}</dd>
          </div>
          {caseData.clinical_notes && (
            <div className="sm:col-span-2">
              <dt className="text-sm font-medium text-gray-500">Clinical Notes</dt>
              <dd className="text-gray-900">{caseData.clinical_notes}</dd>
            </div>
          )}
          {caseData.tnm_staging && (
            <div>
              <dt className="text-sm font-medium text-gray-500">TNM Staging</dt>
              <dd className="text-gray-900">{caseData.tnm_staging}</dd>
            </div>
          )}
          <div>
            <dt className="text-sm font-medium text-gray-500">Blocks</dt>
            <dd className="text-gray-900">{caseData.block_count}</dd>
          </div>
          <div>
            <dt className="text-sm font-medium text-gray-500">Slides</dt>
            <dd className="text-gray-900">{caseData.slide_count}</dd>
          </div>
        </dl>
      </div>

      <Suspense fallback={<div className="animate-pulse h-32 rounded-xl bg-slate-100" />}>
        <GrossingSection caseId={caseData.id} />
      </Suspense>

      <Suspense fallback={<div className="animate-pulse h-32 rounded-xl bg-slate-100" />}>
        <GrossSpecimenSection caseId={caseData.id} blocks={caseData.blocks || []} />
      </Suspense>

      <div className="space-y-4">
        <h2 className="text-lg font-semibold text-gray-900">Blocks & Slides</h2>
        <BlockForm
          caseId={caseData.case_id}
          onSuccess={() => queryClient.invalidateQueries({ queryKey: ['case', caseId] })}
        />
      {caseData.blocks && caseData.blocks.length > 0 ? (
          <div className="space-y-4">
          {caseData.blocks.map((block) => (
            <div
              key={block.id}
              className="rounded-lg border border-gray-200 bg-white p-4"
            >
              <h3 className="font-medium text-gray-900">
                Block {block.block_id}
                {block.storage_location && (
                  <span className="ml-2 text-sm text-gray-500">
                    ({block.storage_location})
                  </span>
                )}
              </h3>
              {block.slides && block.slides.length > 0 ? (
                <ul className="mt-2 space-y-1">
                  {block.slides.map((slide) => (
                    <li key={slide.id}>
                      <Link
                        to={`/viewer/${slide.id}`}
                        className="text-blue-600 hover:text-blue-800"
                      >
                        {slide.slide_id} — {slide.test_name} ({slide.stain})
                        {slide.annotation_count != null && slide.annotation_count > 0 && (
                          <span className="ml-1 text-xs text-gray-500">
                            ({slide.annotation_count} annotation{slide.annotation_count !== 1 ? 's' : ''})
                          </span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-gray-500">No slides</p>
              )}
            </div>
          ))}
          </div>
      ) : (
        <p className="text-gray-500">No blocks yet. Add a block above.</p>
      )}
      </div>
    </div>
  )
}
