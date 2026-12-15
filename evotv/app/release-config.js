(() => {
  const version = 'Marte-27';
  const versionCode = '08b81bab917f50dc0ea2e50ee5794e416f330891f198ad3c656ec23af6fa07bf';
  globalThis.EVOTV_PWA_RELEASE = Object.freeze({
    version,
    versionCode,
    cacheId: `${version}${versionCode}`,
  });
})();
