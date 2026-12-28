/** The help page that an error names, such as `/help#company-servers`. */
export function isGuidePath(link: unknown): link is string {
  return typeof link === 'string' && /^\/help(?:#[\w-]+)?$/.test(link)
}
