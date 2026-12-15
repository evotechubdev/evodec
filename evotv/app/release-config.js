(() => {
  const version = 'Marte-30';
  const versionCode = 'ce54e18b3b14f79657c7028f6c988c7c496c8abfeb30646f89bca7c1685c9a10';
  globalThis.EVOTV_PWA_RELEASE = Object.freeze({
    version,
    versionCode,
    cacheId: `${version}${versionCode}`,
  });
})();
