import {
  FEATURED_INTEGRATIONS,
  integrationLogoUrl,
} from '../desktop-cloud/integrations'
import { HOUSE_AD_FAVICON_URL } from './turbocode-house-ad'
import { TURBOCODE_IOS_APP_STORE_URL } from './turbocode-mobile-apps'
import { TURBOCODE_WEB_URL_PROD } from './hosts'
import { houseCampaignSourceId } from './house-campaign-clone'

import type { HouseAdCreative } from './turbocode-house-ad'

/**
 * GROWTH house campaigns: feature discovery for the house-only inventory a
 * Gravity 204 leaves (docs/turbocode-house-subscription-promo.md, "Growth
 * campaigns"). Seeded PAUSED by `scripts/seed-house-growth-campaigns.ts`.
 *
 * Each campaign may name a GATE: a fact about the account that, once true,
 * retires the campaign for that user (they deployed, they use Desktop, they
 * connected Slack). Gates are read server-side
 * (`first-party-pipeline/features/user/house-campaign-gates.ts`), so they
 * work on the CLI, which sends no `houseAdContext` hints. An unknown answer
 * withholds the campaign.
 *
 * Stable ids bind the seeded rows to this policy; copy may change without
 * creating another campaign. Changed copy on a seeded campaign bumps its
 * `copyRevision`, so the seed adds the new creatives under new ids and retires
 * the old ones, keeping each creative's history its own.
 */

/** A fact that, when true for the viewer, withholds a gated campaign. */
export type HouseCampaignGate =
  | 'deployed'
  | 'desktop_user'
  | 'chatgpt_connected'
  | 'byok_connected'
  | 'profile_survey_done'
  | `integration:${string}`

/**
 * Which inline slots a campaign targets. `all` is every inline catalog slot
 * the house leg may fill; the others subtract the surface the campaign
 * advertises, so nobody is pitched the app they are already in. `not_mobile`
 * leaves out both phone apps' slots: a phone user is never pitched the other
 * platform's app either.
 */
export type HouseGrowthTargeting =
  | 'all'
  | 'not_android'
  | 'not_mobile'
  | 'not_desktop'
  | 'cli_only'

export type HouseGrowthCampaign = {
  id: string
  name: string
  gate: HouseCampaignGate | null
  targeting: HouseGrowthTargeting
  /**
   * The viewer's device the campaign requires, read from the request's
   * User-Agent at serve time (`filters/user/house-device.ts`). Absent serves
   * on any device. Unlike `targeting`, this is about the person, not the
   * slot: an App Store link is useless to someone not holding an iPhone.
   */
  device?: 'ios'
  /** Per-campaign cap; the shared house caps still apply on top. */
  frequencyCap: { maxImpressions: number; windowMinutes: number }
  /**
   * The icon served beside the copy when it is not TurboCode's own: the
   * connected app's logo on an integration campaign. Absent uses
   * `HOUSE_AD_FAVICON_URL`.
   */
  favicon?: string
  /**
   * Which copy the creatives are. Absent is 1, the first seeded copy. Bump it
   * when the copy of a seeded campaign changes: the seed retires every
   * creative of an earlier revision and adds these under new ids
   * (`scripts/seed-house-growth-campaigns.ts`).
   */
  copyRevision?: number
  creatives: readonly HouseAdCreative[]
}

/** The Desktop download page (the landing site's Desktop product view). */
export const HOUSE_DESKTOP_DOWNLOAD_URL = `${TURBOCODE_WEB_URL_PROD}/?product=desktop`

/**
 * The phone apps' landing (`turbocode/web/src/app/mobile`): a phone is sent on
 * to its own store, a computer sees both badges. One destination for both
 * stores, because a house ad cannot know which phone its reader carries.
 */
export const HOUSE_MOBILE_DOWNLOAD_URL = `${TURBOCODE_WEB_URL_PROD}/mobile`

/**
 * The App Store listing, for the one campaign that knows its reader holds an
 * iPhone (`device: 'ios'`): the same link as every other placement
 * (`turbocode-mobile-apps.ts`).
 */
