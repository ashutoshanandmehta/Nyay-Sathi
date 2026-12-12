// Nyay Agent v3 — True O(N) Cursor-Incremental Pushdown Automaton (PDA) Streaming JSON Parser
// Designed for Supabase Edge Runtime Free Tier (<10ms total CPU across 4 KB token streams).

import type { BentoReply } from './bento-contract.ts'

// PDA stack frame states (stored in Uint8Array — 1 byte per nesting level):
const OBJ_EXPECT_KEY_OR_END = 0 // Inside `{ ... }`, right after `{` or `,`
const OBJ_AFTER_KEY = 1         // Inside `{ ... }`, right after key string `"key"` closed, before `:`
const OBJ_EXPECT_VALUE = 2      // Inside `{ ... }`, right after `:`, before value token starts
const OBJ_IN_PRIMITIVE = 3      // Inside `{ ... }`, scanning unquoted literal (`true`, `false`, `null`, number)
const OBJ_AFTER_VALUE = 4       // Inside `{ ... }`, value completed, expecting `,` or `}`
const ARR = 5                   // Inside `[ ... ]`

const COMPLETE_PRIMITIVE_RE = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/

function countTrailingBackslashes(str: string, endExclusive: number): number {
  let count = 0
  for (let i = endExclusive - 1; i >= 0 && str.charCodeAt(i) === 92; i--) {
    count++
  }
  return count
}

function stripDanglingComma(prefix: string): string {
  const trimmed = prefix.trimEnd()
  return trimmed.endsWith(',') ? trimmed.slice(0, -1) : trimmed
}

export class StreamingBentoParser {
  chunks: string[] = []
  inString = false
  escape = false
  stack = new Uint8Array(64)
  depth = 0
  lastEmitMs = 0

  private totalLength = 0
  private started = false
  private stringStart = -1
  private capturingKey = false
  private currentKey = ''
  private keyAtDepth: string[] = []
  private latestSnapshot: Partial<BentoReply> | null = null

  /**
   * Advance the lexical PDA over ONLY `delta` in strict O(|delta|) time,
   * materializing a repaired partial `BentoReply` snapshot ONLY when:
   *  - a structural delimiter (`}` or `]`) closes,
   *  - `forceEmit` is `true`, or
   *  - `nowMs - lastEmitMs >= 75` (coalescing gate ~13 fps).
   */
  push(delta: string, nowMs = Date.now(), forceEmit = false): Partial<BentoReply> | null {
    let structuralClose = false
    const baseOffset = this.totalLength
    const len = delta.length

    if (len > 0) {
      this.chunks.push(delta)
      this.totalLength += len

      for (let i = 0; i < len; i++) {
        const code = delta.charCodeAt(i)

        if (this.inString) {
          if (this.escape) {
            this.escape = false
            if (this.capturingKey && this.currentKey.length < 64) {
              this.currentKey += delta[i]
            }
          } else if (code === 92) {
            // '\\'
            this.escape = true
          } else if (code === 34) {
            // '"' closes string
            this.inString = false
            if (this.depth > 0) {
              const top = this.stack[this.depth - 1]
              if (top === OBJ_EXPECT_KEY_OR_END) {
                this.keyAtDepth[this.depth - 1] = this.currentKey
                this.capturingKey = false
                this.stack[this.depth - 1] = OBJ_AFTER_KEY
              } else if (top === OBJ_EXPECT_VALUE) {
                this.stack[this.depth - 1] = OBJ_AFTER_VALUE
              }
            }
            this.capturingKey = false
          } else if (this.capturingKey && this.currentKey.length < 64) {
            this.currentKey += delta[i]
          }
          continue
        }

        // Outside string: skip JSON whitespace
        if (code === 32 || code === 9 || code === 10 || code === 13) {
          if (this.depth > 0 && this.stack[this.depth - 1] === OBJ_IN_PRIMITIVE) {
            this.stack[this.depth - 1] = OBJ_AFTER_VALUE
          }
          continue
        }

        if (!this.started) {
          // Ignore any leading characters before root '{'
          if (code !== 123) continue
          this.started = true
        }

        if (code === 34) {
          // '"' opens string
          this.inString = true
          this.escape = false
          this.stringStart = baseOffset + i
          if (this.depth > 0 && this.stack[this.depth - 1] === OBJ_EXPECT_KEY_OR_END) {
            this.capturingKey = true
            this.currentKey = ''
          } else {
            this.capturingKey = false
          }
        } else if (code === 123) {
          // '{'
          this.pushFrame(OBJ_EXPECT_KEY_OR_END)
        } else if (code === 91) {
          // '['
          this.pushFrame(ARR)
        } else if (code === 125 || code === 93) {
          // '}' or ']'
          if (this.depth > 0) {
            this.keyAtDepth[this.depth - 1] = ''
            this.depth--
            structuralClose = true
            if (this.depth > 0 && this.stack[this.depth - 1] === OBJ_EXPECT_VALUE) {
              this.stack[this.depth - 1] = OBJ_AFTER_VALUE
            }
          }
        } else if (code === 58) {
          // ':'
          if (this.depth > 0 && this.stack[this.depth - 1] === OBJ_AFTER_KEY) {
            this.stack[this.depth - 1] = OBJ_EXPECT_VALUE
          }
        } else if (code === 44) {
          // ','
          if (this.depth > 0) {
            const top = this.stack[this.depth - 1]
            if (top !== ARR) {
              this.stack[this.depth - 1] = OBJ_EXPECT_KEY_OR_END
            }
          }
        } else {
          // Primitive literal char (t/f/n/digits/-/./+/e/E)
          if (this.depth > 0 && this.stack[this.depth - 1] === OBJ_EXPECT_VALUE) {
            this.stack[this.depth - 1] = OBJ_IN_PRIMITIVE
          }
        }
      }
    }

    if (!this.started) return null

    const shouldEmit = structuralClose || forceEmit || nowMs - this.lastEmitMs >= 75
    if (!shouldEmit) return null

    const snapshot = this.materializeSnapshot()
    if (snapshot !== null) {
      this.lastEmitMs = nowMs
      this.latestSnapshot = snapshot
    }
    return snapshot
  }

