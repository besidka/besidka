import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import type { GatewayId } from '#shared/types/gateways.d'
import GatewayRail
  from '../../../../../app/components/ChatInput/ModelsTrigger/GatewayRail.vue'

interface GatewayRailItem {
  id: GatewayId
  label: string
  hasKey?: boolean
}

const gateways: GatewayRailItem[] = [
  { id: 'vercel', label: 'Vercel AI Gateway' },
  { id: 'openrouter', label: 'OpenRouter' },
]

function mountRail(
  props: Partial<{
    gateways: GatewayRailItem[]
    activeGatewayId: GatewayId | null
    isPending: boolean
    layout: 'popover' | 'sheet'
    showVoice: boolean
  }> = {},
) {
  return mountSuspended(GatewayRail, {
    props: {
      gateways,
      activeGatewayId: null,
      isPending: false,
      ...props,
    },
  })
}

describe('ChatInput/ModelsTrigger/GatewayRail', () => {
  it('renders one labeled button per gateway', async () => {
    const wrapper = await mountRail()
    const vercel = wrapper.get('[data-testid="models-picker-gateway-vercel"]')
    const openrouter = wrapper.get(
      '[data-testid="models-picker-gateway-openrouter"]',
    )

    expect(vercel.text()).toContain('Vercel AI Gateway')
    expect(vercel.attributes('aria-label'))
      .toBe('Browse Vercel AI Gateway models')
    expect(vercel.attributes('aria-pressed')).toBe('false')
    expect(openrouter.text()).toContain('OpenRouter')
  })

  it('keeps only the voice chip without a gateway', async () => {
    const wrapper = await mountRail({ gateways: [], showVoice: true })

    expect(wrapper.text()).toBe('Voice')
    expect(wrapper.find('[data-testid="models-picker-voice-divider"]')
      .exists()).toBe(false)
  })

  it('renders only the gateways it is given', async () => {
    const wrapper = await mountRail({
      gateways: [{ id: 'vercel', label: 'Vercel AI Gateway' }],
    })

    expect(wrapper.find('[data-testid="models-picker-gateway-openrouter"]')
      .exists()).toBe(false)
    expect(wrapper.find('[data-testid="models-picker-gateway-cloudflare"]')
      .exists()).toBe(false)
  })

  it('emits toggleGateway with the clicked gateway id', async () => {
    const wrapper = await mountRail()

    await wrapper.get('[data-testid="models-picker-gateway-openrouter"]')
      .trigger('click')

    expect(wrapper.emitted('toggleGateway')).toEqual([['openrouter']])
  })

  it('marks the active gateway with a solid fill, unlike the provider rail', async () => {
    const wrapper = await mountRail({ activeGatewayId: 'vercel' })
    const vercel = wrapper.get('[data-testid="models-picker-gateway-vercel"]')
    const openrouter = wrapper.get(
      '[data-testid="models-picker-gateway-openrouter"]',
    )

    expect(vercel.attributes('aria-pressed')).toBe('true')
    expect(vercel.classes()).toContain('btn-accent')
    expect(vercel.classes()).not.toContain('btn-ghost')
    expect(openrouter.attributes('aria-pressed')).toBe('false')
    expect(openrouter.classes()).toContain('btn-ghost')
    expect(openrouter.classes()).not.toContain('btn-accent')
  })

  it('offers leaving gateway mode through the active button', async () => {
    const wrapper = await mountRail({ activeGatewayId: 'vercel' })

    expect(
      wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .attributes('aria-label'),
    ).toBe('Leave Vercel AI Gateway and show provider models')
  })

  it('shows a spinner only on the gateway whose catalog is loading', async () => {
    const wrapper = await mountRail({
      activeGatewayId: 'vercel',
      isPending: true,
    })

    expect(
      wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .find('[data-testid="models-picker-gateway-pending"]').exists(),
    ).toBe(true)
    expect(
      wrapper.get('[data-testid="models-picker-gateway-openrouter"]')
        .find('[data-testid="models-picker-gateway-pending"]').exists(),
    ).toBe(false)
  })

  it('hides the spinner when no catalog is loading', async () => {
    const wrapper = await mountRail({ activeGatewayId: 'vercel' })

    expect(wrapper.find('[data-testid="models-picker-gateway-pending"]')
      .exists()).toBe(false)
  })

  it('renders brand marks for the known gateways', async () => {
    const wrapper = await mountRail()

    const expectedIconNames: Record<string, string> = {
      vercel: 'simple-icons:vercel',
      openrouter: 'simple-icons:openrouter',
    }

    for (const [gatewayId, iconName] of Object.entries(expectedIconNames)) {
      const button = wrapper.get(
        `[data-testid="models-picker-gateway-${gatewayId}"]`,
      )

      expect(button.findComponent({ name: 'NuxtIcon' }).props('name'))
        .toBe(iconName)
    }
  })

  describe('keyless gateways', () => {
    it('marks only the gateway reported without a key', async () => {
      const wrapper = await mountRail({
        gateways: [
          { id: 'vercel', label: 'Vercel AI Gateway', hasKey: false },
          { id: 'openrouter', label: 'OpenRouter', hasKey: true },
        ],
      })

      expect(
        wrapper.find('[data-testid="models-picker-gateway-vercel-keyless"]')
          .exists(),
      ).toBe(true)
      expect(
        wrapper
          .find('[data-testid="models-picker-gateway-openrouter-keyless"]')
          .exists(),
      ).toBe(false)
      expect(
        wrapper.get('[data-testid="models-picker-gateway-vercel"]')
          .attributes('aria-label'),
      ).toBe('Browse Vercel AI Gateway models — API key required')
    })

    it('dims the label and provider icon but not the key icon', async () => {
      const wrapper = await mountRail({
        gateways: [
          { id: 'vercel', label: 'Vercel AI Gateway', hasKey: false },
        ],
        activeGatewayId: null,
      })
      const button = wrapper.get('[data-testid="models-picker-gateway-vercel"]')

      expect(button.classes()).not.toContain('opacity-60')
      expect(button.get('span.truncate').classes()).toContain('opacity-60')
      expect(
        button.get('[data-testid="models-picker-gateway-vercel-keyless"]')
          .classes(),
      ).not.toContain('opacity-60')
    })

    it('keeps the button usable so it can reach the key prompt', async () => {
      const wrapper = await mountRail({
        gateways: [
          { id: 'vercel', label: 'Vercel AI Gateway', hasKey: false },
        ],
      })

      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')

      expect(wrapper.emitted('toggleGateway')).toEqual([['vercel']])
    })

    it('marks nothing when presence is unreported, which is the fail-open default', async () => {
      const wrapper = await mountRail()

      expect(
        wrapper.find('[data-testid="models-picker-gateway-vercel-keyless"]')
          .exists(),
      ).toBe(false)
      expect(
        wrapper.get('[data-testid="models-picker-gateway-vercel"]')
          .attributes('aria-label'),
      ).toBe('Browse Vercel AI Gateway models')
    })
  })

  it('rounds into the popover corners with compact buttons by default',
    async () => {
      const wrapper = await mountRail()
      const rail = wrapper.get('[data-testid="models-picker-gateway-rail"]')

      expect(rail.classes()).toEqual(
        expect.arrayContaining(['rounded-b-2xl', 'py-3']),
      )
      expect(wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .classes()).toContain('btn-xs')
    })

  it('pads the sheet footer for the safe area with touch-sized buttons',
    async () => {
      const wrapper = await mountRail({ layout: 'sheet' })
      const rail = wrapper.get('[data-testid="models-picker-gateway-rail"]')

      expect(rail.classes())
        .toContain('pb-[var(--models-sheet-bottom-padding,0.375rem)]')
      expect(rail.classes()).not.toContain('rounded-b-2xl')
      expect(wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .classes()).toContain('btn-sm')
      expect(wrapper.get('[data-testid="models-picker-gateway-rail-scroll"]')
        .classes()).toContain('no-scrollbar')
    })

  it('leaves room in the scroller for the 48 px tap area of its chips',
    async () => {
      const sheet = await mountRail({ layout: 'sheet' })
      const popover = await mountRail()
      const scroller = '[data-testid="models-picker-gateway-rail-scroll"]'

      expect(sheet.get(scroller).classes()).toContain('py-1.5')
      expect(popover.get(scroller).classes())
        .toContain('pointer-coarse:py-2.5')
    })
})
