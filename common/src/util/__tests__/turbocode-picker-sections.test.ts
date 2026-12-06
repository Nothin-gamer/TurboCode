import { describe, expect, test } from 'bun:test'

import {
  TURBOCODE_DEEPSEEK_V4_FLASH_FAST_MODEL_ID,
  TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
} from '../../constants/turbocode-model-ids'
import {
  TURBOCODE_GEMINI_38_FLASH_MODEL_ID,
  TURBOCODE_GEMINI_4_ARGON_MODEL_ID,
  TURBOCODE_GLM_V53_FLASH_MODEL_ID,
  TURBOCODE_GPT_61_SOL_MODEL_ID,
  TURBOCODE_GPT_6_LUNA_MODEL_ID,
  TURBOCODE_MIMO_V25_MODEL_ID,
  TURBOCODE_MIMO_V26_PRO_MODEL_ID,
  TURBOCODE_MODELS,
  TURBOCODE_MUSE_SPARK_13_CONTRIBUTOR_MODEL_ID,
  TURBOCODE_SOLAR_MINI_4_MODEL_ID,
  TURBOCODE_SOLAR_PRO_4_MODEL_ID,
  TURBOCODE_SPACE_BUNNY_ALPHA_MODEL_ID,
} from '../../constants/turbocode-models'
import {
  TURBOCODE_PICKER_PLACED_IDS,
  TURBOCODE_PICKER_SECTIONS,
  turbocodePickerPlacement,
  turbocodePickerSections,
  turbocodePickerSectionsFor,
  turbocodeRowPlacement,
} from '../turbocode-picker-sections'

const none = { premium: false, locked: false, price: undefined }

describe('turbocodePickerPlacement', () => {
  test('literal ids are the catalog constants', () => {
    const at = (id: string) => turbocodePickerPlacement([id], none)
    // Full access's Standard (2026-11-11): Beam 1.0 and Solar Pro 4 in view;
    // DeepSeek Slow, Nemotron, Glyph and Solar Mini 4 under its "more".
    for (const id of ['m-9877f4d3ee', TURBOCODE_SOLAR_PRO_4_MODEL_ID])
      expect(at(id)).toEqual({ section: 'standard', order: expect.any(Number) })
    const folded = ['m-61c26317cc', 'm-ddc687c50f', 'm-02244092cb', TURBOCODE_SOLAR_MINI_4_MODEL_ID]
    for (const id of folded)
      expect(at(id)).toEqual({ section: 'standard', order: expect.any(Number), more: true })
    expect(folded.map((id) => at(id).order)).toEqual([-1, 1, 5, 15])
    // DeepSeek V4.1 Flash, shown as DeepSeek Fast (2026-11-08), leads Premium
    // as its pick since 2026-10-14.
    expect(at(TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID)).toEqual({ section: 'premium', order: 5, recommended: true })
    // In view: DeepSeek Fast, then DeepSeek (Flash Slow) and Muse Spark 1.3;
    // GLM 5.3 Flash and MiMo v2.6 Flash Fast under More.
    expect(at('m-8db1ccbba6')).toEqual({ section: 'premium', order: expect.any(Number) })
    const premium = [
      TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
      'm-8db1ccbba6',
      TURBOCODE_MUSE_SPARK_13_CONTRIBUTOR_MODEL_ID,
      TURBOCODE_GLM_V53_FLASH_MODEL_ID,
    ].map((id) => at(id).order)
    expect(premium).toEqual([...premium].sort((a, b) => a - b))
    for (const id of [TURBOCODE_GLM_V53_FLASH_MODEL_ID, TURBOCODE_MIMO_V25_MODEL_ID])
      expect(at(id)).toEqual({ section: 'premium', order: expect.any(Number), more: true })
    expect(at(TURBOCODE_GLM_V53_FLASH_MODEL_ID).section).toBe('premium')
    // Muse Spark 1.3 moved to Optimized (now Premium) on 2026-10-13.
    expect(at(TURBOCODE_MUSE_SPARK_13_CONTRIBUTOR_MODEL_ID)).toEqual({ section: 'premium', order: expect.any(Number) })
    // Gemini 4 Argon waits under Powerful's More since 2026-10-22, between
    // Gemini 3.8 Flash and GPT-6.1 Sol by price.
    expect(at(TURBOCODE_GEMINI_4_ARGON_MODEL_ID)).toEqual({ section: 'powerful', order: 45, more: true })
    expect(at(TURBOCODE_MIMO_V26_PRO_MODEL_ID)).toEqual({ section: 'powerful', order: expect.any(Number), more: true })
    // Gemini 3.8 Flash, then GPT-6.1 Sol, under Powerful's More.
    expect(at(TURBOCODE_GEMINI_38_FLASH_MODEL_ID)).toMatchObject({ section: 'powerful', more: true })
    expect(at(TURBOCODE_GPT_61_SOL_MODEL_ID)).toMatchObject({ section: 'powerful', more: true })
    expect(at(TURBOCODE_GEMINI_38_FLASH_MODEL_ID).order).toBeLessThan(at(TURBOCODE_GPT_61_SOL_MODEL_ID).order)
    // Powerful's rows in view: GPT-6 Luna first (a plan, 2026-11-06), then
    // Flash Fast. Not badged Recommended since 2026-10-07: Premium's own pick
    // is the one.
    expect(at(TURBOCODE_GPT_6_LUNA_MODEL_ID)).toEqual({ section: 'powerful', order: 1 })
    expect(at(TURBOCODE_DEEPSEEK_V4_FLASH_FAST_MODEL_ID)).toEqual({ section: 'powerful', order: 5 })
  })

  test('every listed compiled model has an explicit place', () => {
    const placed = new Set(TURBOCODE_PICKER_PLACED_IDS)
    expect(TURBOCODE_MODELS.map((m) => m.id).filter((id) => !placed.has(id))).toEqual([])
  })

  test('the first placed name wins', () => {
    expect(
      turbocodePickerPlacement(['m-unknown', TURBOCODE_GPT_6_LUNA_MODEL_ID], none).section,
    ).toBe('powerful')
  })

  test('an unplaced row is inferred and tucked under More', () => {
    expect(turbocodePickerPlacement(['x'], { ...none, premium: true })).toMatchObject({ section: 'powerful', more: true })
    expect(turbocodePickerPlacement(['x'], { ...none, locked: true }).section).toBe('powerful')
    expect(turbocodePickerPlacement(['x'], { ...none, price: 0 })).toMatchObject({ section: 'standard', more: true })
    expect(turbocodePickerPlacement(['x'], { ...none, price: 10 }).section).toBe('premium')
  })
})

