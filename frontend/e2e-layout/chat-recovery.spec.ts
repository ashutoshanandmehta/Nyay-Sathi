import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import type { Conversation, Detail, Message } from '../src/types'

const stamp = '2026-12-10T00:00:00.000Z'
const seed: Conversation = { id: 'saved-chat', title: 'Refund dispute', language: 'en', created_at: stamp, updated_at: stamp }
const answer = 'Keep your receipt and written correspondence.'

async function mockChats(context: BrowserContext) {
  const chats = new Map([[seed.id, { ...seed }]])
  const messages = new Map<string, Message[]>()
  const fixture = {
    creates: 0, failCreate: false, failDetail: false,
    turns: [] as string[], beforeAnswer: undefined as Promise<void> | undefined,
  }
  await context.addInitScript(() => {
    localStorage.setItem('nyay_preferred_language', 'en')
    localStorage.setItem('nyay_language_chosen', 'true')
  })
  await context.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    if (path === '/api/bootstrap') return route.fulfill({ json: {} })
    if (path === '/api/conversations' && method === 'GET') return route.fulfill({ json: [...chats.values()] })
    if (path === '/api/conversations' && method === 'POST') {
      fixture.creates++
      if (fixture.failCreate) return route.fulfill({ status: 503, json: { code: 'service_unavailable' } })
      const chat = { ...seed, id: 'new-chat-' + fixture.creates, title: 'New case' }
      chats.set(chat.id, chat)
      return route.fulfill({ json: chat })
    }
    const id = path.match(/^\/api\/conversations\/([^/]+)/)?.[1]
    const chat = id ? chats.get(id) : undefined
    if (!chat || !id) return route.fulfill({ status: 404, json: { code: 'not_found' } })
    if (method === 'DELETE') {
      chats.delete(id)
      return route.fulfill({ json: { deleted: true } })
    }
    if (method === 'PATCH') {
      chat.title = request.postDataJSON().title
      return route.fulfill({ json: { ok: true } })
    }
    if (path.endsWith('/turns/stream')) {
      const { content, request_id } = request.postDataJSON()
      fixture.turns.push(request_id)
      await fixture.beforeAnswer
      if (chats.has(id)) messages.set(id, [
        { id: request_id, role: 'user', content, status: 'complete', created_at: stamp },
        { id: 'response-' + request_id, role: 'assistant', content: answer, status: 'complete', created_at: stamp },
      ])
      await route.fulfill({ contentType: 'text/event-stream', body: 'event: result\ndata: {}\n\n' }).catch(() => undefined)
      return
    }
    if (method === 'GET') {
      if (fixture.failDetail) return route.fulfill({ status: 503, json: { code: 'service_unavailable' } })
      const detail: Detail = {
        conversation: chat, messages: messages.get(id) ?? [], safety_messages: [], attachments: [], drafts: [], summary: '',
        case_memory: { version: 0, domain: 'unknown', facts: {}, contradictions: [], unknowns: [], actions_completed: [], evidence: [] },
      }
      return route.fulfill({ json: detail })
    }
    throw new Error('Unhandled test request ' + method + ' ' + path)
  })
  return fixture
}

function messageBox(page: Page) {
  return page.getByRole('textbox', { name: 'Message', exact: true })
}

async function deleteFromHistory(page: Page) {
  const open = page.getByRole('button', { name: 'Open chat history' })
  if (await open.isVisible()) await open.click()
  await page.getByRole('button', { name: 'Chat actions for ' + seed.title }).click()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
}

test('deleting the last chat leaves a usable draft after refresh and on an old link', async ({ page, context }) => {
  const fixture = await mockChats(context)
  const box = messageBox(page)
  await page.goto('/chat/saved-chat')
  await expect(box).toBeEnabled()
  await deleteFromHistory(page)
  await expect(page).toHaveURL(/\/$/)
  await expect(box).toBeEnabled()
  await expect(page.locator('.bento-card').first()).toBeEnabled()

  await page.reload()
  await expect(box).toBeEnabled()
  await page.goto('/chat/saved-chat')
  await expect(page.getByRole('alert')).toContainText('This chat is unavailable')
  await expect(box).toBeEnabled()
  expect(fixture.creates).toBe(0)

  await box.fill('The seller refused my refund.')
  await box.press('Enter')
  await expect(page.getByText(answer)).toBeVisible()
  await expect(page).toHaveURL(/\/chat\/new-chat-1$/)
  expect(fixture.creates).toBe(1)
  expect(fixture.turns).toHaveLength(1)
})

test('a failed create keeps the draft and a network read failure keeps the saved URL', async ({ page, context }) => {
  const fixture = await mockChats(context)
  const box = messageBox(page)
  fixture.failDetail = true
  await page.goto('/chat/saved-chat')
  await expect(page.getByText(/Could not load your chat/)).toBeVisible()
  await expect(page).toHaveURL(/\/chat\/saved-chat$/)
  expect(fixture.creates).toBe(0)
  fixture.failDetail = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(box).toBeEnabled()

  await page.getByRole('button', { name: 'New chat', exact: true }).filter({ visible: true }).click()
  fixture.failCreate = true
  await box.fill('I need help with unpaid wages.')
  await box.press('Enter')
  await expect(page.getByText(/The service is temporarily unavailable/)).toBeVisible()
  await expect(box).toHaveValue('I need help with unpaid wages.')
  expect(fixture.turns).toHaveLength(0)
  fixture.failCreate = false
  await box.press('Enter')
  await expect(page.getByText(answer)).toBeVisible()
  expect(fixture.creates).toBe(2)
  expect(fixture.turns).toHaveLength(1)
})

test('a deletion in another tab releases a streaming chat immediately', async ({ page, context }) => {
  const fixture = await mockChats(context)
  let finishStream!: () => void
  fixture.beforeAnswer = new Promise<void>(resolve => { finishStream = resolve })
  const peer = await context.newPage()
  try {
    await Promise.all([page.goto('/chat/saved-chat'), peer.goto('/chat/saved-chat')])
    const box = messageBox(page)
    await box.fill('Is there a way to follow up?')
    await box.press('Enter')
    await expect.poll(() => fixture.turns.length).toBe(1)
    await expect(messageBox(peer)).toBeEnabled()
    await deleteFromHistory(peer)
    await expect(page).toHaveURL(/\/$/)
    await expect(box).toBeEnabled()
    await expect(page.getByText('Is there a way to follow up?')).toHaveCount(0)
    expect(fixture.creates).toBe(0)
  } finally {
    finishStream()
    await peer.close()
  }
})
