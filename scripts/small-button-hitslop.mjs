#!/usr/bin/env node
/**
 * Finds buttons smaller than the default size (btn-xs, btn-sm, or
 * size="xs"/"sm" on UiButton and UiCountdownButton) whose template tag has
 * no `hitslop` (the 48x48 touch area from main.css) and no
 * `pointer-coarse:min-h-12` (a row that is 48 px tall on touch screens).
 * See docs/ui/touch-targets.md.
 *
 * `node scripts/small-button-hitslop.mjs` lists every such tag.
 * `node scripts/small-button-hitslop.mjs --write-baseline` rewrites the
 * baseline of older files. Only ever lower it: a new file or a higher
 * count fails tests/unit/scripts/small-button-hitslop.spec.ts.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const BASELINE_PATH = join(
  ROOT,
  'tests/unit/scripts/small-button-hitslop.baseline.json',
)

const SIZED_COMPONENTS = new Set(['UiButton', 'UiCountdownButton'])
const SMALL_CLASS = /(^|[\s'"`:])btn-(xs|sm)(?=[\s'"`]|$)/
const SMALL_SIZE_ATTR = /(^|\s)size="(xs|sm)"/
const TOUCH_AREA = /\bhitslop\b|pointer-coarse:min-h-12/

function readTemplate(source) {
  const start = source.indexOf('<template')

  if (start === -1) {
    return ''
  }

  const end = source.lastIndexOf('</template>')

  return source.slice(start, end === -1 ? undefined : end)
}

function* openingTags(template) {
  const tagStart = /<([A-Za-z][\w.-]*)/g
  let match

  while ((match = tagStart.exec(template))) {
    let quote = null
    let index = match.index + match[0].length

    for (; index < template.length; index++) {
      const char = template[index]

      if (quote) {
        if (char === quote) {
          quote = null
        }

        continue
      }

      if (char === '"' || char === '\'') {
        quote = char

        continue
      }

      if (char === '>') {
        break
      }
    }

    const text = template.slice(match.index, index + 1)
    const line = template.slice(0, match.index).split('\n').length

    yield { name: match[1], text, line }
    tagStart.lastIndex = index + 1
  }
}

export function findUnsloppedSmallButtons(source) {
  const template = readTemplate(source)
  const found = []

  for (const tag of openingTags(template)) {
    const isSmallByClass = SMALL_CLASS.test(tag.text)
    const isSmallBySize = SIZED_COMPONENTS.has(tag.name)
      && SMALL_SIZE_ATTR.test(tag.text)

    if ((isSmallByClass || isSmallBySize) && !TOUCH_AREA.test(tag.text)) {
      found.push({ name: tag.name, line: tag.line })
    }
  }

  return found
}

function listVueFiles(directory) {
  const files = []

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)

    if (entry.isDirectory()) {
      files.push(...listVueFiles(path))
    } else if (entry.name.endsWith('.vue')) {
      files.push(path)
    }
  }

  return files
}

export function countUnsloppedByFile() {
  const counts = {}

  for (const path of listVueFiles(join(ROOT, 'app')).sort()) {
    const found = findUnsloppedSmallButtons(readFileSync(path, 'utf8'))

    if (found.length) {
      counts[relative(ROOT, path)] = found.length
    }
  }

  return counts
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const counts = countUnsloppedByFile()

  if (process.argv.includes('--write-baseline')) {
    writeFileSync(BASELINE_PATH, `${JSON.stringify(counts, null, 2)}\n`)
  }

  for (const [file, count] of Object.entries(counts)) {
    process.stdout.write(`${file}: ${count}\n`)
  }
}
