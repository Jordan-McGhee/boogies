import { useEffect, useState } from "react"

export const PAGE_SIZE = 50

export function usePaged<T>(rows: T[], size = PAGE_SIZE, resetKey: unknown = null) {
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(rows.length / size))
  // Back to page 1 when the list changes shape (search, filter, sort).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setPage(0) }, [resetKey, rows.length])
  const p = Math.min(page, pages - 1)
  return { page: p, pages, setPage, rows: rows.slice(p * size, p * size + size), total: rows.length, size }
}

