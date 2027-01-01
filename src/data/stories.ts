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

// Listed oldest to newest, matching the real publish order confirmed on
// the "Children stories" YouTube playlist (sorted "Date published,
// newest") — not the order stories were added to this file. Keep new
// entries appended at the end so STORIES_NEWEST_FIRST below stays correct.
export const STORIES: Story[] = [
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
    slug: 'three-fishes-and-the-fisherman',
    title: 'The Three Fishes and the Fisherman',
    subtitle: 'A story about planning ahead',
    lesson: 'Planning Ahead',
    ageRange: 'Ages 4–8',
    description:
      'A kindly fisherman says he will be back tomorrow with a net. Pip plans ahead and swims to safety, Marlo stays calm and thinks fast, and Dilly waits on luck — and barely gets away with it.',
    cast: ['Pip the Fish', 'Marlo the Fish', 'Dilly the Fish'],
    youtubeId: 'Glxw92zDZsY',
  },
  {
    slug: 'clever-monkey-river-shortcut',
    title: 'The Clever Monkey and the River Shortcut',
    subtitle: 'A story about staying calm',
    lesson: 'Staying Calm',
    ageRange: 'Ages 4–8',
    description:
      "Halfway across a deep river, Momo the monkey realizes his crocodile friend Koko has a not-so-nice plan for him. One deep breath later, Momo thinks his way to dry land instead of panicking.",
    cast: ['Momo the Monkey', 'Koko the Crocodile'],
    youtubeId: 'QBP7EoNno7M',
  },
  {
    slug: 'fox-and-crane-soup-jar',
    title: 'The Fox, the Crane and the Tall Soup Jar',
    subtitle: 'A story about fairness',
    lesson: 'Fairness',
    ageRange: 'Ages 4–8',
    description:
      "Papa Fox serves his neighbors soup on flat plates — easy for him, impossible for a crane's long beak. The Crane family has an idea of their own, and Papa Fox learns what fair really feels like.",
    cast: ['Papa Fox', 'Mama Fox', 'Papa Crane'],
    youtubeId: '1PsDXr7RSv4',
  },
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
    slug: 'the-tortoise-who-talked-too-much',
    title: 'The Tortoise Who Talked Too Much',
    subtitle: 'A bedtime story about thinking before you speak',
    lesson: 'Think Before You Speak',
    ageRange: 'Ages 4–8',
    description:
      "Tinku the tortoise never stops talking. Two kind geese offer to fly him to a sparkling new lake, with just one rule: keep your mouth shut tight. Then the cheeky monkeys start to laugh…",
    cast: ['Tinku the Tortoise', 'Golu the Goose', 'Molu the Goose'],
    youtubeId: 'hI6zdXIfcKc',
  },
  {
    slug: 'clever-rabbit-and-lion',
    title: 'The Clever Rabbit and the Lion in the Well',
    subtitle: 'A bedtime story about quick thinking',
    lesson: 'Quick Thinking',
    ageRange: 'Ages 4–8',
    description:
      'Greedy King Raja rules the forest with a loud roar, and tiny Cheeku the rabbit is next in line to face him. With one calm, clever idea and an old stone well, Cheeku outsmarts the biggest bully in the woods.',
    cast: ['Cheeku the Rabbit', 'King Raja the Lion', 'The Parakeet'],
    youtubeId: 'I7L2yS6H28s',
  },
  {
    slug: 'the-ant-and-the-dove',
    title: 'The Ant and the Dove',
    subtitle: 'A bedtime story about kindness returned',
    lesson: 'Kindness',
    ageRange: 'Ages 4–8',
    description:
      'Mira the dove drops a willow leaf to rescue Pip, a tiny red ant swept away by a rushing stream. She never imagines how soon that small act of kindness will come back to save her own life.',
    cast: ['Pip the Ant', 'Mira the Dove', 'The Bird-catcher'],
    youtubeId: '8Hvh_ed8puU',
  },
  {
    slug: 'the-lion-and-the-mouse',
    title: 'The Lion and the Mouse',
    subtitle: 'A bedtime story about keeping promises',
    lesson: 'Keeping Promises',
    ageRange: 'Ages 4–8',
    description:
      'When tiny Nibble the field mouse wakes King Duke from his royal nap, he makes a very big promise to the mighty lion. Everyone giggles, until the day King Duke steps into a hunter\'s net and only tiny teeth can set him free.',
    cast: ['King Duke the Lion', 'Nibble the Mouse'],
    youtubeId: 'wV3x7UN0vMo',
  },
];

/** Newest-first order for display — stories above are listed oldest to
    newest, so this just reverses the list. */
export const STORIES_NEWEST_FIRST = [...STORIES].reverse();

/** Videos YouTube holds no full-size still for (that address answers 404). */
const NO_MAXRES = new Set(['2vskwaX34-o']);

/** YouTube's own thumbnail CDN — always matches whatever thumbnail is
    live on the video, with no separate image to keep in sync. Not every
    video has a maxres still; the StoryCard component falls back to
    hqdefault (which every video has) if this one 404s. */
export const youtubeThumb = (id: string, size: 'maxresdefault' | 'hqdefault' = 'maxresdefault') =>
  `https://img.youtube.com/vi/${id}/${NO_MAXRES.has(id) ? 'hqdefault' : size}.jpg`;

export const youtubeWatch = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** youtube-nocookie.com: no tracking cookie is set until someone actually
    presses play on the embedded player. */
export const youtubeEmbed = (id: string) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
