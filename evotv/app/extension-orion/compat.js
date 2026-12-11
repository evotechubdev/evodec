'use strict';

(() => {
  const browserApi = globalThis.browser;
  const chromeApi = globalThis.chrome;
  const api = browserApi?.runtime ? browserApi : chromeApi?.runtime ? chromeApi : browserApi || chromeApi || null;
  const promiseNamespace = api === browserApi;

  function runtimeError() {
    return chromeApi?.runtime?.lastError || api?.runtime?.lastError || null;
  }

  function callbackCall(target, method, args) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        if (error) reject(error);
        else resolve(value);
      };
      const callback = value => {
        const error = runtimeError();
        finish(error ? new Error(String(error.message || error)) : null, value);
      };
      try {
        const returned = target[method](...args, callback);
        if (returned?.then) returned.then(value => finish(null, value), error => finish(error));
      } catch (callbackError) {
        try {
          const returned = target[method](...args);
          if (returned?.then) returned.then(value => finish(null, value), error => finish(error));
          else finish(null, returned);
        } catch (error) { finish(error || callbackError); }
      }
    });
  }

  function apiCall(target, method, ...args) {
    if (!target || typeof target[method] !== 'function') {
      return Promise.reject(new Error(`WEBEXTENSION_${String(method).toUpperCase()}_UNAVAILABLE`));
    }
    if (!promiseNamespace) return callbackCall(target, method, args);
    try {
      const returned = target[method](...args);
      return returned?.then ? returned : Promise.resolve(returned);
    } catch {
      return callbackCall(target, method, args);
    }
  }

  const storageArea = api?.storage?.session || api?.storage?.local || null;
  const storage = Object.freeze({
    kind: api?.storage?.session ? 'session' : storageArea ? 'local' : '',
    get: keys => apiCall(storageArea, 'get', keys),
    set: values => apiCall(storageArea, 'set', values),
    remove: keys => apiCall(storageArea, 'remove', keys),
  });
  const compat = Object.freeze({
    api,
    storage,
    sendMessage: message => apiCall(api?.runtime, 'sendMessage', message),
    createTab: options => apiCall(api?.tabs, 'create', options),
    getManifest: () => api?.runtime?.getManifest?.() || null,
  });

  globalThis.EvotvExtensionApi = api;
  globalThis.EvotvExtensionCompat = compat;
})();
