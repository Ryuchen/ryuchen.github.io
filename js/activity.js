(() => {
  'use strict';
  const worker = String(window.INK_PAYWALL_WORKER || '').replace(/\/+$/, '');
  if (!worker || navigator.doNotTrack === '1' || navigator.globalPrivacyControl ||
      !/^https:$/.test(location.protocol) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;

  function report(kind, topic) {
    fetch(worker + '/api/newsletter/activity', {
      method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, topic })
    }).catch(() => console.debug('站点统计暂不可用'));
  }

  const page = location.pathname.match(/^\/(posts|projects)\/([a-z0-9_-]{1,89})\/?$/i);
  if (location.pathname === '/') report('home', 'home');
  if (page) report(page[1], page[2].toLowerCase());
  if (page && page[1] === 'projects') {
    document.addEventListener('click', event => {
      const anchor = event.target.closest('.sh-project-detail-head a');
      if (!anchor || anchor.hostname !== 'github.com') return;
      const path = anchor.pathname.replace(/\/+$/, '');
      const type = path.endsWith('/issues') ? 'issue' : path.endsWith('/releases') ? 'release' : 'repo';
      report(type, page[2].toLowerCase());
    });
  }

  // Report only an exact catalog match after the reader has stopped typing.
  const topics = ['inkdock', 'gabbro', 'stralith', 'basaltbar', 'cicadax', 'firewatch',
                  'swift', 'hugo', 'macos', '机器学习', '推理', '大模型', '开源', '写作'];
  let timer;
  document.addEventListener('input', event => {
    if (!event.target.matches('.sh-search-input')) return;
    clearTimeout(timer);
    const term = event.target.value.trim().toLowerCase();
    if (topics.includes(term)) timer = setTimeout(() => report('search', term), 1200);
  });
})();
