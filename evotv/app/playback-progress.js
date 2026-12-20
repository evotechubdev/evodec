const validId = value => /^[a-z0-9._-]{1,128}$/i.test(String(value || ''));
const validKind = value => ['movie', 'series'].includes(String(value || ''));
const cleanNumber = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;

export class PlaybackProgress {
  constructor({ storage, remote = null } = {}) {
    this.storage = storage;
    this.storageKey = '';
    this.remote = remote;
    this.pendingRemote = new Map();
    this.pendingPlayed = new Set();
    this.remoteGeneration = 0;
    this.remoteBusy = false;
    this.remotePromise = null;
  }

  select(account, profile) {
    this.pendingRemote.clear();
    this.pendingPlayed.clear();
    this.remoteGeneration += 1;
    const number = Number(profile);
    this.storageKey = /^[a-f0-9]{8}$/.test(String(account)) && Number.isInteger(number) && number > 0
      ? `evo:playback-progress:v2:${account}:profile:${number}` : '';
  }

  key(media = {}) {
    const kind = String(media.kind || '');
    const id = String(media.mediaId ?? media.id ?? '').trim();
    return validKind(kind) && validId(id) ? `${kind}:${id}` : '';
  }

  all() {
    if (!this.storageKey || !this.storage) return {};
    try {
      const parsed = JSON.parse(this.storage.getItem(this.storageKey));
      return parsed?.version === 2 && parsed.items && typeof parsed.items === 'object' ? parsed.items : {};
    } catch { return {}; }
  }

  get(media) {
    const item = this.all()[this.key(media)];
    if (!item || typeof item !== 'object' || item.deleted === true) return null;
    const position = cleanNumber(item.position), duration = cleanNumber(item.duration);
    if (position < 3 || (duration > 0 && (position / duration >= 0.95 || duration - position <= 45))) return null;
    return { position, duration, updatedAt: cleanNumber(item.updatedAt) };
  }

  save(media, position, duration, { immediate = false } = {}) {
    const key = this.key(media);
    if (!key || !this.storageKey || !this.storage) return;
    position = cleanNumber(position);
    duration = cleanNumber(duration);
    const deleted = position < 3 || (duration > 0 && (position / duration >= 0.95 || duration - position <= 45));
    const item = {
      ...(deleted ? { deleted: true } : { position: Math.floor(position), duration: Math.floor(duration) }),
      updatedAt: Date.now(), syncPending: true,
      title: String(media.title || '').slice(0, 160), poster: String(media.poster || '').slice(0, 512),
      homeId: String(media.homeId || media.mediaId || '').slice(0, 32),
      homeTitle: String(media.homeTitle || media.title || '').slice(0, 160),
      source: media.show ? 'show' : String(media.kind || ''),
    };
    const items = this.all();
    items[key] = item;
    const entries = Object.entries(items).sort((a, b) => cleanNumber(b[1]?.updatedAt) - cleanNumber(a[1]?.updatedAt)).slice(0, 500);
    try { this.storage.setItem(this.storageKey, JSON.stringify({ version: 2, items: Object.fromEntries(entries) })); } catch {}
    this.queueRemote(key, item, immediate);
  }

  played(media, position = 0, duration = 0) {
    const key = this.key(media);
    if (!key || !this.storageKey || !this.storage) return false;
    const items = this.all();
    const previous = items[key]?.deleted === true ? {} : (items[key] || {});
    const item = {
      position: Math.floor(cleanNumber(position || previous.position)),
      duration: Math.floor(cleanNumber(duration || previous.duration)), updatedAt: Date.now(), syncPending: true,
      title: String(media.title || '').slice(0, 160), poster: String(media.poster || '').slice(0, 512),
      homeId: String(media.homeId || media.mediaId || '').slice(0, 32),
      homeTitle: String(media.homeTitle || media.title || '').slice(0, 160),
      source: media.show ? 'show' : String(media.kind || ''),
    };
    items[key] = item;
    try { this.storage.setItem(this.storageKey, JSON.stringify({ version: 2, items })); } catch {}
    this.pendingPlayed.add(key);
    this.queueRemote(key, item, true);
    return true;
  }

  validEntry(key, item) {
    return /^(movie|series):[a-z0-9._-]{1,128}$/i.test(key)
      && Number.isFinite(Number(item?.position || 0)) && Number(item?.position || 0) >= 0
      && Number.isFinite(Number(item?.duration || 0)) && Number(item?.duration || 0) >= 0
      && Number.isFinite(Number(item?.updatedAt)) && Number(item.updatedAt) > 0
      && Number(item.updatedAt) <= Date.now() + 300_000;
  }

