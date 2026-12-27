import type { ToolSet } from 'ai'
import { jsonSchema, tool, zodSchema } from 'ai'
import { createError } from 'evlog'
import { z } from 'zod'
import {
  DOCUMENT_SPEC_VERSION,
  collectImageIds,
  documentSpecSchema,
  parseDocumentSpec,
  summarizeSpec,
} from '@besidka/doc-renderer/spec'
import type { DocumentSpec, SpecIssue } from '@besidka/doc-renderer/spec'
import {
  DOCUMENT_FORMATS,
  DOCUMENT_FORMAT_LABELS,
  DOCUMENT_MAX_CALLS_PER_TURN,
  DOCUMENT_TOOL_NAME,
  VIEW_IMAGES_TOOL_NAME,
  DOCUMENT_READ_TOOL_NAME,
  DOCUMENT_VIEW_PER_SEND,
} from '#shared/utils/documents'
import type {
  DocumentFormat,
  DocumentStats,
  DocumentToolOutput,
} from '#shared/utils/documents'
import { withFollowUpTurn } from '~~/server/utils/ai/tool-loop'
import { resolveOwnedImageFiles } from '~~/server/utils/documents/images'
import { createDocument } from '~~/server/utils/documents/store'
import {
  getChatScopedDocument,
  getDocumentRootId,
  getNextDocumentRevision,
  isRevisionConflictError,
} from '~~/server/utils/documents/revisions'
import type { DocumentRow } from '~~/server/utils/documents/store'
import type { RenderedViewBudget } from '~~/server/utils/documents/read-document-tool'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  describeStorageFullForModel,
  isStorageFullError,
} from '~~/server/utils/storage/errors'
import { assertStorageAvailable } from '~~/server/utils/storage/guard'
import type { RenderSuccess } from '~~/workers/doc-renderer/src/contract'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

export const DOCUMENT_TOOL_ERROR_CODES = {
  invalidInput: 'document-invalid-input',
  formatDisabled: 'document-format-disabled',
  turnLimit: 'document-turn-limit',
  storageFull: 'document-storage-full',
  unknownImage: 'document-unknown-image',
  unknownDocument: 'document-unknown-document',
  formatMismatch: 'document-format-mismatch',
  writeFailed: 'document-write-failed',
} as const

const REVISION_OF_MAX_CHARACTERS = 40

type DocumentToolInput = DocumentSpec & { revisionOf?: string }

export const DOCUMENT_TOOL_DESCRIPTION_MAX_CHARACTERS = 5500

export interface CreateDocumentToolInput {
  userId: number
  organizationId: SpaceId
  chatId: string
  db: DbClient
  logger: LoggerLike
  enabledFormats: readonly DocumentFormat[]
  modelId?: string | null
  provider?: string | null
  assistantMessageId: string
  isGoogleDerived?: () => boolean
  /** False when the user blocked `read_document`; it is not offered then. */
  canRead?: boolean
  canViewImages?: boolean
  canViewRendered?: boolean
  viewBudget?: RenderedViewBudget
}

export type DocumentSpecCheck
  = | { ok: true, spec: DocumentSpec }
    | {
      ok: false
      code: string
      message: string
      issues?: readonly SpecIssue[]
    }

type SpecOption = (typeof documentSpecSchema.options)[number]

export const FORMAT_EXAMPLES: Record<DocumentFormat, string> = {
  pdf: '{"specVersion":1,"format":"pdf","title":"Trip plan","language":"en",'
    + '"pageSize":"A4","blocks":[{"type":"heading","level":1,"text":"Trip '
    + 'plan"},{"type":"paragraph","runs":[{"text":"Leave on "},{"text":'
    + '"Friday","bold":true}]}]}',
  docx: '{"specVersion":1,"format":"docx","title":"Cover letter","blocks":'
    + '[{"type":"paragraph","runs":[{"text":"Dear team,"}]},{"type":"list",'
    + '"ordered":false,"items":[{"runs":[{"text":"Experience"}]}]}]}',
  pptx: '{"specVersion":1,"format":"pptx","title":"Q3 review","aspect":'
    + '"16:9","slides":[{"layout":"title","title":"Q3 review","subtitle":'
    + '"Sales"},{"layout":"title-content","title":"Highlights","bullets":'
    + '[[{"text":"Revenue up 12%"}]],"notes":"Thank the team"}]}',
  xlsx: '{"specVersion":1,"format":"xlsx","title":"Budget","sheets":[{"name":'
    + '"Budget","freezeHeader":true,"columns":[{"header":"Item","type":'
    + '"string"},{"header":"Cost","type":"currency"}],"rows":[["Rent",1200],'
    + '["Food",400],["Total",{"formula":"SUM(B2:B3)"}]]}]}',
}

