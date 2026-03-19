import { useQuery } from '@tanstack/react-query'
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { casesApi, type CaseResponse } from '../../api/client'

const columns: ColumnDef<CaseResponse>[] = [
  {
    accessorKey: 'case_id',
    header: 'Case ID',
    cell: ({ row }) => (
      <Link
        to={`/cases/${row.original.case_id}`}
        className="font-medium text-blue-600 hover:text-blue-800"
      >
        {row.getValue('case_id')}
      </Link>
    ),
  },
  { accessorKey: 'organ_system', header: 'Organ System' },
  {
    accessorKey: 'slide_count',
    header: 'Slides',
    cell: ({ row }) => row.original.slide_count,
  },
  {
    accessorKey: 'block_count',
    header: 'Blocks',
    cell: ({ row }) => row.original.block_count,
  },
  {
    accessorKey: 'created_at',
    header: 'Date',
    cell: ({ row }) =>
      new Date(row.getValue('created_at') as string).toLocaleDateString(),
  },
]

export default function CaseTable() {
  const [sorting, setSorting] = useState<SortingState>([{ id: 'created_at', desc: true }])
  const [search, setSearch] = useState('')

  const { data: cases = [], isLoading, error } = useQuery({
    queryKey: ['cases', search],
    queryFn: async () => {
      const res = await casesApi.list({ search: search || undefined })
      return res.data
    },
  })

  const table = useReactTable({
    data: cases,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  if (error) {
    return (
      <div className="rounded-lg bg-red-50 p-4 text-red-700">
        Failed to load cases. Is the backend running?
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-3">
        <div className="h-10 bg-gray-200 rounded" />
        <div className="h-64 bg-gray-200 rounded" />
      </div>
    )
  }

  if (cases.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-white py-16">
        <p className="text-lg font-medium text-gray-600">No cases yet</p>
        <p className="mt-2 text-gray-500">Upload your first slide to get started</p>
        <Link
          to="/upload"
          className="mt-4 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Upload Your First Slide
        </Link>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Cases</h1>
        <div className="flex gap-2">
          <input
            type="search"
            placeholder="Search cases..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm"
          />
          <Link
            to="/upload"
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Upload Slide
          </Link>
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <th
                    key={header.id}
                    className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500"
                  >
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-gray-200 bg-white">
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id} className="hover:bg-gray-50">
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="whitespace-nowrap px-6 py-4 text-sm text-gray-900">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