  getRawText(): string {
    if (this.chunks.length === 0) return ''
    if (this.chunks.length === 1) return this.chunks[0]
    const joined = this.chunks.join('')
    this.chunks = [joined]
    return joined
  }

  getLatestSnapshot(): Partial<BentoReply> | null {
    return this.latestSnapshot
  }

  private pushFrame(state: number): void {
    if (this.depth >= this.stack.length) {
      const grown = new Uint8Array(this.stack.length * 2)
      grown.set(this.stack)
      this.stack = grown
    }
    this.keyAtDepth[this.depth] = ''
    this.stack[this.depth++] = state
  }

  private materializeSnapshot(): Partial<BentoReply> | null {
    const raw = this.getRawText()
    if (!raw) return null

    const repaired = this.repairTail(raw)
    if (!repaired) return null

    let parsed: Record<string, unknown>
    try {
      const val = JSON.parse(repaired)
      if (!val || typeof val !== 'object' || Array.isArray(val)) return null
      parsed = val as Record<string, unknown>
    } catch {
      return null
    }

    return this.stabilizeBentoSnapshot(parsed)
  }

  private repairTail(raw: string): string | null {
    const rootStart = raw.indexOf('{')
    if (rootStart === -1) return null

    // Complete root JSON object already closed
    if (this.depth === 0 && !this.inString) {
      return rootStart === 0 ? raw : raw.slice(rootStart)
    }

    let body = raw
    let suffix = ''
    const top = this.stack[this.depth - 1]

    if (this.inString) {
      if (top === OBJ_EXPECT_KEY_OR_END && this.stringStart >= rootStart) {
        // Truncated inside an object KEY string (e.g. `{"layout":"simple_reply", "head`):
        // strip the incomplete key cleanly back to `{` or before `,`.
        body = stripDanglingComma(raw.slice(0, this.stringStart))
      } else {
        // Truncated inside a string VALUE (object property value or array string item):
        // safely remove any dangling `\` or incomplete `\uXXXX` escape before closing `"`.
        if (this.escape) {
          body = raw.slice(0, -1)
        } else {
          const lookbackStart = Math.max(this.stringStart + 1, raw.length - 6)
          const tail = raw.slice(lookbackStart)
          const uMatch = tail.match(/\\u[0-9a-fA-F]{0,3}$/)
          if (uMatch) {
            const slashPosInRaw = raw.length - uMatch[0].length
            // Only strip if the `\` starting `\u` is not itself escaped (odd count of `\`, so count before it is even)
            if (countTrailingBackslashes(raw, slashPosInRaw) % 2 === 0) {
              body = raw.slice(0, slashPosInRaw)
            }
          }
        }
        suffix += '"'
      }
    } else {
      // Outside string (`inString === false`), `depth > 0`
      if (top === OBJ_EXPECT_KEY_OR_END) {
        // Right after `{` or trailing `,` inside an object
        body = stripDanglingComma(raw)
      } else if (top === OBJ_AFTER_KEY || top === OBJ_EXPECT_VALUE) {
        // Right after `"key"` or `"key":` with no value started yet -> strip dangling key/colon cleanly
        if (this.stringStart >= rootStart) {
          body = stripDanglingComma(raw.slice(0, this.stringStart))
        }
      } else if (top === OBJ_IN_PRIMITIVE) {
        // Check if the trailing primitive value after `:` is complete (`true`, `false`, `null`, valid number)
        const trimmed = raw.trimEnd()
        const colonIdx = trimmed.lastIndexOf(':', trimmed.length - 1)
        const token = colonIdx >= 0 ? trimmed.slice(colonIdx + 1).trim() : ''
        if (!COMPLETE_PRIMITIVE_RE.test(token) && this.stringStart >= rootStart) {
          body = stripDanglingComma(raw.slice(0, this.stringStart))
        } else {
          body = trimmed
        }
      } else if (top === ARR) {
        // Inside an array: could end with `[`, trailing `,`, complete element, or incomplete primitive (`[1, tru`)
        const trimmed = raw.trimEnd()
        if (trimmed.endsWith(',')) {
          body = trimmed.slice(0, -1)
        } else if (!trimmed.endsWith('[') && !trimmed.endsWith('"') && !trimmed.endsWith('}') && !trimmed.endsWith(']')) {
          // Trailing token inside array is an unquoted primitive literal
          let delimIdx = -1
          for (let i = trimmed.length - 1; i >= rootStart; i--) {
            const c = trimmed.charCodeAt(i)
            if (c === 91 || c === 44) {
              delimIdx = i
              break
            }
          }
          if (delimIdx >= 0) {
            const token = trimmed.slice(delimIdx + 1).trim()
            if (!COMPLETE_PRIMITIVE_RE.test(token)) {
              body = stripDanglingComma(trimmed.slice(0, delimIdx + 1))
            } else {
              body = trimmed
            }
          }
        } else {
          body = trimmed
        }
      } else {
        // OBJ_AFTER_VALUE
        body = raw.trimEnd()
      }
    }

    // Close all open containers from innermost (`depth - 1`) down to root (`0`)
    for (let d = this.depth - 1; d >= 0; d--) {
      suffix += this.stack[d] === ARR ? ']' : '}'
    }

    const combined = rootStart === 0 ? body + suffix : body.slice(rootStart) + suffix
    return combined
  }

