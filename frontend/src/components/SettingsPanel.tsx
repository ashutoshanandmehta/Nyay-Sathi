import { BookOpenText, GitBranch, KeyRound, Terminal } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { AgentWorkflow, DevspaceSaveResult, KnowledgeBase } from '../types'
import UserKeyCard from './UserKeyCard'
import { AgentWorkflowPanel, KnowledgeBasePanel } from './Drawer'

// Statically excluded from production bundles (import.meta.env.DEV === false in vite build)
const DevSpacePanel = import.meta.env.DEV ? lazy(() => import('./DevSpacePanel')) : null

export type SettingsTab = 'key' | 'knowledge' | 'workflow' | 'devspace'

export interface SettingsPanelProps {
  initialTab?: SettingsTab
  knowledge: KnowledgeBase | null
  workflow: AgentWorkflow | null
  devspaceEnabled: boolean
  onLoadKnowledge: () => Promise<void>
  onLoadWorkflow: () => Promise<void>
  onDevspaceSaved: (result: DevspaceSaveResult) => void
  onTabChange?: (tab: SettingsTab) => void
  onKeyChange?: (configured: boolean) => void
}

export default function SettingsPanel({
  initialTab = 'key',
  knowledge,
  workflow,
  devspaceEnabled,
  onLoadKnowledge,
  onLoadWorkflow,
  onDevspaceSaved,
  onTabChange,
  onKeyChange,
}: SettingsPanelProps) {
  const canUseDevspace = Boolean(import.meta.env.DEV && devspaceEnabled && DevSpacePanel)
  const resolveTab = (tab: SettingsTab): SettingsTab =>
    !canUseDevspace && tab === 'devspace' ? 'key' : tab

  const [activeTab, setActiveTab] = useState<SettingsTab>(() => resolveTab(initialTab))

  useEffect(() => {
    setActiveTab(resolveTab(initialTab))
  }, [initialTab, canUseDevspace])

  const selectTab = (tab: SettingsTab) => {
    const next = resolveTab(tab)
    setActiveTab(next)
    onTabChange?.(next)
  }

  useEffect(() => {
    if (activeTab === 'knowledge' && !knowledge) {
      void onLoadKnowledge()
    } else if (activeTab === 'workflow' && !workflow) {
      void onLoadWorkflow()
    }
  }, [activeTab, knowledge, workflow, onLoadKnowledge, onLoadWorkflow])

  return (
    <div className="settings-panel">
      <div className="settings-tab-bar" role="tablist" aria-label="Settings navigation">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'key'}
          className={`settings-tab-btn ${activeTab === 'key' ? 'active' : ''}`}
          onClick={() => selectTab('key')}
        >
          <KeyRound size={15} />
          <span>Your key</span>
        </button>
        {canUseDevspace && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'devspace'}
            className={`settings-tab-btn ${activeTab === 'devspace' ? 'active' : ''}`}
            onClick={() => selectTab('devspace')}
          >
            <Terminal size={15} />
            <span>DevSpace</span>
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'workflow'}
          className={`settings-tab-btn ${activeTab === 'workflow' ? 'active' : ''}`}
          onClick={() => selectTab('workflow')}
        >
          <GitBranch size={15} />
          <span>How It Works</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'knowledge'}
          className={`settings-tab-btn ${activeTab === 'knowledge' ? 'active' : ''}`}
          onClick={() => selectTab('knowledge')}
        >
          <BookOpenText size={15} />
          <span>Legal Library</span>
        </button>
      </div>

      <div className="settings-tab-body" key={activeTab}>
        {activeTab === 'key' && <UserKeyCard onChange={onKeyChange} />}

        {activeTab === 'devspace' && canUseDevspace && DevSpacePanel && (
          <Suspense fallback={<div className="panel-content"><p>Loading local settings…</p></div>}>
            <DevSpacePanel onSaved={onDevspaceSaved} />
          </Suspense>
        )}

        {activeTab === 'workflow' && <AgentWorkflowPanel data={workflow} />}

        {activeTab === 'knowledge' && (
          knowledge ? (
            <KnowledgeBasePanel data={knowledge} />
          ) : (
            <div className="panel-content">
              <p>Loading legal resource library…</p>
            </div>
          )
        )}
      </div>
    </div>
  )
}
