'use strict';

const BASE = 'http://localhost:4190';
const PUBLISH_URLS = {
  xhs: 'https://creator.xiaohongshu.com/publish/publish',
  dy: 'https://creator.douyin.com/creator-micro/content/upload',
  wx: 'https://channels.weixin.qq.com/platform/post/create',
  bili: 'https://member.bilibili.com/platform/upload/video/frame',
  ks: 'https://cp.kuaishou.com/article/publish/video',
  mp: 'https://mp.weixin.qq.com/',
  zhihu: 'https://zhuanlan.zhihu.com/write',
  toutiao: 'https://mp.toutiao.com/profile_v4/graphic/publish',
  youtube: 'https://studio.youtube.com/',
  tiktok: 'https://www.tiktok.com/tiktokstudio/upload',
  x: 'https://x.com/compose/post',
  instagram: 'https://www.instagram.com/',
  threads: 'https://www.threads.net/',
  linkedin: 'https://www.linkedin.com/feed/?shareActive=true',
};

const state = {
  connected: false,
  tab: 'queue',
  accounts: [],
  queue: [],
  lockedAccountId: '',
  selectedAccountId: '',
  scrapedMetrics: null,
  scrapedBenchmark: null,
};

async function loadLockedAccount() {
  try {
    const res = await chrome.storage.local.get(['pianshang_locked_account']);
    if (res?.pianshang_locked_account) {
      state.lockedAccountId = res.pianshang_locked_account;
      state.selectedAccountId = res.pianshang_locked_account;
      return;
    }
    // Auto-detect from open companion tab ?matrix_window=<account_id>
    const tabs = await chrome.tabs.query({ currentWindow: true });
    for (const t of tabs) {
      const m = String(t.url || '').match(/[?&]matrix_window=([a-zA-Z0-9_-]+)/);
      if (m) {
        state.lockedAccountId = m[1];
        state.selectedAccountId = m[1];
        await chrome.storage.local.set({ pianshang_locked_account: m[1] });
        return;
      }
    }
  } catch {}
}

async function setLockedAccount(accId) {
  state.lockedAccountId = accId || '';
  if (accId) state.selectedAccountId = accId;
  try {
    if (accId) await chrome.storage.local.set({ pianshang_locked_account: accId });
    else await chrome.storage.local.remove(['pianshang_locked_account']);
  } catch {}
  render();
}

function esc(s = '') {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2800);
}

async function api(path, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const resp = await fetch(BASE + path, opts);
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data) throw new Error(data?.error || `HTTP ${resp.status}`);
  return data;
}

async function loadState() {
  const statusEl = document.getElementById('connStatus');
  await loadLockedAccount();
  try {
    const res = await api('/api/ext/state');
    state.connected = true;
    state.accounts = res.accounts || [];
    state.queue = res.queue || [];
    if (state.lockedAccountId && state.accounts.some(a => a.id === state.lockedAccountId)) {
      state.selectedAccountId = state.lockedAccountId;
    } else if (!state.selectedAccountId && state.accounts.length) {
      state.selectedAccountId = state.accounts[0].id;
    }
    statusEl.innerHTML = `<span class="dot"></span>已连接本机 SoloPress · ${state.accounts.length} 个账号`;
  } catch (err) {
    state.connected = false;
    statusEl.innerHTML = `<span class="dot off"></span>未连接（请先启动本机「SoloPress · 独印」）`;
  }
  render();
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

// Inject safe React/Vue-compatible form filler into active creator tab (never auto-clicks final publish)
async function fillActiveTab(item) {
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error('未找到当前活跃标签页');
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [{ title: item.title, body: item.body, tags: item.tags }],
    func: (payload) => {
      function setNativeValue(el, val) {
        const proto = Object.getPrototypeOf(el);
        const desc = Object.getOwnPropertyDescriptor(proto, 'value');
        if (desc && desc.set) desc.set.call(el, val);
        else el.value = val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const filled = [];
      const titleCandidates = [
        'input[placeholder*="标题"]',
        'input[placeholder*="title" i]',
        'textarea[placeholder*="标题"]',
        '.title-input input',
      ];
      for (const sel of titleCandidates) {
        const el = document.querySelector(sel);
        if (el && el.offsetParent !== null) {
          el.focus();
          setNativeValue(el, payload.title);
          filled.push('标题');
          break;
        }
      }
      const fullBody = [payload.body, payload.tags].filter(Boolean).join('\n\n');
      const bodyCandidates = [
        '.ql-editor[contenteditable="true"]',
        '[contenteditable="true"][data-placeholder*="正文"]',
        '[contenteditable="true"][placeholder*="作品描述"]',
        '[contenteditable="true"][role="textbox"]',
        'div[contenteditable="true"]',
        'textarea[placeholder*="正文"]',
        'textarea[placeholder*="描述"]',
        'textarea',
      ];
      for (const sel of bodyCandidates) {
        const el = document.querySelector(sel);
        if (el && el.offsetParent !== null) {
          el.focus();
          if (el.isContentEditable) {
            el.innerText = fullBody;
            el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: fullBody }));
          } else {
            setNativeValue(el, fullBody);
          }
          filled.push('正文与标签');
          break;
        }
      }
      return { filled, url: location.href };
    },
  });
  return result;
}