export const HOUSE_IOS_APP_STORE_URL = TURBOCODE_IOS_APP_STORE_URL

/** The Dark Mode Shirt's page in the merch store. */
const HOUSE_STORE_SHIRT_URL = '/store/turbocode-dark-mode-shirt'

/**
 * The merch campaigns' icon: the Dark Mode Shirt's product photo on Shopify's
 * CDN (allowed by the web CSP's `merch` hosts), resized by the CDN. If the
 * photo is deleted in Shopify the icon breaks: update this URL with it.
 */
const HOUSE_STORE_ICON_URL =
  'https://cdn.shopify.com/s/files/1/1009/5172/0225/files/14074578496085982312_2048_1400x.jpg?v=1794546590&width=128'

/**
 * The sticker creative's icon: the Classic TurboCode Logo Sticker's product
 * photo on Shopify's CDN, same rules as `HOUSE_STORE_ICON_URL`.
 */
const HOUSE_STICKER_ICON_URL =
  'https://cdn.shopify.com/s/files/1/1009/5172/0225/files/3161222930027690920_1200.jpg?v=1794542430&width=128'

/** One-time actions: one impression a day at most per campaign. */
const DAILY = { maxImpressions: 1, windowMinutes: 24 * 60 } as const

function creative(
  title: string,
  adText: string,
  cta: string,
  url: string,
  favicon: string = HOUSE_AD_FAVICON_URL,
): HouseAdCreative {
  return {
    title,
    adText,
    cta,
    url: url.startsWith('https://') ? url : `${TURBOCODE_WEB_URL_PROD}${url}`,
    favicon,
  }
}

/** Display names for the featured integrations, in catalog order. */
const INTEGRATION_NAMES: Record<(typeof FEATURED_INTEGRATIONS)[number], string> =
  {
    gmail: 'Gmail',
    googlecalendar: 'Google Calendar',
    googledrive: 'Google Drive',
    slack: 'Slack',
    notion: 'Notion',
    linear: 'Linear',
    posthog: 'PostHog',
    sentry: 'Sentry',
    stripe: 'Stripe',
    supabase: 'Supabase',
    hubspot: 'HubSpot',
    outlook: 'Outlook',
  }

/**
 * Value-prop copy per integration: what TurboCode does for the user once the
 * app is connected, never "give us access". Each claim is a tool the
 * integration exposes to the agent (docs/turbocode-integrations.md).
 */
const INTEGRATION_COPY: Record<
  (typeof FEATURED_INTEGRATIONS)[number],
  readonly [title: string, body: string][]
