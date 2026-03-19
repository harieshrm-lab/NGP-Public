import { useEffect, useRef } from 'react'
import OpenSeadragon from 'openseadragon'
import type { SlideResponse } from '../../api/client'

interface WSIViewerProps {
  slide: SlideResponse
  viewerRef?: React.MutableRefObject<OpenSeadragon.Viewer | null>
  onViewerReady?: (viewer: OpenSeadragon.Viewer) => void
}

const API_URL = import.meta.env.VITE_API_URL || ''

export default function WSIViewer({ slide, viewerRef, onViewerReady }: WSIViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const internalViewerRef = useRef<OpenSeadragon.Viewer | null>(null)
  const ref = viewerRef ?? internalViewerRef

  useEffect(() => {
    if (!containerRef.current || !slide) return

    const tileSource = `${API_URL || ''}/iiif/${slide.id}/info.json`

    const viewer = OpenSeadragon({
      element: containerRef.current,
      tileSources: tileSource,
      immediateRender: true,
      imageLoaderLimit: 16,
      maxZoomPixelRatio: 2,
      smoothTileEdgesMinZoom: Infinity,
      placeholderFillStyle: '#e5e7eb',
      timeout: 60000,
      preload: true,
      showNavigator: true,
      navigatorPosition: 'BOTTOM_RIGHT',
      navigatorSizeRatio: 0.15,
      navigatorAutoFade: false,
      navigatorBackground: '#1a1a2e',
      navigatorBorderColor: '#e2e8f0',
      showZoomControl: false,
      showHomeControl: false,
      showFullPageControl: false,
      showRotationControl: false,
      animationTime: 0.3,
      springStiffness: 10,
      gestureSettingsMouse: { scrollToZoom: true, clickToZoom: true },
      gestureSettingsTouch: { pinchToZoom: true },
    })

    ref.current = viewer
    onViewerReady?.(viewer)

    return () => {
      viewer.destroy()
      ref.current = null
    }
  }, [slide?.id])

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
    </div>
  )
}
