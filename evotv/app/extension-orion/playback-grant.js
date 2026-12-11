'use strict';

(() => {
  const sessionStorage = globalThis.EvotvExtensionApi?.storage?.session;
  const PRIVATE_KEY_STORAGE = 'bridgePlaybackPrivateKey';
  const PUBLIC_KEY_STORAGE = 'bridgePlaybackPublicKey';
  const MAX_GRANT_BYTES = 8192;

  function bytesToBase64(value) {
    const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
    let binary = '';
    for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
    return btoa(binary);
  }

  function base64ToBytes(value, urlSafe = false) {
    let encoded = String(value || '');
    if (urlSafe) encoded = encoded.replace(/-/g, '+').replace(/_/g, '/');
    encoded += '='.repeat((4 - (encoded.length % 4)) % 4);
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  function validStoredKey(value) {
    return typeof value === 'string' && value.length >= 300 && value.length <= 5000
      && /^[A-Za-z0-9+/=]+$/.test(value);
  }

  async function importPrivateKey(value) {
    return crypto.subtle.importKey(
      'pkcs8',
      base64ToBytes(value),
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt'],
    );
  }

  async function ensureKey(storage = sessionStorage) {
    if (!storage) throw new Error('WEBEXTENSION_STORAGE_UNAVAILABLE');
    const stored = await storage.get([PRIVATE_KEY_STORAGE, PUBLIC_KEY_STORAGE]);
    if (validStoredKey(stored[PRIVATE_KEY_STORAGE]) && validStoredKey(stored[PUBLIC_KEY_STORAGE])) {
      try {
        await importPrivateKey(stored[PRIVATE_KEY_STORAGE]);
        return { publicKey: stored[PUBLIC_KEY_STORAGE] };
      } catch { /* gera um novo par abaixo */ }
    }
    const pair = await crypto.subtle.generateKey({
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    }, true, ['encrypt', 'decrypt']);
    const [publicKey, privateKey] = await Promise.all([
      crypto.subtle.exportKey('spki', pair.publicKey),
      crypto.subtle.exportKey('pkcs8', pair.privateKey),
    ]);
    const encoded = {
      [PUBLIC_KEY_STORAGE]: bytesToBase64(publicKey),
      [PRIVATE_KEY_STORAGE]: bytesToBase64(privateKey),
    };
    await storage.set(encoded);
    return { publicKey: encoded[PUBLIC_KEY_STORAGE] };
  }

  function grantPart(grant, name, minimum, maximum) {
    const value = String(grant?.[name] || '');
    if (value.length < minimum || value.length > maximum || !/^[A-Za-z0-9_-]+$/.test(value)) {
      throw new Error('PLAYBACK_GRANT_INVALID');
    }
    return base64ToBytes(value, true);
  }

  async function decryptGrant(grant, privateKeyValue) {
    if (!grant || grant.version !== 1 || JSON.stringify(grant).length > MAX_GRANT_BYTES) {
      throw new Error('PLAYBACK_GRANT_INVALID');
    }
    const privateKey = await importPrivateKey(privateKeyValue);
    const rawAesKey = await crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      privateKey,
      grantPart(grant, 'key', 100, 1000),
    );
    if (rawAesKey.byteLength !== 32) throw new Error('PLAYBACK_GRANT_INVALID');
    const aesKey = await crypto.subtle.importKey('raw', rawAesKey, 'AES-GCM', false, ['decrypt']);
    const encrypted = grantPart(grant, 'data', 16, 6000);
    const tag = grantPart(grant, 'tag', 16, 64);
    const sealed = new Uint8Array(encrypted.length + tag.length);
    sealed.set(encrypted);
    sealed.set(tag, encrypted.length);
    const plaintext = await crypto.subtle.decrypt({
      name: 'AES-GCM',
      iv: grantPart(grant, 'iv', 12, 32),
      tagLength: tag.length * 8,
    }, aesKey, sealed);
    return JSON.parse(new TextDecoder().decode(plaintext));
  }

  async function installGrant(grant, expectedProfile, storage = sessionStorage) {
    if (!storage) throw new Error('WEBEXTENSION_STORAGE_UNAVAILABLE');
    const profile = Number(expectedProfile);
    if (!Number.isInteger(profile) || profile < 1 || profile > 20) throw new Error('PLAYBACK_GRANT_INVALID');
    const stored = await storage.get(PRIVATE_KEY_STORAGE);
    if (!validStoredKey(stored[PRIVATE_KEY_STORAGE])) throw new Error('PLAYBACK_KEY_MISSING');
    const payload = await decryptGrant(grant, stored[PRIVATE_KEY_STORAGE]);
    const server = new URL(String(payload?.server || ''));
    const expiresAt = Number(payload?.expiresAt || 0);
    if (payload?.type !== 'profile-playback' || Number(payload.profile) !== profile
      || !['http:', 'https:'].includes(server.protocol) || server.username || server.password
      || server.search || server.hash || !String(payload.username || '') || !String(payload.password || '')
      || String(payload.username).length > 512 || String(payload.password).length > 512
      || !Number.isFinite(expiresAt) || expiresAt <= Date.now()
      || expiresAt > Date.now() + 24 * 60 * 60 * 1000) {
      throw new Error('PLAYBACK_GRANT_INVALID');
    }
    await storage.set({
      providerServer: server.href,
      providerLogin: String(payload.username),
      providerPassword: String(payload.password),
      providerProfile: profile,
      providerCredentialsExpiresAt: expiresAt,
      providerCredentialSource: 'backend-grant',
    });
    return { profile, expiresAt };
  }

  globalThis.EvotvPlaybackGrant = Object.freeze({ ensureKey, installGrant });
})();
