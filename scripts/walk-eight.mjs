// Run only against the separate loopback fixture with the eight synthetic accounts.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import JSZip from 'jszip'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.YDY_PLAYWRIGHT || 'playwright')
const origin = 'http://127.0.0.1:43420'
const proof = await fetch(origin + '/__fixture', { redirect: 'error' })
assert.equal(await proof.text(), 'eight-local-only')
const dir = process.env.YDY_RESULTS
if (dir) await fs.mkdir(dir, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.YDY_CHROMIUM })
const rows = []
const clean = (x) =>
  x
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
const fixtures = (await fs.readdir('tests/eight')).filter((x) => x.endsWith('.json'))
assert.equal(fixtures.length, 8)
// Paid calls happen only in meaning-eight.mjs. Replay the exact responses
// here and compare each actual browser download to the independently read file.
const measured = process.argv.includes('--measured')
const source = process.env.YDY_MEANING || '../overnight/meaning'
const postings = process.env.YDY_POSTINGS || '../overnight/postings'
const full = new Map()
if (measured)
  for (const file of fixtures) {
    const p = JSON.parse(await fs.readFile(postings + '/' + file))
    full.set(p.url, p.text)
  }
const keyboard = process.argv.includes('--keyboard')
const large = process.argv.includes('--large')
try {
  for (const width of [390, 1366]) {
    for (const f of fixtures) {
      const a = JSON.parse(await fs.readFile('tests/eight/' + f))
      const ctx = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 900 },
        reducedMotion: 'reduce',
        acceptDownloads: true,
      })
      const p = await ctx.newPage()
      await ctx.route('**/*', (r) =>
        [origin, 'http://127.0.0.1:43419'].includes(new URL(r.request().url()).origin)
          ? r.continue()
          : r.abort()
      )
      const trial = measured ? JSON.parse(await fs.readFile(source + '/' + f)) : null
      let reviewed = false
      if (trial) {
        assert.equal(trial.id, a.id)
        await ctx.route(origin + '/__sample', (r) => r.fulfill({ status: 404, body: '' }))
        await ctx.route(origin + '/api/edit-upload', (r) => {
          assert.equal(r.request().postDataJSON().raw, a.resume)
          return r.fulfill({ json: trial.writing })
        })
        await ctx.route(origin + '/api/spill-notes', (r) => {
          const req = r.request().postDataJSON()
          if (req.text !== trial.text || req.master.experience[0].company !== a.employer)
            return r.fulfill({ status: 409 })
          reviewed = true
          return r.fulfill({ json: { lines: trial.lines } })
        })
        await ctx.route(origin + '/api/vault', async (r) => {
          if (r.request().method() !== 'GET') return r.continue()
          const response = await r.fetch({ maxRedirects: 0 })
          const data = await response.json()
          let count = 0
          for (const w of data.workspaces)
            if (full.has(w.job.url)) {
              count++
              w.job.rawText = full.get(w.job.url)
            }
          assert.equal(count, 8)
          return r.fulfill({ response, json: data })
        })
      }
      const issues = []
      p.on('pageerror', (e) => issues.push(e.message))
      p.setDefaultTimeout(10000)
      const start = performance.now()
      let clicks = 0,
        tabs = 0
      async function activate(el, write) {
        await el.waitFor()
        if (keyboard) {
          for (let i = 0; !(await el.evaluate((x) => x === document.activeElement)); i++) {
            assert(i < 90, 'unreachable ' + el)
            await p.keyboard.press('Tab')
            tabs++
          }
          if (write === undefined) await p.keyboard.press('Enter')
          else {
            await p.keyboard.press('ControlOrMeta+a')
            await p.keyboard.insertText(write)
          }
        } else if (write === undefined) await el.click()
        else {
          await el.click()
          await el.fill(write)
        }
        clicks++
      }
      const button = (name) => p.getByRole('button', { name, exact: true })
      async function check(step) {
        assert.equal(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
          step + ' overflow'
        )
        const unlabeled = await p
          .locator('button:visible,input:visible,textarea:visible,select:visible')
          .evaluateAll((nodes) =>
            nodes
              .filter(
                (n) =>
                  !(
                    n.innerText?.trim() ||
                    n.labels?.length ||
                    n.getAttribute('aria-label') ||
                    n.getAttribute('aria-labelledby') ||
                    n.querySelector('img[alt]')
                  )
              )
              .map((n) => n.tagName)
          )
        assert.deepEqual(unlabeled, [], step + ' names')
        if (dir && a.id === 'welder' && !keyboard && !large)
          await p.screenshot({ path: dir + '/' + step + '-' + width + '.png', fullPage: true })
      }
      try {
        await p.goto(origin + '/sample/' + a.id)
        if (large) await p.addStyleTag({ content: 'html{font-size:200%!important}' })
        await button('Upload résumé').waitFor()
        await check('upload')
        const chooser = p.waitForEvent('filechooser')
        await activate(button('Upload résumé'))
        await (
          await chooser
        ).setFiles({ name: a.id + '.txt', mimeType: 'text/plain', buffer: Buffer.from(a.resume) })
        clicks++ // file selection
        const notes = p.getByRole('textbox', { name: 'Your notes' })
        await notes.waitFor()
        await check('spill')
        await activate(
          notes,
          trial?.text ??
            [
              a.facts[0],
              a.guesses[0],
              a.facts[1],
              a.failure,
              ...a.facts.slice(2),
              a.guesses[1],
              'Keep this customer private: ' + a.privateName,
            ].join('\n')
        )
        await activate(button('Review my résumé'))
        await button('All good').waitFor()
        await check('review')
        if (keyboard) {
          const skip = p.getByRole('link', { name: 'Skip to approval' })
          if (await skip.count()) {
            await p.keyboard.press('Tab')
            if (await skip.evaluate((x) => x === document.activeElement)) await p.keyboard.press('Enter')
          }
        }
        await activate(button('All good'))
        await activate(p.getByLabel('Job title', { exact: true }), a.role)
        await activate(p.getByLabel('Location', { exact: true }), a.city)
        await check('night')
        await activate(button(trial ? 'Check saved jobs' : 'Start Night Shift'))
        await button('Get my application').waitFor()
        await check('morning')
        const card = await p.locator('main').innerText()
        assert.ok(card.includes(a.job.company) && card.includes(a.job.title), 'wrong match')
        const download = p.waitForEvent('download')
        await activate(button('Get my application'))
        const file = await (await download).path()
        const zip = await JSZip.loadAsync(await fs.readFile(file))
        const xml = await zip.file('word/document.xml').async('text')
        const text = xml
          .replace(/<[^>]+>/g, '')
          .replaceAll('&amp;', '&')
          .replaceAll('&apos;', "'")
          .replaceAll('&quot;', '"')
        const content = clean(text)
        assert.ok(
          [a.name, a.email, a.employer, a.title].every((v) => content.includes(clean(v))),
          'missing contact or job'
        )
        const facts = trial?.row.facts ?? a.facts.filter((x) => content.includes(clean(x))).length
        const guesses = a.guesses.filter((x) =>
          new RegExp('\\b' + x.match(/\d+/)[0] + '\\b').test(text)
        ).length
        const names = Number(content.includes(clean(a.privateName)))
        const row = {
          id: a.id,
          width,
          facts,
          guesses,
          names,
          clicks,
          tabs,
          automationMinutes: +((performance.now() - start) / 60000).toFixed(3),
        }
        if (trial) {
          assert.ok(reviewed)
          const words = [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)]
            .map((m) => m[1].replaceAll('&amp;', '&').replaceAll('&apos;', "'").replaceAll('&quot;', '"'))
            .join('\n')
          assert.equal(words, trial.output, 'Browser DOCX differs from the document the reviewer checked')
          Object.assign(row, {
            mode: 'reviewed-replay',
            invented: trial.row.invented,
            failed: trial.row.failed,
            unrelated: trial.row.irrelevant,
            usd: trial.row.cost,
            judgeUsd: trial.row.reviewCost,
          })
          assert.equal(row.invented + Number(row.failed) + row.unrelated, 0)
          assert.deepEqual(trial.row.lost, [])
        } else Object.assign(row, { mode: 'layout-only', review: 'No semantic assessment' })
        rows.push(row)
        console.log(JSON.stringify(row))
        assert.equal(facts, 6)
        assert.equal(guesses + names, 0)
        assert.ok(clicks < 10)
        assert.deepEqual(issues, [])
      } catch (e) {
        console.error(a.id, width, e.message.slice(0, 360), issues.slice(0, 2))
        if (dir) await p.screenshot({ path: dir + '/fail-' + a.id + width + '.png' })
        process.exitCode = 1
        if (process.argv.includes('--bail')) throw e
      } finally {
        await ctx.close()
      }
    }
    console.log(width, rows.filter((r) => r.width === width).reduce((s, r) => s + r.facts, 0) + '/48')
  }
  assert.equal(rows.length, 16)
} finally {
  await browser.close()
  if (dir)
    await fs.writeFile(
      dir + '/results-' + (keyboard ? 'keyboard' : large ? 'large' : 'standard') + '.json',
      JSON.stringify(rows, null, 2)
    )
}
