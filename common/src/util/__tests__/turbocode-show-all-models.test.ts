import { describe, expect, test } from 'bun:test'

import {
  TURBOCODE_DEEPSEEK_V4_FLASH_FAST_MODEL_ID,
  TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
  TURBOCODE_MIMO_V25_MODEL_ID,
} from '../../constants/turbocode-models'
import {
  turbocodeLegacyModelDigest,
  type TurboCodeCatalogRow,
  type TurboCodeModelCatalog,
} from '../../types/turbocode-model-catalog'
import { getTurboCodeModelPresets } from '../turbocode-model-presets'
import {
  TURBOCODE_ONE_MODEL_TAGLINE,
  pickerTurboCodeCatalog,
  showAllModelsSwitch,
} from '../turbocode-show-all-models'

const row = (
  key: string,
  modelId: string | undefined,
  over: Partial<TurboCodeCatalogRow> = {},
): TurboCodeCatalogRow => ({
  key,
  handle: `fbm1.${key}.h1`,
  displayName: key,
  tagline: 'A tagline',
  badges: [],
  multimodal: false,
  premium: false,
  dataUse: 'service',
  access: 'open',
  sortOrder: 10,
  ...(modelId ? { legacyDigests: [turbocodeLegacyModelDigest(modelId)] } : {}),
  ...over,
})

const flash = row('m-flash0001', TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID, {
  displayName: 'DeepSeek V4.1 Flash 10/17',
  efforts: ['low', 'high', 'max'],
  defaultEffort: 'high',
})

const catalog = (rows: TurboCodeCatalogRow[]): TurboCodeModelCatalog => ({
  protocol: 1,
  version: 'v7.g1.e1.full.0',
  issuedAt: 1,
  refreshAt: 2,
  rows,
  recommendedKey: 'm-mimo00001',
  fallbackKey: 'm-mimo00001',
  plansUrl: 'https://turbocode.com/plans',
  sections: [{ id: 'unlimited', label: 'Unlimited', tooltip: 'Tip' }],
  fetchId: 'fetch-1',
})

/** `catalog` offering Show all models, switched off until the viewer flips it. */
const offeredOff = (catalog: TurboCodeModelCatalog): TurboCodeModelCatalog => ({
  ...catalog,
  showAllModels: { default: false },
})

describe('the catalog with Show all models off', () => {
  test('lists only DeepSeek V4.1 Flash, as the recommended and fallback row, under a new version', () => {
    const full = offeredOff(
      catalog([
        row('m-mimo00001', TURBOCODE_MIMO_V25_MODEL_ID),
        // fast mode is its own row and its own price: not the one model
        row('m-fast00001', TURBOCODE_DEEPSEEK_V4_FLASH_FAST_MODEL_ID),
        flash,
        row('m-catonly01', undefined),
      ]),
    )
    expect(pickerTurboCodeCatalog(full, undefined)).toEqual({
      ...full,
      version: 'v7.g1.e1.full.0.one',
      rows: [{ ...flash, tagline: TURBOCODE_ONE_MODEL_TAGLINE }],
      recommendedKey: flash.key,
      fallbackKey: flash.key,
    })
  })

  test('the row it keeps is drawn as its thinking levels', () => {
    const [only] = pickerTurboCodeCatalog(
      offeredOff(
        catalog([row('m-mimo00001', TURBOCODE_MIMO_V25_MODEL_ID), flash]),
      ),
      undefined,
    ).rows
    expect(
      getTurboCodeModelPresets({
        accessTier: 'full',
        models: [{ ...only!, id: only!.key }],
      }).map((preset) => [preset.label, preset.reasoningEffort]),
    ).toEqual([
      ['Instant', 'low'],
      ['Default', 'high'],
      ['Max', 'max'],
    ])
  })

  test('a catalog without an open Flash row is listed whole', () => {
    const withoutFlash = offeredOff(
      catalog([row('m-mimo00001', TURBOCODE_MIMO_V25_MODEL_ID)]),
    )
    expect(pickerTurboCodeCatalog(withoutFlash, undefined)).toBe(withoutFlash)
    const lockedFlash = offeredOff(
      catalog([
        row('m-mimo00001', TURBOCODE_MIMO_V25_MODEL_ID),
        { ...flash, access: 'locked' },
      ]),
    )
    expect(pickerTurboCodeCatalog(lockedFlash, undefined)).toBe(lockedFlash)
  })
})

describe('the Show all models switch', () => {
  const full = catalog([row('m-mimo00001', TURBOCODE_MIMO_V25_MODEL_ID), flash])

  test('a catalog that does not offer it has no switch and is listed whole, whatever was chosen', () => {
    for (const choice of [undefined, true, false]) {
      expect(showAllModelsSwitch(full, choice)).toBeUndefined()
      expect(pickerTurboCodeCatalog(full, choice)).toBe(full)
    }
    expect(showAllModelsSwitch(null, false)).toBeUndefined()
  })

  test('the viewer’s choice wins; until they make one the catalog’s default does', () => {
    const offered = (on: boolean) => ({
      ...full,
      showAllModels: { default: on },
    })
    expect(showAllModelsSwitch(offered(true), undefined)).toBe(true)
    expect(showAllModelsSwitch(offered(false), undefined)).toBe(false)
    expect(showAllModelsSwitch(offered(false), true)).toBe(true)
    expect(showAllModelsSwitch(offered(true), false)).toBe(false)
    expect(pickerTurboCodeCatalog(offered(true), undefined).rows).toHaveLength(2)
    expect(pickerTurboCodeCatalog(offered(true), false).rows).toEqual([
      { ...flash, tagline: TURBOCODE_ONE_MODEL_TAGLINE },
    ])
    expect(pickerTurboCodeCatalog(offered(false), undefined).rows).toEqual([
      { ...flash, tagline: TURBOCODE_ONE_MODEL_TAGLINE },
    ])
  })
})
