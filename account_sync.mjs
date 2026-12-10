// Zero-dependency Node 24 read-only creator dashboard reader via loopback Chrome DevTools Protocol.
// Extracts real profile (avatar, nickname, handle, bio, followers), 7d overview deltas, and multi-page works table.

import { spawn } from 'node:child_process';

const [,, platform, profileDir, portArg, chromeBin] = process.argv;
const port = Number(portArg) || 9322;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function parseNum(str) {
  if (str === null || str === undefined) return null;
  const s = String(str).replace(/,/g, '').trim();
  if (!s || s === '-' || s === '--') return null;
  const m = s.match(/([0-9]+(?:\.[0-9]+)?)\s*(万|w|W|千|k|K)?/);
  if (!m) return null;
  let n = parseFloat(m[1]);
  if (m[2] === '万' || m[2] === 'w' || m[2] === 'W') n *= 10000;
  if (m[2] === '千' || m[2] === 'k' || m[2] === 'K') n *= 1000;
  return Math.round(n);
}

function parseFloatClean(str) {
  if (str === null || str === undefined) return null;
  const s = String(str).replace(/,/g, '').replace(/%/g, '').replace(/s$/i, '').trim();
  if (!s || s === '-' || s === '--') return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

async function cdpFetchJson(url, method = 'GET') {
  const resp = await fetch(url, { method, signal: AbortSignal.timeout(3000) });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

async function openCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('CDP websocket timeout')), 6000);
    ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
    ws.addEventListener('error', (e) => { clearTimeout(t); reject(e); }, { once: true });
  });
  let seq = 0;
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      ws.removeEventListener('message', onMsg);
      reject(new Error(`CDP timeout: ${method}`));
    }, 15000);
    const onMsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === id) {
        clearTimeout(timer);
        ws.removeEventListener('message', onMsg);
        if (m.error) reject(new Error(m.error.message || 'CDP error'));
        else resolve(m.result);
      }
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id, method, params }));
  });
  return { ws, call };
}

async function evalJs(call, expression) {
  const res = await call('Runtime.evaluate', { returnByValue: true, expression });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || 'Eval error');
  return res.result?.value;
}

