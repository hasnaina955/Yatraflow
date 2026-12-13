// Only the local demo opts in. The actual store still owns the edit,
// rollback, pending state and notification of other profile readers.
import { supabase } from '../src/lib/supabase'

export function installProfileWriteFixture(userId: string, mode: 'ok' | 'retry' | 'slow') {
  const from = supabase.from.bind(supabase)
  let failNext = mode === 'retry'
  Object.assign(supabase, {
    from(table: string) {
      if (table !== 'profiles') return from(table)
      return {
        update(fields: { name?: string; home_city?: string; languages?: string[] }) {
          return {
            async eq(key: string, value: string) {
              const refuse = failNext && (fields.name !== undefined || fields.home_city !== undefined || fields.languages !== undefined)
              if (refuse) failNext = false
              await new Promise(resolve => window.setTimeout(resolve, mode === 'slow' ? 3000 : 650))
              if (refuse || key !== 'id' || value !== userId) return { error: { code: 'fixture' } }
              return { error: null }
            },
          }
        },
      }
    },
  })
}
