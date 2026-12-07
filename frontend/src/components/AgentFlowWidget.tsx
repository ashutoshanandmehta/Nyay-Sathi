import {
  CheckCircle2,
  FileSearch,
  Scale,
  Search,
  Timer,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { StreamEvent } from '../types'

export type PublicProgressStageId = 'understanding' | 'researching' | 'verifying' | 'preparing'

export interface AgentFlowWidgetProps {
  isStreaming: boolean
  events: StreamEvent[]
  activeStage?: string
  onOpenWorkflow?: () => void
}

interface StageDefinition {
  id: PublicProgressStageId
  label: string
  sublabel: string
  icon: typeof Search
  color: string
}

const PUBLIC_STAGES: StageDefinition[] = [
  {
    id: 'understanding',
    label: 'Understanding your question',
    sublabel: 'Reviewing your facts and timeline',
    icon: FileSearch,
    color: '#0284c7',
  },
  {
    id: 'researching',
    label: 'Checking Indian laws',
    sublabel: 'Looking up relevant statutes, procedures & helplines',
    icon: Search,
    color: '#d97706',
  },
  {
    id: 'verifying',
    label: 'Verifying citations',
    sublabel: 'Checking legal accuracy, dates & limitations',
    icon: Scale,
    color: '#7c3aed',
  },
  {
    id: 'preparing',
    label: 'Preparing your guidance',
    sublabel: 'Organizing clear next steps',
    icon: CheckCircle2,
    color: '#16a34a',
  },
]

function mapToPublicStage(rawStage?: string): PublicProgressStageId {
  const s = (rawStage || '').toLowerCase()
  if (s === 'understanding' || s === 'saving' || s === 'routing' || s === 'context' || s === 'intake' || s === 'triage' || s === 'checks') {
    return 'understanding'
  }
  if (s === 'researching' || s === 'research' || s === 'web_research' || s === 'web_search' || s === 'web_fetch' || s === 'primary' || s === 'reasoning' || s === 'generate' || s === 'waiting_for_model' || s === 'fast' || s === 'respond' || s === 'plan_resolution') {
    return 'researching'
  }
  if (s === 'verifying' || s === 'review' || s === 'assess_information' || s === 'applicability' || s === 'repair' || s === 'revision' || s === 'revise') {
    return 'verifying'
  }
  if (s === 'preparing' || s === 'publishing' || s === 'verify' || s === 'complete' || s === 'result' || s === 'compose' || s === 'structuring') {
    return 'preparing'
  }
  return 'researching'
}

export default function AgentFlowWidget({
  isStreaming,
  events,
}: AgentFlowWidgetProps) {
  const [visible, setVisible] = useState(isStreaming)
  const [elapsed, setElapsed] = useState(0)
  const startTimeRef = useRef<number | null>(null)

  useEffect(() => {
    if (isStreaming) {
      setVisible(true)
      startTimeRef.current = Date.now()
      setElapsed(0)
      const timer = setInterval(() => {
        if (startTimeRef.current) {
          setElapsed(Math.max(0, Math.floor((Date.now() - startTimeRef.current) / 1000)))
        }
      }, 500)
      return () => clearInterval(timer)
    } else {
      startTimeRef.current = null
      const timer = setTimeout(() => {
        setVisible(false)
      }, 1200)
      return () => clearTimeout(timer)
    }
  }, [isStreaming])

  const activeStageId = useMemo<PublicProgressStageId>(() => {
    if (!events.length) return 'understanding'
    const last = events[events.length - 1]
    return mapToPublicStage(last.stage)
  }, [events])

  const stageIndex = PUBLIC_STAGES.findIndex(s => s.id === activeStageId)
  const activeStage = PUBLIC_STAGES[stageIndex >= 0 ? stageIndex : 0]
  const Icon = activeStage.icon

  if (!visible) return null

  return (
    <div
      className="flowing-widget"
      role="status"
      aria-label="Legal research progress"
    >
      <div className="flowing-header">
        <div className="flowing-brand">
          <span className="flowing-pulse-dot" />
          <span className="flowing-title">Research progress</span>
        </div>
        <div className="flowing-meta">
          {isStreaming && (
            <span className="flowing-timer-pill" title="Elapsed time">
              <Timer size={11} aria-hidden="true" />
              {elapsed}s
            </span>
          )}
          <span className="flowing-step-pill">
            Step {stageIndex + 1} of {PUBLIC_STAGES.length}
          </span>
        </div>
      </div>

      <div className="flowing-card" key={activeStage.id}>
        <div
          className="flowing-icon-wrap"
          style={{
            borderColor: activeStage.color,
            color: activeStage.color,
          }}
        >
          <Icon size={16} className="flowing-icon-breathing" />
        </div>

        <div className="flowing-info">
          <div className="flowing-stage-name-row">
            <span className="flowing-stage-name">{activeStage.label}</span>
            <span
              className="flowing-status-badge"
              style={{
                background: `${activeStage.color}25`,
                color: activeStage.color,
                borderColor: `${activeStage.color}45`,
              }}
            >
              {activeStage.id === 'preparing' ? 'Finalizing' : 'In progress'}
            </span>
          </div>
          <p className="flowing-detail-text">{activeStage.sublabel}</p>
        </div>
      </div>
    </div>
  )
}
