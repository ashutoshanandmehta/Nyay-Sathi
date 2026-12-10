import { ArrowLeft, Briefcase, CircleHelp, UserRound } from 'lucide-react'
import { useEffect, useRef, type MouseEventHandler, type ReactNode } from 'react'
import { ACCOUNT_HELP_COPY } from '../account-help-copy'
import { CASES_COPY } from '../cases-copy'
import { LANGUAGE_TAG } from '../language'
import type { Language } from '../types'
import { NyayLogoMark } from './NyayArt'
import './utility-pages.css'

export type UtilityPageName = 'account' | 'help' | 'cases'
export type UtilityLinkHandler = MouseEventHandler<HTMLAnchorElement>

export function PageLanguage({
  language, onLanguageChange, id, withDescription = false,
}: {
  language: Language
  onLanguageChange: (value: Language) => void
  id: string
  withDescription?: boolean
}) {
  const copy = ACCOUNT_HELP_COPY[language]
  return (
    <div className="utility-language">
      <label htmlFor={id}>{copy.language}</label>
      <select
        id={id}
        value={language}
        onChange={event => onLanguageChange(event.target.value as Language)}
        aria-describedby={withDescription ? id + '-description' : undefined}
      >
        <option value="hinglish" lang="en">Hinglish</option>
        <option value="hi" lang="hi">हिन्दी</option>
        <option value="en" lang="en">English</option>
      </select>
      {withDescription && <p id={id + '-description'}>{copy.languageHelp}</p>}
    </div>
  )
}

export default function UtilityPage({
  page, language, chatHref, signedOut, standaloneCases, onNavigate, children,
}: {
  page: UtilityPageName
  language: Language
  chatHref: string
  signedOut: boolean
  standaloneCases: boolean
  onNavigate: UtilityLinkHandler
  children: ReactNode
}) {
  const copy = ACCOUNT_HELP_COPY[language]
  const casesCopy = CASES_COPY[language]
  const casesTitle = standaloneCases ? casesCopy.title : casesCopy.legacyTitle
  const title = page === 'cases' ? casesTitle : copy[page]
  const intro = page === 'cases' ? (standaloneCases ? casesCopy.intro : casesCopy.legacyIntro)
    : page === 'account' ? copy.accountIntro : copy.helpIntro
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => { heading.current?.focus() }, [page])
  useEffect(() => {
    const previous = document.title
    document.title = title + ' · Nyay Saathi'
    return () => { document.title = previous }
  }, [title])

  return (
    <div className="utility-page" lang={LANGUAGE_TAG[language]}>
      <header className="utility-header">
        <div className="utility-header-inner">
          <a className="utility-brand" href={chatHref} onClick={onNavigate}>
            <NyayLogoMark size={27} />
            <span>{language === 'hi' ? 'न्याय साथी' : 'Nyay Saathi'}</span>
          </a>
          <nav className="utility-nav" aria-label={copy.navigation}>
            <a href="/cases" onClick={onNavigate} aria-current={page === 'cases' ? 'page' : undefined}>
              <Briefcase size={17} aria-hidden="true" /> {casesTitle}
            </a>
            <a href="/account" onClick={onNavigate} aria-current={page === 'account' ? 'page' : undefined}>
              <UserRound size={17} aria-hidden="true" /> {copy.account}
            </a>
            <a href="/help" onClick={onNavigate} aria-current={page === 'help' ? 'page' : undefined}>
              <CircleHelp size={17} aria-hidden="true" /> {copy.help}
            </a>
          </nav>
        </div>
      </header>
      <main className="utility-main">
        <a className="utility-back" href={chatHref} onClick={onNavigate}>
          <ArrowLeft size={17} aria-hidden="true" /> {signedOut ? copy.signIn : copy.backToChat}
        </a>
        <div className="utility-heading">
          <h1 ref={heading} tabIndex={-1}>{title}</h1>
          <p>{intro}</p>
        </div>
        {children}
      </main>
    </div>
  )
}
