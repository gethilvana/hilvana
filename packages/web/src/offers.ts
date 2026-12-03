/**
 * Where to buy (docs/cobro.md). Polar checkout links, set when the site is built:
 *   VITE_BUY_PRO          Hilvana Pro, yearly
 *   VITE_BUY_PRO_MONTHLY  Hilvana Pro, monthly
 *   VITE_BUY_PACK         a pack of plans
 *   VITE_DONATE           "Support Hilvana"
 * A link that is not set is not shown. Only https links are accepted.
 */
const link = (v: unknown): string | undefined => (typeof v === 'string' && /^https:\/\/[^\s"<>]+$/.test(v) ? v : undefined);
const env = (import.meta as { env?: Record<string, unknown> }).env ?? {};

export const OFFERS = {
  pro: link(env.VITE_BUY_PRO),
  proMonthly: link(env.VITE_BUY_PRO_MONTHLY),
  pack: link(env.VITE_BUY_PACK),
};

export const DONATE = link(env.VITE_DONATE);

export const hasOffers = () => !!(OFFERS.pro || OFFERS.proMonthly || OFFERS.pack);