// Read-only scrape visible creator dashboard numbers from active tab
async function scrapeCreatorMetrics() {
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error('未找到当前活跃标签页');
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      function parseNum(str) {
        if (!str) return null;
        const m = String(str).replace(/,/g, '').match(/([0-9]+(?:\.[0-9]+)?)\s*(万|w|W|千|k|K)?/);
        if (!m) return null;
        let n = parseFloat(m[1]);
        if (m[2] === '万' || m[2] === 'w' || m[2] === 'W') n *= 10000;
        if (m[2] === '千' || m[2] === 'k' || m[2] === 'K') n *= 1000;
        return Math.round(n);
      }
      const text = document.body.innerText || '';
      const fMatch = text.match(/(?:总粉丝|粉丝数|粉丝)\s*[:：]?\s*([0-9.,]+(?:万|w|千|k)?)/i);
      const followers = fMatch ? parseNum(fMatch[1]) : null;

      // Try to extract table rows or work cards
      const pubs = [];
      const seen = new Set();
      document.querySelectorAll('tr, [class*="note-item"], [class*="video-card"], [class*="work-item"], [class*="content-item"]').forEach((node) => {
        const t = (node.innerText || '').trim();
        if (t.length < 6 || t.length > 600) return;
        const lines = t.split('\n').map(x => x.trim()).filter(Boolean);
        if (lines.length < 2) return;
        const title = lines.find(l => l.length >= 4 && !/^[0-9.,万千kKwW%:\-\s]+$/.test(l));
        if (!title || seen.has(title)) return;
        const nums = t.match(/[0-9]+(?:\.[0-9]+)?\s*(?:万|w|千|k)?/gi) || [];
        if (nums.length >= 2) {
          seen.add(title);
          const parsed = nums.map(parseNum).filter(v => typeof v === 'number');
          pubs.push({
            title: title.slice(0, 140),
            views: parsed[0] ?? null,
            likes: parsed[1] ?? null,
            comments: parsed[2] ?? null,
            saves: parsed[3] ?? null,
          });
        }
      });
      return { url: location.href, pageTitle: document.title, followers, publications: pubs.slice(0, 25) };
    },
  });
  return result;
}

