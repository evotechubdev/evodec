(() => {
  const version = 'Marte-07';
  const versionCode = '42b1c3675de6ffd70dd581041c9bc33cfb9115ee79d172fd4fd4607ab6e92a16';
  globalThis.EVOTV_PWA_RELEASE = Object.freeze({
    version,
    versionCode,
    cacheId: `${version}${versionCode}`,
  });
})();
