'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const tg = window.Telegram?.WebApp;
  try { tg?.ready(); tg?.expand(); tg?.disableVerticalSwipes?.(); tg?.setHeaderColor?.('#09090d'); tg?.setBackgroundColor?.('#09090d'); } catch (_) { /* Older Telegram clients. */ }
  const state = { base: '', config: {}, token: '', expires: 0, session: null, page: 'home', catalog: new Map(), detail: null, playing: null, hls: null, generation: 0, subtitle: '', browsePage: 1, searchVersion: 0 };
  const sameServer = /^\/miniapp(?:\/|$)/.test(location.pathname);
  const params = new URLSearchParams(location.search);
  const deepLink = params.get('w') || params.get('tgWebAppStartParam') || tg?.initDataUnsafe?.start_param || '';
  let history = [];
  try { const saved = JSON.parse(localStorage.getItem('dahab.web.continue.v1') || '[]'); if (Array.isArray(saved)) history = saved.filter(x => x && typeof x.id === 'string').slice(0, 40); } catch (_) { /* Private browsing storage may be unavailable. */ }
  function node(tag, text, cls) { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (cls) el.className = cls; return el; }
  function safeURL(value, base = state.base || location.href) { try { const url = new URL(value, base); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; } catch (_) { return ''; } }
  function notice(message) { $('notice').replaceChildren(node('span', message)); const retry = node('button', 'إعادة الاتصال', 'secondary'); retry.onclick = () => boot(); $('notice').append(retry); $('notice').hidden = false; }
  async function fetchTimed(url, options = {}, timeout = 15000) { const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeout); try { return await fetch(url, { ...options, signal: controller.signal }); } finally { clearTimeout(timer); } }
  async function discover() {
    const response = await fetchTimed('./config.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('تعذر قراءة إعدادات التطبيق.');
    state.config = await response.json();
    if (sameServer) { state.base = location.origin; return; }
    const pointer = safeURL(state.config.endpointPointer);
    if (!pointer?.startsWith('https://')) throw new Error('رابط اكتشاف السيرفر غير صالح.');
    const res = await fetchTimed(pointer + (pointer.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store', credentials: 'omit' });
    if (!res.ok) throw new Error('تعذر اكتشاف رابط السيرفر الحالي.');
    const endpoint = new URL((await res.text()).trim());
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || !['', '/'].includes(endpoint.pathname) || endpoint.search || endpoint.hash) throw new Error('رابط السيرفر غير صالح.');
    state.base = endpoint.origin;
  }
  async function session() {
    if (state.token && Date.now() < state.expires) return;
    if (!state.session) state.session = (async () => {
      const res = await fetchTimed(state.base + '/api/web/session', { method: 'POST', credentials: 'omit', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initData: tg?.initData || '' }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error === 'rate_limited' ? 'طلبات كثيرة. انتظر قليلاً ثم حاول مجدداً.' : body.error === 'telegram_auth_not_configured' ? 'تسجيل دخول تيليجرام غير مهيأ على السيرفر بعد.' : 'تعذر إنشاء جلسة آمنة. تحقق من إعداد نطاق الواجهة على السيرفر.');
      state.token = body.token; state.expires = Date.now() + (body.expires_in - 60) * 1000;
    })().finally(() => { state.session = null; });
    return state.session;
  }
  async function api(path, query = {}, retry = true) {
    await session();
    const url = new URL(path, state.base); url.search = new URLSearchParams(query);
    let response;
    try { response = await fetchTimed(url.href, { credentials: 'omit', cache: 'no-store', headers: { 'X-Dahab-Web-Session': state.token } }, path.includes('/race') ? 25000 : 20000); }
    catch (error) { if (retry && !sameServer) { state.token = ''; await discover(); return api(path, query, false); } throw error; }
    if (response.status === 401 && retry) { state.token = ''; return api(path, query, false); }
    const body = await response.json();
    if (!response.ok || body.ok === false) throw new Error(response.status === 429 ? 'طلبات كثيرة. حاول بعد دقيقة.' : 'تعذر تحميل المحتوى الآن. حاول مجدداً.');
    return body;
  }
  function artwork(item) {
    const wrap = node('div', '▶', 'poster');
    const src = item.poster || item.image;
    if (src) { const image = new Image(); image.loading = 'lazy'; image.decoding = 'async'; image.alt = ''; const url = safeURL(src); if (url) { image.src = url; image.onerror = () => image.remove(); wrap.append(image); } }
    return wrap;
  }
  function card(item, resume = false) {
    state.catalog.set(String(item.id), item);
    const button = node('button', undefined, 'card'); button.type = 'button';
    const cover = artwork(item); button.append(cover, node('strong', item.title || item.name || 'دهب TV'), node('small', [item.year, item.type === 'series' ? 'مسلسل' : 'فيلم', resume && item.episode ? 'الحلقة ' + item.episode : ''].filter(Boolean).join(' · ')));
    if (resume && item.duration > 0) { const progress = node('progress', undefined, 'progress'); progress.max = item.duration; progress.value = item.position || 0; progress.setAttribute('aria-label', 'تقدم المشاهدة'); cover.append(progress); }
    button.onclick = () => openDetail(String(item.id), resume ? item : null);
    return button;
  }
  function section(title, items, more) {
    const sectionEl = node('section'); const heading = node('div', undefined, 'section-heading'); heading.append(node('h2', title));
    if (more) { const link = node('a', 'عرض الكل ←'); link.href = '#' + more; heading.append(link); }
    const shelf = node('div', undefined, 'shelf'); items.slice(0, 24).forEach(item => shelf.append(card(item, title === 'متابعة المشاهدة')));
    if (!items.length) shelf.append(node('p', title === 'متابعة المشاهدة' ? 'أكمل حكايتك هنا بعد أول مشاهدة.' : 'ترقّب الإضافات الجديدة.', 'muted'));
    sectionEl.append(heading, shelf); return sectionEl;
  }
  function continueShelf() { const old = $('continue-section'); const fresh = section('متابعة المشاهدة', history); fresh.id = 'continue-section'; if (old) old.replaceWith(fresh); else $('home-sections').prepend(fresh); }
  async function loadHome() {
    const results = await Promise.allSettled([api('/api/v1/catalog', { page: 1, limit: 24, sort: 'recent' }), api('/api/v1/catalog', { type: 'movie', page: 1, limit: 18 }), api('/api/v1/catalog', { type: 'series', page: 1, limit: 18 }), api('/api/v1/ai/works')]);
    if (results.every(r => r.status === 'rejected')) throw results[0].reason;
    const items = i => results[i].status === 'fulfilled' ? results[i].value.items || [] : [];
    $('home-sections').replaceChildren(); continueShelf();
    $('home-sections').append(section('أحدث الإضافات', items(0).slice().sort((a,b) => (Number(b.addedAt) || 0) - (Number(a.addedAt) || 0))), section('أفلام تستحق المشاهدة', items(1), 'movies'), section('مسلسلات… حلقة أخرى', items(2), 'series'), section('ذكاء دهب ✨', items(3)));
    if (results.some(r => r.status === 'rejected')) notice('بعض الأقسام غير متاحة مؤقتاً. يمكنك تصفح الأقسام المحمّلة.');
  }
  async function browse(reset = true) {
    if (reset) { state.browsePage = 1; $('browse-items').replaceChildren(); }
    const page = state.page; $('browse-title').textContent = page === 'movies' ? 'أفلام لكل الأوقات' : 'مسلسلات تكمّل يومك'; $('load-more').disabled = true;
    try { const res = await api('/api/v1/catalog', { type: page === 'movies' ? 'movie' : 'series', page: state.browsePage, limit: 36 }); if (state.page !== page) return; (res.items || []).forEach(item => $('browse-items').append(card(item))); $('load-more').hidden = !res.has_more; state.browsePage++; }
    catch (error) { notice(error.message); } finally { $('load-more').disabled = false; }
  }
  async function route() {
    const page = location.hash.slice(1) || 'home'; state.page = ['home', 'search', 'movies', 'series'].includes(page) ? page : 'home';
    $('hero').hidden = state.page !== 'home'; $('home-sections').hidden = state.page !== 'home'; $('search-panel').hidden = state.page !== 'search'; $('browse-panel').hidden = !['movies', 'series'].includes(state.page);
    document.querySelectorAll('[data-page]').forEach(link => { if (link.dataset.page === state.page) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current'); });
    if (state.page === 'search') $('search').focus();
    if (['movies', 'series'].includes(state.page) && state.base) await browse();
  }
  let searchTimer;
  $('search').addEventListener('input', () => {
    clearTimeout(searchTimer); const query = $('search').value.trim(); const version = ++state.searchVersion;
    $('search-results').replaceChildren(); $('search-status').textContent = query ? 'جارٍ البحث…' : '';
    $('request-work').hidden = true;
    if (!query) return;
    [...state.catalog.values()].filter(item => String(item.title || '').includes(query)).slice(0, 20).forEach(item => $('search-results').append(card(item)));
    searchTimer = setTimeout(async () => {
      try { const res = await api('/api/v1/search', { q: query }); if (version !== state.searchVersion) return; const items = res.results?.items || res.items || []; $('search-results').replaceChildren(...items.map(item => card(item))); $('search-status').textContent = items.length ? `${items.length} نتيجة` : 'لم نجد العمل بعد.'; const request = safeURL(state.config.requestUrl || ''); if (state.config.requestUrl && request?.startsWith('https://t.me/')) { $('request-work').href = request; $('request-work').hidden = false; } }
      catch (error) { if (version === state.searchVersion) $('search-status').textContent = error.message; }
    }, 280);
  });
  let detailVersion = 0;
  async function openDetail(id, resume = null) {
    const version = ++detailVersion;
    $('detail-body').replaceChildren(node('p', 'جارٍ تحميل الحكاية…', 'detail-content story'));
    if (!$('details').open) $('details').showModal();
    try {
      const res = await api('/api/v1/detail', { id }); if (version !== detailVersion || !$('details').open) return;
      const item = res.content; if (!item || !res.found) throw new Error('هذا العمل غير متاح حالياً.'); state.detail = item;
      const intro = node('div', undefined, 'detail-intro'); const text = node('div'); const title = node('h2', item.title || 'دهب TV'); title.id = 'detail-title'; const rating = Number(item.rating); text.append(title, node('span', [item.year, rating > 0 && rating <= 10 ? '★ ' + rating : '', item.type === 'series' ? 'مسلسل' : 'فيلم'].filter(Boolean).join(' · '), 'eyebrow')); intro.append(artwork(item), text);
      const content = node('div', undefined, 'detail-content'); content.append(node('p', item.story || item.overview || item.description || 'استمتع بمشاهدة هذا العمل على دهب TV.', 'story'));
      const episodes = (item.episodes || []).filter(ep => Number(ep.episodeNumber || ep.episode) > 0);
      if (episodes.length) {
        if (resume?.position > 0 && episodes.some(ep => Number(ep.season || 1) === Number(resume.season) && Number(ep.episodeNumber || ep.episode) === Number(resume.episode))) { const follow = node('button', '▶ تابع الحلقة ' + resume.episode, 'primary'); follow.onclick = () => playItem(item, Number(resume.season), Number(resume.episode)); content.append(follow); }
        const label = node('label', 'اختر الموسم', 'season-label'); label.htmlFor = 'season'; const select = node('select'); select.id = 'season';
        const seasons = [...new Set(episodes.map(ep => Number(ep.season || 1)))].sort((a,b) => a-b); seasons.forEach(s => { const option = node('option', 'الموسم ' + s); option.value = s; select.append(option); });
        if (resume && seasons.includes(Number(resume.season))) select.value = resume.season;
        const list = node('div', undefined, 'episode-list');
        const render = () => { list.replaceChildren(); episodes.filter(ep => Number(ep.season || 1) === Number(select.value)).sort((a,b) => Number(a.episodeNumber || a.episode) - Number(b.episodeNumber || b.episode)).forEach(ep => { const number = Number(ep.episodeNumber || ep.episode); const play = node('button', '▶ الحلقة ' + number + (ep.title ? ' · ' + ep.title : '')); play.onclick = () => playItem(item, Number(select.value), number); list.append(play); }); };
        select.onchange = render; render(); content.append(label, select, list);
      } else if (!['series', 'anime'].includes(item.type)) { const play = node('button', resume?.position > 0 ? '▶ متابعة المشاهدة' : '▶ شاهد الآن', 'primary'); play.onclick = () => playItem(item, 0, 0); content.append(play); }
      else content.append(node('p', 'الحلقات غير متاحة حالياً.', 'muted'));
      $('detail-body').replaceChildren(intro, content);
    } catch (error) { if (version === detailVersion) $('detail-body').replaceChildren(node('p', error.message, 'detail-content story')); }
  }
  function saveProgress() {
    const current = state.playing, video = $('video'); if (!current || !Number.isFinite(video.duration) || video.currentTime < 3) return;
    const old = history.filter(item => !(item.id === current.id && item.season === current.season && item.episode === current.episode));
    history = video.ended || video.currentTime / video.duration > .96 ? old : [{ id: current.id, title: current.title, poster: current.poster || '', type: current.type, year: current.year, season: current.season, episode: current.episode, position: video.currentTime, duration: video.duration }, ...old].slice(0, 40);
    try { localStorage.setItem('dahab.web.continue.v1', JSON.stringify(history)); } catch (_) { /* Storage full or disabled. */ }
  }
  function releaseMedia() {
    state.generation++; state.hls?.destroy(); state.hls = null;
    const video = $('video'); video.onloadedmetadata = null; video.pause(); video.removeAttribute('src'); video.querySelectorAll('track').forEach(track => track.remove()); video.load();
    if (state.subtitle) URL.revokeObjectURL(state.subtitle); state.subtitle = ''; $('vlc').hidden = true;
  }
  let hlsLoading;
  function loadHls() { if (window.Hls) return Promise.resolve(window.Hls); if (!hlsLoading) hlsLoading = new Promise((resolve, reject) => { const script = document.createElement('script'); script.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.6.13/dist/hls.light.min.js'; script.onload = () => resolve(window.Hls); script.onerror = () => { hlsLoading = null; script.remove(); reject(new Error('تعذر تحميل المشغل. جرّب Safari أو VLC.')); }; document.head.append(script); }); return hlsLoading; }
  async function addSubtitle(item, season, episode, generation) {
    try {
      const res = await api('/api/subtitles', { work_id: item.id, title: item.title || '', type: item.type || 'movie', season, episode, lang: 'ar' });
      const sub = (res.subtitles || []).find(s => ['ar', 'ara', 'arabic'].includes(String(s.lang || s.language || '').toLowerCase())) || (res.subtitles || [])[0];
      if (!sub || generation !== state.generation) return;
      let target = sub.sourceUrl || sub.download_url || sub.url; if (!target || !safeURL(target)) return;
      const parsed = new URL(target, state.base);
      if (parsed.pathname === '/api/subtitles/proxy' && parsed.origin === state.base) target = parsed.searchParams.get('url');
      if (!target || !safeURL(target)) return;
      const response = await fetchTimed(state.base + '/api/subtitles/proxy?' + new URLSearchParams({ url: target, fmt: 'vtt' }), { credentials: 'omit', cache: 'no-store' });
      if (!response.ok) return; const text = await response.text(); if (generation !== state.generation || !text.trimStart().startsWith('WEBVTT')) return;
      state.subtitle = URL.createObjectURL(new Blob([text], { type: 'text/vtt' })); const track = node('track'); track.kind = 'subtitles'; track.label = 'العربية'; track.srclang = 'ar'; track.src = state.subtitle; track.default = true; $('video').append(track);
    } catch (_) { /* Subtitles are optional; playback continues. */ }
  }
  async function playItem(item, season, episode, force = false) {
    saveProgress(); releaseMedia(); state.playing = { ...item, season, episode }; const generation = state.generation;
    if (!$('player').open) $('player').showModal(); $('player-title').textContent = (item.title || 'دهب TV') + (episode ? ' · الحلقة ' + episode : ''); $('player-status').textContent = 'جارٍ تجهيز أفضل سيرفر…'; $('player-retry').disabled = true;
    try {
      const res = await api('/api/stream/race', { item_id: item.id, season, episode, ...(force ? { force: 1 } : {}) }); if (generation !== state.generation) return;
      const url = safeURL(res.playback_url); if (!url || new URL(url).origin !== state.base) throw new Error('تعذر الحصول على رابط تشغيل آمن.');
      $('vlc').href = 'vlc-x-callback://x-callback-url/stream?url=' + encodeURIComponent(url); $('vlc').hidden = false;
      const video = $('video'); const saved = history.find(row => row.id === item.id && Number(row.season) === season && Number(row.episode) === episode);
      video.onloadedmetadata = () => { if (saved?.position > 0 && saved.position < video.duration - 15) video.currentTime = saved.position; };
      const hls = Boolean(res.is_hls) || /\.m3u8(?:\?|$)/i.test(res.url || '');
      const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || (/Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent));
      if (hls && !(apple && video.canPlayType('application/vnd.apple.mpegurl'))) { const Hls = await loadHls(); if (generation !== state.generation) return; if (!Hls?.isSupported()) throw new Error('هذا المتصفح لا يدعم البث. افتح في VLC.'); state.hls = new Hls({ maxBufferLength: 30, backBufferLength: 30 }); state.hls.loadSource(url); state.hls.attachMedia(video); state.hls.on(Hls.Events.ERROR, (_, data) => { if (data.fatal && generation === state.generation) $('player-status').textContent = 'تعذر تشغيل البث. أعد المحاولة أو افتح في VLC.'; }); }
      else video.src = url;
      $('player-status').textContent = /\.mkv|\/torrent\//i.test(url) ? 'قد يتطلب هذا الملف VLC للصورة أو الصوت. اضغط ▶ للتشغيل.' : 'البث جاهز. اضغط ▶ للمشاهدة.';
      video.play().catch(() => {}); addSubtitle(item, season, episode, generation);
    } catch (error) { if (generation === state.generation) $('player-status').textContent = error.message; }
    finally { if (generation === state.generation) $('player-retry').disabled = false; }
  }
  let lastSaved = 0;
  $('video').addEventListener('timeupdate', () => { if (Date.now() - lastSaved > 5000) { saveProgress(); lastSaved = Date.now(); } });
  $('video').addEventListener('ended', saveProgress); $('video').addEventListener('error', () => { if (state.playing && $('video').getAttribute('src')) $('player-status').textContent = 'الصيغة غير مدعومة أو البث غير متاح. أعد المحاولة أو افتح في VLC.'; });
  $('player').addEventListener('close', () => { saveProgress(); releaseMedia(); state.playing = null; continueShelf(); });
  $('player-close').onclick = () => $('player').close(); $('details-close').onclick = () => $('details').close(); $('details').addEventListener('close', () => { detailVersion++; });
  $('player-retry').onclick = () => { if (state.playing) playItem(state.playing, state.playing.season, state.playing.episode, true); };
  $('fullscreen').onclick = async () => { const video = $('video'); try { if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); else { await video.requestFullscreen(); await screen.orientation?.lock?.('landscape').catch(() => {}); } } catch (_) { /* Native controls remain available. */ } };
  $('search-open').onclick = () => { location.hash = 'search'; $('search').focus(); }; $('load-more').onclick = () => browse(false);
  window.addEventListener('hashchange', route); window.addEventListener('pagehide', saveProgress); document.addEventListener('visibilitychange', () => { if (document.hidden) saveProgress(); });
  window.addEventListener('offline', () => { $('connection').textContent = 'أنت غير متصل. المشاهدة تحتاج اتصالاً بالإنترنت.'; });
  let booting = false;
  async function boot() {
    if (booting) return; booting = true; $('notice').hidden = true; state.token = '';
    continueShelf();
    try { await discover(); await session(); $('connection').textContent = tg?.initData ? 'متصل بأمان · Telegram' : 'متصل بأمان · دهب TV'; await loadHome(); await route(); if (deepLink) { const resume = { season: Number(params.get('season') || 1), episode: Number(params.get('episode') || 0) }; await openDetail(deepLink, resume); } }
    catch (error) { $('connection').textContent = 'الاتصال غير متاح حالياً'; notice(error.message || 'تعذر الوصول للسيرفر. تحقق من اتصالك ثم أعد المحاولة.'); }
    finally { booting = false; }
  }
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  route(); boot();
})();