// Read-only capture visible benchmark creator profile & works from active tab
async function scrapeBenchmarkPage() {
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error('未找到当前活跃标签页');
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      function parseNum(str) {
        if (!str) return null;
        const m = String(str).replace(/,/g, '').match(/([0-9]+(?:\.[0-9]+)?)\s*(万|w|W|千|k|K)?/);
        if (!m) return null;
        let n = parseFloat(m[1]);
        if (m[2] === '万' || m[2] === 'w' || m[2] === 'W') n *= 10000;
        if (m[2] === '千' || m[2] === 'k' || m[2] === 'K') n *= 1000;
        return Math.round(n);
      }
      const host = location.hostname;
      const platform = host.includes('xiaohongshu') ? 'xhs' : host.includes('bilibili') ? 'bili' : host.includes('weixin') ? 'wx' : 'dy';
      const h1 = document.querySelector('h1, [class*="user-name"], [class*="nickname"], [class*="name"]');
      const name = (h1?.innerText || document.title || '').split(/[-_|]/)[0].trim().slice(0, 60);
      const bodyText = document.body.innerText || '';
      const fm = bodyText.match(/(?:粉丝)\s*([0-9.,]+(?:万|w|千|k)?)|([0-9.,]+(?:万|w|千|k)?)\s*粉丝/i);
      const followers = fm ? parseNum(fm[1] || fm[2]) : 0;
      const works = [];
      const seen = new Set();
      document.querySelectorAll('a[href*="/video/"], a[href*="/explore/"], a[href*="/note/"], section.note-item, li[class*="ECMy_Zdt"]').forEach((el) => {
        const title = (el.innerText || el.getAttribute('title') || '').split('\n').map(s => s.trim()).find(s => s.length >= 4 && !/^[0-9.,万千kKwW]+$/.test(s));
        if (!title || seen.has(title)) return;
        seen.add(title);
        const img = el.querySelector('img');
        const nums = (el.innerText || '').match(/[0-9]+(?:\.[0-9]+)?\s*(?:万|w|千|k)?/gi) || [];
        works.push({
          title: title.slice(0, 140),
          url: el.href || '',
          cover_url: img?.src || '',
          likes: nums.length ? parseNum(nums[nums.length - 1]) : null,
        });
      });
      return { platform, name, url: location.href, followers, bio: document.title.slice(0, 160), works: works.slice(0, 16) };
    },
  });
  return result;
}

