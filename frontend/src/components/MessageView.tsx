import {
  BookOpen,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  FileText,
  GitFork,
  Globe,
  ListChecks,
  RotateCcw,
  Route,
  Scale,
  Send,
  Share2,
  Siren,
  Sparkles,
  Volume2,
} from 'lucide-react'
import { lazy, Suspense, useId, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { BLOCK_TYPE_ICONS, GROUNDING_ICONS } from '../icons'
import type { AnyReplySubmission, Language, Message, ResolutionBlock, Source } from '../types'
import { NyayLogoMark } from './NyayArt'
import BentoReply, { resolveBentoLayout } from './BentoReply'
import ReplyQuestions, { REPLY_FORM_COPY, replyActions, type ReplyDraft } from './ReplyQuestions'
import { SHARE_COPY } from '../answer-share'

const ShareAnswer = lazy(() => import('./ShareAnswer'))

// The backend writes in-text citations as "[1](#cite-1)", numbered to match source.citation_number.
const CITE_HREF = /^#cite-(\d+)$/
const CITE_MARKER = /\[(\d+)\]\(#cite-\d+\)/g

export function enhanceListReadability(text: string): string {
  if (!text) return ''
  let inCode = false
  return text
    .split('\n')
    .map(line => {
      if (line.trim().startsWith('```')) {
        inCode = !inCode
        return line
      }
      if (inCode) return line

      const stepMatch = line.match(/^(\s*)Step\s+(\d+)[:.]\s*(.*)$/i)
      if (stepMatch) {
        return `${stepMatch[1]}${stepMatch[2]}. ${stepMatch[3]}`
      }
      const parenMatch = line.match(/^(\s*)(\d+)\)\s*(.*)$/)
      if (parenMatch) {
        return `${parenMatch[1]}${parenMatch[2]}. ${parenMatch[3]}`
      }
      const bulletMatch = line.match(/^(\s*)[•●▪⁃‣]\s*(.*)$/)
      if (bulletMatch) {
        return `${bulletMatch[1]}- ${bulletMatch[2]}`
      }
      return line
    })
    .join('\n')
}

export function formatInlineCitations(text: string): string {
  // Reviewed qualifications are part of the answer. Citation presentation must
  // never delete arbitrary parenthesized text (including conditions/exceptions).
  return text || ''
}

function plainCitations(content: string, sources?: Source[]) {
  const text = content.replace(CITE_MARKER, '[$1]')
  const numbered = (sources || []).filter(s => s.citation_number)
  if (!numbered.length) return text
  return `${text}\n\nSources:\n${numbered.map(s => `[${s.citation_number}] ${s.title} — ${s.locator}${s.canonical_url ? ` — ${s.canonical_url}` : ''}`).join('\n')}`
}

function citationComponents(
  sources: Source[] | undefined,
  onSources: (s: Source[], focus?: number) => void,
): Components {
  return {
    a: ({ href, children }) => {
      const match = CITE_HREF.exec(href || '')
      if (!match) return <a href={href} target="_blank" rel="noreferrer">{children}</a>
      const number = Number(match[1])
      const source = sources?.find(s => s.citation_number === number)
      if (!source) return <span className="cite-chip cite-chip-missing">{number}</span>
      return (
        <button
          type="button"
          className="cite-chip"
          title={`${source.title} — ${source.locator}`}
          aria-label={`Source ${number}: ${source.title}`}
          onClick={() => onSources(sources!, number)}
        >
          {number}
        </button>
      )
    },
    h2: ({ children }) => <h2 className="prose-h2">{children}</h2>,
    h3: ({ children }) => {
      const text = String(children || '')
      const isLawyer = /lawyer|advocate|vakil|वकील/i.test(text)
      const isEscalation = /fails|escalat|court|police|dispute|doesn't work|agar isse baat na bane|बात न बने/i.test(text)
      const isAction = /action|step|do this|now|precaution|today|aaj aap|आज आप/i.test(text)
      const isRoute = /route|recommen|path|procedure|suggest|salah|सलाह/i.test(text)
      const isEvidence = /evidence|checklist|document|proof|record|keep these ready|ready rakhein|तैयार रखें/i.test(text)
      const Icon = isLawyer ? Scale : isEscalation ? GitFork : isAction ? ListChecks : isRoute ? Route : isEvidence ? ClipboardList : null
      return (
        <h3 className="prose-h3">
          {Icon && <Icon size={17} className="prose-heading-icon" aria-hidden="true" />}
          <span>{children}</span>
        </h3>
      )
    },
    ol: ({ children }) => <ol className="prose-ordered-list">{children}</ol>,
    ul: ({ children }) => <ul className="prose-unordered-list">{children}</ul>,
    li: ({ children }) => <li className="prose-list-item">{children}</li>,
    hr: () => <hr className="markdown-divider" />,
    blockquote: ({ children }) => <blockquote className="markdown-quote">{children}</blockquote>,
  }
}

function BlockCard({
  block,
  onOpenCase,
  sources,
  onSources,
  showTitle = true,
}:{
  block:ResolutionBlock
  showTitle?: boolean
  onOpenCase?:()=>void
  sources?:Source[]
  onSources:(s:Source[], focus?:number)=>void
}) {
  const [copiedDoc, setCopiedDoc] = useState(false)
  async function copyDoc() {
    await navigator.clipboard.writeText(block.content)
    setCopiedDoc(true)
    setTimeout(() => setCopiedDoc(false), 1200)
  }
  const useList = block.items && block.items.length > 1
  const blockMeta = BLOCK_TYPE_ICONS[block.block_type] || BLOCK_TYPE_ICONS.direct_answer
  const BlockIcon = blockMeta.icon
  const groundingMeta = GROUNDING_ICONS[block.grounding] || GROUNDING_ICONS.verified_legal_source
  const GroundingIcon = groundingMeta.icon

  return (
    <section className={`res-block res-block-${block.block_type}`} data-block-type={block.block_type}>
      {showTitle && <div className="res-block-head">
        <div className="res-block-type-chip" style={{ color: blockMeta.colorVar }}>
          <BlockIcon size={16} aria-hidden="true" />
          <strong>{block.title}</strong>
        </div>
        <span className={`grounding-pill grounding-${block.grounding}`} title={groundingMeta.label}>
          <GroundingIcon size={12} aria-hidden="true" />
          <span>{groundingMeta.label}</span>
        </span>
      </div>}
      {block.table ? (
        <div className="reply-table-scroll" role="region" aria-label={block.title} tabIndex={0}>
          <table className="reply-table">
            <thead><tr>{block.table.headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
            <tbody>
              {block.table.rows.map(([option, details], index) => (
                <tr key={index}>
                  <th scope="row"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={citationComponents(sources, onSources)}>{option}</ReactMarkdown></th>
                  <td><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={citationComponents(sources, onSources)}>{details}</ReactMarkdown></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : block.block_type === 'document' ? (
        <div className="res-document-box">
          {block.document_title && <div className="res-document-title"><strong>{block.document_title}</strong></div>}
          <pre>{block.content}</pre>
          <button type="button" className="doc-copy-btn" onClick={copyDoc}>
            <FileText size={13} aria-hidden="true" /> {copiedDoc ? 'Draft copied' : 'Copy prepared draft'}
          </button>
        </div>
      ) : useList && block.block_type === 'immediate_actions' ? (
        <ol className="res-list res-list-ordered">
          {block.items.map((item, idx) => (
            <li key={idx}>
              <span className="res-list-num">{idx + 1}</span>
              <div className="res-list-text"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={citationComponents(sources, onSources)}>{item}</ReactMarkdown></div>
            </li>
          ))}
        </ol>
      ) : useList ? (
        <ul className="res-list res-list-bulleted">
          {block.items.map((item, idx) => (
            <li key={idx}>
              <span className="res-list-bullet">•</span>
              <div className="res-list-text"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={citationComponents(sources, onSources)}>{item}</ReactMarkdown></div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="res-block-body">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            skipHtml
            components={citationComponents(sources, onSources)}
          >
            {enhanceListReadability(formatInlineCitations(block.content))}
          </ReactMarkdown>
        </div>
      )}
      {block.block_type === 'human_handoff' && onOpenCase && (
        <button type="button" className="handoff-open-btn" onClick={onOpenCase}>
          <Scale size={14} aria-hidden="true" /> Open Lawyer Escalation Bundle in Your case
        </button>
      )}
    </section>
  )
}

export default function MessageView({
  message,
  onSources,
  onRetry,
  onSpeech,
  onOpenCase,
  onChipClick,
  language = 'en',
  replyDraft = {},
  replySent = false,
  replyBusy = false,
  onReplyDraft,
  onSubmitReply,
}: {
  message: Message
  onSources: (s: Source[], focus?: number) => void
  onRetry?: () => void
  onSpeech?: () => void
  onOpenCase?: () => void
  onChipClick?: (prompt: string) => void
  language?: Language
  replyDraft?: ReplyDraft
  replySent?: boolean
  replyBusy?: boolean
  onReplyDraft?: (draft: ReplyDraft) => void
  onSubmitReply?: (reply: AnyReplySubmission) => void
}) {
  const [copied, setCopied] = useState(false)
  const [thinkingOpen, setThinkingOpen] = useState(false)
  const [sharing, setSharing] = useState(false)
  const shareCopy = SHARE_COPY[language]
  const formElementId = useId()

  async function copy() {
    await navigator.clipboard.writeText(plainCitations(message.content, message.metadata?.sources))
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }

  const isStreaming = message.status === 'streaming'
  const bento = message.role === 'assistant' ? message.metadata?.bento : undefined
  const bentoLayout = bento ? resolveBentoLayout(bento) : undefined
  const hasBentoChrome = Boolean(bento && bentoLayout !== 'simple_reply')
  const thinkingSummary = message.role === 'assistant' ? message.metadata?.thinking_summary?.trim() : ''
  const usedWebSearch = message.role === 'assistant' ? Boolean(message.metadata?.used_web_search) : false
  const hasProcessNote = Boolean(thinkingSummary || usedWebSearch)
  const blocks = message.role === 'assistant' ? message.metadata?.resolution_blocks : undefined
  const safetyItems = message.role === 'assistant' ? message.metadata?.safety_messages : undefined
  const answerText = (safetyItems || []).reduce(
    (text, item) => (item.text ? text.replace(item.text, '') : text),
    message.content,
  ).trim()
  const hasVisibleLead = Boolean(answerText || bento?.headline?.trim() || bento?.summary?.trim())
  const visibleBlocks = blocks?.filter(block => !block.publication_status || block.publication_status === 'approved' || block.publication_status === 'partial')
  const singleParagraph = visibleBlocks?.length === 1 && visibleBlocks[0].block_type === 'direct_answer' &&
    visibleBlocks[0].items?.length <= 1 && message.metadata?.publication_status !== 'partial'
  const needsConfirmation = message.metadata?.events?.some(event => event.status === 'confirmation_required')
  const isBentoPreview = Boolean(bento && isStreaming)
  const form = message.role === 'assistant' && !isBentoPreview ? message.metadata?.question_form : undefined
  const formActions = form ? replyActions(form, replyDraft) : undefined
  const canSubmit = !isStreaming && !replyBusy && !replySent && Boolean(formActions?.count)
  const sources = message.metadata?.sources ?? []
  function submit() {
    if (canSubmit && form && formActions) onSubmitReply?.({form_id:form.id, revision:form.revision, answers:formActions.answers})
  }

  return (
    <article className={`message ${message.role} ${isStreaming ? 'is-streaming' : ''}`} data-bento-message={bentoLayout}>
      <div className="avatar" aria-hidden="true">
        {message.role === 'assistant' ? <NyayLogoMark size={30} /> : <span>You</span>}
      </div>
      <div className="message-body">
        <div className="message-header-row">
          <div className="message-role">{message.role === 'assistant' ? 'Nyay Saathi' : 'You'}</div>
        </div>
        {message.role === 'assistant' ? (
          <div className="assistant-content">
            {hasProcessNote && (
              <div className={`ns-thinking-disclosure ${isStreaming && !hasVisibleLead ? 'is-live' : ''}`}>
                <button
                  type="button"
                  className="ns-thinking-toggle"
                  aria-expanded={thinkingOpen}
                  disabled={!thinkingSummary || isBentoPreview}
                  onClick={() => setThinkingOpen(v => !v)}
                >
                  {usedWebSearch ? (
                    <Globe size={13} aria-hidden="true" />
                  ) : (
                    <Sparkles size={13} aria-hidden="true" />
                  )}
                  <span>
                    {isStreaming && !hasVisibleLead
                      ? (usedWebSearch ? 'Searching the web…' : 'Thinking…')
                      : usedWebSearch && thinkingSummary
                        ? 'Web search and response summary'
                        : usedWebSearch
                          ? 'Web search used'
                          : 'Reasoning'}
                  </span>
                  {thinkingSummary && (
                    <ChevronDown
                      size={13}
                      aria-hidden="true"
                      className={`ns-thinking-chevron ${thinkingOpen ? 'is-open' : ''}`}
                    />
                  )}
                </button>
                {thinkingOpen && thinkingSummary && !isBentoPreview && (
                  <div className="ns-thinking-body">
                    <p>{thinkingSummary}</p>
                  </div>
                )}
              </div>
            )}
            {safetyItems?.map(item => (
              <div className="safety-banner" key={item.content_id} role="alert">
                <Siren size={18} aria-hidden="true" color="var(--danger)" />
                <p>{item.text}</p>
              </div>
            ))}
            {bento ? (
              <BentoReply
                bento={bento}
                sources={sources}
                language={language}
                isStreaming={isStreaming}
                hasActiveForm={Boolean(form && !replySent)}
                onSources={onSources}
                onShare={hasBentoChrome && message.status === 'complete' ? () => setSharing(true) : undefined}
                onChipClick={onChipClick}
              />
            ) : visibleBlocks?.length && !singleParagraph ? (
              <div className="response-blocks">
                {visibleBlocks.map(block => (
                  block.block_type === 'alternatives' && !block.table ? (
                    <details key={block.block_id} className="response-more">
                      <summary>{block.title}</summary>
                      <BlockCard block={block} sources={message.metadata?.sources} onSources={onSources} onOpenCase={onOpenCase} showTitle={false} />
                    </details>
                  ) : (
                    <BlockCard key={block.block_id} block={block} sources={message.metadata?.sources} onSources={onSources} onOpenCase={onOpenCase} />
                  )
                ))}
              </div>
            ) : (answerText || singleParagraph) && message.metadata?.publication_status !== 'awaiting_input' ? (
              <div className="prose-content">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  skipHtml
                  components={citationComponents(message.metadata?.sources, onSources)}
                >
                  {enhanceListReadability(formatInlineCitations(singleParagraph ? visibleBlocks[0].content : answerText))}
                </ReactMarkdown>
                {isStreaming && <span className="streaming-cursor" aria-hidden="true" />}
              </div>
            ) : null}
            {form && !replySent && onReplyDraft && (
              <ReplyQuestions
                id={formElementId}
                form={form}
                heading={bento?.questions_heading}
                draft={replyDraft}
                onChange={onReplyDraft}
                onSubmit={submit}
              />
            )}
          </div>
        ) : (
          <p className="user-message-text">{message.content}</p>
        )}

        {(!bento || (!bento.caveat && !bento.status_badge)) && message.metadata?.publication_status === 'partial' && (
          <p className="muted" role="note">Some parts of this answer still need verification.</p>
        )}
        {needsConfirmation && (
          <div className="confirmation-card" role="note">
            <b>One detail needs review</b>
            <span>Reply with the correct detail in your own words.</span>
          </div>
        )}
        {!!message.metadata?.attachment_ids?.length && (
          <small className="muted">
            {message.metadata.attachment_ids.length} attached document(s) · view in Your case
          </small>
        )}

        {(!isStreaming || form) && (
          <div className={`message-actions ${form && !replySent ? 'has-reply-form' : ''}`}>
            {form && !replySent && (
              <span className="reply-footer-hint">{REPLY_FORM_COPY[form.language].instructions}</span>
            )}
            {(sources.length > 0 || form) && (
              <button type="button" onClick={() => onSources(sources)} disabled={!sources.length}>
                <BookOpen size={15} aria-hidden="true" />
                <span>{shareCopy.sources}{sources.length ? ` · ${sources.length}` : ''}</span>
              </button>
            )}
            {formActions && (replySent ? (
              <span className="reply-sent"><Check size={15} aria-hidden="true" /> {formActions.sent}</span>
            ) : onSubmitReply && (
              <button type="submit" form={formElementId} className="reply-send" disabled={!canSubmit}>
                <Send size={15} aria-hidden="true" />
                <span>{formActions.label}</span>
              </button>
            ))}
            {message.role === 'assistant' && message.status === 'complete' && !hasBentoChrome && (
              <button type="button" onClick={() => setSharing(true)}>
                <Share2 size={15} aria-hidden="true" />
                <span>{shareCopy.title}</span>
              </button>
            )}
            {message.role === 'user' && (
              <button type="button" onClick={copy}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            )}
            {onSpeech && message.role === 'assistant' && !isStreaming && hasVisibleLead && (
              <button type="button" onClick={onSpeech}>
                <Volume2 size={15} />
                <span>Listen</span>
              </button>
            )}
            {message.status === 'failed' && onRetry && (
              <button type="button" onClick={onRetry}>
                <RotateCcw size={15} />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}
        {sharing && (
          <Suspense fallback={null}>
            <ShareAnswer message={message} language={language} onClose={() => setSharing(false)} />
          </Suspense>
        )}
      </div>
    </article>
  )
}
