(() => {
  const version = 'Marte-42';
  const versionCode = '108c531e4ae7ab6834384dfb177d9e0235d67c183f5374eb3c195083a19381c4';
  globalThis.EVOTV_PWA_RELEASE = Object.freeze({
    version,
    versionCode,
    cacheId: `${version}${versionCode}`,
  });
})();
