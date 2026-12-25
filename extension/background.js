// The icon's badge: "OFF" while views are switched off, "!" while they can't be shown because X changed something.
const api = globalThis.browser ?? globalThis.chrome;

async function refresh() {
  const { health, enabled } = await api.storage.local.get({ health: 'ok', enabled: true });
  const broken = health === 'no-data' || health === 'no-markup';
  api.action.setBadgeBackgroundColor({ color: enabled ? '#f4212e' : '#536471' });
  api.action.setBadgeText({ text: !enabled ? 'OFF' : broken ? '!' : '' });
}

// What failed yesterday, or in the previous version, may well work now.
async function start() {
  await api.storage.local.remove('health');
  refresh();
}
api.runtime.onInstalled.addListener(start);
api.runtime.onStartup.addListener(start);
api.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.health || changes.enabled)) refresh();
});

// The keyboard shortcut does the same as the popup's switch.
api.commands?.onCommand.addListener(async (command) => {
  if (command !== 'toggle-views') return;
  const { enabled } = await api.storage.local.get({ enabled: true });
  api.storage.local.set({ enabled: !enabled });
});
