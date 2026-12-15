type Row = Record<string, unknown>
export interface ListResult { data: Row[] | null; error: unknown }
type Reply = { data: (Row | null)[] | null; error: unknown; count?: number | null }
type Page = PromiseLike<Reply> & {
  order(column: string): Page
  range(first: number, last: number): PromiseLike<Reply>
  setHeader?(name: string, value: string): Page
}

export interface ReadScope {
  live: () => boolean
  bearer?: string
}

// The server can cap a page below the requested size. Only the exact total proves completion.
export async function readPages(
  query: (offset: number) => PromiseLike<Reply>,
  scope: ReadScope,
  keys: readonly ['id'] | readonly ['trip_id', 'user_id'] = ['id'],
): Promise<ListResult> {
  const rows: Row[] = []
  const seen = new Set<string>()
  let total: number | undefined
  const failed = (message: string) => ({ data: null, error: new Error(message) })
  do {
    if (!scope.live()) return failed('Read retired')
    let request = query(rows.length) as Page
    if (scope.bearer && request.setHeader) request = request.setHeader('Authorization', `Bearer ${scope.bearer}`)
    const paged = typeof request.range === 'function'
    if (paged) {
      for (const key of keys) request = request.order(key)
    }
    const page = await (paged ? request.range(rows.length, rows.length + 999) : request)
    if (!scope.live()) return failed('Read retired')
    if (page.error) return { data: null, error: page.error }
    if (!Array.isArray(page.data) || page.count == null || !Number.isSafeInteger(page.count)
      || (total !== undefined && page.count !== total)) return failed('Missing or changed row count')
    total = page.count
    for (const row of page.data) {
      if (row === null) return failed('Invalid row')
      const fields = keys.length === 2 ? [row.trip_id, row.user_id] : [row.id]
      const id = JSON.stringify(fields)
      if (fields.some(field => typeof field !== 'string' || !field) || seen.has(id)) return failed('Invalid or repeated row')
      seen.add(id)
      rows.push(row)
    }
    if (rows.length > total || ((!paged || !page.data.length) && rows.length < total)) return failed('Incomplete list')
  } while (rows.length < total)
  return { data: rows, error: null }
}
