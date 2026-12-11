import type { Language, Message, Source } from './types'

export const SHARE_COPY = {
  en: {
    title: 'Share answer', summary: 'Summary', full: 'Full answer', sources: 'Sources', close: 'Close',
    include: 'Include answer text and any case details it contains',
    private: 'The summary contains public sources and their limitations. You can include the answer in Full answer.',
    empty: 'Choose Full answer to add the answer text to your preview.',
    fullEmpty: 'Select the checkbox to add the full answer to this preview.',
    partial: 'Some parts of this answer still need verification.',
    clipboard: 'Copy preview', copied: 'Copied', share: 'Share preview', select: 'Select and copy the preview text.',
  },
  hi: {
    title: 'जवाब साझा करें', summary: 'सारांश', full: 'पूरा जवाब', sources: 'स्रोत', close: 'बंद करें',
    include: 'जवाब और उसमें शामिल मामले की जानकारी जोड़ें',
    private: 'सारांश में सार्वजनिक स्रोत और उनकी सीमाएँ हैं। पूरा जवाब चुनकर जवाब जोड़ सकते हैं।',
    empty: 'पूर्वावलोकन में जवाब जोड़ने के लिए पूरा जवाब चुनें।',
    fullEmpty: 'पूर्वावलोकन में पूरा जवाब जोड़ने के लिए ऊपर का विकल्प चुनें।',
    partial: 'इस जवाब के कुछ हिस्सों की पुष्टि बाकी है।',
    clipboard: 'पूर्वावलोकन कॉपी करें', copied: 'कॉपी हो गया', share: 'पूर्वावलोकन साझा करें', select: 'पूर्वावलोकन का टेक्स्ट चुनकर कॉपी करें।',
  },
  hinglish: {
    title: 'Jawab share karein', summary: 'Summary', full: 'Poora jawab', sources: 'Sources', close: 'Band karein',
    include: 'Jawab aur usmein maujood case ki details jodein',
    private: 'Summary mein public sources aur unki limitations hain. Poora jawab chun kar jawab jod sakte hain.',
    empty: 'Preview mein jawab jodne ke liye Poora jawab chunein.',
    fullEmpty: 'Preview mein poora jawab jodne ke liye checkbox select karein.',
    partial: 'Is jawab ke kuch hisson ki verification baaki hai.',
    clipboard: 'Preview copy karein', copied: 'Copy ho gaya', share: 'Preview share karein', select: 'Preview text select karke copy karein.',
  },
}

function cleanText(value: string) {
  return value.replace(/\[([^\]\n]+)\]\([^\n)]+\)/g, (_, label: string) => /^\d+$/.test(label) ? `[${label}]` : label)
}

function sourceLine(source: Source, publicOnly: boolean) {
  if (/private|attachment/i.test(source.origin ?? '') || /private|attachment/i.test(source.source_type ?? '')) return null
  if (publicOnly && !['official_pack','certified_proposition'].includes(source.origin ?? '') &&
      !['indian_official','foreign_official'].includes(source.source_type ?? '')) return null
  try {
    const url = new URL(source.canonical_url)
    if (url.protocol !== 'https:' || url.username || url.password ||
        [...url.searchParams.keys()].some(key => /token|secret|signature|password/i.test(key))) return null
    return [`[${source.citation_number}] ${source.title}`, source.locator, url.href, source.limitations].filter(Boolean).join(' · ')
  } catch {
    return null
  }
}

export function buildShareText(message: Message, mode: 'summary' | 'full', includeCaseText: boolean, language: Language): string {
  if (message.role !== 'assistant' || message.status !== 'complete') return ''
  const labels = SHARE_COPY[language]
  const metadata = message.metadata ?? {}
  if (mode === 'full' && !metadata.public_share && !includeCaseText) return ''
  const includeAnswer = metadata.public_share || mode === 'full' && includeCaseText
  const sources = (metadata.sources ?? []).filter(source => source.citation_number)
    .map(source => sourceLine(source, mode === 'summary')).filter(Boolean)
  const body = []
  if (includeAnswer) {
    const safety = (metadata.safety_messages ?? []).map(item => item.text)
    const blocks = metadata.resolution_blocks
    const guidance = blocks?.length
      ? blocks.filter(block => !block.publication_status || ['approved','partial'].includes(block.publication_status))
        .map(block => block.table
          ? block.table.rows.map(([option, details]) => `${option}\n${details}`).join('\n\n')
          : block.content)
      : [message.content]
    const privateAnswer = [...new Set([...safety, ...guidance].filter(Boolean))].join('\n\n')
    if (privateAnswer) body.push(cleanText(privateAnswer))
  }
  if (metadata.publication_status === 'partial' && (includeAnswer || sources.length)) body.push(labels.partial)
  if (sources.length) body.push([labels.sources, ...sources].join('\n'))
  return body.length ? ['Nyay Saathi', ...body].join('\n\n') : ''
}
