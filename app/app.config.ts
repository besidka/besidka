export default defineAppConfig({
  siteName: 'Besidka',
  description: 'Besidka is an open-source, self-hostable AI chat app where users bring their own API keys (BYOK) for providers such as OpenAI, Google and Anthropic and pay those providers directly.',
  /** The bar color of the prerendered home page, equal to `--color-page`. */
  themeColor: '#fde4f1',
  messages: {
    autoRemove: true,
    autoRemoveTimeout: 10000,
  },
})
