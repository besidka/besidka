type PublicConfig = Record<string, unknown>

const PRICING_FALLBACK = 'see your provider\'s pricing'
const SANDBOX_DISCLAIMER = 'The provider runs the code; Besidka never '
  + 'executes it.'

function readPositiveNumber(value: unknown): number | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return undefined
  }

  if (typeof value === 'string' && value.trim() === '') {
    return undefined
  }

  const parsed = Number(value)

  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function formatUsd(amount: number): string {
  return `$${amount}`
}

function formatCount(amount: number): string {
  return amount.toLocaleString('en-US')
}

function getAnthropicNote(config: PublicConfig, keyText: string): string {
  const hourlyRate = readPositiveNumber(
    config.anthropicCodeExecutionCostPerHourUsd,
  )
  const freeHours = readPositiveNumber(
    config.anthropicCodeExecutionFreeHoursPerMonth,
  )
  const rateText = hourlyRate === undefined
    ? `(${PRICING_FALLBACK})`
    : `at ${formatUsd(hourlyRate)} per hour`
  const freeText = freeHours === undefined
    ? ''
    : ` after ${formatCount(freeHours)} free hours a month for your `
      + 'organization'

  return `Runs in Anthropic's sandbox on ${keyText}. Anthropic bills `
    + `container time ${rateText}${freeText}, with a 5-minute minimum, and `
    + 'bills attached files even if no code runs. Free hours depend on '
    + 'your organization.'
}

function getOpenAiNote(config: PublicConfig, keyText: string): string {
  const sessionRate = readPositiveNumber(
    config.openaiCodeInterpreterCostPerSessionUsd,
  )
  const billing = sessionRate === undefined
    ? `bills container sessions separately from tokens (${PRICING_FALLBACK})`
    : `bills about ${formatUsd(sessionRate)} per container session (1 GB, up `
      + 'to 20 minutes), separate from tokens'

  return `Runs in OpenAI's sandbox on ${keyText}. OpenAI ${billing}.`
}

const GOOGLE_NOTE = 'There is no extra charge beyond tokens. On a free key '
  + 'outside the EEA, Switzerland and the UK, files you attach may be used '
  + 'by Google and read by reviewers.'

/**
 * What Run code costs, where it runs and whose key pays on this provider,
 * shown before the user turns it on: in the composer and on the request card
 * of `request_run_code`. Rates come from the public runtime config.
 */
export function getCodeExecutionNote(
  providerId: string | null | undefined,
  config: PublicConfig,
  isOrganizationKey: boolean = false,
): string {
  const owner = isOrganizationKey ? 'the organization\'s' : 'your'
  const keyText = `${owner} API key`
  const providerNote = providerId === 'anthropic'
    ? getAnthropicNote(config, keyText)
    : providerId === 'openai'
      ? getOpenAiNote(config, keyText)
      : providerId === 'google'
        ? `Runs in Google's sandbox on ${owner} Gemini key. ${GOOGLE_NOTE}`
        : `Runs in the provider's sandbox on ${keyText}. See the `
          + 'provider\'s pricing.'

  return `${providerNote} ${SANDBOX_DISCLAIMER}`
}
