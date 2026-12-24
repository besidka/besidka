import { describe, expect, it } from 'vitest'
import {
  compareDeprecationPage,
  DEPRECATION_PAGES,
  mentionsModel,
  parseDate,
  readProseRetireDates,
  readTableRetireDates,
} from '../../../scripts/voice-deprecation-pages.mjs'
import {
  formatVoiceDriftMarkdown,
  hasFindings,
} from '../../../scripts/voice-models-drift.mjs'

const OPENAI_PAGE = `
## Upcoming deprecations

| Shutdown date    | Affected model                      | Status     | Recommended replacement |
| ---------------- | ----------------------------------- | ---------- | ----------------------- |
| **Feb 26, 2027** | <a id="2026-08-26"></a>\`whisper-1\` | Deprecated | \`gpt-transcribe\`        |
| **Jan 20, 2027** | \`gpt-4o-mini-transcribe-2025-03-20\` | Deprecated | \`gpt-transcribe\`        |
`

const GOOGLE_PAGE = `
<table>
<thead>
<tr>
<th>

Model

</th>
<th>Release date</th>
<th>Shutdown date</th>
<th>Recommended replacement</th>
</tr>
</thead>
<tbody>
<tr>
<th>\`gemini-transcribe-1\`</th>
<th>December 10, 2026</th>
<th>No shutdown date announced</th>
<th></th>
</tr>
<tr>
<td>\`gemini-3.5-transcribe\`</td>
<td>August 2026</td>
<td>June 1, 2027</td>
<td>\`gemini-transcribe-1\`</td>
</tr>
</tbody>
</table>
`

const ALIBABA_PAGE = `
| Date | Model ID | Announcement |
| ---- | -------- | ------------ |
| <span id="march-1-2027" /><span className="retirement-date">March 1, 2027 (UTC+8) (subject to the actual change time)</span> | glm-5, qwen3-asr-flash, qwen3-asr-flash-2025-09-08 | Notice |
`

const XAI_PAGE = `
### grok-voice-transcribe-1.0 end of life

\`grok-voice-transcribe-1.0\` is deprecated and reaches end of life on October 2, 2026. All requests to that slug are routed to \`grok-voice-transcribe-2.0\` at the same price.
`

const DEEPSEEK_PAGE = `
<h2>Date: 2026-04-24</h2>
<p>The legacy names <code>deepseek-chat</code> and <code>deepseek-reasoner</code> will be discontinued in three months (2026-07-24). During this period, <code>deepseek-asr</code> stays.</p>
`

describe('parseDate', () => {
  it.each([
    ['Jan 6, 2027', '2027-01-06'],
    ['March 1, 2027 (UTC+8)', '2027-03-01'],
    ['(2026-07-24)', '2026-07-24'],
    ['August 2026', null],
    ['No shutdown date announced', null],
  ])('reads %s', (text, expected) => {
    expect(parseDate(text)).toBe(expected)
  })
})

describe('mentionsModel', () => {
  it('matches the exact id only', () => {
    expect(mentionsModel('use gpt-transcribe.', 'gpt-transcribe')).toBe(true)
    expect(mentionsModel('gpt-transcribe-mini', 'gpt-transcribe')).toBe(false)
    expect(mentionsModel('gpt-transcribe.1', 'gpt-transcribe')).toBe(false)
    expect(mentionsModel('my-gpt-transcribe', 'gpt-transcribe')).toBe(false)
  })
})

describe('readTableRetireDates', () => {
  it('reads a Markdown table and ignores the replacement column', () => {
    expect([...readTableRetireDates(OPENAI_PAGE, [
      'whisper-1',
      'gpt-transcribe',
      'gpt-4o-mini-transcribe',
    ])]).toEqual([['whisper-1', '2027-02-26']])
  })

  it('reads an HTML table inside Markdown', () => {
    expect([...readTableRetireDates(GOOGLE_PAGE, [
      'gemini-transcribe-1',
      'gemini-3.5-transcribe',
    ])]).toEqual([['gemini-3.5-transcribe', '2027-06-01']])
  })

  it('reads a row that lists many ids', () => {
    expect([...readTableRetireDates(ALIBABA_PAGE, ['qwen3-asr-flash'])])
      .toEqual([['qwen3-asr-flash', '2027-03-01']])
  })

  it.each([
    ['an empty page', ''],
    ['a page without tables', 'Nothing is deprecated.'],
    ['a renamed date column', OPENAI_PAGE.replace('Shutdown date', 'When')],
    ['dates in another format', OPENAI_PAGE.replace(/\w{3} \d+, 2027/g, 'Q1')],
  ])('fails on %s instead of reporting no dates', (_name, page) => {
    expect(() => readTableRetireDates(page, ['whisper-1'])).toThrow()
  })

  it('fails when only the date of a curated model is unreadable', () => {
    const page = OPENAI_PAGE.replace('Feb 26, 2027', 'early 2027')

    expect(() => readTableRetireDates(page, ['whisper-1']))
      .toThrow('the shutdown date of whisper-1 is unreadable')
    expect(readTableRetireDates(page, ['gpt-transcribe']).size).toBe(0)
  })
})

describe('readProseRetireDates', () => {
  it('reads the sentence that names the model, not the replacement', () => {
    expect([...readProseRetireDates(XAI_PAGE, [
      'grok-voice-transcribe-1.0',
      'grok-voice-transcribe-2.0',
    ])]).toEqual([['grok-voice-transcribe-1.0', '2026-10-02']])
  })

  it('reads HTML paragraphs', () => {
    expect([...readProseRetireDates(DEEPSEEK_PAGE, [
      'deepseek-chat',
      'deepseek-asr',
    ])]).toEqual([['deepseek-chat', '2026-07-24']])
  })

  it.each([
    'On December 1, 2026 we announced that asr-1 shuts down on March 5, 2027.',
    'On March 5, 2027 asr-1 will be shut down and is no longer available.',
    'asr-1 was deprecated on December 1, 2026 and retires on March 5, 2027.',
  ])('takes the date of the shutdown: %s', (sentence) => {
    expect([...readProseRetireDates(sentence, ['asr-1'])])
      .toEqual([['asr-1', '2027-03-05']])
  })

  it('fails on a page without a dated shutdown', () => {
    expect(() => readProseRetireDates('<p>Loading</p>', ['deepseek-asr']))
      .toThrow()
  })
})

describe('compareDeprecationPage', () => {
  const page = DEPRECATION_PAGES.qwenPage

  it('reports a date that the curated entry lacks', () => {
    const result = compareDeprecationPage(page, ALIBABA_PAGE, [
      { id: 'qwen/qwen3-asr-flash' },
      { id: 'openai/glm-5' },
    ])
    const report = {
      gateways: { qwenPage: result },
      directGaps: [],
      stalePriceChecks: [],
    }

    expect(hasFindings(report)).toBe(true)
    expect(formatVoiceDriftMarkdown(report)).toBe([
      '### Alibaba Cloud Model Studio retirement page',
      '',
      '**Retire dates**',
      '',
      '- `qwen/qwen3-asr-flash` retires 2027-03-01',
    ].join('\n'))
  })

  it('stays quiet when the curated date matches', () => {
    expect(compareDeprecationPage(page, ALIBABA_PAGE, [
      { id: 'qwen/qwen3-asr-flash', retiredAt: '2027-03-01' },
    ]).retiring).toEqual([])
  })
})
