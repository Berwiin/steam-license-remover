// ==UserScript==
// @name         Steam License Bulk Remover
// @namespace    https://github.com/Berwiin/steam-license-remover
// @version      3.0.1
// @description  Bulk remove free Steam licenses through Steam's own API. Scans every page, filters by category, acquisition method and date, protect list, 4 speed modes with burst cooldown, automatic 6h recovery from error 84, resumes after reload.
// @author       Berwiin
// @match        https://store.steampowered.com/account/licenses*
// @icon         https://store.steampowered.com/favicon.ico
// @grant        none
// @run-at       document-idle
// @license      MIT
// @homepageURL  https://github.com/Berwiin/steam-license-remover
// @supportURL   https://github.com/Berwiin/steam-license-remover/issues
// @downloadURL  https://github.com/Berwiin/steam-license-remover/raw/main/steam-license-remover.user.js
// @updateURL    https://github.com/Berwiin/steam-license-remover/raw/main/steam-license-remover.user.js
// ==/UserScript==

/*
 * Steam License Bulk Remover by Berwiin (MIT)
 *
 * Ideas and the multilingual category patterns are adapted from
 * "Steam Free License Cleaner" by luna (MIT):
 * https://github.com/LunaLi-hub/Steam-Free-License-Cleaner-Bulk-Remove-Free-Steam-Licenses
 */

