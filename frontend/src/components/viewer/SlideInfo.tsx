interface SlideInfoProps {
  stain: string
  testName: string
  magnification: number | null
}

export default function SlideInfo({ stain, testName, magnification }: SlideInfoProps) {
  return (
    <div className="absolute bottom-4 right-4 z-10 flex items-center gap-3 rounded-lg bg-slate-900/80 px-3 py-1.5 text-[11px] text-slate-300 shadow backdrop-blur-sm">
      <span>
        <span className="font-medium text-slate-100">{stain}</span>
      </span>
      <span className="h-3 w-px bg-slate-600" />
      <span>{testName}</span>
      {magnification && (
        <>
          <span className="h-3 w-px bg-slate-600" />
          <span>{magnification}&times;</span>
        </>
      )}
    </div>
  )
}
