(() => {
  const version = 'Marte-40';
  const versionCode = 'bff01fd444fbfa5868374e837577295186baaa63aed79878dcd93e2218782a3b';
  globalThis.EVOTV_PWA_RELEASE = Object.freeze({
    version,
    versionCode,
    cacheId: `${version}${versionCode}`,
  });
})();