export const FORMAT_RULES: Record<DocumentFormat, string> = {
  pdf: 'pdf needs pageSize "A4" or "Letter" and blocks.',
  docx: 'docx needs blocks.',
  pptx: 'pptx needs aspect "16:9" or "4:3" and slides. Slide layouts: '
    + 'title, title-content, section, two-column (needs columns: two block '
    + 'arrays) and image (needs image {fileId, alt}, or images: 2-4 side '
    + 'by side); at most 12 bullets '
    + '(each a runs array) per slide, 60 slides, optional notes.',
  xlsx: 'xlsx needs sheets {name, columns:[{header, type}], rows}. Column '
    + 'types: string, number, integer, currency, percent, date, boolean. A '
    + 'number shows as entered (8, 0.5), currency always with two '
    + 'decimals (8.00), integer rounded to a whole number. A '
    + 'cell is a string, number, boolean, null, {"date":"2026-11-08"} or '
    + '{"formula":"SUM(B2:B9)"}: A1 references (row 1 is the header), also '
    + 'to another sheet of the same workbook (Rates!B2, \'My sheet\'!A1:B9), '
    + 'plain functions such as SUM, AVERAGE, MIN, MAX, COUNT, ROUND, IF, '
    + 'VLOOKUP, no other workbooks and no 3D ranges. A row may be '
    + 'shorter than the columns. Sheet names: at most 31 characters, '
    + 'unique, none of [ ] : * ? / \\, not "History". Optional look: '
    + 'workbook font {"family":"Arial","size":10}; column width in '
    + 'characters; sheet rowHeight in points; sheet rowStyles [{"rows":[1,'
    + '88],"bold":true,"fill":"#F3F3F3","color?","italic?","height?"}] with '
    + 'sheet row numbers (row 1 is the header). To match an attached '
    + 'workbook, copy its Formatting line into these fields.',
}

export const BLOCKS_DESCRIPTION = 'Blocks for pdf and docx: {"type":"heading",'
  + '"level":1-4,"text"}, {"type":"paragraph","runs":[...],"align?"}, '
  + '{"type":"list","ordered":bool,"items":[{"runs":[...],"children?":'
  + '[...]}]} (three levels at most), {"type":"table","header":bool,'
  + '"columns":[{"text","align?"}],"rows":[[runs,...]]} (every row has one '
  + 'runs array per column), {"type":"image","fileId","alt","widthPercent":'
  + '10-100}, {"type":"imageRow","images":[{"fileId","alt"}],'
  + '"widthPercent?"} (2-4 images side by side), {"type":"quote","runs"}, {"type":"code","text","language?"}, '
  + '{"type":"pageBreak"}. A run is {"text","bold?","italic?","underline?",'
  + '"code?","link?":{"href"}}.'

const BLOCK_FORMATS: readonly DocumentFormat[] = ['pdf', 'docx']

function createToolError(code: string, message: string) {
  return createError({
    message,
    status: 400,
    code,
    why: message,
  })
}

function formatEnabledFormats(formats: readonly DocumentFormat[]): string {
  return formats.map(format => DOCUMENT_FORMAT_LABELS[format]).join(', ')
}

function describeSpecIssues(
  issues: readonly { path: string, message: string }[],
): string {
  return issues.map((issue) => {
    return `${issue.path}: ${issue.message}`
  }).join('; ')
}

function readFormat(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) {
    return undefined
  }

  return (value as Record<string, unknown>).format
}

/**
 * Which format a document gets when the user names none, so the same request
 * never gives a PDF once and a DOCX the next time (BES-529). DOCX stays
 * editable and saves as a PDF in any word processor; a PDF cannot go back.
 */
