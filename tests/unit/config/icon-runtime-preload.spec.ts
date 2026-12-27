import { describe, expect, it } from 'vitest'
import { preloadIconRuntime } from '../../../config/icon-runtime-preload'

const ICON_RUNTIME
  = '../node_modules/.pnpm/x/node_modules/@nuxt/icon/dist/runtime/components/css-runtime.js'

describe('preloadIconRuntime', () => {
  it('adds the icon runtime to the imports of the entry only', () => {
    const manifest = {
      'entry.js': { isEntry: true, imports: ['_vue.js'] },
      'pages/index.vue': { imports: ['_vue.js'] },
      [ICON_RUNTIME]: {},
    }

    preloadIconRuntime(manifest)
    preloadIconRuntime(manifest)

    expect(manifest['entry.js'].imports).toEqual(['_vue.js', ICON_RUNTIME])
    expect(manifest['pages/index.vue'].imports).toEqual(['_vue.js'])
  })

  it('stops the build when the icon runtime has no chunk', () => {
    expect(() => {
      preloadIconRuntime({ 'entry.js': { isEntry: true } })
    }).toThrow('@nuxt/icon')
  })
})