> = {
  gmail: [
    ['Let TurboCode handle your inbox', 'Connect Gmail and TurboCode can draft, send and reply to email.'],
    ['TurboCode can reply to your emails', 'Connect Gmail to triage, draft and send without leaving chat.'],
  ],
  googlecalendar: [
    ['Let TurboCode plan your day', 'Connect Google Calendar and TurboCode can schedule meetings for you.'],
    ['TurboCode can schedule your meetings', 'Connect Google Calendar to find times and book events from chat.'],
  ],
  googledrive: [
    ['TurboCode can work from your Drive docs', 'Connect Google Drive and TurboCode can find and summarize your files.'],
    ['Bring your Drive files into TurboCode', 'Connect Google Drive so TurboCode can use your docs as context.'],
  ],
  slack: [
    ['Let TurboCode catch you up on Slack', 'Connect Slack and TurboCode can summarize threads and post updates.'],
    ['TurboCode can post your updates to Slack', 'Connect Slack to share progress with your team from chat.'],
  ],
  notion: [
    ['TurboCode can write in your Notion', 'Connect Notion and TurboCode can draft and update your pages.'],
    ['Turn your Notion docs into context', 'Connect Notion so TurboCode can read your specs and notes.'],
  ],
  linear: [
    ['TurboCode can manage your Linear issues', 'Connect Linear and TurboCode can file, update and close issues.'],
    ['Go from Linear issue to code', 'Connect Linear so TurboCode can pick up an issue and start on it.'],
  ],
  posthog: [
    ['Ask TurboCode about your product data', 'Connect PostHog and TurboCode can answer analytics questions.'],
    ['TurboCode can check your PostHog metrics', 'Connect PostHog to see how a feature is doing from chat.'],
  ],
  sentry: [
    ['Let TurboCode fix your Sentry errors', 'Connect Sentry and TurboCode can pull up errors while it debugs.'],
    ['Debug faster with Sentry in TurboCode', 'Connect Sentry so TurboCode sees the stack trace, not a guess.'],
  ],
  stripe: [
    ['TurboCode can look up your Stripe data', 'Connect Stripe and TurboCode can check payments and customers.'],
    ['Ask TurboCode about your revenue', 'Connect Stripe to answer billing questions from chat.'],
  ],
  supabase: [
    ['TurboCode can work with your Supabase', 'Connect Supabase and TurboCode can query and manage your project.'],
    ['Build on Supabase with TurboCode', 'Connect Supabase so TurboCode knows your tables and data.'],
  ],
  hubspot: [
    ['TurboCode can update your HubSpot CRM', 'Connect HubSpot and TurboCode can look up and update deals.'],
    ['Ask TurboCode about your pipeline', 'Connect HubSpot to check contacts and deals from chat.'],
  ],
  outlook: [
    ['Let TurboCode handle your Outlook inbox', 'Connect Outlook and TurboCode can draft, send and reply to email.'],
    ['TurboCode can reply to your emails', 'Connect Outlook to triage, draft and send without leaving chat.'],
  ],
}

export const HOUSE_GROWTH_INTEGRATION_CAMPAIGNS: readonly HouseGrowthCampaign[] =
  FEATURED_INTEGRATIONS.map((slug) => {
    // The app's own mark, from our logo route (public, cross-origin).
    const favicon = integrationLogoUrl(TURBOCODE_WEB_URL_PROD, slug)
    return {
      id: `house-growth-integration-${slug}-v1`,
      name: `Connect ${INTEGRATION_NAMES[slug]} (house)`,
      gate: `integration:${slug}` as const,
      targeting: 'all' as const,
      frequencyCap: DAILY,
      favicon,
      creatives: INTEGRATION_COPY[slug].map(([title, body]) =>
        creative(title, body, `Connect ${INTEGRATION_NAMES[slug]}`, '/?settings=integrations', favicon),
      ),
    }
  })

/**
 * CLI tips: real slash commands only (`cli/src/data/slash-commands.ts`).
 * Each headline is the command to run; the line says what it gets you.
 */
const TIPS: readonly HouseAdCreative[] = [
  creative('Use /plan before big changes', 'Review the approach before TurboCode writes any code.', 'How /plan works', '/docs'),
  creative('Use /review before you commit', 'TurboCode checks its own changes for bugs.', 'How /review works', '/docs'),
  creative('Run /interview to turn an idea into a spec', 'TurboCode asks the questions so the build matches your idea.', 'How /interview works', '/docs'),
  creative('Use /history to pick up where you left off', 'Resume any past conversation with its context.', 'How /history works', '/docs'),
  creative('Use /image to show TurboCode a screenshot', 'Or paste one with Ctrl+V. TurboCode can see the bug.', 'How /image works', '/docs'),
  creative('Use /model to pick the right model', 'Switch models for the next message, mid-chat.', 'How /model works', '/docs'),
  creative('Use /todo to see what is left', 'Track TurboCode\'s checklist while it works.', 'How /todo works', '/docs'),
  creative('Use /queue to line up your next asks', 'Edit or reorder messages waiting to be sent.', 'How /queue works', '/docs'),
  creative('Start a line with ! to run a command', 'Run shell commands without leaving the chat.', 'How ! commands work', '/docs'),
  creative('Use /export to keep a record', 'Save the whole conversation as a Markdown file.', 'How /export works', '/docs'),
]

