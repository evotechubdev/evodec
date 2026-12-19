(() => {
  const version = 'Marte-45';
  const versionCode = 'e0c1f1fd6b658784326a30d259a2eef176a1382ff83da807d18f76384d8ac10a';
  globalThis.EVOTV_PWA_RELEASE = Object.freeze({
    version,
    versionCode,
    cacheId: `${version}${versionCode}`,
  });
})();