const DEFAULT_FORMAT_RULE = [
  'Format: use the one the user names. When they name none, a text',
  'document (with or without images) is docx, a table of data to work with',
  'is xlsx and slides are pptx. Use pdf only when the user asks for a PDF',
  'or says the document is final as it is (to print, sign or send',
  'unchanged). Do not ask which format; pick by this rule and name the',
  'format in your reply.',
].join(' ')

/**
 * The step a PDF with images asks for in its own tool result (BES-575):
 * models skip the same rule in the tool description, and a result read
 * right after the call is much harder to miss.
 */
export function buildRenderedCheckStep(documentId: string): string {
  return `Before you reply, call ${DOCUMENT_READ_TOOL_NAME} with documentId `
    + `"${documentId}" and view: true, look at every page, and make a new `
    + 'version if an image sits under the wrong text or a page looks off. '
    + 'Do not tell the user the document is done before this check.'
}

/**
 * The tool description for the formats the user may create. It carries the
 * rules the model most often breaks and one compact example per enabled
 * format, and stays well under the 1,500 token budget of the ticket.
 */
export function buildDocumentToolDescription(
  enabledFormats: readonly DocumentFormat[],
  options: {
    canRead?: boolean
    canViewImages?: boolean
    canViewRendered?: boolean
  } = {},
): string {
  const formats = DOCUMENT_FORMATS.filter((format) => {
    return enabledFormats.includes(format)
  })
  const hasBlockFormat = formats.some(format => BLOCK_FORMATS.includes(format))

  return [
    `Create a downloadable document (${formatEnabledFormats(formats)}) from`,
    'a structured spec. Use it only when the user asks for a file such as a',
    'report, letter, CV, deck, spreadsheet or PDF; answer everything else',
    'in the reply. The user sees a document card under your reply and',
    'downloads the file from it, so never paste links, file ids or the',
    'content again: add one or two sentences after this tool returned.',
    'Call it at most',
    `${DOCUMENT_MAX_CALLS_PER_TURN} times per reply, and never twice for the`,
    'same file: one call makes one document.',
    formats.includes('docx') ? DEFAULT_FORMAT_RULE : '',
    'Keep it concise: only what was asked, no filler. Write in the user\'s',
    'language (Cyrillic and Latin both work) and set `language` as a BCP 47',
    'tag such as "en" or "uk". Every spec has a format and a title of at',
    'most 200 characters; specVersion is optional and defaults to 1. Text',
    'is plain: no HTML or Markdown inside it, no control characters; use',
    'runs for bold, italic, underline, code and links. Links are https: or',
    'mailto: only. Images only by the `fileId` of a PNG, JPEG or WebP file,',
    'at most 20: take it from an "Attached image ... (file_id: ...)" line for',
    'an image the user attached, or from a "Files made in this reply" line',
    'for one made in this chat; never URLs or data URIs. WebP and very large',
    'images are converted automatically.',
    options.canViewImages
      ? `Before you place images, call ${VIEW_IMAGES_TOOL_NAME} with their `
      + 'file ids to '
      + 'see what each one shows, so every image goes next to the text it '
      + 'belongs to; never place images by their file names alone.'
      : '',
    options.canViewRendered && formats.includes('pdf')
      ? `After a PDF with images, call ${DOCUMENT_READ_TOOL_NAME} with `
      + 'view: true to look at the rendered pages and fix what is off before '
      + 'you tell the user it is done.'
      : '',
    'This tool makes new files with text, tables, lists, images and',
    'formulas on any model, so prefer it for a new document and never tell',
    'the user a new spreadsheet or PDF needs Run code. Run code, when it is',
    'on, is for editing or reading an attached file, charts and data work.',
    'Optional `theme`: {"font"?:"sans"|"serif","accent"?:"neutral"|"blue"|'
    + '"green"|"orange"|"violet"}; both fields are optional and a missing one',
    'falls back to "sans" or "neutral".',
    'Editing: a new version is how you edit a document. When the user',
    'asks to change, fix, add to, remove from or put something into a',
    'document made in this chat, even without saying "version", never make',
    options.canRead === false
      ? 'a separate document: call this tool with the whole changed spec and '
      + '`revisionOf` set to its id, but only when its full content is in '
      + 'this chat; otherwise ask the user for the content. It saves the '
      + 'next version of the'
      : 'a separate document and never say you cannot edit it: call '
        + 'read_document with its id, then call this tool with the whole '
        + 'changed spec and `revisionOf` set to that id. It saves the next '
        + 'version of the',
    'same document. Leave `revisionOf`',
    'out only when the user asks for a new, separate document.',
    hasBlockFormat ? BLOCKS_DESCRIPTION : '',
    ...formats.map(format => FORMAT_RULES[format]),
    'Examples:',
    ...formats.map(format => `${format}: ${FORMAT_EXAMPLES[format]}`),
  ].filter(Boolean).join(' ')
}

