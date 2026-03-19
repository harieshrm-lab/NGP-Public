interface ScaleBarProps {
  umPerPixel: number | null
  viewerWidthPx: number
}

export default function ScaleBar({ umPerPixel, viewerWidthPx }: ScaleBarProps) {
  if (!umPerPixel || umPerPixel <= 0) return null

  const targetUm = 100
  let barWidthPx = (targetUm / umPerPixel)
  let displayUm = targetUm

  if (barWidthPx > viewerWidthPx * 0.3) {
    displayUm = Math.round((viewerWidthPx * 0.2 * umPerPixel) / 100) * 100
    barWidthPx = displayUm / umPerPixel
  } else if (barWidthPx < 20) {
    displayUm = Math.round((50 * umPerPixel) / 100) * 100
    barWidthPx = displayUm / umPerPixel
  }

  const label = displayUm >= 1000 ? `${displayUm / 1000} mm` : `${displayUm} µm`

  return (
    <div
      className="absolute bottom-4 left-4 z-10 flex flex-col items-start bg-black/60 px-2 py-1 text-white"
      style={{ fontFamily: 'monospace', fontSize: '12px' }}
    >
      <div
        className="h-1 bg-white"
        style={{ width: `${Math.min(barWidthPx, 200)}px` }}
      />
      <span className="mt-1">{label}</span>
    </div>
  )
}
