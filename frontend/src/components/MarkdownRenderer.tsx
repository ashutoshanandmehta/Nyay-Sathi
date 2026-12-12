import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

export interface MarkdownProps {
  children: string
  components?: Components
}

const plugins = [remarkGfm]

export default function MarkdownRenderer({ children, components }: MarkdownProps) {
  return <ReactMarkdown remarkPlugins={plugins} skipHtml components={components}>{children}</ReactMarkdown>
}
