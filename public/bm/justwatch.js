(async () => {
  /* Where To Find bookmarklet: run on justwatch.com while signed in. Reads your Watchlist with
     your own JustWatch session and hands it to Where To Find. Nothing else is read or sent. */
  const APP = '__APP__';
  if (!/(^|\.)justwatch\.com$/.test(location.hostname)) {
    alert('Where To Find: open justwatch.com, sign in, then click this bookmark again.');
    return;
  }
  const cookie = document.cookie.split('; ').find((c) => c.startsWith('access_token='));
  if (!cookie) { alert('Where To Find: sign in to JustWatch first.'); return; }
  const win = window.open(APP + '/import', 'wtf_import');
  const token = decodeURIComponent(cookie.slice('access_token='.length));
  const country = (location.pathname.split('/')[1] || 'us').toUpperCase();
  const query = `query($after:String){titleListV2(country:${country},titleListType:WATCHLIST,first:100,sortBy:LAST_ADDED,after:$after){
    pageInfo{endCursor hasNextPage} edges{node{id objectType content(country:${country},language:"en"){title originalReleaseYear fullPath}
    ...on Show{seenState(country:${country}){seenEpisodeCount}}}}}}`;
  const items = [];
  try {
    let after = null;
    for (let page = 0; page < 50; page++) {
      const res = await fetch('https://apis.justwatch.com/graphql', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({ query, variables: { after } }),
      });
      const json = await res.json();
      const list = json.data && json.data.titleListV2;
      if (!list) throw new Error((json.errors && json.errors[0] && json.errors[0].message) || 'JustWatch did not return your list.');
      for (const { node } of list.edges) {
        items.push({
          extId: node.id,
          kind: node.objectType === 'SHOW' ? 'show' : 'movie',
          title: node.content.title,
          year: node.content.originalReleaseYear,
          url: 'https://www.justwatch.com' + node.content.fullPath,
          status: node.seenState && node.seenState.seenEpisodeCount > 0 ? 'current' : 'want',
        });
      }
      if (!list.pageInfo.hasNextPage) break;
      after = list.pageInfo.endCursor;
    }
  } catch (e) {
    if (win) win.close();
    alert('Where To Find: ' + e.message);
    return;
  }
  const msg = { type: 'wtf-import', source: 'justwatch', items };
  let tries = 0;
  const timer = setInterval(() => {
    if (!win || win.closed || ++tries > 120) return clearInterval(timer);
    win.postMessage(msg, APP);
  }, 500);
  addEventListener('message', (e) => { if (e.origin === APP && e.data === 'wtf-ack') clearInterval(timer); });
})();
