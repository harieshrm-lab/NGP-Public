interface Hotspot {
  x: number
  y: number
  score: number
}

interface HotspotMarkersProps {
  hotspots: Hotspot[]
  onHotspotClick: (x: number, y: number) => void
}

export default function HotspotMarkers({ hotspots, onHotspotClick }: HotspotMarkersProps) {
  if (hotspots.length === 0) return null

  const colors = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6']

  return (
    <div className="absolute bottom-4 left-4 z-20 max-h-32 w-48 overflow-y-auto rounded-lg bg-slate-800/95 p-2 shadow-lg">
      <h4 className="mb-1 text-xs font-medium text-slate-300">Hotspots</h4>
      <ul className="space-y-0.5">
        {hotspots.map((h, i) => (
          <li key={i}>
            <button
              type="button"
              onClick={() => onHotspotClick(h.x, h.y)}
              className="flex w-full items-center gap-2 rounded px-2 py-0.5 text-left text-xs text-slate-200 hover:bg-slate-700"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: colors[i % colors.length] }}
              />
              <span className="truncate">Score: {h.score.toFixed(1)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
