export type AnnotationTool = 'wand' | 'polygon' | 'rectangle' | 'freehand' | 'measure' | null

interface AnnotationToolbarProps {
  activeTool: AnnotationTool
  onToolChange: (tool: AnnotationTool) => void
  tau: number
  onTauChange: (tau: number) => void
  isWandLoading?: boolean
}

const TOOLS: { id: AnnotationTool; label: string; shortcut: string; icon: React.ReactNode }[] = [
  {
    id: 'polygon',
    label: 'Polygon',
    shortcut: 'P',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-5 w-5">
        <path d="M3 3l6 3 6-3 6 3v12l-6 3-6-3-6 3V3z" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'rectangle',
    label: 'Region',
    shortcut: 'R',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-5 w-5">
        <rect x="3" y="3" width="18" height="18" rx="2" strokeWidth="2" fill="none" />
      </svg>
    ),
  },
  {
    id: 'freehand',
    label: 'Brush',
    shortcut: 'B',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-5 w-5">
        <path d="M5 19c2 0 4-4 6-8 2 2 4 4 6 4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'measure',
    label: 'Measure',
    shortcut: 'M',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-5 w-5">
        <path d="M4 20l4-12 4 8 4-8 4 12" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
]

export default function AnnotationToolbar({
  activeTool,
  onToolChange,
  tau,
  onTauChange,
  isWandLoading = false,
}: AnnotationToolbarProps) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-slate-900/95 p-2 shadow-xl backdrop-blur-sm">
      <p className="mb-1 px-1 text-[9px] font-semibold uppercase tracking-widest text-slate-500">Tools</p>
      {TOOLS.map(({ id, label, shortcut, icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onToolChange(activeTool === id ? null : id)}
          className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-all ${
            activeTool === id
              ? 'bg-blue-600 text-white shadow-md shadow-blue-900/40'
              : 'text-slate-400 hover:bg-slate-800 hover:text-white'
          } ${id === 'wand' && isWandLoading ? 'animate-pulse' : ''}`}
          title={`${label} (${shortcut})`}
          disabled={id === 'wand' && isWandLoading}
        >
          {icon}
          <span className="text-[11px] font-medium leading-none">{label}</span>
          <span
            className={`ml-auto text-[9px] font-bold leading-none tracking-wide ${
              activeTool === id ? 'text-blue-200' : 'text-slate-600'
            }`}
          >
            {shortcut}
          </span>
        </button>
      ))}
      {activeTool === 'wand' && (
        <div className="mt-1 flex flex-col gap-1 border-t border-slate-700/50 px-1 pt-2">
          <label className="text-[10px] text-slate-400">Sensitivity (τ)</label>
          <input
            type="range"
            min="0.05"
            max="0.25"
            step="0.01"
            value={tau}
            onChange={(e) => onTauChange(parseFloat(e.target.value))}
            className="w-full"
            title="Wand sensitivity (τ)"
            aria-label="Wand sensitivity (τ)"
          />
          <span className="text-[10px] text-slate-500">{tau.toFixed(2)}</span>
        </div>
      )}
    </div>
  )
}
