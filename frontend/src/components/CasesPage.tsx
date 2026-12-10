import { ArrowRight, Briefcase, CalendarDays, ChevronDown, FolderOpen, Plus, RotateCw, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { ACCOUNT_HELP_COPY } from '../account-help-copy'
import { api } from '../api'
import { CASES_COPY } from '../cases-copy'
import { CHAT_COPY } from '../language'
import type { CaseRecord, Conversation, Language } from '../types'
import type { UtilityLinkHandler } from './UtilityPage'

type Status = 'open' | 'closed' | 'resolved' | 'closedUnresolved' | 'stopped' | 'unknown'
type Filter = 'all' | 'open' | 'closed'
type Topic = keyof typeof CASES_COPY.en.topics
type CaseRow = { id: string; title: string; status: Status; topic: Topic; updated: number; chats: Conversation[] }
type List = { state: 'loading' } | { state: 'error' } | { state: 'ready'; rows: CaseRow[] }

function statusOf(record: CaseRecord): Status {
  switch (record.lifecycle_state?.closure ?? record.status) {
    case 'resolved_confirmed': return 'resolved'
    case 'closed_unresolved': return 'closedUnresolved'
    case 'pursuit_stopped': return 'stopped'
    case 'closed': return 'closed'
    case 'open':
    case 'intake':
    case 'active':
    case 'in_progress': return 'open'
    default: return 'unknown'
  }
}

function topicOf(domain?: string): Topic {
  if (!domain) return 'other'
  if (/fraud|scam|cyber/i.test(domain)) return 'fraud'
  if (/bank|payment/i.test(domain)) return 'banking'
  if (/consum|refund|product/i.test(domain)) return 'consumer'
  if (/employ|salary/i.test(domain)) return 'employment'
  if (/rent|tenan|housing/i.test(domain)) return 'tenancy'
  if (/police|crimin/i.test(domain)) return 'police'
  return 'other'
}

function customTitle(title?: string) {
  const name = title?.trim()
  return name && !/^(new case|new chat)$/i.test(name) ? name : ''
}

function timestamp(item: { updated_at: string; created_at: string }) {
  return Date.parse(item.updated_at) || Date.parse(item.created_at) || 0
}

function rowsFor(records: CaseRecord[] | null, chats: Conversation[]): CaseRow[] {
  if (!records) return chats.map<CaseRow>(chat => ({
    id: chat.id, title: customTitle(chat.title), status: 'unknown', topic: topicOf(chat.domain),
    updated: timestamp(chat), chats: [chat],
  })).sort((a, b) => b.updated - a.updated)

  const byCase = new Map<string, Conversation[]>()
  for (const chat of chats) {
    if (!chat.case_id) continue
    const group = byCase.get(chat.case_id)
    if (group) group.push(chat)
    else byCase.set(chat.case_id, [chat])
  }
  return records.map(record => {
    const group = (byCase.get(record.id) ?? []).sort((a, b) => timestamp(b) - timestamp(a))
    return {
      id: record.id,
      title: customTitle(record.title) || group.map(chat => customTitle(chat.title)).find(Boolean) || '',
      status: statusOf(record),
      topic: topicOf(record.domain ?? group[0]?.domain),
      updated: Math.max(timestamp(record), timestamp(group[0] ?? record)),
      chats: group,
    }
  }).sort((a, b) => b.updated - a.updated)
}

const FILTERS: Filter[] = ['all', 'open', 'closed']

function CaseFollowUp({ caseId, language }: { caseId: string; language: Language }) {
  const copy = CASES_COPY[language]
  const inputId = useId()
  const [date, setDate] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const savingRef = useRef(false)

  async function download(event: React.FormEvent) {
    event.preventDefault()
    if (!date || savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setError(false)
    try {
      await api.downloadCaseFollowUp(caseId, date, language)
    } catch {
      setError(true)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <details className="case-follow-up">
      <summary>
        <CalendarDays size={16} aria-hidden="true" />
        {copy.followUp}
        <ChevronDown size={16} aria-hidden="true" className="case-follow-up-chevron" />
      </summary>
      <form onSubmit={download} className="case-follow-up-form">
        <p id={inputId + '-help'}>{copy.followUpHelp}</p>
        <label htmlFor={inputId}>{copy.followUpDate}</label>
        <input id={inputId} type="date" required value={date} disabled={saving}
          aria-describedby={inputId + '-help'}
          onChange={event => { setDate(event.target.value); setError(false) }} />
        <button type="submit" className="utility-button" disabled={saving || !date}>
          {saving ? copy.savingCalendar : copy.downloadCalendar}
        </button>
        {error && <p className="utility-error" role="alert">{copy.calendarError}</p>}
      </form>
    </details>
  )
}

export default function CasesPage({ language, standaloneCases, onNavigate, onOpenChat }: {
  language: Language
  standaloneCases: boolean
  onNavigate: UtilityLinkHandler
  onOpenChat: (id: string) => void
}) {
  const copy = CASES_COPY[language]
  const [list, setList] = useState<List>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [starting, setStarting] = useState(false)
  const [createFailed, setCreateFailed] = useState(false)
  const mounted = useRef(false)
  const creationInFlight = useRef(false)
  const caseDraft = useRef<{ id: string; caseId?: string } | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    let current = true
    setList({ state: 'loading' })
    void Promise.all([standaloneCases ? api.listCases() : null, api.list()]).then(([records, chats]) => {
      if (current) setList({ state: 'ready', rows: rowsFor(records, chats) })
    }).catch(() => {
      if (current) setList({ state: 'error' })
    })
    return () => { current = false }
  }, [standaloneCases, attempt])

  function reload() {
    setCreateFailed(false)
    setAttempt(current => current + 1)
  }

  async function startChat(caseId?: string) {
    if (creationInFlight.current || createFailed || list.state !== 'ready') return
    creationInFlight.current = true
    setStarting(true)
    try {
      if (!caseDraft.current || caseDraft.current.caseId !== caseId) {
        caseDraft.current = { id: crypto.randomUUID(), caseId }
      }
      const chat = await api.create(language, caseId, caseDraft.current.id)
      if (!chat.id || (caseId && chat.case_id !== caseId)) throw new Error('Unexpected chat receipt')
      caseDraft.current = null
      if (mounted.current) onOpenChat(chat.id)
    } catch {
      if (mounted.current) setCreateFailed(true)
    } finally {
      creationInFlight.current = false
      if (mounted.current) setStarting(false)
    }
  }

  const rows = list.state === 'ready' ? list.rows : []
  const search = query.trim().toLocaleLowerCase()
  const matches = rows.filter(row => {
    const closed = row.status !== 'open' && row.status !== 'unknown'
    const statusMatch = filter === 'all' || (filter === 'open' ? row.status === 'open' : closed)
    const title = row.title || copy.untitled
    return statusMatch && (!search || [title, copy.topics[row.topic]].some(value => value.toLocaleLowerCase().includes(search)))
  })
  const dateFormat = new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en-IN', { dateStyle: 'medium' })
  const newLabel = standaloneCases ? copy.newCase : copy.newChat
  const searchLabel = standaloneCases ? copy.search : copy.searchChats

  return (
    <>
      <div className="cases-toolbar">
        <label className="cases-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" aria-label={searchLabel} value={query}
            placeholder={copy.searchPlaceholder} onChange={event => setQuery(event.target.value)} />
        </label>
        <button className="utility-button cases-new" type="button"
          disabled={starting || createFailed || list.state !== 'ready'} onClick={() => void startChat()}>
          <Plus size={18} aria-hidden="true" /> {starting ? copy.creating : newLabel}
        </button>
      </div>

      {createFailed && <div className="cases-message utility-card">
        <p className="utility-error" role="alert">{copy.createError}</p>
        <button className="utility-button" onClick={reload} type="button"><RotateCw size={16} aria-hidden="true" />{copy.refresh}</button>
      </div>}

      {list.state === 'loading' && <p className="cases-message" role="status">{copy.loading}</p>}
      {list.state === 'error' && <div className="cases-message utility-card">
        <p className="utility-error" role="alert">{copy.loadError}</p>
        <button className="utility-button" onClick={reload} type="button">{CHAT_COPY[language].restoreRetry}</button>
      </div>}
      {list.state === 'ready' && rows.length === 0 && <section className="utility-card cases-empty">
        <span className="utility-icon"><FolderOpen size={20} aria-hidden="true" /></span>
        <h2>{standaloneCases ? copy.empty : ACCOUNT_HELP_COPY[language].noChats}</h2>
        <p>{standaloneCases ? copy.emptyDetail : copy.legacyIntro}</p>
      </section>}

      {!!rows.length && <>
        <div className="cases-list-header">
          {standaloneCases && <div className="cases-filters" role="group" aria-label={copy.filter}>
            {FILTERS.map(value => (
              <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{copy[value]}</button>
            ))}
          </div>}
          <p role="status">{standaloneCases ? copy.count(matches.length) : copy.chatCount(matches.length)}</p>
        </div>
        {matches.length ? (
          <ul className="cases-grid">
            {matches.map(row => {
              const title = row.title || copy.untitled
              const latest = row.chats[0]
              const isOpen = row.status === 'open'
              const action = isOpen ? copy.continue : copy.review
              return (
                <li key={row.id} className="utility-card cases-card">
                  <div className="cases-card-top">
                    <span className="utility-icon"><Briefcase size={20} aria-hidden="true" /></span>
                    {standaloneCases && <span className={'cases-status cases-status-' + row.status}>{copy[row.status]}</span>}
                  </div>
                  <h2 dir="auto">{title}</h2>
                  <p>{copy.topics[row.topic]}</p>
                  {!!row.updated && <span className="cases-date">
                    {copy.lastUpdated} <time dateTime={new Date(row.updated).toISOString()}>{dateFormat.format(row.updated)}</time>
                  </span>}
                  <div className="cases-card-action">
                    {latest ? (
                      <a className="utility-button" href={'/chat/' + encodeURIComponent(latest.id)} onClick={onNavigate}
                        aria-label={action + ' · ' + title}>
                        {action}<ArrowRight size={16} aria-hidden="true" />
                      </a>
                    ) : isOpen ? (
                      <button type="button" className="utility-button" disabled={starting || createFailed}
                        onClick={() => void startChat(row.id)} aria-label={copy.startChat + ' · ' + title}>
                        {copy.startChat}<ArrowRight size={16} aria-hidden="true" />
                      </button>
                    ) : <p>{copy.noChat}</p>}
                  </div>
                  {standaloneCases && isOpen && <CaseFollowUp caseId={row.id} language={language} />}
                </li>
              )
            })}
          </ul>
        ) : <section className="utility-card cases-empty">
          <h2>{copy.noResults}</h2>
          <button type="button" className="utility-button" onClick={() => { setQuery(''); setFilter('all') }}>{copy.clearFilters}</button>
        </section>}
      </>}
    </>
  )
}
