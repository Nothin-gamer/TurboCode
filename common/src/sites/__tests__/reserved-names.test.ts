import { describe, expect, test } from 'bun:test'

import {
  RESERVED_HOSTING_SLUGS,
  impersonatesTurboCode,
  isReservedHostingSlug,
  withoutTurboCodeBrand,
} from '../reserved-names'

describe('isReservedHostingSlug', () => {
  test('reserves auth — the sign-in email relay host', () => {
    expect(RESERVED_HOSTING_SLUGS.has('auth')).toBe(true)
    expect(isReservedHostingSlug('auth')).toBe(true)
  })

  test('reserves the email hosts: sending domains and the email platform', () => {
    for (const slug of ['mail', 'email', 'news', 'newsletter', 'noreply']) {
      expect(isReservedHostingSlug(slug)).toBe(true)
    }
  })

  test('reserves the hosts that have their own DNS record in the turbocode.app zone', () => {
    for (const slug of ['auth', 'integrations', 'buffcraft']) {
      expect(isReservedHostingSlug(slug)).toBe(true)
    }
  })

  test('normalizes case and whitespace before checking', () => {
    expect(isReservedHostingSlug('AUTH')).toBe(true)
    expect(isReservedHostingSlug(' auth ')).toBe(true)
    expect(isReservedHostingSlug('Www')).toBe(true)
  })

  test('allows ordinary project slugs', () => {
    expect(isReservedHostingSlug('myapp')).toBe(false)
    expect(isReservedHostingSlug('authors')).toBe(false)
    expect(isReservedHostingSlug('author')).toBe(false)
  })

  test('stays exact: turbocode.app does not get the brand rule', () => {
    expect(isReservedHostingSlug('turbocode')).toBe(true)
    expect(isReservedHostingSlug('turbocodeairdrop')).toBe(false)
  })
})

describe('impersonatesTurboCode', () => {
  test('catches the name anywhere in a label', () => {
    for (const label of [
      'turbocode',
      'turbocode-airdrop',
      'claim-turbocode',
      'turbocodeairdrop',
      'my-turbocode-wallet',
      'TurboCode',
      'TURBOCODE',
    ])
      expect(impersonatesTurboCode(label)).toBe(true)
  })

  test('catches look-alike spellings', () => {
    for (const label of [
      // Hyphens between letters.
      'turbo-code',
      't-u-r-b-o-c-o-d-e',
      // A doubled letter written once, a letter repeated.
      'turbocoode',
      'turbocodee',
      // Characters that read as a letter.
      'turb0code',
      'turboc0de',
      'turbocod3',
      'tur8ocode',
      'tvrbocode',
      'turbococle',
    ])
      expect(impersonatesTurboCode(label)).toBe(true)
  })

  test('leaves ordinary names alone', () => {
    for (const label of [
      'turbo',
      'code',
      'coder',
      'buff',
      'buffcraft',
      'free',
      'free-stuff',
      'turbine',
      'coffee-buff',
      'my-cool-app',
    ])
      expect(impersonatesTurboCode(label)).toBe(false)
  })

  test('is strict where a word only embeds a name', () => {
    // Accepted false positives: one rename for the owner.
    expect(impersonatesTurboCode('turbocodeer')).toBe(true)
    expect(impersonatesTurboCode('turbo-coder')).toBe(true)
  })
})

describe('withoutTurboCodeBrand', () => {
  test('drops the words that read as the name', () => {
    expect(withoutTurboCodeBrand('turbocode-airdrop')).toBe('airdrop')
    expect(withoutTurboCodeBrand('claim-your-turb0c0de-tokens')).toBe(
      'claim-your-tokens',
    )
    expect(withoutTurboCodeBrand('turbocode-x-turbocode-wallet')).toBe(
      'x-wallet',
    )
    expect(withoutTurboCodeBrand('my-cool-app')).toBe('my-cool-app')
  })

  test('drops a word that embeds the name whole, leaving no fragment', () => {
    expect(withoutTurboCodeBrand('turbocodeairdrop-now')).toBe('now')
    // A partial cut would leave `rbocode`.
    expect(withoutTurboCodeBrand('turbocodeturbocode-drop')).toBe('drop')
  })

  test('repeats until no run of words reads as the name', () => {
    // Dropping the spread-out name joins the pieces around it.
    expect(withoutTurboCodeBrand('t-u-r-b-o-c-o-d-e-airdrop')).toBe('airdrop')
    for (const label of ['turbocode-x-turbocode-drop'])
      expect(impersonatesTurboCode(withoutTurboCodeBrand(label))).toBe(false)
  })

  test('can leave nothing', () => {
    expect(withoutTurboCodeBrand('turbocode')).toBe('')
    expect(withoutTurboCodeBrand('turbo-code-turbocode')).toBe('')
  })
})