(() => {
  'use strict';
  if (window.__slrLoaded) return;
  window.__slrLoaded = true;

  // ── Constants ─────────────────────────────────────────────────────────────
  const VERSION    = '3.0.1';
  const KOFI_URL   = 'https://ko-fi.com/martinfilip';
  const BASE_URL   = 'https://store.steampowered.com/account/licenses/';
  const REMOVE_URL = 'https://store.steampowered.com/account/removelicense';

  const KEY = {
    settings:  'slr3_settings',
    state:     'slr3_state',
    scan:      'slr3_scan',
    protected: 'slr3_protected',
    skipped:   'slr3_skipped',
    deleted:   'slr3_deleted',
    log:       'slr3_log',
    backup:    'slr3_backup',
  };

  const DELETED_CAP        = 10000;  // removal history entries kept
  const LOG_CAP            = 300;    // log lines kept
  const MAX_ATTEMPTS       = 3;      // unknown errors before an item is skipped
  const FAIL_STREAK_LIMIT  = 4;      // unknown errors in a row trigger a cooldown
  const FAIL_COOLDOWN_MIN  = 15;
  const PAGE_DELAY         = [800, 1800];
  const MAX_PAGES          = 5000;
  const MAX_VERIFY_ROUNDS  = 2;      // re-scans at the end of a run to catch leftovers
  const STALE_SCAN_MS      = 24 * 3600000;
  const PAGE_SIZES         = [50, 100, 200, 500];

  // pause and jitter in seconds, cooldown in minutes
  const MODES = {
    aggressive: { label: '⚡ Aggressive', color: '#c6740a', pause: 5,   jitter: 1,  burst: 8,  cdMin: 1.5, cdMax: 1.5 },
    safe:       { label: '🛡️ Safe',       color: '#4c6b22', pause: 15,  jitter: 3,  burst: 8,  cdMin: 1,   cdMax: 2   },
    ultrasafe:  { label: '🐢 Ultra Safe', color: '#5b7db1', pause: 180, jitter: 30, burst: 10, cdMin: 10,  cdMax: 15  },
    custom:     { label: '⚙ Custom',      color: '#8f6bb1' },
  };
  const CUSTOM_DEFAULT = { pause: 30, jitter: 5, burst: 10, cdMin: 5, cdMax: 10 };

  // ── Categories ────────────────────────────────────────────────────────────
  // An item can carry several tags. It is removed only if every one of its tags is enabled.
  const FREE_WEEKEND_RE = /free\s*weekend|免费周末|免費週末/i;
  const CATS = [
    { id: 'soundtrack', label: 'Soundtracks', short: 'OST', res: [
      /\bsoundtracks?\b/i, /\bsound\s+track\b/i, /\bost\b/i, /\boriginal\s+(?:game\s+)?score\b/i, /\bmusic\s+pack\b/i,
      /原声带?|原聲帶?/, /音乐包|音樂包/, /音轨|音軌/, /配乐|配樂/, /音乐集|音樂集/,
      /サウンドトラック/, /サントラ/, /사운드트랙/, /오리지널\s*사운드/,
      /саундтрек/i, /партитура/i, /banda\s+sonora/i, /colonna\s+sonora/i,
    ]},
    { id: 'demo', label: 'Demos & trailers', short: 'Demo', res: [
      /\bdemo\b/i, /\btrial\b/i, /\bbeta\b/i, /\bplaytest\b/i, /\bpreview\b/i, /\bprologue\b/i, /\bprolog\b/i,
      /\btrailers?\b/i, /\bteaser\b/i,
      /试[玩用]/, /体验版?|體驗版?/, /序章/, /测试版?|測試版?/, /预览版?|預覽版?/, /预告片?|預告片?/,
      /体験版?/, /お試し/, /予告編?/, /체험판/, /데모/, /프롤로그/, /트레일러/,
      /демо/i, /пробн/i, /пролог/i, /трейлер/i, /demostración/i, /\btráiler\b/i, /démo/i, /\bbande-annonce\b/i,
    ]},
    { id: 'dlc', label: 'DLC & extras', short: 'DLC', res: [
      /\bdlc\b/i, /\badd-?on\b/i, /\bexpansion\b/i, /\bseason\s+pass\b/i, /\bbundle\b/i, /\bpack\b/i,
      /\bart\s?book\b/i, /\bwallpapers?\b/i,
      /扩展包?|擴展包?|资料片|資料片|追加内容|追加內容|季票/,
      /拡張パック?/, /追加コンテンツ/, /シーズンパス/, /확장팩/, /추가\s*콘텐츠/, /시즌\s*패스/,
      /дополнени/i, /сезонный\s+пропуск/i, /\bexpansión\b/i, /\bpase\s+de\s+temporada\b/i,
    ]},
    { id: 'tool', label: 'Tools & servers', short: 'Tool', res: [
      /\bdedicated\s+server\b/i, /\bsdk\b/i, /\btools?\b/i, /\bworkshop\b/i, /\bbenchmark\b/i, /\beditor\b/i,
      /工具/, /服务器|伺服器/, /ツール/, /サーバー/, /도구/, /서버/,
      /инструмент/i, /сервер/i, /herramienta/i, /servidor/i,
    ]},
    { id: 'game', label: 'Games & other', short: 'Game' },
  ];
  const RISK_LABEL = '⚠ Likely error 29';

  function categorize(name) {
    const out = [];
    for (const c of CATS) if (c.res && c.res.some(re => re.test(name))) out.push(c.id);
    if (!out.length) out.push('game');
    return out;
  }
  const catShort = id => (CATS.find(c => c.id === id) || {}).short || id;

  function parseDate(s) {
    if (!s) return null;
    let m = s.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})/);
    if (m) return new Date(+m[1], m[2] - 1, +m[3]).getTime();
    m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return new Date(+m[1], m[2] - 1, +m[3]).getTime();
    const v = Date.parse(s.replace(/,/g, ' '));
    return isNaN(v) ? null : v;
  }

  // ── Utils ─────────────────────────────────────────────────────────────────
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const rand  = (a, b) => a + Math.random() * (b - a);
  const pad   = n => String(n).padStart(2, '0');
  const num   = (v, d) => (typeof v === 'number' && isFinite(v) && v >= 0) ? v : d;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function fmtDur(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    if (d) return `${d}d ${h}h ${m}m`;
    if (h) return `${h}h ${pad(m)}m ${pad(sec)}s`;
    if (m) return `${m}m ${pad(sec)}s`;
    return `${sec}s`;
  }
  function fmtWhen(ts) {
    const d = new Date(ts), now = new Date();
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return d.toDateString() === now.toDateString() ? hm : `${d.getDate()}.${d.getMonth() + 1}. ${hm}`;
  }
  function fmtLogTime(ts) {
    const d = new Date(ts), now = new Date();
    const t = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    return d.toDateString() === now.toDateString() ? t : `${d.getDate()}.${d.getMonth() + 1}. ${t}`;
  }
  const fmtMin = m => m < 1 ? `${Math.round(m * 60)}s` : `${+m.toFixed(1)} min`;

  // ── Storage ───────────────────────────────────────────────────────────────
  let els = null;
  let storageWarned = false;

  function load(k, d) {
    try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; }
    catch (e) { return d; }
  }
  function save(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) {
      if (!storageWarned) { storageWarned = true; log('Browser storage is full. Some data is kept only until the page is closed.', 'warn'); }
      return false;
    }
  }
  function drop(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  function has(k) { try { return localStorage.getItem(k) != null; } catch (e) { return false; } }
  const replaceObj = (target, src) => { Object.keys(target).forEach(k => delete target[k]); Object.assign(target, src); };

  const logLines = load(KEY.log, []);   // [ts, msg, type]

  const DEF_CATS = Object.assign(Object.fromEntries(CATS.map(c => [c.id, true])), { risk: true });
  const settings = Object.assign({
    mode: 'ultrasafe', custom: {}, waitHours: 6, wake: true, notify: false, verify: true,
    cats: {}, collapsed: false, pos: null, tab: 'log', showCfg: false, pageSize: 100, hideRisk: false,
  }, load(KEY.settings, {}));
  settings.cats   = Object.assign({}, DEF_CATS, settings.cats);
  settings.custom = Object.assign({}, CUSTOM_DEFAULT, settings.custom);
  if (!MODES[settings.mode]) settings.mode = 'ultrasafe';
  if (!PAGE_SIZES.includes(settings.pageSize)) settings.pageSize = 100;
  const saveSettings = () => save(KEY.settings, settings);

  const ACTIVE = ['running', 'cooling', 'waiting'];
  const st = Object.assign({
    status: 'stopped',   // stopped | running | paused | cooling | waiting
    pausedFrom: '',      // cooling | waiting, when paused during a countdown
    resumeAt: 0,
    burst: 0,
    lastReqAt: 0,
    removedTotal: 0,
    errors84: 0,
    runStart: 0,
    runRemoved: 0,
    verifyRounds: 0,
    lastResult: '',
  }, load(KEY.state, {}));
  if (!['stopped', 'paused', ...ACTIVE].includes(st.status)) st.status = 'stopped';
  const persist = () => save(KEY.state, st);

  // One time migration from v2 (sessionStorage based)
  try {
    const old = parseInt(sessionStorage.getItem('sl_removed') || '0', 10);
    if (old > 0 && !st.removedTotal) { st.removedTotal = old; persist(); }
    ['sl_state', 'sl_running', 'sl_removed', 'sl_errors', 'sl_mode', 'sl_start_ts', 'sl_skip_delay', 'sl_burst', 'sl_cooldown_until']
      .forEach(k => sessionStorage.removeItem(k));
    localStorage.removeItem('sl_resume_at');
  } catch (e) { /* ignore */ }

  const protectedMap = load(KEY.protected, {});   // id -> name
  const skippedMap   = load(KEY.skipped, {});     // id -> { n: name, r: reason, m: method, d: date text, c: code }
  const deletedLog   = load(KEY.deleted, []);     // [id, name, removedAt, method, date text]
  const deletedSet   = new Set(deletedLog.map(e => e[0]));
  const failures     = new Map();                 // id -> attempts (runtime only)

  // Runtime only, never persisted
  const rt = {
    runner: false, busy: false, taking: false, takeoverAt: 0,
    scanning: false, scanAbort: false, scanPages: 0, scanFound: 0,
    current: '', nextAt: 0, loopToken: 0, failStreak: 0, dataVer: 0,
    byId: new Map(), nonRemovable: null, listSig: '', methodSig: '',
    view: { q: '', method: '', from: null, to: null, page: 0 },
  };
  const bump = () => { rt.dataVer++; };

  // ── Scan data ─────────────────────────────────────────────────────────────
  let scan = null; // { ts, nonRemovable, items: [{ id, name, date, ts, method, cats, risk }] }

  function hydrate(a) {
    return { id: String(a[0]), name: a[1], date: a[2] || '', ts: parseDate(a[2]), method: a[3] || '', cats: categorize(a[1]), risk: false };
  }
  function indexScan() { rt.byId = new Map(scan ? scan.items.map(i => [i.id, i]) : []); }

  // "Likely error 29" hint, learned from this browser's own history:
  // acquisition methods where at least half of the past outcomes were a real error 29 (min. 2 cases),
  // plus names that look like a Free Weekend.
  function markRisk() {
    if (!scan) return 0;
    const stats = new Map();
    const add = (m, k) => { if (!m) return; const o = stats.get(m) || { s: 0, d: 0 }; o[k]++; stats.set(m, o); };
    for (const id in skippedMap) if (skippedMap[id].c === 29) add(skippedMap[id].m, 's');
    for (const e of deletedLog) add(e[3], 'd');
    let n = 0;
    for (const i of scan.items) {
      const o = i.method ? stats.get(i.method) : null;
      i.risk = FREE_WEEKEND_RE.test(i.name) || (!!o && o.s >= 2 && o.s / (o.s + o.d) >= 0.5);
      if (i.risk) n++;
    }
    return n;
  }

  function loadScan() {
    const s = load(KEY.scan, null);
    scan = s && Array.isArray(s.items) ? { ts: s.ts, nonRemovable: s.nonRemovable || 0, items: s.items.map(hydrate) } : null;
    markRisk();
    indexScan();
  }
  loadScan();

  let scanDirty = false, scanSaveTimer = null;
  function saveScan(now) {
    const doSave = () => {
      scanSaveTimer = null; scanDirty = false;
      if (!scan) { drop(KEY.scan); return; }
      save(KEY.scan, { ts: scan.ts, nonRemovable: scan.nonRemovable, items: scan.items.map(i => [i.id, i.name, i.date, i.method]) });
    };
    if (now) { if (scanSaveTimer) clearTimeout(scanSaveTimer); doSave(); return; }
    scanDirty = true;
    if (!scanSaveTimer) scanSaveTimer = setTimeout(doSave, 15000);
  }

  // Re-read data that another tab may have written
  function reloadShared(which) {
    if (!which || which === KEY.protected) replaceObj(protectedMap, load(KEY.protected, {}));
    if (!which || which === KEY.skipped)   replaceObj(skippedMap, load(KEY.skipped, {}));
    if (!which || which === KEY.deleted) {
      const d = load(KEY.deleted, []);
      deletedLog.length = 0;
      for (const e of d) deletedLog.push(e);
      deletedSet.clear();
      for (const e of d) deletedSet.add(e[0]);
    }
    if (!which || which === KEY.scan) loadScan();
    bump();
  }

  // ── Log ───────────────────────────────────────────────────────────────────
  function log(msg, type = '') {
    const e = [Date.now(), msg, type];
    logLines.push(e);
    if (logLines.length > LOG_CAP) logLines.splice(0, logLines.length - LOG_CAP);
    save(KEY.log, logLines);
    if (els) appendLog(e);
  }
  function logEl(e) {
    const d = document.createElement('div');
    if (e[2]) d.className = e[2];
    const t = document.createElement('span');
    t.className = 't'; t.textContent = fmtLogTime(e[0]);
    d.append(t, document.createTextNode(e[1]));
    return d;
  }
  function appendLog(e) {
    const box = els.log;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
    box.appendChild(logEl(e));
    while (box.childElementCount > LOG_CAP) box.firstChild.remove();
    if (near) box.scrollTop = box.scrollHeight;
  }

  // ── Queue & config ────────────────────────────────────────────────────────
  function inQueue(i) {
    return !protectedMap[i.id] && !skippedMap[i.id] && !deletedSet.has(i.id) &&
      i.cats.every(c => settings.cats[c]) && (!i.risk || settings.cats.risk);
  }
  // Items that failed before go to the back of the queue
  function pending() {
    if (!scan) return [];
    const fresh = [], retry = [];
    for (const i of scan.items) if (inQueue(i)) (failures.has(i.id) ? retry : fresh).push(i);
    return retry.length ? fresh.concat(retry) : fresh;
  }
  function cfgNow() {
    const m = settings.mode === 'custom' ? settings.custom : MODES[settings.mode];
    const cdMin = num(m.cdMin, 5);
    return {
      pause: num(m.pause, 30), jitter: num(m.jitter, 0),
      burst: Math.max(1, Math.round(num(m.burst, 10))),
      cdMin, cdMax: Math.max(cdMin, num(m.cdMax, 10)),
    };
  }
  function estimate(n) {
    if (!n) return 0;
    const c = cfgNow();
    const per = (c.pause + c.jitter / 2) * 1000 + 500;
    const cooldowns = Math.floor((st.burst + n - 1) / c.burst);
    let ms = per * n + cooldowns * ((c.cdMin + c.cdMax) / 2) * 60000;
    if ((st.status === 'cooling' || st.status === 'waiting') && st.resumeAt > Date.now()) ms += st.resumeAt - Date.now();
    return ms;
  }

  // ── Locks, wake, notifications ────────────────────────────────────────────
  // The Web Lock makes sure only one tab runs the remover, and keeps Chrome from freezing the tab.
  let lockRelease = null, wakeLock = null;
  function acquireLock() {
    if (lockRelease || !navigator.locks) return Promise.resolve(true);
    return new Promise(resolve => {
      navigator.locks.request('slr-runner', { ifAvailable: true }, lock => {
        if (!lock) { resolve(false); return null; }
        resolve(true);
        return new Promise(r => { lockRelease = r; });
      }).catch(() => resolve(true));
    });
  }
  function releaseLock() { if (lockRelease) { lockRelease(); lockRelease = null; } }

  async function keepAwake(on) {
    try {
      if (on && settings.wake && !wakeLock && navigator.wakeLock && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
      if ((!on || !settings.wake) && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch (e) { /* not critical */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (rt.runner && (ACTIVE.includes(st.status) || rt.scanning)) keepAwake(true);
  });

  function notify(title, body) {
    try {
      if (settings.notify && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body, icon: 'https://store.steampowered.com/favicon.ico', tag: 'slr' });
      }
    } catch (e) { /* not critical */ }
  }

  window.addEventListener('beforeunload', e => {
    if (scanDirty) saveScan(true);
    if (rt.runner && (st.status === 'running' || rt.scanning)) { e.preventDefault(); e.returnValue = ''; }
  });

  // ── Steam API ─────────────────────────────────────────────────────────────
  function sessionId() {
    if (typeof window.g_sessionID === 'string' && window.g_sessionID) return window.g_sessionID;
    const m = document.cookie.match(/(?:^|;\s*)sessionid=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  async function removeLicense(id) {
    try {
      const r = await fetch(REMOVE_URL, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: `sessionid=${encodeURIComponent(sessionId())}&packageid=${encodeURIComponent(id)}`,
      });
      if (r.status === 429) return { ok: false, code: 84, err: 'HTTP 429' };
      if (!r.ok) return { ok: false, err: `HTTP ${r.status}` };
      const d = await r.json();
      if (d && d.success === 1) return { ok: true };
      const code = d ? d.success : undefined;
      return { ok: false, code, err: `error ${code}` };
    } catch (e) {
      return { ok: false, err: e.message || 'network error' };
    }
  }

  function parseRows(doc) {
    const removable = [], nonRemovable = [];
    doc.querySelectorAll('.account_table tr').forEach(tr => {
      const tds = tr.querySelectorAll('td');
      if (!tds.length) return;
      const dateEl = tr.querySelector('.license_date_col') || tds[0];
      const mEl = tr.querySelector('.license_acquisition_col');
      const date = dateEl ? dateEl.textContent.trim() : '';
      const method = mEl ? mEl.textContent.replace(/\s+/g, ' ').trim() : '';
      const link = tr.querySelector('a[href*="RemoveFreeLicense"]');
      const cell = (link && link.closest('td')) || tds[1] || tds[0];
      const clone = cell.cloneNode(true);
      clone.querySelectorAll('.free_license_remove_link, a[href*="RemoveFreeLicense"]').forEach(x => x.remove());
      const name = clone.textContent.replace(/\s+/g, ' ').trim();
      if (!link) { nonRemovable.push({ name: name || 'Unknown item', date, ts: parseDate(date), method }); return; }
      const m = link.getAttribute('href').match(/RemoveFreeLicense\(\s*(\d+)/);
      if (!m) return;
      removable.push([m[1], name || `Package ${m[1]}`, date, method]);
    });
    return { removable, nonRemovable };
  }

  function findNext(html, curOffset) {
    let best = null;
    const consider = (token, offset) => { if (offset > curOffset && (!best || offset < best.offset)) best = { token, offset }; };
    let m;
    const re1 = /continuationToken=([^&"'\s<>]+)(?:&amp;|&)offset=(\d+)/g;
    while ((m = re1.exec(html))) consider(m[1], +m[2]);
    const re2 = /offset=(\d+)(?:&amp;|&)continuationToken=([^&"'\s<>]+)/g;
    while ((m = re2.exec(html))) consider(m[2], +m[1]);
    return best;
  }

  async function sleepAbortable(ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (rt.scanAbort) return false;
      await sleep(Math.min(400, end - Date.now()));
    }
    return !rt.scanAbort;
  }

  async function fetchPage(url) {
    for (let i = 0; i < 5; i++) {
      if (rt.scanAbort) return null;
      try {
        const r = await fetch(url, { credentials: 'same-origin' });
        if (r.ok) return await r.text();
        log(`Page read failed (HTTP ${r.status}), retrying.`, 'warn');
        if (!(await sleepAbortable(r.status === 429 ? 60000 : rand(5000, 10000)))) return null;
      } catch (e) {
        log(`Page read failed (${e.message}), retrying.`, 'warn');
        if (!(await sleepAbortable(rand(5000, 10000)))) return null;
      }
    }
    return null;
  }

  // Reads every license page. Nothing is removed here.
  async function doScan(verify) {
    if (rt.scanning) return false;
    rt.scanning = true; rt.scanAbort = false; rt.scanPages = 0; rt.scanFound = 0;
    keepAwake(true);
    if (!verify) log('🔍 Scanning all license pages. Nothing is removed during a scan.', 'info');
    render();

    const rows = [], seen = new Set(), nonRem = [];
    let url = BASE_URL, offset = 0, complete = false;
    try {
      for (let page = 1; page <= MAX_PAGES; page++) {
        const html = await fetchPage(url);
        if (html == null) break;
        const doc = new DOMParser().parseFromString(html, 'text/html');
        if (page === 1 && !doc.querySelector('.account_table')) {
          log('Could not read the license table. Are you signed in?', 'err');
          break;
        }
        const p = parseRows(doc);
        for (const a of p.removable) if (!seen.has(a[0])) { seen.add(a[0]); rows.push(a); }
        for (const n of p.nonRemovable) nonRem.push(n);
        rt.scanPages = page; rt.scanFound = rows.length;
        if (page % 10 === 0) log(`Read ${page} pages, ${rows.length} removable so far.`, 'info');
        const next = findNext(html, offset);
        if (!next) { complete = true; break; }
        offset = next.offset;
        url = `${BASE_URL}?continuationToken=${next.token}&offset=${next.offset}`;
        if (!(await sleepAbortable(rand(...PAGE_DELAY)))) break;
      }
    } catch (e) {
      log(`Scan error: ${e.message}`, 'err');
    }
    rt.scanning = false;

    if (!complete) {
      log(rt.scanAbort ? 'Scan stopped.' : 'Scan did not finish. The previous list was kept.', 'warn');
      if (!ACTIVE.includes(st.status)) keepAwake(false);
      render();
      return false;
    }
    scan = { ts: Date.now(), nonRemovable: nonRem.length, items: rows.map(hydrate) };
    rt.nonRemovable = nonRem;
    failures.clear();
    const risky = markRisk();
    indexScan();
    saveScan(true); bump();
    if (!verify) {
      log(`✓ Scan done: ${plural(rt.scanPages, 'page')}, ${rows.length} removable, ${nonRem.length} locked (no Remove button). ${pending().length} in the queue with the current filters.`, 'ok');
      if (risky) log(`${plural(risky, 'item')} tagged "${RISK_LABEL}" (Free Weekend names, or acquisition methods Steam mostly refused before). Turn that chip off to keep them out of the queue.`, 'warn');
    }
    if (!ACTIVE.includes(st.status)) keepAwake(false);
    render();
    return true;
  }

  function hideNativeRow(id) {
    document.querySelectorAll('.account_table a[href*="RemoveFreeLicense"]').forEach(a => {
      const m = a.getAttribute('href').match(/RemoveFreeLicense\(\s*(\d+)/);
      if (m && m[1] === id) { const tr = a.closest('tr'); if (tr) tr.remove(); }
    });
  }

  // ── State transitions ─────────────────────────────────────────────────────
  // If the user paused while a request was in flight, the countdown is stored
  // so Play continues it instead of sending the next request right away.
  function setCountdown(status, ms) {
    st.resumeAt = Date.now() + ms;
    st.burst = 0;
    if (st.status === 'running') st.status = status;
    else if (st.status === 'paused') st.pausedFrom = status;
    persist();
  }

  function startCooldown(cdMin, cdMax, reason) {
    const ms = rand(cdMin, cdMax) * 60000;
    setCountdown('cooling', ms);
    log(`💤 ${reason}. Cooling down for ${fmtDur(ms)}.`, 'info');
  }

  function goIdle() {
    rt.loopToken++;
    rt.nextAt = 0; rt.current = '';
    keepAwake(false);
    releaseLock();
    rt.runner = false;
    render();
  }

  function finishRun() {
    const dur = st.runStart ? Date.now() - st.runStart : 0;
    st.status = 'stopped'; st.lastResult = 'done'; st.resumeAt = 0; st.pausedFrom = '';
    persist(); saveScan(true);
    const msg = `Removed ${plural(st.runRemoved, 'license')} this run${dur ? ` in ${fmtDur(dur)}` : ''}.`;
    log(`✅ Done. ${msg}`, 'ok');
    log(`☕ If it helped, you can support the project at ${KOFI_URL.replace('https://', '')}`, 'kofi');
    notify('Steam License Remover: done', msg);
    goIdle();
  }

  function markDeleted(item) {
    deletedLog.push([item.id, item.name, Date.now(), item.method, item.date]);
    if (deletedLog.length > DELETED_CAP) deletedLog.splice(0, deletedLog.length - DELETED_CAP);
    deletedSet.add(item.id);
    save(KEY.deleted, deletedLog);
    if (scan) {
      const i = scan.items.indexOf(item);
      if (i >= 0) scan.items.splice(i, 1);
      rt.byId.delete(item.id);
      saveScan(false);
    }
    hideNativeRow(item.id);
  }

  function skipItem(item, reason, code) {
    skippedMap[item.id] = { n: item.name, r: reason, m: item.method, d: item.date, c: code || 0 };
    save(KEY.skipped, skippedMap);
    failures.delete(item.id);
  }

  function handleResult(item, res) {
    if (res.ok) {
      st.burst++; st.removedTotal++; st.runRemoved++;
      rt.failStreak = 0;
      failures.delete(item.id);
      markDeleted(item);
      log(`✓ ${item.name} (${item.id})`, 'ok');
      return;
    }

    if (res.code === 84) {
      st.errors84++;
      const ms = num(settings.waitHours, 6) * 3600000;
      setCountdown('waiting', ms);
      log(`⛔ Rate limited by Steam (error 84). Waiting ${fmtDur(ms)}, resuming around ${fmtWhen(st.resumeAt)}.`, 'err');
      notify('Steam License Remover: rate limited', `Error 84. Resuming around ${fmtWhen(st.resumeAt)}.`);
      return;
    }

    st.burst++;

    if (res.code === 24) {
      st.status = 'stopped'; st.lastResult = 'stopped'; st.pausedFrom = ''; st.resumeAt = 0;
      persist();
      log('Session expired (error 24). Refresh the page, sign in again and press ▶.', 'err');
      notify('Steam License Remover: stopped', 'Your Steam session expired. Sign in again and press Play.');
      goIdle();
      return;
    }

    if (res.code === 29) {
      skipItem(item, 'Steam refuses removal (error 29)', 29);
      rt.failStreak = 0;
      markRisk();
      log(`⊘ ${item.name} (${item.id}): Steam does not allow removing it (error 29). Skipped for good.`, 'skip');
      return;
    }

    const attempts = (failures.get(item.id) || 0) + 1;
    failures.set(item.id, attempts);
    rt.failStreak++;
    if (attempts >= MAX_ATTEMPTS) {
      skipItem(item, `Failed ${attempts}× (${res.err})`, 0);
      log(`✕ Gave up on ${item.name} (${item.id}) after ${attempts} attempts: ${res.err}. It is in the Skipped tab.`, 'err');
    } else {
      log(`! ${item.name} (${item.id}) failed: ${res.err}. Moved to the end of the queue (attempt ${attempts}/${MAX_ATTEMPTS}).`, 'warn');
    }
    if (rt.failStreak >= FAIL_STREAK_LIMIT) {
      rt.failStreak = 0;
      startCooldown(FAIL_COOLDOWN_MIN, FAIL_COOLDOWN_MIN, `${FAIL_STREAK_LIMIT} failures in a row, probably throttled`);
    }
  }

  // ── Main loop ─────────────────────────────────────────────────────────────
  async function waitAlive(ms, alive) {
    rt.nextAt = Date.now() + ms;
    while (Date.now() < rt.nextAt) {
      if (!alive()) { rt.nextAt = 0; return false; }
      await sleep(Math.min(250, rt.nextAt - Date.now()));
    }
    rt.nextAt = 0;
    return alive();
  }

  const restOfPause = () => Math.max(0, cfgNow().pause * 1000 - (Date.now() - st.lastReqAt));

  async function mainLoop(firstDelay) {
    const token = ++rt.loopToken;
    const alive = () => token === rt.loopToken && rt.runner && st.status === 'running';

    if (!scan) {
      const ok = await doScan();
      if (!alive()) return;
      if (!ok) { stop('No license list available'); return; }
    }

    let delay = firstDelay;
    while (alive()) {
      if (!pending().length) {
        if (settings.verify && st.verifyRounds < MAX_VERIFY_ROUNDS) {
          st.verifyRounds++; persist();
          log(`Queue is empty. Re-reading all pages to catch leftovers (check ${st.verifyRounds}/${MAX_VERIFY_ROUNDS}).`, 'info');
          const ok = await doScan(true);
          if (!alive()) return;
          const n = pending().length;
          if (ok && n) {
            log(`Found ${plural(n, 'more license')}. Continuing.`, 'info');
            delay = restOfPause();
            continue;
          }
        }
        finishRun();
        return;
      }

      const cfg = cfgNow();
      if (st.burst >= cfg.burst) { startCooldown(cfg.cdMin, cfg.cdMax, `Burst of ${cfg.burst} done`); render(); return; }

      if (delay > 0 && !(await waitAlive(delay, alive))) return;

      const item = pending()[0]; // read again: it may have been protected during the wait
      if (!item) continue;

      rt.current = item.name;
      render();
      st.lastReqAt = Date.now();
      persist();
      const res = await removeLicense(item.id);
      rt.current = '';
      handleResult(item, res);
      persist(); bump(); render();

      const c = cfgNow();
      delay = (c.pause + Math.random() * c.jitter) * 1000;
    }
  }

  function becomeRunner(reason) {
    rt.runner = true;
    reloadShared();
    keepAwake(true);
    if (st.status === 'running') {
      log(`${reason} Continuing where it left off.`, 'info');
      mainLoop(restOfPause());
    } else {
      log(`${reason} ${st.status === 'waiting' ? 'Rate limit wait' : 'Cooldown'} restored, ${fmtDur(st.resumeAt - Date.now())} left.`, 'info');
    }
    render();
  }

  // ── Controls ──────────────────────────────────────────────────────────────
  async function play() {
    if (rt.busy || rt.scanning || ACTIVE.includes(st.status)) return;
    rt.busy = true;
    try { await playInner(); } finally { rt.busy = false; render(); }
  }

  async function playInner() {
    if (!(await acquireLock())) { log('The remover is already active in another tab.', 'warn'); return; }
    rt.runner = true;
    const from = st.status;

    // Paused during a countdown: continue the countdown instead of firing right away
    if (from === 'paused' && st.pausedFrom && st.resumeAt > Date.now()) {
      st.status = st.pausedFrom; st.pausedFrom = '';
      persist(); keepAwake(true);
      log(`▶ Resumed. ${st.status === 'waiting' ? 'Rate limit wait' : 'Cooldown'} continues, ${fmtDur(st.resumeAt - Date.now())} left.`, 'info');
      return;
    }

    if (!sessionId()) { log('No Steam session found. Make sure you are signed in.', 'err'); goIdle(); return; }

    if (!scan || (from === 'stopped' && Date.now() - scan.ts > STALE_SCAN_MS)) {
      if (scan) log('The saved list is older than a day, reading it again first.', 'info');
      if (!(await doScan())) { goIdle(); return; }
    }

    const n = pending().length;
    if (!n) { log('Nothing to remove. Check the category chips and the protected list.', 'warn'); goIdle(); return; }

    if (from === 'stopped') {
      const msg = `Remove ${plural(n, 'license')} from your Steam account?\n\n` +
        `Most free items can be added again from the store, but delisted items are gone for good.\n\n` +
        `Mode: ${MODES[settings.mode].label}  ·  estimated ${fmtDur(estimate(n))}`;
      if (!confirm(msg)) { goIdle(); return; }
      st.runStart = Date.now(); st.runRemoved = 0; st.verifyRounds = 0; st.lastResult = '';
    }

    const cfg = cfgNow();
    if (Date.now() - st.lastReqAt > cfg.cdMin * 60000) st.burst = 0;
    // A fresh start removes the first item right away, the configured pause applies after it
    const first = from === 'stopped' ? 0 : restOfPause();

    st.status = 'running'; st.pausedFrom = ''; st.resumeAt = 0;
    persist(); keepAwake(true);
    log(from === 'paused' ? '▶ Resumed.' : `▶ Started in ${MODES[settings.mode].label} mode. ${plural(n, 'license')} in the queue.`, 'info');
    mainLoop(first);
  }

  function pause() {
    if (!ACTIVE.includes(st.status) || !rt.runner) return;
    if (rt.scanning) rt.scanAbort = true;
    st.pausedFrom = st.status === 'running' ? '' : st.status;
    st.status = 'paused';
    persist();
    log('⏸ Paused.', 'info');
    goIdle();
  }

  function stop(reason) {
    if (rt.scanning) rt.scanAbort = true;
    if (st.status === 'stopped') { render(); return; }
    if (!rt.runner && ACTIVE.includes(st.status)) return;
    st.status = 'stopped'; st.pausedFrom = ''; st.resumeAt = 0; st.lastResult = 'stopped';
    persist(); saveScan(true);
    log(`⏹ ${typeof reason === 'string' ? reason + '. ' : ''}Stopped. Removed ${st.runRemoved} this run.`, 'info');
    goIdle();
  }

  function skipWait() {
    if (!rt.runner || !['cooling', 'waiting'].includes(st.status)) return;
    if (st.status === 'waiting' && !confirm('Skip the rate limit wait?\n\nSteam may block you again right away, and the block can get longer.')) return;
    st.resumeAt = Date.now();
    persist();
  }

  async function scanOnly() {
    if (rt.busy || rt.scanning || ACTIVE.includes(st.status)) return;
    rt.busy = true;
    try {
      if (await doScan()) { settings.tab = 'queue'; rt.view.page = 0; saveSettings(); }
    } finally { rt.busy = false; render(); }
  }

  function exportCsv() {
    if (!deletedLog.length) { log('Nothing to export yet.', 'warn'); return; }
    const esc = s => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`;
    const rows = [['package_id', 'name', 'removed_at', 'acquisition_method', 'acquired']]
      .concat(deletedLog.map(e => [e[0], e[1], new Date(e[2]).toISOString(), e[3], e[4]]));
    const blob = new Blob(['﻿' + rows.map(r => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `steam-removed-licenses-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    log(`⬇ Exported ${plural(deletedLog.length, 'removed license')}.`, 'info');
  }

  function resetStats() {
    if (ACTIVE.includes(st.status)) return;
    if (!confirm('Reset counters, removal history and the skipped list?\n\nA backup is kept, use ↶ Restore to bring it back. The protected list is not touched.')) return;
    save(KEY.backup, {
      time: Date.now(), removedTotal: st.removedTotal, errors84: st.errors84,
      deleted: deletedLog.slice(), skipped: Object.assign({}, skippedMap),
    });
    st.removedTotal = 0; st.errors84 = 0; st.runRemoved = 0; st.runStart = 0; st.lastResult = '';
    deletedLog.length = 0; deletedSet.clear();
    replaceObj(skippedMap, {});
    failures.clear();
    persist(); save(KEY.deleted, deletedLog); save(KEY.skipped, skippedMap);
    markRisk(); bump();
    log('↺ Counters, history and skipped list reset. A backup was kept.', 'info');
    render();
  }

  function restoreBackup() {
    const b = load(KEY.backup, null);
    if (!b || ACTIVE.includes(st.status)) return;
    if (!confirm(`Restore the backup from ${fmtWhen(b.time)}?\n\nIt is merged with what you have now.`)) return;
    st.removedTotal += b.removedTotal || 0;
    st.errors84 += b.errors84 || 0;
    const merged = (b.deleted || []).filter(e => !deletedSet.has(e[0])).concat(deletedLog);
    merged.sort((x, y) => x[2] - y[2]);
    reloadDeleted(merged.slice(-DELETED_CAP));
    Object.assign(skippedMap, b.skipped || {});
    persist(); save(KEY.deleted, deletedLog); save(KEY.skipped, skippedMap);
    drop(KEY.backup);
    markRisk(); bump();
    log('↶ Backup restored.', 'info');
    render();
  }
  function reloadDeleted(list) {
    deletedLog.length = 0;
    for (const e of list) deletedLog.push(e);
    deletedSet.clear();
    for (const e of list) deletedSet.add(e[0]);
  }

  // ── UI ────────────────────────────────────────────────────────────────────
  const CSS = `
#slr{position:fixed;top:16px;right:16px;z-index:999999;width:408px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);display:flex;flex-direction:column;background:#1b2838;color:#c6d4df;border:1px solid #2a475e;border-radius:8px;box-shadow:0 6px 28px rgba(0,0,0,.85);font:13px/1.45 "Motiva Sans",Arial,Helvetica,sans-serif;user-select:none;overflow:hidden}
#slr *{box-sizing:border-box}
#slr [hidden]{display:none!important}
#slr button{font-family:inherit;cursor:pointer;transition:filter .12s,transform .08s,opacity .12s,background .12s}
#slr button:hover:not(:disabled){filter:brightness(1.35);transform:translateY(-1px)}
#slr button:active:not(:disabled){filter:brightness(1.1);transform:none}
#slr button:disabled{opacity:.35;cursor:default}
#slr .hd{display:flex;align-items:center;gap:8px;padding:10px 10px 10px 14px;background:linear-gradient(90deg,rgba(76,107,34,.35),rgba(0,0,0,0) 85%);border-bottom:1px solid #2a3f5a;cursor:move}
#slr .ttl{flex:1;font-weight:bold;font-size:14px;color:#a4d007;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#slr .ttl em{font-style:normal;font-weight:normal;font-size:10px;color:#56707f;margin-left:6px}
#slr .mini{font-size:11px;color:#8f98a0;white-space:nowrap;font-variant-numeric:tabular-nums}
#slr .badge{font-size:11px;padding:1px 9px;border-radius:10px;background:#2a3f5a;color:#8f98a0;white-space:nowrap}
#slr .badge.running,#slr .badge.done{background:rgba(164,208,7,.18);color:#a4d007}
#slr .badge.paused,#slr .badge.scanning{background:rgba(103,193,245,.15);color:#67c1f5}
#slr .badge.cooling{background:rgba(255,200,44,.16);color:#ffc82c}
#slr .badge.waiting{background:rgba(224,96,94,.18);color:#ff8a80}
#slr .ico{background:none;border:0;color:#8f98a0;font-size:13px;padding:2px 5px}
#slr .bd{overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:10px}
#slr .risk{display:flex;gap:8px;align-items:flex-start;padding:6px 8px 6px 10px;background:rgba(224,96,94,.08);border-left:3px solid #e0605e;color:#e8a09e;font-size:11px}
#slr .risk span{flex:1}
#slr .risk button{background:none;border:0;color:#e8a09e;padding:0 2px;font-size:11px}
#slr .modes{display:grid;grid-template-columns:repeat(4,1fr);gap:5px}
#slr .mode{padding:5px 2px;border-radius:4px;border:1px solid #3d5269;background:transparent;color:#8f98a0;font-size:10px;font-weight:bold;white-space:nowrap}
#slr .mode.on{background:var(--c);border-color:var(--c);color:#fff}
#slr .infobox{background:#152331;border-radius:4px;padding:6px 10px;font-size:11px;color:#8f98a0}
#slr .infobox b{color:#c6d4df;font-weight:600}
#slr .cfg{display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;background:#152331;border-radius:4px;padding:8px 10px;font-size:11px;color:#8f98a0}
#slr .cfg label{display:flex;align-items:center;justify-content:space-between;gap:6px}
#slr .cfg label.wide{grid-column:1/-1}
#slr .cfg .note{grid-column:1/-1;color:#56707f;font-size:10px}
#slr .cfg input[type=number]{width:58px;padding:2px 5px;background:#0e1620;border:1px solid #2a3f5a;border-radius:3px;color:#fff;font-size:11px}
#slr .cfg input:disabled{opacity:.4}
#slr input[type=checkbox]{accent-color:#a4d007;margin:0}
#slr .stats{display:grid;grid-template-columns:repeat(5,1fr);gap:1px;background:#2a3f5a;border-radius:4px;overflow:hidden}
#slr .stat{background:#16202d;padding:7px 2px;text-align:center}
#slr .stat b{display:block;font-size:17px;font-weight:300;color:#fff;font-variant-numeric:tabular-nums}
#slr .stat span{font-size:9px;color:#8f98a0;text-transform:uppercase;letter-spacing:.04em;white-space:nowrap}
#slr .bar{height:5px;background:#0e1620;border-radius:3px;overflow:hidden}
#slr .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#4c6b22,#a4d007);transition:width .4s}
#slr .meta{display:flex;justify-content:space-between;gap:10px;font-size:11px;color:#8f98a0;margin-top:-4px}
#slr .cur{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
#slr .eta{white-space:nowrap;font-variant-numeric:tabular-nums}
#slr .timer{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;font-size:12px;border-left:3px solid;font-variant-numeric:tabular-nums}
#slr .timer.next{background:rgba(103,193,245,.06);border-color:#67c1f5;color:#67c1f5}
#slr .timer.cooling{background:rgba(255,200,44,.08);border-color:#ffc82c;color:#ffc82c}
#slr .timer.waiting{background:rgba(224,96,94,.1);border-color:#e0605e;color:#ff8a80}
#slr .timer.paused,#slr .timer.passive{background:rgba(143,152,160,.08);border-color:#8f98a0;color:#c6d4df}
#slr .ctrl{display:grid;grid-template-columns:1fr 1fr 1fr 1.4fr;gap:6px}
#slr .cbtn{padding:7px 0;border-radius:5px;border:1px solid var(--c);background:transparent;color:var(--c);font-size:15px}
#slr .cbtn.on{background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px var(--c)}
#slr .cbtn.scan{font-size:12px;font-weight:bold}
#slr .chips{display:flex;flex-wrap:wrap;gap:5px;align-items:center;font-size:11px;color:#8f98a0}
#slr .chip{display:inline-flex;align-items:center;border:1px solid #3d5269;border-radius:12px;padding:2px 9px;background:transparent;color:#56707f;font-size:11px;text-decoration:line-through}
#slr .chip.on{border-color:#67c1f5;background:rgba(103,193,245,.14);color:#c6d4df;text-decoration:none}
#slr .chip.risk.on{border-color:#e0605e;background:rgba(224,96,94,.12)}
#slr .chip em{font-style:normal;color:#67c1f5;margin-left:5px;font-size:10px}
#slr .tabs{display:flex;flex-wrap:wrap;gap:0 2px;border-bottom:1px solid #2a3f5a;margin-bottom:-4px}
#slr .tab{background:none;border:0;border-bottom:2px solid transparent;color:#8f98a0;padding:6px 6px;font-size:11px}
#slr .tab.on{color:#fff;border-bottom-color:#a4d007}
#slr .tab em{font-style:normal;margin-left:4px;color:#67c1f5;font-size:10px}
#slr .tbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:6px;font-size:11px;color:#8f98a0}
#slr .tbar label{display:flex;align-items:center;gap:4px}
#slr .search{flex:1 1 140px;min-width:0;padding:4px 8px;background:#0e1620;border:1px solid #2a3f5a;border-radius:3px;color:#fff;font-size:12px;user-select:text}
#slr select,#slr input[type=date]{background:#0e1620;border:1px solid #2a3f5a;border-radius:3px;color:#c6d4df;font-size:11px;padding:3px 4px;color-scheme:dark;max-width:100%}
#slr select.method{flex:1 1 140px;min-width:0}
#slr .sm{border:1px solid rgba(103,193,245,.35);background:rgba(103,193,245,.1);color:#67c1f5;border-radius:3px;padding:3px 9px;font-size:11px;white-space:nowrap}
#slr .sm.ghost{border-color:#3d5269;background:transparent;color:#8f98a0}
#slr .finfo{margin-left:auto;white-space:nowrap}
#slr .list,#slr .log{height:220px;overflow-y:auto;background:#0e1620;border-radius:4px;font-size:11px}
#slr .log{padding:6px 8px;font-family:Consolas,"Courier New",monospace;line-height:1.6;user-select:text;color:#9fb0bd}
#slr .log div{white-space:pre-wrap;word-break:break-word}
#slr .log .t{color:#4b5d6b;margin-right:6px}
#slr .log .ok{color:#8ec14a}
#slr .log .warn{color:#ffc82c}
#slr .log .err{color:#e0605e}
#slr .log .info{color:#67c1f5}
#slr .log .skip{color:#7f8c97}
#slr .row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;padding:4px 8px;align-items:center}
#slr .row:nth-child(even){background:rgba(255,255,255,.025)}
#slr .row:hover{background:rgba(103,193,245,.08)}
#slr .row .n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;user-select:text}
#slr .row .x{color:#56707f;font-size:10px;white-space:nowrap;max-width:160px;overflow:hidden;text-overflow:ellipsis}
#slr .row.now .n{color:#a4d007}
#slr .row.risky .x{color:#e8a09e}
#slr .act{background:none;border:0;color:#8f98a0;font-size:12px;padding:0 3px}
#slr .empty{padding:16px 10px;text-align:center;color:#56707f}
#slr .pager{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:11px;color:#8f98a0}
#slr .pager span{flex:1;text-align:center;font-variant-numeric:tabular-nums}
#slr .ft{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;padding-top:8px;border-top:1px solid #2a3f5a}
#slr .lnk{background:none;border:0;color:#8f98a0;font-size:11px;padding:0;text-decoration:none}
#slr a.kofi{margin-left:auto;color:#ffb21e;font-weight:bold}
#slr a.kofi:hover{filter:brightness(1.2)}
#slr .log .kofi{color:#ffb21e}
#slr .timer .lnk{color:inherit;text-decoration:underline}
`;

  const TABS = [
    { id: 'log',       label: 'Log' },
    { id: 'queue',     label: 'Queue' },
    { id: 'protected', label: 'Protected' },
    { id: 'deleted',   label: 'Removed' },
    { id: 'skipped',   label: 'Skipped' },
    { id: 'nonrem',    label: 'Locked', title: 'Licenses without a Remove button: purchases, gifts, time limited licenses' },
  ];

  function buildUI() {
    const style = document.createElement('style');
    style.id = 'slr-style';
    style.textContent = CSS;
    document.head.appendChild(style);

    const root = document.createElement('div');
    root.id = 'slr';
    root.innerHTML = `
      <div class="hd" data-k="hd">
        <span class="ttl">🗑️ License Remover<em>v${VERSION}</em></span>
        <span class="mini" data-k="mini"></span>
        <span class="badge" data-k="badge"></span>
        <button class="ico" data-k="collapse" title="Collapse or expand"></button>
      </div>
      <div class="bd" data-k="bd">
        <div class="risk" data-k="risk"><span>⚠ Removing cannot be undone. Most free items can be added again from the store, but delisted or region locked ones are gone for good.</span><button data-k="riskx" title="Hide">✕</button></div>
        <div class="modes" data-k="modes"></div>
        <div class="infobox" data-k="info"></div>
        <div class="cfg" data-k="cfg">
          <label>Delay (s)<input type="number" min="1" step="1" data-c="pause"></label>
          <label>Jitter (s)<input type="number" min="0" step="1" data-c="jitter"></label>
          <label>Burst size<input type="number" min="1" step="1" data-c="burst"></label>
          <label>Error 84 wait (h)<input type="number" min="0.5" step="0.5" data-g="waitHours"></label>
          <label>Cooldown min (min)<input type="number" min="0" step="0.5" data-c="cdMin"></label>
          <label>Cooldown max (min)<input type="number" min="0" step="0.5" data-c="cdMax"></label>
          <label class="wide"><span>Re-scan at the end to catch leftovers</span><input type="checkbox" data-g="verify"></label>
          <label class="wide"><span>Keep the screen awake while active</span><input type="checkbox" data-g="wake"></label>
          <label class="wide"><span>Desktop notification when done or rate limited</span><input type="checkbox" data-g="notify"></label>
          <span class="note">Delay, jitter, burst and cooldown are used in ⚙ Custom mode. The error 84 wait applies to every mode.</span>
        </div>
        <div class="stats">
          <div class="stat"><b data-k="sRemoved">0</b><span>Removed</span></div>
          <div class="stat"><b data-k="sRun">0</b><span>This run</span></div>
          <div class="stat"><b data-k="sQueue">0</b><span>Queue</span></div>
          <div class="stat"><b data-k="sSkipped">0</b><span>Skipped</span></div>
          <div class="stat" title="Licenses without a Remove button: purchases, gifts, time limited licenses"><b data-k="sNonrem">0</b><span>Locked</span></div>
        </div>
        <div class="bar"><i data-k="bar"></i></div>
        <div class="meta"><span class="cur" data-k="cur"></span><span class="eta" data-k="eta"></span></div>
        <div class="timer" data-k="timer" hidden><span data-k="timerText"></span><button class="lnk" data-k="skip">Skip wait</button></div>
        <div class="ctrl">
          <button class="cbtn" data-k="play"  style="--c:#a4d007" title="Play / Resume">▶</button>
          <button class="cbtn" data-k="pause" style="--c:#67c1f5" title="Pause">⏸</button>
          <button class="cbtn" data-k="stop"  style="--c:#e0605e" title="Stop">⏹</button>
          <button class="cbtn scan" data-k="scan" style="--c:#c6d4df" title="Read all license pages without removing anything">🔍 Scan</button>
        </div>
        <div class="chips" data-k="chips" title="Click to include or exclude. Items with several tags are kept if any of their tags is off."><span>Remove:</span></div>
        <div class="tabs" data-k="tabs"></div>
        <div data-k="listWrap" hidden>
          <div class="tbar">
            <input class="search" type="search" placeholder="Search name or ID" data-k="fSearch">
            <select class="method" data-k="fMethod" title="Acquisition method"></select>
          </div>
          <div class="tbar">
            <label>From<input type="date" data-k="fFrom"></label>
            <label>To<input type="date" data-k="fTo"></label>
            <button class="sm ghost" data-k="fClear" title="Clear all filters">✕ Clear</button>
            <span class="finfo" data-k="finfo"></span>
          </div>
          <div class="tbar"><button class="sm" data-k="bulk"></button></div>
          <div class="list" data-k="list"></div>
          <div class="pager">
            <button class="sm ghost" data-k="pPrev">‹ Prev</button>
            <span data-k="pInfo"></span>
            <select data-k="pSize" title="Rows per page"></select>
            <button class="sm ghost" data-k="pNext">Next ›</button>
          </div>
        </div>
        <div class="log" data-k="log"></div>
        <div class="ft">
          <button class="lnk" data-k="settings">⚙ Settings</button>
          <button class="lnk" data-k="export" title="Export the removed licenses as a CSV file">⬇ Export CSV</button>
          <button class="lnk" data-k="reset">↺ Reset stats</button>
          <button class="lnk" data-k="restore">↶ Restore</button>
          <button class="lnk" data-k="clearlog">✕ Clear log</button>
          <a class="lnk kofi" href="https://ko-fi.com/martinfilip" target="_blank" rel="noopener" title="This project runs on coffee. Support it on Ko-fi">☕ Support</a>
        </div>
      </div>`;
    document.body.appendChild(root);

    els = { root };
    root.querySelectorAll('[data-k]').forEach(el => { els[el.dataset.k] = el; });

    // Mode buttons
    Object.entries(MODES).forEach(([k, m]) => {
      const b = document.createElement('button');
      b.className = 'mode'; b.dataset.mode = k; b.textContent = m.label;
      b.style.setProperty('--c', m.color);
      b.addEventListener('click', () => {
        if (settings.mode === k) return;
        settings.mode = k;
        if (k === 'custom') settings.showCfg = true;
        saveSettings();
        log(`Mode: ${m.label}`, 'info');
        render();
      });
      els.modes.appendChild(b);
    });

    // Category chips
    [...CATS.map(c => ({ id: c.id, label: c.label })), { id: 'risk', label: RISK_LABEL }].forEach(c => {
      const b = document.createElement('button');
      b.className = 'chip' + (c.id === 'risk' ? ' risk' : ''); b.dataset.cat = c.id;
      b.innerHTML = '<span></span><em></em>';
      b.firstChild.textContent = c.label;
      if (c.id === 'risk') b.title = 'Steam will probably refuse these (Free Weekend items, or acquisition methods that returned error 29 before). Each attempt still counts toward the rate limit.';
      b.addEventListener('click', () => {
        settings.cats[c.id] = !settings.cats[c.id];
        saveSettings(); bump(); render();
      });
      els.chips.appendChild(b);
    });

    // Tabs
    TABS.forEach(t => {
      const b = document.createElement('button');
      b.className = 'tab'; b.dataset.tab = t.id;
      b.innerHTML = '<span></span><em></em>';
      b.firstChild.textContent = t.label;
      if (t.title) b.title = t.title;
      b.addEventListener('click', () => {
        settings.tab = t.id; rt.view.page = 0; saveSettings(); render();
        if (t.id === 'log') els.log.scrollTop = els.log.scrollHeight;
      });
      els.tabs.appendChild(b);
    });

    // Settings inputs
    els.cfg.querySelectorAll('input[data-c]').forEach(inp => {
      inp.value = settings.custom[inp.dataset.c];
      inp.addEventListener('change', () => {
        const v = parseFloat(inp.value), key = inp.dataset.c;
        if (isFinite(v) && v >= 0) settings.custom[key] = key === 'burst' ? Math.max(1, Math.round(v)) : v;
        if (settings.custom.cdMax < settings.custom.cdMin) settings.custom.cdMax = settings.custom.cdMin;
        els.cfg.querySelectorAll('input[data-c]').forEach(i => { i.value = settings.custom[i.dataset.c]; });
        saveSettings(); render();
      });
    });
    const waitInp = els.cfg.querySelector('input[data-g="waitHours"]');
    waitInp.value = settings.waitHours;
    waitInp.addEventListener('change', () => {
      const v = parseFloat(waitInp.value);
      settings.waitHours = isFinite(v) && v >= 0.5 ? v : 6;
      waitInp.value = settings.waitHours;
      saveSettings(); render();
    });
    const bindCheck = (key, after) => {
      const inp = els.cfg.querySelector(`input[data-g="${key}"]`);
      inp.checked = !!settings[key];
      inp.addEventListener('change', () => { settings[key] = inp.checked; saveSettings(); if (after) after(inp); });
    };
    bindCheck('verify');
    bindCheck('wake', () => keepAwake(rt.runner && ACTIVE.includes(st.status)));
    bindCheck('notify', inp => {
      if (!inp.checked) return;
      if (!('Notification' in window)) { inp.checked = settings.notify = false; saveSettings(); log('This browser does not support notifications.', 'warn'); return; }
      Notification.requestPermission().then(p => {
        if (p !== 'granted') { inp.checked = settings.notify = false; saveSettings(); log('Notifications were not allowed by the browser.', 'warn'); }
        else log('Desktop notifications on.', 'info');
      });
    });

    // Filters & pager
    els.fSearch.addEventListener('input', () => { rt.view.q = els.fSearch.value.trim(); rt.view.page = 0; render(); });
    els.fMethod.addEventListener('change', () => { rt.view.method = els.fMethod.value; rt.view.page = 0; render(); });
    els.fFrom.addEventListener('change', () => { rt.view.from = els.fFrom.value ? new Date(els.fFrom.value + 'T00:00:00').getTime() : null; rt.view.page = 0; render(); });
    els.fTo.addEventListener('change', () => { rt.view.to = els.fTo.value ? new Date(els.fTo.value + 'T23:59:59.999').getTime() : null; rt.view.page = 0; render(); });
    els.fClear.addEventListener('click', () => {
      Object.assign(rt.view, { q: '', method: '', from: null, to: null, page: 0 });
      els.fSearch.value = ''; els.fMethod.value = ''; els.fFrom.value = ''; els.fTo.value = '';
      render();
    });
    PAGE_SIZES.forEach(n => { const o = document.createElement('option'); o.value = n; o.textContent = `${n} / page`; els.pSize.appendChild(o); });
    els.pSize.value = settings.pageSize;
    els.pSize.addEventListener('change', () => { settings.pageSize = +els.pSize.value; rt.view.page = 0; saveSettings(); render(); });
    els.pPrev.addEventListener('click', () => { rt.view.page = Math.max(0, rt.view.page - 1); render(); });
    els.pNext.addEventListener('click', () => { rt.view.page++; render(); });
    els.bulk.addEventListener('click', bulkAction);

    // Controls
    els.play.addEventListener('click', play);
    els.pause.addEventListener('click', pause);
    els.stop.addEventListener('click', () => stop());
    els.scan.addEventListener('click', scanOnly);
    els.skip.addEventListener('click', skipWait);
    els.collapse.addEventListener('click', () => { settings.collapsed = !settings.collapsed; saveSettings(); render(); });
    els.riskx.addEventListener('click', () => { settings.hideRisk = true; saveSettings(); render(); });
    els.settings.addEventListener('click', () => { settings.showCfg = !settings.showCfg; saveSettings(); render(); });
    els.export.addEventListener('click', exportCsv);
    els.reset.addEventListener('click', resetStats);
    els.restore.addEventListener('click', restoreBackup);
    els.clearlog.addEventListener('click', () => { logLines.length = 0; save(KEY.log, logLines); els.log.textContent = ''; });

    // Row actions (delegated)
    els.list.addEventListener('click', e => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const id = b.dataset.id;
      if (b.dataset.act === 'protect') {
        const it = rt.byId.get(id);
        protectedMap[id] = it ? it.name : id;
        save(KEY.protected, protectedMap);
      } else if (b.dataset.act === 'unprotect') {
        delete protectedMap[id];
        save(KEY.protected, protectedMap);
      } else if (b.dataset.act === 'retry') {
        delete skippedMap[id];
        save(KEY.skipped, skippedMap);
      }
      bump(); render();
    });

    // Existing log
    logLines.forEach(e => els.log.appendChild(logEl(e)));
    requestAnimationFrame(() => { els.log.scrollTop = els.log.scrollHeight; });

    // Dragging, double click on the header puts the panel back
    els.hd.addEventListener('mousedown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const r = root.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = ev => {
        const x = Math.min(Math.max(0, ev.clientX - dx), window.innerWidth - 120);
        const y = Math.min(Math.max(0, ev.clientY - dy), window.innerHeight - 40);
        Object.assign(root.style, { left: x + 'px', top: y + 'px', right: 'auto' });
      };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        settings.pos = { x: root.offsetLeft, y: root.offsetTop };
        saveSettings();
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
      e.preventDefault();
    });
    els.hd.addEventListener('dblclick', e => {
      if (e.target.closest('button')) return;
      settings.pos = null; saveSettings(); applyPos();
    });
    window.addEventListener('resize', applyPos);
    applyPos();
  }

  function applyPos() {
    const root = els.root;
    if (!settings.pos) { Object.assign(root.style, { left: '', top: '16px', right: '16px' }); return; }
    const x = Math.min(Math.max(0, settings.pos.x), window.innerWidth - 120);
    const y = Math.min(Math.max(0, settings.pos.y), window.innerHeight - 40);
    Object.assign(root.style, { left: x + 'px', top: y + 'px', right: 'auto' });
  }

  // ── Lists ─────────────────────────────────────────────────────────────────
  function tagText(i) { return i.cats.map(catShort).join(', ') + (i.risk ? ' · may fail' : ''); }

  function allRows(q) {
    switch (settings.tab) {
      case 'queue':
        return q.map(i => ({
          id: i.id, name: i.name, method: i.method, ts: i.ts, risky: i.risk,
          extra: `${tagText(i)} · ${i.date}`,
          action: { icon: '🛡', title: 'Protect: never remove this one', act: 'protect' },
        }));
      case 'protected':
        return Object.entries(protectedMap).map(([id, n]) => {
          const i = rt.byId.get(id);
          return { id, name: n, method: i ? i.method : '', ts: i ? i.ts : null, extra: i ? i.date : '',
            action: { icon: '✕', title: 'Unprotect: put it back into the queue', act: 'unprotect' } };
        });
      case 'deleted':
        return deletedLog.slice().reverse().map(e => ({
          id: e[0], name: e[1], method: e[3] || '', ts: parseDate(e[4]), extra: `removed ${fmtWhen(e[2])}`,
        }));
      case 'skipped':
        return Object.entries(skippedMap).map(([id, v]) => ({
          id, name: v.n, method: v.m || '', ts: parseDate(v.d), extra: v.r,
          action: { icon: '↺', title: 'Put it back into the queue', act: 'retry' },
        }));
      case 'nonrem':
        return (rt.nonRemovable || []).map(i => ({ id: '', name: i.name, method: i.method, ts: i.ts, extra: [i.method, i.date].filter(Boolean).join(' · ') }));
      default: return [];
    }
  }

  function matchRow(r) {
    const f = rt.view;
    if (f.q) {
      const s = f.q.toLowerCase();
      if (!String(r.name).toLowerCase().includes(s) && !String(r.id).includes(s)) return false;
    }
    if (f.method && r.method !== f.method) return false;
    if (f.from != null && (r.ts == null || r.ts < f.from)) return false;
    if (f.to != null && (r.ts == null || r.ts > f.to)) return false;
    return true;
  }
  const filterOn = () => !!(rt.view.q || rt.view.method || rt.view.from != null || rt.view.to != null);
  const filteredRows = q => { const all = allRows(q); return { all, rows: filterOn() ? all.filter(matchRow) : all }; };

  function bulkAction() {
    const { rows } = filteredRows(pending());
    const n = rows.length;
    if (!n) return;
    if (settings.tab === 'queue') {
      if (!confirm(`Protect ${plural(n, 'license')}? They will never be removed.`)) return;
      rows.forEach(r => { protectedMap[r.id] = r.name; });
      save(KEY.protected, protectedMap);
      log(`🛡 Protected ${plural(n, 'license')}.`, 'info');
    } else if (settings.tab === 'protected') {
      if (n > 10 && !confirm(`Unprotect ${plural(n, 'license')}? They go back into the queue.`)) return;
      rows.forEach(r => { delete protectedMap[r.id]; });
      save(KEY.protected, protectedMap);
      log(`Unprotected ${plural(n, 'license')}.`, 'info');
    } else if (settings.tab === 'skipped') {
      rows.forEach(r => { delete skippedMap[r.id]; });
      save(KEY.skipped, skippedMap);
      markRisk();
      log(`↺ Put ${plural(n, 'skipped license')} back into the queue.`, 'info');
    }
    bump(); render();
  }

  function rowEl(r, now) {
    const d = document.createElement('div');
    d.className = 'row' + (now ? ' now' : '') + (r.risky ? ' risky' : '');
    const n = document.createElement('span');
    n.className = 'n'; n.textContent = r.name; n.title = r.id ? `${r.name} (${r.id})` : r.name;
    const x = document.createElement('span');
    x.className = 'x'; x.textContent = r.extra || ''; x.title = r.extra || '';
    d.append(n, x);
    if (r.action) {
      const b = document.createElement('button');
      b.className = 'act'; b.textContent = r.action.icon; b.title = r.action.title;
      b.dataset.act = r.action.act; b.dataset.id = r.id;
      d.appendChild(b);
    } else d.appendChild(document.createElement('span'));
    return d;
  }

  function renderMethods() {
    const sig = `${scan ? scan.ts : 0}|${rt.nonRemovable ? rt.nonRemovable.length : -1}|${Object.keys(skippedMap).length}|${deletedLog.length}`;
    if (sig === rt.methodSig) return;
    rt.methodSig = sig;
    const counts = new Map();
    const add = m => { if (m) counts.set(m, (counts.get(m) || 0) + 1); };
    if (scan) scan.items.forEach(i => add(i.method));
    if (rt.nonRemovable) rt.nonRemovable.forEach(i => add(i.method));
    const sel = els.fMethod, cur = rt.view.method;
    sel.textContent = '';
    const o0 = document.createElement('option'); o0.value = ''; o0.textContent = 'Any acquisition method'; sel.appendChild(o0);
    [...counts.keys()].sort().forEach(m => {
      const o = document.createElement('option'); o.value = m; o.textContent = `${m} (${counts.get(m)})`; sel.appendChild(o);
    });
    if (cur && !counts.has(cur)) { const o = document.createElement('option'); o.value = cur; o.textContent = cur; sel.appendChild(o); }
    sel.value = cur;
  }

  function renderList(q) {
    renderMethods();
    const f = rt.view;
    const sig = `${settings.tab}|${f.q}|${f.method}|${f.from}|${f.to}|${f.page}|${settings.pageSize}|${rt.dataVer}|${st.status}|${rt.current}`;
    if (sig === rt.listSig) return;
    rt.listSig = sig;

    const { all, rows } = filteredRows(q);
    const size = settings.pageSize;
    const pages = Math.max(1, Math.ceil(rows.length / size));
    if (f.page > pages - 1) f.page = pages - 1;

    els.finfo.textContent = filterOn() ? `Showing ${rows.length} of ${all.length}` : `${all.length} total`;
    els.fClear.hidden = !filterOn();
    const bulkLabel = {
      queue: filterOn() ? `🛡 Protect these ${rows.length}` : `🛡 Protect all ${rows.length}`,
      protected: `✕ Unprotect ${filterOn() ? 'these' : 'all'} ${rows.length}`,
      skipped: `↺ Retry ${filterOn() ? 'these' : 'all'} ${rows.length}`,
    }[settings.tab];
    els.bulk.parentNode.hidden = !bulkLabel || !rows.length;
    if (bulkLabel) els.bulk.textContent = bulkLabel;
    els.pInfo.textContent = `Page ${f.page + 1} / ${pages}`;
    els.pPrev.disabled = f.page <= 0;
    els.pNext.disabled = f.page >= pages - 1;

    const box = els.list, top = box.scrollTop;
    box.textContent = '';
    if (!rows.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = filterOn() ? 'Nothing matches the filters.' : ({
        queue: scan ? 'The queue is empty. Check the category chips above.' : 'No scan yet. Press 🔍 Scan or ▶.',
        protected: 'Nothing protected yet. Use 🛡 in the Queue tab to keep a license for good.',
        deleted: 'Nothing removed yet.',
        skipped: 'No skipped licenses.',
        nonrem: rt.nonRemovable ? 'Every license on your account can be removed.' : 'Press 🔍 Scan to list licenses that have no Remove button (purchases, time limited licenses).',
      }[settings.tab]);
      box.appendChild(e);
      return;
    }
    const frag = document.createDocumentFragment();
    const highlight = settings.tab === 'queue' && f.page === 0 && !filterOn() && (st.status === 'running' || st.status === 'cooling');
    rows.slice(f.page * size, f.page * size + size).forEach((r, i) => frag.appendChild(rowEl(r, highlight && i === 0)));
    box.appendChild(frag);
    box.scrollTop = top;
  }

  // ── Render ────────────────────────────────────────────────────────────────
  const origTitle = document.title;

  function render() {
    if (!els) return;
    const now = Date.now();
    const cfg = cfgNow();
    const q = pending();
    const active = ACTIVE.includes(st.status);
    const passive = !rt.runner && active;

    // Header
    let badgeCls = st.status;
    let badgeTxt = {
      stopped: st.lastResult === 'done' ? 'Done' : 'Idle',
      running: 'Running', paused: 'Paused', cooling: 'Cooldown', waiting: 'Rate limited',
    }[st.status];
    if (rt.scanning) { badgeCls = 'scanning'; badgeTxt = 'Scanning'; }
    else if (st.status === 'stopped' && st.lastResult === 'done') badgeCls = 'done';
    els.badge.className = 'badge ' + badgeCls;
    els.badge.textContent = badgeTxt;
    els.bd.hidden = settings.collapsed;
    els.collapse.textContent = settings.collapsed ? '▸' : '▾';
    els.mini.textContent = settings.collapsed && (active || st.runRemoved) ? `${st.runRemoved} done · ${q.length} left` : '';
    if (settings.collapsed) { document.title = active ? `🗑 ${st.runRemoved}/${st.runRemoved + q.length} · ${origTitle}` : origTitle; return; }

    els.risk.hidden = !!settings.hideRisk;

    // Modes & info
    els.modes.querySelectorAll('.mode').forEach(b => b.classList.toggle('on', b.dataset.mode === settings.mode));
    const cdTxt = cfg.cdMin === cfg.cdMax ? fmtMin(cfg.cdMin) : `${+cfg.cdMin.toFixed(1)} to ${+cfg.cdMax.toFixed(1)} min`;
    els.info.innerHTML =
      `Delay <b>${cfg.pause}s</b> + up to <b>${cfg.jitter}s</b> · Burst <b>${st.burst}/${cfg.burst}</b> · Cooldown <b>${cdTxt}</b><br>` +
      `Error 84 wait <b>${settings.waitHours}h</b> · Error 84 so far <b>${st.errors84}</b>` +
      (scan ? ` · List from <b>${fmtWhen(scan.ts)}</b>` : '');
    els.cfg.hidden = !settings.showCfg;
    els.cfg.querySelectorAll('input[data-c]').forEach(i => { i.disabled = settings.mode !== 'custom'; });

    // Stats & progress
    els.sRemoved.textContent = st.removedTotal;
    els.sRun.textContent = st.runRemoved;
    els.sQueue.textContent = q.length;
    els.sSkipped.textContent = Object.keys(skippedMap).length;
    els.sNonrem.textContent = scan ? scan.nonRemovable : 0;
    const total = st.runRemoved + q.length;
    els.bar.style.width = (total && (active || st.status === 'paused' || st.lastResult) ? (st.runRemoved / total * 100) : 0).toFixed(1) + '%';

    let cur;
    if (rt.scanning) cur = `🔍 Scanning: ${plural(rt.scanPages, 'page')} read, ${rt.scanFound} found`;
    else if (rt.current) cur = `Removing: ${rt.current}`;
    else if (active && q[0]) cur = `Next: ${q[0].name}`;
    else if (st.lastResult === 'done' && !active) cur = '✅ All done.';
    else if (scan) cur = `${scan.items.length} removable on the account · ${q.length} in the queue`;
    else cur = 'Press 🔍 Scan to read your licenses, or ▶ to scan and start.';
    els.cur.textContent = cur; els.cur.title = cur;
    const est = estimate(q.length);
    els.eta.textContent = q.length && !rt.scanning ? `≈ ${fmtDur(est)}${active ? ` · done ${fmtWhen(now + est)}` : ''}` : '';

    // Timer line
    let tCls = '', tTxt = '', skipTxt = '';
    if (passive) { tCls = 'passive'; tTxt = '👀 Running in another tab. Use the controls there.'; }
    else if (st.status === 'waiting') { tCls = 'waiting'; tTxt = `🔴 Rate limited (error 84). Resuming in ${fmtDur(st.resumeAt - now)} at ${fmtWhen(st.resumeAt)}`; skipTxt = 'Skip wait'; }
    else if (st.status === 'cooling') { tCls = 'cooling'; tTxt = `💤 Cooldown. Resuming in ${fmtDur(st.resumeAt - now)}`; skipTxt = 'Skip'; }
    else if (st.status === 'running' && rt.nextAt > now) { tCls = 'next'; tTxt = `⏱ Next removal in ${fmtDur(rt.nextAt - now)}`; }
    else if (st.status === 'paused' && st.pausedFrom && st.resumeAt > now) { tCls = 'paused'; tTxt = `⏸ Paused. ${st.pausedFrom === 'waiting' ? 'Rate limit wait' : 'Cooldown'} has ${fmtDur(st.resumeAt - now)} left.`; }
    els.timer.hidden = !tCls;
    els.timer.className = 'timer ' + tCls;
    els.timerText.textContent = tTxt;
    els.skip.hidden = !skipTxt || !rt.runner;
    els.skip.textContent = skipTxt;

    // Controls
    els.play.disabled  = rt.busy || rt.scanning || active;
    els.pause.disabled = !active || passive;
    els.stop.disabled  = passive || (st.status === 'stopped' && !rt.scanning);
    els.scan.disabled  = rt.busy || rt.scanning || active;
    els.play.classList.toggle('on', st.status === 'running');
    els.pause.classList.toggle('on', st.status === 'paused');
    els.reset.disabled = active;
    els.restore.hidden = !has(KEY.backup);
    els.restore.disabled = active;

    // Category chips (counts = items still on the account, ignoring the chips themselves)
    const counts = { risk: 0 };
    if (scan) for (const i of scan.items) {
      if (protectedMap[i.id] || skippedMap[i.id] || deletedSet.has(i.id)) continue;
      for (const c of i.cats) counts[c] = (counts[c] || 0) + 1;
      if (i.risk) counts.risk++;
    }
    els.chips.querySelectorAll('.chip').forEach(b => {
      b.classList.toggle('on', !!settings.cats[b.dataset.cat]);
      b.lastChild.textContent = scan ? (counts[b.dataset.cat] || 0) : '';
      if (b.dataset.cat === 'risk') b.hidden = !counts.risk;
    });

    // Tabs
    const tabCounts = {
      queue: q.length, protected: Object.keys(protectedMap).length, deleted: deletedLog.length,
      skipped: Object.keys(skippedMap).length, nonrem: rt.nonRemovable ? rt.nonRemovable.length : (scan ? scan.nonRemovable : ''),
    };
    els.tabs.querySelectorAll('.tab').forEach(b => {
      b.classList.toggle('on', b.dataset.tab === settings.tab);
      b.lastChild.textContent = tabCounts[b.dataset.tab] != null ? tabCounts[b.dataset.tab] : '';
    });
    const isLog = settings.tab === 'log';
    els.log.hidden = !isLog;
    els.listWrap.hidden = isLog;
    if (!isLog) renderList(q);

    document.title = active ? `🗑 ${st.runRemoved}/${total} · ${origTitle}` : origTitle;
  }

  // ── Ticker ────────────────────────────────────────────────────────────────
  async function tick() {
    if (!rt.runner) {
      // Mirror the tab that is running (or the last session)
      const fresh = load(KEY.state, null);
      if (fresh) Object.assign(st, fresh);
      // Take over when the running tab was closed
      if (ACTIVE.includes(st.status) && !rt.taking && Date.now() >= rt.takeoverAt) {
        rt.takeoverAt = Date.now() + 5000;
        rt.taking = true;
        const ok = await acquireLock();
        rt.taking = false;
        if (ok && !rt.runner && ACTIVE.includes(st.status)) becomeRunner('The other tab was closed.');
        else if (ok && !rt.runner) releaseLock();
      }
    } else if ((st.status === 'cooling' || st.status === 'waiting') && Date.now() >= st.resumeAt) {
      log(st.status === 'waiting' ? '🟢 Rate limit wait is over. Resuming.' : '🟢 Cooldown over. Resuming.', 'info');
      st.status = 'running'; st.resumeAt = 0; st.burst = 0;
      persist();
      mainLoop(0);
    }
    render();
  }

  // Keep lists in sync with other tabs
  window.addEventListener('storage', e => {
    if (!e.key) return;
    if (e.key === KEY.protected || e.key === KEY.skipped) { reloadShared(e.key); markRisk(); render(); return; }
    if (!rt.runner && (e.key === KEY.deleted || e.key === KEY.scan)) { reloadShared(e.key); render(); }
  });

  // ── Init ──────────────────────────────────────────────────────────────────
  async function init() {
    if (document.getElementById('slr')) return;
    buildUI();
    if (ACTIVE.includes(st.status)) {
      if (await acquireLock()) becomeRunner('Page loaded.');
      else log('The remover is active in another tab. This tab only shows its status.', 'info');
    } else if (!logLines.length) {
      log(`License Remover v${VERSION} ready. Press 🔍 Scan to read your licenses, or ▶ to scan and start.`, 'info');
    }
    render();
    setInterval(tick, 1000);
  }

  if (document.body) init();
  else document.addEventListener('DOMContentLoaded', init);
})();
