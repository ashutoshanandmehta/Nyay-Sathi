import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

// Seed only the isolated offline test database. No application route can publish fixtures.
const seed = `
import json, sys
from pathlib import Path
from app.db import Database
database = Database(Path('../runtime/playwright-primary/nyay.sqlite3'))
cid = sys.argv[1]
blocks = json.loads(sys.argv[2])
database.add_message(cid, 'user', 'The seller has not refunded my returned order.', None)
database.add_message(cid, 'assistant', '\\n\\n'.join('### '+b['title']+'\\n\\n'+b['content'] for b in blocks), None,
    metadata={'verification': {'publication_safe': True}, 'publication_status': 'supported', 'resolution_blocks': blocks})
with database.connect() as connection:
    connection.execute("UPDATE conversations SET title='Refund preparation — offline test' WHERE id=?", (cid,))
`

test('refund preparation survives reload, keeps receipts separate and offers an editable draft', async ({ page }, testInfo) => {
  const failures: string[] = []
  page.on('pageerror', error => failures.push(error.message))
  await page.addInitScript(() => {
    localStorage.setItem('nyay_preferred_language', 'en')
    localStorage.setItem('nyay_language_chosen', 'true')
  })
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled()
  const cid = new URL(page.url()).pathname.split('/').at(-1)!
  const block = (type: string, title: string, content: string) => ({ block_id: `block-${type}`, block_type: type, title, content,
    items: [], claim_ids: [], source_ids: [], grounding: 'practical_precaution' })
  const blocks = [
    block('direct_answer', 'Start with the facts', 'You can prepare your refund complaint using the details you confirm.'),
    block('recommended_route', 'Prepare your complaint', 'Review the facts and supporting records before choosing where to send it.'),
    block('immediate_actions', 'Your next steps', '1. Save the order confirmation.\n2. Keep the seller’s reply, if available.'),
    block('evidence_checklist', 'What you have ready', '- Order receipt\n- Return pickup record, if available'),
    block('question', 'One detail to confirm', 'When did you request the refund?'),
    block('document', 'Your complaint draft', 'To the support team,\n\nPlease review my refund request. [Confirm order reference and amount before sending.]'),
    block('limitation', 'Before you proceed', 'This is an offline test fixture. No complaint has been submitted.'),
  ]
  const backend = resolve(import.meta.dirname, '../../backend')
  execFileSync(resolve(backend, '.venv/bin/python'), ['-c', seed, cid, JSON.stringify(blocks)], {
    cwd: backend, env: { ...process.env, OPENAI_API_KEY: '' },
  })
  // A newer chat must not steal a deep link on refresh.
  const csrf = (await page.context().cookies()).find(cookie => cookie.name === 'nyay_csrf')!.value
  const draft = await page.request.post(`/api/conversations/${cid}/drafts`, { data: {
    title: 'Refund request — test draft', content: blocks.find(block => block.block_type === 'document')!.content,
  }, headers: { 'X-CSRF-Token': decodeURIComponent(csrf) } })
  expect(draft.ok()).toBeTruthy()
  const newer = await page.request.post('/api/conversations', { data: { language: 'en' }, headers: { 'X-CSRF-Token': decodeURIComponent(csrf) } })
  expect(newer.ok()).toBeTruthy()
  await page.reload()
  const savedStep = page.getByRole('checkbox', { name: 'Save the order confirmation.', exact: true })
  await expect(savedStep).toBeVisible()
  await expect(page.getByText('Ticks record what you report.', { exact: false })).toHaveCount(2)
  // React Aria keeps the native input visually hidden inside a visible label.
  // Exercise the actual pointer target, undo, then the keyboard interaction.
  const stepTarget = savedStep.locator('xpath=ancestor::label')
  await stepTarget.click()
  await expect(savedStep).toBeChecked()
  await stepTarget.click()
  await expect(savedStep).not.toBeChecked()
  await savedStep.focus()
  await page.keyboard.press('Space')
  await expect(savedStep).toBeChecked()
  await page.reload()
  await expect(page.getByRole('checkbox', { name: 'Save the order confirmation.', exact: true })).toBeChecked()
  const detail = await (await page.request.get(`/api/conversations/${cid}`)).json()
  expect(detail.user_actions).toHaveLength(1)
  expect(detail.submission_steps).toHaveLength(0)
  expect(detail.user_actions[0].title).toBe('Save the order confirmation.')
  await page.getByRole('button', { name: 'Full answer', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Save the order confirmation.', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Step-by-step', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Save the order confirmation.', exact: true })).toBeChecked()
  await page.getByRole('checkbox', { name: 'Save the order confirmation.', exact: true }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: `test-results/guided-refund-${testInfo.project.name}.png`, fullPage: true })
  await page.locator('[data-block-type="immediate_actions"]').screenshot({ path: `test-results/guided-progress-${testInfo.project.name}.png` })
  await page.getByRole('button', { name: 'Review and edit draft', exact: true }).click()
  await expect(page.getByText('Action tracker', { exact: false })).toBeVisible()
  await page.getByText('Drafts', { exact: true }).click()
  await page.getByText('Refund request — test draft', { exact: false }).click()
  const editor = page.getByRole('textbox', { name: 'Edit Refund request — test draft', exact: true })
  await editor.fill('Please review order TEST-100. I requested a refund of ₹2,400. This is a test draft.')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByText('Saved. Review the details before sending.', { exact: true })).toBeVisible()
  const afterEdit = await (await page.request.get(`/api/conversations/${cid}`)).json()
  expect(afterEdit.drafts[0].version).toBe(2)
  expect(afterEdit.drafts[0].content).toContain('order TEST-100')
  expect(afterEdit.submission_steps).toHaveLength(0)
  expect(failures).toEqual([])
})