const SPEC_SHAPE_RESERVED_KEYS = ['format', 'specVersion']

function collectFormatKeys(
  options: readonly SpecOption[],
): Record<string, readonly string[]> {
  const keysByFormat: Record<string, readonly string[]> = {}

  for (const option of options) {
    keysByFormat[option.shape.format.value] = Object.keys(option.shape)
  }

  return keysByFormat
}

const SPEC_KEYS_BY_FORMAT = collectFormatKeys(documentSpecSchema.options)

function isEmptyToolValue(value: unknown): boolean {
  return value === null || (Array.isArray(value) && value.length === 0)
}

/**
 * Providers that see one flat object with optional per-format properties
 * sometimes fill the properties of other formats with null or an empty
 * array. Those placeholders are dropped before the strict validation; any
 * real value of a foreign property is still rejected by the spec schema. A
 * missing `specVersion` becomes the current version: the model cannot know it.
 */
function dropUnusedPlaceholders(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return input
  }

  const record = input as Record<string, unknown>
  const ownKeys = SPEC_KEYS_BY_FORMAT[String(record.format)]
  const cleaned: Record<string, unknown> = {}

  for (const [key, value] of Object.entries(record)) {
    const isForeignKey = ownKeys !== undefined && !ownKeys.includes(key)

    if (value === null && !SPEC_SHAPE_RESERVED_KEYS.includes(key)) {
      continue
    }

    if (isForeignKey && isEmptyToolValue(value)) {
      continue
    }

    cleaned[key] = value
  }

  if (cleaned.specVersion === undefined || cleaned.specVersion === null) {
    cleaned.specVersion = DOCUMENT_SPEC_VERSION
  }

  return cleaned
}

/**
 * The advertised input schema for the enabled formats: one plain object with
 * a required `format` enum narrowed to the enabled formats and the fields of
 * every enabled format as optional properties. A top-level union is not
 * sent: Anthropic requires `type: "object"` at the root, and several other
 * providers reject or mishandle a root `oneOf`. The strict per-format
 * validation stays in `checkDocumentSpecInput`, which runs in the tool's
 * `validate` and again in `execute`.
 */
export function buildDocumentToolInputSchema(
  enabledFormats: readonly DocumentFormat[],
): z.ZodType {
  const options = documentSpecSchema.options.filter((option: SpecOption) => {
    return enabledFormats.includes(option.shape.format.value)
  })
  const commonKeys = Object.keys(options[0]!.shape).filter((key) => {
    return options.every(option => key in option.shape)
  })
  const shape: Record<string, z.ZodType> = {
    specVersion: options[0]!.shape.specVersion.optional(),
    format: z.enum(options.map(option => option.shape.format.value) as [
      DocumentFormat,
      ...DocumentFormat[],
    ]),
  }

  for (const option of options) {
    for (const [key, value] of Object.entries(option.shape)) {
      if (SPEC_SHAPE_RESERVED_KEYS.includes(key) || key in shape) {
        continue
      }

      shape[key] = commonKeys.includes(key)
        ? value as z.ZodType
        : (value as z.ZodType).optional()
    }
  }

  return z.object(shape)
}

type JsonSchemaNode = Record<string, unknown>

function isJsonSchemaNode(value: unknown): value is JsonSchemaNode {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sanitizeSchemaNode(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(sanitizeSchemaNode)
  }

  if (!isJsonSchemaNode(node)) {
    return node
  }

  const sanitized: JsonSchemaNode = {}

  for (const [key, value] of Object.entries(node)) {
    if (key === 'additionalItems') {
      continue
    }

    if (key === 'oneOf') {
      sanitized.anyOf = sanitizeSchemaNode(value)

      continue
    }

    if (key === 'items' && Array.isArray(value)) {
      sanitized.items = sanitizeSchemaNode(value[0])

      continue
    }

    sanitized[key] = sanitizeSchemaNode(value)
  }

  if ('const' in sanitized && typeof sanitized.type === 'string') {
    sanitized.enum = [sanitized.const]
    delete sanitized.const
  }

  return sanitized
}