async function readXiaohongshu(call) {
  await call('Page.navigate', { url: 'https://creator.xiaohongshu.com/new/home' });
  await sleep(4200);
  const home = await evalJs(call, `(() => {
    const imgs = Array.from(document.querySelectorAll('img')).map(i => ({
      src: i.src || '',
      w: i.naturalWidth || i.width || 0,
      h: i.naturalHeight || i.height || 0,
      cls: String(i.className || ''),
    })).filter(i => i.src.includes('sns-avatar') || i.src.includes('avatar') || (i.w > 30 && i.w <= 160 && Math.abs(i.w - i.h) <= 6 && /xhscdn/.test(i.src)));
    return {
      url: location.href,
      text: document.body ? document.body.innerText : '',
      avatar: imgs[0]?.src || '',
    };
  })()`);
  if (/\/login/i.test(home.url) || /扫码登录|手机号登录|安全验证|滑块/.test((home.text || '').slice(0, 600))) {
    return { ok: false, needLogin: true, error: '小红书登录已过期或需要验证，请重新扫码登录。' };
  }

  const lines = (home.text || '').split('\n').map(s => s.trim()).filter(Boolean);
  let nickname = '';
  let handle = '';
  let bio = '';
  let followers = null;
  let following = null;
  let likesAndSaves = null;

  const hIdx = lines.findIndex(l => l.startsWith('小红书账号:'));
  if (hIdx >= 0) {
    handle = lines[hIdx].replace(/^小红书账号:\s*/, '').trim();
    if (lines[hIdx + 1] && !/成长旅程|买手合作/.test(lines[hIdx + 1])) {
      bio = lines[hIdx + 1].replace(/^-\s*/, '').trim();
    }
  }
  const fIdx = lines.findIndex(l => l === '粉丝数');
  if (fIdx > 0) followers = parseNum(lines[fIdx - 1]);
  const gIdx = lines.findIndex(l => l === '关注数');
  if (gIdx > 0) following = parseNum(lines[gIdx - 1]);
  const lIdx = lines.findIndex(l => l === '获赞与收藏');
  if (lIdx > 0) likesAndSaves = parseNum(lines[lIdx - 1]);
  if (gIdx >= 2 && lines[gIdx - 2] && lines[gIdx - 2] !== '收起侧边栏') {
    nickname = lines[gIdx - 2];
  } else if (lines[1] && lines[0] === '创作服务平台') {
    nickname = lines[1];
  }

  // Parse 7-day overview block from home page (label -> value -> 环比 delta)
  function extractOverviewPair(label) {
    const idx = lines.findIndex(l => l === label);
    if (idx < 0) return { value: null, delta: '' };
    const valRaw = lines[idx + 1] || '';
    const deltaRaw = (lines[idx + 2] || '').startsWith('环比') ? lines[idx + 2].replace(/^环比/, '') : '';
    return { value: valRaw, delta: deltaRaw };
  }
  const periodLine = lines.find(l => l.startsWith('统计周期')) || '近7日';
  const ovExp = extractOverviewPair('曝光数');
  const ovViews = extractOverviewPair('观看数');
  const ovCtr = extractOverviewPair('封面点击率');
  const ovLikes = extractOverviewPair('点赞数');
  const ovComments = extractOverviewPair('评论数');
  const ovSaves = extractOverviewPair('收藏数');
  const ovShares = extractOverviewPair('分享数');
  const ovNetFollow = extractOverviewPair('净涨粉');
  const ovProfileVisits = extractOverviewPair('主页访客');

  const overview = {
    period: periodLine.replace(/^统计周期\s*/, '').trim(),
    exposure: parseNum(ovExp.value),
    exposure_delta: ovExp.delta,
    views: parseNum(ovViews.value),
    views_delta: ovViews.delta,
    ctr: parseFloatClean(ovCtr.value),
    ctr_delta: ovCtr.delta,
    likes: parseNum(ovLikes.value),
    likes_delta: ovLikes.delta,
    comments: parseNum(ovComments.value),
    comments_delta: ovComments.delta,
    saves: parseNum(ovSaves.value),
    saves_delta: ovSaves.delta,
    shares: parseNum(ovShares.value),
    net_followers: parseNum(ovNetFollow.value),
    net_followers_delta: ovNetFollow.delta,
    profile_visits: parseNum(ovProfileVisits.value),
    likes_and_saves: likesAndSaves,
    following,
  };

  // Navigate to statistics/data-analysis and read up to 3 pages of notes (30 notes max)
  await call('Page.navigate', { url: 'https://creator.xiaohongshu.com/statistics/data-analysis' });
  await sleep(4500);

  const extractPageRowsExpr = `(() => {
    const rows = [];
    const trs = Array.from(document.querySelectorAll('table tbody tr, .d-table tbody tr, tr'));
    for (const tr of trs) {
      const tds = Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim());
      if (tds.length < 7) continue;
      const firstLines = tds[0].split('\\n').map(s => s.trim()).filter(Boolean);
      const title = firstLines[0] || '';
      if (!title || title === '笔记基础信息') continue;
      const pubLine = firstLines.find(l => /发布于/.test(l)) || '';
      const published = pubLine.replace(/^发布于\\s*/, '').trim();
      rows.push({
        title,
        published_at: published,
        exposure: tds[1] || '',
        views: tds[2] || '',
        ctr: tds[3] || '',
        likes: tds[4] || '',
        comments: tds[5] || '',
        saves: tds[6] || '',
        followers: tds[7] || '',
        shares: tds[8] || '',
        avg_watch: tds[9] || '',
      });
    }
    return rows;
  })()`;

  const allRawRows = [];
  const seenKey = new Set();
  for (let pageNo = 1; pageNo <= 3; pageNo++) {
    const pageRows = await evalJs(call, extractPageRowsExpr) || [];
    let added = 0;
    for (const r of pageRows) {
      const k = r.title + '|' + r.published_at;
      if (!seenKey.has(k)) {
        seenKey.add(k);
        allRawRows.push(r);
        added++;
      }
    }
    if (added === 0 || pageRows.length < 10) break;
    // Try clicking next page number button
    const nextPage = pageNo + 1;
    const clicked = await evalJs(call, `(() => {
      const btns = Array.from(document.querySelectorAll('button, li, a, span')).filter(el => (el.innerText || '').trim() === '${nextPage}');
      const target = btns.find(el => el.offsetParent !== null && el.closest('[class*="pagin"], [class*="page"]'));
      if (target) { target.click(); return true; }
      return false;
    })()`);
    if (!clicked) break;
    await sleep(2200);
  }

  const publications = allRawRows.map(r => {
    const expVal = parseNum(r.exposure);
    const ctrVal = parseFloatClean(r.ctr);
    const watchVal = parseFloatClean(r.avg_watch);
    const noteParts = [];
    if (expVal !== null) noteParts.push(`曝光 ${expVal}`);
    if (ctrVal !== null) noteParts.push(`封面点击率 ${ctrVal}%`);
    if (watchVal !== null) noteParts.push(`人均观看 ${watchVal}s`);
    return {
      title: r.title.slice(0, 200),
      published_at: r.published_at.slice(0, 32),
      format: 'post',
      exposure: expVal,
      views: parseNum(r.views),
      ctr: ctrVal,
      likes: parseNum(r.likes),
      comments: parseNum(r.comments),
      saves: parseNum(r.saves),
      shares: parseNum(r.shares),
      followers: parseNum(r.followers),
      avg_watch_sec: watchVal,
      notes: noteParts.join(' · '),
    };
  });

  return {
    ok: true,
    platform: 'xhs',
    profile: {
      nickname,
      handle,
      bio,
      avatar_url: home.avatar || '',
      followers_count: followers,
      overview,
    },
    publications,
  };
}

