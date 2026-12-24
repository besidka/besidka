/**
 * Reads shutdown dates from the deprecation pages of the direct providers
 * for scripts/check-voice-models.mjs (BES-627). Pure functions, no network.
 *
 * Formats checked on 2026-12-24:
 * - Stable, a table with a model column and a date column: OpenAI (Markdown),
 *   Google (HTML tables inside Markdown) and Alibaba Cloud (Markdown).
 * - Fragile, prose: xAI and DeepSeek have no deprecation table, so a sentence
 *   of the release notes must name the model, the shutdown and the date.
 *
 * Every reader throws when the page has no shutdown date at all, or when the
 * date of a curated model is unreadable. The caller counts that as a failed
 * source, so a page that changed shape never reads as "nothing retires".
 */

const MONTHS = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun',
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
]
const MONTH_DATE = /\b([a-z]{3,9})\.? (\d{1,2}),? (\d{4})\b/i
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/
const NO_DATE = /^$|^[-—–]$|\bno shutdown date\b/i
const MODEL_HEADER = /\bmodel\b/i
const DATE_HEADER = /\bshut ?down\b|^date$/i
const SHUTDOWN_WORDS
  = /deprecat|retir|discontinu|end of life|shuts? ?down|no longer/i

export const DEPRECATION_PAGES = {
  openaiPage: {
    providerId: 'openai',
    url: 'https://developers.openai.com/api/docs/deprecations.md',
    read: readTableRetireDates,
  },
  googlePage: {
    providerId: 'google',
    url: 'https://ai.google.dev/gemini-api/docs/deprecations.md.txt',
    read: readTableRetireDates,
  },
  xaiPage: {
    providerId: 'xai',
    url: 'https://docs.x.ai/developers/release-notes.md',
    read: readProseRetireDates,
  },
  deepseekPage: {
    providerId: 'deepseek',
    url: 'https://api-docs.deepseek.com/updates/',
    read: readProseRetireDates,
  },
  qwenPage: {
    providerId: 'qwen',
    url: 'https://www.alibabacloud.com/help/en/model-studio/'
      + 'model-depreciation.md',
    read: readTableRetireDates,
  },
}

