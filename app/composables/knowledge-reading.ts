import { parseError } from 'evlog'
import type { KnowledgeItem } from '#shared/types/project-knowledge.d'
import type {
  KnowledgeReadingResponse,
} from '#shared/utils/project-knowledge-reading'
import {
  KNOWLEDGE_CUT_PAGE_NOTE,
  KNOWLEDGE_READING,
  assembleKnowledgeReadingText,
  canReadKnowledgeItemWithModel,
  getKnowledgeReadingKind,
} from '#shared/utils/project-knowledge-reading'
import type {
  KnowledgeReadingModel,
  KnowledgeReadingRun,
} from '~/types/knowledge-ui.d'
import type { ProjectKnowledgeOutcome } from '~/types/project-knowledge.d'
import type { KnowledgePageImages } from '~/utils/knowledge-page-images'

interface ReadingSession {
  item: KnowledgeItem
  source: KnowledgePageImages | null
  pages: Map<number, string>
  controller: AbortController
}

interface KnowledgeReadingOptions {
  projectId: MaybeRefOrGetter<string>
  model: MaybeRefOrGetter<KnowledgeReadingModel>
  saveText: (
    itemId: string,
    text: string,
  ) => Promise<ProjectKnowledgeOutcome<KnowledgeItem>>
  onSaved?: (item: KnowledgeItem) => void
}

function addCost(
  total: number | null,
  cost: number | null,
): number | null {
  return total === null || cost === null ? null : total + cost
}

/**
 * One "Read with a model" run at a time (BES-219). The browser fetches the
 * original, turns its pages into pictures and sends them in small groups to
 * the user's own model; the text is saved when every page is read. A stopped
 * or failed run pauses and keeps what was read, so the user pays for no page
 * twice: it can go on, be saved as it is or be discarded. The run lives where
 * this composable is called, so it does not end when the item sheet closes.
 */
