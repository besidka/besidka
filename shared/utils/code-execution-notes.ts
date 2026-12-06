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

function getAnthropicNote(config: PublicConfig): string {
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

  return 'Runs in Anthropic\'s sandbox on your API key. Anthropic bills '
    + `container time ${rateText}${freeText}, with a 5-minute minimum, and `
    + 'bills attached files even if no code runs. Free hours depend on '
    + 'your organization.'
}

function getOpenAiNote(config: PublicConfig): string {
  const sessionRate = readPositiveNumber(
    config.openaiCodeInterpreterCostPerSessionUsd,
  )
  const billing = sessionRate === undefined
    ? `bills container sessions separately from tokens (${PRICING_FALLBACK})`
    : `bills about ${formatUsd(sessionRate)} per container session (1 GB, up `
      + 'to 20 minutes), separate from tokens'

  return `Runs in OpenAI's sandbox on your API key. OpenAI ${billing}.`
}

const GOOGLE_NOTE = 'Runs in Google\'s sandbox on your Gemini key. There is '
  + 'no extra charge beyond tokens. On a free key outside the EEA, '
  + 'Switzerland and the UK, files you attach may be used by Google and '
  + 'read by reviewers.'

const GENERIC_NOTE = 'Runs in your provider\'s sandbox on your API key. '
  + 'See your provider\'s pricing.'

/**
 * What Run code costs and where it runs on this provider, shown before the
 * user turns it on: in the composer and on the request card of
 * `request_run_code`. Rates come from the public runtime config.
 */
export function getCodeExecutionNote(
  providerId: string | null | undefined,
  config: PublicConfig,
): string {
  const providerNote = providerId === 'anthropic'
    ? getAnthropicNote(config)
    : providerId === 'openai'
      ? getOpenAiNote(config)
      : providerId === 'google'
        ? GOOGLE_NOTE
        : GENERIC_NOTE

  return `${providerNote} ${SANDBOX_DISCLAIMER}`
}
