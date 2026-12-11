/**
 * Where to buy (docs/cobro.md). Polar checkout links, set when the site is built:
 *   VITE_BUY_PRO_MONTHLY  Hilvana Pro, monthly (the only product on sale: the pilot is monthly only, 11 Dec 2026)
 *   VITE_DONATE           "Support Hilvana"
 * A link that is not set is not shown. Only https links are accepted. VITE_BUY_PRO (yearly) and
 * VITE_BUY_PACK (plan pack) are no longer read, so a value left in the build environment cannot bring them back.
 */
const link = (v: unknown): string | undefined => (typeof v === 'string' && /^https:\/\/[^\s"<>]+$/.test(v) ? v : undefined);
const env = (import.meta as { env?: Record<string, unknown> }).env ?? {};

export const OFFERS = {
  pro: link(env.VITE_BUY_PRO_MONTHLY),
};

export const DONATE = link(env.VITE_DONATE);

export const hasOffers = () => !!OFFERS.pro;
