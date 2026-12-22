// Preserve bookmarked multiplayer worlds and the art-review URLs.
const query = new URLSearchParams(location.search);
if (['world','art','quality','classic'].some(k => query.has(k))) {
  location.replace('/mine.html' + location.search + location.hash);
}
