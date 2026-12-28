<template>
  <div
    role="alert"
    class="alert alert-soft alert-info !items-start mb-6"
    data-testid="search-providers-info"
  >
    <Icon
      name="lucide:info"
      size="20"
      class="mt-0.5 shrink-0"
    />
    <div class="grid gap-2 text-sm">
      <p>
        Models without built-in web search can search through Besidka
        with a Brave or Exa key if they support tool calling — models
        with native search keep using their own. One search provider
        runs per message, and {{ payerText }}. Exa
        searches at Lite, Auto (default) or Deep, chosen in the chat's web
        search menu.
      </p>
      <p class="font-semibold">
        Pricing per 1,000 searches
      </p>
      <div class="overflow-x-auto">
        <table class="table table-xs">
          <thead>
            <tr>
              <th>Search</th>
              <th>Price</th>
              <th>Free allowance</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in byokPricingRows"
              :key="row.name"
            >
              <td>{{ row.name }}</td>
              <td>{{ row.price }}</td>
              <td>{{ row.freeAllowance }}</td>
            </tr>
          </tbody>
          <tbody class="border-t border-base-300">
            <tr
              v-for="row in builtInPricingRows"
              :key="row.name"
            >
              <td>{{ row.name }}</td>
              <td>{{ row.price }}</td>
              <td class="whitespace-normal">{{ row.freeAllowance }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="text-xs opacity-75">
        List prices as of December 2026 and may change. Besidka
        estimates Gemini search at list price from the first query, which
        has matched real Google invoices more closely than the documented
        allowance. DeepSeek and Kimi charge only for searches that return
        results.
      </p>
    </div>
  </div>
</template>

<script setup lang="ts" vapor>
import type { KeyPlaceOwner } from '~/composables/key-place'

const props = withDefaults(defineProps<{
  /** Whose keys the page shows. */
  owner?: KeyPlaceOwner
}>(), {
  owner: 'person',
})

const PAYER_TEXTS: Record<KeyPlaceOwner, string> = {
  person: 'you\'re billed by the provider on your own key',
  organization: 'the provider bills it to the organization\'s key',
  site: 'the provider bills it to the site\'s key',
}

const payerText = computed<string>(() => PAYER_TEXTS[props.owner])

interface SearchPricingRow {
  name: string
  price: string
  freeAllowance: string
}

function formatRatePerThousandUsd(
  value: string | number | undefined,
): string {
  const parsed = parseRatePerThousandUsd(value)

  return parsed === undefined ? '—' : `$${parsed}`
}

const {
  braveSearchCostPerThousandRequestsUsd,
  exaLiteSearchCostPerThousandRequestsUsd,
  exaSearchCostPerThousandRequestsUsd,
  exaDeepSearchCostPerThousandRequestsUsd,
  anthropicWebSearchCostPerThousandSearchesUsd,
  openaiWebSearchCostPerThousandCallsUsd,
  deepseekSearchCostPerThousandRequestsUsd,
  googleSearchCostPerThousandQueriesUsd,
  googleSearchCostPerThousandGroundedPromptsUsd,
  xaiWebSearchCostPerThousandCallsUsd,
  moonshotSearchCostPerThousandRequestsUsd,
  qwenWebSearchCostPerThousandCallsUsd,
} = useRuntimeConfig().public

const geminiFreeAllowanceCopy = {
  gemini3: 'Paid billing only (not on the free tier). Documented: 5,000 '
    + 'queries / month, shared by Gemini 3 and newer. In practice Google '
    + 'may bill from the first query.',
  geminiFlashLite: '1,500 prompts / day free on paid billing, 500 / day on '
    + 'the free tier. Only for Google projects that used Gemini 2.5 before.',
}

const byokPricingRows: SearchPricingRow[] = [
  {
    name: 'Brave Search',
    price: formatRatePerThousandUsd(braveSearchCostPerThousandRequestsUsd),
    freeAllowance: '$5 credit / month (card required)',
  },
  {
    name: 'Exa Lite',
    price: formatRatePerThousandUsd(exaLiteSearchCostPerThousandRequestsUsd),
    freeAllowance: '$10 credit / month (no card)',
  },
  {
    name: 'Exa Auto (default)',
    price: formatRatePerThousandUsd(exaSearchCostPerThousandRequestsUsd),
    freeAllowance: 'Same credit',
  },
  {
    name: 'Exa Deep',
    price: formatRatePerThousandUsd(exaDeepSearchCostPerThousandRequestsUsd),
    freeAllowance: 'Same credit',
  },
]

const builtInPricingRows: SearchPricingRow[] = [
  {
    name: 'Gemini 3 and newer built-in',
    price: formatRatePerThousandUsd(googleSearchCostPerThousandQueriesUsd),
    freeAllowance: geminiFreeAllowanceCopy.gemini3,
  },
  {
    name: 'Gemini 2.5 Flash-Lite built-in',
    price: formatRatePerThousandUsd(
      googleSearchCostPerThousandGroundedPromptsUsd,
    ),
    freeAllowance: geminiFreeAllowanceCopy.geminiFlashLite,
  },
  {
    name: 'Anthropic built-in',
    price: formatRatePerThousandUsd(
      anthropicWebSearchCostPerThousandSearchesUsd,
    ),
    freeAllowance: '—',
  },
  {
    name: 'OpenAI built-in',
    price: formatRatePerThousandUsd(openaiWebSearchCostPerThousandCallsUsd),
    freeAllowance: '—',
  },
  {
    name: 'DeepSeek built-in',
    price: formatRatePerThousandUsd(
      deepseekSearchCostPerThousandRequestsUsd,
    ),
    freeAllowance: '—',
  },
  {
    name: 'xAI built-in',
    price: formatRatePerThousandUsd(xaiWebSearchCostPerThousandCallsUsd),
    freeAllowance: '—',
  },
  {
    name: 'Kimi built-in (deep research)',
    price: formatRatePerThousandUsd(moonshotSearchCostPerThousandRequestsUsd),
    freeAllowance: '—',
  },
  {
    name: 'Qwen built-in',
    price: formatRatePerThousandUsd(qwenWebSearchCostPerThousandCallsUsd),
    freeAllowance: '—',
  },
]
</script>
