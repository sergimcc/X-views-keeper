const api = globalThis.browser ?? globalThis.chrome;
const t = (name) => api.i18n.getMessage(name);
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const lang = api.i18n.getUILanguage();
const format = (n, options) => new Intl.NumberFormat(lang, options).format(n);
const compact = (n, digits = 1) => format(n, { notation: 'compact', maximumFractionDigits: digits, roundingMode: 'trunc' });

root.lang = lang;
for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
for (const el of document.querySelectorAll('[data-i18n-title]')) {
  el.title = t(el.dataset.i18nTitle);
  el.querySelector('input').setAttribute('aria-label', el.title);
}
$('top').title = t('radar');
$('top').setAttribute('aria-label', t('radar'));
$('version').textContent = 'v' + api.runtime.getManifest().version;

// Only shown once the manifest names a home page.
const { homepage_url: homepage } = api.runtime.getManifest();
if (homepage) {
  $('home').href = homepage;
  $('home').hidden = false;
}

// --- Settings -------------------------------------------------------------

// The defaults, the same as in content.js.
const settings = {
  enabled: true, color: 'auto', iconless: false, exact: false, position: 'like', minViews: 0,
  click: 'open', onHome: true, onProfiles: true, onSearch: true, onReplies: true, hideGrok: false, breakout: true, rate: false, perHour: false, highlight: 0, quoted: false, card: true,
  bookmarks: false, dimBelow: 0,
};
const VIRAL = 100000; // what the Viral button starts with
let viralFrom = VIRAL;

function save(changes) {
  Object.assign(settings, changes);
  api.storage.local.set(changes);
  render();
}

/** What can be used of some saved settings, which may come from an older version or from a file. */
function usable(saved) {
  const found = {};
  for (const name in settings) {
    if (typeof saved?.[name] === typeof settings[name]) found[name] = saved[name];
  }
  const allowed = {
    color: (value) => value === 'auto' || /^#[\da-f]{6}$/i.test(value),
    position: (value) => ['start', 'like', 'end'].includes(value),
    click: (value) => ['open', 'copy', 'none'].includes(value),
  };
  for (const name in allowed) if (name in found && !allowed[name](found[name])) delete found[name];
  for (const name of ['minViews', 'highlight', 'dimBelow']) if (!(found[name] >= 0)) delete found[name];
  if (saved?.openAnalytics === false && !saved.click) found.click = 'none'; // how it was saved before 0.9
  return found;
}

const wholeNumber = (input) => Math.max(0, Math.floor(Number(input.value)) || 0);

$('enabled').addEventListener('change', (e) => save({ enabled: e.target.checked }));
// Controls with data-setting stand for one setting each.
for (const input of document.querySelectorAll('[data-setting]')) {
  const read = { checkbox: () => input.checked, radio: () => input.value, number: () => wholeNumber(input), 'select-one': () => input.value }[input.type];
  input.addEventListener(input.type === 'number' ? 'input' : 'change', () => save({ [input.dataset.setting]: read() }));
}
// Once you leave a number, it shows what was understood.
for (const input of document.querySelectorAll('[type="number"]')) input.addEventListener('blur', () => render());
// The rest combine two, or need a word more.
for (const input of document.querySelectorAll('[name="style"]')) {
  input.addEventListener('change', () => save({ iconless: !input.value.includes('icon'), exact: input.value.includes('exact') }));
}
$('own').addEventListener('input', (e) => save({ color: e.target.value }));
$('own').addEventListener('click', (e) => save({ color: e.target.value }));
$('viral').addEventListener('change', (e) => save({ highlight: e.target.checked ? viralFrom : 0 }));
$('dim').addEventListener('change', (e) => save({ dimBelow: e.target.checked ? viralFrom : 0 }));
$('viral-from').addEventListener('input', (e) => {
  viralFrom = wholeNumber(e.target) || VIRAL;
  api.storage.local.set({ viralFrom });
  if (settings.highlight) save({ highlight: viralFrom });
  if (settings.dimBelow) save({ dimBelow: viralFrom });
});

// --- What it looks like ---------------------------------------------------

const SAMPLE = { views: 12345, rate: 0.05, hours: 10, saved: 180 };

for (const el of document.querySelectorAll('[data-sample]')) {
  // Some languages, like German, only shorten from a million.
  const short = compact(SAMPLE.views, 0);
  el.textContent = el.dataset.sample === 'exact' ? format(SAMPLE.views) : short === format(SAMPLE.views) ? compact(1200000) : short;
}

