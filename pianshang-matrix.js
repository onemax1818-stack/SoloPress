'use strict';

(function initPianshangMatrix() {
  const mx = {
    loaded: false,
    loading: false,
    learningBusy: false,
    overview: null,
    selectedAccount: 'douyin-main',
    subTab: 'skills', // 'skills' | 'publications'
    publications: [],
    pubStats: null,
    memoryData: null,
    lastLearnResult: null,
    settingsLoaded: false,
    accountSkillCounts: {},
    previewPlatform: 'xhs', // 'xhs' | 'dy' | 'wx'
    previewDark: null, // null = auto by platform, true/false = manual override
    cover169: '',
    cover34: '',
    benchmarks: [],
    selectedBenchmarkId: '',
    selectedBenchmarkDetail: null,
    bmFilter: 'all',
    bmMainMode: 'radar', // 'radar' | 'creators'
    bmSubTab: 'works', // 'works' | 'report'
    settingsTab: 'ai', // 'ai' | 'platforms' | 'crawler' | 'data'
    bmBreakdownBusy: false,
    dashScope: 'all', // 'all' or specific account_id
    dashSubView: 'overview', // 'overview' | 'works'
    dashMetric: 'views', // 'views' | 'exposure' | 'ctr' | 'likes' | 'comments' | 'saves' | 'deep_rate' | 'retention_5s_rate' | 'bounce_2s_rate'
    dashRange: 7, // 7 | 14 | 999
    dashSort: 'published_at', // 'published_at' | 'views' | 'exposure' | 'ctr' | 'saves' | 'deep_rate'
    dashAccountPubs: [],
    loginGuideTimer: null,
    reviewBusy: false,
    reviewBusyTarget: '',
    activeReview: null,
    crawlerStatus: null,
    crawlerPollTimer: null,
    crawlerPanelOpen: false,
    crawlerPrefill: null,
    crawlerStarting: false,
  };

  const QUOTES = [
    '把重复动作交给工具，把判断力留给内容本身。',
    '别急着和别人比速度，每期只验证一个有效变量。',
    '低粉高赞的爆款，往往赢在前三秒和评论区真痛点。',
  ];

  const PLATFORM_CATALOG = [
    // Domestic platforms
    { key: 'dy', region: 'domestic', name: '抖音', formats: '短视频 / 口播', defaultName: '抖音账号', positioning: '重前 3 秒留存、节奏紧凑与口播情绪钩子。', persona: '开头 3 秒直接抛结论或冲突；句式短、口语化；结尾给具体评论互动问题。' },
    { key: 'xhs', region: 'domestic', name: '小红书', formats: '图文笔记 / 3:4 套图', defaultName: '小红书账号', positioning: '高点击封面 + 实用干货清单与强收藏价值。', persona: '标题清晰给出收益；首图信息一眼看懂；正文分段清爽带自然话题标签。' },
    { key: 'wx', region: 'domestic', name: '视频号', formats: '中短视频 / 社交转发', defaultName: '视频号账号', positioning: '面向微信熟人社交转发与中短视频深度表达。', persona: '标题克制可信，提供社交货币与实用价值，利于私域和朋友圈转发。' },
    { key: 'bili', region: 'domestic', name: 'B 站', formats: '中长视频 / 深度讲解', defaultName: 'B 站账号', positioning: '高信息密度讲解、实测复盘或教程类长内容。', persona: '结构清晰、干货扎实，善用章节目录与三连互动提醒。' },
    { key: 'ks', region: 'domestic', name: '快手', formats: '短视频 / 真实记录', defaultName: '快手账号', positioning: '强真实感、接地气的口播与实战经验分享。', persona: '直白好懂、节奏明快，减少抽象术语，强调信任和老铁互动。' },
    { key: 'mp', region: 'domestic', name: '公众号', formats: '深度长文 / 专栏', defaultName: '公众号', positioning: '系统化长文沉淀与个人品牌深度阅读。', persona: '逻辑严密、观点鲜明，配清晰小标题与可复用的结论清单。' },
    { key: 'zhihu', region: 'domestic', name: '知乎', formats: '专业回答 / 长图文', defaultName: '知乎账号', positioning: '针对具体痛点问题的结构化深度解答。', persona: '先给结论再给论据和案例，客观克制、数据支撑充分。' },
    { key: 'toutiao', region: 'domestic', name: '今日头条', formats: '微头条 / 图文资讯', defaultName: '头条号', positioning: '泛大众话题评论与热点解读。', persona: '开篇切入核心观点，段落短、可读性强。' },
    // Overseas platforms
    { key: 'youtube', region: 'overseas', name: 'YouTube', formats: 'Long-form / Shorts', defaultName: 'YouTube Channel', positioning: 'High-retention long-form explainers or punchy vertical Shorts with strong thumbnail/title synergy.', persona: 'Hook within first 5 seconds; clear chapter pacing; strong curiosity-gap thumbnail + SEO title (≤100 chars).' },
    { key: 'tiktok', region: 'overseas', name: 'TikTok', formats: 'Short Video / POV', defaultName: 'TikTok Account', positioning: 'Fast-paced global short video focused on 3-second hook and completion rate.', persona: 'Start mid-action or with a bold claim; tight spoken cadence; concise caption + 3–5 targeted hashtags.' },
    { key: 'x', region: 'overseas', name: 'X (Twitter)', formats: 'Posts / Threads', defaultName: 'X Account', positioning: 'Sharp builder-in-public insights, concise takes, and high-bookmark threads.', persona: 'Lead with a clear hook under 280 chars; zero fluff; one idea per line; end threads with a clean takeaway.' },
    { key: 'instagram', region: 'overseas', name: 'Instagram', formats: 'Reels / Carousels', defaultName: 'Instagram Account', positioning: 'Visual-first carousels and Reels optimized for saves and shares.', persona: 'Strong slide-1 visual hook; scannable caption with value bullets; crisp aesthetic consistency.' },
    { key: 'threads', region: 'overseas', name: 'Threads', formats: 'Short Posts / Replies', defaultName: 'Threads Account', positioning: 'Conversational, opinionated short updates that spark genuine replies.', persona: 'Human, candid tone; concise under 500 chars; invite discussion rather than broadcasting.' },
    { key: 'linkedin', region: 'overseas', name: 'LinkedIn', formats: 'Thought Leadership / Carousels', defaultName: 'LinkedIn Profile', positioning: 'Credible professional insights, case studies, and frameworks for peers & clients.', persona: 'Strong 2-line opening above "see more"; real lessons and numbers; zero cringe corporate buzzwords.' },
  ];
  const OVERSEAS_KEYS = new Set(PLATFORM_CATALOG.filter(p => p.region === 'overseas').map(p => p.key));

  async function mxApi(path, method = 'GET', body = null) {
    const opts = { method, credentials: 'same-origin', cache: 'no-store', headers: {} };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const resp = await fetch('/api/matrix/' + path, opts);
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data) throw new Error(data?.error || `请求失败（HTTP ${resp.status}）`);
    return data;
  }

  function mapLegacyAccountId(id) {
    if (accounts.some(a => a.id === id)) return id;
    const legacy = {
      a1: 'xhs-1', a2: 'xhs-2', a3: 'douyin-main',
      a4: 'wx-channels', a5: 'wx-channels', a6: 'douyin-main',
    };
    const mapped = legacy[id];
    if (mapped && accounts.some(a => a.id === mapped)) return mapped;
    return accounts[0]?.id || id;
  }

  function syncAccountsIntoWorkspace(serverAccounts) {
    if (!Array.isArray(serverAccounts) || !serverAccounts.length) return;
    accounts.length = 0;
    for (const acc of serverAccounts) {
      accounts.push({
        id: acc.id,
        platform: acc.platform,
        name: acc.name,
        alias: acc.alias || (acc.status === 'planned' ? '规划中' : '主号'),
        handle: acc.handle || '',
        positioning: acc.positioning || '',
        persona_rules: acc.persona_rules || '',
        formats: acc.formats || '',
        status: acc.status || 'active',
        browser_profile: acc.browser_profile || acc.id,
        followers_count: acc.followers_count || 0,
        avatar_url: acc.avatar_url || '',
        last_synced_at: acc.last_synced_at || 0,
        overview: acc.overview || {},
        publicationCount: acc.publicationCount || 0,
        pendingProposals: acc.pendingProposals || 0,
        online: acc.status !== 'planned',
        isRealMatrix: true,
      });
      if (Object.hasOwn(platforms, acc.platform)) {
        activePlatforms.add(acc.platform);
        removedPlatforms.delete(acc.platform);
      }
    }
    if (Array.isArray(publications)) {
      for (const pub of publications) {
        if (pub && pub.aid) pub.aid = mapLegacyAccountId(pub.aid);
      }
    }
    if (typeof reviewDemo === 'object' && reviewDemo && reviewDemo.accountId) {
      reviewDemo.accountId = mapLegacyAccountId(reviewDemo.accountId);
    }
    if (memory && Array.isArray(memory.items)) {
      for (const item of memory.items) {
        if (item && item.aid && !accounts.some(a => a.id === item.aid)) {
          item.aid = mapLegacyAccountId(item.aid);
        }
      }
    }
    if (!accounts.some(a => a.id === mx.selectedAccount)) {
      mx.selectedAccount = accounts[0].id;
    }
  }

  window.showWorkspaceError = function patchedShowWorkspaceError(error) {
    console.error(error);
    const msg = (error && error.message) ? String(error.message) : '';
    showToast(msg ? `操作未完成：${msg.slice(0, 80)}` : '操作未完成，请重试');
  };

  async function loadAccountDetail(accountId) {
    if (!accountId) return;
    const [pubRes, memRes] = await Promise.all([
      mxApi('publications?account_id=' + encodeURIComponent(accountId)).catch(() => ({ publications: [], stats: null })),
      mxApi('memory?account_id=' + encodeURIComponent(accountId)).catch(() => null),
    ]);
    mx.publications = pubRes.publications || [];
    mx.pubStats = pubRes.stats || null;
    mx.memoryData = memRes;
    if (memRes && Array.isArray(memRes.skills)) {
      mx.accountSkillCounts[accountId] = memRes.skills.length;
    }
  }

  async function loadBenchmarkDetail(bid) {
    if (!bid) { mx.selectedBenchmarkDetail = null; return; }
    try {
      const res = await mxApi('benchmarks?id=' + encodeURIComponent(bid));
      mx.selectedBenchmarkDetail = res.benchmark || null;
    } catch {
      mx.selectedBenchmarkDetail = null;
    }
  }

  function syncCrawlerPolling() {
    const running = Number(mx.crawlerStatus?.runningCount || 0) > 0;
    if (running && !mx.crawlerPollTimer) {
      mx.crawlerPollTimer = setInterval(async () => {
        try {
          const prevRunningIds = new Set(
            (mx.crawlerStatus?.jobs || []).filter(j => j.status === 'running' || j.status === 'queued').map(j => j.id)
          );
          const st = await mxApi('crawler/status');
          mx.crawlerStatus = st;
          const finishedJob = (st.jobs || []).find(j => prevRunningIds.has(j.id) && j.status !== 'running' && j.status !== 'queued');
          if (finishedJob) {
            const bmRes = await mxApi('benchmarks').catch(() => ({ benchmarks: mx.benchmarks }));
            mx.benchmarks = bmRes.benchmarks || [];
            const firstNewBm = finishedJob.importSummary?.benchmarkIds?.[0];
            if (firstNewBm) {
              mx.selectedBenchmarkId = firstNewBm;
              await loadBenchmarkDetail(firstNewBm);
            } else if (mx.selectedBenchmarkId) {
              await loadBenchmarkDetail(mx.selectedBenchmarkId);
            }
            if (finishedJob.status === 'succeeded') {
              const imp = finishedJob.importSummary;
              showToast(imp
                ? `采集完成：自动入库 ${imp.importedWorks} 篇作品、${imp.matchedComments} 条评论`
                : `采集任务 ${finishedJob.id} 已完成`);
            } else if (finishedJob.status === 'failed') {
              showToast(`采集结束（异常）：${(finishedJob.error || '请查看日志').slice(0, 60)}`);
            }
          }
          if (Number(st.runningCount || 0) === 0 && mx.crawlerPollTimer) {
            clearInterval(mx.crawlerPollTimer);
            mx.crawlerPollTimer = null;
          }
          if (state.view === 'benchmark' || state.view === 'settings') drawShell();
        } catch {
          // ignore transient poll errors
        }
      }, 2500);
    } else if (!running && mx.crawlerPollTimer) {
      clearInterval(mx.crawlerPollTimer);
      mx.crawlerPollTimer = null;
    }
  }

  async function refreshMatrix(keepRoute = true) {
    mx.loading = true;
    try {
      const [ov, bmRes] = await Promise.all([
        mxApi('overview'),
        mxApi('benchmarks').catch(() => ({ benchmarks: [] })),
      ]);
      mx.overview = ov;
      mx.crawlerStatus = ov.crawlerStatus || mx.crawlerStatus;
      mx.benchmarks = bmRes.benchmarks || [];
      if (!mx.selectedBenchmarkId && mx.benchmarks.length) {
        mx.selectedBenchmarkId = mx.benchmarks[0].id;
      }
      mx.loaded = true;
      syncAccountsIntoWorkspace(ov.accounts || []);
      syncCrawlerPolling();
      await Promise.all([
        loadAccountDetail(mx.selectedAccount),
        mx.dashScope && mx.dashScope !== 'all' ? loadDashAccountPubs(mx.dashScope) : Promise.resolve(),
        mx.selectedBenchmarkId ? loadBenchmarkDetail(mx.selectedBenchmarkId) : Promise.resolve(),
      ]);
      if (keepRoute) drawShell();
    } catch (err) {
      mx.loaded = true;
      console.warn('Matrix load error:', err);
    } finally {
      mx.loading = false;
    mx.syncingAccountId = '';
    }
  }

  async function hydratePersistedSettings() {
    if (mx.settingsLoaded) return;
    mx.settingsLoaded = true;
    try {
      const res = await mxApi('settings');
      const saved = res.model_services || {};
      for (const key of ['text', 'image', 'video']) {
        if (saved[key] && modelServices[key]) {
          Object.assign(modelServices[key], {
            url: saved[key].url || '',
            model: saved[key].model || '',
            apiKey: saved[key].apiKey || '',
            models: Array.isArray(saved[key].models) ? saved[key].models : [],
          });
        }
      }
      if (res.codex_model && !codexWritingModel) {
        codexWritingModel = res.codex_model;
        try { localStorage.setItem(codexModelKey, res.codex_model); } catch {}
      }
      if (res.notify_webhooks && Object.keys(res.notify_webhooks).length) {
        Object.assign(state.channels, res.notify_webhooks);
      }
      drawShell();
    } catch {}
  }

  function persistModelServicesToServer() {
    const payload = {};
    for (const key of ['text', 'image', 'video']) {
      payload[key] = {
        url: modelServices[key].url || '',
        model: modelServices[key].model || '',
        apiKey: modelServices[key].apiKey || '',
        models: modelServices[key].models || [],
      };
    }
    mxApi('settings/save', 'POST', {
      model_services: payload,
      codex_model: codexWritingModel || '',
      notify_webhooks: state.channels || {},
    }).catch(() => {});
  }

  // =========================================================================
  // 1. SIMPLIFIED 5-ITEM SIDEBAR NAVIGATION
  // =========================================================================
  const primaryNav = [
    ['主流程', [
      ['home', 'dashboard', '数据展板'],
      ['studio', 'edit', '内容创作'],
      ['matrix', 'wand', '账号与学习'],
      ['benchmark', 'telescope', '对标追踪'],
      ['topics', 'lightbulb', '选题灵感'],
      ['settings', 'settings', '设置'],
    ]],
  ];
  const secondaryNavItems = [
    ['publish', 'send', '发布中心'],
    ['skills', 'extensions', '内置技能库 (48)'],
    ['accounts', 'account', '登录管理'],
    ['library', 'book', '历史记录库'],
    ['reviews', 'checklist', '旧版复盘页'],
  ];

  navigation.length = 0;
  for (const grp of primaryNav) navigation.push(grp);

  pages.home = { i: 'dashboard', label: '数据展板' };
  pages.studio = { i: 'edit', label: '内容创作' };
  pages.matrix = { i: 'wand', label: '账号与学习' };
  pages.benchmark = { i: 'telescope', label: '对标追踪' };
  pages.topics = { i: 'lightbulb', label: '选题灵感' };
  pages.settings = { i: 'settings', label: '设置' };

  // =========================================================================
  // 2. HELPERS & SVG CHART RENDERERS
  // =========================================================================
  function fmtNum(v) {
    if (typeof v !== 'number') return '—';
    if (v >= 10000) return (v / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    return reviewNumber.format(v);
  }
  function statusBadge(status) {
    if (status === 'planned') return tag('规划中', 'purple');
    if (status === 'paused') return tag('已暂停', '');
    return tag('运营中', 'green');
  }
  function tierBadge(tier, rel) {
    const suffix = typeof rel === 'number' ? ` ${rel.toFixed(2)}x` : '';
    if (tier === 'top') return `<span class="tag mx-tier-top">标杆${suffix}</span>`;
    if (tier === 'low') return `<span class="tag mx-tier-low">偏弱${suffix}</span>`;
    if (tier === 'mid') return `<span class="tag mx-tier-mid">正常${suffix}</span>`;
    return tag('待补数据');
  }
  function currentAccountObj() {
    return accounts.find(a => a.id === mx.selectedAccount) || accounts[0];
  }
  function miniPlatformLogo(platformKey) {
    const p = platforms[platformKey];
    return p?.logo ? `<img class="mx-avatar sm" src="${p.logo}" alt="${e(p.name)}">` : '';
  }

  function dateBanner(title, subtitle, rightHtml = '') {
    const now = new Date();
    const month = (now.getMonth() + 1) + '月';
    const day = now.getDate();
    const wk = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
    return `<section class="mx-page-banner">
      <div class="mx-banner-left">
        <div class="mx-date-tile" title="${month}${day}日 ${wk}"><span>${month} ${wk}</span><strong>${day}</strong></div>
        <div class="mx-banner-title"><h1>${e(title)}</h1><p>${e(subtitle)}</p></div>
      </div>
      ${rightHtml}
    </section>`;
  }

  function renderSparklineSvg(values, color = '#d95d39') {
    const pts = (values || []).filter(v => typeof v === 'number');
    if (pts.length < 2) return '';
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    const span = max - min || 1;
    const coords = pts.map((v, idx) => {
      const x = 3 + (idx / (pts.length - 1)) * 78;
      const y = 26 - ((v - min) / span) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return `<svg class="mx-sparkline" viewBox="0 0 84 30">
      <polyline fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(' ')}"/>
    </svg>`;
  }

  function fmtRelativeTime(epochSec) {
    if (!epochSec) return '尚未同步';
    const diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(epochSec));
    if (diff < 60) return '刚刚同步';
    if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前同步`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前同步`;
    return `${Math.floor(diff / 86400)} 天前同步`;
  }

  function renderAvatar(acc, sm = false) {
    if (acc?.avatar_url) {
      return `<img class="mx-avatar ${sm ? 'sm' : ''}" src="${e(acc.avatar_url)}" alt="${e(acc.name)}" referrerpolicy="no-referrer">`;
    }
    return sm ? miniPlatformLogo(acc?.platform) : platformIcon(acc?.platform);
  }

  function renderDeltaPill(deltaStr) {
    if (deltaStr === null || deltaStr === undefined) return '';
    const s = String(deltaStr).trim();
    if (!s || s === '-' || s === '--') return '';
    const signedMatch = s.match(/([+-])\s*(\d+(?:\.\d+)?)/);
    const allNums = s.match(/-?\d+(?:\.\d+)?/g);
    const numVal = signedMatch
      ? Number((signedMatch[1] === '-' ? '-' : '') + signedMatch[2])
      : (allNums ? Number(allNums[allNums.length - 1]) : null);
    if (numVal === 0) return `<span class="mx-delta-flat">${e(s)}</span>`;
    if ((numVal !== null && numVal < 0) || s.startsWith('-')) {
      return `<span class="mx-delta-down">${e(s)}</span>`;
    }
    return `<span class="mx-delta-up">${e(s)}</span>`;
  }

  function decisionBadge(decision) {
    const d = String(decision || '').trim();
    if (!d) return '';
    let cls = '';
    if (d === '加码') cls = 'd-add';
    else if (d === '改包装' || d === '改主页或系列' || d === '平台再适配') cls = 'd-pack';
    else if (d === '停止') cls = 'd-stop';
    else if (d === '样本不足') cls = 'd-warn';
    return `<span class="mx-decision-badge ${cls}">${e(d)}</span>`;
  }

  function renderMarkdownReport(mdText) {
    const raw = String(mdText || '').trim();
    if (!raw) return '<p class="mx-subtle">暂无报告内容</p>';
    const fmtInline = (s) => e(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    const lines = raw.split(/\r?\n/);
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i].trim();
      if (!line || line === '---') { i++; continue; }
      // Markdown table block
      if (line.startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|?$/.test(lines[i + 1].trim())) {
        const parseCells = (row) => row.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
        const headers = parseCells(line);
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          bodyRows.push(parseCells(lines[i].trim()));
          i++;
        }
        out.push(`<table><thead><tr>${headers.map(h => `<th>${fmtInline(h)}</th>`).join('')}</tr></thead><tbody>${
          bodyRows.map(r => `<tr>${headers.map((_, idx) => `<td>${fmtInline(r[idx] || '')}</td>`).join('')}</tr>`).join('')
        }</tbody></table>`);
        continue;
      }
      const h2 = line.match(/^#{1,2}\s+(.+)$/);
      if (h2) { out.push(`<h2>${fmtInline(h2[1])}</h2>`); i++; continue; }
      const h3 = line.match(/^#{3,4}\s+(.+)$/);
      if (h3) { out.push(`<h3>${fmtInline(h3[1])}</h3>`); i++; continue; }
      if (/^[-*•]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
          i++;
        }
        out.push(`<ul>${items.map(it => `<li>${fmtInline(it)}</li>`).join('')}</ul>`);
        continue;
      }
      if (/^\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
          i++;
        }
        out.push(`<ol>${items.map(it => `<li>${fmtInline(it)}</li>`).join('')}</ol>`);
        continue;
      }
      out.push(`<p>${fmtInline(line)}</p>`);
      i++;
    }
    return `<div class="mx-md-report">${out.join('')}</div>`;
  }

  function openReviewReportDialog(rev) {
    if (!rev) return;
    mx.activeReview = rev;
    const exp = rev.experiment || {};
    const hasExp = Boolean(exp.single_change);
    const createdStr = rev.created_at ? new Date(rev.created_at * 1000).toLocaleString('zh-CN', { hour12: false }) : '';
    showDialog(rev.title || '深度数据复盘报告',
      `${rev.decision ? `决策建议：${rev.decision} · ` : ''}${rev.model_used ? `分析引擎 ${rev.model_used} · ` : ''}${createdStr}`,
      `<div class="mx-review-modal">
        ${rev.summary ? `<div class="mx-exp-card active" style="margin-bottom:0">
          <div class="mx-item-head"><strong>一句话核心诊断</strong>${decisionBadge(rev.decision)}</div>
          <div style="font-size:13.5px;color:#111827;line-height:1.6">${e(rev.summary)}</div>
        </div>` : ''}
        <div class="mx-review-scroll">${renderMarkdownReport(rev.markdown_report)}</div>
        ${hasExp ? `<div class="mx-exp-card" style="margin-bottom:0">
          <div class="mx-item-head">
            <strong>推荐启动的下期唯一对照实验：${e(exp.title || '单一变量实验')}</strong>
            <button type="button" class="button mx-orange-btn" data-mx-act="activate-review-exp" data-key="${e(rev.id)}">${icon('wand')} 一键启动此对照实验</button>
          </div>
          <div class="mx-exp-grid">
            <div class="mx-exp-cell"><small>唯一改动变量</small><span>${e(exp.single_change)}</span></div>
            <div class="mx-exp-cell"><small>量化成功标准（${exp.window_days || 7}天）</small><span>${e(exp.success_criteria || '突破当前中位数')}</span></div>
          </div>
        </div>` : ''}
        <div class="form-actions" style="margin-top:4px">
          <button type="button" class="button" data-mx-act="copy-review-md" data-key="${e(rev.id)}">${icon('file')} 复制 Markdown</button>
          <button type="button" class="button" data-mx-act="export-review-md" data-key="${e(rev.id)}">${icon('cloud')} 导出 .md 执行文档</button>
          <button type="button" class="button primary" data-act="close">关闭</button>
        </div>
      </div>`);
  }

  function openNewExperimentDialog(accId, prefill = {}) {
    const acc = accounts.find(a => a.id === accId) || currentAccountObj();
    if (!acc) return;
    showDialog(`新建单一变量对照实验 · ${acc.name}`,
      '每次只改 1 个最高杠杆变量，写清控制不变项与 7 天量化验收标准。',
      `<form data-mx-form="save-experiment" class="form">
        <input type="hidden" name="account_id" value="${e(acc.id)}">
        <input type="hidden" name="review_id" value="${e(prefill.review_id || '')}">
        <label class="field"><span>实验名称</span><input name="title" required maxlength="160" placeholder="例：4 分钟高密度节奏 + 全片大字字幕" value="${e(prefill.title || '')}"></label>
        <label class="field"><span>核心假设</span><textarea name="hypothesis" rows="2" placeholder="例：卡住破万的核心瓶颈是片长过长导致完播率低于 5%">${e(prefill.hypothesis || '')}</textarea></label>
        <label class="field"><span>控制不变项</span><input name="control_vars" placeholder="例：同赛道强反差神祇选题 + 同款封面 + 17:00 发布" value="${e(prefill.control_vars || '')}"></label>
        <label class="field"><span>唯一改动变量（只改这 1 项）</span><input name="single_change" required placeholder="例：单期压缩至 3.5–4 分钟，前 30 秒 2–3 秒快切" value="${e(prefill.single_change || '')}"></label>
        <div class="mx-form-grid">
          <label class="field"><span>量化成功标准</span><input name="success_criteria" required placeholder="例：完播率 ≥ 5%，播放 > P75" value="${e(prefill.success_criteria || '')}"></label>
          <label class="field"><span>观察窗口（天）</span><input name="window_days" type="number" min="1" max="30" value="${e(prefill.window_days || 7)}"></label>
        </div>
        <div class="form-actions">
          <button type="button" class="button" data-act="close">取消</button>
          <button type="submit" class="button primary">启动对照实验</button>
        </div>
      </form>`);
  }

  function renderStructuredMarkdown(mdText) {
    const raw = String(mdText || '').trim();
    if (!raw) return `<div class="mx-empty"><p>尚未填写账号人设与表达规范</p></div>`;
    const lines = raw.split(/\r?\n/);
    const sections = [];
    let current = { heading: '', items: [], paras: [] };
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const hMatch = line.match(/^#{1,4}\s+(.+)$/);
      if (hMatch) {
        if (current.heading || current.items.length || current.paras.length) sections.push(current);
        current = { heading: hMatch[1].replace(/\*\*/g, '').trim(), items: [], paras: [] };
        continue;
      }
      const liMatch = line.match(/^[-*•]\s+(.+)$/);
      if (liMatch) {
        current.items.push(liMatch[1].replace(/\*\*/g, '').trim());
        continue;
      }
      current.paras.push(line.replace(/\*\*/g, '').trim());
    }
    if (current.heading || current.items.length || current.paras.length) sections.push(current);
    return `<div class="mx-md-rendered">${sections.map(sec => `<div class="mx-md-section">
      ${sec.heading ? `<h4>${e(sec.heading)}</h4>` : ''}
      ${sec.paras.map(p => `<p>${e(p)}</p>`).join('')}
      ${sec.items.length ? `<ul>${sec.items.map(it => `<li>${e(it)}</li>`).join('')}</ul>` : ''}
    </div>`).join('')}</div>`;
  }

  function renderMetricChartSvg(points, metricKey, medianVal = null, opts = {}) {
    const metricMeta = {
      views: { label: opts.platform === 'xhs' ? '观看数' : '播放量', suffix: '' },
      exposure: { label: '曝光量', suffix: '' },
      ctr: { label: '封面点击率', suffix: '%' },
      likes: { label: '点赞', suffix: '' },
      comments: { label: '评论', suffix: '' },
      saves: { label: '收藏', suffix: '' },
      deep_rate: { label: '深度互动率', suffix: '%' },
      retention_5s_rate: { label: '5s 完播率', suffix: '%' },
      bounce_2s_rate: { label: '2s 跳出率', suffix: '%' },
    };
    const meta = metricMeta[metricKey] || metricMeta.views;
    if (!points || points.length === 0) {
      return `<div class="dv2-chart-empty">
        <p>暂无该维度的数据点，点击右上角「同步」即可从官方后台拉取真实趋势。</p>
      </div>`;
    }
    const vals = points.map(p => Number(p[metricKey] || 0));
    const rawMax = Math.max(...vals, Number(medianVal || 0), 1);
    const max = meta.suffix === '%' ? Math.ceil(rawMax / 5) * 5 || 5 : Math.ceil(rawMax * 1.16);
    const mid = Math.round(max / 2);
    const W = 860, H = 224, padL = 48, padR = 26, padT = 34, padB = 30;
    const usableW = W - padL - padR;
    const usableH = H - padT - padB;
    const coords = points.map((p, i) => {
      const val = Number(p[metricKey] || 0);
      const x = points.length === 1 ? padL + usableW / 2 : padL + (i / (points.length - 1)) * usableW;
      const y = padT + usableH - (val / max) * usableH;
      return { x, y, val, ...p };
    });
    const lineD = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
    const areaD = coords.length > 1
      ? `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${(H - padB).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(H - padB).toFixed(1)} Z`
      : '';
    const peak = coords.reduce((best, c) => (c.val > best.val ? c : best), coords[0]);
    const peakLabel = `${meta.suffix ? peak.val + meta.suffix : fmtNum(peak.val)}`;

    // Pick at most 6 evenly spaced, non-overlapping X-axis tick indices
    const tickIndices = new Set();
    if (coords.length <= 6) {
      coords.forEach((_, i) => tickIndices.add(i));
    } else {
      const slots = 5;
      for (let s = 0; s <= slots; s++) {
        tickIndices.add(Math.round((s * (coords.length - 1)) / slots));
      }
    }

    const medNum = typeof medianVal === 'number' && medianVal > 0 ? medianVal : null;
    const medY = medNum !== null ? padT + usableH - (Math.min(medNum, max) / max) * usableH : null;
    const fmtTick = v => meta.suffix ? `${v}%` : fmtNum(v);
    const peakX = Math.min(W - 60, Math.max(padL + 46, peak.x));
    const peakY = Math.max(22, peak.y - 12);

    const chartSvg = `<div class="dv2-chart-wrap"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="dv2TerraGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#d95d39" stop-opacity="0.16"/>
          <stop offset="100%" stop-color="#d95d39" stop-opacity="0.00"/>
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#f1f5f9" stroke-width="1"/>
      <line x1="${padL}" y1="${(padT + H - padB) / 2}" x2="${W - padR}" y2="${(padT + H - padB) / 2}" stroke="#f1f5f9" stroke-width="1"/>
      <line x1="${padL}" y1="${H - padB}" x2="${W - padR}" y2="${H - padB}" stroke="#e5e7eb" stroke-width="1"/>
      <text x="${padL - 10}" y="${padT + 3}" fill="#94a3b8" font-size="11" text-anchor="end">${e(fmtTick(max))}</text>
      <text x="${padL - 10}" y="${(padT + H - padB) / 2 + 3}" fill="#94a3b8" font-size="11" text-anchor="end">${e(fmtTick(mid))}</text>
      <text x="${padL - 10}" y="${H - padB + 3}" fill="#94a3b8" font-size="11" text-anchor="end">0</text>
      ${medY !== null ? `<line x1="${padL}" y1="${medY.toFixed(1)}" x2="${W - padR}" y2="${medY.toFixed(1)}" stroke="#d95d39" stroke-opacity="0.38" stroke-width="1" stroke-dasharray="4 4"/>
      <text x="${W - padR}" y="${Math.max(padT + 11, medY - 5).toFixed(1)}" fill="#9a3412" font-size="10.5" font-weight="600" text-anchor="end">中位数 ${e(fmtTick(medNum))}</text>` : ''}
      ${areaD ? `<path d="${areaD}" fill="url(#dv2TerraGrad)"/>` : ''}
      ${coords.length > 1 ? `<path d="${lineD}" fill="none" stroke="#d95d39" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
      ${coords.map(c => `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${c === peak ? 4.5 : 3}" fill="${c === peak ? '#d95d39' : '#ffffff'}" stroke="#d95d39" stroke-width="2"><title>${e(c.title)} · ${meta.label} ${c.val}${meta.suffix}</title></circle>`).join('')}
      <rect x="${(peakX - 42).toFixed(1)}" y="${(peakY - 15).toFixed(1)}" width="84" height="21" rx="6" fill="#111827"/>
      <text x="${peakX.toFixed(1)}" y="${(peakY - 1).toFixed(1)}" fill="#ffffff" font-size="10.5" font-weight="600" text-anchor="middle">峰值 ${e(peakLabel)}</text>
      ${coords.map((c, idx) => tickIndices.has(idx)
        ? `<text x="${c.x.toFixed(1)}" y="${H - 8}" fill="${c === peak ? '#111827' : '#94a3b8'}" font-size="11" font-weight="${c === peak ? '600' : '400'}" text-anchor="middle">${e(c.label)}</text>`
        : '').join('')}
    </svg></div>`;

    const liftPct = medNum && peak.val > 0 ? Math.round(((peak.val - medNum) / medNum) * 100) : null;
    const footHtml = `<div class="dv2-chart-foot">
      <span>峰值作品：《${e(peak.title)}》</span>
      <span>${liftPct !== null ? `较中位数 <b>${liftPct >= 0 ? '+' : ''}${liftPct}%</b>` : `最高 <b>${e(peakLabel)}</b>`}</span>
    </div>`;
    return chartSvg + footHtml;
  }

  function browserProfileInfo(accId) {
    return mx.overview?.browserProfiles?.[accId] || {
      running: false, initialized: false, loggedIn: false, expired: false, browserAvailable: true,
    };
  }

  function browserStatusBadge(accId) {
    const bp = browserProfileInfo(accId);
    if (bp.loggedIn && bp.running) return tag('已登录 · 在线', 'green');
    if (bp.loggedIn) return tag('已登录', 'green');
    if (bp.expired) return tag('登录已过期', 'peach');
    if (bp.running) return tag('待扫码登录', 'peach');
    return tag('未登录', '');
  }

  // =========================================================================
  // 3. DASHBOARD V2 — CALM CHANNEL-FIRST ANALYTICS WORKBENCH
  // =========================================================================
  views.home = function calmChannelDashboardView() {
    const ov = mx.overview;
    const statsMap = ov?.statsByAccount || {};

    let totalFollowers = 0;
    let totalPubs = 0;
    let totalAllViews = 0;
    let loggedInCount = 0;
    let latestSync = 0;
    for (const a of accounts) {
      const st = statsMap[a.id] || {};
      const bp = browserProfileInfo(a.id);
      if (bp.loggedIn) loggedInCount += 1;
      totalFollowers += (a.followers_count || st.followers_count || 0);
      totalPubs += (a.publicationCount || st.count || 0);
      totalAllViews += (st.total_views || 0);
      if ((a.last_synced_at || 0) > latestSync) latestSync = a.last_synced_at || 0;
    }

    const fmtSyncDate = (epochSec) => {
      if (!epochSec) return '尚未同步';
      const d = new Date(Number(epochSec) * 1000);
      if (Number.isNaN(d.getTime())) return '尚未同步';
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `统计截至 ${mm}-${dd}`;
    };

    const pillLabel = (a) => {
      const pName = platforms[a.platform]?.name || a.platform;
      if (!a.name || a.name === pName) return pName;
      return `${pName} · ${a.name}`;
    };

    const renderDv2DeltaLine = (deltaStr, labelPrefix = '周') => {
      if (deltaStr === null || deltaStr === undefined) return '';
      const s = String(deltaStr).trim();
      if (!s || s === '-' || s === '--') return '';
      const signedMatch = s.match(/([+-])\s*(\d+(?:\.\d+)?)/);
      const allNums = s.match(/-?\d+(?:\.\d+)?/g);
      const numVal = signedMatch
        ? Number((signedMatch[1] === '-' ? '-' : '') + signedMatch[2])
        : (allNums ? Number(allNums[allNums.length - 1]) : null);
      const cleanVal = s.replace(/^[+-]\s*/, '');
      if (numVal === 0) return `<div class="dv2-kpi-delta flat">${e(labelPrefix)} 持平</div>`;
      if ((numVal !== null && numVal < 0) || s.startsWith('-')) {
        return `<div class="dv2-kpi-delta down"><span>${e(labelPrefix)}</span> ↓ ${e(cleanVal)}</div>`;
      }
      return `<div class="dv2-kpi-delta up"><span>${e(labelPrefix)}</span> ↑ ${e(cleanVal)}</div>`;
    };

    const insightTagClass = (tagName) => {
      if (tagName === '最新发片') return 'terracotta';
      if (tagName === '流量漏斗' || tagName === '封面效率') return 'emerald';
      if (tagName === '标杆作品') return 'ochre';
      return '';
    };

    // Row 1: Calm Channel Switcher Capsule Bar
    const channelBar = `<div class="dv2-channel-bar">
      <div class="dv2-channel-pills">
        <button type="button" class="dv2-pill ${mx.dashScope === 'all' ? 'active' : ''}" data-mx-act="dash-scope" data-key="all">
          <span>全部渠道</span><span class="dv2-pill-num">${accounts.length}</span>
        </button>
        ${accounts.map(a => `<button type="button" class="dv2-pill ${mx.dashScope === a.id ? 'active' : ''}" data-mx-act="dash-scope" data-key="${e(a.id)}">
          <span>${e(pillLabel(a))}</span>
        </button>`).join('')}
      </div>
      <div class="dv2-channel-right">
        <button type="button" class="dv2-status-pill" data-mx-act="open-health-check" title="检查各平台账号会话状态">
          <span class="dv2-status-dot ${loggedInCount === accounts.length && accounts.length > 0 ? 'on' : 'warn'}"></span>
          <span>已连接 ${loggedInCount}/${accounts.length}</span>
        </button>
      </div>
    </div>`;

    // ---- MODE A: ALL CHANNELS OVERVIEW (Calm Light Design) ----
    if (mx.dashScope === 'all' || !accounts.some(a => a.id === mx.dashScope)) {
      const matrixInsights = [];
      for (const a of accounts) {
        const st = statsMap[a.id] || {};
        for (const ins of (st.insights || []).slice(0, 1)) {
          matrixInsights.push({ accId: a.id, accName: a.name, tag: ins.tag, text: ins.text });
        }
      }

      const summaryCard = `<section class="dv2-card dv2-identity-card">
        <div class="dv2-id-left">
          <div class="dv2-brand-sq">${icon('dashboard')}</div>
          <div class="dv2-id-meta">
            <div class="dv2-id-title-row">
              <h2>全部渠道数据总览</h2>
              <span class="dv2-online-pill ${loggedInCount > 0 ? 'on' : 'warn'}">
                <span class="dv2-dot"></span>${loggedInCount}/${accounts.length} 会话在线
              </span>
            </div>
            <div class="dv2-id-sub">各平台数据垂直独立核算 · ${e(fmtRelativeTime(latestSync))} · 点击下方账号进入专属数据概况</div>
          </div>
        </div>
        <div class="dv2-id-stats">
          <div class="dv2-hero-stat">
            <small>总粉丝</small>
            <strong>${fmtNum(totalFollowers)}</strong>
          </div>
          <div class="dv2-hero-stat">
            <small>已归档作品</small>
            <strong>${fmtNum(totalPubs)}</strong>
          </div>
          <div class="dv2-hero-stat">
            <small>累计播放 / 观看</small>
            <strong>${fmtNum(totalAllViews)}</strong>
          </div>
        </div>
      </section>`;

      const accCards = accounts.map(a => {
        const st = statsMap[a.id] || {};
        const aov = a.overview || {};
        const bp = browserProfileInfo(a.id);
        const isSyncing = mx.syncingAccountId === a.id;
        const sparkVals = (st.recent_points || []).map(p => p.views || 0);
        const pName = platforms[a.platform]?.name || a.platform;
        const viewLabel = a.platform === 'xhs' ? '累计观看' : '累计播放';
        const cardAct = bp.loggedIn ? 'dash-scope' : 'open-login-guide';
        return `<article class="dv2-acc-card ${bp.loggedIn ? '' : 'unlogged'}" data-mx-act="${cardAct}" data-key="${e(a.id)}">
          <div class="dv2-acc-head">
            <div class="dv2-acc-id">
              ${renderAvatar(a, false)}
              <div class="dv2-acc-names">
                <strong>${e(a.name)}</strong>
                <small>${e(pName)}${a.handle ? ' · ' + e(a.handle) : ''}</small>
              </div>
            </div>
            <div class="dv2-acc-head-right">
              <span class="dv2-online-pill sm ${bp.loggedIn ? 'on' : 'warn'}">
                <span class="dv2-dot"></span>${bp.loggedIn ? (isSyncing ? '同步中' : '在线') : '未登录'}
              </span>
              ${bp.loggedIn ? `<button type="button" class="dv2-mini-btn" data-mx-act="sync-account-data" data-key="${e(a.id)}" title="同步最新后台数据" ${isSyncing ? 'disabled' : ''}>${icon('refresh')}</button>` : ''}
            </div>
          </div>
          <div class="dv2-acc-mid">
            <div class="dv2-acc-fans">
              <strong>${bp.loggedIn ? fmtNum(a.followers_count || 0) : '待扫码连接'}</strong>
              <small>${bp.loggedIn ? (aov.net_followers ? `<span class="dv2-green">近 7 日 +${aov.net_followers}</span>` : '当前粉丝') : '点击打开 3 步登录向导'}</small>
            </div>
            ${bp.loggedIn && sparkVals.length >= 2 ? renderSparklineSvg(sparkVals, '#d95d39') : ''}
          </div>
          <div class="dv2-acc-foot">
            <div><small>作品</small><b>${a.publicationCount || 0}</b></div>
            <div><small>${viewLabel}</small><b>${fmtNum(st.total_views || 0)}</b></div>
            <div><small>${aov.ctr != null || st.median_ctr != null ? '点击率' : '互动率'}</small><b>${aov.ctr != null ? aov.ctr + '%' : (st.median_ctr != null ? st.median_ctr + '%' : (st.median_deep_rate != null ? st.median_deep_rate + '%' : '—'))}</b></div>
          </div>
        </article>`;
      }).join('');

      const bottomStrip = `<section class="dv2-bottom-strip">
        <div class="dv2-bottom-info">
          <span class="dv2-bottom-tag">今日提示</span>
          <span>${matrixInsights.length ? `${e(matrixInsights[0].accName)}：${e(matrixInsights[0].text)}` : '选择一个账号卡片，查看 6 项核心概况与单篇趋势曲线。'}</span>
        </div>
        <div class="dv2-bottom-actions">
          <button type="button" class="dv2-btn-ghost" data-act="new">${icon('edit')} 去写新内容</button>
        </div>
      </section>`;

      return `<div class="dv2-shell">${channelBar}${summaryCard}<div class="dv2-all-grid">${accCards}</div>${bottomStrip}</div>`;
    }

    // ---- MODE B: SINGLE-ACCOUNT DASHBOARD V2 ----
    const acc = accounts.find(a => a.id === mx.dashScope);
    const st = statsMap[acc.id] || {};
    const aov = acc.overview || {};
    const bp = browserProfileInfo(acc.id);
    const pName = platforms[acc.platform]?.name || acc.platform;
    const isXhs = acc.platform === 'xhs';
    const isDy = acc.platform === 'dy';
    const isSyncing = mx.syncingAccountId === acc.id;

    const pubs = [...(mx.dashAccountPubs || [])];
    const chronoPubs = [...pubs].sort((a, b) => String(a.published_at || '').localeCompare(String(b.published_at || '')));
    const fallbackPts = st.recent_points || [];
    const allPts = chronoPubs.length
      ? chronoPubs.map(p => ({
          label: (p.published_at || p.title || '').length >= 10
            ? String(p.published_at).slice(5, 10)
            : String(p.published_at || p.title || '').slice(0, 8),
          published_at: p.published_at || '',
          title: String(p.title || '').slice(0, 28),
          views: Number(p.views || 0),
          exposure: Number(p.exposure || 0),
          ctr: Number(p.ctr || 0),
          likes: Number(p.likes || 0),
          comments: Number(p.comments || 0),
          saves: Number(p.saves || 0),
          shares: Number(p.shares || 0),
          deep_rate: Number(p.deep_rate || 0),
          retention_5s_rate: Number(p.retention_5s_rate || 0),
          bounce_2s_rate: Number(p.bounce_2s_rate || 0),
          completion_rate: Number(p.completion_rate || 0),
          avg_watch_sec: Number(p.avg_watch_sec || 0),
        }))
      : fallbackPts;

    const shownPts = mx.dashRange >= 999 ? allPts : allPts.slice(-mx.dashRange);
    const shownPubs = mx.dashRange >= 999 ? chronoPubs : chronoPubs.slice(-mx.dashRange);

    // Date range badge for Traffic Analysis header
    const datedPts = shownPts.filter(p => String(p.published_at || '').length >= 10);
    const dateRangeStr = datedPts.length >= 2
      ? `${String(datedPts[0].published_at).slice(0, 10)} 至 ${String(datedPts[datedPts.length - 1].published_at).slice(0, 10)}`
      : (datedPts.length === 1 ? String(datedPts[0].published_at).slice(0, 10) : (aov.period || `近 ${shownPts.length} 篇`));

    const accReviews = (ov?.reviewsByAccount?.[acc.id] || []);
    const accExps = (ov?.experimentsByAccount?.[acc.id] || []);
    const activeExps = accExps.filter(x => x.status === 'active');
    const pastExps = accExps.filter(x => x.status !== 'active').slice(0, 3);

    // Row 2: Breadcrumb + Compact Actions (同步 + 查看作品)
    const subBar = `<div class="dv2-subbar">
      <div class="dv2-crumb">
        <button type="button" class="dv2-crumb-link" data-mx-act="dash-scope" data-key="all">${e(pName)}</button>
        <span class="dv2-crumb-sep">/</span>
        ${mx.dashSubView === 'works'
          ? `<button type="button" class="dv2-crumb-link" data-mx-act="dash-subview" data-key="overview">${e(acc.name)}</button><span class="dv2-crumb-sep">/</span><strong>全部作品</strong>`
          : `<strong>${e(acc.name)}</strong>`}
      </div>
      <div class="dv2-subbar-actions">
        ${!bp.loggedIn
          ? `<button type="button" class="dv2-btn-ghost" data-mx-act="open-login-guide" data-key="${e(acc.id)}">扫码登录</button>`
          : `<button type="button" class="dv2-btn-ghost" data-mx-act="sync-account-data" data-key="${e(acc.id)}" ${isSyncing ? 'disabled' : ''}>${isSyncing ? '同步中…' : '同步'}</button>`}
        ${mx.dashSubView === 'works'
          ? `<button type="button" class="dv2-btn-dark" data-mx-act="dash-subview" data-key="overview">← 返回概况</button>`
          : `<button type="button" class="dv2-btn-dark" data-mx-act="dash-subview" data-key="works">查看作品</button>`}
      </div>
    </div>`;

    // ---- SUB-VIEW B2: WORKS DETAIL & DEEP REVIEW ----
    if (mx.dashSubView === 'works') {
      pubs.sort((a, b) => {
        if (mx.dashSort === 'published_at') return String(b.published_at || '').localeCompare(String(a.published_at || ''));
        return Number(b[mx.dashSort] ?? -1) - Number(a[mx.dashSort] ?? -1);
      });

      const bestSlot = (st.time_slot_stats || []).length
        ? [...st.time_slot_stats].sort((a, b) => (b.median_views || 0) - (a.median_views || 0))[0]
        : null;
      const baselinePills = [];
      if (st.p75_views != null) baselinePills.push(`<span class="mx-baseline-pill">观看 P75 <b>${fmtNum(Math.round(st.p75_views))}</b></span>`);
      if (st.p75_ctr != null) baselinePills.push(`<span class="mx-baseline-pill">点击率 P75 <b>${st.p75_ctr}%</b></span>`);
      if (st.median_completion_rate != null) baselinePills.push(`<span class="mx-baseline-pill">完播率中位 <b>${st.median_completion_rate}%</b></span>`);
      if (st.median_bounce_2s_rate != null) baselinePills.push(`<span class="mx-baseline-pill">2s 跳出 <b>${st.median_bounce_2s_rate}%</b></span>`);
      if (st.median_retention_5s_rate != null) baselinePills.push(`<span class="mx-baseline-pill">5s 完播 <b>${st.median_retention_5s_rate}%</b></span>`);
      if (bestSlot) baselinePills.push(`<span class="mx-baseline-pill">优势时段 <b>${e(bestSlot.slot)}</b></span>`);
      const baselineStrip = baselinePills.length
        ? `<div class="mx-baseline-bar"><span style="font-weight:600;color:#111827">同平台基线</span>${baselinePills.join('')}</div>`
        : '';

      const redFlagsHtml = (st.red_flags || []).length
        ? `<div class="mx-redflag-strip">${st.red_flags.map(rf => `<div class="mx-redflag-item ${e(rf.level || 'info')}">
            <span class="mx-redflag-badge">${rf.level === 'high' ? '红灯瓶颈' : rf.level === 'warn' ? '注意信号' : '口径提示'}</span>
            <div><strong>${e(rf.title)}：</strong>${e(rf.detail)}</div>
          </div>`).join('')}</div>`
        : '';

      const sortBtns = [['published_at', '最新发布'], ['views', isXhs ? '观看最高' : '播放最高'], ['exposure', '曝光最高'], ['ctr', '点击率最高'], ['saves', '收藏最多'], ['deep_rate', '互动率最高']]
        .map(([k, l]) => `<button type="button" class="dv2-fpill ${mx.dashSort === k ? 'active' : ''}" data-mx-act="dash-sort" data-key="${k}">${l}</button>`).join('');

      const hasCompCol = pubs.some(p => p.completion_rate != null);
      const worksCard = `<section class="dv2-card">
        <div class="dv2-card-head">
          <div class="dv2-card-head-left">
            <h3>全部作品表现明细</h3>
            <span class="dv2-soft-badge">${pubs.length} 篇</span>
          </div>
          <div class="dv2-inline-actions">
            <button type="button" class="dv2-btn-ghost" data-mx-act="import-pub-for" data-key="${e(acc.id)}">${icon('file')} 导入表格</button>
            <button type="button" class="dv2-btn-ghost" data-mx-act="run-account-review" data-key="${e(acc.id)}" ${mx.reviewBusy ? 'disabled' : ''}>${icon('wand')} ${mx.reviewBusy && mx.reviewBusyTarget === acc.id ? '生成中…' : 'AI 深度复盘'}</button>
          </div>
        </div>
        <div class="dv2-sort-row">${sortBtns}</div>
        ${pubs.length
          ? `<div class="mx-table-wrap"><table class="mx-table">
              <thead><tr>
                <th>作品标题 / 发布时间</th>
                <th class="mx-num">曝光</th>
                <th class="mx-num">${isXhs ? '观看' : '播放'}</th>
                <th class="mx-num">封面点击率</th>
                ${hasCompCol ? '<th class="mx-num">完播率</th>' : ''}
                <th class="mx-num">点赞</th>
                <th class="mx-num">收藏</th>
                <th class="mx-num">深度互动率</th>
                <th class="mx-num">评级</th>
                <th class="mx-num">操作</th>
              </tr></thead>
              <tbody>${pubs.map(p => `<tr>
                <td><strong>${e(p.title)}</strong><div class="mx-subtle">${e(p.published_at || '—')}${p.avg_watch_sec != null ? ` · 人均 ${p.avg_watch_sec}s` : ''}${p.bounce_2s_rate != null ? ` · 2s跳出 ${p.bounce_2s_rate}%` : ''}</div></td>
                <td class="mx-num">${fmtNum(p.exposure)}</td>
                <td class="mx-num"><strong>${fmtNum(p.views)}</strong></td>
                <td class="mx-num">${p.ctr != null ? `<span class="${p.ctr >= 4 ? 'mx-ctr-good' : p.ctr < 2 ? 'mx-ctr-low' : ''}">${p.ctr}%</span>` : '—'}</td>
                ${hasCompCol ? `<td class="mx-num">${p.completion_rate != null ? `<span class="${p.completion_rate < 5 ? 'mx-ctr-low' : 'mx-ctr-good'}">${p.completion_rate}%</span>` : '—'}</td>` : ''}
                <td class="mx-num">${p.likes ?? 0}</td>
                <td class="mx-num">${p.saves ?? 0}</td>
                <td class="mx-num">${p.deep_rate != null ? `${p.deep_rate}%` : '—'}</td>
                <td class="mx-num">${tierBadge(p.tier, p.relative_score)}</td>
                <td class="mx-num"><button type="button" class="dv2-btn-ghost sm" data-mx-act="run-single-review" data-key="${e(p.id)}" ${mx.reviewBusy ? 'disabled' : ''}>${mx.reviewBusy && mx.reviewBusyTarget === p.id ? '复盘中…' : '复盘'}</button></td>
              </tr>`).join('')}</tbody>
            </table></div>`
          : `<div class="dv2-chart-empty"><p>还没有该账号的作品明细。点击右上角「同步」拉取，或点「导入表格」粘贴平台导出 CSV。</p></div>`}
      </section>`;

      const reviewAndExpSection = `<section class="dv2-two-col">
        <div class="dv2-card">
          <div class="dv2-card-head">
            <div class="dv2-card-head-left">
              <h3>深度复盘档案</h3>
              <span class="dv2-soft-badge">${accReviews.length}</span>
            </div>
            <button type="button" class="dv2-btn-ghost sm" data-mx-act="open-learn-for" data-key="${e(acc.id)}">查看技巧库</button>
          </div>
          ${accReviews.length
            ? accReviews.slice(0, 4).map(rev => `<article class="mx-item" style="margin-bottom:8px">
                <div class="mx-item-head">
                  <div class="mx-item-title"><strong>${e(rev.title)}</strong>${decisionBadge(rev.decision)}</div>
                  <div class="inline" style="gap:5px">
                    <button type="button" class="dv2-btn-ghost sm" data-mx-act="view-review" data-key="${e(rev.id)}">查看</button>
                    <button type="button" class="dv2-btn-ghost sm" data-mx-act="export-review-md" data-key="${e(rev.id)}">导出 MD</button>
                    <button type="button" class="button mx-danger-btn" style="min-height:26px;padding:2px 8px;font-size:11.5px" data-mx-act="delete-review" data-key="${e(rev.id)}">删除</button>
                  </div>
                </div>
                ${rev.summary ? `<p class="mx-subtle" style="margin:6px 0 0">${e(rev.summary.slice(0, 140))}</p>` : ''}
              </article>`).join('')
            : `<div class="mx-empty"><p>点击「AI 深度复盘」或作品行里的「复盘」，立即输出 6 维证据分级诊断并可导出执行文档。</p></div>`}
          ${(st.insights || []).length ? `<div style="margin-top:14px;padding-top:12px;border-top:1px solid #f1f5f9">
            <div style="font-size:12.5px;font-weight:600;color:#475569;margin-bottom:8px">自动大白话诊断</div>
            <div class="mx-insight-list">${st.insights.slice(0, 3).map(ins => `<div class="mx-insight-row">
              <div class="mx-insight-head"><span class="mx-insight-tag ${insightTagClass(ins.tag)}">${e(ins.tag)}</span></div>
              <div>${e(ins.text)}</div>
            </div>`).join('')}</div>
          </div>` : ''}
        </div>

        <div class="dv2-card">
          <div class="dv2-card-head">
            <div class="dv2-card-head-left">
              <h3>单一变量对照实验</h3>
              <span class="dv2-soft-badge">${activeExps.length} 进行中</span>
            </div>
            <button type="button" class="dv2-btn-ghost sm" data-mx-act="new-experiment" data-key="${e(acc.id)}">${icon('add')} 新建实验</button>
          </div>
          ${activeExps.length
            ? activeExps.map(ex => `<div class="mx-exp-card active">
                <div class="mx-item-head">
                  <strong style="font-size:14px">${e(ex.title)}</strong>
                  ${tag(`窗口 ${ex.window_days || 7} 天`, 'peach')}
                </div>
                <div class="mx-exp-grid">
                  <div class="mx-exp-cell"><small>唯一改动变量</small><span>${e(ex.single_change)}</span></div>
                  <div class="mx-exp-cell"><small>成功标准</small><span>${e(ex.success_criteria)}</span></div>
                </div>
                ${ex.control_vars ? `<div class="mx-subtle">控制不变：${e(ex.control_vars)}</div>` : ''}
                <div class="inline" style="margin-top:4px">
                  <button type="button" class="button primary" style="min-height:28px;padding:3px 10px;font-size:12px" data-mx-act="exp-pass-promote" data-key="${e(ex.id)}">${icon('check')} 验收通过并沉淀技巧</button>
                  <button type="button" class="button" style="min-height:28px;padding:3px 10px;font-size:12px" data-mx-act="exp-fail" data-key="${e(ex.id)}">未达标归档</button>
                  <button type="button" class="button mx-danger-btn" style="min-height:28px;padding:3px 8px;font-size:12px" data-mx-act="exp-delete" data-key="${e(ex.id)}">删除</button>
                </div>
              </div>`).join('')
            : `<div class="mx-empty"><p>当前没有进行中的对照实验。每次只改 1 个变量，7 天后回填验收并自动沉淀进技巧库。</p></div>`}
          ${pastExps.length ? `<details class="mx-disclosure"><summary>历史实验记录（${pastExps.length}）</summary>
            <div style="margin-top:8px">${pastExps.map(ex => `<div class="mx-subtle" style="padding:4px 0;border-bottom:1px solid #f1f5f9">
              ${tag(ex.status === 'passed' ? '已验证有效' : '未达标', ex.status === 'passed' ? 'green' : '')} <b>${e(ex.title)}</b> — ${e(ex.single_change)}
            </div>`).join('')}</div>
          </details>` : ''}
        </div>
      </section>`;

      return `<div class="dv2-shell">${channelBar}${subBar}${redFlagsHtml}${baselineStrip}${worksCard}${reviewAndExpSection}</div>`;
    }

    // ---- SUB-VIEW B1: CALM SINGLE-ACCOUNT OVERVIEW (Reference-Grade 3-Card Layout) ----
    // 1. Account Identity Banner
    const netFollowers = aov.net_followers != null ? Number(aov.net_followers) : (st.total_new_followers || null);
    const netFollowersStr = netFollowers != null
      ? (netFollowers > 0 ? `+${fmtNum(netFollowers)}` : fmtNum(netFollowers))
      : '—';
    const netFollowersCls = netFollowers != null && netFollowers > 0 ? 'emerald' : (netFollowers != null && netFollowers < 0 ? 'down' : '');
    const heroViews = st.total_views || aov.views || 0;

    const identityCard = `<section class="dv2-card dv2-identity-card">
      <div class="dv2-id-left">
        <div class="dv2-id-avatar">${renderAvatar(acc, false)}</div>
        <div class="dv2-id-meta">
          <div class="dv2-id-title-row">
            <h2>${e(acc.name)}</h2>
            <span class="dv2-online-pill ${bp.loggedIn ? 'on' : 'warn'}">
              <span class="dv2-dot"></span>${bp.loggedIn ? '官方会话在线' : (bp.expired ? '登录已过期' : '未登录')}
            </span>
          </div>
          <div class="dv2-id-sub">${e(pName)} · 官方数据 · ${e(fmtSyncDate(acc.last_synced_at))}${aov.period ? ' · ' + e(aov.period) : ''}</div>
        </div>
      </div>
      <div class="dv2-id-stats">
        <div class="dv2-hero-stat">
          <small>总粉丝</small>
          <strong>${fmtNum(acc.followers_count || 0)}</strong>
        </div>
        <div class="dv2-hero-stat">
          <small>近 7 日净增粉丝</small>
          <strong class="${netFollowersCls}">${e(netFollowersStr)}</strong>
        </div>
        <div class="dv2-hero-stat">
          <small>${isXhs ? '累计观看数' : '累计播放数'}</small>
          <strong>${fmtNum(heroViews)}</strong>
        </div>
      </div>
    </section>`;

    // 2. Compute honest 6-column KPI items adapted by platform & range
    const sumField = (list, f) => list.reduce((s, x) => s + Number(x[f] || 0), 0);
    const avgOf = (list, f) => {
      const valid = list.map(x => x[f]).filter(v => typeof v === 'number' && v > 0);
      if (!valid.length) return null;
      return Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 10) / 10;
    };
    const rViews = shownPts.length ? sumField(shownPts, 'views') : (st.total_views || 0);
    const rExposure = shownPts.length ? sumField(shownPts, 'exposure') : (st.total_exposure || 0);
    const rLikes = shownPts.length ? sumField(shownPts, 'likes') : (st.total_likes || 0);
    const rComments = shownPts.length ? sumField(shownPts, 'comments') : (st.total_comments || 0);
    const rSaves = shownPts.length ? sumField(shownPts, 'saves') : (st.total_saves || 0);
    const rShares = shownPts.length ? sumField(shownPts, 'shares') : (st.total_shares || 0);
    const rCtr = avgOf(shownPubs, 'ctr') ?? st.median_ctr;
    const rWatch = avgOf(shownPubs, 'avg_watch_sec') ?? st.median_watch_sec;
    const rDeep = avgOf(shownPubs, 'deep_rate') ?? st.median_deep_rate;
    const rRet5 = avgOf(shownPubs, 'retention_5s_rate') ?? st.median_retention_5s_rate;
    const rBounce2 = avgOf(shownPubs, 'bounce_2s_rate') ?? st.median_bounce_2s_rate;
    const rComp = avgOf(shownPubs, 'completion_rate') ?? st.median_completion_rate;
    const useOfficial7d = isXhs && mx.dashRange === 7 && aov.exposure != null;

    let kpiItems = [];
    if (isXhs) {
      kpiItems = [
        {
          label: '曝光量',
          value: fmtNum(useOfficial7d ? Number(aov.exposure) : (rExposure || null)),
          sub: useOfficial7d && aov.exposure_delta
            ? renderDv2DeltaLine(aov.exposure_delta, '较上周期')
            : `<div class="dv2-kpi-sub">中位 ${fmtNum(st.median_exposure)}</div>`,
        },
        {
          label: '观看数',
          value: fmtNum(useOfficial7d ? Number(aov.views) : (rViews || null)),
          sub: useOfficial7d && aov.views_delta
            ? renderDv2DeltaLine(aov.views_delta, '较上周期')
            : `<div class="dv2-kpi-sub">中位 ${fmtNum(st.median_views)}</div>`,
        },
        {
          label: '封面点击率',
          value: useOfficial7d && aov.ctr != null ? `${aov.ctr}%` : (rCtr != null ? `${rCtr}%` : '—'),
          sub: useOfficial7d && aov.ctr_delta
            ? renderDv2DeltaLine(aov.ctr_delta, '较上周期')
            : `<div class="dv2-kpi-sub">P75 ${st.p75_ctr != null ? st.p75_ctr + '%' : '—'}</div>`,
        },
        {
          label: '人均停留',
          value: rWatch != null ? `${rWatch}s` : '—',
          sub: `<div class="dv2-kpi-sub">互动率 ${rDeep != null ? rDeep + '%' : '—'}</div>`,
        },
        {
          label: '点赞',
          value: fmtNum(useOfficial7d && aov.likes != null ? Number(aov.likes) : rLikes),
          sub: useOfficial7d && aov.likes_delta
            ? renderDv2DeltaLine(aov.likes_delta, '较上周期')
            : `<div class="dv2-kpi-sub">篇均 ${shownPts.length ? Math.round(rLikes / shownPts.length) : 0}</div>`,
        },
        {
          label: '收藏',
          value: fmtNum(useOfficial7d && aov.saves != null ? Number(aov.saves) : rSaves),
          sub: useOfficial7d && aov.saves_delta
            ? renderDv2DeltaLine(aov.saves_delta, '较上周期')
            : `<div class="dv2-kpi-sub">评论 ${fmtNum(rComments)}</div>`,
        },
      ];
    } else if (isDy) {
      kpiItems = [
        {
          label: '播放量',
          value: fmtNum(rViews),
          sub: `<div class="dv2-kpi-sub">中位 ${fmtNum(st.median_views)}</div>`,
        },
        {
          label: '5s 完播率',
          value: rRet5 != null ? `${rRet5}%` : '—',
          sub: `<div class="dv2-kpi-sub">${rComp != null ? `完播率 ${rComp}%` : '待导入后台表格'}</div>`,
        },
        {
          label: '2s 跳出率',
          value: rBounce2 != null ? `${rBounce2}%` : '—',
          sub: `<div class="dv2-kpi-sub">${rWatch != null ? `人均 ${rWatch}s` : '待导入后台表格'}</div>`,
        },
        {
          label: '点赞',
          value: fmtNum(rLikes),
          sub: `<div class="dv2-kpi-sub">篇均 ${shownPts.length ? fmtNum(Math.round(rLikes / shownPts.length)) : '—'}</div>`,
        },
        {
          label: '评论',
          value: fmtNum(rComments),
          sub: `<div class="dv2-kpi-sub">互动率 ${rDeep != null ? rDeep + '%' : '—'}</div>`,
        },
        {
          label: '收藏 / 分享',
          value: fmtNum(rSaves + rShares),
          sub: `<div class="dv2-kpi-sub">藏 ${fmtNum(rSaves)} · 转 ${fmtNum(rShares)}</div>`,
        },
      ];
    } else if (['x', 'threads', 'linkedin', 'instagram'].includes(acc.platform)) {
      kpiItems = [
        { label: '曝光量', value: fmtNum(rExposure || rViews), sub: `<div class="dv2-kpi-sub">中位 ${fmtNum(st.median_exposure || st.median_views)}</div>` },
        { label: '浏览 / 观看', value: fmtNum(rViews), sub: `<div class="dv2-kpi-sub">已归档 ${pubs.length} 篇</div>` },
        { label: '点赞', value: fmtNum(rLikes), sub: `<div class="dv2-kpi-sub">篇均 ${shownPts.length ? fmtNum(Math.round(rLikes / shownPts.length)) : '—'}</div>` },
        { label: '评论 / 回复', value: fmtNum(rComments), sub: `<div class="dv2-kpi-sub">讨论热度</div>` },
        { label: '收藏 / 转发', value: fmtNum(rSaves + rShares), sub: `<div class="dv2-kpi-sub">藏 ${fmtNum(rSaves)} · 转 ${fmtNum(rShares)}</div>` },
        { label: '互动率', value: rDeep != null ? `${rDeep}%` : '—', sub: `<div class="dv2-kpi-sub">${acc.platform === 'x' ? 'X 综合互动' : '深度互动'}</div>` },
      ];
    } else if (['youtube', 'tiktok'].includes(acc.platform)) {
      kpiItems = [
        { label: '播放量', value: fmtNum(rViews), sub: `<div class="dv2-kpi-sub">中位 ${fmtNum(st.median_views)}</div>` },
        { label: '完播 / 停留', value: rComp != null ? `${rComp}%` : (rWatch != null ? `${rWatch}s` : '—'), sub: `<div class="dv2-kpi-sub">${rCtr != null ? `封面点击 ${rCtr}%` : '海外视频留存'}</div>` },
        { label: '点赞', value: fmtNum(rLikes), sub: `<div class="dv2-kpi-sub">篇均 ${shownPts.length ? fmtNum(Math.round(rLikes / shownPts.length)) : '—'}</div>` },
        { label: '评论', value: fmtNum(rComments), sub: `<div class="dv2-kpi-sub">社区反馈</div>` },
        { label: '收藏 / 分享', value: fmtNum(rSaves + rShares), sub: `<div class="dv2-kpi-sub">藏 ${fmtNum(rSaves)} · 转 ${fmtNum(rShares)}</div>` },
        { label: '互动率', value: rDeep != null ? `${rDeep}%` : '—', sub: `<div class="dv2-kpi-sub">已归档 ${pubs.length} 篇</div>` },
      ];
    } else {
      kpiItems = [
        { label: '播放量', value: fmtNum(rViews), sub: `<div class="dv2-kpi-sub">中位 ${fmtNum(st.median_views)}</div>` },
        { label: '点赞', value: fmtNum(rLikes), sub: `<div class="dv2-kpi-sub">篇均 ${shownPts.length ? Math.round(rLikes / shownPts.length) : 0}</div>` },
        { label: '评论', value: fmtNum(rComments), sub: `<div class="dv2-kpi-sub">互动热议</div>` },
        { label: '收藏', value: fmtNum(rSaves), sub: `<div class="dv2-kpi-sub">干货留存</div>` },
        { label: '分享 / 转发', value: fmtNum(rShares), sub: `<div class="dv2-kpi-sub">社交扩散</div>` },
        { label: '深度互动率', value: rDeep != null ? `${rDeep}%` : '—', sub: `<div class="dv2-kpi-sub">已归档 ${pubs.length} 篇</div>` },
      ];
    }

    const rangeOptions = [[7, '近 7 篇'], [14, '近 14 篇'], [999, '全部']];
    const overviewCard = `<section class="dv2-card dv2-overview-card">
      <div class="dv2-card-head">
        <div class="dv2-card-head-left">
          <h3>数据概况</h3>
          <span class="dv2-soft-badge">${e(pillLabel(acc))}</span>
        </div>
        <div class="dv2-seg-range">
          ${rangeOptions.map(([n, lbl]) => `<button type="button" class="dv2-seg-btn ${mx.dashRange === n ? 'active' : ''}" data-mx-act="dash-range" data-key="${n}">${lbl}</button>`).join('')}
        </div>
      </div>
      <div class="dv2-kpi-grid">
        ${kpiItems.map(item => `<div class="dv2-kpi-tile">
          <div class="dv2-kpi-label">${e(item.label)}</div>
          <div class="dv2-kpi-val">${e(item.value)}</div>
          ${item.sub}
        </div>`).join('')}
      </div>
    </section>`;

    // 3. 「流量分析」Card — Multi-row obsidian pill filter + Full-width warm-terracotta trend chart
    const availableMetrics = isXhs
      ? [
          ['views', '观看数'],
          ['exposure', '曝光量'],
          ['ctr', '封面点击率'],
          ['likes', '点赞'],
          ['comments', '评论'],
          ['saves', '收藏'],
          ['deep_rate', '互动率'],
        ]
      : [
          ['views', '播放量'],
          ...(rRet5 != null ? [['retention_5s_rate', '5s 完播率']] : []),
          ...(rBounce2 != null ? [['bounce_2s_rate', '2s 跳出率']] : []),
          ['likes', '点赞'],
          ['comments', '评论'],
          ['saves', '收藏'],
          ['deep_rate', '互动率'],
        ];
    const activeMetricKey = availableMetrics.some(([k]) => k === mx.dashMetric) ? mx.dashMetric : 'views';
    const activeMetricLabel = (availableMetrics.find(([k]) => k === activeMetricKey) || availableMetrics[0])[1];
    const isPctMetric = ['ctr', 'deep_rate', 'retention_5s_rate', 'bounce_2s_rate'].includes(activeMetricKey);
    const metricMedians = {
      views: st.median_views,
      exposure: st.median_exposure,
      ctr: st.median_ctr,
      likes: null,
      comments: null,
      saves: null,
      deep_rate: st.median_deep_rate,
      retention_5s_rate: st.median_retention_5s_rate,
      bounce_2s_rate: st.median_bounce_2s_rate,
    };
    const metricPeriodTotal = shownPts.reduce((s, p) => s + Number(p[activeMetricKey] || 0), 0);
    const metricPeriodAvg = shownPts.length
      ? Math.round((metricPeriodTotal / shownPts.length) * 10) / 10
      : null;
    const trendSummaryRight = isPctMetric
      ? `${activeMetricLabel}均值：<b>${metricPeriodAvg != null ? metricPeriodAvg + '%' : '—'}</b>`
      : `${activeMetricLabel}总计：<b>${fmtNum(metricPeriodTotal)}</b>`;

    const trendCard = `<section class="dv2-card dv2-trend-card">
      <div class="dv2-card-head">
        <h3>流量分析</h3>
        <span class="dv2-date-pill">${e(dateRangeStr)}</span>
      </div>
      <div class="dv2-filter-box">
        <div class="dv2-filter-row">
          <span class="dv2-filter-label">数据指标</span>
          <div class="dv2-filter-pills">
            ${availableMetrics.map(([k, lbl]) => `<button type="button" class="dv2-fpill ${activeMetricKey === k ? 'active' : ''}" data-mx-act="dash-metric" data-key="${k}">${lbl}</button>`).join('')}
          </div>
        </div>
        <div class="dv2-filter-row">
          <span class="dv2-filter-label">数据范围</span>
          <div class="dv2-filter-pills">
            ${rangeOptions.map(([n, lbl]) => `<button type="button" class="dv2-fpill ${mx.dashRange === n ? 'active' : ''}" data-mx-act="dash-range" data-key="${n}">${lbl}</button>`).join('')}
          </div>
        </div>
      </div>
      <div class="dv2-trend-subhead">
        <h4>数据趋势</h4>
        <span class="dv2-trend-total">${trendSummaryRight}</span>
      </div>
      ${renderMetricChartSvg(shownPts, activeMetricKey, metricMedians[activeMetricKey], { platform: acc.platform })}
    </section>`;

    // 4. Slim 1-Row Action Footer Strip (Active Experiment or Top Diagnostic + AI Review + Works Link)
    const primaryNote = activeExps.length
      ? `<span class="dv2-bottom-tag exp">进行中实验</span><span><strong>${e(activeExps[0].title)}</strong> · ${e(activeExps[0].single_change)}</span>`
      : ((st.insights || []).length
        ? `<span class="dv2-bottom-tag">${e(st.insights[0].tag)}</span><span>${e(st.insights[0].text)}</span>`
        : `<span class="dv2-bottom-tag">复盘提示</span><span>查看单篇作品表现明细，或一键生成 6 维 AI 深度复盘。</span>`);

    const bottomStrip = `<section class="dv2-bottom-strip">
      <div class="dv2-bottom-info">${primaryNote}</div>
      <div class="dv2-bottom-actions">
        ${bp.loggedIn ? `<button type="button" class="dv2-btn-ghost sm" data-mx-act="launch-browser" data-key="${e(acc.id)}">打开后台</button>` : ''}
        <button type="button" class="dv2-btn-soft sm" data-mx-act="run-account-review" data-key="${e(acc.id)}" ${mx.reviewBusy ? 'disabled' : ''}>${icon('wand')} ${mx.reviewBusy && mx.reviewBusyTarget === acc.id ? '复盘中…' : 'AI 深度复盘'}</button>
        <button type="button" class="dv2-btn-ghost sm" data-mx-act="dash-subview" data-key="works">全部作品 (${pubs.length}) →</button>
      </div>
    </section>`;

    return `<div class="dv2-shell">${channelBar}${subBar}${identityCard}${overviewCard}${trendCard}${bottomStrip}</div>`;
  };

  // =========================================================================
  // 4. ACCOUNT & LEARNING VIEW (Calm V2 — Minimal Buttons, 3 Clean Tabs)
  // =========================================================================
  views.matrix = function calmMatrixView() {
    const acc = currentAccountObj();
    const stats = mx.pubStats || { count: 0, median_views: null, median_deep_rate: null, median_follow_rate: null, skill_verification: [] };
    const mem = mx.memoryData || { available: false, persona: '', skills: [], atomics: [], conversations: [], proposals: [] };
    const pendingProps = (mem.proposals || []).filter(p => p.status === 'pending');
    const historyProps = (mem.proposals || []).filter(p => p.status !== 'pending');
    const verifyMap = Object.fromEntries((stats.skill_verification || []).map(v => [v.name, v]));

    // Row 1: Calm Account Switcher Bar (matches Dashboard V2)
    const pillBar = `<div class="dv2-channel-bar">
      <div class="dv2-channel-pills">
        ${accounts.map(a => {
          const pName = platforms[a.platform]?.name || a.platform;
          const lbl = (!a.name || a.name === pName) ? pName : `${pName} · ${a.name}`;
          return `<button type="button" class="dv2-pill ${a.id === mx.selectedAccount ? 'active' : ''}" data-mx-act="select-account" data-key="${e(a.id)}">
            <span>${e(lbl)}</span>
            ${a.pendingProposals ? `<span class="dv2-pill-num">${a.pendingProposals}</span>` : ''}
          </button>`;
        }).join('')}
      </div>
      <div class="dv2-channel-right">
        <button type="button" class="dv2-btn-ghost sm" data-mx-act="add-account">${icon('add')} 新增账号</button>
      </div>
    </div>`;

    if (!acc) {
      return `<div class="dv2-shell">${pillBar}<section class="dv2-card"><div class="mx-empty"><p>还没有账号，点击右上角「新增账号」开始使用。</p></div></section></div>`;
    }

    const accBp = browserProfileInfo(acc.id);
    const pName = platforms[acc.platform]?.name || acc.platform;
    const isSyncing = mx.syncingAccountId === acc.id;

    // Row 2: Calm Identity Card — ONLY 2 visible buttons + 1 quiet "更多 ▾" menu
    const accHeader = `<section class="dv2-card mx2-hero-card">
      <div class="mx2-hero-main">
        <div class="dv2-id-left">
          <div class="dv2-id-avatar">${renderAvatar(acc, false)}</div>
          <div class="dv2-id-meta">
            <div class="dv2-id-title-row">
              <h2>${e(acc.name)}</h2>
              <span class="dv2-online-pill ${accBp.loggedIn ? 'on' : 'warn'}">
                <span class="dv2-dot"></span>${accBp.loggedIn ? '已在线' : '未登录'}
              </span>
            </div>
            <div class="dv2-id-sub">${e(pName)} · ${e(acc.formats || '内容创作')}${acc.positioning ? ' · ' + e(acc.positioning.slice(0, 42)) : ''}</div>
          </div>
        </div>
        <div class="mx2-hero-actions">
          <button type="button" class="dv2-btn-dark" data-mx-act="run-learn" ${mx.learningBusy ? 'disabled' : ''}>
            ${icon('wand')} ${mx.learningBusy ? 'AI 学习中…' : 'AI 学习技巧'}
          </button>
          <button type="button" class="dv2-btn-ghost" data-mx-act="edit-account" data-key="${e(acc.id)}">账号设置</button>
          <details class="mx2-more-menu">
            <summary class="dv2-btn-ghost" aria-label="更多操作">更多 ▾</summary>
            <div class="mx2-more-popover">
              ${accBp.loggedIn
                ? `<button type="button" data-mx-act="sync-account-data" data-key="${e(acc.id)}" ${isSyncing ? 'disabled' : ''}>${icon('refresh')} ${isSyncing ? '正在同步…' : '同步最新数据'}</button>
                   <button type="button" data-mx-act="launch-browser" data-key="${e(acc.id)}">${icon('external')} 打开创作者后台</button>`
                : `<button type="button" data-mx-act="open-login-guide" data-key="${e(acc.id)}">${icon('external')} 登录账号窗口</button>`}
              <button type="button" data-mx-act="mine-comments">${icon('search')} 挖评论痛点</button>
              ${acc.platform === 'dy' ? `<div class="mx2-more-sep"></div>
              <button type="button" data-dycli-act="sync-account" data-key="${e(acc.id)}">${icon('refresh')} 抖音官方 CLI 同步</button>
              <button type="button" data-dycli-act="open-comments">${icon('file')} 抖音官方评论互动</button>` : ''}
              <div class="mx2-more-sep"></div>
              <button type="button" data-mx-act="import-pub">${icon('file')} 粘贴表格批量导入</button>
              <button type="button" data-mx-act="add-pub">${icon('add')} 手动录入发布样本</button>
            </div>
          </details>
        </div>
      </div>
      <div class="mx2-stat-line">
        <span>粉丝 <b>${fmtNum(acc.followers_count || 0)}</b></span>
        <span>已归档 <b>${stats.count}</b> 篇</span>
        <span>播放中位 <b>${fmtNum(stats.median_views)}</b></span>
        <span>互动率 <b>${stats.median_deep_rate !== null ? stats.median_deep_rate + '%' : '—'}</b></span>
        <span>生效技巧 <b>${(mem.skills || []).length}</b> 条</span>
      </div>
    </section>`;

    // Row 3: Clean 3-Tab Switcher (制作技巧 / 人设与禁区 / 发布样本)
    const activeTab = ['skills', 'persona', 'publications'].includes(mx.subTab) ? mx.subTab : 'skills';
    const segTabs = `<div class="mx2-tab-bar">
      <button type="button" class="mx2-tab ${activeTab === 'skills' ? 'active' : ''}" data-mx-act="subtab" data-key="skills">
        制作技巧 <span class="mx2-tab-num">${(mem.skills || []).length}${pendingProps.length ? ` +${pendingProps.length}` : ''}</span>
      </button>
      <button type="button" class="mx2-tab ${activeTab === 'persona' ? 'active' : ''}" data-mx-act="subtab" data-key="persona">
        人设与禁区
      </button>
      <button type="button" class="mx2-tab ${activeTab === 'publications' ? 'active' : ''}" data-mx-act="subtab" data-key="publications">
        发布样本 <span class="mx2-tab-num">${mx.publications.length}</span>
      </button>
    </div>`;

    let tabBody = '';
    if (activeTab === 'skills') {
      const insightBanner = mx.lastLearnResult ? `<section class="dv2-card mx2-insight-card">
        <div class="mx2-insight-tag">本轮 AI 复盘结论</div>
        <p>${e(mx.lastLearnResult.analysis_summary || '')}</p>
        ${mx.lastLearnResult.next_experiment ? `<small>建议下期验证：${e(mx.lastLearnResult.next_experiment)}</small>` : ''}
      </section>` : '';

      const pendingSection = pendingProps.length ? `<section class="dv2-card mx2-pending-card">
        <div class="dv2-card-head">
          <div class="dv2-card-head-left">
            <h3>待确认的新技巧</h3>
            <span class="dv2-soft-badge">${pendingProps.length} 条建议</span>
          </div>
        </div>
        <div class="mx2-list">
          ${pendingProps.map(prop => `<article class="mx2-row pending">
            <div class="mx2-row-top">
              <div class="mx2-row-title">
                <strong>${e(prop.title)}</strong>
                <span class="dv2-soft-badge">${e(prop.category || '技巧')}</span>
              </div>
              <div class="mx2-row-acts">
                <button type="button" class="dv2-btn-dark sm" data-mx-act="approve-prop" data-key="${e(prop.id)}">采纳</button>
                <button type="button" class="mx2-text-btn" data-mx-act="edit-approve-prop" data-key="${e(prop.id)}">微调</button>
                <button type="button" class="mx2-text-btn muted" data-mx-act="reject-prop" data-key="${e(prop.id)}">忽略</button>
              </div>
            </div>
            <p class="mx2-row-desc">${e(prop.summary)}${prop.evidence_summary ? ' · ' + e(prop.evidence_summary) : ''}</p>
            <details class="mx2-fold"><summary>查看详情</summary><div class="mx-prose">${e(prop.content)}</div></details>
          </article>`).join('')}
        </div>
      </section>` : '';

      const activeSkills = (mem.skills || []).length
        ? `<div class="mx2-list">${(mem.skills || []).map(sk => {
            const vf = verifyMap[sk.name];
            return `<article class="mx2-row">
              <div class="mx2-row-top">
                <div class="mx2-row-title">
                  <strong>${e(sk.name)}</strong>
                  <span class="mx2-ver">v${sk.version}</span>
                  ${vf ? `<span class="mx2-verdict ${vf.verdict.includes('有效') ? 'ok' : vf.verdict.includes('偏弱') ? 'warn' : ''}">${e(vf.verdict)} ${vf.wins}/${vf.uses}</span>` : ''}
                </div>
                <div class="mx2-row-acts">
                  <button type="button" class="mx2-text-btn" data-mx-act="edit-skill" data-key="${e(sk.skill_id)}">编辑</button>
                  <button type="button" class="mx2-text-btn danger" data-mx-act="delete-skill" data-key="${e(sk.skill_id)}" data-ver="${e(sk.version)}">删除</button>
                </div>
              </div>
              ${sk.description ? `<p class="mx2-row-desc">${e(sk.description)}</p>` : ''}
              <details class="mx2-fold"><summary>展开规则全文</summary><div class="mx-prose">${e(sk.content || '')}</div></details>
            </article>`;
          }).join('')}</div>`
        : `<div class="mx-empty">
            <p>还没有沉淀专属技巧。点右上角「AI 学习技巧」自动提炼，或手动新建一条经验。</p>
          </div>`;

      tabBody = insightBanner + pendingSection +
        `<section class="dv2-card">
          <div class="dv2-card-head">
            <div class="dv2-card-head-left">
              <h3>已生效技巧</h3>
              <span class="dv2-soft-badge">创作时自动遵守</span>
            </div>
            <button type="button" class="dv2-btn-ghost sm" data-mx-act="new-skill">${icon('add')} 新建技巧</button>
          </div>
          ${activeSkills}
        </section>`;
    } else if (activeTab === 'persona') {
      const rawPersona = String(mem.persona || acc.persona_rules || '')
        .replace(/小红书\s*1\s*号/g, acc.name)
        .replace(/状态：\s*active/gi, '状态：运营中');
      tabBody = `<section class="dv2-card">
        <div class="dv2-card-head">
          <div class="dv2-card-head-left">
            <h3>账号人设、口吻与禁区</h3>
            <span class="dv2-soft-badge">写稿自动带入</span>
          </div>
          <button type="button" class="dv2-btn-ghost sm" data-mx-act="edit-persona">${icon('edit')} 编辑人设</button>
        </div>
        ${renderStructuredMarkdown(rawPersona)}
        <details class="mx2-fold" style="margin-top:14px">
          <summary>底层长期记忆（${(mem.atomics || []).length} 条原子经验 · ${historyProps.length} 条历史记录）</summary>
          <div style="margin-top:10px">
            ${(mem.atomics || []).length ? (mem.atomics || []).map(a => `<p class="mx-subtle" style="margin:4px 0">• ${e(a.content || '')}</p>`).join('') : '<p class="mx-subtle">随着持续录入发布样本，AI 会自动沉淀长期经验。</p>'}
            ${historyProps.length ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid #f1f5f9">${historyProps.slice(0, 8).map(h => `<p class="mx-subtle" style="margin:3px 0">${tag(h.status === 'approved' ? '已采纳' : '已忽略', h.status === 'approved' ? 'green' : '')} ${e(h.title)}</p>`).join('')}</div>` : ''}
          </div>
        </details>
      </section>`;
    } else {
      const pubList = mx.publications.length
        ? `<div class="mx2-list">${mx.publications.map(p => `<article class="mx2-row">
            <div class="mx2-row-top">
              <div class="mx2-row-title">
                <strong>${e(p.title)}</strong>
                ${tierBadge(p.tier, p.relative_score)}
                ${p.viral_ratio !== null ? `<span class="mx-viral-pill" title="计算口径：${e(p.viral_basis || '')}">爆款比 ${p.viral_ratio}%</span>` : ''}
              </div>
              <div class="mx2-row-acts">
                ${p.published_at ? `<span class="mx2-date">${e(String(p.published_at).slice(0, 10))}</span>` : ''}
                <button type="button" class="mx2-text-btn" data-mx-act="edit-pub" data-key="${e(p.id)}">编辑</button>
                <button type="button" class="mx2-text-btn danger" data-mx-act="delete-pub" data-key="${e(p.id)}">删除</button>
              </div>
            </div>
            <div class="mx2-pub-metrics">
              <span>观看 <b>${fmtNum(p.views)}</b></span>
              <span>赞 <b>${fmtNum(p.likes)}</b></span>
              <span>评 <b>${fmtNum(p.comments)}</b></span>
              <span>藏 <b>${fmtNum(p.saves)}</b></span>
              <span>涨粉 <b>${fmtNum(p.followers)}</b></span>
              ${p.deep_rate !== null ? `<span>互动率 <b>${p.deep_rate}%</b></span>` : ''}
            </div>
            ${p.hook ? `<p class="mx2-row-desc"><strong>开头：</strong>${e(p.hook)}</p>` : ''}
          </article>`).join('')}</div>`
        : `<div class="mx-empty">
            <p>还没有发布样本。同步数据或点击右上角录入作品，系统会自动计算爆款比。</p>
          </div>`;

      tabBody = `<section class="dv2-card">
        <div class="dv2-card-head">
          <div class="dv2-card-head-left">
            <h3>发布样本</h3>
            <span class="dv2-soft-badge">${mx.publications.length} 篇</span>
          </div>
          <div class="inline">
            <button type="button" class="dv2-btn-ghost sm" data-mx-act="import-pub">导入表格</button>
            <button type="button" class="dv2-btn-dark sm" data-mx-act="add-pub">${icon('add')} 录入作品</button>
          </div>
        </div>
        ${pubList}
      </section>`;
    }

    return `<div class="dv2-shell">${pillBar}${accHeader}${segTabs}${tabBody}</div>`;
  };

  // =========================================================================
  // 5. STUDIO UPGRADE: Unified Single Account Context + Micro-Tools + Single Primary CTA
  // =========================================================================
  function currentStudioDraft() {
    const p = projectOf(state.selected);
    if (!p) return { p: null, field: 'script', title: '', body: '' };
    const field = state.studioTab === 'post' ? 'post' : state.studioTab === 'article' ? 'article' : 'script';
    return { p, field, title: p.title || '', body: p[field] || '' };
  }

  const origStudioView = views.studio;
  views.studio = function enhancedStudioView() {
    const p = projectOf(state.selected);
    const activeAccId = (p && memory.scopes.get(p.creationKey)) || mx.selectedAccount || accounts[0]?.id || '';
    if (p && activeAccId && !memory.scopes.get(p.creationKey)) {
      memory.scopes.set(p.creationKey, activeAccId);
    }
    const acc = accounts.find(a => a.id === activeAccId) || accounts[0];
    const skCount = mx.accountSkillCounts[activeAccId];
    const activeExp = (mx.overview?.experimentsByAccount?.[activeAccId] || []).find(x => x.status === 'active');
    const bar = `<div class="mx-studio-bar mx-pipeline-bar">
      <div class="mx-studio-row">
        <div class="mx-studio-group">
          ${renderAvatar(acc, true)}
          <span class="mx-subtle" style="font-weight:600;color:#111827">创作账号</span>
          <select id="mx-studio-acc-select" data-mx-studio-acc>
            ${accounts.map(a => `<option value="${e(a.id)}" ${a.id === activeAccId ? 'selected' : ''}>${e(platforms[a.platform]?.name || a.platform)} · ${e(a.name)}</option>`).join('')}
          </select>
          <span class="mx-pill-ok">${typeof skCount === 'number' ? `✓ 已绑定 ${skCount} 条专属技巧` : '✓ 创作记忆同步中'}</span>
        </div>
        <span class="mx-subtle">${acc?.platform === 'xhs' ? '小红书规范 · 标题 ≤20 字 · 竖图 3:4' : acc?.platform === 'dy' ? '抖音规范 · 标题 ≤30 字 · 前 3 秒抛冲突' : '视频号规范 · 标题 ≤30 字 · 适合转发分享'}</span>
      </div>
      ${activeExp ? `<div class="mx-studio-exp-banner">
        <span><strong>进行中对照实验（${e(activeExp.title)}）：</strong>唯一改动 = ${e(activeExp.single_change)} · 成功标准 = ${e(activeExp.success_criteria)}</span>
        <span class="mx-subtle">保持单一变量</span>
      </div>` : ''}
      <div class="mx-pipe-steps">
        <div class="mx-pipe-step current">
          <div class="mx-pipe-head"><span class="mx-pipe-num">01</span><strong>初稿与合规</strong></div>
          <div class="mx-pipe-actions">
            <button type="button" class="mx-chip-btn" data-mx-act="tool-banned-words">${icon('checklist')} 违禁词速查</button>
          </div>
        </div>
        <span class="mx-pipe-sep">→</span>
        <div class="mx-pipe-step accent">
          <div class="mx-pipe-head"><span class="mx-pipe-num">02</span><strong>三版改写与打分</strong></div>
          <div class="mx-pipe-actions">
            <button type="button" class="mx-chip-btn solid-accent" data-nx-act="open-rewrite">${icon('wand')} AI 改写质检台</button>
            <button type="button" class="mx-chip-btn" data-mx-act="tool-deai">快捷去 AI 味</button>
          </div>
        </div>
        <span class="mx-pipe-sep">→</span>
        <div class="mx-pipe-step">
          <div class="mx-pipe-head"><span class="mx-pipe-num">03</span><strong>视觉套图与预览</strong></div>
          <div class="mx-pipe-actions">
            <button type="button" class="mx-chip-btn accent" data-card-act="open-studio">${icon('layout')} 一键做小红书套图</button>
            <button type="button" class="mx-chip-btn" data-mx-act="tool-phone-preview">手机双封面</button>
          </div>
        </div>
        <span class="mx-pipe-sep">→</span>
        <div class="mx-pipe-step">
          <div class="mx-pipe-head"><span class="mx-pipe-num">04</span><strong>安全分发与复盘</strong></div>
          <div class="mx-pipe-actions">
            <button type="button" class="mx-chip-btn accent" data-dycli-act="open-publish">${icon('send')} 抖音官方直发</button>
            <button type="button" class="mx-chip-btn" data-mx-act="send-to-ext-queue">同步助手</button>
            <button type="button" class="mx-chip-btn" data-mx-act="archive-current-draft">${icon('check')} 归档</button>
          </div>
        </div>
      </div>
    </div>`;
    return bar + `<div class="mx-studio-legacy-wrap">${origStudioView()}</div>`;
  };

  // =========================================================================
  // 5B. BENCHMARK TRACKER VIEW (Part 3: Master-Detail + 4-Col Works Wall + Deep Breakdown)
  // =========================================================================
  function renderCrawlerPanel() {
    const cs = mx.crawlerStatus || {};
    const jobs = cs.jobs || [];
    const pre = mx.crawlerPrefill || {};
    const defPlat = pre.platform || 'xhs';
    const defType = pre.crawler_type || 'search';
    const defTarget = pre.target || '';
    const defTargetBm = pre.target_benchmark_id || '';
    const statusMap = {
      running: ['采集中', 'blue'],
      queued: ['排队中', 'blue'],
      succeeded: ['已完成', 'green'],
      failed: ['失败', 'peach'],
      cancelled: ['已停止', ''],
      interrupted: ['已中断', ''],
    };

    const browserOptions = [
      ...accounts.map(a => {
        const bp = browserProfileInfo(a.id);
        const stateTxt = bp.running ? '窗口运行中' : (bp.loggedIn ? '已登录' : '未登录');
        return `<option value="profile:${e(a.id)}" ${pre.browserValue === 'profile:' + a.id ? 'selected' : ''}>SoloPress 窗口 · ${e(a.name)}（${e(platforms[a.platform]?.name || a.platform)} · ${stateTxt}）</option>`;
      }),
      `<option value="existing:9222" ${!accounts.length || pre.browserValue === 'existing:9222' ? 'selected' : ''}>本机已有 Chrome 远程调试（端口 9222${cs.defaultCdp9222Ready ? ' · 已就绪' : ''}）</option>`,
      `<option value="managed:0" ${pre.browserValue === 'managed:0' ? 'selected' : ''}>MediaCrawler 自动启动新 Chrome 窗口</option>`,
    ].join('');

    const bmTargetOptions = `<option value="">按采集作者自动建档 / 归档</option>` +
      mx.benchmarks.map(b => `<option value="${e(b.id)}" ${defTargetBm === b.id ? 'selected' : ''}>归入「${e(b.name)}」（${e(b.platformName)}）</option>`).join('');

    const jobRows = jobs.length
      ? jobs.slice(0, 6).map(j => {
          const [stLabel, stColor] = statusMap[j.status] || [j.status, ''];
          const imp = j.importSummary;
          const impText = imp
            ? `已入库 ${imp.importedWorks} 篇作品 · ${imp.matchedComments} 条评论`
            : (j.status === 'running' ? (j.lastLog || '正在采集中…') : (j.error || j.lastLog || ''));
          return `<div class="mx-crawler-job">
            <div class="mx-item-head" style="gap:8px">
              <div class="mx-item-title">
                ${tag(j.platformName || j.platform)}
                ${tag(j.crawlerType === 'search' ? '关键词' : j.crawlerType === 'creator' ? '博主主页' : '单帖详情', 'blue')}
                <strong style="font-size:13px">${e(j.target || j.id)}</strong>
                ${tag(stLabel, stColor)}
              </div>
              <div class="inline">
                ${(j.status === 'running' || j.status === 'queued')
                  ? `<button type="button" class="button mx-danger-btn" style="min-height:28px;padding:3px 9px;font-size:12px" data-mx-act="crawler-cancel" data-key="${e(j.id)}">停止</button>`
                  : `<button type="button" class="button" style="min-height:28px;padding:3px 9px;font-size:12px" data-mx-act="crawler-reimport" data-key="${e(j.id)}">重新入库</button>`}
                <button type="button" class="button" style="min-height:28px;padding:3px 9px;font-size:12px" data-mx-act="crawler-logs" data-key="${e(j.id)}">日志</button>
              </div>
            </div>
            <p class="mx-subtle" style="margin:5px 0 0;font-size:12px">${e(j.browserLabel || '')}${impText ? ' · ' + e(impText) : ''}</p>
          </div>`;
        }).join('')
      : `<p class="mx-subtle" style="margin:8px 0 0;font-size:12.5px">还没有运行过采集任务。提交上方表单后会自动后台运行，完成后将作品与高赞评论写入对标库。</p>`;

    return `<section class="mx-card mx-crawler-panel">
      <div class="mx-card-head" style="margin-bottom:8px">
        <div class="mx-item-title">
          <h3 style="margin:0">MediaCrawler 多平台在线采集</h3>
          ${tag(cs.available ? '引擎就绪' : '未配置路径', cs.available ? 'green' : 'peach')}
          ${cs.runningCount ? tag(`运行中 ${cs.runningCount}`, 'blue') : ''}
        </div>
        <button type="button" class="button" style="min-height:28px;padding:3px 10px;font-size:12px" data-mx-act="bm-toggle-crawler">收起面板</button>
      </div>
      ${cs.available
        ? `<form data-mx-form="crawler-start" class="mx-crawler-form">
            <div class="mx-crawler-grid">
              <label class="field"><span>采集平台</span>
                <select name="platform">
                  <option value="xhs" ${defPlat === 'xhs' ? 'selected' : ''}>小红书 (xhs)</option>
                  <option value="dy" ${defPlat === 'dy' ? 'selected' : ''}>抖音 (dy)</option>
                  <option value="bili" ${defPlat === 'bili' ? 'selected' : ''}>B 站 (bili)</option>
                  <option value="ks" ${defPlat === 'ks' ? 'selected' : ''}>快手 (ks)</option>
                  <option value="zhihu" ${defPlat === 'zhihu' ? 'selected' : ''}>知乎 (zhihu)</option>
                  <option value="wb" ${defPlat === 'wb' ? 'selected' : ''}>微博 (wb)</option>
                  <option value="tieba" ${defPlat === 'tieba' ? 'selected' : ''}>贴吧 (tieba)</option>
                </select>
              </label>
              <label class="field"><span>采集模式</span>
                <select name="crawler_type">
                  <option value="search" ${defType === 'search' ? 'selected' : ''}>关键词搜索（爆款选题）</option>
                  <option value="creator" ${defType === 'creator' ? 'selected' : ''}>博主主页（全量对标）</option>
                  <option value="detail" ${defType === 'detail' ? 'selected' : ''}>指定作品链接 / ID（单篇拆解）</option>
                </select>
              </label>
              <label class="field"><span>复用浏览器窗口（CDP）</span>
                <select name="browser_choice">${browserOptions}</select>
              </label>
              <label class="field"><span>最大采集篇数</span>
                <input name="max_notes" type="number" min="1" max="60" value="15">
              </label>
            </div>
            <div class="mx-crawler-grid-2">
              <label class="field"><span>关键词 / 作品链接 / 博主主页链接（多条用逗号或换行分隔）</span>
                <input name="target" value="${e(defTarget)}" placeholder="例如：职场向上管理,AI副业 或 粘贴小红书/抖音作品或博主链接" required>
              </label>
              <label class="field"><span>入库归属</span>
                <select name="target_benchmark_id">${bmTargetOptions}</select>
              </label>
            </div>
            <div class="mx-crawler-opts">
              <label class="mx-check"><input type="checkbox" name="get_comment" checked><span>同时抓取评论（供评论痛点挖掘）</span></label>
              <label class="mx-check"><input type="checkbox" name="get_sub_comment"><span>抓二级回复</span></label>
              <label class="mx-check"><input type="checkbox" name="get_media"><span>下载封面/视频素材</span></label>
              <label class="mx-check"><input type="checkbox" name="auto_import" checked><span>完成后自动入对标库</span></label>
              <div style="margin-left:auto" class="inline">
                <button type="submit" class="button primary" ${mx.crawlerStarting ? 'disabled' : ''}>${icon('search')} ${mx.crawlerStarting ? '启动中…' : '开始采集'}</button>
              </div>
            </div>
            <p class="mx-subtle" style="margin:6px 0 0;font-size:12px">安全提示：高频关键词搜索建议优先选用单独的采集小号窗口，避免与主力发稿号混用；如所选 SoloPress 窗口未打开，系统会自动拉起该独立窗口。</p>
          </form>
          <div class="mx-crawler-jobs">
            <div class="mx-card-head" style="margin:12px 0 6px"><strong style="font-size:13px">最近采集任务（${jobs.length}）</strong></div>
            ${jobRows}
          </div>`
        : `<div class="mx-empty" style="padding:14px">
            <p>本机尚未配置 MediaCrawler 路径，请先前往「设置 → MediaCrawler 采集引擎」填写目录。</p>
            ${action('去设置配置路径', 'settings', 'settings', 'primary')}
          </div>`}
    </section>`;
  }

  views.benchmark = function benchmarkTrackerView() {
    const list = mx.benchmarks.filter(b => mx.bmFilter === 'all' || b.platform === mx.bmFilter);
    const detail = mx.selectedBenchmarkDetail && list.some(b => b.id === mx.selectedBenchmarkDetail.id)
      ? mx.selectedBenchmarkDetail
      : null;
    const runningCrawls = Number(mx.crawlerStatus?.runningCount || 0);

    const topBar = `<form data-mx-form="quick-benchmark" class="mx-bm-bar">
      <select name="platform">
        <option value="">自动识别平台</option>
        <option value="dy">抖音</option>
        <option value="xhs">小红书</option>
        <option value="wx">视频号</option>
        <option value="bili">B 站</option>
        <option value="ks">快手</option>
        <option value="zhihu">知乎</option>
      </select>
      <input name="url" placeholder="粘贴抖音 / 小红书 / B站博主主页链接或分享口令" required>
      <input name="name" placeholder="博主昵称（选填）" style="max-width:170px;min-width:130px;flex:0 1 160px">
      <button type="submit" class="button primary">${icon('add')} 追踪博主</button>
      <button type="button" class="button ${mx.crawlerPanelOpen || runningCrawls ? 'mx-orange-btn' : 'mx-ai-soft'}" data-mx-act="bm-toggle-crawler">${icon('search')} ${runningCrawls ? `采集中（${runningCrawls}）` : 'MediaCrawler 采集'}</button>
      <button type="button" class="button" data-mx-act="bm-import-local">${icon('folder')} 导入本机采集/拆解</button>
    </form>`;

    const extraPlats = [];
    if (mx.benchmarks.some(b => b.platform === 'ks')) extraPlats.push(['ks', '快手']);
    if (mx.benchmarks.some(b => b.platform === 'zhihu')) extraPlats.push(['zhihu', '知乎']);
    if (mx.benchmarks.some(b => b.platform === 'wb')) extraPlats.push(['wb', '微博']);
    if (mx.benchmarks.some(b => b.platform === 'tieba')) extraPlats.push(['tieba', '贴吧']);
    const filterBtns = [['all', '全部'], ['dy', '抖音'], ['xhs', '小红书'], ['wx', '视频号'], ['bili', 'B站'], ...extraPlats]
      .map(([k, l]) => `<button type="button" class="mx-chip-btn ${mx.bmFilter === k ? 'accent' : ''}" data-mx-act="bm-filter" data-key="${k}">${l}</button>`).join('');

    const leftCol = `<section class="mx-card">
      <div class="mx-card-head"><h3>追踪目录（${list.length}）</h3></div>
      <div class="mx-bm-filter-row">${filterBtns}</div>
      ${list.length
        ? list.map(b => `<button type="button" class="mx-bm-list-item ${b.id === mx.selectedBenchmarkId ? 'active' : ''}" data-mx-act="bm-select" data-key="${e(b.id)}">
            <div>
              <strong style="display:block;font-size:13.5px;color:#111827">${e(b.name)}</strong>
              <small class="mx-subtle">${e(b.platformName)} · ${b.workCount || 0} 篇 · 粉 ${fmtNum(b.followers || 0)}${b.maxRatio ? ` · 最高 ${b.maxRatio}x` : ''}</small>
            </div>
            ${b.hitCount ? `<span class="mx-pill-hot">黑马 ${b.hitCount}</span>` : (b.breakdown_report ? tag('已拆解', 'green') : '')}
          </button>`).join('')
        : `<div class="mx-empty"><p>还没有追踪对标博主</p><button type="button" class="button" data-mx-act="bm-import-local">导入本机拆解卡</button></div>`}
    </section>`;

    let rightCol = `<section class="mx-card"><div class="mx-empty">
      <p>在左侧选择一位对标博主，或点击顶部「MediaCrawler 采集」自动抓爆款与评论，也可以安装「SoloPress 同步助手」在浏览时一键收录。</p>
    </div></section>`;

    if (detail) {
      const works = detail.works || [];
      const bmCommentCount = works.filter(w => String(w.top_comments || '').trim()).length;
      const cleanBio = String(detail.bio || '暂无简介').replace(/content-memory\.sqlite3/gi, '本机对标知识库');
      const worksWall = works.length
        ? `<div class="mx-works-wall">${works.map(w => `<article class="mx-work-tile">
            <div class="mx-work-cover">
              ${w.cover_url
                ? `<img src="${e(w.cover_url)}" alt="${e(w.title)}">`
                : `<div class="mx-work-cover-placeholder">${icon('file')}<span>无封面缩略图</span></div>`}
              <span class="mx-work-badge">赞 ${fmtNum(w.likes ?? 0)}${w.like_follower_ratio ? ` · ${w.like_follower_ratio}x` : ''}</span>
            </div>
            <div class="mx-work-info">
              <strong title="${e(w.title)}">${e(w.title)}</strong>
              <div class="mx-subtle">播 ${fmtNum(w.views)} · 评 ${fmtNum(w.comments)} · 藏 ${fmtNum(w.saves)}</div>
              <div class="mx-work-actions">
                <button type="button" class="button" style="min-height:28px;padding:3px 9px;font-size:12px" data-mx-act="bm-view-work" data-key="${e(w.id)}">${w.top_comments ? '正文/评论' : '看逐字稿'}</button>
                ${w.top_comments ? `<button type="button" class="button mx-ai-soft" style="min-height:28px;padding:3px 8px;font-size:12px" data-mx-act="bm-mine-work-comments" data-key="${e(w.id)}">挖痛点</button>` : ''}
                <button type="button" class="button mx-danger-btn" style="min-height:28px;padding:3px 9px;font-size:12px" data-mx-act="bm-del-work" data-key="${e(w.id)}">删除</button>
              </div>
            </div>
          </article>`).join('')}</div>`
        : `<div class="mx-empty" style="margin-top:12px"><p>暂无收录作品。点右上角「采集作品」用 MediaCrawler 自动抓取，或手动录入代表作。</p></div>`;

      const reportBody = detail.breakdown_report
        ? `<div class="mx-prose" style="max-height:460px">${e(detail.breakdown_report)}</div>`
        : `<div class="mx-empty" style="margin-top:12px"><p>还没有生成深度拆解报告。点上方「深度拆解博主」，AI 会自动总结他的标题公式、前 3 秒套路，并生成一条可采纳进你账号的制作技巧。</p></div>`;

      rightCol = `<section class="mx-card">
        <div class="mx-item-head" style="margin-bottom:12px">
          <div>
            <h2 style="margin:0 0 4px;font-size:17px">${e(detail.name)} ${tag(detail.platformName)} ${detail.followers ? tag('粉丝 ' + fmtNum(detail.followers), 'green') : ''}</h2>
            <p class="mx-subtle" style="margin:0">${e(cleanBio)}${detail.url ? `<a class="mx-link-pill" href="${e(detail.url)}" target="_blank" rel="noopener noreferrer">${icon('external')} 打开主页</a>` : ''}</p>
          </div>
          <div class="inline">
            ${['xhs', 'dy', 'bili', 'ks', 'wb', 'tieba', 'zhihu'].includes(detail.platform)
              ? `<button type="button" class="button" data-mx-act="bm-crawl-this" data-key="${e(detail.id)}">${icon('search')} 采集作品</button>`
              : ''}
            ${bmCommentCount > 0
              ? `<button type="button" class="button" data-mx-act="bm-mine-bm-comments" data-key="${e(detail.id)}">${icon('wand')} 挖评论痛点（${bmCommentCount}篇）</button>`
              : ''}
            <button type="button" class="button" data-mx-act="bm-add-work">${icon('add')} 录入代表作</button>
            <button type="button" class="button mx-ai-soft" data-mx-act="bm-breakdown" ${mx.bmBreakdownBusy ? 'disabled' : ''}>${icon('wand')} ${mx.bmBreakdownBusy ? '正在深度拆解…' : '深度拆解博主'}</button>
            <button type="button" class="button mx-danger-btn" data-mx-act="bm-del" data-key="${e(detail.id)}">删除</button>
          </div>
        </div>
        <div class="mx-seg" style="margin-bottom:10px">
          <button type="button" class="${mx.bmSubTab === 'works' ? 'active' : ''}" data-mx-act="bm-subtab" data-key="works">作品集合（${works.length}）</button>
          <button type="button" class="${mx.bmSubTab === 'report' ? 'active' : ''}" data-mx-act="bm-subtab" data-key="report">深度拆解报告</button>
        </div>
        ${mx.bmSubTab === 'works' ? worksWall : reportBody}
      </section>`;
    }

    const modeSwitch = `<div class="mx-seg" style="margin-bottom:14px">
      <button type="button" class="${mx.bmMainMode === 'radar' ? 'active' : ''}" data-mx-act="bm-main-mode" data-key="radar">低粉爆款赞粉比雷达</button>
      <button type="button" class="${mx.bmMainMode === 'monid' ? 'active' : ''}" data-mx-act="bm-main-mode" data-key="monid">跨平台爆款选题（免费扒）</button>
      <button type="button" class="${mx.bmMainMode === 'creators' ? 'active' : ''}" data-mx-act="bm-main-mode" data-key="creators">博主档案库（${mx.benchmarks.length}）</button>
    </div>`;

    if (mx.bmMainMode === 'monid' && window.__mxMonid?.renderView) {
      return modeSwitch + window.__mxMonid.renderView();
    }

    const mainBody = mx.bmMainMode === 'radar' && window.__mxNext?.renderRadarView
      ? window.__mxNext.renderRadarView()
      : `<div class="mx-bm-split">${leftCol}${rightCol}</div>`;

    return dateBanner('对标追踪 & 低粉爆款雷达', '按赞粉比锁定小号也能跑出自然流的真爆款，一键采集评论痛点并送入 AI 改写质检台或套图工坊。') +
      modeSwitch +
      topBar +
      (mx.crawlerPanelOpen || runningCrawls ? renderCrawlerPanel() : '') +
      mainBody;
  };

  // =========================================================================
  // 6. CALM 2-COLUMN SETTINGS V2 (Zero DevOps Clutter, Plain Language)
  // =========================================================================
  views.settings = function calmSettingsView() {
    const ov = mx.overview;
    const memOk = Boolean(ov?.memoryHealth?.available);
    const llm = ov?.llmStatus || { activeProvider: 'none', preferredProvider: 'auto', codex: {}, geminiCli: {} };
    const gcli = llm.geminiCli || {};
    const pref = llm.preferredProvider || 'auto';
    const bpMap = ov?.browserProfiles || {};
    const loggedCnt = Object.values(bpMap).filter(b => b.loggedIn).length;
    const totalCnt = accounts.length || 4;
    const tab = mx.settingsTab || 'ai';

    const navItems = [
      { id: 'ai', label: 'AI 模型', sub: llm.activeProvider !== 'none' ? '已就绪' : '待配置' },
      { id: 'platforms', label: '平台与账号', sub: `已登录 ${loggedCnt}/${totalCnt}` },
      { id: 'crawler', label: '爆款采集', sub: mx.crawlerStatus?.available ? '已就绪' : '未配置' },
      { id: 'data', label: '数据与备份', sub: memOk ? '记忆正常' : '离线' },
    ];

    let panelHtml = '';
    if (tab === 'ai') {
      const activeName = llm.activeProvider === 'codex'
        ? `ChatGPT / Codex 订阅${llm.codex?.account?.email ? '（' + llm.codex.account.email + '）' : ''}`
        : llm.activeProvider === 'api'
          ? `自定义 API（${llm.apiModel}）`
          : llm.activeProvider === 'gemini_cli'
            ? `官方 Gemini CLI`
            : '尚未配置可用模型';

      const prefLabels = [
        ['auto', '自动选择'],
        ['codex', '优先 Codex'],
        ['api', '优先自定义 API'],
      ];

      panelHtml = `<section class="setv2-panel">
        <div class="setv2-panel-head">
          <div>
            <h2>AI 创作模型</h2>
            <p class="mx-subtle">用于写初稿、改写打分、拆套图、深度复盘和爆款拆解，配置一个即可全站通用。</p>
          </div>
          <span class="${llm.activeProvider !== 'none' ? 'mx-pill-ok' : 'mx-pill-hot'}">${llm.activeProvider !== 'none' ? '✓ 运行正常' : '待配置'}</span>
        </div>

        <div class="setv2-status-banner">
          <span>当前正在使用：<strong>${e(activeName)}</strong></span>
          <div class="setv2-seg-mini">
            ${prefLabels.map(([k, l]) => `<button type="button" class="${pref === k ? 'active' : ''}" data-mx-act="set-llm-pref" data-key="${k}">${l}</button>`).join('')}
          </div>
        </div>

        <div class="setv2-list">
          <div class="setv2-row-wrap">
            <div class="setv2-row">
              <div class="setv2-row-info">
                <div class="setv2-row-title">
                  <strong>ChatGPT / Codex 订阅</strong>
                  ${llm.codex?.signedIn ? '<span class="mx-pill-ok">✓ 已登录</span>' : '<span class="tag">未登录</span>'}
                </div>
                <p class="setv2-row-desc">${llm.codex?.signedIn ? `当前账号：${e(llm.codex?.account?.email || '已授权')}，无需额外 API 费用。` : '直接登录已有 ChatGPT 订阅，免配置 API Key。'}</p>
              </div>
              <div class="setv2-row-act">${action(llm.codex?.signedIn ? '管理订阅' : '去登录', 'model-settings', 'settings', llm.codex?.signedIn ? '' : 'primary')}</div>
            </div>
          </div>

          <div class="setv2-row-wrap">
            <div class="setv2-row">
              <div class="setv2-row-info">
                <div class="setv2-row-title">
                  <strong>Gemini 4 / 自定义 API</strong>
                  ${llm.apiConfigured ? `<span class="mx-pill-ok">✓ ${e(llm.apiModel)}</span>` : '<span class="tag">未配置</span>'}
                </div>
                <p class="setv2-row-desc">填入 Google AI Studio 或其他兼容 API Key，可直接选用 <code>gemini-4-hydrogen</code> / <code>gemini-4-neon</code>。</p>
              </div>
              <div class="setv2-row-act">
                <button type="button" class="button" data-mx-act="fill-gemini-preset">${llm.apiConfigured ? '修改 API' : '配置 Gemini 4'}</button>
              </div>
            </div>
          </div>
        </div>

        <details class="setv2-advanced">
          <summary>高级选项：本地命令行模型（Gemini CLI）</summary>
          <div class="setv2-adv-body">
            <p class="mx-subtle" style="margin:0 0 8px">已安装本机 <code>gemini</code> v${e(gcli.version || '未知')}（${gcli.signedIn ? '已检测到本机凭据' : '未登录'}）。注：Google 个人账号 OAuth 已迁移至 Antigravity，仅企业版或搭配 API Key 可调用。</p>
            <div class="inline">
              <select class="mx-mini-select" data-mx-gcli-model aria-label="Gemini CLI 模型">
                <option value="" ${!llm.geminiModel ? 'selected' : ''}>auto（自动）</option>
                <option value="gemini-2.5-pro" ${llm.geminiModel === 'gemini-2.5-pro' ? 'selected' : ''}>gemini-2.5-pro</option>
                <option value="gemini-3.5-flash" ${llm.geminiModel === 'gemini-3.5-flash' ? 'selected' : ''}>gemini-3.5-flash</option>
                <option value="gemini-3.1-flash-lite" ${llm.geminiModel === 'gemini-3.1-flash-lite' ? 'selected' : ''}>gemini-3.1-flash-lite</option>
              </select>
              <button type="button" class="button" style="min-height:30px;padding:3px 10px;font-size:12px" data-mx-act="set-llm-pref" data-key="gemini_cli">设为优先</button>
              <button type="button" class="button" style="min-height:30px;padding:3px 10px;font-size:12px" data-mx-act="test-gemini-cli">测试连通</button>
            </div>
          </div>
        </details>
      </section>`;
    } else if (tab === 'platforms') {
      panelHtml = `<section class="setv2-panel">
        <div class="setv2-panel-head">
          <div>
            <h2>平台与账号连接</h2>
            <p class="mx-subtle">所有登录状态与数据都安全隔离保存在你自己的电脑上，支持国内与海外多平台账号。</p>
          </div>
        </div>

        <div class="setv2-list">
          <div class="setv2-row-wrap">
            <div class="setv2-row">
              <div class="setv2-row-info">
                <div class="setv2-row-title">
                  <strong>矩阵账号在线体检</strong>
                  <span class="${loggedCnt === totalCnt ? 'mx-pill-ok' : 'mx-pill-hot'}">已登录 ${loggedCnt} / ${totalCnt}</span>
                </div>
                <p class="setv2-row-desc">查看已启用国内与海外账号的登录是否有效，一键同步数据、重新登录或添加更多平台账号。</p>
              </div>
              <div class="setv2-row-act">
                <button type="button" class="button primary" data-mx-act="open-health-check">账号体检与登录</button>
              </div>
            </div>
          </div>

          ${window.__mxDyCli?.renderCompactSettingsRow ? window.__mxDyCli.renderCompactSettingsRow() : ''}

          <div class="setv2-row-wrap">
            <div class="setv2-row">
              <div class="setv2-row-info">
                <div class="setv2-row-title">
                  <strong>Chrome 同步助手扩展</strong>
                  <span class="mx-pill-ok">安全防封</span>
                </div>
                <p class="setv2-row-desc">在真实浏览器侧边栏一键把稿件安全填入小红书、抖音、视频号及 YouTube / TikTok / X / LinkedIn 等官方发布页。</p>
              </div>
              <div class="setv2-row-act">
                <button type="button" class="button" data-mx-act="open-ext-guide">安装指引</button>
              </div>
            </div>
          </div>
        </div>
      </section>`;
    } else if (tab === 'crawler') {
      const ok = Boolean(mx.crawlerStatus?.available);
      panelHtml = `<section class="setv2-panel">
        <div class="setv2-panel-head">
          <div>
            <h2>爆款与评论采集引擎</h2>
            <p class="mx-subtle">用于在「对标追踪」里批量抓取小红书、抖音、B站等平台的爆款作品和高赞评论。</p>
          </div>
          <span class="${ok ? 'mx-pill-ok' : 'mx-pill-hot'}">${ok ? '✓ 已就绪' : '待配置'}</span>
        </div>

        <div class="setv2-list">
          ${window.__mxMonid?.renderSettingsRow ? window.__mxMonid.renderSettingsRow() : ''}
          <div class="setv2-row-wrap">
            <div class="setv2-row">
              <div class="setv2-row-info">
                <div class="setv2-row-title"><strong>MediaCrawler 采集组件</strong></div>
                <p class="setv2-row-desc">${ok ? '本机采集环境正常，可直接去「对标追踪」一键启动关键词或博主主页采集。' : '尚未关联本机采集程序目录，请在下方高级设置中填写路径。'}</p>
              </div>
              <div class="setv2-row-act">${action('去对标雷达采集', 'benchmark', 'telescope', 'primary')}</div>
            </div>
          </div>
        </div>

        <details class="setv2-advanced" ${ok ? '' : 'open'}>
          <summary>高级选项：修改本地采集程序目录</summary>
          <div class="setv2-adv-body">
            <form data-mx-form="crawler-config" class="mx-bm-bar" style="margin-bottom:8px;box-shadow:none;background:#f8fafc">
              <input name="repo_dir" value="${e(mx.crawlerStatus?.configuredDir || mx.crawlerStatus?.repoDir || '')}" placeholder="留空自动检测，或填写 MediaCrawler 绝对路径">
              <button type="submit" class="button primary">保存路径</button>
            </form>
            <p class="mx-subtle" style="margin:0;font-size:12px">Python：${e(mx.crawlerStatus?.pythonBin || '未检测到')} · Node：${e(mx.crawlerStatus?.nodeBin || '未检测到')}</p>
          </div>
        </details>
      </section>`;
    } else {
      panelHtml = `<section class="setv2-panel">
        <div class="setv2-panel-head">
          <div>
            <h2>数据、记忆与备份</h2>
            <p class="mx-subtle">你的所有账号、草稿、复盘报告和专属技巧都存在这台电脑本地，安全不丢失。</p>
          </div>
        </div>

        <div class="setv2-list">
          <div class="setv2-row-wrap">
            <div class="setv2-row">
              <div class="setv2-row-info">
                <div class="setv2-row-title">
                  <strong>账号记忆大脑</strong>
                  <span class="${memOk ? 'mx-pill-ok' : 'mx-pill-hot'}">${memOk ? '✓ 在线' : '未连接'}</span>
                </div>
                <p class="setv2-row-desc">为每个账号独立记住人设、口吻、禁区和验证过的爆款技巧。</p>
              </div>
              <div class="setv2-row-act">
                <button type="button" class="button" data-mx-act="refresh">重新检测</button>
              </div>
            </div>
          </div>

          <div class="setv2-row-wrap">
            <div class="setv2-row">
              <div class="setv2-row-info">
                <div class="setv2-row-title"><strong>导出整库备份</strong></div>
                <p class="setv2-row-desc">把全部账号档案、历史数据、复盘、实验和草稿打包导出为单个 JSON 文件。</p>
              </div>
              <div class="setv2-row-act">
                <button type="button" class="button" data-mx-act="export-backup">导出备份</button>
              </div>
            </div>
          </div>

          <div class="setv2-row-wrap">
            <div class="setv2-row">
              <div class="setv2-row-info">
                <div class="setv2-row-title"><strong>从备份恢复</strong></div>
                <p class="setv2-row-desc">换电脑或重装后，导入之前保存的备份文件即可一键还原。</p>
              </div>
              <div class="setv2-row-act">
                <button type="button" class="button" data-mx-act="import-backup">选择备份文件</button>
              </div>
            </div>
          </div>
        </div>

        <details class="setv2-advanced">
          <summary>开发者诊断信息（本机端口与数据位置）</summary>
          <div class="mx-prose" style="margin-top:8px">记忆服务：http://127.0.0.1:8420（${memOk ? '运行中' : '未启动'}）
本地数据库：studio.sqlite3（本地数据目录）
Chrome 扩展：./chrome-extension
采集组件：${mx.crawlerStatus?.repoDir || '未检测到'}</div>
        </details>
      </section>`;
    }

    return `<div class="setv2-shell">
      <aside class="setv2-nav" aria-label="设置分组">
        <div class="setv2-nav-title">设置</div>
        ${navItems.map(item => `<button type="button" class="setv2-nav-btn ${tab === item.id ? 'active' : ''}" data-mx-act="settings-tab" data-key="${item.id}">
          <strong>${item.label}</strong>
          <small>${e(item.sub)}</small>
        </button>`).join('')}
      </aside>
      <div class="setv2-content">${panelHtml}</div>
    </div>`;
  };

  views.accounts = function calmAccountsView() {
    const rows = accounts.map(a => {
      const bp = browserProfileInfo(a.id);
      return `<div class="mx-item">
        <div class="mx-item-head">
          <div class="mx-home-acc-id">
            ${platformIcon(a.platform)}
            <div>
              <strong>${e(a.name)} ${tag(platforms[a.platform]?.name || a.platform)} ${browserStatusBadge(a.id)}</strong>
              <small>独立隔离目录：<code>chrome-profiles/${e(a.id)}</code>（与其他账号物理级 Cookie 隔离，双小红书可同时在线不挤号）</small>
            </div>
          </div>
          <div class="inline">
            <button type="button" class="button primary" data-mx-act="launch-browser" data-key="${e(a.id)}">${icon('external')} ${bp.running ? '新开标签页' : '打开专属浏览器'}</button>
            ${bp.running ? `<button type="button" class="button" data-mx-act="close-browser" data-key="${e(a.id)}">关闭窗口</button>` : ''}
            ${bp.initialized ? `<button type="button" class="button" data-mx-act="reset-browser" data-key="${e(a.id)}">清除登录态</button>` : ''}
          </div>
        </div>
      </div>`;
    }).join('');
    return dateBanner('多账号矩阵登录管理', '每个账号拥有独立的 Chrome 数据目录，直接点击下方对应账号的按钮即可单独打开，支持国内与海外平台多号同时在线。') +
      `<section class="mx-card" style="margin-bottom:16px">
        <div class="mx-card-head">
          <h2>多账号隔离浏览器控制台</h2>
          <div class="inline">
            <button type="button" class="button" data-mx-act="open-platform-picker">${icon('add')} 批量选择平台</button>
            <button type="button" class="button" data-mx-act="refresh">${icon('refresh')} 刷新在线状态</button>
          </div>
        </div>
        ${rows}
        ${renderLoginAddPlatformStrip()}
      </section>` +
      platformLoginCards() + platformSyncPanel();
  };

  // =========================================================================
  // 7. PATCH drawShell FOR SIDEBAR "更多工具" & TOPBAR STATUS
  // =========================================================================
  const origDrawShell = window.drawShell;
  window.drawShell = function patchedDrawShell() {
    origDrawShell();
    if (state.route === 'preview') {
      const bcStrong = document.querySelector('.topbar .breadcrumb strong');
      if (bcStrong) bcStrong.textContent = '手机预览 & 双封面';
    } else if (state.route === 'cards') {
      const bcStrong = document.querySelector('.topbar .breadcrumb strong');
      if (bcStrong) bcStrong.textContent = '小红书套图工坊';
    } else if (state.route === 'rewrite') {
      const bcStrong = document.querySelector('.topbar .breadcrumb strong');
      if (bcStrong) bcStrong.textContent = 'AI 改写与质检画布';
    }
    const navEl = document.querySelector('#sidebar .nav');
    if (navEl && !navEl.querySelector('.mx-more-nav')) {
      const isSecondaryActive = secondaryNavItems.some(([id]) => id === state.route);
      const moreHtml = `<details class="mx-more-nav" ${isSecondaryActive ? 'open' : ''}>
        <summary><span>更多工具</span><span class="mx-caret">▸</span></summary>
        <div style="margin-top:4px">${secondaryNavItems.map(([id, ic, label]) =>
          `<button class="nav-link" data-act="nav" data-key="${id}" type="button" ${state.route === id ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></button>`
        ).join('')}</div>
      </details>`;
      navEl.insertAdjacentHTML('beforeend', moreHtml);
    }
    const topActions = document.querySelector('.topbar .top-actions');
    if (topActions && !topActions.querySelector('.mx-topbar-status')) {
      const ov = mx.overview;
      const memOk = Boolean(ov?.memoryHealth?.available);
      const llm = ov?.llmStatus || { activeProvider: 'none' };
      const bpMap = ov?.browserProfiles || {};
      const loggedCnt = Object.values(bpMap).filter(b => b.loggedIn).length;
      const totalCnt = accounts.length || 4;
      const loginChipCls = (totalCnt > 0 && loggedCnt === totalCnt) ? 'ok' : (loggedCnt > 0 ? 'ochre' : 'warn');
      const statusHtml = `<div class="mx-topbar-status">
        <button type="button" class="mx-status-chip ${loginChipCls}" data-mx-act="open-health-check" title="点击进行全账号登录健康体检">
          <span class="mx-dot"></span><span>已登录 ${loggedCnt}/${totalCnt}</span>
        </button>
        <button type="button" class="mx-status-chip mx-status-secondary ${memOk ? 'ok' : 'warn'}" data-act="nav" data-key="matrix">
          <span class="mx-dot"></span><span>${memOk ? '记忆大脑在线' : '记忆库未启动'}</span>
        </button>
        <button type="button" class="mx-status-chip mx-status-secondary ${llm.activeProvider !== 'none' ? 'ok' : 'warn'}" data-act="model-settings">
          <span class="mx-dot"></span><span>${llm.activeProvider === 'gemini_cli' ? 'Gemini CLI 就绪' : llm.activeProvider === 'codex' ? 'Codex 就绪' : llm.activeProvider === 'api' ? 'API 就绪' : '配置大模型'}</span>
        </button>
      </div>`;
      topActions.insertAdjacentHTML('afterbegin', statusHtml);
    }
  };

  // =========================================================================
  // 8. DIALOGS (Accounts, Publications, Micro-Tools, Mobile Preview, Comment Miner)
  // =========================================================================
  function stopLoginGuideTimer() {
    if (mx.loginGuideTimer) {
      clearInterval(mx.loginGuideTimer);
      mx.loginGuideTimer = null;
    }
  }

  async function openLoginGuideDialog(accountId) {
    stopLoginGuideTimer();
    const acc = accounts.find(a => a.id === accountId);
    if (!acc) return;
    const platName = platforms[acc.platform]?.name || acc.platform;

    function renderSteps(stage) {
      const s1 = stage >= 1 ? 'done' : 'active';
      const s2 = stage >= 2 ? 'done' : (stage === 1 ? 'active' : '');
      showDialog(stage >= 2 ? `登录成功 · ${acc.name}` : `扫码登录 · ${acc.name}（${platName}）`,
        stage >= 2
          ? '登录状态已安全保存在本机独立目录，你可以继续使用工作台。'
          : '物理级独立浏览器隔离（不存密码、双账号不挤号），扫码即可完成登录。',
        `<div class="mx-steps-box">
          <div class="mx-step-row ${s1}">
            <span class="mx-step-num">${s1 === 'done' ? icon('check') : '1'}</span>
            <div><strong>打开专属隔离 Chrome 窗口</strong><div class="mx-subtle">已为「${e(acc.name)}」启动独立窗口并打开 ${e(platName)} 官方创作者后台。</div></div>
          </div>
          <div class="mx-step-row ${s2}">
            <span class="mx-step-num">${s2 === 'done' ? icon('check') : '2'}</span>
            <div><strong>${stage >= 2 ? '登录成功' : '请在弹出的 Chrome 窗口中扫码登录'}</strong><div class="mx-subtle">${stage >= 2 ? '账号已完成登录并在线，后续数据将在后台静默更新。' : '扫码完成后本页面会自动识别并提示登录成功。'}</div></div>
          </div>
        </div>
        <div class="form-actions">
          ${stage < 2 ? `<button type="button" class="button" data-mx-act="launch-browser-silent" data-key="${e(acc.id)}">重新弹出窗口</button>
          <button type="button" class="button" data-mx-act="guide-recheck" data-key="${e(acc.id)}">立即检测</button>` : ''}
          <button type="button" class="button primary" data-mx-act="close-login-guide">${stage >= 2 ? '完成' : '稍后处理'}</button>
        </div>`);
    }

    renderSteps(0);
    try {
      await mxApi('browser/launch', 'POST', { account_id: acc.id });
    } catch (err) {
      showToast(err.message || '打开 Chrome 失败');
      return;
    }
    renderSteps(1);

    const checkOnce = async () => {
      if (!dlg.open) { stopLoginGuideTimer(); return; }
      try {
        const res = await mxApi('accounts/check-health', 'POST', {});
        const bp = res.browserProfiles?.[acc.id];
        if (bp?.loggedIn) {
          stopLoginGuideTimer();
          renderSteps(2);
          showToast(`「${acc.name}」登录成功`);
          triggerSilentBackgroundSync(acc.id);
          refreshMatrix().catch(() => {});
          setTimeout(() => {
            if (dlg.open) dlg.close();
          }, 1600);
        }
      } catch {}
    };

    mx.loginGuideTimer = setInterval(checkOnce, 2500);
    mx._activeLoginCheck = checkOnce;
  }

  function renderLoginAddPlatformStrip() {
    const existingSet = new Set(accounts.map(a => a.platform));
    const overseas = PLATFORM_CATALOG.filter(p => p.region === 'overseas');
    const otherDomestic = PLATFORM_CATALOG.filter(p => p.region === 'domestic' && !existingSet.has(p.key));
    const chipHtml = (p) => {
      const added = existingSet.has(p.key);
      return `<button type="button" class="dv2-login-chip ${added ? 'added' : ''}" data-mx-act="${added ? 'add-account-for-platform' : 'quick-connect-platform'}" data-key="${e(p.key)}" title="${added ? `已接入 ${p.name}，点击再添一个新账号` : `一键接入并登录 ${p.name}`}">
        <span class="dv2-login-chip-ico">${platformIcon(p.key)}</span>
        <span>${e(p.name)}</span>
        <span class="dv2-login-chip-plus">${added ? '✓' : '+'}</span>
      </button>`;
    };
    return `<div class="dv2-login-add-box">
      <div class="dv2-login-add-head">
        <strong>接入更多平台登录（海外 / 国内自选）</strong>
        <button type="button" class="dv2-crumb-link" data-mx-act="open-platform-picker">全部平台 / 批量勾选</button>
      </div>
      <div class="dv2-login-add-sub">海外平台：点击任意平台立即创建独立浏览器环境并前往登录</div>
      <div class="dv2-login-add-row">${overseas.map(chipHtml).join('')}</div>
      ${otherDomestic.length ? `<div class="dv2-login-add-sub" style="margin-top:8px">更多国内平台</div>
      <div class="dv2-login-add-row">${otherDomestic.map(chipHtml).join('')}</div>` : ''}
    </div>`;
  }

  async function openHealthCheckDialog() {
    showDialog('账号登录健康体检', '正在检测所有隔离浏览器目录的登录凭据有效期与上次同步时间…', '<p class="mx-subtle">请稍候…</p>');
    try {
      const res = await mxApi('accounts/check-health', 'POST', {});
      if (mx.overview) {
        mx.overview.browserProfiles = res.browserProfiles;
      }
      const rows = (res.accounts || []).map(a => {
        const bp = res.browserProfiles?.[a.id] || {};
        const stTag = bp.loggedIn ? tag('登录有效', 'green') : bp.expired ? tag('登录已过期', 'peach') : tag('未登录', '');
        return `<div class="mx-item" style="margin-bottom:8px;padding:10px 12px">
          <div class="mx-item-head">
            <div class="mx-home-acc-id">
              ${renderAvatar(a, false)}
              <div>
                <strong>${e(a.name)} ${tag(platforms[a.platform]?.name || a.platform)} ${stTag}</strong>
                <small>${e(fmtRelativeTime(a.last_synced_at))}${a.followers_count ? ' · 粉丝 ' + fmtNum(a.followers_count) : ''}</small>
              </div>
            </div>
            <div class="inline">
              ${bp.loggedIn
                ? `<button type="button" class="button primary" style="padding:5px 10px;font-size:12px" data-mx-act="sync-account-data" data-key="${e(a.id)}">同步数据</button>
                   <button type="button" class="button" style="padding:5px 10px;font-size:12px" data-mx-act="reset-browser" data-key="${e(a.id)}">换号重登</button>`
                : `<button type="button" class="button mx-orange-btn" style="padding:5px 10px;font-size:12px" data-mx-act="open-login-guide" data-key="${e(a.id)}">去登录</button>`}
            </div>
          </div>
        </div>`;
      }).join('');
      showDialog('选择账号登录与在线体检', '确认已启用账号的在线状态，或在下方直接勾选接入海外 / 国内新平台登录。',
        `<div>${rows}</div>${renderLoginAddPlatformStrip()}<div class="form-actions" style="margin-top:12px"><button type="button" class="button primary" data-act="close">完成</button></div>`);
    } catch (err) {
      showToast(err.message || '体检失败');
    }
  }

  async function loadDashAccountPubs(accountId) {
    if (!accountId || accountId === 'all') { mx.dashAccountPubs = []; return; }
    try {
      const res = await mxApi('publications?account_id=' + encodeURIComponent(accountId));
      mx.dashAccountPubs = res.publications || [];
    } catch {
      mx.dashAccountPubs = [];
    }
  }

  function openBrowserPickerDialog() {
    const rows = accounts.map(a => {
      const bp = browserProfileInfo(a.id);
      return `<div class="mx-item" style="margin-bottom:8px;padding:10px 12px">
        <div class="mx-item-head">
          <label style="display:flex;align-items:center;gap:10px;cursor:pointer;flex:1">
            <input type="checkbox" name="browser_account_ids" value="${e(a.id)}" ${!bp.running && a.status === 'active' ? '' : ''}>
            ${platformIcon(a.platform)}
            <div>
              <strong style="display:block;font-size:14px">${e(a.name)} ${tag(platforms[a.platform]?.name || a.platform)} ${browserStatusBadge(a.id)}</strong>
              <small class="mx-subtle">${bp.running ? '独立窗口已在运行中' : bp.initialized ? '已记住登录态，打开即用' : '首次打开需扫码登录一次'}</small>
            </div>
          </label>
          <div class="inline">
            <button type="button" class="button primary" style="padding:5px 10px;font-size:12px" data-mx-act="launch-browser" data-key="${e(a.id)}">${bp.running ? '唤醒/新标签' : '单独打开'}</button>
            ${bp.running ? `<button type="button" class="button" style="padding:5px 10px;font-size:12px" data-mx-act="close-browser" data-key="${e(a.id)}">关闭</button>` : ''}
          </div>
        </div>
      </div>`;
    }).join('');

    showDialog('选择要登录的矩阵账号',
      '可点右侧「单独打开」启动已有账号，或在下方自由点击海外 / 国内平台一键新增并登录。',
      `<form data-mx-form="launch-selected-browsers" class="form">
        <div>${rows}</div>
        ${renderLoginAddPlatformStrip()}
        <div class="form-actions" style="margin-top:12px">
          <button type="button" class="button" data-act="close">关闭</button>
          <button type="submit" class="button mx-orange-btn">${icon('external')} 打开已勾选的账号</button>
        </div>
      </form>`);
  }

  function openPlatformPickerDialog() {
    const countByPlat = {};
    for (const a of accounts) {
      countByPlat[a.platform] = (countByPlat[a.platform] || 0) + 1;
    }
    const renderGroup = (title, badge, items) => `
      <div class="dv2-plat-group">
        <div class="dv2-plat-group-head">
          <strong>${title}</strong>
          <span class="dv2-soft-badge">${badge}</span>
        </div>
        <div class="dv2-plat-grid">
          ${items.map(item => {
            const cnt = countByPlat[item.key] || 0;
            return `<div class="dv2-plat-card ${cnt > 0 ? 'enabled' : ''}">
              <label class="dv2-plat-label">
                <input type="checkbox" name="pick_platforms" value="${e(item.key)}" ${cnt > 0 ? 'disabled' : ''}>
                <span class="dv2-plat-ico">${platformIcon(item.key)}</span>
                <span class="dv2-plat-meta">
                  <b>${e(item.name)}</b>
                  <small>${e(item.formats)}</small>
                </span>
              </label>
              <div class="dv2-plat-tail">
                ${cnt > 0
                  ? `<span class="dv2-plat-badge on">已启用 ${cnt}</span>
                     <button type="button" class="dv2-plat-plus" data-mx-act="add-account-for-platform" data-key="${e(item.key)}" title="再加一个 ${e(item.name)} 账号">+ 添号</button>`
                  : `<span class="dv2-plat-badge">勾选接入</span>`}
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>`;

    const domesticItems = PLATFORM_CATALOG.filter(p => p.region === 'domestic');
    const overseasItems = PLATFORM_CATALOG.filter(p => p.region === 'overseas');

    showDialog(
      '自由选择接入平台（国内 / 海外）',
      '勾选你想使用的平台一键接入工作台，每个平台都会自动分配独立隔离的本地浏览器环境与专属数据面板；已启用平台可随时添加多账号或在账号设置中删除。',
      `<form data-mx-form="platform-picker" class="form dv2-plat-picker">
        ${renderGroup('海外平台 · Global', 'YouTube · TikTok · X · IG · Threads · LinkedIn', overseasItems)}
        ${renderGroup('国内平台 · China', '抖音 · 小红书 · 视频号 · B 站等', domesticItems)}
        <div class="form-actions" style="margin-top:14px">
          <button type="button" class="button" data-act="close">取消</button>
          <button type="submit" class="button primary">一键接入已勾选平台</button>
        </div>
      </form>`
    );
  }

  function openAccountDialog(acc = null, presetPlatform = '') {
    const isNew = !acc;
    const targetPlat = acc?.platform || presetPlatform || 'xhs';
    const meta = PLATFORM_CATALOG.find(p => p.key === targetPlat);
    const domesticOpts = PLATFORM_CATALOG.filter(p => p.region === 'domestic')
      .map(p => `<option value="${p.key}" ${targetPlat === p.key ? 'selected' : ''}>${e(p.name)}</option>`).join('');
    const overseasOpts = PLATFORM_CATALOG.filter(p => p.region === 'overseas')
      .map(p => `<option value="${p.key}" ${targetPlat === p.key ? 'selected' : ''}>${e(p.name)}</option>`).join('');
    const platOptions = `<optgroup label="国内平台">${domesticOpts}</optgroup><optgroup label="海外平台">${overseasOpts}</optgroup>`;
    const stOptions = [['active', '运营中'], ['planned', '规划中'], ['paused', '已暂停']]
      .map(([v, l]) => `<option value="${v}" ${(acc?.status || 'active') === v ? 'selected' : ''}>${l}</option>`).join('');
    showDialog(isNew ? `新增账号${meta ? ' · ' + meta.name : ''}` : `账号设置 · ${acc.name}`,
      '每个账号独立隔离记忆、浏览器会话与技巧；填写「当前粉丝量」后可自动计算每篇作品的爆款比。',
      `<form data-mx-form="account" class="form">
        <input type="hidden" name="id" value="${e(acc?.id || '')}">
        <div class="mx-form-grid">
          <label class="field"><span>平台</span><select name="platform">${platOptions}</select></label>
          <label class="field"><span>状态</span><select name="status">${stOptions}</select></label>
          <label class="field"><span>当前粉丝量（用于算爆款比）</span><input name="followers_count" type="number" min="0" value="${e(acc?.followers_count ?? 0)}"></label>
        </div>
        <label class="field"><span>账号名称</span><input name="name" required maxlength="80" value="${e(acc?.name || (isNew && meta ? meta.defaultName : ''))}" placeholder="例如：YouTube 主频道 / X 个人号 / 小红书1号"></label>
        <label class="field"><span>主攻形式</span><input name="formats" maxlength="120" value="${e(acc?.formats || (isNew && meta ? meta.formats : ''))}" placeholder="例如：Shorts / Threads / 图文笔记"></label>
        <label class="field"><span>账号定位与目标受众</span><textarea name="positioning" rows="3">${e(acc?.positioning || (isNew && meta ? meta.positioning : ''))}</textarea></label>
        <label class="field"><span>写作口吻与禁区</span><textarea name="persona_rules" rows="4">${e(acc?.persona_rules || (isNew && meta ? meta.persona : ''))}</textarea></label>
        <div class="form-actions">
          ${!isNew ? `<button type="button" class="button" data-mx-act="delete-account" data-key="${e(acc.id)}">删除</button>` : ''}
          <button type="button" class="button" data-act="close">取消</button>
          <button type="submit" class="button primary">保存</button>
        </div>
      </form>`);
  }

  function openPublicationDialog(pub = null, prefill = null) {
    const acc = currentAccountObj();
    if (!acc) return;
    const data = pub || prefill || {};
    const activeSkills = (mx.memoryData?.skills || []).map(s => s.name);
    const fmtOpts = [['video', '短视频'], ['post', '图文笔记'], ['text', '长文章']]
      .map(([v, l]) => `<option value="${v}" ${(data.format || (acc.platform === 'xhs' ? 'post' : 'video')) === v ? 'selected' : ''}>${l}</option>`).join('');
    showDialog(pub ? '编辑发布记录' : `录入发布样本 · ${acc.name}`,
      '记录最终发布的内容、真实数据和评论区反馈，保存后 AI 即可做爆款对比与技巧迭代。',
      `<form data-mx-form="publication" class="form">
        <input type="hidden" name="id" value="${e(pub?.id || '')}">
        <input type="hidden" name="account_id" value="${e(data.account_id || acc.id)}">
        <label class="field"><span>实际发布标题</span><input name="title" required maxlength="200" value="${e(data.title || '')}"></label>
        <div class="mx-form-grid">
          <label class="field"><span>形式</span><select name="format">${fmtOpts}</select></label>
          <label class="field"><span>发布日期</span><input name="published_at" value="${e(data.published_at || new Date().toISOString().slice(0, 10))}"></label>
        </div>
        <div class="mx-form-grid">
          <label class="field"><span>播放 / 阅读量</span><input name="views" type="number" min="0" value="${e(data.views ?? '')}"></label>
          <label class="field"><span>点赞</span><input name="likes" type="number" min="0" value="${e(data.likes ?? '')}"></label>
          <label class="field"><span>评论</span><input name="comments" type="number" min="0" value="${e(data.comments ?? '')}"></label>
          <label class="field"><span>收藏</span><input name="saves" type="number" min="0" value="${e(data.saves ?? '')}"></label>
          <label class="field"><span>分享</span><input name="shares" type="number" min="0" value="${e(data.shares ?? '')}"></label>
          <label class="field"><span>涨粉</span><input name="followers" type="number" min="0" value="${e(data.followers ?? '')}"></label>
        </div>
        <label class="field"><span>开头 / 首图钩子（选填）</span><input name="hook" maxlength="500" value="${e(data.hook || '')}"></label>
        <label class="field"><span>最终发布正文 / 口播稿</span><textarea name="body" rows="5">${e(data.body || '')}</textarea></label>
        <label class="field"><span>评论区高频反馈（选填，用于痛点挖掘）</span><textarea name="top_comments" rows="3">${e(data.top_comments || '')}</textarea></label>
        <label class="field"><span>本次使用的技巧（逗号分隔）</span><input name="applied_skills" value="${e((data.applied_skills || []).join(', '))}" placeholder="${e(activeSkills.slice(0, 3).join(', ') || '可选填')}"></label>
        <div class="form-actions">
          <button type="button" class="button" data-act="close">取消</button>
          <button type="submit" class="button primary">保存</button>
        </div>
      </form>`);
  }

  function openImportTableDialog() {
    const acc = currentAccountObj();
    if (!acc) return;
    showDialog(`粘贴平台数据 · ${acc.name}`,
      '直接粘贴抖音、小红书或视频号后台导出的 CSV / 表格内容（含表头），系统自动识别列并计算爆款比。',
      `<form data-mx-form="import-table" class="form">
        <input type="hidden" name="account_id" value="${e(acc.id)}">
        <label class="field"><span>内容形式</span><select name="format">
          <option value="video" ${acc.platform !== 'xhs' ? 'selected' : ''}>短视频</option>
          <option value="post" ${acc.platform === 'xhs' ? 'selected' : ''}>图文笔记</option>
          <option value="text">长文章</option>
        </select></label>
        <label class="field"><span>表格内容</span>
          <textarea name="table" rows="8" required placeholder="标题,发布时间,播放量,点赞,评论,收藏,分享,涨粉&#10;你的作品标题,2026-11-28,2.5万,1200,88,610,130,210"></textarea>
        </label>
        <div class="form-actions">
          <button type="button" class="button" data-act="close">取消</button>
          <button type="submit" class="button primary">一键导入</button>
        </div>
      </form>`);
  }

  function openSkillDialog(skill = null) {
    const acc = currentAccountObj();
    if (!acc) return;
    showDialog(skill ? `编辑技巧 · ${skill.name}` : `新建技巧 · ${acc.name}`,
      '保存后会在创作中心选中该账号时自动调用，并自动保留历史版本。',
      `<form data-mx-form="skill" class="form">
        <input type="hidden" name="account_id" value="${e(acc.id)}">
        <input type="hidden" name="skill_id" value="${e(skill?.skill_id || '')}">
        <input type="hidden" name="expected_version" value="${e(skill?.version || '')}">
        <label class="field"><span>技巧名称</span><input name="name" required maxlength="60" value="${e(skill?.name || '')}" ${skill ? 'readonly' : ''}></label>
        <label class="field"><span>一句话说明</span><input name="description" maxlength="200" value="${e(skill?.description || '')}"></label>
        <label class="field"><span>技巧内容</span><textarea name="content" rows="9" required>${e(skill?.content || '')}</textarea></label>
        <div class="form-actions">
          <button type="button" class="button" data-act="close">取消</button>
          <button type="submit" class="button primary">保存</button>
        </div>
      </form>`);
  }

  function openPersonaDialog() {
    const acc = currentAccountObj();
    if (!acc) return;
    const current = mx.memoryData?.persona || acc.persona_rules || '';
    showDialog(`编辑账号人设与禁区 · ${acc.name}`,
      '每次为这个账号生成内容时都会自动遵守这里的规则。',
      `<form data-mx-form="persona" class="form">
        <input type="hidden" name="account_id" value="${e(acc.id)}">
        <label class="field"><span>人设与创作规则</span><textarea name="content" rows="11" required>${e(current)}</textarea></label>
        <div class="form-actions">
          <button type="button" class="button" data-act="close">取消</button>
          <button type="submit" class="button primary">保存</button>
        </div>
      </form>`);
  }

  function openEditApproveDialog(prop) {
    showDialog(`微调后采纳 · ${prop.title}`, '你可以先修改文字，确认后即刻生效。',
      `<form data-mx-form="approve-edit" class="form">
        <input type="hidden" name="id" value="${e(prop.id)}">
        <label class="field"><span>技巧内容</span><textarea name="content" rows="11" required>${e(prop.content)}</textarea></label>
        <div class="form-actions">
          <button type="button" class="button" data-act="close">取消</button>
          <button type="submit" class="button mx-orange-btn">确认采纳</button>
        </div>
      </form>`);
  }

  // --- Full-Page Route: Mobile Preview + Dual Cover Studio ---
  if (typeof pages === 'object' && pages) {
    pages.preview = '手机预览 & 双封面';
  }
  views.preview = function phonePreviewFullPageView() {
    const { p, field, title, body } = currentStudioDraft();
    const activeAccId = (p && memory.scopes.get(p.creationKey)) || mx.selectedAccount || accounts[0]?.id || '';
    const acc = accounts.find(a => a.id === activeAccId) || currentAccountObj();
    const plat = mx.previewPlatform || 'xhs';
    const isDark = mx.previewDark !== null ? mx.previewDark : (plat === 'dy');
    const isVert = plat !== 'wx';
    const ratioCls = plat === 'dy' ? 'ratio-9-16' : (plat === 'wx' ? 'ratio-16-9' : 'ratio-3-4');
    const coverSrc = isVert
      ? (mx.cover34 || (p?.postImages?.[0] ? postImageUrl(p.postImages[0]) : ''))
      : (mx.cover169 || mx.cover34 || '');

    const platName = { xhs: '小红书', dy: '抖音', wx: '视频号 / B站' }[plat] || '小红书';
    const titleMax = plat === 'xhs' ? 20 : 30;
    const isOver = title.length > titleMax;
    const titleWarn = isOver ? `超出 ${title.length - titleMax} 字` : `${title.length}/${titleMax} 字`;
    const recSpec = plat === 'xhs' ? '3:4 竖图（1080×1440）' : (plat === 'dy' ? '9:16 或 3:4 竖图' : '16:9 横图（1920×1080）');

    const topBar = `<section class="mx-preview-topbar">
      <div class="mx-studio-group">
        <button type="button" class="button" data-act="nav" data-key="studio">← 返回内容创作</button>
        <strong style="font-size:15.5px;color:#111827">手机预览 & 双封面</strong>
        <select id="mx-preview-project-select" data-mx-preview-project style="padding:5px 10px;border-radius:9px;border:1px solid #cbd5e1;background:#f8fafc;font-size:12.5px;font-weight:600;max-width:300px;white-space:nowrap">
          ${projects.map(proj => `<option value="${e(proj.id)}" ${proj.id === state.selected ? 'selected' : ''}>第 ${projectNo(proj.id)} 期 · ${e(proj.title || '未命名草稿')}</option>`).join('')}
        </select>
        ${acc ? `<span class="mx-subtle" style="display:inline-flex;align-items:center;gap:5px">${renderAvatar(acc, true)}${e(acc.name)}</span>` : ''}
      </div>
      <div class="mx-studio-group">
        <button type="button" class="button" data-mx-act="preview-toggle-theme">${isDark ? '切换浅色屏' : '切换深色屏'}</button>
        <button type="button" class="button" data-mx-act="copy-formatted-post">${icon('file')} 复制标题+正文</button>
        <button type="button" class="button primary" data-mx-act="send-to-ext-queue">${icon('send')} 发到同步助手</button>
      </div>
    </section>`;

    const platTabs = `<div class="mx-seg" style="margin-bottom:14px">
      <button type="button" class="${plat === 'xhs' ? 'active' : ''}" data-mx-act="preview-plat" data-key="xhs">小红书（竖 3:4）</button>
      <button type="button" class="${plat === 'dy' ? 'active' : ''}" data-mx-act="preview-plat" data-key="dy">抖音（全屏竖版）</button>
      <button type="button" class="${plat === 'wx' ? 'active' : ''}" data-mx-act="preview-plat" data-key="wx">视频号 / B站（横 16:9）</button>
    </div>`;

    return topBar + platTabs + `<div class="mx-preview-page">
      <div class="mx-phone-stage">
        <div class="mx-phone">
          <div class="mx-phone-screen ${isDark ? 'dark' : ''}">
            <div class="mx-phone-notch"><span>9:41</span><span>${e(platName)} · 实机预览</span></div>
            <div class="mx-phone-media ${ratioCls}">
              ${coverSrc ? `<img src="${coverSrc}" alt="封面预览">` : `<span>${isVert ? '竖版封面 3:4（点击右侧上传）' : '横版封面 16:9（点击右侧上传）'}</span>`}
            </div>
            <div class="mx-phone-body">
              <div class="mx-phone-author">${renderAvatar(acc, true)}<span>@${e(acc?.name || '我的账号')}</span></div>
              <h4 id="mx-live-prev-title">${e(title || '（暂未填写标题）')}</h4>
              <p id="mx-live-prev-body">${e(body || '（暂未填写正文或口播稿）')}</p>
            </div>
            <div class="mx-phone-footer">
              <span>点赞</span><span>收藏</span><span>评论</span><span>分享</span>
            </div>
          </div>
        </div>
        <div class="mx-subtle" style="text-align:center">左侧随右侧标题、正文与封面实时联动刷新</div>
      </div>

      <div class="mx-preview-col">
        <section class="mx-card">
          <div class="mx-card-head">
            <h2>${e(platName)} 发布规则实时体检</h2>
            <button type="button" class="button" style="min-height:30px;padding:4px 10px;font-size:12px" data-mx-act="tool-banned-words">${icon('checklist')} 违禁词检测</button>
          </div>
          <div class="mx-metrics-pills" style="margin-top:0">
            <span class="mx-metric-pill" id="mx-live-title-pill" style="${isOver ? 'background:#fef2f2;color:#c43b3b;border-color:#fecaca' : ''}">标题字数：<b>${e(titleWarn)}</b></span>
            <span class="mx-metric-pill" id="mx-live-body-pill">正文字数：<b>${body.length} / 1000 字</b></span>
            <span class="mx-metric-pill">推荐封面：<b>${e(recSpec)}</b></span>
            <span class="mx-metric-pill">双封面就绪：<b>${mx.cover34 ? '竖✓' : '竖未传'} · ${mx.cover169 ? '横✓' : '横未传'}</b></span>
          </div>
        </section>

        <section class="mx-card">
          <div class="mx-card-head">
            <h2>双比例封面槽（点击图片区域上传或替换）</h2>
            <span class="mx-subtle">一稿同时备好竖版与横版封面</span>
          </div>
          <div class="mx-cover-slots">
            <div class="mx-cover-slot">
              <div class="mx-cover-thumb r3-4" data-mx-act="pick-cover" data-key="34">
                ${mx.cover34 ? `<img src="${mx.cover34}" alt="竖版封面 3:4">` : `<strong>竖版封面 3:4</strong><span>推荐 1080 × 1440</span><span>点击上传</span>`}
              </div>
              <div class="mx-subtle">小红书 / 抖音竖版首图</div>
              <div class="inline" style="justify-content:center;gap:6px">
                <button type="button" class="button" style="min-height:28px;padding:3px 10px;font-size:12px" data-mx-act="pick-cover" data-key="34">${mx.cover34 ? '替换竖图' : '上传竖图'}</button>
                ${mx.cover34 ? `<button type="button" class="button mx-danger-btn" style="min-height:28px;padding:3px 9px;font-size:12px" data-mx-act="clear-cover" data-key="34">清空</button>` : ''}
              </div>
            </div>
            <div class="mx-cover-slot">
              <div class="mx-cover-thumb r16-9" data-mx-act="pick-cover" data-key="169">
                ${mx.cover169 ? `<img src="${mx.cover169}" alt="横版封面 16:9">` : `<strong>横版封面 16:9</strong><span>推荐 1920 × 1080</span><span>点击上传</span>`}
              </div>
              <div class="mx-subtle">视频号 / B站 / 中视频横版</div>
              <div class="inline" style="justify-content:center;gap:6px">
                <button type="button" class="button" style="min-height:28px;padding:3px 10px;font-size:12px" data-mx-act="pick-cover" data-key="169">${mx.cover169 ? '替换横图' : '上传横图'}</button>
                ${mx.cover169 ? `<button type="button" class="button mx-danger-btn" style="min-height:28px;padding:3px 9px;font-size:12px" data-mx-act="clear-cover" data-key="169">清空</button>` : ''}
              </div>
            </div>
          </div>
        </section>

        <section class="mx-card">
          <div class="mx-card-head">
            <h2>实时微调标题与正文</h2>
            <button type="button" class="button primary" data-mx-act="save-preview-draft">${icon('check')} 保存并返回内容创作</button>
          </div>
          <label class="field">
            <span>作品标题（${e(platName)}建议 ≤ ${titleMax} 字）</span>
            <input id="mx-prev-edit-title" data-mx-live-preview="title" data-max="${titleMax}" value="${e(title)}" placeholder="输入标题，左侧手机屏实时刷新">
          </label>
          <label class="field" style="margin-bottom:0">
            <span>正文 / 口播文案（当前对应：${field === 'post' ? '图文正文' : field === 'article' ? '长文正文' : '口播稿'}）</span>
            <textarea id="mx-prev-edit-body" data-mx-live-preview="body" rows="8" placeholder="输入正文，左侧手机屏实时刷新">${e(body)}</textarea>
          </label>
        </section>
      </div>
    </div>`;
  };

  function renderPhonePreviewDialog() {
    state.route = 'preview';
    state.mobile = false;
    drawShell();
    window.scrollTo(0, 0);
  }

  // --- Micro-Tool 2: Comment Pain-Point Miner Modal ---
  function openCommentMinerDialog(prefillText = '', sourceHint = '') {
    const acc = currentAccountObj();
    showDialog(`评论区滤水评 & 痛点挖掘 · ${sourceHint || acc?.name || ''}`,
      '自动滤掉“哈哈/不错/打卡”等水评，从真实评论里提炼观众高频痛点与可直接开拍的下一期选题（留空则自动汇总当前账号已录入的评论反馈）。',
      `<form data-mx-form="mine-comments" class="form">
        <input type="hidden" name="account_id" value="${e(acc?.id || '')}">
        <label class="field"><span>${prefillText ? '已自动填入采集到的高赞评论（可直接修改或点击下方开始分析）' : '粘贴评论区内容（一行一条，选填；留空则分析已归档评论）'}</span>
          <textarea name="comments" rows="8" placeholder="例如：\n太好看了！\n请问这个流程零基础也能学会吗？\n小红书两个号怎么做到不串味啊？\n求出一期视频号冷启动教程！">${e(prefillText)}</textarea>
        </label>
        <div id="mx-comment-miner-result"></div>
        <div class="form-actions">
          <button type="button" class="button" data-act="close">关闭</button>
          <button type="submit" class="button mx-orange-btn">${icon('wand')} 开始滤水评并挖痛点</button>
        </div>
      </form>`);
  }

  // =========================================================================
  // 9. AUTO-INJECT ACCOUNT PERSONA & SKILLS INTO AI DRAFTING
  // =========================================================================
  async function enrichInputWithTencentMemory(userInput) {
    try {
      const p = projectOf(state.selected);
      const accountId = (p && memory.scopes.get(p.creationKey)) || mx.selectedAccount;
      if (!accountId) return userInput;
      const query = (p?.title || '') + ' ' + (typeof userInput?.instruction === 'string' ? userInput.instruction : '');
      const ctx = await mxApi(`memory?account_id=${encodeURIComponent(accountId)}&query=${encodeURIComponent(query.trim())}`);
      if (!ctx?.available) return userInput;
      const tencentBlock = {
        account_id: accountId,
        l3_persona: (ctx.persona || '').slice(0, 1800),
        active_account_skills: (ctx.skills || []).slice(0, 6).map(s => ({
          name: s.name, version: s.version, guide: (s.content || '').slice(0, 1000),
        })),
        recalled_l1_experience: (ctx.atomics || []).slice(0, 6).map(a => a.content),
      };
      if (userInput && typeof userInput === 'object') {
        return { ...userInput, tencentdb_account_memory: tencentBlock };
      }
    } catch {}
    return userInput;
  }

  const origCompleteCodexDraft = window.completeCodexDraft;
  window.completeCodexDraft = async function patchedCompleteCodexDraft(model, instructions, input, signal) {
    const enriched = await enrichInputWithTencentMemory(input);
    return origCompleteCodexDraft(
      model,
      instructions + ' 必须严格遵守 tencentdb_account_memory 中的账号人设和 active_account_skills 制作技巧。',
      enriched,
      signal
    );
  };

  const origCompleteApiDraft = window.completeApiDraft;
  window.completeApiDraft = async function patchedCompleteApiDraft(service, system, user, signal) {
    const enriched = await enrichInputWithTencentMemory(user);
    const extraSys = system + '\n必须严格遵守输入中 tencentdb_account_memory 里的账号人设和 active_account_skills 制作技巧。';
    try {
      const res = await mxApi('model/proxy', 'POST', {
        kind: 'text', action: 'chat', url: service.url, apiKey: service.apiKey, model: service.model,
        messages: [{ role: 'system', content: extraSys }, { role: 'user', content: JSON.stringify(enriched) }],
      });
      if (res && typeof res.text === 'string' && res.text.trim()) return res.text;
    } catch (err) {
      if (String(err.message || '').includes('Failed to fetch')) {
        return origCompleteApiDraft(service, extraSys, enriched, signal);
      }
      throw err;
    }
    return origCompleteApiDraft(service, extraSys, enriched, signal);
  };

  const origSetCodexWritingModel = window.setCodexWritingModel;
  window.setCodexWritingModel = function patchedSetCodexWritingModel(model) {
    origSetCodexWritingModel(model);
    mxApi('settings/save', 'POST', { codex_model: model || '' }).catch(() => {});
  };

  // =========================================================================
  // 10. EVENT HANDLERS
  // =========================================================================
  document.addEventListener('change', (ev) => {
    const sel = ev.target.closest('[data-mx-studio-acc]');
    if (!sel) return;
    const accId = sel.value;
    mx.selectedAccount = accId;
    const acc = accounts.find(a => a.id === accId);
    if (acc && ['xhs', 'dy', 'wx'].includes(acc.platform)) mx.previewPlatform = acc.platform;
    const p = projectOf(state.selected);
    if (p) memory.scopes.set(p.creationKey, accId);
    loadAccountDetail(accId).then(() => drawShell());
  });

  document.addEventListener('submit', (ev) => {
    const form = ev.target;
    if (!form || !form.matches('form')) return;
    const origForm = form.getAttribute('data-form');
    if (origForm === 'model-settings' || origForm === 'notify-channel') {
      setTimeout(persistModelServicesToServer, 120);
      return;
    }
    const mxForm = form.getAttribute('data-mx-form');
    if (!mxForm) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const obj = Object.fromEntries(new FormData(form).entries());

    (async () => {
      try {
        if (mxForm === 'platform-picker') {
          const picked = Array.from(form.querySelectorAll('input[name="pick_platforms"]:checked')).map(el => el.value);
          if (!picked.length) {
            showToast('请先勾选至少一个要接入的平台');
            return;
          }
          let addedCount = 0;
          let lastAccId = '';
          for (const platKey of picked) {
            const meta = PLATFORM_CATALOG.find(p => p.key === platKey);
            if (!meta) continue;
            const res = await mxApi('accounts/save', 'POST', {
              platform: meta.key,
              name: meta.defaultName,
              alias: meta.region === 'overseas' ? '海外号' : '主号',
              status: 'active',
              formats: meta.formats,
              positioning: meta.positioning,
              persona_rules: meta.persona,
              followers_count: 0,
              sync_persona: true,
            });
            if (res?.account?.id) {
              lastAccId = res.account.id;
              addedCount += 1;
            }
          }
          dlg.close();
          await refreshMatrix();
          if (lastAccId && addedCount === 1) {
            mx.dashScope = lastAccId;
            await loadDashAccountPubs(lastAccId);
            drawShell();
          }
          showToast(`已成功接入 ${addedCount} 个新平台渠道，点击卡片即可打开独立窗口登录`);
        } else if (mxForm === 'account') {
          obj.sync_persona = true;
          const res = await mxApi('accounts/save', 'POST', obj);
          mx.selectedAccount = res.account.id;
          dlg.close();
          await refreshMatrix();
          showToast('账号设置已保存');
        } else if (mxForm === 'publication') {
          await mxApi('publications/save', 'POST', obj);
          dlg.close();
          await refreshMatrix();
          showToast('发布样本已归档');
        } else if (mxForm === 'import-table') {
          const res = await mxApi('publications/import', 'POST', obj);
          dlg.close();
          await refreshMatrix();
          showToast(`已成功导入 ${res.imported} 篇作品`);
        } else if (mxForm === 'skill') {
          await mxApi('skills/save', 'POST', obj);
          dlg.close();
          await refreshMatrix();
          showToast('技巧已保存并生效');
        } else if (mxForm === 'persona') {
          await mxApi('persona/save', 'POST', obj);
          dlg.close();
          await refreshMatrix();
          showToast('账号人设已更新');
        } else if (mxForm === 'approve-edit') {
          await mxApi('learn/approve', 'POST', obj);
          dlg.close();
          await refreshMatrix();
          showToast('新技巧已采纳并生效');
        } else if (mxForm === 'quick-benchmark') {
          const res = await mxApi('benchmarks/save', 'POST', obj);
          mx.selectedBenchmarkId = res.benchmark.id;
          mx.selectedBenchmarkDetail = res.benchmark;
          form.reset();
          await refreshMatrix();
          showToast(`已加入追踪：${res.benchmark.name}`);
        } else if (mxForm === 'crawler-config') {
          const st = await mxApi('crawler/config', 'POST', { repo_dir: obj.repo_dir || '' });
          mx.crawlerStatus = st;
          drawShell();
          showToast(st.available ? `MediaCrawler 路径已保存：${st.repoDir}` : '已清空自定义路径');
        } else if (mxForm === 'crawler-start') {
          const choice = String(obj.browser_choice || 'existing:9222');
          const [bMode, bVal] = choice.split(':');
          const cType = obj.crawler_type || 'search';
          const target = String(obj.target || '').trim();
          const payload = {
            platform: obj.platform || 'xhs',
            crawler_type: cType,
            keywords: cType === 'search' ? target : '',
            specified_id: cType === 'detail' ? target : '',
            creator_id: cType === 'creator' ? target : '',
            max_notes: Number(obj.max_notes || 15),
            get_comment: Boolean(form.querySelector('input[name="get_comment"]')?.checked),
            get_sub_comment: Boolean(form.querySelector('input[name="get_sub_comment"]')?.checked),
            get_media: Boolean(form.querySelector('input[name="get_media"]')?.checked),
            auto_import: Boolean(form.querySelector('input[name="auto_import"]')?.checked),
            target_benchmark_id: obj.target_benchmark_id || '',
            browser_mode: bMode || 'existing',
            browser_account_id: bMode === 'profile' ? (bVal || '') : '',
            cdp_port: bMode === 'existing' ? Number(bVal || 9222) : 9222,
          };
          mx.crawlerStarting = true;
          drawShell();
          try {
            const res = await mxApi('crawler/start', 'POST', payload);
            mx.crawlerStatus = res.status || mx.crawlerStatus;
            mx.crawlerPrefill = null;
            mx.crawlerPanelOpen = true;
            syncCrawlerPolling();
            showToast(`采集任务已启动（${res.job?.id}），后台运行中…`);
          } finally {
            mx.crawlerStarting = false;
            drawShell();
          }
        } else if (mxForm === 'bm-work') {
          const res = await mxApi('benchmarks/work/save', 'POST', obj);
          mx.selectedBenchmarkDetail = res.benchmark;
          dlg.close();
          await refreshMatrix();
          showToast('代表作与逐字稿已保存');
        } else if (mxForm === 'bm-breakdown-run') {
          mx.bmBreakdownBusy = true;
          dlg.close();
          drawShell();
          try {
            const res = await mxApi('benchmarks/breakdown', 'POST', obj);
            mx.selectedBenchmarkDetail = res.benchmark;
            mx.bmSubTab = 'report';
            await refreshMatrix();
            showToast(res.proposal ? '深度拆解完成，并已向目标账号生成 1 条技巧提案！' : '深度拆解报告已生成');
          } finally {
            mx.bmBreakdownBusy = false;
            drawShell();
          }
        } else if (mxForm === 'launch-selected-browsers') {
          const checked = Array.from(form.querySelectorAll('input[name="browser_account_ids"]:checked')).map(i => i.value);
          if (!checked.length) { showToast('请先勾选至少一个要登录的账号，或直接点右侧「单独打开」'); return; }
          const res = await mxApi('browser/launch', 'POST', { account_ids: checked });
          dlg.close();
          showToast(`已为你打开选中的 ${res.count} 个独立账号窗口`);
          setTimeout(() => refreshMatrix(), 1400);
        } else if (mxForm === 'send-ext-queue') {
          const checked = Array.from(form.querySelectorAll('input[name="account_ids"]:checked')).map(i => i.value);
          if (!checked.length) { showToast('请至少勾选一个目标账号'); return; }
          const res = await mxApi('queue/add', 'POST', {
            account_ids: checked,
            title: obj.title,
            body: obj.body,
            tags: obj.tags || '',
          });
          dlg.close();
          showToast(`已发送到「SoloPress 同步助手」队列（${res.added} 个账号），打开 Chrome 侧边栏即可一键填稿`);
        } else if (mxForm === 'mine-comments') {
          const btn = form.querySelector('button[type="submit"]');
          if (btn) { btn.disabled = true; btn.textContent = '正在滤水评并分析…'; }
          try {
            const res = await mxApi('tools/comment-painpoints', 'POST', obj);
            const box = document.getElementById('mx-comment-miner-result');
            if (box) {
              const painsHtml = (res.painPoints || []).map(pt => `<div class="mx-item">
                <div class="mx-item-title"><strong>${e(pt.pain)}</strong>${tag('频次 ' + (pt.frequency || '高'), 'peach')}</div>
                ${pt.quote ? `<p class="mx-subtle" style="margin:4px 0">原话：“${e(pt.quote)}”</p>` : ''}
                ${pt.angle ? `<p class="mx-subtle" style="margin:0">切入建议：${e(pt.angle)}</p>` : ''}
              </div>`).join('');
              const ideasHtml = (res.topicIdeas || []).map((id, idx) => `<div class="mx-item highlight">
                <div class="mx-item-head">
                  <strong>选题 ${idx + 1}：${e(id.title)}</strong>
                  <button type="button" class="button primary" data-mx-act="adopt-topic" data-title="${e(id.title)}" data-hook="${e(id.hook || '')}">转入选题池</button>
                </div>
                <p class="mx-subtle" style="margin:4px 0 0">钩子：${e(id.hook || '')} · 依据：${e(id.reason || '')}</p>
              </div>`).join('');
              box.innerHTML = `<div class="mx-item" style="margin-top:10px;background:#f8fafc">
                <strong>分析结论（已自动滤掉 ${res.filteredWaterCount || 0} 条水评）</strong>
                <p class="mx-subtle" style="margin:4px 0 0">${e(res.summary || '')}</p>
              </div>${painsHtml}${ideasHtml}`;
            }
          } finally {
            if (btn) { btn.disabled = false; btn.textContent = '重新分析'; }
          }
        } else if (mxForm === 'save-experiment') {
          await mxApi('experiments/save', 'POST', obj);
          dlg.close();
          await refreshMatrix();
          showToast('单一变量对照实验已启动，写稿时将自动提示保持单一变量');
        }
      } catch (err) {
        showToast(err.message || '操作失败');
      }
    })();
  }, true);

  async function runDeaiTool(styleHint = '') {
    const { p, field, title, body } = currentStudioDraft();
    if (!p || !(title.trim() || body.trim())) {
      showToast('请先在编辑器里写点标题或正文');
      return;
    }
    const accId = memory.scopes.get(p.creationKey) || mx.selectedAccount;
    showDialog(styleHint ? `正在按「${styleHint}」去 AI 味重写…` : '正在一键去 AI 味…',
      '会严格保留你的原始事实，按当前账号人设改写成更自然的真人口语节奏。',
      '<p class="mx-subtle">请稍候几秒，正在调用已连接的大模型…</p>');
    try {
      const res = await mxApi('tools/deai', 'POST', { account_id: accId, title, body, style_hint: styleHint });
      const changesHtml = (res.changes || []).map(c => `<li class="mx-subtle">${e(c)}</li>`).join('');
      showDialog(styleHint ? `「${styleHint}」去 AI 味结果` : '一键去 AI 味结果',
        `由 ${e(res.provider)} 生成 · 核对后可一键替换当前编辑器内容。`,
        `${changesHtml ? `<ul style="margin:0 0 10px;padding-left:18px">${changesHtml}</ul>` : ''}
        <label class="field"><span>优化后标题</span><input id="mx-deai-title" value="${e(res.title)}"></label>
        <label class="field"><span>优化后正文</span><textarea id="mx-deai-body" rows="10">${e(res.body)}</textarea></label>
        <div class="form-actions">
          <button type="button" class="button" data-act="close">放弃</button>
          <button type="button" class="button mx-orange-btn" data-mx-act="apply-deai" data-key="${e(field)}">一键替换到编辑器</button>
        </div>`);
    } catch (err) {
      showDialog('去 AI 味暂未执行', err.message || '请先在设置中登录 Codex 订阅或配置模型 API。',
        `<div class="form-actions">${action('去登录 Codex / 配置模型', 'model-settings', 'settings', 'primary')}<button type="button" class="button" data-act="close">关闭</button></div>`);
    }
  }

  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-mx-act]');
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    const act = btn.getAttribute('data-mx-act');
    const key = btn.getAttribute('data-key') || '';

    (async () => {
      try {
        if (act === 'refresh') {
          await refreshMatrix();
          showToast('状态已刷新');
        } else if (act === 'dash-scope') {
          mx.dashScope = key || 'all';
          mx.dashSubView = 'overview';
          if (mx.dashScope !== 'all') await loadDashAccountPubs(mx.dashScope);
          drawShell();
        } else if (act === 'dash-subview') {
          mx.dashSubView = key === 'works' ? 'works' : 'overview';
          drawShell();
        } else if (act === 'dash-metric') {
          mx.dashMetric = key;
          drawShell();
        } else if (act === 'dash-range') {
          mx.dashRange = Number(key) || 14;
          drawShell();
        } else if (act === 'dash-sort') {
          mx.dashSort = key;
          drawShell();
        } else if (act === 'import-pub-for') {
          mx.selectedAccount = key || mx.selectedAccount;
          openImportTableDialog();
        } else if (act === 'run-account-review' || act === 'run-single-review') {
          if (mx.reviewBusy) return;
          const isSingle = act === 'run-single-review';
          const accId = isSingle ? mx.dashScope : (key || mx.dashScope);
          mx.reviewBusy = true;
          mx.reviewBusyTarget = isSingle ? key : accId;
          drawShell();
          showToast(isSingle ? '正在调用 Codex 生成单篇深度复盘（约 15–30 秒）…' : '正在按 6 维证据法生成全号深度复盘（约 15–35 秒）…');
          try {
            const res = await mxApi('analytics/review', 'POST', {
              account_id: accId,
              review_type: isSingle ? 'single' : 'weekly',
              publication_id: isSingle ? key : '',
              auto_create_experiment: false,
            });
            await refreshMatrix();
            if (res.review) openReviewReportDialog(res.review);
            showToast(`深度复盘已生成（决策：${res.review?.decision || '已完成'}）`);
          } finally {
            mx.reviewBusy = false;
            mx.reviewBusyTarget = '';
            drawShell();
          }
        } else if (act === 'view-review') {
          const allRevs = Object.values(mx.overview?.reviewsByAccount || {}).flat();
          let rev = allRevs.find(r => r.id === key);
          if (!rev) {
            const res = await mxApi(`reviews?id=${encodeURIComponent(key)}`);
            rev = res.review;
          }
          if (rev) openReviewReportDialog(rev);
        } else if (act === 'export-review-md' || act === 'copy-review-md') {
          const allRevs = Object.values(mx.overview?.reviewsByAccount || {}).flat();
          let rev = (mx.activeReview?.id === key ? mx.activeReview : null) || allRevs.find(r => r.id === key);
          if (!rev) {
            const res = await mxApi(`reviews?id=${encodeURIComponent(key)}`);
            rev = res.review;
          }
          if (!rev) return;
          const fullMd = `# ${rev.title}\n\n> 决策建议：${rev.decision || '—'}  \n> 一句话诊断：${rev.summary || '—'}\n\n${rev.markdown_report || ''}\n`;
          if (act === 'copy-review-md') {
            await navigator.clipboard.writeText(fullMd);
            showToast('已复制完整 Markdown 复盘文档');
          } else {
            const blob = new Blob([fullMd], { type: 'text/markdown;charset=utf-8' });
            const a = document.createElement('a');
            const safeName = (rev.title || '深度复盘').replace(/[\\/:*?"<>|]/g, '-').slice(0, 40);
            a.href = URL.createObjectURL(blob);
            a.download = `${safeName}-${new Date().toISOString().slice(0, 10)}.md`;
            a.click();
            URL.revokeObjectURL(a.href);
            showToast('Markdown 执行复盘文档已导出');
          }
        } else if (act === 'delete-review') {
          if (!confirm('确认删除这份历史复盘记录？')) return;
          await mxApi('reviews/delete', 'POST', { id: key });
          await refreshMatrix();
          showToast('已删除复盘记录');
        } else if (act === 'activate-review-exp') {
          const allRevs = Object.values(mx.overview?.reviewsByAccount || {}).flat();
          const rev = (mx.activeReview?.id === key ? mx.activeReview : null) || allRevs.find(r => r.id === key);
          if (!rev || !rev.experiment) return;
          openNewExperimentDialog(rev.account_id, { ...rev.experiment, review_id: rev.id });
        } else if (act === 'new-experiment') {
          openNewExperimentDialog(key || mx.dashScope);
        } else if (act === 'exp-pass-promote') {
          const notes = prompt('请填写本次实验的实测达标数据（选填，例如：完播率 6.2%，播放 4,800）：', '');
          if (notes === null) return;
          await mxApi('experiments/status', 'POST', {
            id: key, status: 'passed', result_notes: notes || '实验达标', promote_to_skill: true,
          });
          await refreshMatrix();
          showToast('实验验收通过！已自动生成「实验验证技巧」提案放进账号技巧库待确认');
        } else if (act === 'exp-fail') {
          const notes = prompt('记录未达标原因（选填，供后续复盘避坑）：', '');
          if (notes === null) return;
          await mxApi('experiments/status', 'POST', {
            id: key, status: 'failed', result_notes: notes || '未达标，待换变量重测',
          });
          await refreshMatrix();
          showToast('已归档到历史实验记录');
        } else if (act === 'exp-delete') {
          if (!confirm('确认删除这条对照实验卡？')) return;
          await mxApi('experiments/delete', 'POST', { id: key });
          await refreshMatrix();
          showToast('已删除实验卡');
        } else if (act === 'open-login-guide') {
          await openLoginGuideDialog(key);
        } else if (act === 'close-login-guide') {
          stopLoginGuideTimer();
          dlg.close();
          drawShell();
        } else if (act === 'guide-recheck') {
          if (typeof mx._activeLoginCheck === 'function') await mx._activeLoginCheck();
        } else if (act === 'launch-browser-silent') {
          await mxApi('browser/launch', 'POST', { account_id: key });
          showToast('已重新拉起该账号独立 Chrome 窗口');
        } else if (act === 'open-health-check') {
          await openHealthCheckDialog();
        } else if (act === 'sync-account-data') {
          await syncAccountDataNow(key);
        } else if (act === 'open-browser-picker') {
          openBrowserPickerDialog();
        } else if (act === 'launch-browser') {
          const acc = accounts.find(a => a.id === key);
          const res = await mxApi('browser/launch', 'POST', { account_id: key });
          if (dlg.open) dlg.close();
          showToast(res.firstRun
            ? `已为「${acc?.name || key}」打开全新独立 Chrome，扫码登录一次即可长期记住`
            : `已打开「${acc?.name || key}」的专属隔离窗口`);
          setTimeout(() => refreshMatrix(), 1400);
        } else if (act === 'close-browser') {
          await mxApi('browser/close', 'POST', { account_id: key });
          showToast('已关闭该账号的独立窗口');
          setTimeout(() => refreshMatrix(), 800);
        } else if (act === 'reset-browser') {
          if (!confirm('确认清除这个账号的独立浏览器登录态？（清除后下次需重新扫码登录）')) return;
          await mxApi('browser/reset', 'POST', { account_id: key });
          showToast('已重置该账号的独立浏览器登录态');
          setTimeout(() => refreshMatrix(), 800);
        } else if (act === 'select-account') {
          mx.selectedAccount = key;
          mx.lastLearnResult = null;
          await loadAccountDetail(key);
          drawShell();
        } else if (act === 'open-learn-for') {
          mx.selectedAccount = key;
          mx.subTab = 'skills';
          await loadAccountDetail(key);
          navigate('matrix');
        } else if (act === 'go-matrix-pubs') {
          mx.subTab = 'publications';
          await loadAccountDetail(mx.selectedAccount);
          navigate('matrix');
        } else if (act === 'write-for') {
          mx.selectedAccount = key;
          const acc = accounts.find(a => a.id === key);
          if (acc && ['xhs', 'dy', 'wx'].includes(acc.platform)) mx.previewPlatform = acc.platform;
          const p = projectOf(state.selected) || projects[0];
          if (p) {
            memory.scopes.set(p.creationKey, key);
            state.studioTab = acc?.platform === 'xhs' ? 'post' : 'script';
          }
          await loadAccountDetail(key);
          navigate('studio');
        } else if (act === 'archive-current-draft') {
          const { p, title, body } = currentStudioDraft();
          const accId = (p && memory.scopes.get(p.creationKey)) || mx.selectedAccount;
          mx.selectedAccount = accId;
          await loadAccountDetail(accId);
          openPublicationDialog(null, {
            account_id: accId,
            title,
            format: state.studioTab === 'post' ? 'post' : state.studioTab === 'article' ? 'text' : 'video',
            body,
          });
        } else if (act === 'tool-banned-words') {
          const { p, title, body } = currentStudioDraft();
          const accId = (p && memory.scopes.get(p.creationKey)) || mx.selectedAccount;
          const acc = accounts.find(a => a.id === accId);
          const res = await mxApi('tools/banned-words', 'POST', { platform: acc?.platform || 'xhs', title, body });
          const checksHtml = res.checks.map(c => `<div class="mx-item-head" style="padding:6px 0;border-bottom:1px solid #f1f5f9">
            <span>${e(c.label)}：<b>${c.current} / ${c.limit}</b></span>
            ${tag(c.note, c.ok ? 'green' : 'peach')}
          </div>`).join('');
          const hitsHtml = res.hits.length
            ? res.hits.map(h => `<div class="mx-item ${h.level.startsWith('高危') ? 'mx-risk-high' : h.level.startsWith('中危') ? 'mx-risk-mid' : 'mx-risk-tip'}">
                <strong>「${e(h.word)}」 · ${e(h.level)}</strong>
                <p style="margin:4px 0 0;font-size:12.5px">${e(h.tip)}</p>
              </div>`).join('')
            : `<div class="mx-item" style="background:#ecfdf5;border-color:rgba(16,185,129,.3);color:#065f46"><strong>未检出违禁词与常见限流词</strong></div>`;
          showDialog(`违禁词 & 平台规则检查 · ${res.platform}`,
            `合规评分 ${res.score}/100 · 建议封面：${res.coverHint}`,
            `<div style="margin-bottom:12px">${checksHtml}</div><div style="margin-bottom:12px">${hitsHtml}</div>
            <div class="form-actions"><button type="button" class="button primary" data-act="close">知道了</button></div>`);
        } else if (act === 'tool-deai') {
          await runDeaiTool('');
        } else if (act === 'tool-deai-style') {
          await runDeaiTool(key);
        } else if (act === 'apply-deai') {
          const p = projectOf(state.selected);
          const newTitle = document.getElementById('mx-deai-title')?.value?.trim();
          const newBody = document.getElementById('mx-deai-body')?.value ?? '';
          if (p) {
            if (newTitle) p.title = newTitle;
            p[key] = newBody;
            if (typeof saveProject === 'function') await saveProject(p).catch(() => {});
            dlg.close();
            drawShell();
            showToast('已替换到当前编辑器');
          }
        } else if (act === 'tool-phone-preview') {
          const { p } = currentStudioDraft();
          const activeAccId = (p && memory.scopes.get(p.creationKey)) || mx.selectedAccount;
          const acc = accounts.find(a => a.id === activeAccId) || currentAccountObj();
          if (acc && ['xhs', 'dy', 'wx'].includes(acc.platform)) mx.previewPlatform = acc.platform;
          mx.previewDark = null;
          renderPhonePreviewDialog();
        } else if (act === 'preview-plat') {
          mx.previewPlatform = key;
          mx.previewDark = null;
          drawShell();
        } else if (act === 'preview-toggle-theme') {
          const curDark = mx.previewDark !== null ? mx.previewDark : (mx.previewPlatform === 'dy');
          mx.previewDark = !curDark;
          drawShell();
        } else if (act === 'pick-cover') {
          const inp = document.createElement('input');
          inp.type = 'file';
          inp.accept = 'image/*';
          inp.onchange = () => {
            const f = inp.files?.[0];
            if (!f) return;
            const url = URL.createObjectURL(f);
            if (key === '169') mx.cover169 = url;
            else mx.cover34 = url;
            drawShell();
          };
          inp.click();
        } else if (act === 'clear-cover') {
          if (key === '169') mx.cover169 = '';
          else mx.cover34 = '';
          drawShell();
        } else if (act === 'save-preview-draft') {
          const { p, field } = currentStudioDraft();
          const tEl = document.getElementById('mx-prev-edit-title');
          const bEl = document.getElementById('mx-prev-edit-body');
          if (p) {
            if (tEl) p.title = tEl.value.trim() || p.title;
            if (bEl) p[field] = bEl.value;
            if (typeof saveProject === 'function') await saveProject(p).catch(() => {});
          }
          state.route = 'studio';
          drawShell();
          window.scrollTo(0, 0);
          showToast('已保存改稿并返回内容创作');
        } else if (act === 'copy-formatted-post') {
          const { title, body } = currentStudioDraft();
          await navigator.clipboard.writeText(`${title}\n\n${body}`.trim());
          showToast('已复制标题和正文，可直接粘贴到平台后台');
        } else if (act === 'send-to-ext-queue') {
          const { p, title, body } = currentStudioDraft();
          const curAcc = (p && memory.scopes.get(p.creationKey)) || mx.selectedAccount;
          showDialog('发送到 Chrome「SoloPress 同步助手」队列',
            '勾选要发布的账号（支持一稿多发到抖音 + 小红书1号/2号 + 视频号），然后在 Chrome 右侧边栏一键安全填稿。',
            `<form data-mx-form="send-ext-queue" class="form">
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
                ${accounts.map(a => `<label style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid #e5e7eb;border-radius:10px;cursor:pointer">
                  <input type="checkbox" name="account_ids" value="${e(a.id)}" ${a.id === curAcc ? 'checked' : ''}>
                  <span><b>${e(a.name)}</b> <small class="mx-subtle">${e(platforms[a.platform]?.name || a.platform)}</small></span>
                </label>`).join('')}
              </div>
              <label class="field"><span>标题</span><input name="title" required value="${e(title)}"></label>
              <label class="field"><span>正文 / 描述</span><textarea name="body" rows="5">${e(body)}</textarea></label>
              <label class="field"><span>话题标签（选填）</span><input name="tags" placeholder="#传统文化 #自我成长"></label>
              <div class="form-actions">
                <button type="button" class="button" data-act="close">取消</button>
                <button type="submit" class="button mx-orange-btn">加入同步助手队列</button>
              </div>
            </form>`);
        } else if (act === 'copy-ext-path') {
          await navigator.clipboard.writeText('chrome-extension');
          showToast('已复制扩展子目录名（请在项目根目录选择 chrome-extension 文件夹）');
        } else if (act === 'bm-filter') {
          mx.bmFilter = key;
          drawShell();
        } else if (act === 'bm-main-mode') {
          mx.bmMainMode = key || 'radar';
          if (mx.bmMainMode === 'radar' && window.__mxNext?.reloadRadar) {
            window.__mxNext.reloadRadar();
          } else if (mx.bmMainMode === 'monid' && window.__mxMonid?.refreshStatus) {
            window.__mxMonid.refreshStatus(false);
          }
          drawShell();
        } else if (act === 'bm-subtab') {
          mx.bmSubTab = key;
          drawShell();
        } else if (act === 'bm-select') {
          mx.selectedBenchmarkId = key;
          await loadBenchmarkDetail(key);
          drawShell();
        } else if (act === 'bm-toggle-crawler') {
          mx.crawlerPanelOpen = !mx.crawlerPanelOpen;
          if (mx.crawlerPanelOpen) {
            mx.crawlerStatus = await mxApi('crawler/status').catch(() => mx.crawlerStatus);
            syncCrawlerPolling();
          }
          drawShell();
        } else if (act === 'bm-crawl-this') {
          const bm = mx.selectedBenchmarkDetail;
          if (!bm) return;
          const matchedAcc = accounts.find(a => a.platform === bm.platform);
          mx.crawlerPrefill = {
            platform: bm.platform,
            crawler_type: bm.url ? 'creator' : 'search',
            target: bm.url || bm.name,
            target_benchmark_id: bm.id,
            browserValue: matchedAcc ? ('profile:' + matchedAcc.id) : 'existing:9222',
          };
          mx.crawlerPanelOpen = true;
          mx.crawlerStatus = await mxApi('crawler/status').catch(() => mx.crawlerStatus);
          drawShell();
          showToast(`已预填「${bm.name}」的采集参数，确认窗口后点击「开始采集」`);
        } else if (act === 'bm-mine-bm-comments') {
          const bm = mx.selectedBenchmarkDetail;
          if (!bm) return;
          const lines = (bm.works || [])
            .map(w => String(w.top_comments || '').trim())
            .filter(Boolean)
            .join('\n');
          if (!lines) { showToast('该博主作品下暂无已采集评论'); return; }
          openCommentMinerDialog(lines.slice(0, 12000), `对标「${bm.name}」评论`);
        } else if (act === 'bm-mine-work-comments') {
          const w = (mx.selectedBenchmarkDetail?.works || []).find(x => x.id === key);
          if (!w || !String(w.top_comments || '').trim()) { showToast('这篇作品暂无已采集评论'); return; }
          openCommentMinerDialog(String(w.top_comments).trim().slice(0, 12000), `作品「${w.title.slice(0, 16)}」评论`);
        } else if (act === 'crawler-cancel') {
          const res = await mxApi('crawler/cancel', 'POST', { id: key });
          mx.crawlerStatus = res.status || mx.crawlerStatus;
          syncCrawlerPolling();
          drawShell();
          showToast(`已发送停止指令：${key}`);
        } else if (act === 'crawler-reimport') {
          const res = await mxApi('crawler/reimport', 'POST', { id: key });
          const imp = res.importSummary || {};
          await refreshMatrix();
          showToast(`重新入库完成：${imp.importedWorks || 0} 篇作品、${imp.matchedComments || 0} 条评论`);
        } else if (act === 'crawler-logs') {
          const res = await mxApi('crawler/job?id=' + encodeURIComponent(key));
          const j = res.job;
          if (!j) return;
          showDialog(`采集日志 · ${j.platformName || j.platform} (${j.id})`,
            `状态：${j.status} · 窗口：${j.browserLabel || ''} · 目录：${j.runDir || ''}`,
            `<div class="mx-prose" style="max-height:420px;font-family:ui-monospace,Menlo,monospace;font-size:12px;white-space:pre-wrap">${e((j.logs || []).join('\n') || '（暂无日志输出）')}</div>
            <div class="form-actions" style="margin-top:12px">
              ${j.status === 'running' ? `<button type="button" class="button mx-danger-btn" data-mx-act="crawler-cancel" data-key="${e(j.id)}">停止任务</button>` : ''}
              <button type="button" class="button primary" data-act="close">关闭</button>
            </div>`);
        } else if (act === 'bm-import-local') {
          const res = await mxApi('benchmarks/import-local', 'POST', {});
          await refreshMatrix();
          showToast(`导入完成：新增 ${res.importedCreators} 位博主、${res.importedWorks} 篇作品${res.matchedComments ? `、${res.matchedComments} 条评论` : ''}`);
        } else if (act === 'bm-add-work') {
          const bm = mx.selectedBenchmarkDetail;
          if (!bm) return;
          showDialog(`录入代表作 · ${bm.name}`, '填入作品标题、点赞收藏数据、逐字稿和评论，供 AI 深度拆解。',
            `<form data-mx-form="bm-work" class="form">
              <input type="hidden" name="benchmark_id" value="${e(bm.id)}">
              <label class="field"><span>作品标题</span><input name="title" required maxlength="200"></label>
              <div class="mx-form-grid">
                <label class="field"><span>播放</span><input name="views" type="number" min="0"></label>
                <label class="field"><span>点赞</span><input name="likes" type="number" min="0"></label>
                <label class="field"><span>评论</span><input name="comments" type="number" min="0"></label>
                <label class="field"><span>收藏</span><input name="saves" type="number" min="0"></label>
              </div>
              <label class="field"><span>作品链接（选填）</span><input name="url" placeholder="https://..."></label>
              <label class="field"><span>视频逐字稿 / 图文正文</span><textarea name="transcript" rows="6" placeholder="粘贴口播逐字稿或笔记正文"></textarea></label>
              <label class="field"><span>评论区高赞反馈</span><textarea name="top_comments" rows="3"></textarea></label>
              <div class="form-actions">
                <button type="button" class="button" data-act="close">取消</button>
                <button type="submit" class="button primary">保存作品</button>
              </div>
            </form>`);
        } else if (act === 'bm-view-work') {
          const w = (mx.selectedBenchmarkDetail?.works || []).find(x => x.id === key);
          if (!w) return;
          showDialog(w.title, `播 ${fmtNum(w.views)} · 赞 ${fmtNum(w.likes)} · 评 ${fmtNum(w.comments)} · 藏 ${fmtNum(w.saves)}`,
            `${w.url ? `<p style="margin:0 0 8px"><a class="mx-link-pill" href="${e(w.url)}" target="_blank" rel="noopener noreferrer">${icon('external')} 打开原帖</a></p>` : ''}
            <div class="mx-prose" style="max-height:300px">${e(w.transcript || '（未录入逐字稿）')}</div>
            ${w.top_comments ? `<h4 style="margin:12px 0 4px">评论区反馈</h4><div class="mx-prose" style="max-height:220px">${e(w.top_comments)}</div>` : ''}
            <div class="form-actions" style="margin-top:12px">
              ${w.top_comments ? `<button type="button" class="button mx-orange-btn" data-mx-act="bm-mine-work-comments" data-key="${e(w.id)}">${icon('wand')} 用这些评论挖痛点</button>` : ''}
              <button type="button" class="button primary" data-act="close">关闭</button>
            </div>`);
        } else if (act === 'bm-del-work') {
          if (!confirm('确认删除这篇作品？')) return;
          await mxApi('benchmarks/work/delete', 'POST', { id: key });
          await loadBenchmarkDetail(mx.selectedBenchmarkId);
          await refreshMatrix();
          showToast('已删除');
        } else if (act === 'bm-del') {
          if (!confirm('确认删除这位对标博主？')) return;
          await mxApi('benchmarks/delete', 'POST', { id: key });
          mx.selectedBenchmarkId = '';
          mx.selectedBenchmarkDetail = null;
          await refreshMatrix();
          showToast('已删除');
        } else if (act === 'bm-breakdown') {
          const bm = mx.selectedBenchmarkDetail;
          if (!bm) return;
          showDialog(`深度拆解博主 · ${bm.name}`,
            'AI 会分析该博主的爆款标题、前 3 秒钩子和内容节奏，并可顺手生成一条技巧提案放进你的某个账号待审核。',
            `<form data-mx-form="bm-breakdown-run" class="form">
              <input type="hidden" name="id" value="${e(bm.id)}">
              <label class="field"><span>将提炼出的可复刻技巧沉淀给哪个账号？</span>
                <select name="target_account_id">
                  <option value="">仅生成拆解报告</option>
                  ${accounts.map(a => `<option value="${e(a.id)}">${e(platforms[a.platform]?.name || a.platform)} · ${e(a.name)}</option>`).join('')}
                </select>
              </label>
              <div class="form-actions">
                <button type="button" class="button" data-act="close">取消</button>
                <button type="submit" class="button mx-orange-btn">开始深度拆解</button>
              </div>
            </form>`);
        } else if (act === 'mine-comments') {
          openCommentMinerDialog();
        } else if (act === 'adopt-topic') {
          const title = btn.getAttribute('data-title') || '';
          const hook = btn.getAttribute('data-hook') || '';
          if (title && Array.isArray(topics)) {
            topics.unshift({
              id: Date.now(), title, label: '评论痛点', status: '待筛选',
              source: '评论区挖掘', date: new Date().toISOString().slice(0, 10),
              summary: hook ? `开头钩子：${hook}` : '来自真实观众评论区高频提问',
            });
            showToast(`已将「${title.slice(0, 16)}」加入选题灵感`);
          }
        } else if (act === 'subtab') {
          mx.subTab = key;
          drawShell();
        } else if (act === 'open-platform-picker') {
          openPlatformPickerDialog();
        } else if (act === 'quick-connect-platform') {
          const meta = PLATFORM_CATALOG.find(p => p.key === key);
          if (!meta) return;
          const res = await mxApi('accounts/save', 'POST', {
            platform: meta.key,
            name: meta.defaultName,
            alias: meta.region === 'overseas' ? '海外号' : '主号',
            status: 'active',
            formats: meta.formats,
            positioning: meta.positioning,
            persona_rules: meta.persona,
            followers_count: 0,
            sync_persona: true,
          });
          await refreshMatrix();
          if (res?.account?.id) {
            showToast(`已添加「${meta.name}」，正在打开登录引导…`);
            openLoginGuideDialog(res.account.id);
          }
        } else if (act === 'add-account-for-platform') {
          openAccountDialog(null, key);
        } else if (act === 'add-account') {
          openAccountDialog(null);
        } else if (act === 'edit-account') {
          openAccountDialog(accounts.find(a => a.id === key) || currentAccountObj());
        } else if (act === 'delete-account') {
          if (!confirm('确认删除这个账号？已归档的数据不会丢失。')) return;
          await mxApi('accounts/delete', 'POST', { id: key });
          dlg.close();
          await refreshMatrix();
          showToast('账号已删除');
        } else if (act === 'add-pub') {
          openPublicationDialog(null);
        } else if (act === 'edit-pub') {
          openPublicationDialog(mx.publications.find(p => p.id === key));
        } else if (act === 'delete-pub') {
          if (!confirm('确认删除这条发布记录？')) return;
          await mxApi('publications/delete', 'POST', { id: key });
          await refreshMatrix();
          showToast('已删除');
        } else if (act === 'import-pub') {
          openImportTableDialog();
        } else if (act === 'new-skill') {
          openSkillDialog(null);
        } else if (act === 'edit-skill') {
          const sk = (mx.memoryData?.skills || []).find(s => s.skill_id === key);
          if (sk) openSkillDialog(sk);
        } else if (act === 'delete-skill') {
          if (!confirm('确认删除这条技巧？')) return;
          const ver = Number(btn.getAttribute('data-ver') || '1');
          await mxApi('skills/delete', 'POST', { account_id: mx.selectedAccount, skill_id: key, version: ver });
          await refreshMatrix();
          showToast('技巧已删除');
        } else if (act === 'edit-persona') {
          openPersonaDialog();
        } else if (act === 'run-learn') {
          mx.learningBusy = true;
          drawShell();
          try {
            const res = await mxApi('learn/run', 'POST', { account_id: mx.selectedAccount, auto_apply: false });
            mx.lastLearnResult = res;
            mx.subTab = 'skills';
            await refreshMatrix();
            showToast(res.proposals?.length ? `AI 提炼出 ${res.proposals.length} 条新技巧建议` : '已完成数据统计分析');
          } finally {
            mx.learningBusy = false;
            drawShell();
          }
        } else if (act === 'approve-prop') {
          await mxApi('learn/approve', 'POST', { id: key });
          await refreshMatrix();
          showToast('新技巧已采纳并生效');
        } else if (act === 'edit-approve-prop') {
          const prop = (mx.memoryData?.proposals || []).find(p => p.id === key);
          if (prop) openEditApproveDialog(prop);
        } else if (act === 'reject-prop') {
          await mxApi('learn/reject', 'POST', { id: key });
          await refreshMatrix();
          showToast('已忽略');
        } else if (act === 'settings-tab') {
          mx.settingsTab = key || 'ai';
          drawShell();
        } else if (act === 'open-ext-guide') {
          const extPath = '<SoloPress 项目目录>/chrome-extension';
          showDialog('安装 Chrome 同步助手扩展（3 步）',
            '装好后，在小红书、抖音、视频号官方后台点一下扩展图标就能一键安全填稿。',
            `<div class="mx-item">
              <ol style="margin:0;padding-left:18px;line-height:1.85;font-size:13.5px">
                <li>在 Chrome 地址栏输入 <code>chrome://extensions</code> 并开启右上角 <strong>开发者模式</strong>；</li>
                <li>点击左上角 <strong>加载已解压的扩展程序</strong>，选择以下文件夹：<br><code style="display:inline-block;margin-top:4px">${extPath}</code></li>
                <li>把「SoloPress 同步助手」固定到工具栏即可使用。</li>
              </ol>
            </div>
            <div class="form-actions" style="margin-top:12px">
              <button type="button" class="button" data-mx-act="copy-ext-path">${icon('file')} 复制文件夹路径</button>
              <button type="button" class="button primary" data-act="close">知道了</button>
            </div>`);
        } else if (act === 'set-llm-pref') {
          const res = await mxApi('llm/preference', 'POST', { preferred_provider: key || 'auto' });
          if (mx.overview && res.llmStatus) mx.overview.llmStatus = res.llmStatus;
          drawShell();
          showToast(`已切换优先模型通道：${key === 'gemini_cli' ? '优先 Gemini CLI' : key === 'codex' ? '优先 Codex' : key === 'api' ? '优先 API' : '自动选择'}`);
        } else if (act === 'test-gemini-cli') {
          showToast('正在测试官方 Gemini CLI 连通性…');
          const res = await mxApi('llm/test-gemini-cli', 'POST', {});
          showToast(`Gemini CLI 连通正常（${res.model || 'gemini'} · ${res.latencyMs || 0}ms）：${res.reply || 'OK'}`);
          await refreshMatrix();
        } else if (act === 'copy-gemini-login') {
          await navigator.clipboard.writeText('gemini');
          showToast('已复制登录命令，请在终端粘贴运行并完成 Google 登录');
        } else if (act === 'fill-gemini-preset') {
          modelServices.text.url = 'https://generativelanguage.googleapis.com/v1beta/openai';
          modelServices.text.model = 'gemini-4-hydrogen';
          persistModelServicesToServer();
          modelSettingsDialog();
          showToast('已填入 Gemini API 地址（默认 gemini-4-hydrogen），请填写你的 API Key');
        } else if (act === 'export-backup') {
          const backup = await mxApi('backup/export');
          const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `pianshang-backup-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          URL.revokeObjectURL(a.href);
          showToast('备份已下载');
        } else if (act === 'import-backup') {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = '.json,application/json';
          input.onchange = async () => {
            const file = input.files?.[0];
            if (!file) return;
            try {
              const parsed = JSON.parse(await file.text());
              const res = await mxApi('backup/import', 'POST', parsed);
              await refreshMatrix();
              showToast(`已恢复 ${res.imported.accounts} 个账号、${res.imported.publications} 篇样本`);
            } catch (err) {
              showToast(err.message || '恢复失败');
            }
          };
          input.click();
        }
      } catch (err) {
        showToast(err.message || '操作失败');
      }
    })();
  });

  function triggerSilentBackgroundSync(accountId) {
    if (!accountId) return;
    mxApi('accounts/sync', 'POST', { account_id: accountId, background: true }).catch(() => {});
    // Silently refresh dashboard data once headless background sync writes to SQLite
    [9000, 18000, 30000, 45000].forEach((delay) => {
      setTimeout(() => {
        if (document.hidden || mx.loading) return;
        pollBrowserLoginStatus(false);
      }, delay);
    });
  }

  async function syncAccountDataNow(accountId, silent = false) {
    if (!accountId || mx.syncingAccountId) return;
    mx.syncingAccountId = accountId;
    drawShell();
    try {
      const res = await mxApi('accounts/sync', 'POST', { account_id: accountId });
      await refreshMatrix();
      if (!silent) {
        const name = res.account?.name || accountId;
        showToast(`已同步「${name}」：粉丝 ${res.account?.followers_count ?? 0}，更新 ${res.savedPublications} 篇作品数据`);
      }
    } catch (err) {
      if (!silent) showToast(err.message || '同步失败，请确认该账号已登录');
    } finally {
      mx.syncingAccountId = '';
      drawShell();
    }
  }

  // Auto-detect login status & silent background sync completions
  let prevLoginMap = {};
  let prevSyncStampMap = {};
  async function pollBrowserLoginStatus(showDiffToast = false) {
    if (mx.loading || document.hidden) return;
    try {
      const ov = await mxApi('overview');
      const nextBp = ov.browserProfiles || {};
      let changed = false;
      let dataSynced = false;
      const newlyLoggedIn = [];
      const nextStamps = {};
      for (const acc of (ov.accounts || [])) {
        const was = Boolean(prevLoginMap[acc.id]?.loggedIn);
        const now = Boolean(nextBp[acc.id]?.loggedIn);
        const wasRun = Boolean(prevLoginMap[acc.id]?.running);
        const nowRun = Boolean(nextBp[acc.id]?.running);
        const stamp = `${acc.last_synced_at || 0}|${acc.followers_count || 0}|${acc.publicationCount || 0}|${acc.name || ''}`;
        nextStamps[acc.id] = stamp;
        if (prevSyncStampMap[acc.id] && prevSyncStampMap[acc.id] !== stamp) {
          changed = true;
          dataSynced = true;
        }
        if (was !== now || wasRun !== nowRun) changed = true;
        if (showDiffToast && !was && now) {
          newlyLoggedIn.push(acc);
        }
      }
      prevLoginMap = nextBp;
      prevSyncStampMap = nextStamps;
      if (changed) {
        mx.overview = ov;
        if (dataSynced) {
          syncAccountsIntoWorkspace(ov.accounts || []);
          if (mx.dashScope && mx.dashScope !== 'all') {
            await loadDashAccountPubs(mx.dashScope);
          }
        }
        if (['home', 'matrix', 'accounts'].includes(state.route)) drawShell();
      }
      for (const acc of newlyLoggedIn) {
        showToast(`「${acc.name}」登录成功`);
        triggerSilentBackgroundSync(acc.id);
      }
    } catch {}
  }

  document.addEventListener('input', (ev) => {
    const el = ev.target.closest('[data-mx-live-preview]');
    if (!el) return;
    const kind = el.getAttribute('data-mx-live-preview');
    const { p, field } = currentStudioDraft();
    if (kind === 'title') {
      const val = el.value;
      if (p) p.title = val;
      const tNode = document.getElementById('mx-live-prev-title');
      if (tNode) tNode.textContent = val || '（暂未填写标题）';
      const maxLen = Number(el.getAttribute('data-max') || '20');
      const pill = document.getElementById('mx-live-title-pill');
      if (pill) {
        const over = val.length > maxLen;
        pill.innerHTML = `标题字数：<b>${over ? `超出 ${val.length - maxLen} 字` : `${val.length}/${maxLen} 字`}</b>`;
        pill.style.cssText = over ? 'background:#fef2f2;color:#c43b3b;border-color:#fecaca' : '';
      }
    } else if (kind === 'body') {
      const val = el.value;
      if (p) p[field] = val;
      const bNode = document.getElementById('mx-live-prev-body');
      if (bNode) bNode.textContent = val || '（暂未填写正文或口播稿）';
      const pill = document.getElementById('mx-live-body-pill');
      if (pill) pill.innerHTML = `正文字数：<b>${val.length} / 1000 字</b>`;
    }
  });

  document.addEventListener('change', (ev) => {
    const gmSel = ev.target.closest('[data-mx-gcli-model]');
    if (gmSel) {
      const pref = mx.overview?.llmStatus?.preferredProvider || 'auto';
      mxApi('llm/preference', 'POST', { preferred_provider: pref, gemini_model: gmSel.value })
        .then((res) => {
          if (mx.overview && res.llmStatus) mx.overview.llmStatus = res.llmStatus;
          showToast(`已设置 Gemini CLI 模型：${gmSel.value || '默认（自动）'}`);
        })
        .catch((err) => showToast(err.message || '保存失败'));
      return;
    }
    const sel = ev.target.closest('[data-mx-preview-project]');
    if (!sel) return;
    state.selected = Number(sel.value) || sel.value;
    drawShell();
  });

  document.addEventListener('click', (ev) => {
    document.querySelectorAll('details.mx2-more-menu[open]').forEach(d => {
      if (!d.contains(ev.target) || ev.target.closest('.mx2-more-popover button')) d.removeAttribute('open');
    });
  });

  dlg.addEventListener('close', stopLoginGuideTimer);
  window.addEventListener('focus', () => pollBrowserLoginStatus(true));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pollBrowserLoginStatus(true);
  });
  setInterval(() => {
    const anyRunning = Object.values(mx.overview?.browserProfiles || {}).some(b => b.running);
    if (anyRunning) pollBrowserLoginStatus(true);
  }, 6000);

  window.__mxBridge = {
    getDraft() {
      const { p, field, title, body } = currentStudioDraft();
      const activeAccId = (p && memory.scopes.get(p.creationKey)) || mx.selectedAccount || accounts[0]?.id || '';
      const acc = accounts.find(a => a.id === activeAccId) || accounts[0] || null;
      const activeExp = (mx.overview?.experimentsByAccount?.[activeAccId] || []).find(x => x.status === 'active') || null;
      return { projectId: p?.id || state.selected || '', field, title, body, acc, activeExp };
    },
    async applyDraft(title, body, nextRoute = 'studio') {
      const { p, field } = currentStudioDraft();
      if (p) {
        if (title) p.title = title;
        if (typeof body === 'string') p[field] = body;
        if (typeof saveProject === 'function') await saveProject(p).catch(() => {});
      }
      if (nextRoute === 'cards' && typeof window.__mxCardsForceHydrate === 'function') {
        window.__mxCardsForceHydrate();
      }
      state.route = nextRoute || 'studio';
      state.mobile = false;
      drawShell();
      window.scrollTo(0, 0);
    },
    refreshAll() {
      refreshMatrix(true).catch(() => {});
    },
    setCover34(url) {
      mx.cover34 = url || '';
      mx.previewPlatform = 'xhs';
      mx.previewDark = false;
    },
    setCover34Silent(url) {
      mx.cover34 = url || '';
    },
    getCovers() {
      return { cover34: mx.cover34 || '', cover169: mx.cover169 || '' };
    },
    selectStudioAccount(accountId) {
      if (!accountId) return;
      mx.selectedAccount = accountId;
      const p = projectOf(state.selected);
      if (p && p.creationKey) memory.scopes.set(p.creationKey, accountId);
      const acc = accounts.find(a => a.id === accountId);
      if (acc && ['xhs', 'dy', 'wx'].includes(acc.platform)) {
        mx.previewPlatform = acc.platform;
      }
    },
  };

  setTimeout(() => {
    hydratePersistedSettings();
    refreshMatrix().then(() => {
      prevLoginMap = mx.overview?.browserProfiles || {};
      prevSyncStampMap = Object.fromEntries((mx.overview?.accounts || []).map(a => [
        a.id, `${a.last_synced_at || 0}|${a.followers_count || 0}|${a.publicationCount || 0}|${a.name || ''}`,
      ]));
    });
  }, 120);
})();
