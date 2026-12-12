import { lazy, Suspense, type ComponentType } from 'react'
import type { MarkdownProps } from './MarkdownRenderer'

// The markdown parser is about a fifth of the app's JavaScript. It loads in parallel with the
// first screen instead of inside it; until it arrives, answers show as plain text.
let loaded: ComponentType<MarkdownProps> | undefined
let pending: Promise<{ default: ComponentType<MarkdownProps> }> | undefined
export function preloadMarkdown() {
  pending ||= import('./MarkdownRenderer').then(module => {
    loaded = module.default
    return module
  }, error => {
    pending = undefined
    throw error
  })
  return pending
}
void preloadMarkdown().catch(() => {})

const LazyRenderer = lazy(preloadMarkdown)

export default function Markdown(props: MarkdownProps) {
  // Once the chunk is here, render it directly so later answers never flash plain text.
  if (loaded) {
    const Renderer = loaded
    return <Renderer {...props} />
  }
  return (
    <Suspense fallback={<span className="markdown-pending">{props.children}</span>}>
      <LazyRenderer {...props} />
    </Suspense>
  )
}
