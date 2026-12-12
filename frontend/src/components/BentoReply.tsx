import {
  AlertTriangle,
  Check,
  CircleHelp,
  Clock,
  Copy,
  Scale,
  Share2,
  ShieldAlert,
  Sparkles,
  Table2,
} from 'lucide-react'
import { useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { BentoLayout, BentoReply as BentoReplyData, BentoStatusBadge } from '../../../supabase/functions/nyay-api/bento-contract'
import type { Language, Source } from '../types'

const CITE_HREF = /^#cite-(\d+)$/
const BARE_CITE_GROUP = /\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\](?!\()/g

export const BENTO_COPY = {
  en: {
    answer: 'Answer',
    share: 'Share answer',
    nextSteps: 'Next steps',
    moreOptions: 'More options and draft',
    copyDraft: 'Copy draft',
    draftCopied: 'Draft copied',
    badges: {
      partial_answer: 'Partial answer',
      general_info: 'General info',
      urgent_guidance: 'Urgent guidance',
    },
  },
  hi: {
    answer: 'जवाब',
    share: 'जवाब साझा करें',
    nextSteps: 'अगले कदम',
    moreOptions: 'अन्य विकल्प और ड्राफ्ट',
    copyDraft: 'ड्राफ्ट कॉपी करें',
    draftCopied: 'ड्राफ्ट कॉपी हो गया',
    badges: {
      partial_answer: 'आंशिक जवाब',
      general_info: 'सामान्य जानकारी',
      urgent_guidance: 'तुरंत मार्गदर्शन',
    },
  },
  hinglish: {
    answer: 'Answer',
    share: 'Jawab share karein',
    nextSteps: 'Next steps',
    moreOptions: 'More options and draft',
    copyDraft: 'Copy draft',
    draftCopied: 'Draft copied',
    badges: {
      partial_answer: 'Partial answer',
      general_info: 'General info',
      urgent_guidance: 'Urgent guidance',
    },
  },
} as const

/**
 * Converts bare `[1]` or `[1, 2]` citation markers into `[1](#cite-1)` links
 * whenever a matching `source.citation_number` exists in `sources`, while leaving
 * existing `[1](#cite-1)` links and non-citation brackets (`[Your Name]`, `[2023]`) intact.
 */
export function normalizeBentoCitations(text: string | undefined | null, sources?: Source[]): string {
  if (!text) return ''
  if (!sources?.length) return text
  const available = new Set(
    sources
      .map(s => s.citation_number)
      .filter((n): n is number => typeof n === 'number' && n > 0),
  )
  if (!available.size) return text
  return text.replace(BARE_CITE_GROUP, (full, group: string) => {
    const nums = group.split(',').map(part => Number(part.trim()))
    if (!nums.length || nums.some(n => !Number.isInteger(n) || !available.has(n))) {
      return full
    }
    return nums.map(n => `[${n}](#cite-${n})`).join('')
  })
}

export function resolveBentoLayout(bento: Partial<BentoReplyData>): BentoLayout {
  const hasHeadline = Boolean(bento.headline?.trim())
  const hasCallout = Boolean(bento.callout && (bento.callout.title?.trim() || bento.callout.body?.trim()))
  const hasSteps = Boolean(bento.steps?.some(s => s && (s.title?.trim() || s.detail?.trim())))
  const hasTable = Boolean(bento.table && (bento.table.headers?.length || bento.table.rows?.length))
  const hasDrawer = Boolean(bento.drawer && (bento.drawer.content?.trim() || bento.drawer.draft?.body?.trim()))
  if (bento.layout === 'simple_reply' && !hasHeadline && !hasCallout && !hasSteps && !hasTable && !hasDrawer) {
    return 'simple_reply'
  }
  if (bento.layout === 'comparison' || bento.layout === 'bento_guidance') return bento.layout
  return hasHeadline || hasCallout || hasSteps || hasTable || hasDrawer ? 'bento_guidance' : 'simple_reply'
}

function makeBentoMarkdownComponents(
  sources: Source[] | undefined,
  onSources: (s: Source[], focus?: number) => void,
  inline = false,
): Components {
  return {
    ...(inline ? { p: ({ children }) => <>{children}</> } : {}),
    a: ({ href, children }) => {
      const match = CITE_HREF.exec(href || '')
      if (!match) {
        const recognized = href?.startsWith('https://') && sources?.some(source => source.canonical_url === href)
        return recognized ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <>{children}</>
      }
      const number = Number(match[1])
      const source = sources?.find(s => s.citation_number === number)
      if (!source) return <span className="cite-chip cite-chip-missing">{number}</span>
      return (
        <button
          type="button"
          className="cite-chip bento-cite-chip"
          title={`${source.title}${source.locator ? ` — ${source.locator}` : ''}`}
          aria-label={`Source ${number}: ${source.title}`}
          onClick={() => onSources(sources!, number)}
        >
          {number}
        </button>
      )
    },
  }
}

function BentoMarkdown({
  text,
  sources,
  onSources,
  inline = false,
}: {
  text: string
  sources?: Source[]
  onSources: (s: Source[], focus?: number) => void
  inline?: boolean
}) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      skipHtml
      components={makeBentoMarkdownComponents(sources, onSources, inline)}
    >
      {normalizeBentoCitations(text, sources)}
    </ReactMarkdown>
  )
}

