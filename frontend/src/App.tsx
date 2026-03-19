import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Layout from './components/layout/Layout'
import CaseTable from './components/dashboard/CaseTable'
import CaseDetail from './components/dashboard/CaseDetail'
import UploadForm from './components/upload/UploadForm'
import ViewerPage from './components/viewer/ViewerPage'

function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<CaseTable />} />
          <Route path="/cases/:caseId" element={<CaseDetail />} />
          <Route path="/upload" element={<UploadForm />} />
          <Route path="/viewer/:slideId" element={<ViewerPage />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  )
}

export default App
