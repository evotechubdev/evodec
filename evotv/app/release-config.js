(() => {
  const version = 'Marte-09';
  const versionCode = '0ca3d55f117df77ab158f31434a7965a4ff11b6aaf93d5fe8e81b8f98c7d5b07';
  globalThis.EVOTV_PWA_RELEASE = Object.freeze({
    version,
    versionCode,
    cacheId: `${version}${versionCode}`,
  });
})();