  /**
   * Stabilize atomic UI array items so tables and form question cards never flicker half-formed:
   *  - `table.rows` only exposes rows whose inner `]` has closed (and matching `headers.length` when headers are present).
   *  - `questions` only exposes question objects whose `}` has closed.
   */
  private stabilizeBentoSnapshot(parsed: Record<string, unknown>): Partial<BentoReply> {
    const out: Partial<BentoReply> = {}

    if (
      parsed.layout === 'simple_reply' ||
      parsed.layout === 'comparison' ||
      parsed.layout === 'bento_guidance'
    ) {
      out.layout = parsed.layout
    }

    if ('status_badge' in parsed) {
      const b = parsed.status_badge
      if (b === null || b === 'partial_answer' || b === 'general_info' || b === 'urgent_guidance') {
        out.status_badge = b
      }
    }

    if ('headline' in parsed && (typeof parsed.headline === 'string' || parsed.headline === null)) {
      out.headline = parsed.headline
    }

    if (typeof parsed.summary === 'string') {
      out.summary = parsed.summary
    }

    if ('caveat' in parsed && (typeof parsed.caveat === 'string' || parsed.caveat === null)) {
      out.caveat = parsed.caveat
    }

    if ('callout' in parsed) {
      if (parsed.callout === null) {
        out.callout = null
      } else if (parsed.callout && typeof parsed.callout === 'object' && !Array.isArray(parsed.callout)) {
        const c = parsed.callout as Record<string, unknown>
        const icon =
          c.icon === 'clock' || c.icon === 'alert' || c.icon === 'shield' || c.icon === 'scale'
            ? c.icon
            : 'clock'
        out.callout = {
          icon,
          title: typeof c.title === 'string' ? c.title : '',
          body: typeof c.body === 'string' ? c.body : '',
        }
      }
    }

    if ('steps_heading' in parsed && (typeof parsed.steps_heading === 'string' || parsed.steps_heading === null)) {
      out.steps_heading = parsed.steps_heading
    }

    if (Array.isArray(parsed.steps)) {
      const steps: BentoReply['steps'] = []
      for (const item of parsed.steps) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue
        const s = item as Record<string, unknown>
        const title = typeof s.title === 'string' ? s.title : ''
        const detail = typeof s.detail === 'string' ? s.detail : ''
        if (title || detail) {
          steps.push({ title, detail })
        }
      }
      out.steps = steps
    }

