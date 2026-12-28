/**
 * Answers a provider can put a masked key into, such as "sk-ab***yz", and the
 * first characters of the keys that providers give out. The text comes from
 * outside and can be long, so a masked word is only looked for where a word
 * starts, which keeps the search linear.
 */
const KEY_FRAGMENT_PATTERN
  = /(?<!\S)\S*?\*{3}\S*|\b(?:sk|xai|gsk|pk|rk|csk|ak)-[\w*-]{4,}|\bAIza[\w-]{8,}|\bAQ\.[\w-]{8,}/g

export function removeKeyFragments(text: string): string {
  return text.replace(KEY_FRAGMENT_PATTERN, '[hidden]')
}
