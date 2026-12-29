// The queue as a list that follows the music: the song playing first, then what comes next. Worked out from the last
// reading of Spotify's queue and the songs Windows says play, so Spotify is asked again only when they part ways.

const same = (isSame, a, b) => Boolean(a && b) && isSame(a, b);

/** The list once `song` plays: moved on to it when it was coming up (the songs before it gone); null when it wasn't. */
function movedOn(songs, song, isSame) {
  const at = songs.findIndex((s) => same(isSame, s, song));
  return at < 0 ? null : songs.slice(at);
}

/** The list after a new reading: `next` behind the song playing. What stood already stays the very same songs (with their
 *  covers), and songs known further down than the reading went are kept. */
function readAgain(songs, playing, next, isSame) {
  const known = songs.length && same(isSame, songs[0], playing) ? songs : [];
  const fresh = [known[0] || playing, ...next].map((song, i) => {
    const old = i === 0 || same(isSame, known[i], song) ? known[i] : known.find((s) => same(isSame, s, song));
    return old ? { ...song, id: old.id, title: old.title, artist: old.artist, cover: old.cover ?? song.cover } : song;
  });
  const goesOn = known.length > fresh.length && fresh.every((s, i) => same(isSame, s, known[i]));
  return goesOn && next.length ? [...fresh, ...known.slice(fresh.length)] : fresh;
}

module.exports = { movedOn, readAgain };