/** Shows the settings on the controls. The number being typed is left alone. */
function render() {
  const s = settings;
  $('enabled').checked = s.enabled;
  document.body.classList.toggle('off', !s.enabled);

  for (const input of document.querySelectorAll('[data-setting]')) {
    const value = s[input.dataset.setting];
    if (input.type === 'checkbox') input.checked = value;
    else if (input.type === 'radio') input.checked = input.value === value;
    else if (input !== document.activeElement) input.value = value || '';
  }
  const style = (s.iconless ? '' : 'icon-') + (s.exact ? 'exact' : 'short');
  document.querySelector(`[name="style"][value="${style}"]`).checked = true;
  $('viral').checked = s.highlight > 0;
  $('dim').checked = s.dimBelow > 0;
  if ($('viral-from') !== document.activeElement) $('viral-from').value = viralFrom;

  // A colour that isn't one of the swatches is one of your own.
  const own = !document.querySelector('[name="color"]:checked');
  $('own').parentElement.classList.toggle('chosen', own);
  if (own) {
    $('own').value = s.color;
    $('own').parentElement.style.setProperty('--c', s.color);
  }

  const views = $('views');
  if (s.color === 'auto') views.style.removeProperty('--views');
  else views.style.setProperty('--views', s.color);
  views.hidden = !s.enabled;
  views.classList.toggle('hot', s.highlight > 0);
  views.querySelector('svg').toggleAttribute('hidden', s.iconless);
  $('views-count').textContent = s.exact ? format(SAMPLE.views) : compact(SAMPLE.views);
  const more = [];
  if (s.rate) more.push(format(SAMPLE.rate, { style: 'percent' }));
  if (s.perHour) more.push(compact(Math.round(SAMPLE.views / SAMPLE.hours)) + '/h');
  $('views-more').textContent = more.map((text) => ' · ' + text).join('');
  if (s.bookmarks) {
    $('views-more').append(' · ', $('bookmark').content.cloneNode(true), compact(SAMPLE.saved));
  }
  $('preview').classList.toggle('full', more.length + s.bookmarks > 1);
  const spot = document.querySelector(`[data-spot="${s.position}"]`);
  if (s.position === 'start') spot.before(views);
  else spot.after(views);
}

// --- X's theme and health -------------------------------------------------

const WARNINGS = { 'no-data': t('noData'), 'no-markup': t('noMarkup') };

function renderHealth(health) {
  $('warning').textContent = WARNINGS[health] ?? '';
  $('warning').hidden = !WARNINGS[health];
}

function renderLook(look) {
  root.dataset.theme = look?.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  if (look?.accent) root.style.setProperty('--accent', look.accent);
}

// An X tab that was already open when ViewKeeper was installed or updated has to be reloaded once.
// Any other can say which of its posts are growing fastest.
let xTab = null;
async function meetTab() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (!/^https:\/\/((pro\.)?x|twitter)\.com\//.test(tab?.url ?? '')) return;
  xTab = tab;
  const alive = await api.tabs.sendMessage(tab.id, 'ping').catch(() => null);
  $('reload').hidden = alive === 'pong';
  $('top').hidden = alive !== 'pong';
  $('top').addEventListener('click', async () => {
    const show = $('top-list').hidden;
    if (show) drawRadar(await api.tabs.sendMessage(tab.id, 'top').catch(() => null));
    $('top-list').hidden = !show;
    document.querySelector('main').hidden = show;
    $('top').setAttribute('aria-pressed', show);
  });
  $('reload').addEventListener('click', async () => {
    await api.tabs.reload(tab.id);
    close();
  });
}
meetTab();

/** Says something on a button for a moment. */
function flash(button, text) {
  $(button).textContent = text;
  setTimeout(() => ($(button).textContent = t(button)), 2000);
}

