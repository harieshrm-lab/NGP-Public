import { Component, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  onError?: () => void
  fallback: ReactNode
}

interface State {
  hasError: boolean
}

/**
 * Error boundary for 3D viewer so invalid GLB or load failures don't crash the app.
 * Adapted from b3d ModelViewer3D integration.
 */
export default class ViewerErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(): void {
    this.props.onError?.()
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return this.props.fallback
    }
    return this.props.children
  }
}
