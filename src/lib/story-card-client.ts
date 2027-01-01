// Browser behavior for the story cards rendered by StoryCard.astro.

/** Binds the thumbnail-404-fallback and click-to-embed behavior for
    every story card under `root`. */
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