export const HOUSE_GROWTH_FEATURE_CAMPAIGNS: readonly HouseGrowthCampaign[] = [
  {
    // The phone app: one campaign set for both stores, since a house ad
    // cannot know which phone its reader carries. The copy names both and
    // the landing (`/mobile`) sends a phone to its own store and shows a
    // computer both. Four campaigns on purpose: house campaigns take turns
    // and share one cap, so a priority gets more turns by having more
    // campaigns (its own daily cap included), not by new ranking logic.
    // Ungated: no per-account phone signal exists yet. `not_mobile` keeps it
    // off the Android slots; the iOS slots never reach the house leg. These
    // replace the four Android-only campaigns (`REPLACED_HOUSE_CAMPAIGNS` in
    // the seed pauses those).
    id: 'house-growth-mobile-v1',
    name: 'TurboCode for mobile (house)',
    gate: null,
    targeting: 'not_mobile',
    frequencyCap: DAILY,
    creatives: [
      creative('Keep coding from your phone', 'TurboCode for iPhone and Android: your chats and Cloud projects on the go.', 'Get the mobile app', HOUSE_MOBILE_DOWNLOAD_URL),
      creative('TurboCode is now on iPhone and Android', 'Pick up any conversation from your phone.', 'Get the mobile app', HOUSE_MOBILE_DOWNLOAD_URL),
    ],
  },
  {
    id: 'house-growth-mobile-2-v1',
    name: 'TurboCode for mobile, second (house)',
    gate: null,
    targeting: 'not_mobile',
    frequencyCap: DAILY,
    creatives: [
      creative('Control TurboCode Desktop from your phone', 'The mobile app reaches your Desktop threads too.', 'Get the mobile app', HOUSE_MOBILE_DOWNLOAD_URL),
      creative('Start a Cloud task from your phone', 'Kick off work on mobile and check results later.', 'Get the mobile app', HOUSE_MOBILE_DOWNLOAD_URL),
    ],
  },
  {
    id: 'house-growth-mobile-3-v1',
    name: 'TurboCode for mobile, third (house)',
    gate: null,
    targeting: 'not_mobile',
    frequencyCap: DAILY,
    creatives: [
      creative('Your TurboCode chats, in your pocket', 'Free on the App Store and Google Play.', 'Get the mobile app', HOUSE_MOBILE_DOWNLOAD_URL),
      creative('Reply to TurboCode on the go', 'Answer its questions from your phone so work keeps moving.', 'Get the mobile app', HOUSE_MOBILE_DOWNLOAD_URL),
    ],
  },
  {
    id: 'house-growth-mobile-4-v1',
    name: 'TurboCode for mobile, fourth (house)',
    gate: null,
    targeting: 'not_mobile',
    frequencyCap: DAILY,
    creatives: [
      creative('TurboCode fits in your pocket', 'Get the app for iPhone or Android.', 'Get the mobile app', HOUSE_MOBILE_DOWNLOAD_URL),
      creative('Step away while TurboCode works', 'Follow along from the mobile app.', 'Get the mobile app', HOUSE_MOBILE_DOWNLOAD_URL),
    ],
  },
  {
    // iPhone and iPad browsers only (`device`): the slots are web, so the
    // native app is never pitched inside itself. No per-account iOS signal
    // exists yet, so it is ungated like Android.
    id: 'house-growth-ios-v1',
    name: 'TurboCode for iOS (house)',
    gate: null,
    targeting: 'not_android',
    device: 'ios',
    frequencyCap: DAILY,
    creatives: [
      creative('TurboCode is on the App Store', 'Your chats and Cloud projects, now on iPhone and iPad.', 'Get the iOS app', HOUSE_IOS_APP_STORE_URL),
      creative('Keep coding from your iPhone', 'Follow your Cloud work and reply from the TurboCode app.', 'Get the iOS app', HOUSE_IOS_APP_STORE_URL),
      creative('Step away while TurboCode works', 'Check on your chats from the iOS app.', 'Get the iOS app', HOUSE_IOS_APP_STORE_URL),
    ],
  },
  {
    // Everyone, at any access tier: TurboCode's free coding is what a friend
    // gets, and inviting three friends who join unlocks custom themes
    // (docs/referrals.md). `/referrals` opens the viewer's own referral page.
    id: 'house-growth-referrals-v1',
    name: 'Invite friends (house)',
    // Ungated: referrals are uncapped, so a user who already referred can
    // still earn from the next one.
    gate: null,
    targeting: 'all',
    frequencyCap: DAILY,
    copyRevision: 2,
    creatives: [
      creative('Give your friends unlimited free coding', 'Invite 3 friends to unlock custom themes.', 'Invite a friend', '/referrals'),
      creative('Invite friends to TurboCode', 'Give them unlimited free coding. Invite 3 friends to unlock custom themes.', 'Invite a friend', '/referrals'),
    ],
  },
  {
    id: 'house-growth-hosting-v1',
    name: 'Deploy on TurboCode hosting (house)',
    gate: 'deployed',
    targeting: 'all',
    frequencyCap: DAILY,
    creatives: [
      creative('Put your app online in one click', 'TurboCode builds and hosts it on a turbocode.app link.', 'Deploy my app', '/?view=sites'),
      creative('Share what you built with a live link', 'Press Deploy. TurboCode handles the build and hosting.', 'Deploy my app', '/?view=sites'),
    ],
  },
  {
    id: 'house-growth-chatgpt-v1',
    name: 'Sign in with ChatGPT (house)',
    gate: 'chatgpt_connected',
    targeting: 'all',
    frequencyCap: DAILY,
    creatives: [
      creative('Already pay for ChatGPT? Use it here', 'Sign in with ChatGPT and run TurboCode on your plan.', 'Sign in with ChatGPT', '/?settings=providers'),
      creative('Get more out of your ChatGPT plan', 'Use it to power TurboCode. Sign in with ChatGPT.', 'Sign in with ChatGPT', '/?settings=providers'),
    ],
  },
  {
    id: 'house-growth-desktop-v1',
    name: 'TurboCode Desktop (house)',
    gate: 'desktop_user',
    targeting: 'not_desktop',
    frequencyCap: DAILY,
    creatives: [
      creative('Get the TurboCode Desktop app', 'The best TurboCode experience, on Mac, Windows and Linux.', 'Get Desktop free', HOUSE_DESKTOP_DOWNLOAD_URL),
      creative('See your app as TurboCode builds it', 'Desktop puts chat, code and live previews side by side.', 'Get Desktop free', HOUSE_DESKTOP_DOWNLOAD_URL),
    ],
  },
  {
    // Second Desktop campaign: more turns for a priority (see Android above).
    id: 'house-growth-desktop-2-v1',
    name: 'TurboCode Desktop, second (house)',
    gate: 'desktop_user',
    targeting: 'not_desktop',
    frequencyCap: DAILY,
    creatives: [
      creative('TurboCode works best on Desktop', 'Free for Mac, Windows and Linux.', 'Get Desktop free', HOUSE_DESKTOP_DOWNLOAD_URL),
      creative('Run TurboCode on your own machine', 'Desktop runs your code locally with live previews.', 'Get Desktop free', HOUSE_DESKTOP_DOWNLOAD_URL),
    ],
  },
  {
    id: 'house-growth-desktop-3-v1',
    name: 'TurboCode Desktop, third (house)',
    gate: 'desktop_user',
    targeting: 'not_desktop',
    frequencyCap: DAILY,
    creatives: [
      creative('Get live previews in TurboCode Desktop', 'Watch your app update as TurboCode edits it.', 'Get Desktop free', HOUSE_DESKTOP_DOWNLOAD_URL),
      creative('All your TurboCode projects in one window', 'Desktop keeps chats, code and previews together.', 'Get Desktop free', HOUSE_DESKTOP_DOWNLOAD_URL),
    ],
  },
  {
    id: 'house-growth-desktop-4-v1',
    name: 'TurboCode Desktop, fourth (house)',
    gate: 'desktop_user',
    targeting: 'not_desktop',
    frequencyCap: DAILY,
    creatives: [
      creative('Upgrade your TurboCode setup', 'The Desktop app is free on Mac, Windows and Linux.', 'Get Desktop free', HOUSE_DESKTOP_DOWNLOAD_URL),
      creative('Built for long TurboCode sessions', 'Desktop handles big projects and long chats.', 'Get Desktop free', HOUSE_DESKTOP_DOWNLOAD_URL),
    ],
  },
  {
    id: 'house-growth-byok-v1',
    name: 'Bring your own key (house)',
    gate: 'byok_connected',
    targeting: 'all',
    frequencyCap: DAILY,
    creatives: [
      creative('Bring your own API key', 'Use your own key inside TurboCode.', 'Add my API key', '/?settings=providers'),
      creative('Have an API key? Use it in TurboCode', 'Add your key and pick from your provider\'s models.', 'Add my API key', '/?settings=providers'),
    ],
  },
  {
    id: 'house-growth-profile-survey-v1',
    name: 'Profile survey (house)',
    gate: 'profile_survey_done',
    targeting: 'all',
    frequencyCap: DAILY,
    creatives: [
      creative('Help shape what TurboCode builds next', 'Answer a few questions about how you build.', 'Take the survey', '/account'),
    ],
  },
  {
    // The merch store (docs/turbocode-merch-store.md). Ungated and measured on
    // clicks alone: orders are Shopify's and never reach our servers, so
    // there is no purchase to attribute and no buyer to withhold it from.
    // The price is the shirt's Shopify price on 2026-11-12; it can change
    // there with no deploy, so a price change needs a `copyRevision` here.
    id: 'house-growth-store-shirt-v1',
    name: 'Dark Mode Shirt (house)',
    gate: null,
    targeting: 'all',
    frequencyCap: DAILY,
    favicon: HOUSE_STORE_ICON_URL,
    creatives: [
      creative('TurboCode now has merch!', 'Get yours: the Dark Mode logo tee, $15.', 'Get yours', HOUSE_STORE_SHIRT_URL, HOUSE_STORE_ICON_URL),
      creative('Rep TurboCode for $15', 'The Dark Mode logo tee, in Black Heather or Heather Forest.', 'Get the shirt', HOUSE_STORE_SHIRT_URL, HOUSE_STORE_ICON_URL),
      creative('TurboCode merch is here', 'Rep TurboCode for $15. Sizes XS to 4XL.', 'Get yours', HOUSE_STORE_SHIRT_URL, HOUSE_STORE_ICON_URL),
      creative('Get your TurboCode shirt', 'New in the store: the Dark Mode tee, $15.', 'Shop merch', HOUSE_STORE_SHIRT_URL, HOUSE_STORE_ICON_URL),
      creative('The TurboCode shirt, now in dark mode', 'The classic logo tee in two dark colors. $15.', 'Get the shirt', HOUSE_STORE_SHIRT_URL, HOUSE_STORE_ICON_URL),
    ],
  },
  {
    // The whole store. No prices and no shipping claims, by Owen's review.
    id: 'house-growth-store-v1',
    name: 'Merch store (house)',
    gate: null,
    targeting: 'all',
    frequencyCap: DAILY,
    favicon: HOUSE_STORE_ICON_URL,
    creatives: [
      creative('The TurboCode store is open', 'Shirts, hoodies, stickers and more.', 'Shop the store', '/store', HOUSE_STORE_ICON_URL),
      creative('TurboCode now has merch!', 'Stickers, shirts, hoodies and more. Get yours.', 'Get yours', '/store', HOUSE_STORE_ICON_URL),
      creative('TurboCode stickers are here', 'Put the logo on your laptop.', 'Get stickers', '/store', HOUSE_STICKER_ICON_URL),
      creative('Rep TurboCode at your desk', 'Desk mats, water bottles, hoodies and tees in the store.', 'Shop the store', '/store', HOUSE_STORE_ICON_URL),
    ],
  },
  {
    id: 'house-growth-cli-tips-v1',
    name: 'TurboCode CLI tips (house)',
    gate: null,
    targeting: 'cli_only',
    // Lowest priority: once a day, like every other growth campaign, so the
    // ten tips never crowd the shared house cap.
    frequencyCap: DAILY,
    creatives: TIPS,
  },
]

