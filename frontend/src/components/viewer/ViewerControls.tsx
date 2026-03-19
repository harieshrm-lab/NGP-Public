import { useEffect, useState } from 'react'
import type OpenSeadragon from 'openseadragon'

interface ViewerControlsProps {
  viewerRef: React.RefObject<OpenSeadragon.Viewer | null> | React.MutableRefObject<OpenSeadragon.Viewer | null>
  fullScreenWrapperRef?: React.RefObject<HTMLDivElement | null>
}

const btnClass =
  'flex h-10 w-10 items-center justify-center rounded-lg bg-slate-800/90 text-white shadow-lg transition-all hover:bg-slate-700 hover:scale-105 active:scale-95'

export default function ViewerControls({ viewerRef, fullScreenWrapperRef }: ViewerControlsProps) {
  const [isFullScreen, setIsFullScreen] = useState(false)

  useEffect(() => {
    const onFullScreenChange = () => {
      setIsFullScreen(!!document.fullscreenElement)
    }
    document.addEventListener('fullscreenchange', onFullScreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullScreenChange)
  }, [])

  const handleZoomIn = () => viewerRef.current?.viewport.zoomBy(1.5)
  const handleZoomOut = () => viewerRef.current?.viewport.zoomBy(0.667)
  const handleHome = () => viewerRef.current?.viewport.goHome(true)
  const handleFullPage = async () => {
    const wrapper = fullScreenWrapperRef?.current
    if (!wrapper) return
    if (document.fullscreenElement) {
      await document.exitFullscreen()
    } else {
      await wrapper.requestFullscreen()
    }
  }

  return (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={handleZoomIn}
        className={btnClass}
        title="Zoom in"
        aria-label="Zoom in"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.35-4.35" />
          <path d="M11 8v6" />
          <path d="M8 11h6" />
        </svg>
      </button>
      <button
        type="button"
        onClick={handleZoomOut}
        className={btnClass}
        title="Zoom out"
        aria-label="Zoom out"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.35-4.35" />
          <path d="M8 11h6" />
        </svg>
      </button>
      <button
        type="button"
        onClick={handleHome}
        className={btnClass}
        title="Go home"
        aria-label="Go home"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
      </button>
      <button
        type="button"
        onClick={handleFullPage}
        className={btnClass}
        title={isFullScreen ? 'Exit full screen' : 'Full screen'}
        aria-label={isFullScreen ? 'Exit full screen' : 'Full screen'}
      >
        {isFullScreen ? (
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 9V4H4" />
            <path d="M15 4h5v5" />
            <path d="M9 15H4v5" />
            <path d="M15 15v5h5" />
          </svg>
        ) : (
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 3H5a2 2 0 0 0-2 2v3" />
            <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
            <path d="M3 16v3a2 2 0 0 0 2 2h3" />
            <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
          </svg>
        )}
      </button>
    </div>
  )
}
