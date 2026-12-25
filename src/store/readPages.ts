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

const PAGE_SIZE = 1000

interface PassResult {
  rows: Row[]
  keys: string[]
  total: number
  pages: number
  paged: boolean
}

// The server can cap a page below the requested size. Only the exact total proves completion.
// A second pass rejects a list that shifted between pages with equal totals.
// The second pass reads only the key columns when the caller supplies keyQuery.
export async function readPages(
  query: (offset: number) => PromiseLike<Reply>,
  scope: ReadScope,
  keys: readonly ['id'] | readonly ['trip_id', 'user_id'] = ['id'],
  keyQuery?: (offset: number) => PromiseLike<Reply>,
): Promise<ListResult> {
  const failed = (message: string) => ({ data: null, error: new Error(message) })
  const readPass = async (keyOnly: boolean): Promise<PassResult | ListResult> => {
    const rows: Row[] = []
    const pageKeys: string[] = []
    const seen = new Set<string>()
    let total: number | undefined
    let pages = 0
    let paged = true
    do {
      if (!scope.live()) return failed('Read retired')
      // Every non-final page must add unique keys toward the fixed total.
      const source = keyOnly && keyQuery ? keyQuery : query
      let request = source(rows.length) as Page
      if (scope.bearer && request.setHeader) request = request.setHeader('Authorization', `Bearer ${scope.bearer}`)
      paged = typeof request.range === 'function'
      if (paged) {
        for (const key of keys) request = request.order(key)
      }
      const page = await (paged ? request.range(rows.length, rows.length + PAGE_SIZE - 1) : request)
      if (!scope.live()) return failed('Read retired')
      if (page.error) return { data: null, error: page.error }
      if (!Array.isArray(page.data) || page.count == null || !Number.isSafeInteger(page.count)
        || (total !== undefined && page.count !== total)) return failed('Missing or changed row count')
      total = page.count
      pages += 1
      for (const row of page.data) {
        if (row === null) return failed('Invalid row')
        const fields = keys.length === 2 ? [row.trip_id, row.user_id] : [row.id]
        const id = JSON.stringify(fields)
        if (fields.some(field => typeof field !== 'string' || !field) || seen.has(id)) return failed('Invalid or repeated row')
        seen.add(id)
        pageKeys.push(id)
        rows.push(row)
      }
      if (rows.length > total || ((!paged || !page.data.length) && rows.length < total)) return failed('Incomplete list')
    } while (rows.length < total)
    return { rows, keys: pageKeys, total, pages, paged }
  }
  const first = await readPass(false)
  if (!('rows' in first)) return first
  if (!first.paged || first.pages <= 1) return { data: first.rows, error: null }
  const second = await readPass(true)
  if (!('rows' in second)) return second
  const secondKeys = second.keys.values()
  const sameKeys = first.keys.length === second.keys.length
    && first.keys.every(key => secondKeys.next().value === key)
  if (second.total !== first.total || !sameKeys) {
    return failed('Unstable list')
  }
  return { data: first.rows, error: null }
}
