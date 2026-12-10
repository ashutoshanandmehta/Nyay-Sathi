import { Download, Globe, LogOut, MessageSquare, Trash2, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ACCOUNT_HELP_COPY } from '../account-help-copy'
import { api } from '../api'
import { CHAT_COPY } from '../language'
import type { Conversation, Language } from '../types'
import { PageLanguage, type UtilityLinkHandler } from './UtilityPage'

export type AccountIdentity =
  | { kind: 'checking' | 'signed-out' | 'browser' }
  | { kind: 'signed-in'; email: string; displayName?: string; onSignOut: () => Promise<void> }

type ChatLoad = { status: 'loading' } | { status: 'error' } | { status: 'ready'; chats: Conversation[] }
type ChatOperation = { id: string; action: 'download' | 'remove' }
type ChatNotice = 'downloaded' | 'downloadError' | 'removed' | 'removeError'

export default function AccountPage({
  identity, language, onLanguageChange, onNavigate, onChatDeleted,
}: {
  identity: AccountIdentity
  language: Language
  onLanguageChange: (value: Language) => void
  onNavigate: UtilityLinkHandler
  onChatDeleted: (chatId: string) => void
}) {
  const copy = ACCOUNT_HELP_COPY[language]
  const canManageChats = identity.kind === 'signed-in' || identity.kind === 'browser'
  const [attempt, setAttempt] = useState(0)
  const [chatLoad, setChatLoad] = useState<ChatLoad>({ status: 'loading' })
  const [operation, setOperation] = useState<ChatOperation | null>(null)
  const [notice, setNotice] = useState<ChatNotice | null>(null)
  const [signOut, setSignOut] = useState<'idle' | 'busy' | 'error'>('idle')

  useEffect(() => {
    if (!canManageChats) return
    let current = true
    setChatLoad({ status: 'loading' })
    void api.list().then(chats => {
      if (current) setChatLoad({ status: 'ready', chats })
    }).catch(() => {
      if (current) setChatLoad({ status: 'error' })
    })
    return () => { current = false }
  }, [attempt, canManageChats])

  async function signOutHere() {
    if (identity.kind !== 'signed-in' || signOut === 'busy') return
    setSignOut('busy')
    try {
      await identity.onSignOut()
    } catch {
      setSignOut('error')
    }
  }

  async function downloadChat(id: string) {
    if (!canManageChats || operation) return
    setNotice(null)
    setOperation({ id, action: 'download' })
    try {
      await api.downloadCaseExport(id, 'json')
      setNotice('downloaded')
    } catch {
      setNotice('downloadError')
    } finally {
      setOperation(null)
    }
  }

  async function deleteChat(chat: Conversation) {
    if (!canManageChats || operation || !window.confirm(copy.confirmRemove + '\n\n' + chat.title)) return
    setNotice(null)
    setOperation({ id: chat.id, action: 'remove' })
    try {
      const receipt = await api.remove(chat.id)
      if (typeof receipt !== 'object' || !receipt || !('deleted' in receipt) || receipt.deleted !== true) {
        throw new Error('Deletion receipt missing')
      }
      setChatLoad(current => current.status === 'ready'
        ? { status: 'ready', chats: current.chats.filter(item => item.id !== chat.id) }
        : current)
      onChatDeleted(chat.id)
      setNotice('removed')
    } catch {
      setNotice('removeError')
    } finally {
      setOperation(null)
    }
  }

  const retryLabel = CHAT_COPY[language].restoreRetry
  const dateFormat = new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en-IN', { dateStyle: 'medium' })
  const failedNotice = notice === 'downloadError' || notice === 'removeError'

  return (
    <>
      <div className="utility-grid">
        <section className="utility-card" aria-labelledby="account-profile-heading">
          <span className="utility-icon"><UserRound size={20} aria-hidden="true" /></span>
          <h2 id="account-profile-heading">{copy.profile}</h2>
          {identity.kind === 'signed-in' ? (
            <>
              {identity.displayName && <p className="utility-person-name">{identity.displayName}</p>}
              <dl className="utility-profile">
                <dt>{copy.email}</dt>
                <dd dir="ltr">{identity.email}</dd>
              </dl>
              <button className="utility-button" type="button" onClick={signOutHere} disabled={signOut === 'busy' || Boolean(operation)}>
                <LogOut size={16} aria-hidden="true" /> {signOut === 'busy' ? copy.signingOut : copy.signOut}
              </button>
              {signOut === 'error' && <p className="utility-error" role="alert">{copy.signOutError}</p>}
            </>
          ) : identity.kind === 'signed-out' ? (
            <>
              <p>{copy.signedOut}</p>
              <a className="utility-button" href="/" onClick={onNavigate}>{copy.signIn}</a>
            </>
          ) : (
            <p role={identity.kind === 'checking' ? 'status' : undefined}>
              {identity.kind === 'checking' ? copy.loadingAccount : copy.browserSession}
            </p>
          )}
        </section>
        <section className="utility-card" aria-label={copy.language}>
          <span className="utility-icon"><Globe size={20} aria-hidden="true" /></span>
          <PageLanguage id="account-language" language={language} onLanguageChange={onLanguageChange} withDescription />
        </section>
      </div>
      {identity.kind === 'signed-in' && (
        <section className="utility-card utility-chats" aria-labelledby="account-connections-heading">
          <h2 id="account-connections-heading">{copy.connectedApps}</h2>
          <p>{copy.connectedAppsUnavailable}</p>
        </section>
      )}
      <section className="utility-card utility-chats" aria-labelledby="account-chats-heading">
        <span className="utility-icon"><MessageSquare size={20} aria-hidden="true" /></span>
        <h2 id="account-chats-heading">{copy.chats}</h2>
        <p>{copy.chatsIntro}</p>
        {!canManageChats ? (
          identity.kind === 'signed-out' && <p className="utility-empty">{copy.unavailableChats}</p>
        ) : chatLoad.status === 'loading' ? (
          <p className="utility-empty" role="status">{copy.loadingChats}</p>
        ) : chatLoad.status === 'error' ? (
          <div className="utility-feedback">
            <p className="utility-error" role="alert">{copy.chatsError}</p>
            <button className="utility-button" type="button" onClick={() => setAttempt(current => current + 1)}>{retryLabel}</button>
          </div>
        ) : chatLoad.chats.length === 0 ? (
          <p className="utility-empty">{copy.noChats}</p>
        ) : (
          <ul className="utility-chat-list">
            {chatLoad.chats.map(chat => {
              const updated = Date.parse(chat.updated_at)
              const downloading = operation?.id === chat.id && operation?.action === 'download'
              const removing = operation?.id === chat.id && operation?.action === 'remove'
              return (
                <li key={chat.id}>
                  <div className="utility-chat-title">
                    <strong dir="auto">{chat.title}</strong>
                    {Number.isFinite(updated) && <time dateTime={chat.updated_at}>{dateFormat.format(updated)}</time>}
                  </div>
                  <div className="utility-actions">
                    <button className="utility-button" type="button" disabled={Boolean(operation) || signOut === 'busy'}
                      aria-label={copy.download + ' · ' + chat.title} onClick={() => downloadChat(chat.id)}>
                      <Download size={16} aria-hidden="true" /> {downloading ? copy.downloading : copy.download}
                    </button>
                    <button className="utility-button utility-danger" type="button" disabled={Boolean(operation) || signOut === 'busy'}
                      aria-label={copy.remove + ' · ' + chat.title} onClick={() => deleteChat(chat)}>
                      <Trash2 size={16} aria-hidden="true" /> {removing ? copy.removing : copy.remove}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {notice && <p className={failedNotice ? 'utility-error' : 'utility-notice'} role={failedNotice ? 'alert' : 'status'}>{copy[notice]}</p>}
        {notice === 'removeError' && (
          <button className="utility-button" type="button" disabled={Boolean(operation)} onClick={() => {
            setNotice(null)
            setAttempt(current => current + 1)
          }}>{retryLabel}</button>
        )}
      </section>
    </>
  )
}