const CALLOUT_ICONS = {
  clock: Clock,
  alert: AlertTriangle,
  shield: ShieldAlert,
  scale: Scale,
} as const

function BentoTableCard({
  table,
  wide = false,
  sources,
  onSources,
}: {
  table: NonNullable<BentoReplyData['table']>
  wide?: boolean
  sources?: Source[]
  onSources: (s: Source[], focus?: number) => void
}) {
  const headers = table.headers
  const rows = table.rows.filter(row => Array.isArray(row) && row.length === headers.length)

  return (
    <section className={`bento-table-card bento-fade-in ${wide ? 'bento-table-card-wide' : ''}`}>
      {table.title?.trim() && (
        <div className="bento-table-card-head">
          <Table2 size={15} aria-hidden="true" className="bento-table-icon" />
          <h3>{table.title}</h3>
        </div>
      )}
      <div
        className="reply-table-scroll"
        role="region"
        aria-label={table.title?.trim() || 'Reference table'}
        tabIndex={0}
      >
        <table className="reply-table bento-table">
          <thead>
            <tr>
              {headers.map((header, column) => <th key={column} scope="col">{header}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIdx) => (
              <tr key={rowIdx} className="bento-fade-in">
                {row.map((cell, column) => {
                  const Cell = column === 0 ? 'th' : 'td'
                  return (
                    <Cell key={column} scope={column === 0 ? 'row' : undefined}>
                      <BentoMarkdown text={cell} sources={sources} onSources={onSources} />
                    </Cell>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function BentoDrawer({
  drawer,
  language,
  sources,
  onSources,
}: {
  drawer: NonNullable<BentoReplyData['drawer']>
  language: Language
  sources?: Source[]
  onSources: (s: Source[], focus?: number) => void
}) {
  const [copiedDraft, setCopiedDraft] = useState(false)
  const labels = BENTO_COPY[language]
  const hasContent = Boolean(drawer.content?.trim())
  const hasDraft = Boolean(drawer.draft?.body?.trim())
  if (!hasContent && !hasDraft) return null

  async function copyDraft(body: string) {
    try {
      await navigator.clipboard.writeText(body)
      setCopiedDraft(true)
      setTimeout(() => setCopiedDraft(false), 1400)
    } catch {
      // Clipboard write may fail in non-secure contexts
    }
  }

  return (
    <details className="bento-drawer bento-fade-in">
      <summary className="bento-drawer-summary">
        <span className="bento-drawer-caret" aria-hidden="true">▶</span>
        <span>{drawer.label?.trim() || labels.moreOptions}</span>
      </summary>
      <div className="bento-drawer-body">
        {hasContent && (
          <div className="bento-drawer-prose">
            <BentoMarkdown text={drawer.content} sources={sources} onSources={onSources} />
          </div>
        )}
        {hasDraft && drawer.draft && (
          <div className="bento-draft-card">
            <div className="bento-draft-head">
              {drawer.draft.title?.trim() && <strong>{drawer.draft.title}</strong>}
              <button
                type="button"
                className="bento-draft-copy-btn"
                onClick={() => void copyDraft(drawer.draft!.body)}
              >
                {copiedDraft ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                <span>{copiedDraft ? labels.draftCopied : labels.copyDraft}</span>
              </button>
            </div>
            <pre className="bento-draft-pre">{drawer.draft.body}</pre>
          </div>
        )}
      </div>
    </details>
  )
}

function StatusBadge({ badge, language }: { badge: BentoStatusBadge; language: Language }) {
  if (!badge) return null
  const label = BENTO_COPY[language].badges[badge]
  if (!label) return null
  return <span className={`bento-status-badge bento-badge-${badge}`}>{label}</span>
}

export default function BentoReply({
  bento,
  sources: replySources,
  language = 'en',
  isStreaming = false,
  hasActiveForm = false,
  onSources,
  onShare,
  onChipClick,
}: {
  bento: Partial<BentoReplyData>
  sources?: Source[]
  language?: Language
  isStreaming?: boolean
  hasActiveForm?: boolean
  onSources: (s: Source[], focus?: number) => void
  onShare?: () => void
  onChipClick?: (prompt: string) => void
}) {
  const labels = BENTO_COPY[language]
  const layout = resolveBentoLayout(bento)
  const sources = isStreaming ? undefined : replySources
  const chips = !hasActiveForm && !isStreaming && Array.isArray(bento.follow_up_chips)
    ? bento.follow_up_chips.map(c => c?.trim()).filter((c): c is string => Boolean(c))
    : []
  const followUps = chips.length > 0 && onChipClick && (
    <div className="bento-followup-chips">
      {chips.map((chip, idx) => (
        <button
          key={`${idx}-${chip}`}
          type="button"
          className="bento-followup-chip"
          onClick={() => onChipClick(chip)}
        >
          {chip}
        </button>
      ))}
    </div>
  )
  const caveat = bento.caveat?.trim() && (
    <p className="bento-caveat" role="note">
      <CircleHelp size={15} aria-hidden="true" className="bento-caveat-icon" />
      <span><BentoMarkdown text={bento.caveat} sources={sources} onSources={onSources} inline /></span>
    </p>
  )

  if (layout === 'simple_reply') {
    return (
      <div className="bento-simple-reply" data-bento-layout="simple_reply">
        <div className="prose-content">
          <BentoMarkdown text={bento.summary || ''} sources={sources} onSources={onSources} />
          {isStreaming && <span className="streaming-cursor" aria-hidden="true" />}
        </div>
        {caveat}
        {followUps}
      </div>
    )
  }

  const validSteps = Array.isArray(bento.steps)
    ? bento.steps.filter(step => step && (step.title?.trim() || step.detail?.trim()))
    : []
  const calloutIcon = bento.callout?.icon
  const CalloutIcon = calloutIcon && Object.hasOwn(CALLOUT_ICONS, calloutIcon) ? CALLOUT_ICONS[calloutIcon] : Clock
  const callout = bento.callout && (bento.callout.title?.trim() || bento.callout.body?.trim()) ? (
    <div className="bento-callout bento-fade-in">
      <span className="bento-callout-icon" aria-hidden="true"><CalloutIcon size={17} /></span>
      <div className="bento-callout-copy">
        {bento.callout.title?.trim() && <strong className="bento-callout-title">{bento.callout.title}</strong>}
        {bento.callout.body?.trim() && (
          <div className="bento-callout-body">
            <BentoMarkdown text={bento.callout.body} sources={sources} onSources={onSources} />
          </div>
        )}
      </div>
    </div>
  ) : null
  const steps = validSteps.length > 0 ? (
    <section className="bento-steps-section">
      <h3 className="bento-steps-heading">{bento.steps_heading?.trim() || labels.nextSteps}</h3>
      <ol className="bento-steps-list">
        {validSteps.map((step, idx) => (
          <li key={idx} className="bento-step-item bento-fade-in">
            <span className="bento-step-num" aria-hidden="true">{idx + 1}</span>
            <div className="bento-step-copy">
              {step.title?.trim() && <strong className="bento-step-title">{step.title}</strong>}
              {step.detail?.trim() && (
                <div className="bento-step-detail">
                  <BentoMarkdown text={step.detail} sources={sources} onSources={onSources} />
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  ) : null
  const table = bento.table && Array.isArray(bento.table.headers) && bento.table.headers.length >= 2 &&
    bento.table.headers.length <= 4 && Array.isArray(bento.table.rows) && bento.table.rows.length > 0 ? (
      <BentoTableCard table={bento.table} wide={layout === 'comparison'} sources={sources} onSources={onSources} />
    ) : null
  const drawer = !isStreaming && bento.drawer && (bento.drawer.content?.trim() || bento.drawer.draft?.body?.trim()) ? (
    <BentoDrawer drawer={bento.drawer} language={language} sources={sources} onSources={onSources} />
  ) : null

  return (
    <div className={`bento-shell bento-layout-${layout}`} data-bento-layout={layout}>
      <div className="bento-header-bar">
        <div className="bento-header-left">
          <Sparkles size={15} aria-hidden="true" className="bento-answer-icon" />
          <span className="bento-answer-label">{labels.answer}</span>
          <StatusBadge badge={bento.status_badge ?? null} language={language} />
        </div>
        {!isStreaming && onShare && (
          <button type="button" className="bento-share-pill" onClick={onShare}>
            <Share2 size={14} aria-hidden="true" />
            <span>{labels.share}</span>
          </button>
        )}
      </div>

      {(bento.headline?.trim() || bento.summary?.trim() || caveat || isStreaming) && (
        <section className="bento-hero">
          {bento.headline?.trim() && <h2 className="bento-headline">{bento.headline}</h2>}
          {(bento.summary?.trim() || isStreaming) && (
            <div className="bento-summary">
              <BentoMarkdown text={bento.summary || ''} sources={sources} onSources={onSources} />
              {isStreaming && !callout && !steps && !table && (
                <span className="streaming-cursor" aria-hidden="true" />
              )}
            </div>
          )}
          {caveat}
        </section>
      )}

      {layout === 'comparison' ? (
        <>{table}{callout}{steps}{drawer}</>
      ) : (callout || steps || table || drawer) && (
        <div className={`bento-columns ${table && (callout || steps || drawer) ? 'has-two-cols' : 'has-one-col'}`}>
          {callout}
          {steps}
          {table && <div className="bento-col-side">{table}</div>}
          {drawer}
        </div>
      )}
      {followUps}
    </div>
  )
}