export const HOUSE_GROWTH_CAMPAIGNS: readonly HouseGrowthCampaign[] = [
  ...HOUSE_GROWTH_FEATURE_CAMPAIGNS,
  ...HOUSE_GROWTH_INTEGRATION_CAMPAIGNS,
]

const GATE_BY_ID: ReadonlyMap<string, HouseCampaignGate> = new Map(
  HOUSE_GROWTH_CAMPAIGNS.flatMap((campaign) =>
    campaign.gate ? [[campaign.id, campaign.gate] as const] : [],
  ),
)

/** The gate a campaign id (or its clone) carries, or null for an ungated or unknown id. */
export function houseCampaignGateFor(id: string): HouseCampaignGate | null {
  return GATE_BY_ID.get(houseCampaignSourceId(id)) ?? null
}

const DEVICE_BY_ID: ReadonlyMap<string, 'ios'> = new Map(
  HOUSE_GROWTH_CAMPAIGNS.flatMap((campaign) =>
    campaign.device ? [[campaign.id, campaign.device] as const] : [],
  ),
)

/** The device a campaign id (or its clone) requires, or null for any device. */
export function houseCampaignDeviceFor(id: string): 'ios' | null {
  return DEVICE_BY_ID.get(houseCampaignSourceId(id)) ?? null
}

