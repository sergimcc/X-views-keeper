// ==UserScript==
// @name         ViewKeeper
// @namespace    viewkeeper
// @version      0.10.2
// @description  Puts the view count back on every post in your X timeline.
// @author       ViewKeeper contributors (based on Tweet Views Back by markyy8)
// @homepageURL  https://github.com/sergimcc/X-views-keeper
// @downloadURL  https://raw.githubusercontent.com/sergimcc/X-views-keeper/main/userscript/viewkeeper.user.js
// @updateURL    https://raw.githubusercontent.com/sergimcc/X-views-keeper/main/userscript/viewkeeper.user.js
// @match        https://x.com/*
// @match        https://twitter.com/*
// @match        https://pro.x.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @license      MIT
// ==/UserScript==

// ViewKeeper: puts the view count back on every post in the X timeline.
// Based on Tweet Views Back by markyy8 (MIT), https://github.com/markyy8/tweet-views-back
// Runs in the page's own context (MAIN world) so it can read the GraphQL
// responses X already downloads. It makes no extra requests.
(() => {
  'use strict';
  if (window.__viewKeeper) return;
  window.__viewKeeper = true;

  // ---------------------------------------------------------------------------
  // What we know about X's markup. When X changes something, start here.
  // X serves more than one layout, so each entry lists every known variant.
  // ---------------------------------------------------------------------------

  const POST = 'article, [data-testid="tweet"]';
  const ACTIONS = {
    reply: '[data-engagement-action="reply"], [data-testid="reply"]',
    repost: '[data-engagement-action="repost"], [data-engagement-action="retweet"], [data-testid="retweet"], [data-testid="unretweet"]',
    like: '[data-engagement-action="like"], [data-testid="like"], [data-testid="unlike"]',
    bookmark: '[data-engagement-action="bookmark"], [data-testid="bookmark"], [data-testid="removeBookmark"]',
  };
  const NATIVE_VIEWS = '[data-engagement-action="views"], [data-engagement-action="analytics"], a[href*="/analytics"], use[href="#icon-bar-chart"]';
  const COUNT_TEXT = '.x-animated-count-visual, [data-testid="app-text-transition-container"]';
  const QUOTE = '[role="link"]';
  // Labels are translated, but the name never is. One with an @ is about an account, like "Follow @grok".
  const GROK = ':is([data-testid*="grok" i], [data-engagement-action*="grok" i], [aria-label*="grok" i]:not([aria-label*="@"]), ' +
    '[aria-label="Explain this post"], button:has(> svg[data-icon*="grok"]))';
  const POST_TEXT = '[data-testid="tweetText"]';

  const ATTR = 'data-vk-views';
  const QUOTE_ATTR = 'data-vk-quote-views';
  const OURS = '[' + ATTR + '], [' + QUOTE_ATTR + ']';
  const REPLACED = 'data-vk-replaced';
  const DIM = 'data-vk-dim';
  // X's own views icon (#icon-bar-chart in its sprite).
  const ICON_PATH = 'M6 21H4V11h2zm4.66 0h-2V3h2zm4.67 0h-2v-7h2zM20 21h-2V8h2z';
  const MAX_ENTRIES = 20000;

  /** Defaults, also used by the userscript. The popup's controls start with the same values. */
  const DEFAULTS = {
    color: 'auto', // 'auto' follows X's grey; otherwise '#rrggbb'
    iconless: false, // only the number, without the icon
    exact: false, // 12,345 instead of 12.3K
    position: 'like', // 'start', 'like' (after it) or 'end'
    minViews: 0, // draw nothing below this
    click: 'open', // the post's analytics; or 'copy' its figures, or 'none'
    onHome: true, // where to show views; anywhere else, always
    onProfiles: true,
    onSearch: true,
    onReplies: true,
    breakout: true, // mark posts far above what is usual for their account
    hideGrok: false, // hide the Grok buttons on posts
    rate: false, // (replies + reposts + likes) / views
    perHour: false, // average views per hour since it was posted
    highlight: 0, // colour posts from this many views; 0 = off
    quoted: false, // also show the quoted post's views
    card: true, // the details shown on hover
    bookmarks: false, // how many times it was saved, next to the views
    dimBelow: 0, // fade posts in timelines with fewer views than this; 0 = off
  };
  let settings = { ...DEFAULTS };

  /** Language -> [singular, plural]. Also used to recognise views that X still shows. */
  const VIEWS_WORD = {
    en: ['View', 'Views'],
    es: ['visualización', 'visualizaciones'],
    ca: ['visualització', 'visualitzacions'],
    pt: ['visualização', 'visualizações'],
    fr: ['vue', 'vues'],
    it: ['visualizzazione', 'visualizzazioni'],
    de: ['Aufruf', 'Aufrufe'],
    nl: ['weergave', 'weergaven'],
    ja: ['件の表示', '件の表示'],
    zh: ['次查看', '次查看'],
    ko: ['회 조회', '회 조회'],
  };
  const ANY_VIEWS_WORD = '\\s*(?:' + Object.values(VIEWS_WORD).flat().join('|') + '|次观看|次觀看)(?!\\p{L})';
  const VIEWS_LABEL = new RegExp('\\p{Nd}' + ANY_VIEWS_WORD, 'iu');
  /** An exact number of views in a sentence: "27 replies, 11 reposts, 30,942 views". */
  const VIEWS_IN_LABEL = new RegExp('(\\d{1,3}(?:[.,\u2019\u00a0\u202f]\\d{3})+|(?<![\\d.,])\\d+)' + ANY_VIEWS_WORD, 'iu');

  // ---------------------------------------------------------------------------
  // 1. Read view counts from what X already sends
  // ---------------------------------------------------------------------------

  /**
   * post id -> { count, replies, reposts, likes, quotes, bookmarks, quoted }, least recently received first.
   * All but count are undefined when X doesn't send them. quoted is the id of the quoted post.
   * Also author (handle), isReply, kind ('video', 'photo', 'link' or 'text') and text (how the post begins).
   */
  const stats = new Map();

  /** What happened so far, for the report in the popup. Only numbers and names of fields, never what a post says. */
  const tally = { responses: 0, unreadable: 0, withViews: 0, uncounted: 0, withoutViews: 0 };
  const errors = new Map();
  let fieldsWithoutViews = '';

  /** An error's message may quote the page, so only its type and our own line are kept. */
  function noteError(where, error) {
    const line = String((error && error.stack) || '').match(/:(\d+):\d+\)?(?:\n|$)/);
    const key = where + ' ' + ((error && error.name) || 'Error') + (line ? ' line ' + line[1] : '');
    if (errors.size < 20 || errors.has(key)) errors.set(key, (errors.get(key) || 0) + 1);
  }

  /** The views of a post, under any of the names X has used or is likely to use. */
  function viewsOf(node) {
    const counts = node.counts || {};
    for (const found of [node.views, node.ext_views, node.view_count_info, node.view_count, counts.view_count, counts.views]) {
      const count = toCount(found && typeof found === 'object' ? found.count ?? found.view_count : found);
      if (count !== undefined) return count;
    }
    return undefined;
  }

  const toCount = (raw) => {
    const n = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Number(raw) : NaN;
    return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
  };

  /** Reads one post as X sends it. Newer responses keep their numbers in counts, older ones in legacy. */
  function remember(id, node, onlyIfMissing) {
    if (onlyIfMissing && stats.has(id)) return;
    const count = viewsOf(node);
    if (count === undefined) {
      const { full_text: text, favorite_count: likes } = node.legacy || node.counts || {};
      if (node.views && node.views.state) tally.uncounted++; // X itself has no views for it: it is too old, or hides them
      else if (text !== undefined || likes !== undefined) {
        tally.withoutViews++;
        fieldsWithoutViews ||= Object.keys(node).filter((name) => /^[a-z_]{1,40}$/i.test(name)).slice(0, 40).join(' ');
      }
      return;
    }
    tally.withViews++;
    const legacy = node.legacy || node;
    const before = node.previous_counts || {}; // of an edited post: X adds them to the current ones
    const read = (name) => {
      const now = toCount((node.counts || {})[name]) ?? toCount(legacy[name]);
      return now === undefined ? undefined : now + (toCount(before[name]) || 0);
    };
    const quoted = [node.quoted_tweet_results, node.quoted_status_result].map((q) => q && q.result).find(Boolean);
    const next = {
      count,
      replies: read('reply_count'),
      reposts: read('retweet_count'),
      likes: read('favorite_count'),
      quotes: read('quote_count'),
      bookmarks: read('bookmark_count'),
      quoted: legacy.quoted_status_id_str || (quoted && (quoted.rest_id || (quoted.tweet && quoted.tweet.rest_id))) || undefined,
    };
    insight(() => Object.assign(next, aboutPost(node, legacy)));
    // A response may carry less than an earlier one.
    const known = stats.get(id) || {};
    for (const name in next) next[name] ??= known[name];
    stats.delete(id);
    stats.set(id, next);
    if (next.author) insight(() => addToAccount(next.author, id));
    if (stats.size > MAX_ENTRIES) stats.delete(stats.keys().next().value);
  }

  /** visited is only needed for the page's own objects, which may point back at themselves. */
  // Everything about accounts is extra: if X changes and it fails, the view counts must not notice.
  function insight(work) {
    try {
      return work();
    } catch (error) {
      noteError('insight', error);
      return undefined;
    }
  }

  /** handle in lowercase -> { name, followers, posts: Set of ids, sorted: cache of usualViews } */
  const accounts = new Map();

  function accountOf(handle) {
    const key = handle.toLowerCase();
    if (!accounts.has(key)) accounts.set(key, { name: handle, followers: undefined, posts: new Set(), sorted: null });
    return accounts.get(key);
  }

  function addToAccount(handle, id) {
    const account = accountOf(handle);
    account.posts.add(id);
    account.sorted = null;
  }

  function aboutPost(node, legacy) {
    const user = (node.core && node.core.user_results && node.core.user_results.result) || {};
    const old = user.legacy || {};
    const handle = (user.core && user.core.screen_name) || old.screen_name;
    const author = typeof handle === 'string' && /^\w{1,30}$/.test(handle) ? handle : undefined;
    if (author) {
      const followers = toCount(old.followers_count) ?? toCount(user.followers_count) ?? toCount((user.relationship_counts || {}).followers);
      if (followers !== undefined) accountOf(author).followers = followers;
    }
    const media = ((legacy.extended_entities || legacy.entities || {}).media || node.media_entities2 || [])[0];
    const links = (legacy.entities || {}).urls || [];
    const kind = media ? (media.type === 'photo' ? 'photo' : 'video') : links.length ? 'link' : legacy.entities ? 'text' : undefined;
    return { author, kind, isReply: legacy.in_reply_to_status_id_str ? true : undefined, text: insight(() => beginningOf(node, legacy)) };
  }

  const ENTITIES = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };
  const shorten = (text) => [...text.slice(0, 500).replace(/\s+/g, ' ').trim()].slice(0, 120).join('');

  /** How a post begins, to recognise it in a list. Undefined when it has no words of its own. */
  function beginningOf(node, legacy) {
    const inside = (...path) => path.reduce((at, name) => (at && typeof at === 'object' ? at[name] : undefined), node);
    const title = inside('article', 'article_results', 'result', 'title');
    if (typeof title === 'string' && title.trim()) return shorten(title);
    const details = node.details || {};
    let text = [details.full_text, legacy.full_text, inside('note_tweet', 'note_tweet_results', 'result', 'text')].find((each) => typeof each === 'string' && each);
    if (!text) return undefined;
    // In a reply, X leaves the names it answers to out of the visible text.
    const [start] = details.display_text_range || legacy.display_text_range || [0];
    if (start > 0) text = [...text].slice(start).join('');
    const links = [(legacy.entities || {}).urls, node.url_entities].find(Array.isArray) || [];
    text = text.replace(/https?:\/\/t\.co\/\w+/g, (short) => {
      const link = links.find((each) => each && each.url === short);
      return link && typeof link.display_url === 'string' ? link.display_url : '';
    });
    return shorten(text.replace(/&(?:lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity])) || undefined;
  }

  /** Posts shown as ads: their views are paid for, so they don't belong among the ones that stand out. */
  const ads = new Set();

  function noteAd(node) {
    const post = (node.tweet_results || node.tweetResult || {}).result;
    const id = post && (post.rest_id || (post.tweet && post.tweet.rest_id));
    if (typeof id === 'string') ads.add(id);
  }

  function harvest(node, depth, onlyIfMissing, visited) {
    if (!node || typeof node !== 'object' || depth > 80) return;
    if (visited) {
      if (visited.has(node)) return;
      visited.add(node);
    }
    if (Array.isArray(node)) {
      for (const item of node) harvest(item, depth + 1, onlyIfMissing, visited);
      return;
    }
    const id = node.rest_id || node.id_str;
    if (typeof id === 'string') remember(id, node, onlyIfMissing);
    if (node.promotedMetadata || node.promoted_metadata) insight(() => noteAd(node));
    for (const key in node) {
      const value = node[key];
      if (value && typeof value === 'object') harvest(value, depth + 1, onlyIfMissing, visited);
    }
  }

  function ingest(data, onlyIfMissing) {
    if (data == null || data === '') return;
    tally.responses++;
    try {
      for (const part of typeof data === 'string' ? parse(data) : [data]) harvest(part, 0, onlyIfMissing === true);
      scheduleScan(document);
    } catch (error) {
      noteError('response', error);
    }
  }

  /** A response is one JSON text, or several, one per line, when X sends it in pieces. */
  function parse(text) {
    try {
      return [JSON.parse(text)];
    } catch (_) {
      const parts = [];
      if (text.includes('rest_id')) {
        for (const line of text.split('\n')) {
          const start = line.indexOf('{');
          if (start < 0) continue;
          try {
            parts.push(JSON.parse(line.slice(start)));
          } catch (_) {}
        }
      }
      if (!parts.length) tally.unreadable++;
      return parts;
    }
  }

  /** Counts embedded in the first page load. Older than live responses, so they only fill gaps. */
  function ingestInitial() {
    for (const name of ['__INITIAL_STATE__', '__INITIAL_DATA__']) {
      try {
        harvest(window[name], 0, true, new WeakSet());
      } catch (error) {
        noteError('page', error);
      }
    }
    scheduleScan(document);
  }

  /** Every JSON text inside a script, such as value:"{\\"data\\":...}". */
  function* jsonStringsIn(code) {
    for (let start = code.indexOf('"{'); start >= 0; start = code.indexOf('"{', start)) {
      let end = start;
      let escaped;
      do {
        end = code.indexOf('"', end + 1);
        escaped = false;
        for (let i = end - 1; code[i] === '\\'; i--) escaped = !escaped;
      } while (end >= 0 && escaped);
      if (end < 0) return;
      const literal = code.slice(start, end + 1);
      start = end + 1;
      if (!literal.includes('rest_id')) continue;
      try {
        yield JSON.parse(literal.replace(/\\x([\da-f]{2})/gi, '\\u00$1').replace(/\\'/g, "'"));
      } catch (_) {}
    }
  }

  /**
   * X may write the first screen of posts into the page as scripts instead of requesting it.
   * They arrive in pieces and may delete themselves, so each is read as soon as it is complete.
   */
  function watchScripts() {
    const waiting = new Set();
    const read = () => {
      for (const script of waiting) {
        if (script.isConnected && !script.nextSibling && document.readyState === 'loading') continue;
        waiting.delete(script);
        for (const json of jsonStringsIn(script.textContent)) ingest(json, true);
      }
    };
    const scripts = new MutationObserver((records) => {
      for (const { addedNodes } of records) {
        for (const node of addedNodes) if (node.nodeName === 'SCRIPT' && !node.src) waiting.add(node);
      }
      read();
    });
    scripts.observe(document, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', () => {
      read();
      setTimeout(() => scripts.disconnect(), 5000);
    }, { once: true });
  }

  const isApi = (url) => /\/graphql\/|\/i\/api\//.test(url);

  /** Not worth copying: media, and streams that may never end. */
  const isText = (res) => !/^(?:image|video|audio|font)\/|event-stream|octet-stream/.test(res.headers.get('content-type') || '');

  const originalFetch = window.fetch;
  window.fetch = function (input) {
    const promise = originalFetch.apply(this, arguments);
    try {
      if (isApi(String((input && (input.url || input.href)) || input || ''))) {
        promise
          .then((res) => (isText(res) ? res.clone().text() : null))
          .then(ingest)
          .catch(() => {});
      }
    } catch (_) {}
    return promise;
  };

  const xhrUrls = new WeakMap();
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    xhrUrls.set(this, String(url));
    return originalOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (isApi(xhrUrls.get(this) || '')) {
      this.addEventListener('load', () => {
        try {
          const type = this.responseType;
          if (type === '' || type === 'text') ingest(this.responseText);
          else if (type === 'json') ingest(this.response);
        } catch (_) {}
      }, { once: true });
    }
    return originalSend.apply(this, arguments);
  };

  /** The id of a post in X's own data, which some builds only keep encoded: "Tweet:123" in base64. */
  function idOf(node) {
    if (node.rest_id || node.id_str) return String(node.rest_id || node.id_str);
    try {
      return (atob(node.__id).match(/^Tweet:(\d+)$/) || [])[1];
    } catch (_) {
      return undefined;
    }
  }

  /** Looks for a post among the properties of a React element, a few levels down. */
  function postIn(props, depth = 0) {
    if (!props || typeof props !== 'object' || depth > 3) return null;
    if (props.views && idOf(props)) return props;
    for (const name of ['tweet', 'post', 'props', 'children']) {
      for (const value of [props[name]].flat()) {
        const found = postIn(value, depth + 1);
        if (found) return found.retweeted_status || found;
      }
    }
    return null;
  }

  /** Last resort: X may keep the post in React's data for the elements it draws. */
  function fromReact(...elements) {
    for (const el of elements) {
      const key = Object.keys(el).find((k) => k.startsWith('__reactFiber'));
      let fiber = key && el[key];
      for (let i = 0; fiber && i < 40; i++, fiber = fiber.return) {
        const node = postIn(fiber.memoizedProps);
        if (node) return { id: idOf(node), node };
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // 2. Find each post's action bar and id
  // ---------------------------------------------------------------------------

  /** The direct child of the bar that holds an element. */
  function cellOf(bar, el) {
    while (el && el.parentElement !== bar) el = el.parentElement;
    return el;
  }

  /** The post's action bar and its known cells, or null. */
  function findBar(post) {
    const replies = [...post.querySelectorAll(ACTIONS.reply)].filter((r) => !r.closest(OURS) && r.closest(POST) === post);
    const reply = replies.pop();
    if (reply) {
      const like = [...post.querySelectorAll(ACTIONS.like)].filter((l) => !l.closest(OURS)).pop();
      // The bar is the closest ancestor that holds both buttons.
      let bar = reply.parentElement;
      while (bar && bar !== post && like && !bar.contains(like)) bar = bar.parentElement;
      if (!like) bar = reply.closest('[role="group"]');
      if (!bar || bar === post) return null;
      const cell = (action) => cellOf(bar, [...bar.querySelectorAll(ACTIONS[action])].find((e) => !e.closest(OURS)));
      return { bar, reply: cellOf(bar, reply), repost: cell('repost'), like: cell('like'), bookmark: cell('bookmark') };
    }
    // Names changed? Recognise the bar by its shape: a group of four or more icon buttons,
    // which X has always ordered reply, repost, like.
    const bar = [...post.querySelectorAll('[role="group"]')].reverse().find((group) => {
      const cells = [...group.children].filter((c) => !c.matches(OURS));
      return cells.length >= 4 && cells.every((c) => c.querySelector('svg') && (c.matches('button, a') || c.querySelector('button, a')));
    });
    if (!bar) return null;
    const [first, second, third] = [...bar.children].filter((c) => !c.matches(OURS));
    return { bar, reply: first, repost: second, like: third, bookmark: null };
  }

  const statusId = (link) => {
    const match = link && (link.getAttribute('href') || '').match(/\/status\/(\d+)/);
    return match ? match[1] : null;
  };

  /** The post's own id: its timestamp links to it. Quoted posts and links in the text don't count. */
  function findId(post, bar) {
    if (bar.id && bar.id.endsWith('-counts')) {
      const paired = statusId(document.getElementById(bar.id.slice(0, -'-counts'.length) + '-time'));
      if (paired) return paired;
    }
    const links = [...post.querySelectorAll('a[href*="/status/"]')].filter((a) => {
      const quote = a.parentElement.closest(QUOTE);
      return !(quote && post.contains(quote) && quote !== post) && !a.closest(OURS) && !a.closest(POST_TEXT);
    });
    return statusId(
      links.find((a) => a.id.endsWith('-time')) ||
      links.find((a) => a.querySelector('time')) ||
      links.find((a) => /\/status\/\d+\/?(?:[?#].*)?$/.test(a.getAttribute('href'))) ||
      links.find((a) => /\/status\/\d+\/(?:photo|video)\//.test(a.getAttribute('href')))
    );
  }

  const PROFILE = new RegExp('^/(?!(?:i|home|explore|search|notifications|messages|settings|compose|jobs|communities|lists)(?:/|$))' +
    '\\w+(?:/(?:with_replies|media|likes|highlights|articles|affiliates))?/?$');

  /** Whether views are wanted on this kind of page. */
  function wantedHere() {
    const path = location.pathname;
    if (/\/status\/\d/.test(path)) return settings.onReplies;
    if (/^\/home(?:\/|$)/.test(path)) return settings.onHome;
    if (/^\/(?:search|explore)(?:\/|$)/.test(path)) return settings.onSearch;
    return PROFILE.test(path) ? settings.onProfiles : true;
  }

  const isFocalPost = (id) => statusId({ getAttribute: () => location.pathname }) === id;

  /** Cells where X itself draws views or its analytics button. */
  function nativeCells(bar) {
    const found = [...bar.querySelectorAll(NATIVE_VIEWS)];
    for (const el of bar.querySelectorAll('[aria-label]')) {
      if (VIEWS_LABEL.test(el.getAttribute('aria-label'))) found.push(el);
    }
    return [...new Set(found.filter((el) => !el.closest(OURS)).map((el) => cellOf(bar, el)))];
  }

  const hasDigits = (el) => /\p{Nd}/u.test(el.textContent);

  // ---------------------------------------------------------------------------
  // 3. Draw the views button
  // ---------------------------------------------------------------------------

  const pageLang = () => document.documentElement.lang || navigator.language || 'en';

  /** Making a formatter costs far more than using it, and every post needs several. */
  const formatters = new Map();
  function format(n, options) {
    const lang = pageLang();
    const key = lang + JSON.stringify(options);
    try {
      if (!formatters.has(key)) formatters.set(key, new Intl.NumberFormat(lang, options));
      return formatters.get(key).format(n);
    } catch (_) {
      return String(n);
    }
  }
  const compact = (n) => format(n, { notation: 'compact', maximumFractionDigits: 1, roundingMode: 'trunc' });

  /** When a post was made. X's ids carry it: milliseconds since X's own epoch, above the lowest 22 bits. */
  const postedAt = (id) => (id.length >= 15 ? Number(BigInt(id) >> 22n) + 1288834974657 : undefined);

  /** Average per hour since it was posted. The first hour counts whole, so new posts aren't exaggerated. */
  function viewsPerHour(id, count) {
    const posted = postedAt(id);
    return posted === undefined ? undefined : Math.round(count / Math.max(1, (Date.now() - posted) / 3600000));
  }

  /** Replies, reposts and likes per view. */
  function rateOf({ count, replies, reposts, likes }) {
    const total = replies + reposts + likes;
    return count > 0 && !Number.isNaN(total) ? total / count : undefined;
  }
  const percent = (n) => format(n, { style: 'percent', maximumSignificantDigits: 2 });

  /** "3 hours ago", in the page's language. */
  function ageOf(id) {
    const posted = postedAt(id);
    if (posted === undefined) return undefined;
    const minutes = Math.max(0, (Date.now() - posted) / 60000);
    const [value, unit] = minutes < 60 ? [minutes, 'minute'] : minutes < 1440 ? [minutes / 60, 'hour']
      : minutes < 525600 ? [minutes / 1440, 'day'] : [minutes / 525600, 'year'];
    try {
      return new Intl.RelativeTimeFormat(pageLang(), { numeric: 'auto', style: 'short' }).format(-Math.floor(value), unit);
    } catch (_) {
      return undefined;
    }
  }

  const shownCount = (n) => (settings.exact ? format(n) : compact(n));

  /** The figures to draw for a post, the view count first. */
  function textFor(id, stat) {
    const { count } = stat;
    const rate = settings.rate ? rateOf(stat) : undefined;
    const parts = [shownCount(count)];
    const times = settings.breakout ? insight(() => timesUsual(id)) : undefined;
    if (times >= BREAKOUT) parts.push(['breakout', timesText(times)]);
    if (rate !== undefined) parts.push(percent(rate));
    const hourly = settings.perHour ? viewsPerHour(id, count) : undefined;
    if (hourly !== undefined) parts.push(compact(hourly) + '/h');
    // Drawn with its own icon: a bare number wouldn't say what it is.
    if (settings.bookmarks && stat.bookmarks !== undefined) parts.push(['bookmarks', compact(stat.bookmarks)]);
    return parts;
  }

  function wordFor(n) {
    const [one, many] = VIEWS_WORD[pageLang().toLowerCase().split('-')[0]] || VIEWS_WORD.en;
    return n === 1 ? one : many;
  }
  const labelFor = (n) => format(n) + ' ' + wordFor(n);

  /** The elements that directly hold a number inside a cell. X may keep two while animating. */
  function numberLeaves(cell) {
    const box = cell.querySelector(COUNT_TEXT) || cell;
    return [box, ...box.querySelectorAll('span')].filter((el) => !el.children.length && hasDigits(el));
  }

  /** The cell to copy: preferably one that shows a number and isn't coloured as active. */
  function pickTemplate({ reply, repost, like }) {
    const idle = (cell) => cell && !cell.querySelector('[data-testid="unlike"], [data-testid="unretweet"], [aria-pressed="true"]');
    return [reply, repost, like].find((cell) => idle(cell) && numberLeaves(cell).length) || reply;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function drawIcon(svg, shape = ICON_PATH) {
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', shape);
    svg.replaceChildren(path);
  }

  function buildCell(template, id, count, text) {
    const cell = template.cloneNode(true);
    // Cloned ids, names and menu/tooltip hooks would clash with X's own.
    for (const el of [cell, ...cell.querySelectorAll('*')]) {
      for (const name of ['id', 'aria-haspopup', 'aria-expanded', 'aria-pressed', 'aria-label', 'data-slot', 'data-testid',
        'data-base-ui-tooltip-trigger', 'data-engagement-action']) {
        if (name === 'data-testid' && el.matches(COUNT_TEXT)) continue; // still needed just below
        el.removeAttribute(name);
      }
      // X may have been halfway through a hover, a count animation or a disabled state.
      el.removeAttribute('disabled');
      el.removeAttribute('aria-disabled');
      if (el.style) for (const name of ['color', 'background-color', 'opacity', 'transform', 'transition']) el.style.removeProperty(name);
    }
    cell.setAttribute(ATTR, id);

    const svg = cell.querySelector('svg');
    if (svg) {
      svg.removeAttribute('data-icon');
      svg.removeAttribute('preserveAspectRatio');
      drawIcon(svg);
      // Our own box, so the icon stays centred whatever room X gives it.
      const icon = document.createElement('span');
      icon.setAttribute('data-vk-icon', '');
      svg.replaceWith(icon);
      icon.append(svg);
    }

    let [number, ...extra] = numberLeaves(cell);
    extra.forEach((el) => el.remove());
    if (!number) {
      number = document.createElement('span');
      number.style.cssText = 'padding-inline-start:4px;font-size:13px;line-height:16px';
      (svg ? svg.parentElement.parentElement : cell).after(number);
      if (!cell.contains(number)) cell.append(number);
    }
    cell.querySelectorAll('[data-testid]').forEach((el) => el.removeAttribute('data-testid'));
    const [main, ...rest] = text;
    number.replaceChildren(main);
    if (rest.length) {
      const more = document.createElement('span');
      more.setAttribute('data-vk-more', '');
      unfitted.add(cell);
      for (const part of rest) {
        const item = document.createElement('span');
        item.append(' · ');
        more.append(item);
        if (typeof part === 'string') {
          item.append(part);
          continue;
        }
        if (part[0] === 'breakout') {
          item.setAttribute('data-vk-breakout', '');
          item.append(part[1]);
          continue;
        }
        const svg = document.createElementNS(SVG_NS, 'svg');
        drawIcon(svg, CARD_ICONS[part[0]]);
        item.append(svg, part[1]);
      }
      number.append(more);
    }
    number.setAttribute('data-vk-number', '');
    // The extra figures need more room than X leaves for a count. "pre" also keeps the space before each dot.
    number.style.whiteSpace = 'pre';
    if (svg && settings.iconless) {
      // The icon's own box, never the number's, stays without width: its height keeps the number level with X's.
      let icon = svg;
      while (icon.parentElement !== cell && !icon.parentElement.contains(number)) icon = icon.parentElement;
      icon.setAttribute('data-vk-no-icon', '');
    }

    for (const event of ['pointerenter', 'focusin']) cell.addEventListener(event, () => fitPill(cell, number));

    const button = cell.matches('button, a') ? cell : cell.querySelector('button, a') || cell;
    const label = labelFor(count);
    button.setAttribute('aria-label', label);
    if (settings.card) attachCard(cell, id);
    else button.setAttribute('title', label);
    if (settings.click !== 'none') {
      cell.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (settings.click === 'copy') return copyPost(cell, id);
        // A new tab, so the timeline keeps its place.
        window.open('/i/status/' + id + '/analytics', '_blank', 'noopener');
      });
    }
    return cell;
  }

  /** Fits the hover background around the icon and the number. Measured, as X's own boxes differ between its layouts. */
  function fitPill(cell, number) {
    const icon = cell.querySelector('[data-vk-icon]:not([data-vk-no-icon], [data-vk-no-icon] *)');
    const range = document.createRange();
    range.selectNodeContents(number);
    const boxes = [range, icon].filter(Boolean).map((el) => el.getBoundingClientRect());
    const outer = cell.getBoundingClientRect();
    const left = Math.min(...boxes.map((box) => box.left));
    const right = Math.max(...boxes.map((box) => box.right));
    const middle = (Math.min(...boxes.map((box) => box.top)) + Math.max(...boxes.map((box) => box.bottom))) / 2;
    // The icon already has 3px of air inside its box, so its side gets less.
    const iconLeft = icon && boxes[1].left === left;
    const from = left - (iconLeft ? 8 : 11);
    const to = right + (icon && !iconLeft ? 8 : 11);
    cell.style.setProperty('--vk-pill-left', from - outer.left + 'px');
    cell.style.setProperty('--vk-pill-width', to - from + 'px');
    cell.style.setProperty('--vk-pill-middle', middle - outer.top + 'px');
  }

  /** Cells with extra figures, not yet checked for room. */
  const unfitted = new Set();

  /** Whether the bar's buttons need more room than it has. X lets some of them shrink below their content. */
  function overflows(bar) {
    let needed = 0;
    for (const child of bar.children) {
      const button = child.querySelector('button, a') || child;
      needed += Math.max(child.getBoundingClientRect().width, button.getBoundingClientRect().width);
    }
    return needed > bar.getBoundingClientRect().width + 1;
  }

  /** Leaves out the last extra figures where they don't fit. They are still in the details on hover. */
  function fit() {
    let tight = [...unfitted].filter((cell) => cell.isConnected);
    unfitted.clear();
    // All the measuring first and then all the hiding, so the browser lays the page out once per round.
    while (tight.length) {
      tight = tight.filter((cell) => overflows(cell.parentElement));
      tight = tight.filter((cell) => {
        const last = [...cell.querySelectorAll('[data-vk-more] > span:not([hidden])')].pop();
        if (last) last.hidden = true;
        return last;
      });
    }
  }

  let resizeTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      for (const more of document.querySelectorAll('[' + ATTR + '] [data-vk-more]')) {
        for (const item of more.children) item.hidden = false;
        unfitted.add(more.closest('[' + ATTR + ']'));
      }
      fit();
      observer.takeRecords();
    }, 150);
  });

  /** Copies "@ana · 12,345 Views · 5% · 1.2K/h" and the post's address. The details confirm it. */
  async function copyPost(cell, id) {
    const stat = stats.get(id);
    const { author } = seen.get(id) || {};
    const rate = rateOf(stat);
    const hourly = viewsPerHour(id, stat.count);
    const figures = [author, labelFor(stat.count), rate !== undefined && percent(rate), hourly !== undefined && compact(hourly) + '/h'];
    try {
      await navigator.clipboard.writeText(figures.filter(Boolean).join(' · ') + '\nhttps://x.com/' + (author ? author.slice(1) : 'i') + '/status/' + id);
    } catch (error) {
      return noteError('copy', error);
    }
    showCard(cell, id);
    if (!card) return;
    card.setAttribute('data-vk-copied', '');
    cardTimer = setTimeout(hideCard, 1500);
  }

  const CARD_ICONS = {
    breakout: 'M12 2c4 3 5.500 7 5 11l2.500 3v4l-4.500-2h-6l-4.500 2v-4L7 13c-.5-4 1-8 5-11zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    reach: 'M9 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zm8 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM2 20c0-4 3-6.500 7-6.500s7 2.500 7 6.500zm16 0c0-2.500-.8-4.500-2-6 3.500-.3 6 2 6 6z',
    rate: 'M12 21C5.500 16.500 2.500 12.700 2.500 8.900A5 5 0 0 1 12 6.600a5 5 0 0 1 9.500 2.300c0 3.800-3 7.600-9.500 12.100z',
    hourly: 'M13 2 4 14h6l-1 8 9-12h-6z',
    quotes: 'M10 6v6c0 3-1.500 5-4.500 6l-.8-1.700C6.300 15.500 7 14.500 7 13H4V6zm10 0v6c0 3-1.500 5-4.500 6l-.8-1.700c1.600-.8 2.300-1.800 2.300-3.300h-3V6z',
    bookmarks: 'M5 3h14v18l-7-5-7 5z',
    age: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm1 4h-2v7l5 3 1-1.700-4-2.300z',
  };
  let card = null;
  let cardCell = null;
  let cardTimer = 0;

  function hideCard() {
    clearTimeout(cardTimer);
    if (card) card.remove();
    card = null;
  }

  /** Everything known about a post, next to its view count. Only what X sent: nothing is estimated. */
  function showCard(cell, id) {
    hideCard();
    const stat = stats.get(id);
    if (!stat || !cell.isConnected) return;
    const optional = (value, show) => (value === undefined ? undefined : show(value));
    const figures = {
      breakout: optional(insight(() => timesUsual(id)), timesText),
      rate: optional(rateOf(stat), percent),
      hourly: optional(viewsPerHour(id, stat.count), (n) => compact(n) + '/h'),
      reach: optional(insight(() => reachOf(id)), percent),
      quotes: optional(stat.quotes, compact),
      bookmarks: optional(stat.bookmarks, compact),
      age: ageOf(id),
    };
    cardCell = cell;
    card = document.createElement('div');
    card.setAttribute('data-vk-card', id);
    card.setAttribute('aria-hidden', 'true'); // the button's own label says the count
    const title = document.createElement('b');
    title.textContent = labelFor(stat.count);
    const list = document.createElement('div');
    for (const name in figures) {
      if (figures[name] === undefined) continue;
      const item = document.createElement('span');
      item.setAttribute('data-vk-figure', name);
      const svg = document.createElementNS(SVG_NS, 'svg');
      drawIcon(svg, CARD_ICONS[name]);
      item.append(svg, figures[name]);
      list.append(item);
    }
    card.append(title);
    if (list.children.length) card.append(list);
    document.body.append(card);
    // Above the button, or below when there is no room, and never off the sides.
    const at = cell.getBoundingClientRect();
    const { width, height } = card.getBoundingClientRect();
    const left = Math.min(Math.max(8, at.left + at.width / 2 - width / 2), innerWidth - width - 8);
    const above = at.top - height - 10;
    card.style.left = left + 'px';
    card.style.top = (above > 8 ? above : at.bottom + 10) + 'px';
  }

  function attachCard(cell, id) {
    cell.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') return;
      clearTimeout(cardTimer);
      cardTimer = setTimeout(showCard, 250, cell, id);
    });
    cell.addEventListener('pointerleave', hideCard);
    cell.addEventListener('click', hideCard, true);
    // The same for the keyboard, but not after a click.
    cell.addEventListener('focusin', (event) => event.target.matches(':focus-visible') && showCard(cell, id));
    cell.addEventListener('focusout', hideCard);
  }
  addEventListener('scroll', hideCard, { passive: true, capture: true });

  /** Puts our cell where the settings say, unless it is already there. */
  function place(cell, { bar, reply, like, bookmark }) {
    if (settings.position === 'end') {
      if (bar.lastElementChild !== cell) bar.append(cell);
    } else if (settings.position === 'start') {
      if (reply.previousElementSibling !== cell) reply.before(cell);
    } else if (like) {
      if (like.nextElementSibling !== cell) like.after(cell);
    } else if (bookmark) {
      if (bookmark.previousElementSibling !== cell) bookmark.before(cell);
    } else if (cell.parentElement !== bar) {
      bar.append(cell);
    }
  }

  /** Adds the quoted post's views at the end of its card. */
  function processQuote(post, id) {
    const quotedId = settings.quoted && stats.get(id) && stats.get(id).quoted;
    const quoted = quotedId && stats.get(quotedId);
    // A link preview is also a card, but only a quoted post has a post's text, time or link inside.
    const card = quoted && [...post.querySelectorAll(QUOTE)].find((el) =>
      el.closest(POST) === post && el.querySelector(POST_TEXT + ', time, a[href*="/status/"]'));
    const existing = post.querySelector('[' + QUOTE_ATTR + ']');
    if (!card) return existing && existing.remove();
    const text = shownCount(quoted.count) + ' ' + wordFor(quoted.count);
    if (existing && existing.parentElement === card && existing.textContent === text) return;
    if (existing) existing.remove();
    const line = document.createElement('div');
    line.setAttribute(QUOTE_ATTR, quotedId);
    const svg = document.createElementNS(SVG_NS, 'svg');
    drawIcon(svg);
    line.append(svg, text);
    card.append(line);
  }

  // ---------------------------------------------------------------------------
  // The fastest growing posts among those that went by in this tab. Kept in memory, gone when it closes.
  // ---------------------------------------------------------------------------

  /** post id -> { author, text } */
  const seen = new Map();
  const TOP_SIZE = 5;

  const textOf = (id) => (seen.get(id) || {}).text || (stats.get(id) || {}).text || '';

  /** For when neither X's response nor the usual mark says which text is the post's. */
  function longestText(post) {
    const other = QUOTE + ', a, button, [role="group"], ' + OURS;
    const isOther = (el) => el && el !== post && post.contains(el);
    return [...post.querySelectorAll('[lang], [dir="auto"], p')]
      .filter((el) => !isOther(el.closest(other)))
      .map((el) => el.textContent.trim())
      .reduce((longest, text) => (text.length > longest.length ? text : longest), '');
  }

  function noteSeen(post, id) {
    if (seen.has(id) && textOf(id)) return; // X may draw the text after the rest
    const link = [...post.querySelectorAll('a[href*="/status/' + id + '"]')].map((a) => a.getAttribute('href').match(/^(?:https:\/\/[^/]+)?\/(\w+)\/status\//)).find(Boolean);
    const body = [...post.querySelectorAll(POST_TEXT)].find((el) => !el.closest(QUOTE) || !post.contains(el.closest(QUOTE)));
    seen.set(id, {
      author: link && link[1] !== 'i' ? '@' + link[1] : '',
      text: shorten(body ? body.textContent : (stats.get(id) || {}).text ? '' : longestText(post)),
    });
    // Every post names an "...-promoted" label, but only an ad has it.
    const labels = (post.getAttribute('aria-labelledby') || '').split(/\s+/).filter((name) => name.endsWith('-promoted'));
    if (labels.some((name) => post.contains(document.getElementById(name)))) ads.add(id);
    if (seen.size > MAX_ENTRIES) seen.delete(seen.keys().next().value);
    if (link && link[1] !== 'i') insight(() => accountOf(link[1]).posts.has(id) || addToAccount(link[1], id));
  }

  function topPosts() {
    return [...seen.keys()]
      .filter((id) => stats.has(id) && !ads.has(id))
      .map((id) => ({ ...rowFor(id), hourly: viewsPerHour(id, stats.get(id).count) }))
      .filter((post) => post.hourly !== undefined)
      .sort((a, b) => b.hourly - a.hourly)
      .slice(0, TOP_SIZE);
  }

  // ---------------------------------------------------------------------------
  // What is usual for each account, from its posts that were loaded in this tab
  // ---------------------------------------------------------------------------

  const BREAKOUT = 3; // times the usual views
  const ENOUGH = 5; // posts to know what is usual
  const MOST = 200; // posts to look at, so a long scroll doesn't get slower
  const SETTLED = 6 * 3600000; // younger posts are still collecting views

  const median = (numbers) => {
    const sorted = [...numbers].sort((a, b) => a - b);
    const half = sorted.length >> 1;
    return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
  };
  const timesText = (n) => '\u00d7' + format(n, { maximumFractionDigits: n < 10 ? 1 : 0 });
  const handleOf = (id) => (stats.get(id) || {}).author || ((seen.get(id) || {}).author || '').slice(1);

  /** An account's own posts, the last ones loaded, without its replies, which few people see. */
  const postsOf = (account) => [...account.posts].slice(-MOST).filter((id) => stats.has(id) && !stats.get(id).isReply);

  /** How many times the usual views of its account a post has. The post itself doesn't count as usual. */
  function timesUsual(id) {
    const handle = handleOf(id);
    if (!handle || !stats.has(id) || stats.get(id).isReply) return undefined;
    const account = accountOf(handle);
    account.sorted ??= postsOf(account)
      .filter((each) => !(Date.now() - postedAt(each) < SETTLED))
      .map((each) => ({ id: each, count: stats.get(each).count }))
      .sort((a, b) => a.count - b.count);
    // The median of the others, without copying the list for each post.
    const self = account.sorted.findIndex((each) => each.id === id);
    const others = account.sorted.length - (self < 0 ? 0 : 1);
    if (others < ENOUGH) return undefined;
    const other = (i) => account.sorted[self >= 0 && i >= self ? i + 1 : i].count;
    const half = others >> 1;
    const usual = others % 2 ? other(half) : (other(half - 1) + other(half)) / 2;
    return usual > 0 ? stats.get(id).count / usual : undefined;
  }

  /** Views per follower. */
  function reachOf(id) {
    const handle = handleOf(id);
    const followers = handle ? accountOf(handle).followers : 0;
    return followers > 0 ? stats.get(id).count / followers : undefined;
  }

  const rowFor = (id) => ({
    id,
    author: handleOf(id) && '@' + handleOf(id),
    text: textOf(id),
    kind: stats.get(id).kind,
    posted: postedAt(id),
    views: stats.get(id).count,
  });

  /** Small accounts whose posts went far beyond their followers. */
  function gemPosts() {
    return [...seen.keys()]
      .filter((id) => stats.has(id) && !ads.has(id) && stats.get(id).count >= 1000)
      .map((id) => ({ ...rowFor(id), followers: accountOf(handleOf(id) || '-').followers, reach: reachOf(id) }))
      .filter(({ followers, reach }) => followers >= 50 && followers <= 10000 && reach >= 3)
      .sort((a, b) => b.reach - a.reach)
      .slice(0, TOP_SIZE);
  }

  /** The group of posts that does best, when there are at least two with three posts each. */
  function bestGroup(ids, groupOf, usual) {
    const groups = new Map();
    for (const id of ids) {
      const name = groupOf(id);
      if (name !== undefined) groups.set(name, [...(groups.get(name) || []), stats.get(id).count]);
    }
    const [first, second] = [...groups].filter(([, counts]) => counts.length >= 3)
      .map(([name, counts]) => ({ name, times: median(counts) / usual })).sort((a, b) => b.times - a.times);
    return second && first.times >= 1.2 ? first : undefined;
  }

  /** What works for the account whose profile is open. */
  function profileReport() {
    const [, handle] = PROFILE.test(location.pathname) ? location.pathname.split('/') : [];
    if (!handle) return null;
    const account = accountOf(handle);
    const ids = postsOf(account).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
    const report = { handle: account.name, posts: ids.length, followers: account.followers };
    const settled = ids.filter((id) => !(Date.now() - postedAt(id) < SETTLED));
    if (settled.length < ENOUGH) return report;
    const usual = median(settled.map((id) => stats.get(id).count));
    if (!usual) return report;
    const rates = ids.map((id) => rateOf(stats.get(id))).filter((rate) => rate !== undefined);
    const hourOf = (id) => (postedAt(id) === undefined ? undefined : Math.floor(new Date(postedAt(id)).getHours() / 3) * 3);
    return {
      ...report,
      usual,
      rate: rates.length ? median(rates) : undefined,
      reach: account.followers > 0 ? usual / account.followers : undefined,
      hour: bestGroup(settled, hourOf, usual),
      kind: bestGroup(settled, (id) => stats.get(id).kind, usual),
      bars: ids.slice(-40).map((id) => stats.get(id).count),
      best: ids.filter((id) => seen.has(id)).map((id) => ({ ...rowFor(id), times: timesUsual(id) }))
        .filter(({ times }) => times >= 1.5).sort((a, b) => b.times - a.times).slice(0, 3),
    };
  }

  // The popup asks through toggle.js, which reads the answer right after its event and removes it.
  document.addEventListener('vk-top', () => {
    document.documentElement.dataset.vkTop = JSON.stringify({
      rising: insight(topPosts) || [],
      gems: insight(gemPosts) || [],
      profile: insight(profileReport) || null,
    });
  });

  function clear(bar) {
    bar.querySelectorAll(OURS).forEach((el) => el.remove());
    bar.querySelectorAll('[' + REPLACED + ']').forEach((el) => el.removeAttribute(REPLACED));
  }

  function processPost(post) {
    const found = findBar(post);
    if (!found) return;
    const { bar } = found;
    sampleBars.push(bar);
    if (!wantedHere()) {
      post.removeAttribute(DIM);
      post.querySelectorAll('[' + QUOTE_ATTR + ']').forEach((el) => el.remove());
      return clear(bar);
    }

    const native = nativeCells(bar);
    if (native.some(hasDigits)) {
      // X still shows views on this post itself.
      working = true;
      const known = findId(post, bar);
      if (stats.has(known)) noteSeen(post, known);
      post.removeAttribute(DIM);
      return clear(bar);
    }

    let id = findId(post, bar);
    if (!stats.has(id)) {
      // Screen readers get a summary of the bar, which may include the views.
      const spoken = (bar.getAttribute('aria-label') || '').match(VIEWS_IN_LABEL);
      if (id && spoken) remember(id, { views: { count: spoken[1].replace(/\D/g, '') } }, true);
    }
    if (!stats.has(id)) {
      const react = fromReact(bar, post);
      if (react && (!id || react.id === id)) {
        id = react.id;
        remember(id, react.node, true);
      }
    }
    if (id) processQuote(post, id);
    const stat = stats.get(id);
    if (stat) noteSeen(post, id);
    // Only in timelines: under a post, nearly every reply would be faded.
    post.toggleAttribute(DIM, Boolean(stat) && stat.count < settings.dimBelow && !/\/status\/\d/.test(location.pathname));
    if (!stat || isFocalPost(id)) return clear(bar);
    working = true;
    if (stat.count < settings.minViews) return clear(bar);

    const text = textFor(id, stat);
    // Everything that changes how the cell looks: if it is the same, there is nothing to redraw.
    const key = [id, stat.count, ...text, settings.iconless, settings.click, settings.card].join('|');
    let cell = bar.querySelector(OURS);
    if (!cell || cell.dataset.vkKey !== key) {
      clear(bar);
      cell = buildCell(pickTemplate(found), id, stat.count, text);
      cell.dataset.vkKey = key;
    }
    cell.toggleAttribute('data-vk-hot', settings.highlight > 0 && stat.count >= settings.highlight);
    place(cell, found);
    // On your own posts X may draw an analytics button without a number: ours takes its place.
    native.forEach((el) => el.setAttribute(REPLACED, ''));
  }

  // ---------------------------------------------------------------------------
  // 4. Colours: always X's own, whatever its theme
  // ---------------------------------------------------------------------------

  // Our button is a copy of X's, but not its colours: X may be drawing the original as hovered, active,
  // disabled or in the previous theme. Everything here uses two colours read from the page instead.
  const sheet = new CSSStyleSheet();
  const cell = '[' + ATTR + ']';
  const quote = '[' + QUOTE_ATTR + ']';
  sheet.replaceSync(`
    html:not([data-vk-off]) [${REPLACED}] { display: none !important }
    ${cell} { min-width: max-content; cursor: pointer; position: relative !important; isolation: isolate }
    ${cell}, ${cell} * {
      color: var(--vk-color) !important; background-color: transparent !important; opacity: 1 !important;
      transform: none !important; text-decoration: none !important;
    }
    ${cell} * { transition: color .2s, background-color .2s !important }
    ${cell} svg, ${quote} svg { fill: currentColor !important; stroke: none !important }
    ${cell} [data-vk-no-icon] {
      display: inline-flex !important; width: 0 !important; min-width: 0 !important; margin-inline: 0 !important;
      padding-inline: 0 !important; overflow: hidden !important; visibility: hidden !important;
    }
    [data-vk-icon] { display: inline-flex; align-items: center; justify-content: center }
    [data-vk-icon] > svg { display: block; flex: none; margin: 0 !important; padding: 0 !important; translate: none !important; scale: none !important }
    /* X's own hover background, copied with its button, would show under ours. */
    ${cell}::after, ${cell} *::before, ${cell} *::after { content: none !important }
    ${cell}::before {
      content: ""; position: absolute; z-index: -1; box-sizing: border-box; height: 34px; border-radius: 17px; pointer-events: none;
      left: var(--vk-pill-left, 0); width: var(--vk-pill-width, 100%); top: var(--vk-pill-middle, 50%); margin-top: -17px;
      transition: background-color .2s;
    }
    ${cell}[data-vk-hot], ${cell}[data-vk-hot] :not([data-vk-more]) { color: #ff7a00 !important }
    ${cell}[data-vk-hot] [data-vk-number] { font-weight: 700 !important }
    ${cell}:not(:hover) [data-vk-breakout] { color: #00ba7c !important; font-weight: 700 !important }
    ${cell} [data-vk-more] > [hidden] { display: none !important }
    ${cell} [data-vk-more] svg { width: 12px !important; height: 12px !important; margin-inline-end: 2px; vertical-align: -1.5px; display: inline }
    html:not([data-vk-off]) [${DIM}] { opacity: .35; transition: opacity .2s }
    html:not([data-vk-off]) [${DIM}]:is(:hover, :focus-within) { opacity: 1 }
    ${cell} [data-vk-more] { color: var(--vk-muted) !important; font-weight: 400 !important; white-space: pre !important; margin-inline-start: 3px }
    ${cell}:is(:hover, :focus-within:has(:focus-visible)) * { color: var(--vk-accent) !important }
    ${cell}:is(:hover, :focus-within:has(:focus-visible))::before {
      background-color: color-mix(in srgb, var(--vk-accent) 10%, transparent);
    }
    ${quote} {
      display: flex; align-items: center; gap: 4px; padding: 0 12px 10px;
      font-size: 13px; line-height: 16px; color: var(--vk-color);
    }
    ${quote} svg { width: 16px; height: 16px }
    [data-vk-card] {
      position: fixed; z-index: 2147483647; pointer-events: none; box-sizing: border-box; max-width: 420px; padding: 12px 16px;
      border-radius: 16px; background: var(--vk-page); color: var(--vk-text); font: 13px/16px TwitterChirp, -apple-system, "Segoe UI", sans-serif;
      box-shadow: 0 0 15px rgb(101 119 134 / .25), 0 0 3px 1px rgb(101 119 134 / .2);
    }
    [data-vk-off] [data-vk-card] { display: none }
    [data-vk-card] b { display: block; font-size: 15px; line-height: 20px; font-weight: 700 }
    [data-vk-copied] b::before { content: "\\2713\\00a0"; color: #00ba7c }
    html[data-vk-no-grok]:not([data-vk-off]) :is(article, [data-testid="tweet"]) :is(${GROK}, div:has(> ${GROK}:only-child)) { display: none !important }
    [data-vk-card] div { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 8px; color: var(--vk-muted) }
    [data-vk-card] span { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap }
    [data-vk-card] svg { width: 14px; height: 14px; fill: currentColor }
  `);
  const colours = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet, colours];

  const THEME_PAGE = { light: ['#fff', '#0f1419'], dim: ['#15202b', '#f7f9f9'], dark: ['#000', '#e7e9ea'] };
  const THEME_MUTED = { light: 'rgb(83, 100, 113)', dim: 'rgb(139, 152, 165)', dark: 'rgb(113, 118, 123)' };
  /** X's six accent colours. Anything else we read isn't an accent. */
  const ACCENTS = ['rgb(29, 155, 240)', 'rgb(255, 212, 0)', 'rgb(249, 24, 128)', 'rgb(120, 86, 255)', 'rgb(255, 122, 0)', 'rgb(0, 186, 124)'];
  const ACCENT_SOURCES = '[data-testid="tweetText"] a, [data-testid="SideNav_NewTweet_Button"], [data-testid="tweetButtonInline"], [role="tab"][aria-selected="true"] div';

  const channels = (color) => (color.match(/[\d.]+/g) || []).map(Number);

  function pageTheme() {
    for (const el of [document.body, document.documentElement]) {
      if (!el) continue;
      const [red, green, blue, alpha = 1] = channels(getComputedStyle(el).backgroundColor);
      if (!alpha) continue;
      if (red + green + blue > 382) return 'light';
      return blue - red > 12 ? 'dim' : 'dark';
    }
    const { theme } = document.documentElement.dataset;
    if (theme === 'light' || theme === 'dark') return theme;
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  /** The grey most of X's own buttons have right now. One may be hovered or active, but not most. */
  function buttonGrey(bars) {
    const votes = new Map();
    for (const bar of bars) {
      for (const svg of bar.querySelectorAll('svg')) {
        if (svg.closest(OURS)) continue;
        const { color } = getComputedStyle(svg);
        const [red, green, blue] = channels(color);
        if (Math.max(red, green, blue) - Math.min(red, green, blue) < 40) votes.set(color, (votes.get(color) || 0) + 1);
      }
    }
    const [best] = [...votes].sort((a, b) => b[1] - a[1]);
    return best && best[1] > 1 ? best[0] : null;
  }

  function pageAccent() {
    for (const el of [...document.querySelectorAll(ACCENT_SOURCES)].slice(0, 20)) {
      const { color, backgroundColor } = getComputedStyle(el);
      const found = ACCENTS.find((accent) => accent === color || accent === backgroundColor);
      if (found) return found;
    }
    return null;
  }

  let sampleBars = [];
  let accent = ACCENTS[0];
  let lastLook = '';

  // Reading colours makes the browser work out the page's styles, so while scrolling it is done once a second at most.
  const COLOURS_EVERY = 1000;
  let colourTimer = null;
  let barsRead = false;
  let coloursAt = -COLOURS_EVERY;

  function refreshColours() {
    const wait = coloursAt + COLOURS_EVERY - performance.now();
    if (wait <= 0 || (!barsRead && sampleBars.length)) return updateColours();
    colourTimer ??= setTimeout(updateColours, wait);
  }

  function updateColours() {
    clearTimeout(colourTimer);
    colourTimer = null;
    coloursAt = performance.now();
    barsRead ||= sampleBars.length > 0;
    const bars = sampleBars.slice(0, 5);
    sampleBars = [];
    const theme = pageTheme();
    accent = pageAccent() || accent;
    const muted = buttonGrey(bars) || THEME_MUTED[theme];
    const look = JSON.stringify({ theme, accent });
    // A colour of your own also replaces X's accent on hover, so the button doesn't flash between two colours.
    const own = settings.color === 'auto' ? null : settings.color;
    const rule = `:root { --vk-muted: ${muted}; --vk-color: ${own || muted}; --vk-accent: ${own || accent}; ` +
      `--vk-page: ${THEME_PAGE[theme][0]}; --vk-text: ${THEME_PAGE[theme][1]} }`;
    if (rule !== updateColours.rule) colours.replaceSync((updateColours.rule = rule));
    // The popup dresses in the same theme.
    if (look !== lastLook) document.documentElement.dataset.vkLook = lastLook = look;
  }

  // X changes theme without reloading. Its own colours may take a moment to settle.
  function onThemeChange() {
    const look = () => {
      coloursAt = -COLOURS_EVERY;
      scheduleScan(document);
    };
    look();
    setTimeout(look, 400);
  }
  const themeObserver = new MutationObserver(onThemeChange);
  const themeAttributes = { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] };
  themeObserver.observe(document.documentElement, themeAttributes);
  document.addEventListener('DOMContentLoaded', () => themeObserver.observe(document.body, themeAttributes), { once: true });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', onThemeChange);

  // The extension writes the popup's settings to <html data-vk-settings>. The userscript has none.
  function readSettings() {
    let saved = {};
    try {
      saved = JSON.parse(document.documentElement.dataset.vkSettings || '{}');
    } catch (_) {}
    const next = { ...DEFAULTS };
    for (const name in DEFAULTS) {
      if (typeof saved[name] === typeof DEFAULTS[name]) next[name] = saved[name];
    }
    if (!/^#[\da-f]{6}$/i.test(next.color)) next.color = 'auto';
    if (saved.openAnalytics === false && !saved.click) next.click = 'none'; // how it was saved before 0.9
    if (JSON.stringify(next) === JSON.stringify(settings)) return;
    settings = next;
    document.documentElement.toggleAttribute('data-vk-no-grok', settings.hideGrok);
    coloursAt = -COLOURS_EVERY;
    scheduleScan(document);
  }
  new MutationObserver(readSettings).observe(document.documentElement, { attributes: true, attributeFilter: ['data-vk-settings'] });

  // ---------------------------------------------------------------------------
  // 5. Look only at what changed
  // ---------------------------------------------------------------------------

  const pending = new Set();
  let scheduled = false;
  let lastPath = location.pathname;

  function scheduleScan(scope) {
    pending.add(scope);
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(flush);
  }

  function flush() {
    scheduled = false;
    // Moving to another page changes which post is the main one.
    if (location.pathname !== lastPath) {
      hideCard();
      lastPath = location.pathname;
      pending.add(document);
    }
    const scopes = pending.has(document) ? [document] : [...pending];
    pending.clear();
    const posts = new Set();
    for (const scope of scopes) {
      if (scope !== document && scope.matches(POST)) posts.add(scope);
      else scope.querySelectorAll(POST).forEach((post) => posts.add(post));
    }
    for (const post of posts) {
      if (!post.isConnected) continue;
      try {
        processPost(post);
      } catch (error) {
        noteError('post', error);
      }
    }
    fit();
    // What we just drew is no news: without this, every post would be looked at twice.
    observer.takeRecords();
    if (posts.size) {
      refreshColours();
      scheduleHealthCheck();
    }
  }

  const observer = new MutationObserver((records) => {
    if (card && !cardCell.isConnected) hideCard(); // X took the post away from under the pointer
    for (const { target, addedNodes } of records) {
      if (target.nodeType !== 1 || target.closest(OURS)) continue;
      const post = target.closest(POST);
      if (post) {
        scheduleScan(post);
        continue;
      }
      for (const node of addedNodes) {
        if (node.nodeType === 1 && (node.matches(POST) || node.querySelector(POST))) scheduleScan(node);
      }
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });

  // ---------------------------------------------------------------------------
  // 6. Notice when X changes something and this stops working
  // ---------------------------------------------------------------------------

  // Written to <html data-vk-health>, where the extension picks it up for its icon and popup:
  //   ok         views are being shown
  //   no-data    there are posts, but no view count has arrived
  //   no-markup  counts arrive, but they can't be placed on any post
  const HEALTH_DELAY = 8000;
  const HEALTH_MIN_POSTS = 5;
  let working = false;
  let healthTimer = null;

  function scheduleHealthCheck() {
    if (working) return setHealth('ok');
    if (healthTimer == null) healthTimer = setTimeout(checkHealth, HEALTH_DELAY);
  }

  function checkHealth() {
    healthTimer = null;
    if (working) return setHealth('ok');
    const outcomes = [...document.querySelectorAll(POST)].map(outcomeOf);
    if (outcomes.length < HEALTH_MIN_POSTS || !wantedHere()) return;
    const unplaced = outcomes.filter((outcome) => outcome === 'no bar' || outcome === 'no id').length;
    if (stats.size && unplaced * 2 >= outcomes.length) return setHealth('no-markup');
    // Posts from before X counted views have none. That is not a failure.
    if (tally.uncounted || (stats.size && !tally.withoutViews)) return;
    setHealth('no-data');
  }

  function setHealth(value) {
    const { dataset } = document.documentElement;
    if (dataset.vkHealth !== value) dataset.vkHealth = value;
  }

  // ---------------------------------------------------------------------------
  // 7. A report to find out what went wrong, asked for from the popup
  // ---------------------------------------------------------------------------

  /** What became of a post on the page. */
  function outcomeOf(post) {
    if (!wantedHere()) return 'not wanted here';
    const found = findBar(post);
    if (!found) return 'no bar';
    if (found.bar.querySelector('[' + ATTR + ']')) return 'drawn';
    if (nativeCells(found.bar).some(hasDigits)) return 'shown by X';
    const id = findId(post, found.bar);
    if (!id) return 'no id';
    if (!stats.has(id)) return 'no count';
    return isFocalPost(id) ? 'main post' : stats.get(id).count < settings.minViews ? 'below minimum' : 'not drawn';
  }

  /** The bones of a post: tags and the names X gives them. No text, links, labels or ids. */
  function bonesOf(el, depth = 0) {
    if (depth > 14 || el.matches(OURS)) return '';
    const names = ['data-testid', 'data-engagement-action', 'role']
      .map((name) => [name, el.getAttribute(name)])
      .filter(([, value]) => value && /^[\w-]{1,40}$/.test(value) && !/\d{4}/.test(value))
      .map(([name, value]) => '[' + name + '=' + value + ']').join('');
    const inside = [...el.children].slice(0, 12).map((child) => bonesOf(child, depth + 1)).filter(Boolean);
    const isPlain = !names && !/^(?:article|a|button|svg|time|use)$/i.test(el.localName);
    if (isPlain) return inside.join(' ');
    return el.localName + names + (inside.length ? '(' + inside.join(' ') + ')' : '');
  }

  const pageKind = () => {
    const path = location.pathname;
    if (/\/status\/\d/.test(path)) return 'post';
    const [, first] = path.match(/^\/(home|search|explore|notifications|i)(?:\/|$)/) || [];
    return first || 'profile or other';
  };

  function report() {
    const outcomes = {};
    let puzzle = null;
    for (const post of document.querySelectorAll(POST)) {
      const outcome = outcomeOf(post);
      outcomes[outcome] = (outcomes[outcome] || 0) + 1;
      if (/^no/.test(outcome)) puzzle ||= post;
    }
    return {
      page: pageKind(),
      language: pageLang(),
      health: document.documentElement.dataset.vkHealth || 'unknown',
      posts: outcomes,
      known: stats.size,
      accounts: accounts.size,
      withFollowers: [...accounts.values()].filter(({ followers }) => followers !== undefined).length,
      ...tally,
      ...(fieldsWithoutViews && { fieldsWithoutViews }),
      errors: Object.fromEntries(errors),
      settings,
      ...(puzzle && { markup: bonesOf(puzzle).slice(0, 3000) }),
    };
  }

  document.addEventListener('vk-report', () => {
    document.documentElement.dataset.vkReport = JSON.stringify(report());
  });

  readSettings();
  watchScripts();
  ingestInitial();
  document.addEventListener('DOMContentLoaded', ingestInitial, { once: true });
})();
