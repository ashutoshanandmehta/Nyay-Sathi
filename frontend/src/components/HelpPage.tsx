import { ChevronDown, CircleHelp, Clipboard, Mail, MessageSquareWarning } from 'lucide-react'
import { useState } from 'react'
import { ACCOUNT_HELP_COPY } from '../account-help-copy'
import type { Language } from '../types'
import { PageLanguage } from './UtilityPage'

const SUPPORT_EMAIL = 'nyaysathi.ai@gmail.com'

export default function HelpPage({ language, onLanguageChange }: {
  language: Language
  onLanguageChange: (value: Language) => void
}) {
  const copy = ACCOUNT_HELP_COPY[language]
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')

  async function copyTemplate() {
    try {
      await navigator.clipboard.writeText(copy.reportTemplate)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('error')
    }
  }

  return (
    <div className="utility-help-grid">
      <section className="utility-card utility-faq" aria-labelledby="help-questions-heading">
        <span className="utility-icon"><CircleHelp size={20} aria-hidden="true" /></span>
        <h2 id="help-questions-heading">{copy.questions}</h2>
        {copy.faq.map(({ title, answer }, index) => (
          <details key={index}>
            <summary>{title}<ChevronDown size={17} aria-hidden="true" /></summary>
            <p>{answer}</p>
          </details>
        ))}
      </section>
      <div className="utility-help-aside">
        <section className="utility-card" aria-label={copy.language}>
          <PageLanguage id="help-language" language={language} onLanguageChange={newLanguage => {
            setCopyStatus('idle')
            onLanguageChange(newLanguage)
          }} />
        </section>
        <section className="utility-card utility-report" aria-labelledby="help-report-heading">
          <span className="utility-icon"><MessageSquareWarning size={20} aria-hidden="true" /></span>
          <h2 id="help-report-heading">{copy.report}</h2>
          <p>{copy.reportIntro}</p>
          <textarea readOnly rows={5} aria-label={copy.copyReport} value={copy.reportTemplate} />
          <div className="utility-actions">
            <a className="utility-button" href={'mailto:' + SUPPORT_EMAIL + '?subject=' + encodeURIComponent(copy.emailSubject) + '&body=' + encodeURIComponent(copy.reportTemplate)}>
              <Mail size={16} aria-hidden="true" /> {copy.emailSupport}
            </a>
            <button className="utility-button" type="button" onClick={copyTemplate}>
              <Clipboard size={16} aria-hidden="true" /> {copy.copyReport}
            </button>
          </div>
          {copyStatus === 'copied' && <p className="utility-notice" role="status">{copy.copied}</p>}
          {copyStatus === 'error' && <p className="utility-error" role="alert">{copy.copyError}</p>}
          <p className="utility-report-note">{copy.reportSteps}</p>
        </section>
      </div>
    </div>
  )
}
