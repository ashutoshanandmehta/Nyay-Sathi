import {
  Briefcase,
  CircleHelp,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type MouseEventHandler } from 'react'
import { getTopicMeta } from '../icons'
import type { Conversation, Language } from '../types'
import { NyayLogoMark } from './NyayArt'

export default function Sidebar({
  open,
  items,
  active,
  onNew,
  onSelect,
  onClose,
  onRename,
  onDelete,
  language = 'en',
  utilityLinks,
}: {
  open: boolean
  items: Conversation[]
  active?: string
  onNew: () => void
  onSelect: (id: string) => void
  onClose: () => void
  onRename?: (id: string, title: string) => void | Promise<void>
  onDelete?: (id: string) => void | Promise<void>
  language?: Language
  utilityLinks?: {
    languageTag: string
    label: string
    cases: string
    account: string
    help: string
    onNavigate: MouseEventHandler<HTMLAnchorElement>
  }
}) {
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const editingRef = useRef<string | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (open) closeButton.current?.focus()
  }, [open])

  useEffect(() => {
    if (!menuFor) return
    const onPointer = (e: MouseEvent) => {
      if (!(e.target as Element).closest?.('.history-item-row.menu-open')) setMenuFor(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuFor(null)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuFor])

  function startRename(c: Conversation) {
    setMenuFor(null)
    editingRef.current = c.id
    setEditing(c.id)
    setDraft(c.title)
  }

  function finishRename(id: string, save: boolean) {
    if (editingRef.current !== id) return
    editingRef.current = null
    setEditing(null)
    const title = draft.trim()
    if (save && title && title !== items.find(c => c.id === id)?.title) void onRename?.(id, title)
  }

  const newChatLabel = language === 'hi' ? 'नया सवाल पूछें' : language === 'hinglish' ? 'Naya sawaal' : 'New chat'
  const historyHeading = language === 'hi' ? 'बातचीत का इतिहास' : language === 'hinglish' ? 'Chat history' : 'Chat history'
  const empty = language === 'hi' ? 'अभी कोई बातचीत सहेजी नहीं गई है।' : language === 'hinglish' ? 'Abhi koi chat save nahi hai.' : 'Your saved conversations will appear here.'

  return (
    <aside className={`sidebar ns-glass-sidebar ${open ? 'open' : ''}`} aria-label={historyHeading}
      onKeyDown={event => { if (open && !menuFor && event.key === 'Escape') onClose() }}>
      <div className="brand">
        <span className="brand-lockup">
          <NyayLogoMark size={30} />
          <span className="brand-copy">
            <b className="brand-text">Nyay Saathi</b>
            <small className="brand-sub" lang="hi">न्याय साथी</small>
          </span>
        </span>
        <button ref={closeButton} className="mobile-close" onClick={onClose} aria-label="Close sidebar">
          <X size={20} />
        </button>
      </div>

      <button className="new-chat" onClick={onNew}>
        <Plus size={18} aria-hidden="true" />
        <span>{newChatLabel}</span>
      </button>

      {utilityLinks && (
        <a
          className="sidebar-cases-link"
          href="/cases"
          lang={utilityLinks.languageTag}
          onClick={utilityLinks.onNavigate}
        >
          <Briefcase size={16} aria-hidden="true" />
          <span>{utilityLinks.cases}</span>
        </a>
      )}

      <div className="history-label" id="sidebar-history-heading">{historyHeading}</div>
      <nav aria-labelledby="sidebar-history-heading">
        {items.length === 0 && <p className="sidebar-empty">{empty}</p>}
        {items.map(c => {
          const topicMeta = getTopicMeta(c.domain || c.title)
          const TopicIcon = topicMeta.icon
          return (
            <div key={c.id} className={`history-item-row ${menuFor === c.id ? 'menu-open' : ''}`}>
              {editing === c.id ? (
                <div className="history-item active editing">
                  <TopicIcon size={16} aria-hidden="true" style={{ color: 'var(--primary)' }} />
                  <input
                    aria-label="Chat title"
                    value={draft}
                    maxLength={100}
                    autoFocus
                    onChange={e => setDraft(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        finishRename(c.id, true)
                      } else if (e.key === 'Escape') finishRename(c.id, false)
                    }}
                    onBlur={() => finishRename(c.id, true)}
                  />
                </div>
              ) : (
                <button
                  className={`history-item ${active === c.id ? 'active' : ''}`}
                  aria-current={active === c.id ? 'page' : undefined}
                  title={c.title}
                  onClick={() => onSelect(c.id)}
                >
                  <TopicIcon
                    size={16}
                    aria-hidden="true"
                    className="case-topic-icon"
                  />
                  <span>
                    <b>{c.title}</b>
                    <small>{c.last_message || 'No messages yet'}</small>
                  </span>
                </button>
              )}
              {editing !== c.id && (onRename || onDelete) && (
                <button
                  className="history-actions"
                  aria-label={`Chat actions for ${c.title}`}
                  aria-haspopup="menu"
                  aria-expanded={menuFor === c.id}
                  onClick={e => {
                    e.stopPropagation()
                    setMenuFor(menuFor === c.id ? null : c.id)
                  }}
                >
                  <MoreHorizontal size={15} />
                </button>
              )}
              {menuFor === c.id && (
                <div className="dropdown history-menu" role="menu">
                  {onRename && (
                    <button role="menuitem" onClick={() => startRename(c)}>
                      <Pencil /> Rename
                    </button>
                  )}
                  {onDelete && (
                    <button
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setMenuFor(null)
                        void onDelete(c.id)
                      }}
                    >
                      <Trash2 /> Delete
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </nav>

      {utilityLinks && (
        <div className="sidebar-footer">
          <div
            className="sidebar-utility-links"
            role="navigation"
            aria-label={utilityLinks.label}
            lang={utilityLinks.languageTag}
          >
            <a href="/account" onClick={utilityLinks.onNavigate}>
              <UserRound size={16} aria-hidden="true" />
              <span>{utilityLinks.account}</span>
            </a>
            <a href="/help" onClick={utilityLinks.onNavigate}>
              <CircleHelp size={16} aria-hidden="true" />
              <span>{utilityLinks.help}</span>
            </a>
          </div>
        </div>
      )}
    </aside>
  )
}