function parseDurationSec(str) {
  if (!str) return null;
  const parts = String(str).trim().split(':').map(Number);
  if (parts.some(n => !Number.isFinite(n))) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function cleanDouyinTitle(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  // Prefer the headline before the first #hashtag or long intro paragraph
  const beforeHash = s.split(/\s+#/)[0].trim();
  if (beforeHash.length >= 6 && beforeHash.length <= 72) return beforeHash;
  const firstSentence = s.split(/[。！？!?]\s+/)[0].trim();
  if (firstSentence.length >= 6 && firstSentence.length <= 72) {
    const endPunct = s[firstSentence.length] || '';
    return firstSentence + (/[？?]/.test(endPunct) ? endPunct : '');
  }
  return beforeHash.slice(0, 68);
}

async function readDouyin(call) {
  await call('Page.navigate', { url: 'https://creator.douyin.com/creator-micro/home' });
  await sleep(4500);
  const home = await evalJs(call, `(() => {
    const imgs = Array.from(document.querySelectorAll('img')).filter(i => /avatar|douyinpic|byteimg/.test(i.src || '') && (i.naturalWidth || i.width) >= 32 && (i.naturalWidth || i.width) <= 200);
    const av = imgs.find(i => /avatar/.test(i.src || '')) || imgs[0];
    return { url: location.href, text: document.body ? document.body.innerText : '', avatar: av?.src || '' };
  })()`);
  if (/login|passport/i.test(home.url) || /扫码登录|验证码登录|安全验证/.test((home.text || '').slice(0, 600))) {
    return { ok: false, needLogin: true, error: '抖音创作者中心未登录或需要验证，请打开独立窗口登录。' };
  }

  const lines = (home.text || '').split('\n').map(s => s.trim()).filter(Boolean);
  let nickname = '';
  let handle = '';
  let bio = '';
  let followers = null;
  let likesTotal = null;

  const dyIdIdx = lines.findIndex(l => /^抖音号[:：]/.test(l));
  if (dyIdIdx >= 0) {
    handle = lines[dyIdIdx].replace(/^抖音号[:：]\s*/, '').trim();
    if (dyIdIdx > 0 && lines[dyIdIdx - 1] && !/^[0-9]+$/.test(lines[dyIdIdx - 1])) {
      nickname = lines[dyIdIdx - 1];
    }
    if (lines[dyIdIdx + 1] && !/^(关注|粉丝|获赞)/.test(lines[dyIdIdx + 1])) {
      bio = lines[dyIdIdx + 1];
    }
  }
  const fanIdx = lines.findIndex(l => l === '粉丝指数' || l === '粉丝' || l === '粉丝数');
  if (fanIdx >= 0 && lines[fanIdx + 1]) followers = parseNum(lines[fanIdx + 1]);
  const likeIdx = lines.findIndex(l => l === '获赞');
  if (likeIdx >= 0 && lines[likeIdx + 1]) likesTotal = parseNum(lines[likeIdx + 1]);

  // Parse 7-day overview block from Home page (strictly anchored after "账号总览")
  const ovStartIdx = lines.findIndex(l => l === '账号总览');
  const searchFrom = ovStartIdx >= 0 ? ovStartIdx : (fanIdx >= 0 ? fanIdx : 0);
  const pickHomePair = (label) => {
    const idx = lines.findIndex((l, i) => l === label && i > searchFrom);
    if (idx < 0) return { val: null, delta: '' };
    let valLine = lines[idx + 1] || '';
    let nextIdx = idx + 2;
    if (valLine === label) {
      valLine = lines[idx + 2] || '';
      nextIdx = idx + 3;
    }
    const deltaLine = lines[nextIdx] || '';
    const dm = deltaLine.match(/([+-]\s*[0-9.,]+(?:%|万|千)?)/);
    return { val: valLine, delta: dm ? dm[1].replace(/\s+/g, '') : '' };
  };
  const periodLine = lines.find(l => l.startsWith('统计周期')) || '';
  const ovViews = pickHomePair('播放量');
  const ovVisits = pickHomePair('主页访问量');
  const ovLikes = pickHomePair('作品点赞');
  const ovShares = pickHomePair('作品分享');
  const ovComments = pickHomePair('作品评论');
  const ovNetFollow = pickHomePair('净增粉丝');

  const overview = {
    period: periodLine.replace(/^统计周期[:：]?\s*/, '').replace(/（.*?）/g, '').trim() || '近7日',
    views: parseNum(ovViews.val),
    views_delta: ovViews.delta,
    profile_visits: parseNum(ovVisits.val),
    likes: parseNum(ovLikes.val),
    likes_delta: ovLikes.delta,
    shares: parseNum(ovShares.val),
    shares_delta: ovShares.delta,
    comments: parseNum(ovComments.val),
    comments_delta: ovComments.delta,
    net_followers: parseNum(ovNetFollow.val),
    net_followers_delta: ovNetFollow.delta,
    likes_and_saves: likesTotal,
  };

  // 1. Read Douyin Creator Data Center (deep retention metrics: avg CTR, 5s retention, 2s bounce, avg watch, median views)
  try {
    await call('Page.navigate', { url: 'https://creator.douyin.com/creator-micro/data-center/content?tab=1' });
    await sleep(4500);
    const dcText = await evalJs(call, `document.body ? document.body.innerText : ''`) || '';
    const dcLines = dcText.split('\n').map(s => s.trim()).filter(Boolean);
    const pickDc = (label) => {
      const idx = dcLines.findIndex(l => l === label);
      return idx >= 0 ? (dcLines[idx + 1] || '') : '';
    };
    const ctrVal = parseFloatClean(pickDc('条均点击率'));
    const ret5Val = parseFloatClean(pickDc('条均5s完播率'));
    const b2Val = parseFloatClean(pickDc('条均2s跳出率'));
    const awVal = parseFloatClean(pickDc('条均播放时长').replace(/秒/g, ''));
    const compVal = parseFloatClean(pickDc('完播率') || pickDc('条均完播率'));
    if (ctrVal !== null) overview.ctr = ctrVal;
    if (ret5Val !== null) overview.retention_5s_rate = ret5Val;
    if (b2Val !== null) overview.bounce_2s_rate = b2Val;
    if (awVal !== null) overview.avg_watch_sec = awVal;
    if (compVal !== null) overview.completion_rate = compVal;
  } catch {}

  // 2. Read Douyin Content Manage cards (scroll down to collect up to ~30 published videos with exact labeled metrics)
  await call('Page.navigate', { url: 'https://creator.douyin.com/creator-micro/content/manage' });
  await sleep(4500);
  for (let s = 0; s < 3; s++) {
    await evalJs(call, `window.scrollBy(0, 1400)`);
    await sleep(1200);
  }
  const rawCards = await evalJs(call, `(() => {
    const out = [];
    const seen = new Set();
    const nodes = Array.from(document.querySelectorAll('[class*="video-card"], [class*="content-card"], [class*="info-card"]'));
    for (const node of nodes) {
      const text = (node.innerText || '').trim();
      if (!text.includes('播放') || !text.includes('点赞') || text.length < 30) continue;
      // Skip wrapper containers that enclose multiple video cards
      if ((text.match(/已发布/g) || []).length > 1) continue;
      const lines = text.split('\\n').map(x => x.trim()).filter(Boolean);
      const durLine = lines.find(l => /^\\d{1,2}:\\d{2}(?::\\d{2})?$/.test(l)) || '';
      const dateLine = lines.find(l => /^20\\d\\d年\\d{1,2}月\\d{1,2}日/.test(l) || /^20\\d\\d[-/.]\\d{1,2}[-/.]\\d{1,2}/.test(l)) || '';
      const titleLine = lines.find(l =>
        l.length >= 6 &&
        l !== durLine &&
        l !== dateLine &&
        !/^(置顶|编辑作品|设置权限|取消置顶|分享|删除作品|已发布|播放|点赞|评论|收藏|弹幕|封面点击率|平均播放占比|吸粉量|查看数据)$/.test(l)
      ) || '';
      if (!titleLine) continue;
      const dedupKey = titleLine.slice(0, 40) + '|' + dateLine;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const kv = {};
      const metricLabels = new Set(['播放', '点赞', '评论', '分享', '收藏', '弹幕', '封面点击率', '平均播放占比', '吸粉量', '完播率']);
      for (let i = 0; i < lines.length - 1; i++) {
        if (metricLabels.has(lines[i])) {
          kv[lines[i]] = lines[i + 1];
        }
      }
      out.push({ titleRaw: titleLine, dur: durLine, dateRaw: dateLine, kv });
    }
    return out.slice(0, 40);
  })()`);

  const publications = (rawCards || []).map(c => {
    const durSec = parseDurationSec(c.dur);
    const watchRatio = parseFloatClean(c.kv['平均播放占比']);
    const avgWatch = (durSec && watchRatio !== null) ? Math.round((durSec * watchRatio / 100) * 10) / 10 : null;
    const ctrVal = parseFloatClean(c.kv['封面点击率']);
    const compVal = parseFloatClean(c.kv['完播率']);
    let pubAt = '';
    const dm = String(c.dateRaw || '').match(/(20\d\d)[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?(?:\s+(\d{1,2}:\d{2}))?/);
    if (dm) {
      pubAt = `${dm[1]}-${dm[2].padStart(2, '0')}-${dm[3].padStart(2, '0')}${dm[4] ? ' ' + dm[4] : ''}`;
    }
    const cleanTitle = cleanDouyinTitle(c.titleRaw);
    const notes = [];
    if (c.dur) notes.push(`时长 ${c.dur}`);
    if (watchRatio !== null) notes.push(`平均播放占比 ${watchRatio}%`);
    return {
      title: cleanTitle || c.titleRaw.slice(0, 80),
      body: c.titleRaw.slice(0, 2000),
      published_at: pubAt,
      format: 'video',
      views: parseNum(c.kv['播放']),
      likes: parseNum(c.kv['点赞']),
      comments: parseNum(c.kv['评论']),
      saves: parseNum(c.kv['收藏']),
      shares: parseNum(c.kv['分享']),
      followers: parseNum(c.kv['吸粉量']),
      ctr: ctrVal && ctrVal > 0 ? ctrVal : null,
      completion_rate: compVal,
      duration_sec: durSec,
      avg_watch_sec: avgWatch,
      notes: notes.join(' · '),
    };
  });

  return {
    ok: true,
    platform: 'dy',
    profile: {
      nickname,
      handle,
      bio,
      avatar_url: home.avatar || '',
      followers_count: followers,
      overview,
    },
    publications,
  };
}

async function readWechatChannels(call) {
  await call('Page.navigate', { url: 'https://channels.weixin.qq.com/platform' });
  await sleep(4500);
  const home = await evalJs(call, `({ url: location.href, text: document.body ? document.body.innerText : '' })`);
  if (/login/i.test(home.url) || /微信扫码登录|使用微信扫一扫/.test((home.text || '').slice(0, 600))) {
    return { ok: false, needLogin: true, error: '视频号助手未登录，请打开独立窗口扫码登录。' };
  }
  const text = home.text || '';
  const fMatch = text.match(/粉丝(?:数|总数)?\s*[\n:：]?\s*([0-9.,]+(?:万|w|千|k)?)/i);
  const followers = fMatch ? parseNum(fMatch[1]) : null;
  return { ok: true, platform: 'wx', profile: { nickname: '', handle: '', bio: '', avatar_url: '', followers_count: followers, overview: {} }, publications: [] };
}

const OVERSEAS_STUDIO_META = {
  youtube: { url: 'https://studio.youtube.com/', name: 'YouTube', loginRe: /accounts\.google\.com|Sign in/i, metricRe: /(?:Current subscribers|Subscribers|订阅者)\s*[\n:：]?\s*([0-9.,]+[KMBkmb万千]?)/i },
  tiktok: { url: 'https://www.tiktok.com/tiktokstudio', name: 'TikTok', loginRe: /\/login|Log in to TikTok/i, metricRe: /(?:Followers|粉丝)\s*[\n:：]?\s*([0-9.,]+[KMBkmb万千]?)/i },
  x: { url: 'https://x.com/home', name: 'X (Twitter)', loginRe: /\/i\/flow\/login|Sign in to X/i, metricRe: /([0-9.,]+[KMBkmb万千]?)\s*(?:Followers|关注者)/i },
  instagram: { url: 'https://www.instagram.com/', name: 'Instagram', loginRe: /\/accounts\/login|Log in/i, metricRe: /([0-9.,]+[KMBkmb万千]?)\s*(?:followers|粉丝)/i },
  threads: { url: 'https://www.threads.net/', name: 'Threads', loginRe: /\/login|Log in with Instagram/i, metricRe: /([0-9.,]+[KMBkmb万千]?)\s*(?:followers|粉丝)/i },
  linkedin: { url: 'https://www.linkedin.com/feed/', name: 'LinkedIn', loginRe: /\/login|Sign in|Join LinkedIn/i, metricRe: /(?:followers|connections|关注者)\s*[\n:：]?\s*([0-9.,]+[KMBkmb万千]?)/i },
};

async function readOverseasStudio(call, plat) {
  const meta = OVERSEAS_STUDIO_META[plat];
  if (!meta) return { ok: false, error: `暂不支持自动同步平台：${plat}` };
  await call('Page.navigate', { url: meta.url });
  await sleep(5000);
  const snap = await evalJs(call, `({ url: location.href, text: document.body ? document.body.innerText : '' })`);
  const headText = String(snap?.text || '').slice(0, 800);
  if (meta.loginRe.test(String(snap?.url || '')) || (headText.length < 240 && meta.loginRe.test(headText))) {
    return { ok: false, needLogin: true, error: `${meta.name} 尚未登录，请先打开独立窗口完成登录。` };
  }
  const m = String(snap?.text || '').match(meta.metricRe);
  let followers = null;
  if (m && m[1]) {
    const raw = m[1].trim().replace(/,/g, '');
    const mm = raw.match(/^([0-9.]+)\s*([KMBkmb万千])?$/);
    if (mm) {
      let n = parseFloat(mm[1]);
      const u = (mm[2] || '').toLowerCase();
      if (u === 'k' || u === '千') n *= 1000;
      else if (u === '万') n *= 10000;
      else if (u === 'm') n *= 1000000;
      else if (u === 'b') n *= 1000000000;
      followers = Math.round(n);
    }
  }
  return {
    ok: true,
    platform: plat,
    profile: { nickname: '', handle: '', bio: '', avatar_url: '', followers_count: followers, overview: {} },
    publications: [],
  };
}

async function main() {
  let spawned = null;
  let createdTargetId = null;
  try {
    let cdpReady = false;
    try {
      const ver = await cdpFetchJson(`http://127.0.0.1:${port}/json/version`);
      cdpReady = Boolean(ver && ver.webSocketDebuggerUrl);
    } catch {
      spawned = spawn(chromeBin, [
        '--headless=new',
        `--user-data-dir=${profileDir}`,
        `--remote-debugging-port=${port}`,
        '--no-first-run',
        '--no-default-browser-check',
        'about:blank',
      ], { stdio: 'ignore' });
      for (let i = 0; i < 25; i++) {
        await sleep(350);
        try {
          const ver = await cdpFetchJson(`http://127.0.0.1:${port}/json/version`);
          if (ver && ver.webSocketDebuggerUrl) {
            cdpReady = true;
            break;
          }
        } catch {}
      }
    }
    if (!cdpReady) {
      throw new Error('无法连接该账号的浏览器实例（如之前手动打开了旧窗口，请先完全退出该窗口再点击同步）。');
    }
    let tab = null;
    if (!spawned) {
      tab = await cdpFetchJson(`http://127.0.0.1:${port}/json/new?about:blank`, 'PUT');
      createdTargetId = tab.id;
    } else {
      const tabs = await cdpFetchJson(`http://127.0.0.1:${port}/json/list`);
      tab = (Array.isArray(tabs) && (tabs.find(t => t.type === 'page') || tabs[0])) || null;
      if (!tab) {
        tab = await cdpFetchJson(`http://127.0.0.1:${port}/json/new?about:blank`, 'PUT');
        createdTargetId = tab.id;
      }
    }

    const { ws, call } = await openCdp(tab.webSocketDebuggerUrl);
    try {
      let result;
      if (platform === 'xhs') result = await readXiaohongshu(call);
      else if (platform === 'dy') result = await readDouyin(call);
      else if (platform === 'wx') result = await readWechatChannels(call);
      else if (OVERSEAS_STUDIO_META[platform]) result = await readOverseasStudio(call, platform);
      else result = { ok: false, error: `暂不支持自动同步平台：${platform}` };
      console.log(JSON.stringify(result));
    } finally {
      ws.close();
      if (createdTargetId) {
        await fetch(`http://127.0.0.1:${port}/json/close/${createdTargetId}`).catch(() => {});
      }
    }
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: err.message || String(err) }));
  } finally {
    if (spawned) {
      try { spawned.kill('SIGTERM'); } catch {}
    }
  }
}

main();
