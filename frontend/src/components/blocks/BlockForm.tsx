import { useCallback, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { blocksApi } from '../../api/client'

interface BlockFormProps {
  caseId: string
  onSuccess?: () => void
}

export default function BlockForm({ caseId, onSuccess }: BlockFormProps) {
  const [blockId, setBlockId] = useState('')
  const [storageLocation, setStorageLocation] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onDrop = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles.length > 0) setPhoto(acceptedFiles[0])
  }, [])

  const { getRootProps, getInputProps } = useDropzone({
    onDrop,
    accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.webp'] },
    maxFiles: 1,
    onDropRejected: () => setError('Please use JPG, PNG or WebP'),
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!blockId.trim()) return
    setLoading(true)
    setError(null)
    try {
      await blocksApi.create({
        block_id: blockId.trim(),
        case_id: caseId,
        storage_location: storageLocation.trim() || undefined,
        photo: photo || undefined,
      })
      setBlockId('')
      setStorageLocation('')
      setPhoto(null)
      onSuccess?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add block')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <input
          type="text"
          placeholder="Block ID"
          value={blockId}
          onChange={(e) => setBlockId(e.target.value)}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm"
        />
        <input
          type="text"
          placeholder="Storage location (optional)"
          value={storageLocation}
          onChange={(e) => setStorageLocation(e.target.value)}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div
          {...getRootProps()}
          className="cursor-pointer rounded-md border-2 border-dashed border-gray-300 px-4 py-2 text-sm text-gray-600 hover:border-gray-400 hover:bg-gray-50"
        >
          <input {...getInputProps()} />
          {photo ? photo.name : 'Add block photo (optional)'}
        </div>
        <button
          type="submit"
          disabled={loading}
          className="rounded-md bg-gray-600 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-50"
        >
          {loading ? 'Adding...' : 'Add Block'}
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  )
}
