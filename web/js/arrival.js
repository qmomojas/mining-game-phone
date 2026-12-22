// Hide the pairing screen while the shared world and its excavation log load.
if (new URLSearchParams(location.search).get('enter') === 'world') {
  document.documentElement.classList.add('arriving');
  window.addEventListener('error', () => document.documentElement.classList.remove('arriving'), {once:true});
}
