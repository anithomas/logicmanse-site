// ----------------------------------------------------------------
// Story Time — narrated bedtime story videos for ages 4 to 8, made in
// the look of "The Boy, the Bear and the Three Berries" (see the
// kids-story-studio skill in anithomas/ftf-video-engine, the private
// repo these stories are produced in). This file is the single source
// of truth for the /stories/ page and the homepage teaser — add a new
// story here once it's actually published and both pick it up with no
// other change.
//
// Each story already lives on YouTube, so its thumbnail and embed come
// straight from YouTube's own CDN (see youtubeThumb/youtubeEmbed below)
// rather than a separate image asset to keep in sync.
// ----------------------------------------------------------------

export interface Story {
  slug: string;
  title: string;
  /** One line under the title, e.g. "A bedtime story about teamwork". */
  subtitle: string;
  /** Short theme badge shown on the card, e.g. "Teamwork", "Sharing". */
  lesson: string;
  ageRange: string;
  /** One to two sentences — the card and the page share this copy. */
  description: string;
  /** Characters in the story, for the "Meet" line on the card. */
  cast: string[];
  /** The YouTube video ID (the part after watch?v=). */
  youtubeId: string;
}

/** The "Children stories" YouTube playlist — every Story Time episode,
    always up to date, straight from the source. Use this as the one
    link for "watch everything", rather than listing every video ID by
    hand: new episodes (and any cut this page doesn't have its own card
    for yet, like end-of-episode bonus Shorts) show up here the moment
    they go live on the channel. */
export const STORY_PLAYLIST_URL = 'https://www.youtube.com/playlist?list=PLGvVEeWOFzOk';

export const STORIES: Story[] = [
  {
    slug: 'the-blue-jackal',
    title: 'The Blue Jackal',
    subtitle: 'A bedtime story about being yourself',
    lesson: 'Being Yourself',
    ageRange: 'Ages 4–8',
    description:
      'Hungry Zorro the jackal tumbles into a tub of dye and comes out bright blue — and the whole jungle decides he must be a king from the sky. His secret holds, until one moonlit night puts it to the test.',
    cast: ['Zorro the Jackal', 'The Lion', 'The Tiger'],
    youtubeId: '5X0rX6VZsyA',
  },
  {
    slug: 'otter-hedgehog-heavy-log',
    title: 'The Otter, the Hedgehog and the Heavy Log',
    subtitle: 'A bedtime story about teamwork',
    lesson: 'Teamwork',
    ageRange: 'Ages 4–8',
    description:
      "A big log blocks the stream, and none of the three friends can move it alone. Ollie the otter, Hazel the hedgehog and Dot the duck find out what happens when they work together.",
    cast: ['Ollie the Otter', 'Hazel the Hedgehog', 'Dot the Duck'],
    youtubeId: '37ucGL7Pprk',
  },
  {
    slug: 'three-berries',
    title: 'The Boy, the Bear and the Three Berries',
    subtitle: 'A story about sharing',
    lesson: 'Sharing',
    ageRange: 'Ages 4–8',
    description:
      'A boy and a bear share a berry tree all morning — until an argument over the last three berries leaves them easy pickings for a sly little squirrel. When friends fight, someone else wins.',
    cast: ['The Boy', 'The Bear'],
    youtubeId: '2vskwaX34-o',
  },
];

/** Newest-first order for display — stories are added to STORIES above
    in the order they're finished, so this just reverses the list. */
export const STORIES_NEWEST_FIRST = [...STORIES].reverse();

/** YouTube's own thumbnail CDN — always matches whatever thumbnail is
    live on the video, with no separate image to keep in sync. Not every
    video has a maxres still; the StoryCard component falls back to
    hqdefault (which every video has) if this one 404s. */
export const youtubeThumb = (id: string, size: 'maxresdefault' | 'hqdefault' = 'maxresdefault') =>
  `https://img.youtube.com/vi/${id}/${size}.jpg`;

export const youtubeWatch = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** youtube-nocookie.com: no tracking cookie is set until someone actually
    presses play on the embedded player. */
export const youtubeEmbed = (id: string) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
