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
  Siren,
  Sparkles,
  Volume2,
} from 'lucide-react'
import { useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Message, Source } from '../types'
import { NyayLogoMark } from './NyayArt'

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
  if (!text) return ''
  return text.replace(
    /(?<!\])\s*\((?!\s*#cite-)([^)\n]{3,100}?)\)\s*(?=\[\d+\]\(#cite-\d+\))/g,
    ' ',
  )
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

export default function MessageView({
  message,
  onSources,
  onRetry,
  onSpeech,
  onOpenCase,
}: {
  message: Message
  onSources: (s: Source[], focus?: number) => void
  onRetry?: () => void
  onSpeech?: () => void
  onOpenCase?: () => void
}) {
  const [copied, setCopied] = useState(false)
  const [copiedDoc, setCopiedDoc] = useState(false)
  const [thinkingOpen, setThinkingOpen] = useState(false)

  async function copy() {
    await navigator.clipboard.writeText(plainCitations(message.content, message.metadata?.sources))
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }

  const isStreaming = message.status === 'streaming'
  const thinkingSummary = message.role === 'assistant' ? message.metadata?.thinking_summary?.trim() : ''
  const usedWebSearch = message.role === 'assistant' ? Boolean(message.metadata?.used_web_search) : false
  const hasProcessNote = Boolean(thinkingSummary || usedWebSearch)
  const blocks = message.role === 'assistant' ? message.metadata?.resolution_blocks : undefined
  const safetyItems = message.role === 'assistant' ? message.metadata?.safety_messages : undefined
  const answerText = (safetyItems || []).reduce(
    (text, item) => (item.text ? text.replace(item.text, '') : text),
    message.content,
  ).trim()
  const docBlock = blocks?.find(b => b.block_type === 'document')

  async function copyDoc(content: string) {
    await navigator.clipboard.writeText(content)
    setCopiedDoc(true)
    setTimeout(() => setCopiedDoc(false), 1200)
  }

  return (
    <article className={`message ${message.role} ${isStreaming ? 'is-streaming' : ''}`}>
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
              <div className={`ns-thinking-disclosure ${isStreaming && !answerText ? 'is-live' : ''}`}>
                <button
                  type="button"
                  className="ns-thinking-toggle"
                  aria-expanded={thinkingOpen}
                  disabled={!thinkingSummary}
                  onClick={() => setThinkingOpen(v => !v)}
                >
                  {usedWebSearch ? (
                    <Globe size={13} aria-hidden="true" />
                  ) : (
                    <Sparkles size={13} aria-hidden="true" />
                  )}
                  <span>
                    {isStreaming && !answerText
                      ? (usedWebSearch ? 'Searching live official web sources…' : 'Thinking…')
                      : usedWebSearch && thinkingSummary
                        ? 'Reasoned & checked live web sources'
                        : usedWebSearch
                          ? 'Checked live web sources'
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
                {thinkingOpen && thinkingSummary && (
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
            <div className="prose-content">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                skipHtml
                components={citationComponents(message.metadata?.sources, onSources)}
              >
                {enhanceListReadability(formatInlineCitations(answerText))}
              </ReactMarkdown>
              {isStreaming && <span className="streaming-cursor" aria-hidden="true" />}
              {docBlock && (
                <div className="res-document-box">
                  {docBlock.document_title && (
                    <div className="res-document-title">
                      <strong>{docBlock.document_title}</strong>
                    </div>
                  )}
                  <pre>{docBlock.content}</pre>
                  <button type="button" className="doc-copy-btn" onClick={() => copyDoc(docBlock.content)}>
                    <FileText size={14} /> {copiedDoc ? 'Draft copied' : 'Copy prepared draft'}
                  </button>
                </div>
              )}
              {blocks?.some(b => b.block_type === 'human_handoff') && onOpenCase && (
                <button type="button" className="handoff-open-btn" onClick={onOpenCase}>
                  <Scale size={15} aria-hidden="true" /> Open Lawyer Escalation Bundle in Your case
                </button>
              )}
            </div>
          </div>
        ) : (
          <p className="user-message-text">{message.content}</p>
        )}

        {!!message.metadata?.attachment_ids?.length && (
          <small className="muted">
            {message.metadata.attachment_ids.length} attached document(s) · view in Your case
          </small>
        )}

        {!isStreaming && (
          <div className="message-actions">
            <button type="button" onClick={copy}>
              {copied ? <Check size={15} /> : <Copy size={15} />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            {message.metadata?.sources?.length ? (
              <button type="button" onClick={() => onSources(message.metadata.sources!)}>
                <BookOpen size={15} aria-hidden="true" />
                <span>Sources · {message.metadata.sources.length}</span>
              </button>
            ) : null}
            {onSpeech && message.role === 'assistant' && (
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
      </div>
    </article>
  )
}
