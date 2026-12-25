// Applies the popup's settings to open X tabs, instantly and without reloading,
// and saves what content.js reports (its health and X's theme) for the icon and the popup.
// Runs in the extension's isolated world (it needs extension storage); the views
// themselves are drawn by content.js in the page's world.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const root = document.documentElement;

  const style = document.createElement('style');
  style.textContent = 'html[data-vk-off] :is([data-vk-views],[data-vk-quote-views]){display:none!important}';
  root.appendChild(style);

  const apply = () => api.storage.local.get(null).then(({ enabled, health, look, ...settings }) => {
    root.toggleAttribute('data-vk-off', enabled === false);
    root.dataset.vkSettings = JSON.stringify(settings);
  });
  apply();
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some((name) => name !== 'health' && name !== 'look')) apply();
  });

  const reports = new MutationObserver(() => {
    if (!api.runtime?.id) return reports.disconnect(); // updated or removed while this tab was open
    const { vkHealth: health, vkLook: look } = root.dataset;
    api.storage.local.set({ ...(health && { health }), ...(look && { look: JSON.parse(look) }) });
  });
  reports.observe(root, { attributes: true, attributeFilter: ['data-vk-health', 'data-vk-look'] });

  // Lets the popup know this tab doesn't need a reload.
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message === 'ping') respond('pong');
    // content.js answers these on <html>, before dispatchEvent returns.
    const answer = { top: 'vkTop', report: 'vkReport' }[message];
    if (answer) {
      document.dispatchEvent(new CustomEvent('vk-' + message));
      respond(JSON.parse(root.dataset[answer] || 'null'));
      delete root.dataset[answer];
    }
  });
})();
