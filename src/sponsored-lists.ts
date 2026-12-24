/**
 * Sponsored lists — a separate public surface from the battle board.
 *
 * Sponsorship buys a named list and a visible outbound link. It does not
 * change battle scores, crowd verdicts, or `/leaderboard` order.
 *
 * Entries stay empty until a real ranking is recorded. Do not invent rows.
 */

export type SponsoredListEntry = {
  label: string;
  detail?: string;
};

export type SponsoredList = {
  slug: string;
  title: string;
  kicker: string;
  blurb: string;
  sponsorName: string;
  /** Confirmed public URL for the sponsor / sponsored product. */
  sponsorHref: string;
  emptyTitle: string;
  emptyBody: string;
  entries: SponsoredListEntry[];
};

export const SPONSORED_LISTS: SponsoredList[] = [
  {
    slug: "rank-tracker",
    title: "Rank tracker",
    kicker: "Sponsored list",
    blurb:
      "Search ranks for this list, when they exist. Positions land here only after a real check is recorded. Battle wins stay on the board.",
    sponsorName: "SEO Bandwagon",
    sponsorHref: "https://seobandwagon.com/rank-tracker",
    emptyTitle: "No ranks posted yet",
    emptyBody:
      "This list is empty on purpose. No keyword positions have been recorded, so nothing is ranked. We do not invent places or fill the list with MCs.",
    entries: [],
  },
];

export function getSponsoredList(slug: string): SponsoredList | undefined {
  return SPONSORED_LISTS.find((list) => list.slug === slug);
}
