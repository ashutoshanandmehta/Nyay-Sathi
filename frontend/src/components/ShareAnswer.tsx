import { useEffect, useId, useRef, useState } from 'react'
import { buildShareText, SHARE_COPY } from '../answer-share'
import type { Language, Message } from '../types'

export default function ShareAnswer({ message, language, onClose }: {
  message: Message
  language: Language
  onClose: () => void
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const previewField = useRef<HTMLTextAreaElement>(null)
  const [mode, setMode] = useState<'summary'|'full'>('summary')
  const [includeCaseText, setIncludeCaseText] = useState(false)
  const [feedback, setFeedback] = useState('')
  const labels = SHARE_COPY[language]
  const preview = buildShareText(message, mode, includeCaseText, language)
  const nativeShare = Boolean(preview && typeof navigator.share === 'function' &&
    (typeof navigator.canShare !== 'function' || navigator.canShare({text: preview})))

  useEffect(() => {
    const element = dialog.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (element && !element.open) element.showModal()
    return () => {
      if (element?.open) element.close()
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  function selectPreview() {
    previewField.current?.select()
    setFeedback(labels.select)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(preview)
      setFeedback(labels.copied)
    } catch {
      selectPreview()
    }
  }

  async function share() {
    try {
      await navigator.share({text: preview})
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) selectPreview()
    }
  }

  return (
    <dialog ref={dialog} className="reply-share" aria-labelledby={id} onCancel={onClose}>
      <header>
        <h2 id={id}>{labels.title}</h2>
        <button type="button" className="reply-dialog-close" onClick={onClose} aria-label={labels.close}>×</button>
      </header>
      <div className="reply-share-options" role="group" aria-label={labels.title}>
        {(['summary', 'full'] as const).map(option => (
          <button key={option} type="button" aria-pressed={mode === option} onClick={() => {
            setMode(option)
            setIncludeCaseText(false)
            setFeedback('')
          }}>{labels[option]}</button>
        ))}
      </div>
      {!message.metadata?.public_share && (mode === 'full' ? (
        <label className="reply-share-consent">
          <input type="checkbox" checked={includeCaseText} onChange={event => {
            setIncludeCaseText(event.target.checked)
            setFeedback('')
          }} />
          {labels.include}
        </label>
      ) : preview && <p>{labels.private}</p>)}
      {preview ? (
        <textarea ref={previewField} aria-label={labels.share} rows={9} value={preview} readOnly />
      ) : <p>{mode === 'full' ? labels.fullEmpty : labels.empty}</p>}
      <footer>
        <span role="status">{feedback}</span>
        <button type="button" onClick={copy} disabled={!preview}>{labels.clipboard}</button>
        {nativeShare && <button type="button" onClick={share}>{labels.share}</button>}
      </footer>
    </dialog>
  )
}
