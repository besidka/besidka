import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toPlaceGuideBody } from '../../../app/utils/key-guide-place'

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

describe('toPlaceGuideBody', () => {
  it('names the given key page in the save step only', () => {
    expect(toPlaceGuideBody(body, {
      area: 'your organization', page: 'Keys',
    })).toEqual({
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

  it('leaves out the chat step only for a key that no chat can use', () => {
    const guide = {
      value: [['ol', {},
        ['li', {}, 'Create a key.'],
        ['li', {}, 'Start a new chat and pick a model.'],
      ]],
    }
    const place = { area: 'Admin', page: 'Site keys' }

    expect(toPlaceGuideBody(guide, place)).toEqual(guide)
    expect(toPlaceGuideBody(guide, { ...place, isWithoutChats: true }))
      .toEqual({ value: [['ol', {}, ['li', {}, 'Create a key.']]] })
  })

  it('knows the save step of every guide', () => {
    const guides = readdirSync(GUIDES_FOLDER).filter((name) => {
      return name.endsWith('.md') && !NOT_A_KEY_CARD.includes(name)
    })

    expect(guides.length).toBeGreaterThan(10)

    for (const name of guides) {
      expect(readFileSync(join(GUIDES_FOLDER, name), 'utf8'), name)
        .toContain('In Besidka, go to **Profile**, **API Keys**')

      if (name !== 'typesafe-ai-api-key.md') {
        expect(readFileSync(join(GUIDES_FOLDER, name), 'utf8'), name)
          .toMatch(/^\d+\. Start a new chat /m)
      }
    }
  })
})
