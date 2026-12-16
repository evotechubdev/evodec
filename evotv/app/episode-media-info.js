export function premieredLabel(...values) {
  for (const value of values) {
    const raw = String(value || '').trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
      || /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
    if (!match) continue;
    const [year, month, day] = raw.includes('/')
      ? [match[3], match[2], match[1]] : [match[1], match[2], match[3]];
    const iso = `${year}-${month}-${day}`;
    const date = new Date(`${iso}T00:00:00Z`);
    if (!Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === iso) {
      return `Estreou ${day}/${month}/${year}`;
    }
  }
  return '';
}

export function episodeDetailBadges(episode = {}) {
  const info = episode.info || {};
  const badges = [];
  const rating = Number(info.rating ?? episode.rating);
  if (Number.isFinite(rating) && rating > 0 && rating <= 10) {
    badges.push({ text: `Avaliação TMDB ★ ${rating.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}/10`, kind: 'rating' });
  }
  const premiere = premieredLabel(info.releasedate, episode.releasedate);
  if (premiere) badges.push({ text: premiere, kind: 'release' });
  return badges;
}