/**
 * An iPhone, iPad or iPod browser. iPadOS Safari in its default desktop mode
 * reports a Mac User-Agent and is missed: withholding is the safe miss.
 */
export function isIosUserAgent(userAgent: string | null | undefined): boolean {
  return /\b(iPhone|iPad|iPod)\b/.test(userAgent ?? '')
}

const FAVICON_BY_ID: ReadonlyMap<string, string> = new Map(
  HOUSE_GROWTH_CAMPAIGNS.flatMap((campaign) =>
    campaign.favicon ? [[campaign.id, campaign.favicon] as const] : [],
  ),
)

/**
 * Creatives whose icon differs from their campaign's (the sticker creative in
 * the merch store campaign), keyed by campaign id, then creative title.
 */
const CREATIVE_FAVICON_BY_ID: ReadonlyMap<
  string,
  ReadonlyMap<string, string>
> = new Map(
  HOUSE_GROWTH_CAMPAIGNS.flatMap((campaign) => {
    const own = campaign.creatives.flatMap((creative) =>
      creative.favicon && creative.favicon !== campaign.favicon
        ? [[creative.title, creative.favicon] as const]
        : [],
    )
    return own.length ? [[campaign.id, new Map(own)] as const] : []
  }),
)

/**
 * The icon a house campaign serves with when its creative uploaded none:
 * the creative's own icon when the catalog gives it one (matched by
 * `creativeTitle`), else the campaign's (the app's logo for an integration
 * campaign), else null (the caller falls back to `HOUSE_AD_FAVICON_URL`).
 */
export function houseCampaignFaviconFor(
  id: string,
  creativeTitle?: string,
): string | null {
  const sourceId = houseCampaignSourceId(id)
  return (
    (creativeTitle === undefined
      ? undefined
      : CREATIVE_FAVICON_BY_ID.get(sourceId)?.get(creativeTitle)) ??
    FAVICON_BY_ID.get(sourceId) ??
    null
  )
}

/** The integration slug an `integration:<slug>` gate names, else null. */
export function integrationSlugForGate(gate: HouseCampaignGate): string | null {
  return gate.startsWith('integration:') ? gate.slice('integration:'.length) : null
}
