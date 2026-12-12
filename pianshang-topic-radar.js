'use strict';

(function initSoloPressTopicRadar() {
  const tr = {
    loaded: false,
    configured: false,
    maskedKey: '',
    balance: null,
    activeJob: null,
    lastCollection: null,
    lastTopics: null,
    activeSrc: 'yt',
    distillBusy: false,
    pollTimer: null,
    form: {
      keywords: 'AI video, AI workflow',
      channel: '',
      subreddits: 'aivideo',
      range: '',
      deep: true,
      x_users: '',
      xhs_keywords: '',
      dy_keywords: '',
      user_note: '',
    },
  };

  try {
    const saved = JSON.parse(localStorage.getItem('sp_monid_form') || '{}');
    if (saved && typeof saved === 'object') Object.assign(tr.form, saved);
  } catch {}

  function saveFormLocal() {
    try { localStorage.setItem('sp_monid_form', JSON.stringify(tr.form)); } catch {}
  }

  function esc(s) {
    return typeof e === 'function'
      ? e(s)
      : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function fmtCompact(n) {
    const num = Number(n);
    if (!Number.isFinite(num) || num <= 0) return '—';
    if (num >= 1e8) return (num / 1e8).toFixed(1) + ' 亿';
    if (num >= 1e4) return (num / 1e4).toFixed(num >= 1e5 ? 0 : 1) + ' 万';
    return num.toLocaleString('zh-CN');
  }

  function fmtDur(sec) {
    const s = Number(sec);
    if (!Number.isFinite(s) || s <= 0) return '';
    const m = Math.floor(s / 60);
    const r = Math.round(s % 60);
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function splitList(str) {
    return String(str || '').split(/[,，、\n]+/).map(s => s.trim()).filter(Boolean);
  }

  function estimatePlan() {
    const kw = splitList(tr.form.keywords).slice(0, 4);
    const ch = String(tr.form.channel || '').trim();
    const rd = splitList(tr.form.subreddits).slice(0, 3);
    const xu = splitList(tr.form.x_users).slice(0, 4);
    const xhs = splitList(tr.form.xhs_keywords).slice(0, 3);
    const dy = splitList(tr.form.dy_keywords).slice(0, 3);
    const deepN = tr.form.deep ? ((kw.length ? 3 : 0) + (kw.length || ch ? 3 : 0)) : 0;
    const freeCalls = kw.length * 2 + (ch ? 1 : 0) + rd.length + deepN;
    const paidCalls = xu.length + xhs.length + dy.length;
    const maxCost = xu.length * 0.00025 + xhs.length * 0.012 + dy.length * 0.01;
    return { freeCalls, paidCalls, maxCost, runnable: (kw.length + (ch ? 1 : 0) + rd.length + paidCalls) > 0 };
  }

  async function monidApi(path, method = 'GET', body = null) {
    const opts = { method, credentials: 'same-origin', cache: 'no-store', headers: {} };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const resp = await fetch('/api/matrix/monid/' + path, opts);
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data) throw new Error(data?.error || `请求失败（HTTP ${resp.status}）`);
    return data;
  }

  function pickDefaultTab(data) {
    if (!data) return 'yt';
    const order = ['yt', 'tt', 'ch', 'cm', 'rd', 'x', 'xhs', 'dy'];
    if ((data[tr.activeSrc] || []).length > 0) return tr.activeSrc;
    return order.find(k => (data[k] || []).length > 0) || 'yt';
  }

  async function refreshStatus(silent = false) {
    try {
      const res = await monidApi('status');
      tr.loaded = true;
      tr.configured = Boolean(res.configured);
      tr.maskedKey = res.maskedKey || '';
      tr.activeJob = res.activeJob || null;
      tr.lastCollection = res.lastCollection || null;
      tr.lastTopics = res.lastTopics || null;
      const curData = currentCollectionData();
      if (curData) tr.activeSrc = pickDefaultTab(curData);

      if (tr.activeJob && tr.activeJob.status === 'running') {
        startPolling();
      } else {
        stopPolling();
      }
      if (!silent && typeof drawShell === 'function') drawShell();
    } catch {}
  }

  function startPolling() {
    if (tr.pollTimer) return;
    tr.pollTimer = setInterval(async () => {
      try {
        const res = await monidApi('status');
        tr.activeJob = res.activeJob || null;
        tr.lastCollection = res.lastCollection || tr.lastCollection;
        tr.lastTopics = res.lastTopics || tr.lastTopics;
        if (!tr.activeJob || tr.activeJob.status !== 'running') {
          stopPolling();
          const d = currentCollectionData();
          if (d) tr.activeSrc = pickDefaultTab(d);
          if (tr.activeJob?.status === 'completed' && typeof showToast === 'function') {
            showToast(`跨平台扒爆款完成：共搜集 ${tr.activeJob.totalItems || 0} 条，可一键出 10 个选题`);
          }
        }
        if (typeof drawShell === 'function') drawShell();
      } catch {
        stopPolling();
      }
    }, 1800);
  }

  function stopPolling() {
    if (tr.pollTimer) {
      clearInterval(tr.pollTimer);
      tr.pollTimer = null;
    }
  }

  function currentCollectionObj() {
    if (tr.activeJob && tr.activeJob.status === 'completed') return tr.activeJob;
    return tr.lastCollection || tr.activeJob || null;
  }

  function currentCollectionData() {
    const obj = currentCollectionObj();
    return obj && obj.data ? obj.data : null;
  }

  function openKeyConfigDialog() {
    if (typeof showDialog !== 'function') return;
    showDialog(
      '配置 Monid 免费数据接口 Key',
      '在 freeapi.so 或 app.monid.ai 免费注册获取 API Key。YouTube / TikTok / Reddit 每日 200 次免费（$0.00），X / 小红书 / 抖音按次计费（单次约 $0.01）。Key 仅保存在你本机数据库。',
      `<form data-tr-form="save-key" class="form">
        <label class="field">
          <span>Monid API Key（留空保存可清除）</span>
          <input name="api_key" type="password" placeholder="${tr.configured ? `已配置：${esc(tr.maskedKey)}（输入新 Key 替换）` : '粘贴你的 Monid API Key'}" autocomplete="off">
        </label>
        <div class="form-actions">
          <a class="button" href="https://freeapi.so" target="_blank" rel="noopener">打开 freeapi.so 领免费 Key</a>
          <button type="button" class="button" data-act="close">取消</button>
          <button type="submit" class="button primary">保存并验证</button>
        </div>
      </form>`
    );
  }

  function renderSettingsRow() {
    return `<div class="setv2-row-wrap">
      <div class="setv2-row">
        <div class="setv2-row-info">
          <div class="setv2-row-title">
            <strong>Monid 跨平台爆款接口（freeapi.so）</strong>
            <span class="${tr.configured ? 'mx-pill-ok' : 'tag'}">${tr.configured ? `✓ 已配置 ${esc(tr.maskedKey)}` : '免费额度可用'}</span>
          </div>
          <p class="setv2-row-desc">零本地爬虫部署：YouTube / TikTok / Reddit 免费扒视频、字幕与热评（200 次/天）；可选按次搜 X / 小红书 / 抖音。</p>
        </div>
        <div class="setv2-row-act">
          <button type="button" class="button ${tr.configured ? '' : 'primary'}" data-tr-act="open-key-dialog">${tr.configured ? '更换 Key' : '配置免费 Key'}</button>
        </div>
      </div>
    </div>`;
  }

  const SRC_META = [
    { key: 'yt', label: 'YouTube', metric: '播放', visual: true, grad: ['#1f2937', '#991b1b'] },
    { key: 'tt', label: 'TikTok', metric: '播放', visual: true, grad: ['#0f172a', '#0e7490'] },
    { key: 'ch', label: '对标频道', metric: '播放', visual: true, grad: ['#1e1b4b', '#3730a3'] },
    { key: 'cm', label: '热评痛点', metric: '赞', visual: false },
    { key: 'rd', label: 'Reddit', metric: '赞', visual: false },
    { key: 'x', label: 'X (Twitter)', metric: '浏览', visual: false },
    { key: 'xhs', label: '小红书', metric: '赞', visual: true, grad: ['#881337', '#be123c'] },
    { key: 'dy', label: '抖音', metric: '赞', visual: true, grad: ['#111827', '#9f1239'] },
  ];

  function renderCoverWall(data) {
    const presentTabs = SRC_META.filter(m => (data[m.key] || []).length > 0);
    if (!presentTabs.length) {
      return `<div class="mx-empty"><p>暂未抓到可展示的数据条目，请更换关键词重试。</p></div>`;
    }
    const curMeta = presentTabs.find(m => m.key === tr.activeSrc) || presentTabs[0];
    const items = data[curMeta.key] || [];

    const tabsHtml = `<div class="dv2-channel-pills" style="margin-bottom:14px">
      ${presentTabs.map(m => `<button type="button" class="dv2-pill ${m.key === curMeta.key ? 'active' : ''}" data-tr-act="switch-src" data-key="${m.key}">
        <span>${m.label}</span><span class="dv2-pill-num">${(data[m.key] || []).length}</span>
      </button>`).join('')}
    </div>`;

    let bodyHtml = '';
    if (curMeta.visual) {
      bodyHtml = `<div class="tr-cover-grid">
        ${items.slice(0, 24).map(it => {
          const metricVal = ['xhs', 'dy'].includes(curMeta.key) ? it.likes : (it.views || it.likes);
          const saveHot = (curMeta.key === 'xhs' || curMeta.key === 'dy') && (it.collects || 0) > (it.likes || 0) && (it.collects || 0) > 20;
          const durTxt = fmtDur(it.dur);
          const bgStyle = `background:linear-gradient(135deg,${curMeta.grad[0]},${curMeta.grad[1]})`;
          return `<a class="tr-cover-card" href="${esc(it.url || '#')}" target="_blank" rel="noopener">
            <div class="tr-cover-thumb" style="${bgStyle}">
              ${it.thumb ? `<img src="${esc(it.thumb)}" alt="" loading="lazy" onerror="this.style.display='none'">` : ''}
              <span class="tr-cover-badge">${fmtCompact(metricVal)} ${curMeta.metric}</span>
              ${durTxt ? `<span class="tr-cover-dur">${durTxt}</span>` : ''}
            </div>
            <div class="tr-cover-info">
              <strong title="${esc(it.title)}">${esc(it.title || '（无标题）')}</strong>
              <div class="tr-cover-sub">
                <span>${esc(it.ch || curMeta.label)}</span>
                ${it.date ? `<span>${esc(it.date)}</span>` : ''}
              </div>
              ${(curMeta.key === 'xhs' || curMeta.key === 'dy') ? `<div class="tr-chip-row">
                <span class="tr-mini-chip">赞 ${fmtCompact(it.likes)}</span>
                <span class="tr-mini-chip ${saveHot ? 'hot' : ''}">藏 ${fmtCompact(it.collects)}${saveHot ? ' · 藏>赞' : ''}</span>
                ${it.comments ? `<span class="tr-mini-chip">评 ${fmtCompact(it.comments)}</span>` : ''}
              </div>` : ''}
              ${it.open ? `<div class="tr-open-quote">「${esc(it.open.slice(0, 80))}」</div>` : ''}
            </div>
          </a>`;
        }).join('')}
      </div>`;
    } else {
      bodyHtml = `<div class="tr-text-list">
        ${items.slice(0, 24).map(it => `<article class="tr-text-row">
          <div class="tr-text-main">
            <p>${esc(it.title || '')}</p>
            <small>${curMeta.key === 'cm' ? `来自《${esc(it.from || '')}》` : curMeta.key === 'rd' ? `r/${esc(it.sub || '')} · ${it.comments || 0} 条讨论` : `${esc(it.ch || '')}${it.date ? ' · ' + esc(it.date) : ''}`}</small>
          </div>
          <div class="tr-text-right">
            <span class="tr-metric-pill">${fmtCompact(curMeta.key === 'x' ? (it.views || it.likes) : it.likes)} ${curMeta.metric}</span>
            ${it.url ? `<a class="mx2-text-btn" href="${esc(it.url)}" target="_blank" rel="noopener">原帖 ↗</a>` : ''}
          </div>
        </article>`).join('')}
      </div>`;
    }
    return tabsHtml + bodyHtml;
  }

  function renderTopicsCard() {
    const res = tr.lastTopics;
    if (!res || !Array.isArray(res.topics) || !res.topics.length) return '';
    return `<section class="dv2-card tr-topics-card">
      <div class="dv2-card-head">
        <div class="dv2-card-head-left">
          <h3>一键蒸馏 · ${res.topics.length} 个数据依据选题</h3>
          <span class="dv2-soft-badge">基于 ${res.totalSourceItems || 0} 条真实样本</span>
        </div>
        <div class="inline">
          <button type="button" class="dv2-btn-ghost sm" data-tr-act="copy-topics-md">复制 Markdown</button>
          <button type="button" class="dv2-btn-ghost sm" data-tr-act="distill-topics" ${tr.distillBusy ? 'disabled' : ''}>${tr.distillBusy ? '重新蒸馏中…' : '换一批选题'}</button>
        </div>
      </div>
      <div class="tr-topic-grid">
        ${res.topics.map((t, i) => `<article class="tr-topic-item">
          <div class="tr-topic-head">
            <span class="tr-topic-no">${String(i + 1).padStart(2, '0')}</span>
            <span class="tr-fmt-pill ${t.format === '图文' ? 'img' : t.format === '长文' ? 'long' : 'vid'}">${esc(t.format || '短视频')}</span>
            <button type="button" class="tr-write-btn" data-tr-act="send-topic-to-studio" data-key="${i}">送进创作台 →</button>
          </div>
          <h4>${esc(t.title)}</h4>
          ${t.hook ? `<div class="tr-topic-hook"><b>开头钩子：</b>${esc(t.hook)}</div>` : ''}
          ${t.evidence ? `<div class="tr-topic-ev"><b>数据依据：</b>${esc(t.evidence)}</div>` : ''}
          ${t.angle ? `<details class="mx2-fold"><summary>展开 3 步内容骨架</summary><div class="tr-topic-angle">${esc(t.angle)}</div></details>` : ''}
        </article>`).join('')}
      </div>
    </section>`;
  }

  function renderView() {
    if (!tr.loaded) refreshStatus(false);
    const plan = estimatePlan();
    const running = tr.activeJob && tr.activeJob.status === 'running';
    const colObj = currentCollectionObj();
    const data = currentCollectionData();
    const totalItems = data ? Object.values(data).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0) : 0;
    const costDisplay = colObj ? `$${Number(colObj.totalCostUsd || 0).toFixed(4)}` : `$${plan.maxCost.toFixed(4)}`;

    const keyBar = tr.configured
      ? `<div class="tr-key-status">
          <span class="dv2-online-pill on"><span class="dv2-dot"></span>Monid 已连接 · ${esc(tr.maskedKey)}</span>
          ${tr.balance !== null && tr.balance !== undefined ? `<span class="dv2-soft-badge">余额 $${esc(tr.balance)}</span>` : ''}
          <button type="button" class="mx2-text-btn" data-tr-act="check-balance">查余额</button>
          <button type="button" class="mx2-text-btn" data-tr-act="open-key-dialog">更换 Key</button>
        </div>`
      : `<div class="tr-key-setup">
          <div>
            <strong>先配置免费 Monid Key（YouTube / TikTok / Reddit 每日 200 次 $0.00）</strong>
            <small>免费注册 <a href="https://freeapi.so" target="_blank" rel="noopener">freeapi.so</a> 粘贴 Key 即可免爬虫直连跨平台数据。</small>
          </div>
          <button type="button" class="dv2-btn-dark sm" data-tr-act="open-key-dialog">填入 API Key</button>
        </div>`;

    const progressHtml = running ? `<div class="tr-progress-card">
      <div class="tr-progress-head">
        <strong>正在跨平台扒取爆款与字幕热评…（${tr.activeJob.done || 0} / ${tr.activeJob.total || 1}）</strong>
        <span>实时花费 $${Number(tr.activeJob.totalCostUsd || 0).toFixed(5)}</span>
      </div>
      <div class="tr-progress-track"><span style="width:${Math.min(100, Math.round(((tr.activeJob.done || 0) / Math.max(1, tr.activeJob.total || 1)) * 100))}%"></span></div>
      <div class="tr-log-mini">${(tr.activeJob.logs || []).slice(-5).map(l => `<div><span>${l.ok ? '✓' : '✗'} ${esc(l.label)}</span><small>${l.ok ? '$' + Number(l.cost || 0).toFixed(4) : esc(l.error)}</small></div>`).join('')}</div>
    </div>` : '';

    const searchCard = `<section class="dv2-card tr-search-card">
      ${keyBar}
      <div class="tr-form-grid">
        <label class="tr-field">
          <span>赛道关键词（免费搜 YouTube & TikTok，英文效果更佳）</span>
          <input data-tr-input="keywords" value="${esc(tr.form.keywords)}" placeholder="例如：AI video, solo creator, productivity">
        </label>
        <label class="tr-field">
          <span>对标 YouTube 频道（选填，免费）</span>
          <input data-tr-input="channel" value="${esc(tr.form.channel)}" placeholder="例如：@TheoreticallyMedia">
        </label>
        <label class="tr-field">
          <span>Reddit 社区板块（选填，免费）</span>
          <input data-tr-input="subreddits" value="${esc(tr.form.subreddits)}" placeholder="例如：aivideo, SideProject">
        </label>
      </div>

      <details class="tr-paid-fold">
        <summary>加选付费平台（X · 小红书 · 抖音，单次约 $0.0003–$0.012，默认不调用）</summary>
        <div class="tr-form-grid" style="margin-top:10px">
          <label class="tr-field">
            <span>X (Twitter) 对标账号（约 $0.00025/个）</span>
            <input data-tr-input="x_users" value="${esc(tr.form.x_users)}" placeholder="例如：levelsio, sama">
          </label>
          <label class="tr-field">
            <span>小红书关键词（约 $0.012/词）</span>
            <input data-tr-input="xhs_keywords" value="${esc(tr.form.xhs_keywords)}" placeholder="例如：AI视频教程, 职场复盘">
          </label>
          <label class="tr-field">
            <span>抖音关键词（约 $0.01/词）</span>
            <input data-tr-input="dy_keywords" value="${esc(tr.form.dy_keywords)}" placeholder="例如：AI视频教程, 独立开发">
          </label>
        </div>
      </details>

      <div class="tr-action-bar">
        <label class="tr-deep-check">
          <input type="checkbox" data-tr-check="deep" ${tr.form.deep ? 'checked' : ''}>
          <span>同时深挖前 3 条 TikTok 开头字幕 & YouTube 高赞热评（免费）</span>
        </label>
        <div class="tr-action-right">
          <span class="tr-cost-pill" id="tr-cost-pill">免费 <b>${plan.freeCalls}</b> 次 · 付费 <b>${plan.paidCalls}</b> 次 · 预计 <b>$${plan.maxCost.toFixed(4)}</b></span>
          <button type="button" class="dv2-btn-dark" data-tr-act="start-collect" ${running || !plan.runnable ? 'disabled' : ''}>${running ? '搜集中…' : '开始扒爆款'}</button>
          <button type="button" class="dv2-btn-soft" data-tr-act="distill-topics" ${tr.distillBusy || running || totalItems === 0 ? 'disabled' : ''}>${tr.distillBusy ? '正在蒸馏…' : '一键出 10 个选题'}</button>
        </div>
      </div>
      ${progressHtml}
    </section>`;

    const coverSection = data && totalItems > 0 ? `<section class="dv2-card">
      <div class="dv2-card-head">
        <div class="dv2-card-head-left">
          <h3>跨平台封面墙与热评痛点</h3>
          <span class="dv2-soft-badge">共 ${totalItems} 条 · 实际花费 ${costDisplay}</span>
        </div>
        ${colObj?.logs?.length ? `<details class="mx2-more-menu">
          <summary class="dv2-btn-ghost sm">调用账单（${colObj.logs.length}）</summary>
          <div class="mx2-more-popover" style="min-width:280px;max-height:260px;overflow:auto">
            ${colObj.logs.map(l => `<div style="display:flex;justify-content:space-between;gap:8px;padding:5px 8px;font-size:12px">
              <span>${l.ok ? '✓' : '✗'} ${esc(l.label)}</span>
              <span style="color:${l.ok ? '#059669' : '#dc2626'}">${l.ok ? '$' + Number(l.cost || 0).toFixed(4) : esc(l.error)}</span>
            </div>`).join('')}
          </div>
        </details>` : ''}
      </div>
      ${renderCoverWall(data)}
    </section>` : '';

    return `<div class="dv2-shell">${searchCard}${renderTopicsCard()}${coverSection}</div>`;
  }

  document.addEventListener('input', (ev) => {
    const inp = ev.target.closest('[data-tr-input]');
    if (!inp) return;
    const k = inp.getAttribute('data-tr-input');
    tr.form[k] = inp.value;
    saveFormLocal();
    const pill = document.getElementById('tr-cost-pill');
    if (pill) {
      const plan = estimatePlan();
      pill.innerHTML = `免费 <b>${plan.freeCalls}</b> 次 · 付费 <b>${plan.paidCalls}</b> 次 · 预计 <b>$${plan.maxCost.toFixed(4)}</b>`;
    }
  });

  document.addEventListener('change', (ev) => {
    const chk = ev.target.closest('[data-tr-check]');
    if (!chk) return;
    tr.form[chk.getAttribute('data-tr-check')] = chk.checked;
    saveFormLocal();
    const pill = document.getElementById('tr-cost-pill');
    if (pill) {
      const plan = estimatePlan();
      pill.innerHTML = `免费 <b>${plan.freeCalls}</b> 次 · 付费 <b>${plan.paidCalls}</b> 次 · 预计 <b>$${plan.maxCost.toFixed(4)}</b>`;
    }
  });

  document.addEventListener('submit', (ev) => {
    const form = ev.target.closest('form[data-tr-form]');
    if (!form) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const kind = form.getAttribute('data-tr-form');
    if (kind === 'save-key') {
      const apiKey = String(new FormData(form).get('api_key') || '').trim();
      (async () => {
        try {
          const res = await monidApi('config', 'POST', { api_key: apiKey });
          tr.configured = Boolean(res.configured);
          tr.maskedKey = res.maskedKey || '';
          tr.balance = res.balance ?? null;
          if (typeof dlg !== 'undefined' && dlg?.close) dlg.close();
          if (typeof showToast === 'function') {
            showToast(res.warning ? `Key 已保存，但校验提示：${res.warning}` : (tr.configured ? `Monid Key 已保存并连通${tr.balance != null ? `（余额 $${tr.balance}）` : ''}` : '已清除 Monid Key'));
          }
          if (typeof drawShell === 'function') drawShell();
        } catch (err) {
          if (typeof showToast === 'function') showToast(err.message || '保存失败');
        }
      })();
    }
  }, true);

  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-tr-act]');
    if (!btn) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const act = btn.getAttribute('data-tr-act');
    const key = btn.getAttribute('data-key') || '';
    (async () => {
      try {
        if (act === 'open-key-dialog') {
          openKeyConfigDialog();
        } else if (act === 'check-balance') {
          const res = await monidApi('balance', 'POST', {});
          tr.balance = res.balance;
          if (typeof showToast === 'function') showToast(`Monid 当前余额：$${res.balance ?? '0.00'}`);
          if (typeof drawShell === 'function') drawShell();
        } else if (act === 'switch-src') {
          tr.activeSrc = key;
          if (typeof drawShell === 'function') drawShell();
        } else if (act === 'start-collect') {
          if (!tr.configured) {
            openKeyConfigDialog();
            return;
          }
          const plan = estimatePlan();
          if (plan.paidCalls > 0) {
            if (!confirm(`本次将调用 ${plan.freeCalls} 次免费接口 + ${plan.paidCalls} 次付费接口（最多约 $${plan.maxCost.toFixed(4)}），确认开始？`)) return;
          }
          const res = await monidApi('collect', 'POST', { ...tr.form });
          tr.activeJob = res.job;
          startPolling();
          if (typeof showToast === 'function') showToast('已启动跨平台爆款搜集…');
          if (typeof drawShell === 'function') drawShell();
        } else if (act === 'distill-topics') {
          tr.distillBusy = true;
          if (typeof drawShell === 'function') drawShell();
          try {
            const draft = window.__mxBridge?.getDraft ? window.__mxBridge.getDraft() : {};
            const res = await monidApi('distill', 'POST', {
              account_id: draft?.acc?.id || '',
              user_note: tr.form.user_note || '',
            });
            tr.lastTopics = res;
            if (typeof showToast === 'function') showToast(`已蒸馏出 ${res.topics?.length || 0} 个带数据依据的选题`);
          } finally {
            tr.distillBusy = false;
            if (typeof drawShell === 'function') drawShell();
          }
        } else if (act === 'copy-topics-md') {
          const list = tr.lastTopics?.topics || [];
          const md = list.map((t, i) => `### ${String(i + 1).padStart(2, '0')}. [${t.format}] ${t.title}\n- **开头钩子**：${t.hook}\n- **数据依据**：${t.evidence}\n- **内容骨架**：\n${t.angle}`).join('\n\n');
          await navigator.clipboard.writeText(md);
          if (typeof showToast === 'function') showToast('已复制 10 个选题 Markdown 到剪贴板');
        } else if (act === 'send-topic-to-studio') {
          const idx = Number(key);
          const t = tr.lastTopics?.topics?.[idx];
          if (!t) return;
          const bodyText = `${t.hook ? t.hook + '\n\n' : ''}${t.angle || ''}\n\n---\n数据依据：${t.evidence || ''}`.trim();
          if (typeof projects !== 'undefined' && Array.isArray(projects)) {
            const newId = Date.now();
            const isPost = t.format === '图文';
            const proj = {
              id: newId,
              creationKey: 'monid-' + newId,
              title: t.title,
              type: isPost ? '图文' : '视频',
              status: 'draft',
              post: isPost ? bodyText : '',
              script: !isPost ? bodyText : '',
              article: t.format === '长文' ? bodyText : '',
              updated: '刚刚',
            };
            projects.unshift(proj);
            if (typeof state !== 'undefined') {
              state.selected = proj.id;
              state.studioTab = isPost ? 'post' : (t.format === '长文' ? 'article' : 'script');
              state.route = 'studio';
            }
            if (typeof drawShell === 'function') drawShell();
            if (typeof showToast === 'function') showToast(`已将「${t.title.slice(0, 16)}」送进创作台开写`);
          }
        }
      } catch (err) {
        if (typeof showToast === 'function') showToast(err.message || '操作失败');
      }
    })();
  }, true);

  window.__mxMonid = {
    renderView,
    renderSettingsRow,
    refreshStatus,
    openKeyConfigDialog,
  };

  setTimeout(() => refreshStatus(true), 600);
})();
