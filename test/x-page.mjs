// Simulated X pages. X currently serves two kinds of markup, so posts can be built in both:
//   'engagement': the newer one, with data-engagement-action (the one Tweet Views Back was written for)
//   'testid':     the older one, with data-testid
// Both are hand-written approximations: passing here does not prove it works on the real x.com.
const svg = '<svg viewBox="0 0 24 24" width="18"><path d="M0 0h1v1z"></path></svg>';

function engagementPost({ id, user = 'ana', native = '', quoted = '', replies = 3 }) {
  const action = (name, n) =>
    `<div data-engagement-action="${name}"><button aria-label="${n} ${name}"><span>${svg}</span>` +
    `<span class="x-animated-count-visual">${n}</span></button></div>`;
  return `<article data-post="${id}"><a id="p${id}-time" href="/${user}/status/${id}">1h</a><p>Post ${id}</p>${quoted}
    <div role="group" id="p${id}-counts">${action('reply', replies)}${action('repost', 4)}${action('like', 5)}${native}${action('bookmark', 1)}</div></article>`;
}

function testidPost({ id, user = 'ana', native = '', quoted = '', replies = 3 }) {
  const action = (name, n) =>
    `<div><button data-testid="${name}" aria-label="${n} ${name}"><div dir="ltr"><div>${svg}</div>` +
    `<div><span data-testid="app-text-transition-container"><span><span>${n}</span></span></span></div></div></button></div>`;
  return `<article data-testid="tweet" data-post="${id}"><a href="/${user}/status/${id}"><time>1h</time></a>
    <div data-testid="tweetText">Post ${id}</div>${quoted}
    <div role="group">${action('reply', replies)}${action('retweet', 4)}${action('like', 5)}${native}${action('bookmark', 1)}</div></article>`;
}

/** What X could look like after renaming everything we rely on: only the shape is left. */
function renamedPost({ id, user = 'ana' }) {
  const action = (n) => `<div><button>${svg}<span>${n}</span></button></div>`;
  return `<article data-post="${id}"><a href="/${user}/status/${id}">1h</a><div role="group">${[3, 4, 5, 1].map(action).join('')}</div></article>`;
}

const LAYOUTS = { engagement: engagementPost, testid: testidPost, renamed: renamedPost };

export const post = (markup, options) => LAYOUTS[markup](options);

/** X's themes: page background and the grey of the action buttons. */
export const THEMES = {
  light: { background: 'rgb(255, 255, 255)', grey: 'rgb(83, 100, 113)' },
  dim: { background: 'rgb(21, 32, 43)', grey: 'rgb(139, 152, 165)' },
  dark: { background: 'rgb(0, 0, 0)', grey: 'rgb(113, 118, 123)' },
};
export const themeCss = ({ background, grey }) => `body { background-color: ${background} } [role="group"] button { color: ${grey} }`;

export const page = ({ lang = 'en', posts = '', head = '' }) =>
  `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>X</title>${head}</head><body><main>${posts}</main></body></html>`;

/** A timeline response: { postId: viewCount }. A null count is a post X sends without a count. */
export const timeline = (counts) => ({
  data: { home: { instructions: [{ entries: Object.entries(counts).map(([id, count]) => ({
    content: { itemContent: { tweet_results: { result: {
      rest_id: id, views: count == null ? { state: 'Enabled' } : { count: String(count), state: 'EnabledWithCount' },
    } } } },
  })) }] } },
});

/** A timeline response with one full post: { id, count, replies, reposts, likes, quoted: { id, count } } */
export const fullPost = ({ id, count, replies, reposts, likes, quoted }) => ({
  data: { tweet_results: { result: {
    rest_id: id,
    views: { count: String(count), state: 'EnabledWithCount' },
    legacy: { id_str: id, reply_count: replies, retweet_count: reposts, favorite_count: likes },
    ...(quoted && { quoted_status_result: { result: { rest_id: quoted.id, views: { count: String(quoted.count) } } } }),
  } } },
});
