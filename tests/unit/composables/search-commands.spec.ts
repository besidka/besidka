import { describe, expect, it } from 'vitest'
import type { SearchCommand } from '../../../app/composables/search-commands'
import { findSearchCommands } from '../../../app/composables/search-commands'

function command(label: string, keywords?: string): SearchCommand {
  return { id: label, label, icon: '', keywords, run: () => {} }
}

const commands = [
  command('Preferences', 'settings appearance'),
  command('Security', 'password two-factor'),
  command('Chat tool permissions'),
  command('Quick settings'),
]

function find(search: string): string[] {
  return findSearchCommands(commands, search).map(({ label }) => label)
}

describe('findSearchCommands', () => {
  it.each([
    ['sec', ['Security']],
    ['  SECURITY ', ['Security']],
    ['chat perm', ['Chat tool permissions']],
    ['perm chat', ['Chat tool permissions']],
    ['two-factor', ['Security']],
    ['curity', []],
    ['security plan', []],
    ['', []],
    ['?!', []],
    ['безпека', []],
  ])('finds "%s" by the start of its words', (search, labels) => {
    expect(find(search)).toEqual(labels)
  })

  it('puts a match in the name before a match in the keywords', () => {
    expect(find('settings')).toEqual(['Quick settings', 'Preferences'])
  })
})