    if ('table' in parsed) {
      if (parsed.table === null) {
        out.table = null
      } else if (parsed.table && typeof parsed.table === 'object' && !Array.isArray(parsed.table)) {
        const t = parsed.table as Record<string, unknown>
        const headers = Array.isArray(t.headers)
          ? t.headers.filter((h): h is string => typeof h === 'string')
          : []

        const rawRows = Array.isArray(t.rows) ? [...t.rows] : []
        // Depth 1 = root `{`, Depth 2 = `table: {`, Depth 3 = `rows: [`, Depth 4 = unclosed inner row `[`
        const hasUnclosedTableRow =
          this.depth >= 4 && this.keyAtDepth[0] === 'table' && this.keyAtDepth[1] === 'rows'
        if (hasUnclosedTableRow && rawRows.length > 0) {
          rawRows.pop()
        }

        const rows: string[][] = []
        for (const r of rawRows) {
          if (!Array.isArray(r)) continue
          const cells = r.filter((cell): cell is string => typeof cell === 'string')
          if (cells.length !== r.length) continue
          if (headers.length > 0 && cells.length !== headers.length) continue
          rows.push(cells)
        }

        out.table = {
          title: typeof t.title === 'string' ? t.title : '',
          headers,
          rows,
        }
      }
    }

    if ('drawer' in parsed) {
      if (parsed.drawer === null) {
        out.drawer = null
      } else if (parsed.drawer && typeof parsed.drawer === 'object' && !Array.isArray(parsed.drawer)) {
        const d = parsed.drawer as Record<string, unknown>
        let draft: NonNullable<BentoReply['drawer']>['draft'] = null
        if (d.draft && typeof d.draft === 'object' && !Array.isArray(d.draft)) {
          const dr = d.draft as Record<string, unknown>
          draft = {
            title: typeof dr.title === 'string' ? dr.title : '',
            body: typeof dr.body === 'string' ? dr.body : '',
          }
        }
        out.drawer = {
          label: typeof d.label === 'string' ? d.label : '',
          content: typeof d.content === 'string' ? d.content : '',
          draft,
        }
      }
    }

    if (
      'questions_heading' in parsed &&
      (typeof parsed.questions_heading === 'string' || parsed.questions_heading === null)
    ) {
      out.questions_heading = parsed.questions_heading
    }

    if (Array.isArray(parsed.questions)) {
      const rawQuestions = [...parsed.questions]
      // Depth 1 = root `{`, Depth 2 = `questions: [`, Depth >= 3 = unclosed question object `{`
      const hasUnclosedQuestion = this.depth >= 3 && this.keyAtDepth[0] === 'questions'
      if (hasUnclosedQuestion && rawQuestions.length > 0) {
        rawQuestions.pop()
      }

      const completeQuestions: BentoReply['questions'] = []
      for (const item of rawQuestions) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue
        const q = item as Record<string, unknown>
        if (
          typeof q.id !== 'string' ||
          typeof q.kind !== 'string' ||
          typeof q.label !== 'string' ||
          typeof q.why_it_matters !== 'string' ||
          !Array.isArray(q.options)
        ) {
          continue
        }
        const options: Array<{ id: string; label: string }> = []
        let optionsValid = true
        for (const opt of q.options) {
          if (!opt || typeof opt !== 'object' || Array.isArray(opt)) {
            optionsValid = false
            break
          }
          const o = opt as Record<string, unknown>
          if (typeof o.id !== 'string' || typeof o.label !== 'string') {
            optionsValid = false
            break
          }
          options.push({ id: o.id, label: o.label })
        }
        if (!optionsValid) continue
        completeQuestions.push({
          id: q.id,
          kind: q.kind as BentoReply['questions'][number]['kind'],
          label: q.label,
          why_it_matters: q.why_it_matters,
          options,
        })
      }
      out.questions = completeQuestions
    }

    if (Array.isArray(parsed.follow_up_chips)) {
      out.follow_up_chips = parsed.follow_up_chips.filter((c): c is string => typeof c === 'string')
    }

    if (Array.isArray(parsed.cited_refs)) {
      out.cited_refs = parsed.cited_refs.filter((c): c is string => typeof c === 'string')
    }

    return out
  }
}
