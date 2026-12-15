declare module '#nitro-preset-entry' {
  interface PresetHandler {
    fetch: (
      request: Request,
      env: unknown,
      context: unknown,
    ) => Response | Promise<Response>
    [handler: string]: unknown
  }

  const presetHandler: PresetHandler

  export default presetHandler
}