export function useKnowledgeReading(options: KnowledgeReadingOptions) {
  const { handleConsentError } = useLegalConsent()
  const run = shallowRef<KnowledgeReadingRun | null>(null)

  let session: ReadingSession | null = null

  const isWorking = computed<boolean>(() => {
    return run.value !== null && run.value.phase !== 'paused'
  })

  function patchRun(patch: Partial<KnowledgeReadingRun>): void {
    if (run.value) {
      run.value = { ...run.value, ...patch }
    }
  }

  function itemUrl(itemId: string): string {
    const projectId = encodeURIComponent(toValue(options.projectId))

    return `/api/v1/projects/${projectId}/knowledge/items/`
      + encodeURIComponent(itemId)
  }

  function endSession(): void {
    const ended = session

    session = null
    run.value = null
    ended?.controller.abort()
    ended?.source?.close().catch(() => {})
  }

  async function openSource(
    current: ReadingSession,
  ): Promise<KnowledgePageImages> {
    if (current.source) {
      return current.source
    }

    const blob = await $fetch<Blob>(`${itemUrl(current.item.id)}/original`, {
      responseType: 'blob',
      signal: current.controller.signal,
    })
    const source = await openKnowledgePageImages(
      blob,
      getKnowledgeReadingKind(current.item),
    )

    if (session !== current) {
      await source.close()

      throw new DOMException('Reading aborted', 'AbortError')
    }

    current.source = source

    return source
  }

  function listMissingPages(current: ReadingSession): number[] {
    const totalPages = current.source?.totalPages ?? 0

    return Array.from({ length: totalPages }, (_, index) => index + 1)
      .filter(page => !current.pages.has(page))
  }

  async function readGroup(
    current: ReadingSession,
    source: KnowledgePageImages,
    group: number[],
  ): Promise<void> {
    const { signal } = current.controller
    const pages: Array<{ page: number, image: string }> = []

    for (const page of group) {
      signal.throwIfAborted()
      pages.push({ page, image: await source.renderPage(page) })
    }

    signal.throwIfAborted()

    const model = toValue(options.model)
    const response = await $fetch<KnowledgeReadingResponse>(
      `${itemUrl(current.item.id)}/read`,
      {
        method: 'POST',
        body: {
          modelId: model.modelId,
          gatewayId: model.gatewayId,
          pages,
        },
        signal,
        retry: 0,
      },
    )

    if (session !== current) {
      return
    }

    for (const result of response.pages) {
      if (result.text === null) {
        continue
      }

      current.pages.set(
        result.page,
        result.isCut
          ? `${result.text}\n\n${KNOWLEDGE_CUT_PAGE_NOTE}`
          : result.text,
      )
    }

    patchRun({
      readPages: current.pages.size,
      hasText: [...current.pages.values()].some(text => text.length > 0),
      costUsd: addCost(run.value?.costUsd ?? null, response.costUsd),
    })
  }

  async function runSession(current: ReadingSession): Promise<void> {
    try {
      patchRun({ phase: 'opening', error: null })

      const source = await openSource(current)

      patchRun({ phase: 'reading', totalPages: source.totalPages })

      const missingPages = listMissingPages(current)

      for (
        let index = 0;
        index < missingPages.length;
        index += KNOWLEDGE_READING.pagesPerRequest
      ) {
        await readGroup(
          current,
          source,
          missingPages.slice(index, index + KNOWLEDGE_READING.pagesPerRequest),
        )
      }
    } catch (exception) {
      if (session !== current) {
        return
      }

      if (current.controller.signal.aborted) {
        patchRun({ phase: 'paused' })

        return
      }

      await handleConsentError(exception)
      patchRun({ phase: 'paused', error: parseError(exception) })

      return
    }

    if (session !== current) {
      return
    }

    if (listMissingPages(current).length > 0) {
      patchRun({ phase: 'paused' })

      return
    }

    await save()
  }

  /** Starts a run. Only one can be open: a second start does nothing. */
  async function start(item: KnowledgeItem): Promise<void> {
    if (session || !canReadKnowledgeItemWithModel(item)) {
      return
    }

    session = {
      item,
      source: null,
      pages: new Map(),
      controller: new AbortController(),
    }
    run.value = {
      itemId: item.id,
      itemName: getKnowledgeItemName(item),
      kind: getKnowledgeReadingKind(item),
      phase: 'opening',
      totalPages: null,
      readPages: 0,
      hasText: false,
      costUsd: 0,
      error: null,
    }

    await runSession(session)
  }

  /** Reads the pages that are still missing, with the model picked now. */
  async function resume(): Promise<void> {
    if (!session || run.value?.phase !== 'paused') {
      return
    }

    session.controller = new AbortController()

    await runSession(session)
  }

  /** Pauses the run. The pages of the request on its way are lost. */
  function stop(): void {
    session?.controller.abort()
  }

  /** Saves what was read. Pages that are missing say so in the text. */
  async function save(): Promise<void> {
    const current = session

    if (!current) {
      return
    }

    const text = assembleKnowledgeReadingText({
      kind: getKnowledgeReadingKind(current.item),
      totalPages: current.source?.totalPages ?? 0,
      pages: current.pages,
    })

    if (text.length === 0) {
      patchRun({
        phase: 'paused',
        error: parseError(new Error('The model found no text in this file')),
      })

      return
    }

    patchRun({ phase: 'saving', error: null })

    const outcome = await options.saveText(current.item.id, text)

    if (session !== current) {
      return
    }

    if (!outcome.ok) {
      patchRun({ phase: 'paused', error: outcome.parsed })

      return
    }

    endSession()
    options.onSaved?.(outcome.result)
  }

  useEventListener('beforeunload', (event) => {
    if (run.value) {
      event.preventDefault()
    }
  })

  watch(() => toValue(options.projectId), endSession)

  onScopeDispose(endSession)

  return {
    run: readonly(run),
    isWorking,
    start,
    resume,
    stop,
    save,
    discard: endSession,
  }
}
