import { useState } from 'react'
import { Link2 } from 'lucide-react'
import { nativeCopyText } from '../../lib/native'
import { toast } from '../ui'

/** Embedded browsers can deny clipboard access. Keep the public address usable. */
export function CreatorShare({ url }: { url: string }) {
  const [copying, setCopying] = useState(false)
  const [manual, setManual] = useState(false)
  return <>
    <button type="button" className="btn btn-outline btn-sm cr-store-copy" disabled={copying}
      onClick={async () => {
        setCopying(true)
        const copied = await nativeCopyText(url)
        setCopying(false)
        setManual(!copied)
        if (copied) toast('Public link copied')
      }}>
      <Link2 size={16} aria-hidden />Copy link
    </button>
    {manual && <label className="cr-store-manual">
      <span role="status">Select this link to copy it.</span>
      <input readOnly className="input" value={url} onFocus={event => event.currentTarget.select()} />
    </label>}
  </>
}
