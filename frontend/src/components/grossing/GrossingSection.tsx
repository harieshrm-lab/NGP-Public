import { useCallback, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { grossingApi } from '../../api/client'
import type { GrossingSessionResponse } from '../../api/client'

interface GrossingSectionProps {
  caseId: string
}

type Box = { x: number; y: number; w: number; h: number }
type Assignment = { block_id: string; box: Box }

const DRAFT_ID = '_draft'

export default function GrossingSection({ caseId }: GrossingSectionProps) {
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)

  const { data: sessions = [] } = useQuery({
    queryKey: ['grossing', caseId],
    queryFn: () => grossingApi.list(caseId).then((r) => r.data),
  })

  const { data: session } = useQuery({
    queryKey: ['grossingSession', selectedSessionId],
    queryFn: () => grossingApi.get(selectedSessionId!).then((r) => r.data),
    enabled: !!selectedSessionId,
  })

  const uploadMutation = useMutation({
    mutationFn: (file: File) => grossingApi.upload(caseId, file),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['grossing', caseId] })
      setSelectedSessionId(res.data.id)
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ sid, data }: { sid: string; data: Parameters<typeof grossingApi.update>[1] }) =>
      grossingApi.update(sid, data),
    onSuccess: () => {
      if (selectedSessionId) {
        queryClient.invalidateQueries({ queryKey: ['grossingSession', selectedSessionId] })
      }
    },
  })

  const saveBlocksMutation = useMutation({
    mutationFn: (sid: string) => grossingApi.saveBlocks(sid),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['case', caseId] })
      if (selectedSessionId) {
        queryClient.invalidateQueries({ queryKey: ['grossingSession', selectedSessionId] })
      }
    },
  })

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) uploadMutation.mutate(file)
    e.target.value = ''
  }

  const handleSaveBlocks = () => {
    if (selectedSessionId) saveBlocksMutation.mutate(selectedSessionId)
  }

  const handleUpdateAssignments = useCallback(
    (assignments: Assignment[]) => {
      if (!session) return
      updateMutation.mutate({ sid: session.id, data: { block_assignments: assignments } })
    },
    [session, updateMutation]
  )

  const handleRemoveBox = useCallback(
    (index: number) => {
      if (!session) return
      const updated = session.block_assignments.filter((_, i) => i !== index)
      handleUpdateAssignments(updated)
    },
    [session, handleUpdateAssignments]
  )

  const handleLabelChange = useCallback(
    (index: number, block_id: string) => {
      if (!session) return
      const updated = [...session.block_assignments]
      updated[index] = { ...updated[index], block_id: block_id.trim() || updated[index].block_id }
      handleUpdateAssignments(updated)
    },
    [session, handleUpdateAssignments]
  )

  const handleConfirmBox = useCallback(
    (index: number) => {
      if (!session) return
      const a = session.block_assignments[index]
      if (a.block_id !== DRAFT_ID) return
      const suggested = `A${session.block_assignments.filter((x) => x.block_id !== DRAFT_ID).length + 1}`
      const label = window.prompt('Block ID (cassette name). Customize or leave default:', suggested)
      const block_id = (label && label.trim()) || suggested
      const updated = [...session.block_assignments]
      updated[index] = { ...updated[index], block_id }
      handleUpdateAssignments(updated)
    },
    [session, handleUpdateAssignments]
  )

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
        <div className="flex items-center gap-2">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="text-emerald-600"
          >
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          </svg>
          <h2 className="text-base font-semibold text-slate-800">Grossing Mode</h2>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
            disabled={uploadMutation.isPending}
          >
            {uploadMutation.isPending ? 'Uploading...' : 'Add Gross Image'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFileSelect}
          />
        </div>
      </div>

      {sessions.length > 0 && session == null && (
        <div className="border-b border-slate-100 px-5 py-3">
          <p className="text-xs text-slate-500 mb-2">Select a session:</p>
          <div className="flex flex-wrap gap-2">
            {sessions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedSessionId(s.id)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs hover:bg-slate-50"
              >
                {new Date(s.created_at).toLocaleString()}
              </button>
            ))}
          </div>
        </div>
      )}

      {session && (
        <>
          <div className="border-b border-slate-100 px-5 py-2 flex justify-between items-center">
            <button
              type="button"
              onClick={() => setSelectedSessionId(null)}
              className="text-xs text-slate-500 hover:text-slate-700"
            >
              ← Change session
            </button>
          </div>
          <GrossingCanvas
            session={session}
            onUpdateAssignments={handleUpdateAssignments}
            onRemoveBox={handleRemoveBox}
            onLabelChange={handleLabelChange}
            onConfirmBox={handleConfirmBox}
            onSaveBlocks={handleSaveBlocks}
            isSaving={saveBlocksMutation.isPending}
          />
        </>
      )}

      {session == null && selectedSessionId == null && sessions.length === 0 && (
        <div className="flex flex-col items-center gap-3 px-5 py-10 text-center">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="40"
            height="40"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-slate-300"
          >
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <polyline points="21 15 16 10 5 21" />
          </svg>
          <div>
            <p className="text-sm font-medium text-slate-500">No gross image yet</p>
            <p className="mt-1 text-xs text-slate-400">
              Upload an image, draw boxes, assign cassette labels (A1, A2, B1…), then save
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

interface GrossingCanvasProps {
  session: GrossingSessionResponse
  onUpdateAssignments: (a: Assignment[]) => void
  onRemoveBox: (index: number) => void
  onLabelChange: (index: number, block_id: string) => void
  onConfirmBox: (index: number) => void
  onSaveBlocks: () => void
  isSaving: boolean
}

function GrossingCanvas({
  session,
  onUpdateAssignments,
  onRemoveBox,
  onLabelChange,
  onConfirmBox,
  onSaveBlocks,
  isSaving,
}: GrossingCanvasProps) {
  const imgRef = useRef<HTMLImageElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null)
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [drawing, setDrawing] = useState<{ startX: number; startY: number } | null>(null)
  const [dragging, setDragging] = useState<{ index: number; startX: number; startY: number; boxStart: Box } | null>(null)
  const [resizing, setResizing] = useState<{
    index: number
    corner: string
    startX: number
    startY: number
    boxStart: Box
  } | null>(null)
  const [previewBox, setPreviewBox] = useState<Box | null>(null)
  const [editingLabelIndex, setEditingLabelIndex] = useState<number | null>(null)
  const [cursorHint, setCursorHint] = useState<string>('')
  const [mode, setMode] = useState<'draw' | 'edit'>('draw')

  const imageUrl = grossingApi.getImageUrl(session.id)
  const assignments = session.block_assignments || []
  const confirmedCount = assignments.filter((a) => a.block_id !== DRAFT_ID).length

  const screenToImage = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const img = imgRef.current
      if (!img || !imgSize) return null
      const rect = img.getBoundingClientRect()
      const scaleX = imgSize.w / rect.width
      const scaleY = imgSize.h / rect.height
      const x = (clientX - rect.left) * scaleX
      const y = (clientY - rect.top) * scaleY
      return { x: Math.max(0, Math.min(imgSize.w, x)), y: Math.max(0, Math.min(imgSize.h, y)) }
    },
    [imgSize]
  )

  const CORNER_MARGIN = 0.25

  const getResizeCorner = (x: number, y: number): string | null => {
    if (selectedIndex == null) return null
    const b = assignments[selectedIndex].box
    const cw = b.w * CORNER_MARGIN
    const ch = b.h * CORNER_MARGIN
    if (x < b.x + cw && y < b.y + ch) return 'nw'
    if (x > b.x + b.w - cw && y < b.y + ch) return 'ne'
    if (x < b.x + cw && y > b.y + b.h - ch) return 'sw'
    if (x > b.x + b.w - cw && y > b.y + b.h - ch) return 'se'
    return null
  }

  const isInCenter = (x: number, y: number, box: Box): boolean => {
    const cw = box.w * CORNER_MARGIN
    const ch = box.h * CORNER_MARGIN
    return (
      x >= box.x + cw &&
      x <= box.x + box.w - cw &&
      y >= box.y + ch &&
      y <= box.y + box.h - ch
    )
  }

  const hitTest = (x: number, y: number): number => {
    for (let i = assignments.length - 1; i >= 0; i--) {
      const b = assignments[i].box
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return i
    }
    return -1
  }

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!imgSize) return
      const pt = screenToImage(e.clientX, e.clientY)
      if (!pt) return

      if (mode === 'draw') {
        const hit = hitTest(pt.x, pt.y)
        if (hit < 0) {
          setSelectedIndex(null)
          setDrawing({ startX: pt.x, startY: pt.y })
          setPreviewBox({ x: pt.x, y: pt.y, w: 0, h: 0 })
        } else {
          setSelectedIndex(hit)
        }
        return
      }

      const corner = getResizeCorner(pt.x, pt.y)
      if (corner && selectedIndex != null) {
        setResizing({
          index: selectedIndex,
          corner,
          startX: pt.x,
          startY: pt.y,
          boxStart: { ...assignments[selectedIndex].box },
        })
        return
      }
      const hit = hitTest(pt.x, pt.y)
      if (hit >= 0) {
        const box = assignments[hit].box
        if (isInCenter(pt.x, pt.y, box)) {
          setSelectedIndex(hit)
          setDragging({ index: hit, startX: pt.x, startY: pt.y, boxStart: { ...box } })
        } else {
          setSelectedIndex(hit)
        }
        return
      }
      setSelectedIndex(null)
      setDrawing({ startX: pt.x, startY: pt.y })
      setPreviewBox({ x: pt.x, y: pt.y, w: 0, h: 0 })
    },
    [imgSize, screenToImage, selectedIndex, assignments, mode]
  )

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      const pt = screenToImage(e.clientX, e.clientY)
      if (!pt || !imgSize) return
      if (resizing) {
        const dx = pt.x - resizing.startX
        const dy = pt.y - resizing.startY
        const b = { ...resizing.boxStart }
        if (resizing.corner.includes('e')) b.w = Math.max(20, resizing.boxStart.w + dx)
        if (resizing.corner.includes('w')) {
          b.x = resizing.boxStart.x + dx
          b.w = Math.max(20, resizing.boxStart.w - dx)
        }
        if (resizing.corner.includes('s')) b.h = Math.max(20, resizing.boxStart.h + dy)
        if (resizing.corner.includes('n')) {
          b.y = resizing.boxStart.y + dy
          b.h = Math.max(20, resizing.boxStart.h - dy)
        }
        const updated = [...assignments]
        updated[resizing.index] = { ...updated[resizing.index], box: b }
        onUpdateAssignments(updated)
        setResizing({ ...resizing, startX: pt.x, startY: pt.y, boxStart: b })
        return
      }
      if (dragging) {
        const dx = pt.x - dragging.startX
        const dy = pt.y - dragging.startY
        const b = dragging.boxStart
        const updated = [...assignments]
        updated[dragging.index] = {
          ...updated[dragging.index],
          box: {
            x: Math.max(0, Math.min(imgSize.w - b.w, b.x + dx)),
            y: Math.max(0, Math.min(imgSize.h - b.h, b.y + dy)),
            w: b.w,
            h: b.h,
          },
        }
        onUpdateAssignments(updated)
        setDragging({ ...dragging, startX: pt.x, startY: pt.y, boxStart: updated[dragging.index].box })
        return
      }
      if (!drawing) {
        if (mode === 'draw') {
          const hit = hitTest(pt.x, pt.y)
          setCursorHint(hit < 0 ? 'draw' : '')
        } else {
          const corner = getResizeCorner(pt.x, pt.y)
          const hit = hitTest(pt.x, pt.y)
          if (corner && selectedIndex != null) {
            setCursorHint('resize')
          } else if (hit >= 0 && isInCenter(pt.x, pt.y, assignments[hit].box)) {
            setCursorHint('move')
          } else if (hit >= 0) {
            setCursorHint('')
          } else {
            setCursorHint('draw')
          }
        }
        return
      }
      const x = Math.min(drawing.startX, pt.x)
      const y = Math.min(drawing.startY, pt.y)
      const w = Math.abs(pt.x - drawing.startX)
      const h = Math.abs(pt.y - drawing.startY)
      setPreviewBox({ x, y, w, h })
    },
    [drawing, dragging, resizing, imgSize, screenToImage, assignments, onUpdateAssignments, selectedIndex, mode]
  )

  const handleMouseUp = useCallback(() => {
    setDragging(null)
    setResizing(null)
    if (!drawing || !previewBox) return
    setDrawing(null)
    if (previewBox.w < 10 || previewBox.h < 10) {
      setPreviewBox(null)
      return
    }
    onUpdateAssignments([...assignments, { block_id: DRAFT_ID, box: previewBox }])
    setSelectedIndex(assignments.length)
    setPreviewBox(null)
  }, [drawing, previewBox, assignments, onUpdateAssignments])

  const handleMouseLeave = useCallback(() => {
    setDrawing(null)
    setDragging(null)
    setResizing(null)
    setPreviewBox(null)
    setCursorHint('')
  }, [])

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      const pt = screenToImage(e.clientX, e.clientY)
      if (!pt) return
      const hit = hitTest(pt.x, pt.y)
      if (hit >= 0) {
        onConfirmBox(hit)
      }
    },
    [screenToImage, onConfirmBox]
  )

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      const pt = screenToImage(e.clientX, e.clientY)
      if (!pt) return
      const hit = hitTest(pt.x, pt.y)
      if (hit >= 0) {
        e.preventDefault()
        onConfirmBox(hit)
      }
    },
    [screenToImage, onConfirmBox]
  )

  return (
    <div className="flex">
      <div className="flex-1 p-4">
        <div
          ref={containerRef}
          className="relative rounded-lg border border-slate-200 bg-slate-50 overflow-hidden"
          style={{
            minHeight: 400,
            cursor:
              cursorHint === 'draw'
                ? 'crosshair'
                : cursorHint === 'move'
                  ? 'move'
                  : cursorHint === 'resize'
                    ? 'nwse-resize'
                    : drawing
                      ? 'crosshair'
                      : 'default',
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseLeave}
          onContextMenu={handleContextMenu}
          onDoubleClick={handleDoubleClick}
          role="img"
          aria-label="Gross image with box drawing area"
        >
          <div className="relative inline-block max-w-full select-none">
            <img
              ref={imgRef}
              src={imageUrl}
              alt="Gross specimen"
              className="max-h-[400px] w-auto object-contain block"
              draggable={false}
              onLoad={(e) => {
                const img = e.currentTarget
                setImgSize({ w: img.naturalWidth, h: img.naturalHeight })
              }}
            />
            {imgSize && (
              <svg
                className="absolute top-0 left-0 w-full h-full pointer-events-none"
                viewBox={`0 0 ${imgSize.w} ${imgSize.h}`}
                preserveAspectRatio="xMidYMid meet"
              >
                {assignments.map((a, idx) => {
                  const box = a.box
                  const isDraft = a.block_id === DRAFT_ID
                  const isSelected = selectedIndex === idx
                  const hs = Math.max(8, Math.min(box.w, box.h) / 6)
                  return (
                    <g key={idx}>
                      <rect
                        x={box.x}
                        y={box.y}
                        width={box.w}
                        height={box.h}
                        fill={isDraft ? 'rgba(34,197,94,0.12)' : 'rgba(34,197,94,0.2)'}
                        stroke={isSelected ? '#059669' : isDraft ? '#22c55e' : '#16a34a'}
                        strokeWidth={Math.max(2, imgSize.w / 400)}
                        strokeDasharray={isDraft ? '6 4' : 'none'}
                      />
                      {isSelected && mode === 'edit' && (
                        <>
                          <circle cx={box.x} cy={box.y} r={hs} fill="#059669" opacity={0.9} />
                          <circle cx={box.x + box.w} cy={box.y} r={hs} fill="#059669" opacity={0.9} />
                          <circle cx={box.x} cy={box.y + box.h} r={hs} fill="#059669" opacity={0.9} />
                          <circle cx={box.x + box.w} cy={box.y + box.h} r={hs} fill="#059669" opacity={0.9} />
                        </>
                      )}
                      <text
                        x={box.x + box.w / 2}
                        y={box.y + box.h / 2}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill="#065f46"
                        fontSize={Math.max(12, imgSize.w / 50)}
                        fontWeight="600"
                        opacity={0.95}
                      >
                        {isDraft ? '…' : a.block_id}
                      </text>
                    </g>
                  )
                })}
                {previewBox && (
                  <rect
                    x={previewBox.x}
                    y={previewBox.y}
                    width={previewBox.w}
                    height={previewBox.h}
                    fill="rgba(34,197,94,0.1)"
                    stroke="#22c55e"
                    strokeWidth={2}
                    strokeDasharray="4"
                  />
                )}
              </svg>
            )}
          </div>
          <div className="absolute top-2 left-2 flex gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm">
            <button
              type="button"
              onClick={() => setMode('draw')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'draw' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
              title="Add new boxes (no accidental resize)"
            >
              Draw
            </button>
            <button
              type="button"
              onClick={() => setMode('edit')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'edit' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
              title="Move or resize existing boxes"
            >
              Edit
            </button>
          </div>
          <div className="absolute bottom-2 left-2 right-2 flex flex-wrap items-center gap-3 text-xs text-slate-600 bg-white/90 px-3 py-2 rounded shadow-sm">
            {mode === 'draw' ? (
              <>
                <span>
                  <strong>Draw:</strong> click empty area → drag to opposite corner
                </span>
                <span>
                  <strong>Confirm block:</strong> right-click (Win) or double-click (Mac)
                </span>
                <span className="text-slate-500">Switch to Edit to move or resize</span>
              </>
            ) : (
              <>
                <span>
                  <strong>Draw:</strong> click empty area → drag
                </span>
                <span>
                  <strong>Move:</strong> drag from box center
                </span>
                <span>
                  <strong>Resize:</strong> drag corners (when selected)
                </span>
                <span>
                  <strong>Confirm block:</strong> right-click (Win) or double-click (Mac)
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="w-72 border-l border-slate-100 p-4 space-y-4">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
            Cassettes (Block IDs)
          </h3>
          <p className="text-xs text-slate-500 mb-2">
            {confirmedCount} confirmed. Right-click or double-click a box to set its ID.
          </p>
          <ul className="space-y-1">
            {assignments.map((a, i) => (
              <li
                key={i}
                className={`flex items-center gap-2 rounded px-2 py-1.5 text-xs ${
                  selectedIndex === i ? 'bg-emerald-50 ring-1 ring-emerald-200' : 'bg-slate-50'
                } ${a.block_id === DRAFT_ID ? 'opacity-75' : ''}`}
              >
                {editingLabelIndex === i ? (
                  <input
                    type="text"
                    value={a.block_id === DRAFT_ID ? '' : a.block_id}
                    placeholder={a.block_id === DRAFT_ID ? 'e.g. A1, B2…' : ''}
                    onChange={(e) => onLabelChange(i, e.target.value)}
                    onBlur={() => setEditingLabelIndex(null)}
                    onKeyDown={(e) => e.key === 'Enter' && setEditingLabelIndex(null)}
                    className="flex-1 rounded border border-slate-200 px-1.5 py-0.5"
                    autoFocus
                    aria-label="Edit block ID"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setSelectedIndex(i)}
                    className="flex-1 text-left font-medium text-slate-700 truncate"
                  >
                    {a.block_id === DRAFT_ID ? '(draft)' : a.block_id}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingLabelIndex(editingLabelIndex === i ? null : i)}
                  className="text-slate-400 hover:text-emerald-600"
                  title={a.block_id === DRAFT_ID ? 'Set Block ID' : 'Edit ID'}
                >
                  ✎
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveBox(i)}
                  className="text-slate-400 hover:text-red-500"
                  title="Delete"
                >
                  ×
                </button>
              </li>
            ))}
            {assignments.length === 0 && (
              <li className="text-xs text-slate-400 py-2">
                Click and drag from one corner to the opposite corner to draw a box.
              </li>
            )}
          </ul>
        </div>

        <button
          type="button"
          onClick={onSaveBlocks}
          disabled={confirmedCount === 0 || isSaving}
          className="w-full rounded-lg bg-emerald-600 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {isSaving ? 'Saving...' : 'Save Blocks'}
        </button>
      </div>
    </div>
  )
}