function stripTags(text) {
  return text
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^<>]*>/g, ' ')
    .replaceAll('&nbsp;', ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The first date in the text as YYYY-MM-DD, or null.
 */
export function parseDate(text) {
  const iso = text.match(ISO_DATE)

  if (iso) {
    return iso[0]
  }

  const match = text.match(MONTH_DATE)
  const month = MONTHS.indexOf(match?.[1].slice(0, 3).toLowerCase())

  if (!match || month === -1) {
    return null
  }

  return [
    match[3],
    String(month + 1).padStart(2, '0'),
    match[2].padStart(2, '0'),
  ].join('-')
}

/**
 * Whether the text holds the exact model id: `gpt-transcribe` is neither in
 * `gpt-transcribe-mini` nor in `my-gpt-transcribe`.
 */
export function mentionsModel(text, modelId) {
  const escaped = modelId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  return new RegExp(`(?<![\\w.-])${escaped}(?![\\w-]|\\.\\w)`, 'i').test(text)
}

function readMarkdownTables(text) {
  const tables = []
  let rows = []

  for (const line of [...text.split('\n'), '']) {
    if (line.trimStart().startsWith('|')) {
      const cells = line.trim().replace(/^\||\|$/g, '').split('|')

      if (!cells.every(cell => /^\s*:?-+:?\s*$/.test(cell))) {
        rows.push(cells.map(stripTags))
      }
    } else if (rows.length > 0) {
      tables.push(rows)
      rows = []
    }
  }

  return tables
}

function readHtmlTables(text) {
  return (text.match(/<table\b[\s\S]*?<\/table>/gi) ?? []).map((table) => {
    return (table.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? []).map((row) => {
      return (row.match(/<(t[hd])\b[\s\S]*?<\/\1>/gi) ?? []).map(stripTags)
    })
  })
}

/**
 * Shutdown rows of every table that has a model column and a date column.
 */
function readShutdownRows(text) {
  return [...readMarkdownTables(text), ...readHtmlTables(text)]
    .flatMap(([header, ...rows]) => {
      const dateIndex = (header ?? []).findIndex((cell) => {
        return DATE_HEADER.test(cell)
      })
      const modelIndex = (header ?? []).findIndex((cell) => {
        return MODEL_HEADER.test(cell)
      })

      if (dateIndex === -1 || modelIndex === -1) {
        return []
      }

      return rows.map((row) => {
        const dateText = (row[dateIndex] ?? '').replaceAll('*', '').trim()

        return {
          models: row[modelIndex] ?? '',
          dateText,
          date: parseDate(dateText),
        }
      })
    })
}

/**
 * @param {string} text the page
 * @param {string[]} modelIds curated ids without the provider prefix
 * @returns {Map<string, string>} model id -> YYYY-MM-DD
 */
export function readTableRetireDates(text, modelIds) {
  const rows = readShutdownRows(text)

  if (!rows.some(row => row.date)) {
    throw new Error('the page has no table with shutdown dates')
  }

  const dates = new Map()

  for (const modelId of modelIds) {
    const listed = rows.filter(row => mentionsModel(row.models, modelId))
    const unreadable = listed.find((row) => {
      return !row.date && !NO_DATE.test(row.dateText)
    })

    if (unreadable) {
      throw new Error(`the shutdown date of ${modelId} is unreadable`)
    }

    const [first] = listed.map(row => row.date).filter(Boolean).sort()

    if (first) {
      dates.set(modelId, first)
    }
  }

  return dates
}

/**
 * The date after the last shutdown word, else the first date of the sentence:
 * "On December 1 we announced that X shuts down on March 5" means March 5.
 */
function readShutdownDate(sentence) {
  const words = [...sentence.matchAll(new RegExp(SHUTDOWN_WORDS, 'gi'))]

  return parseDate(sentence.slice(words.at(-1)?.index ?? 0))
    ?? parseDate(sentence)
}

/**
 * A sentence that names a curated model and a shutdown without a date is not
 * an error: release notes also say that a model replaces a retired one.
 */
export function readProseRetireDates(text, modelIds) {
  const sentences = text
    .replace(/<\/(p|li|h[1-6]|td|tr|div)>/gi, '\n')
    .split(/\n+/)
    .flatMap(line => stripTags(line).split(/(?<=[.!?。])\s+/))
    .filter(sentence => SHUTDOWN_WORDS.test(sentence))
    .map(sentence => ({ sentence, date: readShutdownDate(sentence) }))
    .filter(entry => entry.date)

  if (sentences.length === 0) {
    throw new Error('the page has no sentence with a shutdown date')
  }

  const dates = new Map()

  for (const modelId of modelIds) {
    const [first] = sentences
      .filter(entry => mentionsModel(entry.sentence, modelId))
      .map(entry => entry.date)
      .sort()

    if (first) {
      dates.set(modelId, first)
    }
  }

  return dates
}

/**
 * The page's dates that differ from the curated `retiredAt`, in the shape of
 * a `compareGatewayCatalog` result, so the report renders them the same way.
 *
 * @param {Array<{ id: string, retiredAt?: string }>} curated with
 *   `<provider>/<id>` ids
 */
export function compareDeprecationPage({ providerId, read }, text, curated) {
  const prefix = `${providerId}/`
  const models = curated.filter(model => model.id.startsWith(prefix))
  const dates = read(text, models.map(model => model.id.slice(prefix.length)))
  const retiring = models.flatMap((model) => {
    const retireDate = dates.get(model.id.slice(prefix.length))

    return retireDate && retireDate !== model.retiredAt
      ? [{ id: model.id, retireDate }]
      : []
  })

  return {
    newModels: [],
    missingModels: [],
    priceChanges: [],
    retiring,
    staleReviewedIds: [],
    unpricedIds: [],
  }
}
