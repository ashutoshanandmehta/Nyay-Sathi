import { expect, test } from '@playwright/test'

const chats = Array.from({ length: 24 }, (_, index) => ({
  id: `scroll-chat-${index}`, title: `Saved case ${index + 1}`, language: 'en',
  created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-02T09:00:00Z',
}))

test('Account and Help scroll after navigation and chat stays within the viewport', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    localStorage.setItem('nyay_preferred_language', 'en')
    localStorage.setItem('nyay_language_chosen', 'true')
  })
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    let body: unknown
    if (path === '/api/bootstrap') body = { ai_configured: false, privacy_notice: '', disclaimer: '' }
    else if (path === '/api/conversations') body = chats
    else if (path === '/api/conversations/scroll-chat-0') body = {
      conversation: chats[0], messages: [], attachments: [], drafts: [], summary: '',
      case_memory: { version: 1, domain: '', facts: {}, contradictions: [], unknowns: [], actions_completed: [], evidence: [] },
    }
    else if (path === '/api/me/openai-key') body = { stored: false, unlocked: false, hint: null, server_key: false }
    else throw new Error(`Unexpected API request: ${route.request().method()} ${path}`)
    await route.fulfill({ json: body })
  })
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled()
  if (testInfo.project.name === 'mobile') await page.locator('.menu-button').click()
  await page.locator('.sidebar-utility-links a[href="/account"]').click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.locator('.utility-chat-list li')).toHaveCount(24)
  const utility = page.locator('.utility-page')
  await utility.hover({ position: { x: 20, y: 220 } })
  await page.mouse.wheel(0, 700)
  // Real wheel input, not scrollIntoView (which can move overflow:hidden content).
  await expect.poll(() => utility.evaluate(el => el.scrollTop)).toBeGreaterThan(100)
  await page.mouse.wheel(0, 10_000)
  await expect(utility.locator('.utility-chat-list li').last()).toBeInViewport()
  await page.screenshot({ path: `test-results/account-scroll-${testInfo.project.name}.png` })
  await utility.locator('.utility-chat-list button').last().focus()
  const beforeKey = await utility.evaluate(el => el.scrollTop)
  await page.keyboard.press('PageUp')
  await expect.poll(() => utility.evaluate(el => el.scrollTop)).toBeLessThan(beforeKey)

  await page.locator('.utility-nav a[href="/help"]').click()
  await expect(page).toHaveURL(/\/help$/)
  for (const summary of await page.locator('.utility-faq summary').all()) await summary.click()
  // Expanding disclosures now animate; inspect final geometry after they settle.
  await utility.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))))
  await utility.locator('h1').focus()
  await utility.hover({ position: { x: 20, y: 220 } })
  await page.mouse.wheel(0, 700)
  await expect.poll(() => utility.evaluate(el => el.scrollTop)).toBeGreaterThan(100)
  await page.mouse.wheel(0, 10_000)
  await expect(page.locator('.utility-main')).toBeVisible()
  await expect.poll(() => utility.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(3)
  await page.screenshot({ path: `test-results/help-scroll-${testInfo.project.name}.png` })

  await page.locator('.utility-back').click()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  await expect(utility).toHaveCount(0)
  expect(await page.locator('.app-shell').evaluate(el => el.getBoundingClientRect().height)).toBeLessThanOrEqual(page.viewportSize()!.height + 1)
  expect(errors).toEqual([])
})
