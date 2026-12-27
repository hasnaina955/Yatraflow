// ============ Is this element on screen now? ============
// Moving art runs only while someone can see it.
import { useEffect, useState } from 'react'

export function useOnScreen(ref: React.RefObject<Element | null>): boolean {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(entries => {
      setSeen(entries[entries.length - 1].isIntersecting)
    })
    observer.observe(element)
    return () => { observer.disconnect() }
  }, [ref])
  return seen
}