function render() {
  const root = document.getElementById('content');
  const lockBar = document.getElementById('windowLockBar');
  if (lockBar) {
    if (state.connected && state.accounts.length) {
      lockBar.style.display = 'block';
      const lockedAcc = state.accounts.find(a => a.id === state.lockedAccountId);
      lockBar.innerHTML = `<div class="row">
        <span class="muted" style="font-weight:600">防串号 · 本窗口绑定账号</span>
        ${lockedAcc ? `<span class="tag green">已锁定 ${esc(lockedAcc.name)}</span>` : `<span class="tag">未锁定（显示全部）</span>`}
      </div>
      <select id="lockAccSel" style="margin:6px 0 0">
        <option value="">不锁定（查看全部矩阵账号）</option>
        ${state.accounts.map(a => `<option value="${esc(a.id)}" ${a.id === state.lockedAccountId ? 'selected' : ''}>仅绑定：${esc(a.platformName)} · ${esc(a.name)}</option>`).join('')}
      </select>`;
      document.getElementById('lockAccSel')?.addEventListener('change', (e) => {
        setLockedAccount(e.target.value);
        toast(e.target.value ? '已锁定本窗口专属账号，防止发错号' : '已解除窗口锁定');
      });
    } else {
      lockBar.style.display = 'none';
    }
  }
  if (!state.connected) {
    root.innerHTML = `<div class="card">
      <strong>SoloPress 本机服务未运行</strong>
      <p class="muted">请先启动本机「SoloPress · 独印」服务（端口 4190），然后点右上角刷新。</p>
      <button class="btn dark full" id="openStudioBtn">打开 SoloPress · 独印</button>
    </div>`;
    document.getElementById('openStudioBtn')?.addEventListener('click', () => chrome.tabs.create({ url: BASE + '/offline-preview.html' }));
    return;
  }

  if (state.tab === 'queue') {
    const filteredQueue = state.lockedAccountId
      ? state.queue.filter(q => q.account_id === state.lockedAccountId)
      : state.queue;
    const activeItems = filteredQueue.filter(q => q.status !== 'published');
    const doneItems = filteredQueue.filter(q => q.status === 'published').slice(0, 5);
    root.innerHTML = (activeItems.length
      ? activeItems.map(q => `<div class="card">
          <div class="row">
            <strong>${esc(q.title)}</strong>
            <span class="tag orange">${esc(q.platformName)} · ${esc(q.accountName)}</span>
          </div>
          <div class="body-preview">${esc(q.body || '（无正文）')}</div>
          <div class="actions">
            <button class="btn" data-act="open-pub" data-plat="${esc(q.platform)}">打开发布页</button>
            <button class="btn dark" data-act="fill" data-id="${esc(q.id)}">填入当前标签页</button>
            <button class="btn orange" data-act="mark-pub" data-id="${esc(q.id)}">已发并归档</button>
            <button class="btn" data-act="del" data-id="${esc(q.id)}">移除</button>
          </div>
        </div>`).join('')
      : `<div class="card"><p class="muted">当前同步队列为空。请在 SoloPress「内容创作」页面点「发送到同步助手」，再切到平台发布页一键填入（安全不模拟点击发布）。</p>
         <button class="btn dark full" id="openStudio2">打开 SoloPress · 独印 写稿</button></div>`) +
      (doneItems.length ? `<div class="card"><div class="muted" style="margin-bottom:6px">最近已归档（${doneItems.length}）</div>${doneItems.map(d => `<div class="row" style="margin:4px 0"><span>${esc(d.title.slice(0, 20))}</span><span class="tag green">已归档</span></div>`).join('')}</div>` : '');
    document.getElementById('openStudio2')?.addEventListener('click', () => chrome.tabs.create({ url: BASE + '/offline-preview.html' }));
  } else if (state.tab === 'metrics') {
    const opts = state.accounts.map(a => `<option value="${esc(a.id)}" ${a.id === state.selectedAccountId ? 'selected' : ''}>${esc(a.platformName)} · ${esc(a.name)}</option>`).join('');
    const scraped = state.scrapedMetrics;
    root.innerHTML = `<div class="card">
      <div class="muted">第 1 步：选择当前浏览器已登录的 SoloPress 账号</div>
      <select id="accSel">${opts}</select>
      <div class="muted">第 2 步：切到抖音 / 小红书 / 视频号创作者后台「作品管理 / 数据中心」页面，点击读取：</div>
      <button class="btn dark full" id="scrapeMetricsBtn">读取当前页粉丝与作品数据</button>
    </div>` + (scraped ? `<div class="card">
      <div class="row"><strong>识别结果</strong><span class="tag green">${scraped.publications.length} 条作品</span></div>
      <p class="muted">粉丝数：<b>${scraped.followers ?? '未识别（可手填）'}</b></p>
      <input id="manualFollowers" type="number" placeholder="核对或补充当前粉丝量（选填）" value="${scraped.followers ?? ''}">
      <div class="body-preview">${scraped.publications.map(p => `${p.title} | 播:${p.views ?? '-'} 赞:${p.likes ?? '-'} 评:${p.comments ?? '-'} 藏:${p.saves ?? '-'}`).join('\n') || '未识别到表格行，仍可单独同步粉丝量'}</div>
      <button class="btn orange full" id="pushMetricsBtn">同步进 SoloPress & 腾讯记忆库</button>
    </div>` : '');
    document.getElementById('accSel')?.addEventListener('change', (e) => { state.selectedAccountId = e.target.value; });
    document.getElementById('scrapeMetricsBtn')?.addEventListener('click', async () => {
      try {
        state.scrapedMetrics = await scrapeCreatorMetrics();
        render();
        toast(`已读取 ${state.scrapedMetrics.publications.length} 条作品`);
      } catch (err) { toast('读取失败：' + err.message); }
    });
    document.getElementById('pushMetricsBtn')?.addEventListener('click', async () => {
      try {
        const fVal = document.getElementById('manualFollowers')?.value;
        const res = await api('/api/ext/sync-metrics', 'POST', {
          account_id: state.selectedAccountId,
          followers_count: fVal !== '' ? Number(fVal) : undefined,
          publications: state.scrapedMetrics.publications,
        });
        toast(`同步成功：保存 ${res.saved} 条（${res.synced} 条写入腾讯记忆）`);
        state.scrapedMetrics = null;
        loadState();
      } catch (err) { toast('同步失败：' + err.message); }
    });
  } else {
    const bm = state.scrapedBenchmark;
    root.innerHTML = `<div class="card">
      <strong>一键收录对标博主</strong>
      <p class="muted">在抖音或小红书打开任意你想学习的对标博主主页，点下方按钮直接抓取他的简介和当前屏作品到 SoloPress「对标追踪」。</p>
      <button class="btn dark full" id="scrapeBmBtn">读取当前页对标博主与作品</button>
    </div>` + (bm ? `<div class="card">
      <div class="row"><strong>${esc(bm.name)}</strong><span class="tag orange">${esc(bm.platform)} · ${bm.works.length} 作品</span></div>
      <input id="bmName" value="${esc(bm.name)}" placeholder="博主名称">
      <input id="bmFollowers" type="number" value="${bm.followers || 0}" placeholder="粉丝数">
      <div class="body-preview">${bm.works.map(w => `• ${w.title} (赞 ${w.likes ?? '-'})`).join('\n') || '未识别到作品列表'}</div>
      <button class="btn orange full" id="pushBmBtn">收录进 SoloPress「对标追踪」</button>
    </div>` : '');
    document.getElementById('scrapeBmBtn')?.addEventListener('click', async () => {
      try {
        state.scrapedBenchmark = await scrapeBenchmarkPage();
        render();
        toast(`已读取博主「${state.scrapedBenchmark.name}」`);
      } catch (err) { toast('读取失败：' + err.message); }
    });
    document.getElementById('pushBmBtn')?.addEventListener('click', async () => {
      try {
        const res = await api('/api/ext/capture-benchmark', 'POST', {
          ...state.scrapedBenchmark,
          name: document.getElementById('bmName')?.value || state.scrapedBenchmark.name,
          followers: Number(document.getElementById('bmFollowers')?.value || 0),
        });
        toast(`已收录「${res.benchmark.name}」及 ${res.addedWorks} 篇作品`);
        state.scrapedBenchmark = null;
        render();
      } catch (err) { toast('收录失败：' + err.message); }
    });
  }
}

