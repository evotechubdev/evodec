function language(value) {
  const code = String(value || '').trim().toLowerCase();
  if (['por', 'pt', 'pt-br', 'pob'].includes(code)) return 'português';
  if (['eng', 'en', 'en-us'].includes(code)) return 'inglês';
  return code && code !== 'und' ? code : '';
}

function tracks(value) {
  if (Array.isArray(value)) return value;
  return value && typeof value === 'object' ? [value] : [];
}

function hasSubtitle(value) {
  if (Array.isArray(value)) return value.some(hasSubtitle);
  if (value && typeof value === 'object') {
    if (value.codec_type === 'subtitle') return true;
    if (['url', 'file', 'src', 'path'].some(key => hasSubtitle(value[key]))) return true;
    return Object.values(value).some(item => item && typeof item === 'object' && hasSubtitle(item));
  }
  return typeof value === 'string' && /^(?:https?:\/\/|data:|\/)/i.test(value.trim());
}

export function episodeMediaBadges(episode = {}) {
  const info = episode.info || {};
  const audioStreams = tracks(info.streams).filter(track => track?.codec_type === 'audio');
  const audio = [info.audio, info.audios, info.audio_tracks, audioStreams, episode.audioLanguages]
    .flatMap(tracks);
  const languages = [...new Set(audio.map(track => language(typeof track === 'string'
    ? track : track?.tags?.language || track?.language)).filter(Boolean))];
  const badges = [];
  if (languages.length > 1) badges.push('Dual áudio');
  else if (languages.length === 1) badges.push(`Áudio em ${languages[0]}`);
  if (hasSubtitle(info.subtitle) || hasSubtitle(info.subtitles)
    || tracks(info.streams).some(track => track?.codec_type === 'subtitle')) badges.push('Legendas');
  return badges;
}

export function episodeDetailBadges(episode = {}) {
  const info = episode.info || {};
  const badges = [];
  const rating = Number(info.rating ?? episode.rating);
  if (Number.isFinite(rating) && rating > 0 && rating <= 10) {
    badges.push({ text: `Avaliação Externa ★ ${rating.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}/10`, kind: 'rating' });
  }
  const release = String(info.releasedate || episode.releasedate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(release)) {
    const date = new Date(`${release}T00:00:00Z`);
    if (!Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === release) {
      const [year, month, day] = release.split('-');
      badges.push({ text: `Estreia ${day}/${month}/${year}`, kind: 'release' });
    }
  }
  return badges;
}
