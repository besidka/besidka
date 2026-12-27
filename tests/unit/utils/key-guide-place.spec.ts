import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toOrganizationGuideBody } from '../../../app/utils/key-guide-place'

const GUIDES_FOLDER = join(process.cwd(), 'content/key-guides')
const NOT_A_KEY_CARD = ['google-oauth-client.md']

const body = {
  type: 'minimark',
  value: [
    ['p', {}, 'Open your ', ['strong', {}, 'Profile'], ' at the provider.'],
    ['ol', {},
      ['li', {}, 'Create a key.'],
      ['li', {},
        'In Besidka, go to ',
        ['strong', {}, 'Profile'],
        ', ',
        ['strong', {}, 'API Keys'],
        ', then the ',
        ['strong', {}, 'Exa'],
        ' card.',
      ],
    ],
  ],
}

describe('toOrganizationGuideBody', () => {
  it('names the key page of the organization in the save step only', () => {
    expect(toOrganizationGuideBody(body, 'your organization')).toEqual({
      type: 'minimark',
      value: [
        body.value[0],
        ['ol', {},
          ['li', {}, 'Create a key.'],
          ['li', {},
            'In Besidka, go to ',
            ['strong', {}, 'your organization'],
            ', ',
            ['strong', {}, 'Keys'],
            ', then the ',
            ['strong', {}, 'Exa'],
            ' card.',
          ],
        ],
      ],
    })
  })

  it('knows the save step of every guide', () => {
    const guides = readdirSync(GUIDES_FOLDER).filter((name) => {
      return name.endsWith('.md') && !NOT_A_KEY_CARD.includes(name)
    })

    expect(guides.length).toBeGreaterThan(10)

    for (const name of guides) {
      expect(readFileSync(join(GUIDES_FOLDER, name), 'utf8'), name)
        .toContain('In Besidka, go to **Profile**, **API Keys**')
    }
  })
})
