import { describe, expect, test } from 'bun:test'

import {
  TURBOCODE_IMMEDIATE_CANCEL_PHRASE,
  turbocodeCancelEndsImmediately,
  turbocodeImmediateCancelPhraseMatches,
} from '../turbocode-subscriptions'

describe('turbocodeImmediateCancelPhraseMatches', () => {
  test('accepts the phrase regardless of case and surrounding whitespace', () => {
    expect(
      turbocodeImmediateCancelPhraseMatches(TURBOCODE_IMMEDIATE_CANCEL_PHRASE),
    ).toBe(true)
    expect(
      turbocodeImmediateCancelPhraseMatches(
        '  i UNDERSTAND my plan ends immediately\n',
      ),
    ).toBe(true)
    expect(
      turbocodeImmediateCancelPhraseMatches(
        'I understand  my plan\tends immediately',
      ),
    ).toBe(true)
  })

  test('accepts a trailing full stop and surrounding quotation marks', () => {
    for (const typed of [
      'I understand my plan ends immediately.',
      // A phone keyboard's double space.
      'I understand my plan ends immediately. ',
      'I understand my plan ends immediately!',
      'I understand my plan ends immediately…',
      '"I understand my plan ends immediately"',
      "'I understand my plan ends immediately'",
      '“I understand my plan ends immediately.”',
      '“I understand my plan ends immediately”.',
      '‘I understand my plan ends immediately’',
      '« I understand my plan ends immediately »',
    ])
      expect(turbocodeImmediateCancelPhraseMatches(typed)).toBe(true)
  })

  test('rejects anything short of the full phrase', () => {
    for (const typed of [
      '',
      '".”',
      'I understand',
      '"I understand my plan ends"',
      'my plan ends immediately.',
      'I understand my plan ends at period end',
      '“I understand my plan ends at period end.”',
      'I understand, my plan ends immediately',
    ])
      expect(turbocodeImmediateCancelPhraseMatches(typed)).toBe(false)
  })
})

describe('turbocodeCancelEndsImmediately', () => {
  test('monthly plans, and legacy payloads with no interval, end now', () => {
    expect(
      turbocodeCancelEndsImmediately({
        source: 'stripe',
        billingInterval: 'monthly',
      }),
    ).toBe(true)
    expect(turbocodeCancelEndsImmediately({ source: 'stripe' })).toBe(true)
  })

  test('a yearly plan in good standing only stops renewing', () => {
    expect(
      turbocodeCancelEndsImmediately({
        source: 'stripe',
        billingInterval: 'yearly',
      }),
    ).toBe(false)
    expect(
      turbocodeCancelEndsImmediately({
        source: 'prepaid',
        billingInterval: 'yearly',
      }),
    ).toBe(false)
  })

  test('a yearly plan whose renewal failed, or a grant, ends now', () => {
    expect(
      turbocodeCancelEndsImmediately({
        source: 'stripe',
        billingInterval: 'yearly',
        paymentFailedTierId: 'starter',
      }),
    ).toBe(true)
    expect(
      turbocodeCancelEndsImmediately({
        source: 'grant',
        billingInterval: 'yearly',
      }),
    ).toBe(true)
  })
})
