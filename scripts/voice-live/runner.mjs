/* eslint-disable no-console */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'

const { chromium } = createRequire(process.env.DRIVER)('playwright-core')
const plan = JSON.parse(readFileSync('scripts/voice-live/plan.json', 'utf8'))
const host = `pr-${plan.pullRequest}-besidka.chernenko.workers.dev`
const OUT = 'voice-live-out'

mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const context = await browser.newContext({
  bypassCSP: true,
  storageState: join(homedir(), '.cache', 'besidka-preview', `${host}.json`),
})
const page = await context.newPage()

await page.goto(`https://${host}/privacy-policy`)
await page.addScriptTag({ content: readFileSync('scripts/voice-live/page.js', 'utf8') })

const report = []
let failures = 0

for (const job of plan.voices) {
  const result = await page.evaluate(input => window.recordVoice(input), job)

  for (const { audio, ...clip } of result.clips) {
    writeFileSync(join(OUT, `${clip.name}.webm`), Buffer.from(audio, 'base64'))
  }

  for (const clip of result.clips) {
    delete clip.audio
  }

  report.push(result)
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2))
  console.log(result.voice, result.clips.length, result.activeSeconds, result.errors.join(' '))

  failures = result.errors.length && !result.clips.length ? failures + 1 : 0

  if (failures === 3) {
    console.log('Three failed calls in a row, stopping')
    break
  }
}

await browser.close()