document.addEventListener('click', async (ev) => {
  const tabBtn = ev.target.closest('.tabs button');
  if (tabBtn) {
    document.querySelectorAll('.tabs button').forEach(b => b.classList.remove('active'));
    tabBtn.classList.add('active');
    state.tab = tabBtn.dataset.tab;
    render();
    return;
  }
  const actBtn = ev.target.closest('[data-act]');
  if (!actBtn) return;
  const act = actBtn.dataset.act;
  const id = actBtn.dataset.id;
  try {
    if (act === 'open-pub') {
      const url = PUBLISH_URLS[actBtn.dataset.plat] || PUBLISH_URLS.xhs;
      chrome.tabs.create({ url });
    } else if (act === 'fill') {
      const item = state.queue.find(q => q.id === id);
      if (!item) return;
      const res = await fillActiveTab(item);
      await api('/api/ext/queue/status', 'POST', { id, status: 'filled', target_url: res.url });
      toast(res.filled.length ? `已自动填入：${res.filled.join('、')}，请核对后发布` : '当前页未找到输入框，请先打开对应平台发布页');
      loadState();
    } else if (act === 'mark-pub') {
      const tab = await getActiveTab();
      await api('/api/ext/queue/status', 'POST', { id, status: 'published', target_url: tab?.url || '', archive_publication: true });
      toast('已标记发布并自动归档至 SoloPress 与腾讯记忆库');
      loadState();
    } else if (act === 'del') {
      await api('/api/ext/queue/status', 'POST', { id, status: 'delete' });
      loadState();
    }
  } catch (err) {
    toast(err.message || '操作失败');
  }
});

document.getElementById('refreshBtn').addEventListener('click', loadState);
loadState();
