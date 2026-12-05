export const SAMPLE_ARTICLES = [
  {
    id: 'sample-youziyin',
    title: '游子吟 · 孟郊',
    category: '古诗必背',
    content: '慈母手中线，游子身上衣。\n临行密密缝，意恐迟迟归。\n谁言寸草心，报得三春晖。',
    createdAt: '2026-12-05T08:00:00.000Z',
  },
  {
    id: 'sample-jingyesi',
    title: '静夜思 · 李白',
    category: '古诗必背',
    content: '床前明月光，疑是地上霜。\n举头望明月，低头思故乡。',
    createdAt: '2026-12-05T08:05:00.000Z',
  },
];

// Bump when the samples change, so libraries saved before the change get the new set once
export const SAMPLES_VERSION = 2;
export const RETIRED_SAMPLE_IDS = ['sample-匆匆', 'sample-勸學'];
