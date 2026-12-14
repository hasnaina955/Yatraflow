import { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import { Share, SquarePlus } from 'lucide-react'
import { promptInstall, useInstallMode } from '../lib/pwaInstall'
import { Modal } from './ui'

/** Keep the guide outside the animated landing stage and the collapsible menu. */
export function useInstallAction() {
  const mode = useInstallMode()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  function install() {
    if (mode === 'ios') setOpen(true)
    if (mode === 'prompt') void promptInstall()
  }

  const guide = open && mode === 'ios' && createPortal(
    <Modal open onClose={close} title="Install YatraFlow">
      <div className="install-intro">
        <img width="52" height="52" src="/icons/icon-192.png" alt="" />
        <p>Open your trips in one tap from your Home Screen.</p>
      </div>
      <ol className="install-steps">
        <li><Share size={20} aria-hidden /><span>Tap <strong>Share</strong> in Safari. You may need to open the More menu first.</span></li>
        <li><SquarePlus size={20} aria-hidden /><span>Choose <strong>Add to Home Screen</strong>.</span></li>
        <li><span>Keep <strong>Open as Web App</strong> on if shown, then tap <strong>Add</strong>.</span></li>
      </ol>
    </Modal>,
    document.body,
  )
  return { mode, install, guide }
}
