(() => {
  const version = 'Marte-14';
  const versionCode = '0853342bd41f64e59e40018451837f4bd70c17cfe924ce2dacef364490ccdc04';
  globalThis.EVOTV_PWA_RELEASE = Object.freeze({
    version,
    versionCode,
    cacheId: `${version}${versionCode}`,
  });
})();
