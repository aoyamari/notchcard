/**
 * Default versioned kickoff rubric (read-only after kickoff).
 * Both brand/marketing and external agency agree on this JSON snapshot at kickoff.
 */
export const DEFAULT_RUBRIC = Object.freeze({
  rubricVersion: '1.0.0',
  locked: true,
  minConfidence: 0.7,
  salamiDriftThreshold: 0.35,
  smallNumericDriftThreshold: 0.05,
  standardAspectRatios: [
    { name: '1:1', ratio: 1.0 },
    { name: '4:5', ratio: 0.8 },
    { name: '9:16', ratio: 0.5625 },
    { name: '16:9', ratio: 1.7778 },
    { name: '1.91:1', ratio: 1.91 },
  ],
  fields: {
    objective: {
      materialWhen: 'Campaign goal, conversion event, value proposition, or obligation polarity (must vs may, include vs exclude) changes.',
      cosmeticWhen: 'Typos, punctuation, formatting, or synonym swaps preserving the same business goal.',
    },
    audience: {
      materialWhen: 'Target demographic, geography, language, B2B/B2C segment, or acquisition vs retention scope changes.',
      cosmeticWhen: 'Equivalent demographic phrasing, typos, or formatting cleanup.',
    },
    deliverables: {
      materialWhen: 'Asset count increases/decreases, new channels or formats are added, or required elements are added/removed.',
      cosmeticWhen: 'Reordering identical list items, bullet formatting, or spelling fixes with identical deliverable list and counts.',
    },
    format_specs: {
      materialWhen: 'Dimensions, orientation/aspect ratio (e.g. 16:9 vs 9:16), medium (static vs video vs HTML5), color mode, duration, language/localization, or visual constraints (logo/watermark/overlay inclusion or exclusion) change.',
      cosmeticWhen: 'Equivalent unit/number formatting (e.g. 15s vs 15sec, 1,000 vs 1000, 1080x1080 vs 1080 × 1080 px), reordering, or spelling fixes with identical technical specs.',
    },
    mandatory_copy: {
      materialWhen: 'Offer percentage, pricing, eligibility, legal claim, brand/product name, or obligation/inclusion polarity (must/may, include/exclude, with/without) changes in meaning.',
      cosmeticWhen: 'Typo fixes, punctuation, or equivalent standard disclaimer phrasing with identical commercial/legal meaning.',
    },
    deadline: {
      materialWhen: 'Calendar delivery date moves earlier or later.',
      cosmeticWhen: 'Same calendar date written in a different format (e.g., 2026-12-20 vs December 20, 2026 vs 20/12/2026).',
    },
  },
});
