'use strict';

(() => {
  const chromeApi = globalThis.chrome;
  const browserApi = globalThis.browser;
  const candidates = [chromeApi, browserApi].filter(Boolean);
  const api = candidates.find(candidate => candidate?.runtime?.sendMessage && candidate?.storage?.session)
    || candidates.find(candidate => candidate?.runtime?.sendMessage)
    || candidates[0]
    || null;
  globalThis.EvotvExtensionApi = api;
})();
