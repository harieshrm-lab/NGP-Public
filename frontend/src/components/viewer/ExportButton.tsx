import { useQueryClient } from '@tanstack/react-query'
import { api, annotationsApi } from '../../api/client'
import { useEffect, useRef, useState } from 'react'

interface ExportButtonProps {
  slideId: string
}

export default function ExportButton({ slideId }: ExportButtonProps) {
  const queryClient = useQueryClient()
  const importInputRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)

  const formats = [
    { id: 'qupath' as const, label: 'QuPath' },
    { id: 'dsa' as const, label: 'DSA' },
    { id: 'geojson' as const, label: 'GeoJSON' },
  ]

  const handleExport = async (format: 'qupath' | 'dsa' | 'geojson') => {
    const res = await api.get(`/api/export/${format}/${slideId}`, { responseType: 'blob' })
    const blob = res.data
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `annotations-${format}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const [open, setOpen] = useState(false)

  // close on outside click
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest || !t.closest('.export-menu')) setOpen(false)
    }
    if (open) document.addEventListener('click', onDoc)
    return () => document.removeEventListener('click', onDoc)
  }, [open])

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setImporting(true)
    try {
      await annotationsApi.import(slideId, file)
      queryClient.invalidateQueries({ queryKey: ['annotations', slideId] })
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="relative flex items-center gap-2 export-menu">
      <button
        type="button"
        onClick={() => setOpen((s) => !s)}
        className="rounded-lg bg-slate-800/90 px-4 py-2 text-sm font-medium text-white shadow-lg hover:bg-slate-700"
      >
        Export ▾
      </button>
      <button
        type="button"
        onClick={() => importInputRef.current?.click()}
        disabled={importing}
        className="rounded-lg bg-slate-800/90 px-4 py-2 text-sm font-medium text-white shadow-lg hover:bg-slate-700 disabled:opacity-50"
        title="Upload annotations from GeoJSON file"
      >
        {importing ? 'Importing…' : 'Import'}
      </button>
      <input
        ref={importInputRef}
        type="file"
        accept=".json,.geojson,application/json"
        className="hidden"
        onChange={handleImport}
        aria-label="Import annotations"
      />
      {open && (
        <div className="absolute right-0 top-full z-10 mt-1 w-40 rounded bg-slate-800 py-1 shadow-lg">
          {formats.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                handleExport(id)
                setOpen(false)
              }}
              className="block w-full px-4 py-2 text-left text-sm text-white hover:bg-slate-700"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
