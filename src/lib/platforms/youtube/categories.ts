/**
 * The YouTube categories a video may be assigned on upload.
 *
 * `videoCategories.list` returns these per region, but the assignable set has
 * been stable for years and costs an authenticated request and a quota unit
 * per composer render to fetch. A static list is one less thing that can fail
 * while someone is writing a post, and the ids are what the API actually
 * takes — a wrong one is rejected loudly rather than silently mis-filed.
 *
 * `22` (People & Blogs) was hardcoded into every video this app has ever
 * published, so it stays the default.
 *
 * `key` is an i18n key, not a label: these names are translated in
 * `compose.actions.youtubeCategories`.
 */
export interface YouTubeCategory {
  /** The `snippet.categoryId` the Data API expects. */
  id: string;
  key: string;
}

export const YOUTUBE_CATEGORIES: readonly YouTubeCategory[] = [
  { id: '1', key: 'filmAnimation' },
  { id: '2', key: 'autosVehicles' },
  { id: '10', key: 'music' },
  { id: '15', key: 'petsAnimals' },
  { id: '17', key: 'sports' },
  { id: '19', key: 'travelEvents' },
  { id: '20', key: 'gaming' },
  { id: '22', key: 'peopleBlogs' },
  { id: '23', key: 'comedy' },
  { id: '24', key: 'entertainment' },
  { id: '25', key: 'newsPolitics' },
  { id: '26', key: 'howtoStyle' },
  { id: '27', key: 'education' },
  { id: '28', key: 'scienceTechnology' },
  { id: '29', key: 'nonprofitsActivism' },
] as const;

/** What the publisher falls back to, and what it always used to send. */
export const DEFAULT_YOUTUBE_CATEGORY_ID = '22';
