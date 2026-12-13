// Client-side (browser) renderer for story cards — mirrors the markup
// and interaction behavior of src/components/StoryCard.astro and the
// homepage teaser card in src/pages/index.astro exactly, so a page
// looks identical whether a card was rendered server-side from the
// static src/data/stories.ts fallback or swapped in live from Firestore.
//
// Used by the Firestore-refresh scripts on /stories/ and the homepage
// Story Time teaser.
import type { Story } from '../data/stories';
import { youtubeThumb, youtubeWatch } from '../data/stories';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Full-size story card — matches StoryCard.astro's markup exactly. */
export function renderStoryCardHTML(story: Story): string {
  const castLine =
    story.cast.length > 0
      ? `<p class="text-xs uppercase tracking-wide text-slate-400 mb-4">Meet: ${escapeHtml(story.cast.join(' · '))}</p>`
      : '';
  return `
    <figure id="${escapeHtml(story.slug)}" class="fade-in-up bg-slate-50 border border-slate-200 rounded-xl overflow-hidden hover:border-forest/40 hover:shadow-lg transition-all duration-200 scroll-mt-24">
      <div class="story-embed relative aspect-video bg-navy-dark" data-video-id="${escapeHtml(story.youtubeId)}">
        <img
          src="${youtubeThumb(story.youtubeId)}"
          alt="Watch ${escapeHtml(story.title)}"
          loading="lazy"
          decoding="async"
          class="story-thumb absolute inset-0 w-full h-full object-cover"
          width="1280"
          height="720"
        />
        <button
          type="button"
          class="story-play absolute inset-0 flex items-center justify-center w-full h-full group cursor-pointer bg-navy/10 hover:bg-navy/25 transition-colors"
          aria-label="Play ${escapeHtml(story.title)}"
        >
          <span class="flex items-center justify-center w-16 h-16 rounded-full bg-white/95 group-hover:bg-white shadow-lg transition-colors">
            <svg viewBox="0 0 24 24" width="26" height="26" class="text-forest-dark translate-x-0.5" fill="currentColor" aria-hidden="true">
              <path d="M8 5v14l11-7z" />
            </svg>
          </span>
        </button>
      </div>
      <figcaption class="p-6">
        <div class="flex flex-wrap items-center gap-2 mb-3">
          <span class="inline-block bg-forest/10 text-forest-dark text-xs font-bold uppercase tracking-wide px-3 py-1 rounded-full">
            ${escapeHtml(story.lesson)}
          </span>
          <span class="text-xs uppercase tracking-wide text-slate-400">${escapeHtml(story.ageRange)}</span>
        </div>
        <h3 class="text-xl font-serif font-bold text-navy mb-1">${escapeHtml(story.title)}</h3>
        <p class="text-sm text-slate-500 italic mb-3">${escapeHtml(story.subtitle)}</p>
        <p class="text-slate-600 leading-relaxed text-sm mb-4">${escapeHtml(story.description)}</p>
        ${castLine}
        <a
          href="${youtubeWatch(story.youtubeId)}"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-block text-sm font-semibold text-forest hover:text-forest-light"
        >
          Watch on YouTube &rarr;
        </a>
      </figcaption>
    </figure>
  `;
}

/** Compact homepage-teaser card — matches the inline markup in
    src/pages/index.astro's Story Time section exactly. */
export function renderStoryTeaserHTML(story: Story): string {
  return `
    <a
      href="/stories/#${escapeHtml(story.slug)}"
      class="fade-in-up group flex items-center gap-4 bg-white border border-slate-200 rounded-xl p-4 hover:border-forest/40 hover:shadow-md transition-all duration-200"
    >
      <img
        src="${youtubeThumb(story.youtubeId, 'hqdefault')}"
        alt=""
        loading="lazy"
        decoding="async"
        class="w-28 sm:w-32 aspect-video object-cover rounded-lg shrink-0"
      />
      <div>
        <span class="inline-block bg-forest/10 text-forest-dark text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full mb-1">
          ${escapeHtml(story.lesson)}
        </span>
        <h3 class="font-serif font-bold text-navy leading-snug group-hover:text-forest-dark transition-colors">
          ${escapeHtml(story.title)}
        </h3>
      </div>
    </a>
  `;
}

/** (Re)binds the thumbnail-404-fallback and click-to-embed behavior for
    every story card under `root`. StoryCard.astro's own markup only
    gets these bindings once, at initial page load, so any card injected
    afterwards (e.g. the live Firestore refresh) needs this called again
    for its container. Safe to call more than once — each binding uses
    `{ once: true }` or is idempotent per element. */
export function bindStoryCardInteractions(root: ParentNode = document): void {
  root.querySelectorAll<HTMLImageElement>('.story-thumb').forEach((img) => {
    img.addEventListener(
      'error',
      () => {
        if (img.src.includes('maxresdefault')) {
          img.src = img.src.replace('maxresdefault', 'hqdefault');
        }
      },
      { once: true }
    );
  });

  root.querySelectorAll<HTMLElement>('.story-embed').forEach((embed) => {
    const playButton = embed.querySelector<HTMLButtonElement>('.story-play');
    playButton?.addEventListener('click', () => {
      const id = embed.dataset.videoId;
      if (!id) return;
      const iframe = document.createElement('iframe');
      iframe.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
      iframe.title = 'YouTube video player';
      iframe.className = 'absolute inset-0 w-full h-full';
      iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
      iframe.allowFullscreen = true;
      iframe.setAttribute('frameborder', '0');
      embed.replaceChildren(iframe);
    });
  });
}
