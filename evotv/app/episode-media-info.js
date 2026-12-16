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
