import {
  BookOpen,
  CheckCircle2,
  FileSearch,
  Scale,
  Timer,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Language, StreamEvent } from '../types'

export type PublicProgressStageId = 'understanding' | 'researching' | 'verifying' | 'preparing'

export interface AgentFlowWidgetProps {
  isStreaming: boolean
  events: StreamEvent[]
  activeStage?: string
  language?: Language
  onOpenWorkflow?: () => void
}

interface StageDefinition {
  id: PublicProgressStageId
  label: Record<Language, string>
  messages: Record<Language, readonly string[]>
  icon: typeof Scale
  color: string
  progressPct: number
}

const PUBLIC_STAGES: StageDefinition[] = [
  {
    id: 'understanding',
    label: {
      en: 'Reading details',
      hi: 'बात समझ रहे हैं',
      hinglish: 'Details samajh rahe hain',
    },
    messages: {
      en: [
        'Reading your situation carefully and noting key facts…',
        'Checking your timeline, location & what matters most…',
      ],
      hi: [
        'आपकी स्थिति और ज़रूरी बातें ध्यान से समझ रहे हैं…',
        'समय-सीमा, राज्य और मुख्य तथ्यों को देख रहे हैं…',
      ],
      hinglish: [
        'Aapki situation aur zaroori facts dhyaan se padh rahe hain…',
        'Timeline, state aur key details note kar rahe hain…',
      ],
    },
    icon: FileSearch,
    color: '#0284c7',
    progressPct: 28,
  },
  {
    id: 'researching',
    label: {
      en: 'Checking laws',
      hi: 'कानून देख रहे हैं',
      hinglish: 'Laws check ho rahe hain',
    },
    messages: {
      en: [
        'Opening relevant Indian Acts, rules & official portals…',
        'Looking up your legal rights & practical remedies…',
        'Checking official complaint routes & free legal aid…',
      ],
      hi: [
        'संबंधित भारतीय कानून, नियम और आधिकारिक पोर्टल देख रहे हैं…',
        'आपके कानूनी अधिकार और व्यावहारिक उपाय खोज रहे हैं…',
        'आधिकारिक शिकायत प्रक्रिया और मुफ्त कानूनी सहायता देख रहे हैं…',
      ],
      hinglish: [
        'Applicable Indian Acts, rules aur official portals dekh rahe hain…',
        'Aapke legal rights aur practical remedies dhoondh rahe hain…',
        'Official complaint process aur free legal aid check kar rahe hain…',
      ],
    },
    icon: BookOpen,
    color: '#d97706',
    progressPct: 58,
  },
  {
    id: 'verifying',
    label: {
      en: 'Verifying rules',
      hi: 'पुष्टि कर रहे हैं',
      hinglish: 'Citations verify ho rahe hain',
    },
    messages: {
      en: [
        'Double-checking sections, deadlines & safety helplines…',
        'Making sure every step is accurate and clearly grounded…',
      ],
      hi: [
        'धाराओं, समय-सीमा और हेल्पलाइन नंबरों की पुष्टि कर रहे हैं…',
        'यह सुनिश्चित कर रहे हैं कि हर जानकारी सटीक और भरोसेमंद हो…',
      ],
      hinglish: [
        'Sections, deadlines aur safety helplines double-check kar rahe hain…',
        'Ensure kar rahe hain ki har guidance accurate aur clear ho…',
      ],
    },
    icon: Scale,
    color: '#7c3aed',
    progressPct: 82,
  },
  {
    id: 'preparing',
    label: {
      en: 'Drafting steps',
      hi: 'मार्गदर्शन तैयार',
      hinglish: 'Action plan ban raha hai',
    },
    messages: {
      en: [
        'Putting together your clear, step-by-step action plan…',
        'Organizing checklists & next steps in plain language…',
      ],
      hi: [
        'आपके लिए सरल, स्पष्ट और उपयोगी कदम तैयार कर रहे हैं…',
        'दस्तावेज़ों की सूची और अगले कदम सजा रहे हैं…',
      ],
      hinglish: [
        'Aapke liye clear, step-by-step action plan bana rahe hain…',
        'Document checklist aur next steps simple language mein likh rahe hain…',
      ],
    },
    icon: CheckCircle2,
    color: '#16a34a',
    progressPct: 96,
  },
]

const HEADER_TITLE: Record<Language, string> = {
  en: 'Guiding you',
  hi: 'न्याय साथी',
  hinglish: 'Guiding you',
}

export function mapToPublicStage(rawStage?: string): PublicProgressStageId {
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

export function getEngagingProgressCopy(
  rawStage: string | undefined,
  elapsedSeconds: number,
  language: Language = 'en',
): { stageId: PublicProgressStageId; label: string; message: string; stepNumber: number } {
  const serverStage = mapToPublicStage(rawStage)
  const serverIdx = PUBLIC_STAGES.findIndex(s => s.id === serverStage)
  // Smoothly advance the citizen-facing phase if a single step takes several seconds,
  // while never overshooting 'preparing' before completion.
  const pacedIdx =
    elapsedSeconds >= 11 ? 3 :
    elapsedSeconds >= 6 ? 2 :
    elapsedSeconds >= 2 ? 1 : 0
  const effectiveIdx = Math.max(serverIdx >= 0 ? serverIdx : 0, pacedIdx)
  const stage = PUBLIC_STAGES[Math.min(effectiveIdx, PUBLIC_STAGES.length - 1)]
  const pool = stage.messages[language] || stage.messages.en
  const messageIdx = Math.floor(elapsedSeconds / 3) % pool.length
  return {
    stageId: stage.id,
    label: stage.label[language] || stage.label.en,
    message: pool[messageIdx],
    stepNumber: effectiveIdx + 1,
  }
}

export default function AgentFlowWidget({
  isStreaming,
  events,
  language = 'en',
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

  const lastRawStage = useMemo(() => {
    if (!events.length) return 'understanding'
    return events[events.length - 1].stage
  }, [events])

  const copy = useMemo(
    () => getEngagingProgressCopy(lastRawStage, elapsed, language),
    [lastRawStage, elapsed, language],
  )
  const activeStage = PUBLIC_STAGES[copy.stepNumber - 1] || PUBLIC_STAGES[0]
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
          <span className="flowing-title">{HEADER_TITLE[language] || HEADER_TITLE.en}</span>
        </div>
        <div className="flowing-meta">
          {isStreaming && (
            <span className="flowing-timer-pill" title="Elapsed time">
              <Timer size={11} aria-hidden="true" />
              {elapsed}s
            </span>
          )}
          <span className="flowing-step-pill">
            {copy.stepNumber}/{PUBLIC_STAGES.length}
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
            <span className="flowing-stage-name">{copy.label}</span>
          </div>
          <p className="flowing-detail-text">{copy.message}</p>
        </div>
      </div>

      <div className="flowing-progress-track" aria-hidden="true">
        <div
          className="flowing-progress-bar"
          style={{ width: `${activeStage.progressPct}%`, background: activeStage.color }}
        />
      </div>
    </div>
  )
}
