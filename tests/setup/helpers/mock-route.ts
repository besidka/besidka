function createRouteDefaults(): Record<string, unknown> {
  return {
    matched: [],
    params: {},
    query: {},
    hash: '',
    name: undefined,
    meta: {},
    redirectedFrom: undefined,
  }
}

/**
 * Wraps a partial mocked route so that every field of a resolved route
 * exists. Nuxt 4.7 renders a template NuxtLink as an inline anchor that
 * resolves its active state from the injected route, and reads `matched`.
 * The wrapper keeps reactivity because it reads through the original object.
 */
export function withRouteDefaults<T extends object>(route: T): T {
  const routeDefaults = createRouteDefaults()

  return new Proxy(route, {
    get(target, property, receiver) {
      if (Reflect.has(target, property)) {
        return Reflect.get(target, property, receiver)
      }

      if (property === 'path') {
        return '/'
      }

      if (property === 'fullPath') {
        return Reflect.get(target, 'path', receiver) ?? '/'
      }

      return routeDefaults[property as string]
    },
  })
}
