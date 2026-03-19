import { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

interface LayoutProps {
  children: ReactNode
}

export default function Layout({ children }: LayoutProps) {
  const { pathname } = useLocation()
  const isViewer = pathname.startsWith('/viewer/')

  return (
    <div className={`flex h-screen flex-col ${isViewer ? 'bg-slate-950' : 'bg-gray-50'}`}>
      <nav
        className={`flex h-14 shrink-0 items-center border-b px-5 ${
          isViewer
            ? 'border-slate-800 bg-slate-900'
            : 'border-gray-200 bg-white'
        }`}
      >
        <div className="flex items-center gap-5">
          {/* Logo mark */}
          <Link to="/" className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-600">
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5">
                <circle cx="11" cy="11" r="8" />
                <circle cx="11" cy="11" r="3" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            </div>
            <span className={`text-sm font-bold tracking-tight ${isViewer ? 'text-white' : 'text-gray-900'}`}>
              NGP
            </span>
            <span className={`text-[10px] font-medium uppercase tracking-widest ${isViewer ? 'text-slate-500' : 'text-gray-400'}`}>
              Pathology
            </span>
          </Link>

          <div className={`h-4 w-px ${isViewer ? 'bg-slate-700' : 'bg-gray-200'}`} />

          <Link
            to="/"
            className={`text-sm font-medium transition-colors ${
              isViewer ? 'text-slate-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            Dashboard
          </Link>
          <Link
            to="/upload"
            className={`text-sm font-medium transition-colors ${
              isViewer ? 'text-slate-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            Upload
          </Link>
        </div>
      </nav>
      <main className={`flex-1 min-h-0 ${isViewer ? 'overflow-hidden' : 'overflow-auto p-6'}`}>
        {children}
      </main>
    </div>
  )
}