/**
 * Reduces the JSON schema of the tool input to the subset every provider
 * accepts: `oneOf` becomes `anyOf`, a `const` becomes a one-value `enum`,
 * and a fixed-length tuple (the two slide columns share one item schema)
 * becomes an array with `minItems` and `maxItems`, because array-valued
 * `items` is rejected by Anthropic and Gemini. Validation does not depend
 * on this schema: it only guides the model.
 */
export function toProviderSafeJsonSchema(
  jsonSchemaValue: unknown,
): Record<string, unknown> {
  return sanitizeSchemaNode(jsonSchemaValue) as Record<string, unknown>
}

/**
 * Validates a model-written spec against the enabled formats and the spec
 * bounds. The message lists JSON paths and rule messages only, never the
 * document text, so it is safe to return to the model and to log.
 */
export function checkDocumentSpecInput(
  rawInput: unknown,
  enabledFormats: readonly DocumentFormat[],
): DocumentSpecCheck {
  const input = dropUnusedPlaceholders(rawInput)
  const requestedFormat = readFormat(input)
  const isDisabledFormat = typeof requestedFormat === 'string'
    && (DOCUMENT_FORMATS as readonly string[]).includes(requestedFormat)
    && !enabledFormats.includes(requestedFormat as DocumentFormat)

  if (isDisabledFormat) {
    return {
      ok: false,
      code: DOCUMENT_TOOL_ERROR_CODES.formatDisabled,
      message: `The ${requestedFormat} format is not available. No document `
        + `was created. Use one of: ${enabledFormats.join(', ')}, or tell the `
        + 'user this format is unavailable.',
    }
  }

  const parsed = parseDocumentSpec(input)

  if (parsed.ok) {
    return { ok: true, spec: parsed.spec }
  }

  return {
    ok: false,
    code: DOCUMENT_TOOL_ERROR_CODES.invalidInput,
    message: `Invalid document spec. ${describeSpecIssues(parsed.issues)}. `
      + 'No document was created. Fix these fields and call '
      + `\`${DOCUMENT_TOOL_NAME}\` again, or tell the user it could not be `
      + 'created.',
    issues: parsed.issues,
  }
}

/**
 * Takes `revisionOf` off the tool input before the strict spec validation,
 * which rejects unknown keys. A null or empty value means a new document.
 */
export function splitRevisionOf(rawInput: unknown): {
  revisionOf: string | null
  specInput: unknown
} {
  if (
    typeof rawInput !== 'object'
    || rawInput === null
    || Array.isArray(rawInput)
    || !('revisionOf' in rawInput)
  ) {
    return { revisionOf: null, specInput: rawInput }
  }

  const { revisionOf, ...specInput } = rawInput as Record<string, unknown>
  const trimmed = typeof revisionOf === 'string' ? revisionOf.trim() : ''

  return {
    revisionOf: trimmed
      ? trimmed.slice(0, REVISION_OF_MAX_CHARACTERS)
      : null,
    specInput,
  }
}

export function toDocumentStats(spec: DocumentSpec): DocumentStats {
  const summary = summarizeSpec(spec)

  return {
    pages: summary.pages,
    slides: summary.slides,
    sheets: summary.sheets,
    cells: summary.cells,
    images: summary.images,
  }
}

export function withSpecStats(
  stats: RenderSuccess['stats'],
  spec: DocumentSpec,
): RenderSuccess['stats'] {
  if (spec.format !== 'docx' || stats.blocks !== undefined) {
    return stats
  }

  return { ...stats, blocks: spec.blocks.length }
}

/**
 * Builds the `create_document` chat tool. The tool stores the spec (R2 plus
 * a `documents` row) and returns the document id and stats; the browser
 * renders the file afterwards. At most `DOCUMENT_MAX_CALLS_PER_TURN` calls
 * count per send: the counter is taken before the first `await`, so calls
 * that run in parallel cannot exceed it. Images must be PNG, JPEG or WebP
 * files of the user; the render converts WebP. Errors are thrown as tool
 * errors with a message the model can act on.
 */
