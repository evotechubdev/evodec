(() => {
  const version = 'Marte-39';
  const versionCode = 'd104aa90e577f2e12e18378c25df1ee956c095067c1ab4277e83513da50e9e4f';
  globalThis.EVOTV_PWA_RELEASE = Object.freeze({
    version,
    versionCode,
    cacheId: `${version}${versionCode}`,
  });
})();