$('export').addEventListener('click', () => {
  const file = new Blob([JSON.stringify({ viewkeeper: 1, ...settings, viralFrom }, null, 2)], { type: 'application/json' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: 'viewkeeper.json' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async (e) => {
  const [file] = e.target.files;
  e.target.value = ''; // so the same file can be chosen again
  try {
    const saved = JSON.parse(await file.text());
    if (saved?.viewkeeper !== 1) throw new TypeError('not ours');
    viralFrom = Number(saved.viralFrom) > 0 ? Math.floor(saved.viralFrom) : VIRAL;
    api.storage.local.set({ viralFrom });
    save(usable(saved));
    flash('import', t('done'));
  } catch {
    flash('import', t('badFile'));
  }
});

// What to send when something fails: numbers and names from X's code, never posts, people or addresses.
$('report').addEventListener('click', async () => {
  const seen = xTab && (await api.tabs.sendMessage(xTab.id, 'report').catch(() => null));
  const browser = navigator.userAgent.match(/(?:Firefox|Edg|Chrome)\/\d+/g)?.pop() ?? 'unknown';
  const text = JSON.stringify({ viewkeeper: api.runtime.getManifest().version, browser, tab: seen ?? (xTab ? 'needs a reload' : 'not X') }, null, 2);
  await navigator.clipboard.writeText(text);
  flash('report', t('copied'));
});

// --- Radar: what the open X tab knows -------------------------------------

/** Everything here was written by other people, so it is only ever added as text. */
const make = (tag, text = '', children = []) => {
  const el = Object.assign(document.createElement(tag), { textContent: text });
  el.append(...children);
  return el;
};
const times = (n) => '\u00d7' + format(n, { maximumFractionDigits: n < 10 ? 1 : 0 });
const percent = (n) => format(n, { style: 'percent', maximumSignificantDigits: 2 });

const KINDS = { video: t('video'), photo: t('photo'), link: t('link'), text: t('text') };
const dateOf = (posted) => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(posted);

/** A post is named by how it begins or, without words, by what it is and when it was posted. Never by its number. */
function postRow({ id, author, text, kind, posted }, detail, figure) {
  const name = text || [kind !== 'text' && KINDS[kind], posted && dateOf(posted)].filter(Boolean).join(' · ') || author || 'Post';
  const about = make('div', '', [make('span', name), make('small', [name !== author && author, detail].filter(Boolean).join(' · '))]);
  about.firstChild.title = name;
  const row = make('a', '', [about, make('strong', figure)]);
  return Object.assign(row, { href: 'https://x.com/i/status/' + id, target: '_blank', rel: 'noopener' });
}
const rows = (posts, draw) => posts.filter(({ id }) => /^\d+$/.test(id)).map(draw);
const orHint = (list, hint) => (list.length ? list : [make('p', t(hint))]);

/** One bar per post, oldest first, with a line at what is usual. */
function chart(bars, usual) {
  const NS = 'http://www.w3.org/2000/svg';
  const shape = (name, attributes) => {
    const el = document.createElementNS(NS, name);
    for (const key in attributes) el.setAttribute(key, attributes[key]);
    return el;
  };
  const most = Math.max(...bars);
  const svg = shape('svg', { viewBox: '0 0 288 56', class: 'bars-chart', role: 'img', 'aria-label': t('usual') + ' ' + compact(usual) });
  const step = 288 / bars.length;
  bars.forEach((views, i) => {
    const height = Math.max(2, (views / most) * 56);
    svg.append(shape('rect', { x: i * step + 1, y: 56 - height, width: Math.max(1, Math.min(step - 2, 24)), height, rx: 1.5, ...(views >= usual * 3 && { class: 'high' }) }));
  });
  const y = 56 - (usual / most) * 56;
  svg.append(shape('line', { x1: 0, x2: 288, y1: y, y2: y }));
  return svg;
}

function profilePanel(profile) {
  const loaded = make('h1', `${t('loaded')}: ${format(profile.posts)}`);
  if (!profile.usual) return [loaded, make('p', t('profileEmpty'))];
  const tile = (value, name) => make('div', '', [make('dd', value), make('dt', name)]);
  const figures = make('dl', '', [
    tile(compact(profile.usual), t('usual')),
    ...(profile.rate == null ? [] : [tile(percent(profile.rate), t('rate'))]),
    ...(profile.reach == null ? [] : [tile(percent(profile.reach), t('reach'))]),
  ]);
  const works = (name, value, n) => Object.assign(make('p', '', [make('span', name), make('b', `${value} · ${times(n)}`)]), { className: 'works' });
  const { hour, kind } = profile;
  return [
    loaded, figures, chart(profile.bars, profile.usual),
    ...(kind ? [works(t('bestKind'), KINDS[kind.name] ?? '', kind.times)] : []),
    ...(hour ? [works(t('bestHour'), `${hour.name}–${hour.name + 3} h`, hour.times)] : []),
    ...rows(profile.best, (post) => postRow({ ...post, author: '' }, format(post.views) + ' views', times(post.times))),
  ];
}

function drawRadar(found) {
  const { rising = [], gems = [], profile = null } = found ?? {};
  const panels = {
    ...(profile && { profile: ['@' + profile.handle, () => profilePanel(profile)] }),
    rising: [t('rising'), () => [make('h1', t('top')), ...orHint(rows(rising, (post) => postRow(post, format(post.views) + ' views', compact(post.hourly) + '/h')), 'topEmpty')]],
    gems: [t('gems'), () => [make('h1', t('gemsHint')), ...orHint(rows(gems, (post) => postRow(post, `${compact(post.followers)} ${t('followers')}`, times(post.reach))), 'gemsEmpty')]],
  };
  const tabs = document.querySelector('.tabs');
  const show = (name) => {
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', tab.dataset.panel === name);
    $('panel').replaceChildren(...panels[name][1]());
  };
  tabs.replaceChildren(...Object.entries(panels).map(([name, [title]]) => {
    const tab = Object.assign(make('button', title), { type: 'button', title });
    tab.dataset.panel = name;
    tab.addEventListener('click', () => show(name));
    return tab;
  }));
  show(Object.keys(panels)[0]);
}

renderLook();
render();
api.storage.local.get(null).then((saved) => {
  Object.assign(settings, usable(saved));
  viralFrom = settings.highlight || settings.dimBelow || Number(saved.viralFrom) || VIRAL;
  render();
  renderHealth(saved.health);
  renderLook(saved.look);
});
api.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  // Changed from the keyboard or from another window.
  Object.assign(settings, usable(Object.fromEntries(Object.entries(changes).map(([name, { newValue }]) => [name, newValue]))));
  if (changes.viralFrom) viralFrom = Number(changes.viralFrom.newValue) || VIRAL;
  render();
  if (changes.health) renderHealth(changes.health.newValue);
  if (changes.look) renderLook(changes.look.newValue);
});