  continueItems() {
    return Object.entries(this.all()).filter(([key, item]) => {
      if (!this.validEntry(key, item) || item.deleted === true) return false;
      const position = cleanNumber(item.position), duration = cleanNumber(item.duration);
      return (position >= 3 && (duration <= 0 || (position / duration < .95 && duration - position > 45)))
        || (cleanNumber(item.homeCountedAt) > 0 && duration <= 0);
    }).sort((left, right) => cleanNumber(right[1].updatedAt) - cleanNumber(left[1].updatedAt))
      .slice(0, 5).map(([key, item]) => {
        const separator = key.indexOf(':');
        const kind = key.slice(0, separator), id = key.slice(separator + 1);
        const homeId = String(item.homeId || id);
        if (!/^\d{1,20}$/.test(homeId) && !(kind === 'series' && /^tmdb-\d{1,20}$/.test(homeId))) return null;
        return {
          kind, id, homeId, title: String(item.homeTitle || item.title || '').slice(0, 160),
          episodeTitle: kind === 'series' ? String(item.title || '').slice(0, 160) : '',
          poster: String(item.poster || '').slice(0, 512), position: cleanNumber(item.position),
          duration: cleanNumber(item.duration), updatedAt: cleanNumber(item.updatedAt),
          profilePlays: cleanNumber(item.profilePlays), source: String(item.source || kind),
          extraSeries: /^tmdb-\d{1,20}$/.test(homeId), localFallback: true,
        };
      }).filter(Boolean);
  }

  toEntries(items, detailKeys = new Set()) {
    return Object.entries(items).filter(([key, item]) => this.validEntry(key, item))
      .map(([key, item]) => {
        const entry = [key, Number(item.position || 0), Number(item.duration || 0), Number(item.updatedAt), item.deleted === true];
        if (detailKeys.has(key)) entry.push(
          String(item.title || '').slice(0, 160), String(item.poster || '').slice(0, 512),
          String(item.homeId || key.slice(key.indexOf(':') + 1)).slice(0, 32),
          String(item.homeTitle || item.title || '').slice(0, 160),
          ['movie', 'series', 'show'].includes(item.source) ? item.source : key.slice(0, key.indexOf(':')),
        );
        return entry;
      });
  }

  queueRemote(key, item, immediate) {
    if (!this.remote?.sync) return;
    this.pendingRemote.set(key, item);
    if (this.pendingRemote.size > 500) {
      const recent = [...this.pendingRemote].sort((a, b) => cleanNumber(b[1]?.updatedAt) - cleanNumber(a[1]?.updatedAt)).slice(0, 500);
      this.pendingRemote = new Map(recent);
    }
    if (immediate) void this.flushRemote();
  }

  async syncRemote() {
    if (!this.storageKey || !this.remote?.sync) return false;
    const storageKey = this.storageKey, generation = this.remoteGeneration;
    const local = this.all();
    const entries = this.toEntries(local, new Set(Object.keys(local))).slice(0, 500);
    try {
      const response = await this.remote.sync(entries, []);
      if (generation !== this.remoteGeneration || storageKey !== this.storageKey) return false;
      const remoteItems = response?.items && typeof response.items === 'object' ? response.items : {};
      const merged = { ...local };
      for (const [key, item] of Object.entries(remoteItems)) {
        if (!merged[key] || cleanNumber(item?.updatedAt) >= cleanNumber(merged[key]?.updatedAt)) {
          merged[key] = { ...item, syncPending: false };
        }
      }
      for (const [key, item] of this.pendingRemote) merged[key] = item;
      this.storage?.setItem(storageKey, JSON.stringify({ version: 2, items: merged }));
      return true;
    } catch { return false; }
  }

  async flushRemote() {
    if (!this.remote?.sync || !this.pendingRemote.size || !this.storageKey) return false;
    if (this.remoteBusy) {
      await this.remotePromise;
      return this.pendingRemote.size ? this.flushRemote() : true;
    }
    this.remoteBusy = true;
    const generation = this.remoteGeneration;
    this.remotePromise = (async () => {
      try {
        const sent = new Map(this.pendingRemote);
        const played = [...this.pendingPlayed].filter(key => sent.has(key)).slice(0, 100);
        const response = await this.remote.sync(this.toEntries(Object.fromEntries(sent), new Set(played)), played);
        if (generation !== this.remoteGeneration || !this.storageKey) return false;
        const current = this.all();
        const remoteItems = response?.items && typeof response.items === 'object' ? response.items : {};
        for (const [key, item] of Object.entries(remoteItems)) {
          if (sent.has(key) && this.pendingRemote.get(key) === sent.get(key)) {
            this.pendingRemote.delete(key);
            this.pendingPlayed.delete(key);
          }
          if (!current[key] || cleanNumber(remoteItems[key]?.updatedAt) >= cleanNumber(current[key]?.updatedAt)) {
            current[key] = { ...item, syncPending: false };
          }
        }
        for (const [key, item] of this.pendingRemote) current[key] = item;
        this.storage.setItem(this.storageKey, JSON.stringify({ version: 2, items: current }));
        return true;
      } catch { return false; }
      finally { this.remoteBusy = false; }
    })();
    return this.remotePromise;
  }
}