describe('turbocodePickerSections', () => {
  test('groups in section order by placement order, More rows last, empty sections dropped', () => {
    const rows = [
      TURBOCODE_GEMINI_38_FLASH_MODEL_ID,
      'unplaced-cheap',
      TURBOCODE_GPT_6_LUNA_MODEL_ID,
      TURBOCODE_DEEPSEEK_V4_FLASH_FAST_MODEL_ID,
      TURBOCODE_GLM_V53_FLASH_MODEL_ID,
      TURBOCODE_MIMO_V25_MODEL_ID,
    ]
    const sections = turbocodePickerSections(rows, (id) =>
      turbocodePickerPlacement([id], { ...none, price: 10 }),
    )
    expect(sections.map(({ section, models }) => [section.id, models])).toEqual([
      [
        'premium',
        [
          TURBOCODE_GLM_V53_FLASH_MODEL_ID,
          // Under More since 2026-10-30, so after the rows in view.
          TURBOCODE_MIMO_V25_MODEL_ID,
          'unplaced-cheap',
        ],
      ],
      [
        'powerful',
        [
          TURBOCODE_GPT_6_LUNA_MODEL_ID,
          TURBOCODE_DEEPSEEK_V4_FLASH_FAST_MODEL_ID,
          TURBOCODE_GEMINI_38_FLASH_MODEL_ID,
        ],
      ],
    ])
  })
})

describe('turbocodePickerSectionsFor', () => {
  test('Standard is last, except at the limited tier, where it leads', () => {
    const ids = (tier: 'full' | 'limited') =>
      turbocodePickerSectionsFor(tier).map(({ id }) => id)
    expect(ids('full')).toEqual(['premium', 'powerful', 'standard'])
    expect(ids('limited')).toEqual(['standard', 'premium', 'powerful'])
    expect(TURBOCODE_PICKER_SECTIONS.map(({ label }) => label)).toEqual(['Premium', 'Powerful', 'Standard'])
  })
})

describe('turbocodeRowPlacement', () => {
  test('the server’s place wins for a section the picker draws', () => {
    expect(
      turbocodeRowPlacement(
        { section: 'powerful', order: 0, recommended: true },
        TURBOCODE_PICKER_SECTIONS,
        [TURBOCODE_MIMO_V25_MODEL_ID],
        none,
      ),
    ).toEqual({ section: 'powerful', order: 0, recommended: true })
  })

  test('no server place, or a section the picker does not have: the compiled place', () => {
    const compiled = turbocodePickerPlacement([TURBOCODE_MIMO_V25_MODEL_ID], none)
    expect(
      turbocodeRowPlacement(undefined, TURBOCODE_PICKER_SECTIONS, [TURBOCODE_MIMO_V25_MODEL_ID], none),
    ).toEqual(compiled)
    expect(
      turbocodeRowPlacement(
        { section: 'gone', order: 0 },
        TURBOCODE_PICKER_SECTIONS,
        [TURBOCODE_MIMO_V25_MODEL_ID],
        none,
      ),
    ).toEqual(compiled)
  })

  test('sections are drawn in the order the server sends them', () => {
    const sections = [
      { id: 'b', label: 'B', tooltip: '' },
      { id: 'a', label: 'A', tooltip: '' },
    ]
    const grouped = turbocodePickerSections(
      ['x', 'y'],
      (id) => ({ section: id === 'x' ? 'a' : 'b', order: 0 }),
      sections,
    )
    expect(grouped.map(({ section, models }) => [section.id, models])).toEqual([
      ['b', ['y']],
      ['a', ['x']],
    ])
  })
})
