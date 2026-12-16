(() => {
  const version = 'Marte-39';
  const versionCode = '134b849aa4257dd3d9e8d8d1d2fc8820ba7536d6278ccc4db6babc90c2d2e05a';
  globalThis.EVOTV_PWA_RELEASE = Object.freeze({
    version,
    versionCode,
    cacheId: `${version}${versionCode}`,
  });
})();
