const CLOCK_WITH_SECONDS = /^\d{1,3}:[0-5]\d:[0-5]\d$/;
const TMDB_MINUTES = /^(\d{1,4})\s*min$/i;

function clockFromSeconds(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const remainder = seconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

export function episodeDurationClock(episode = {}) {
  const values = [episode.info?.duration, episode.duration]
    .map(value => String(value || '').trim()).filter(Boolean);
  if (episode.evo_extra_episode) {
    const minutes = Number(values.map(value => TMDB_MINUTES.exec(value)?.[1]).find(Boolean) || 0);
    const exactClock = values.find(value => CLOCK_WITH_SECONDS.test(value));
    if (exactClock) return exactClock.padStart(8, '0');
    return Number.isInteger(minutes) && minutes > 0 && minutes <= 1440
      ? clockFromSeconds(minutes * 60) : '';
  }

  const preciseClock = values.find(value => CLOCK_WITH_SECONDS.test(value) && !value.endsWith(':00'));
  if (preciseClock) return preciseClock.padStart(8, '0');
  const secondsValues = [episode.info?.duration_secs, episode.duration_secs]
    .map(Number).filter(value => Number.isInteger(value) && value > 0 && value <= 86_400);
  const durationSeconds = secondsValues.find(value => value % 60 !== 0) || secondsValues[0];
  if (durationSeconds) {
    return clockFromSeconds(durationSeconds);
  }
  const clock = values.find(value => CLOCK_WITH_SECONDS.test(value));
  return clock ? clock.padStart(8, '0') : '';
}