export function createDocumentTool(input: CreateDocumentToolInput): ToolSet {
  const enabledFormats = DOCUMENT_FORMATS.filter((format) => {
    return input.enabledFormats.includes(format)
  })
  let calls = 0
  let created = 0
  let renderedChecksAsked = 0

  function asksForRenderedCheck(
    format: DocumentFormat,
    imageCount: number,
  ): boolean {
    if (!input.canViewRendered || format !== 'pdf' || imageCount === 0) {
      return false
    }

    const used = Math.max(
      input.viewBudget?.used ?? 0,
      renderedChecksAsked,
    )

    if (used >= DOCUMENT_VIEW_PER_SEND) {
      return false
    }

    renderedChecksAsked += 1

    return true
  }
  let rejected = 0

  function logCounts(extra: Record<string, unknown> = {}): void {
    input.logger.set({
      attributes: {
        documents: { tool: { calls, created, rejected, ...extra } },
      },
    })
  }

  function reject(code: string, message: string): never {
    rejected += 1
    logCounts({ lastError: code })

    throw createToolError(code, message)
  }

  const inputSchema = (
    buildDocumentToolInputSchema(enabledFormats) as z.ZodObject<z.ZodRawShape>
  ).extend({
    revisionOf: z.string().max(REVISION_OF_MAX_CHARACTERS).optional()
      .describe('Id of a document from this chat to save a new version of'),
  })

  async function resolveRevisionBase(
    revisionOf: string,
    format: DocumentFormat,
  ): Promise<DocumentRow> {
    const base = await getChatScopedDocument(input.db, {
      userId: input.userId,
      chatId: input.chatId,
      documentId: revisionOf,
    })

    if (!base) {
      reject(
        DOCUMENT_TOOL_ERROR_CODES.unknownDocument,
        `Unknown document id in revisionOf: ${revisionOf}. No document was `
        + 'created. Use the id of a document from this chat, or leave '
        + 'revisionOf out to create a new document.',
      )
    }

    if (base.format !== format) {
      reject(
        DOCUMENT_TOOL_ERROR_CODES.formatMismatch,
        `The document ${revisionOf} is a ${DOCUMENT_FORMAT_LABELS[base.format]}`
        + ` and a new version must keep that format. No document was created. `
        + 'Keep the format, or leave revisionOf out to create a new document '
        + 'in another format.',
      )
    }

    return base
  }

  const pendingByInput = new Map<string, Promise<DocumentToolOutput>>()

  /**
   * A model sometimes sends the very same call twice in one reply (BES-546).
   * An identical input returns the first call's result, so the user gets one
   * document and the call does not count against the turn limit. A failed
   * call is forgotten, so the model can retry it.
   */
  function runOncePerInput(
    run: (toolInput: DocumentToolInput) => Promise<DocumentToolOutput>,
  ) {
    return (toolInput: DocumentToolInput): Promise<DocumentToolOutput> => {
      const key = JSON.stringify(toolInput)
      const existing = pendingByInput.get(key)

      if (existing) {
        return existing
      }

      const pending = run(toolInput)

      pendingByInput.set(key, pending)
      pending.catch(() => {
        pendingByInput.delete(key)
      })

      return pending
    }
  }

  return {
    [DOCUMENT_TOOL_NAME]: withFollowUpTurn(tool({
      description: buildDocumentToolDescription(enabledFormats, {
        canRead: input.canRead,
        canViewImages: input.canViewImages,
        canViewRendered: input.canViewRendered,
      }),
      inputSchema: jsonSchema<DocumentToolInput>(
        toProviderSafeJsonSchema(zodSchema(inputSchema).jsonSchema),
        {
          validate(value) {
            const { revisionOf, specInput } = splitRevisionOf(value)
            const checked = checkDocumentSpecInput(specInput, enabledFormats)

            if (checked.ok) {
              return {
                success: true,
                value: revisionOf
                  ? { ...checked.spec, revisionOf }
                  : checked.spec,
              }
            }

            rejected += 1
            logCounts({ lastError: checked.code })

            return { success: false, error: new Error(checked.message) }
          },
        },
      ),
      execute: runOncePerInput(async (toolInput) => {
        if (calls >= DOCUMENT_MAX_CALLS_PER_TURN) {
          reject(
            DOCUMENT_TOOL_ERROR_CODES.turnLimit,
            `At most ${DOCUMENT_MAX_CALLS_PER_TURN} documents can be created `
            + 'in one reply. Finish the reply and let the user ask for more.',
          )
        }

        calls += 1

        const { revisionOf, specInput } = splitRevisionOf(toolInput)
        const checked = checkDocumentSpecInput(specInput, enabledFormats)

        if (!checked.ok) {
          reject(checked.code, checked.message)
        }

        const validSpec = checked.spec
        const base = revisionOf
          ? await resolveRevisionBase(revisionOf, validSpec.format)
          : null
        const imageIds = collectImageIds(validSpec)

        if (imageIds.length > 0) {
          const resolved = await resolveOwnedImageFiles(
            input.db,
            input.userId,
            imageIds,
            {
              spaceId: input.organizationId,
              allowGoogleContent: input.isGoogleDerived?.() === true,
            },
          )

          if (resolved.missingIds.length > 0) {
            reject(
              DOCUMENT_TOOL_ERROR_CODES.unknownImage,
              `Unknown image fileId: ${resolved.missingIds.join(', ')}. No `
              + 'document was created. Use only ids of PNG, JPEG or WebP files '
              + 'the user attached or that were generated in this chat, or '
              + 'leave the image out.',
            )
          }
        }

        const stats = toDocumentStats(validSpec)

        try {
          await assertStorageAvailable({
            userId: input.userId,
            additionalBytes: 1,
            db: input.db,
          })

          const isGoogleDerived = input.isGoogleDerived?.() === true
            || Boolean(base?.googleDerivedAt)
          const rootDocumentId = base ? getDocumentRootId(base) : null

          async function insertVersion(): Promise<DocumentRow> {
            const revision = rootDocumentId
              ? await getNextDocumentRevision(input.db, {
                userId: input.userId,
                rootDocumentId,
              })
              : null

            return createDocument(input.db, {
              userId: input.userId,
              organizationId: input.organizationId,
              format: validSpec.format,
              title: validSpec.title,
              createdVia: 'chat',
              aiGenerated: true,
              originChatId: input.chatId,
              originMessagePublicId: input.assistantMessageId,
              originProvider: input.provider ?? null,
              originModel: input.modelId ?? null,
              specVersion: validSpec.specVersion,
              stats,
              specJson: JSON.stringify(validSpec),
              googleDerivedAt: isGoogleDerived ? new Date() : null,
              rootDocumentId: rootDocumentId ?? undefined,
              revision,
            })
          }

          let row: DocumentRow

          try {
            row = await insertVersion()
          } catch (exception) {
            if (!rootDocumentId || !isRevisionConflictError(exception)) {
              throw exception
            }

            row = await insertVersion()
          }

          created += 1
          logCounts({
            format: validSpec.format,
            ...(row.revision ? { revision: row.revision } : {}),
          })

          return {
            documentId: row.id,
            format: validSpec.format,
            title: validSpec.title,
            specVersion: validSpec.specVersion,
            stats,
            ...(row.rootDocumentId && row.revision
              ? { rootDocumentId: row.rootDocumentId, revision: row.revision }
              : {}),
            ...(asksForRenderedCheck(validSpec.format, imageIds.length)
              ? { nextStep: buildRenderedCheckStep(row.id) }
              : {}),
          } satisfies DocumentToolOutput
        } catch (exception) {
          rejected += 1

          if (isStorageFullError(exception)) {
            logCounts({ lastError: DOCUMENT_TOOL_ERROR_CODES.storageFull })

            throw createToolError(
              DOCUMENT_TOOL_ERROR_CODES.storageFull,
              `${describeStorageFullForModel(exception)} No document was `
              + 'created.',
            )
          }

          logCounts({
            lastError: DOCUMENT_TOOL_ERROR_CODES.writeFailed,
            writeError: exceptionMessage(exception),
          })

          throw createToolError(
            DOCUMENT_TOOL_ERROR_CODES.writeFailed,
            'The document could not be saved. Tell the user to try again '
            + 'later.',
          )
        }
      }),
    })),
  }
}
