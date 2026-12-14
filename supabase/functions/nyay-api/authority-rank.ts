// Within a category the database orders by id, so the child helpline came before the 181 Women
// Helpline for a dowry case. The authority whose name and services share most words with the topic
// comes first; ties keep the database order.
export function rankAuthoritiesByTopic<T extends Record<string, unknown>>(rows: T[], topic: string): T[] {
  const words = new Set((topic.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []))
  const score = (row: T) => {
    const text = [row.name, ...(Array.isArray(row.services) ? row.services : [])].join(' ').toLowerCase()
    return (text.match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((word, index, all) => words.has(word) && all.indexOf(word) === index).length
  }
  return rows.map((row, index) => ({row, index, score: score(row)}))
    .sort((a, b) => b.score - a.score || a.index - b.index).map(item => item.row)
}
