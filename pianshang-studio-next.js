'use strict';

(function initPianshangStudioNext() {
  const rw = {
    sourceTitle: '',
    sourceBody: '',
    referenceText: '',
    draftKey: '',
    busy: false,
    provider: '',
    before: null,
    structure: [],
    variants: [],
    activeKey: 'contrast',
  };

  const radar = {
    loaded: false,
    loading: false,
    platform: 'all',
    onlyHits: false,
    includeOwn: true,
    sort: 'ratio',
    works: [],
    summary: { total: 0, hitCount: 0, topRatio: null, missingFollowers: 0 },
  };

  function fmtNum(v) {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v);
    if (!Number.isFinite(n)) return String(v);
    if (Math.abs(n) >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    return n.toLocaleString('zh-CN');
  }

  function localQuickQa(title, body, refText) {
    const full = `${title || ''}\n${body || ''}`.trim();
    const severeRules = [
      ['100%', '高概率'], ['绝对有效', '实测有效'], ['稳赚不赔', '风险可控'],
      ['包过', '显著提分'], ['国家级', '行业通用'], ['第一名', '头部表现'],
      ['加微信', '看主页合集'], ['加V', '看主页合集'], ['私信领', '评论区留言'],
      ['全网最', '实测最稳'], ['顶级', '高分'], ['根治', '明显改善'],
    ];
    const throttleRules = [
      ['总而言之', '说白了'], ['综上所述', '一句话总结'], ['不可否认', '说实话'],
      ['值得一提的是', '还有个关键点'], ['众所周知', '很多人踩过这个坑'],
      ['干货满满', '直接能抄'], ['不容错过', '建议先存'], ['显而易见', '很明显'],
      ['点击主页', '主页合集已整理'], ['免费领取', '主页合集自取'],
      ['宝子们', '大家'], ['家人们', '做这行的朋友'], ['深度解析', '拆开讲透'],
    ];
    const severe_hits = severeRules.filter(([w]) => full.includes(w)).map(([word, replace]) => ({ word, replace }));
    const throttle_hits = throttleRules.filter(([w]) => full.includes(w)).map(([word, replace]) => ({ word, replace }));

    const refClean = String(refText || '').replace(/\s+/g, '');
    const curClean = full.replace(/\s+/g, '');
    let dedup_rate = 92;
    if (refClean.length >= 12 && curClean.length >= 12) {
      const refSet = new Set();
      for (let i = 0; i <= refClean.length - 3; i++) refSet.add(refClean.slice(i, i + 3));
      let hit = 0;
      const tot = Math.max(curClean.length - 2, 1);
      for (let i = 0; i <= curClean.length - 3; i++) {
        if (refSet.has(curClean.slice(i, i + 3))) hit++;
      }
      dedup_rate = Math.max(12, Math.min(99, Math.round((1 - hit / tot) * 100)));
    }

    const t = String(title || '').trim();
    const b = String(body || '').trim();
    let hook = 52;
    if (t.length >= 8 && t.length <= 22) hook += 16;
    else if (t.length > 22) hook += 6;
    if (/\d/.test(t)) hook += 10;
    if (/[别没卡踩照改反为什么怎么]/.test(t)) hook += 12;
    if (/[?？：:]/.test(t)) hook += 4;
    hook = Math.min(96, Math.max(30, hook - severe_hits.length * 6));

    let pain = 50;
    if (/[别卡难坑没怕老板焦虑流水账错]/.test(b.slice(0, 120))) pain += 22;
    if (/❌|原句|误区|避坑|反例/.test(b)) pain += 14;
    if (b.length >= 120) pain += 8;
    pain = Math.min(95, pain);

    let natural = 88 - throttle_hits.length * 8 - severe_hits.length * 10;
    if (b.includes('。') && b.split('\n').filter(Boolean).length >= 4) natural += 5;
    natural = Math.max(35, Math.min(96, natural));

    let save_value = 48;
    if (/(?:^|\n)\s*(?:1\.|2\.|3\.|01|02|✅|【)/.test(b)) save_value += 24;
    if (/评论|打 1|打数字|收藏|合集|留言|选哪/.test(b)) save_value += 14;
    if (/\d+(?:%|倍|天|个|句|步|页|分钟|小时)/.test(b)) save_value += 8;
    save_value = Math.min(96, save_value);

    const score = Math.round(hook * 0.30 + pain * 0.25 + natural * 0.20 + save_value * 0.25);
    const grade = score >= 84 ? 'A 可发布' : score >= 68 ? 'B 待打磨' : 'C 需重写';
    return { score, grade, metrics: { hook, pain, natural, save_value }, severe_hits, throttle_hits, dedup_rate };
  }

  function hydrateRewriteFromDraft(force = false) {
    const draft = window.__mxBridge?.getDraft ? window.__mxBridge.getDraft() : {};
    const key = `${draft.projectId || ''}|${draft.acc?.id || ''}`;
    if (!force && rw.draftKey === key && (rw.sourceTitle || rw.sourceBody)) return;
    rw.draftKey = key;
    rw.sourceTitle = draft.title || '';
    rw.sourceBody = draft.body || '';
    rw.referenceText = draft.body || '';
    rw.before = localQuickQa(rw.sourceTitle, rw.sourceBody, '');
  }

  function activeVariant() {
    return rw.variants.find(v => v.key === rw.activeKey) || rw.variants[0] || null;
  }

  async function runRewritePipeline() {
    if (rw.busy) return;
    const draft = window.__mxBridge?.getDraft ? window.__mxBridge.getDraft() : {};
    rw.busy = true;
    drawShell();
    showToast('正在并行生成 3 版去 AI 味新稿并执行质检打分…');
    try {
      const resp = await fetch('/api/matrix/tools/rewrite-pipeline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account_id: draft.acc?.id || '',
          title: rw.sourceTitle,
          body: rw.sourceBody,
          reference_text: rw.referenceText || rw.sourceBody,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || '改写质检失败');
      rw.provider = data.provider || 'local';
      rw.before = data.before || localQuickQa(rw.sourceTitle, rw.sourceBody, '');
      rw.structure = Array.isArray(data.structure) ? data.structure : [];
      rw.variants = Array.isArray(data.variants) ? data.variants : [];
      if (rw.variants.length && !rw.variants.some(v => v.key === rw.activeKey)) {
        rw.activeKey = rw.variants[0].key;
      }
      showToast(`已生成 ${rw.variants.length} 套高分改写版并完成过审去重质检`);
    } catch (err) {
      showToast(err.message || '改写失败');
    } finally {
      rw.busy = false;
      drawShell();
    }
  }

  // Register full-page route `views.rewrite`
  if (typeof pages === 'object' && pages) {
    pages.rewrite = 'AI 改写与质检画布';
  }

  views.rewrite = function rewriteQaCanvasView() {
    hydrateRewriteFromDraft(false);
    const draft = window.__mxBridge?.getDraft ? window.__mxBridge.getDraft() : {};
    const acc = draft.acc;
    const before = rw.before || localQuickQa(rw.sourceTitle, rw.sourceBody, '');
    const cur = activeVariant();
    const curQa = cur ? (cur.qa || localQuickQa(cur.title, cur.body, rw.referenceText || rw.sourceBody)) : null;
    const totalRisks = curQa ? (curQa.severe_hits.length + curQa.throttle_hits.length) : (before.severe_hits.length + before.throttle_hits.length);

    const nodes = [
      { no: '01', title: '原稿输入', sub: `${(rw.sourceBody || '').length} 字`, state: 'done' },
      { no: '02', title: 'AI 三版改写', sub: rw.variants.length ? `已出 ${rw.variants.length} 版` : '待生成', state: rw.variants.length ? 'done' : 'active' },
      { no: '03', title: '过审 & 去重', sub: curQa ? `去重 ${curQa.dedup_rate}% · 风险 ${totalRisks}` : `原稿风险 ${totalRisks}`, state: curQa ? (totalRisks === 0 ? 'done' : 'warn') : 'idle' },
      { no: '04', title: '爆款打分', sub: curQa ? `${before.score} → ${curQa.score} 分` : `原稿 ${before.score} 分`, state: curQa ? 'done' : 'idle' },
      { no: '05', title: '成品直出', sub: '回填 / 套图工坊', state: curQa ? 'ready' : 'idle' },
    ];

    const flowHtml = `<div class="mx-flow-strip">
      ${nodes.map((n, i) => `
        <div class="mx-flow-node ${n.state}">
          <span class="mx-flow-num">${n.no}</span>
          <div>
            <strong>${e(n.title)}</strong>
            <small>${e(n.sub)}</small>
          </div>
        </div>
        ${i < nodes.length - 1 ? '<span class="mx-flow-arrow">→</span>' : ''}
      `).join('')}
    </div>`;

    const metricBar = (label, bVal, aVal) => {
      const val = aVal ?? bVal ?? 0;
      const delta = (aVal !== null && aVal !== undefined && bVal !== null && bVal !== undefined) ? (aVal - bVal) : 0;
      return `<div class="mx-meter-row">
        <div class="mx-meter-head">
          <span>${e(label)}</span>
          <span class="mx-meter-val"><b>${val}</b>/100 ${delta > 0 ? `<em class="up">+${delta}</em>` : delta < 0 ? `<em class="down">${delta}</em>` : ''}</span>
        </div>
        <div class="mx-meter-track"><div class="mx-meter-fill" style="width:${Math.min(100, Math.max(8, val))}%"></div></div>
      </div>`;
    };

    const variantPanel = cur && curQa
      ? `
        <div class="mx-variant-tabs">
          ${rw.variants.map(v => {
            const vq = v.qa || localQuickQa(v.title, v.body, rw.referenceText || rw.sourceBody);
            return `<button type="button" class="mx-variant-tab ${v.key === cur.key ? 'active' : ''}" data-nx-act="pick-variant" data-key="${e(v.key)}">
              <div><strong>${e(v.label)}</strong><small>${e(v.desc)}</small></div>
              <span class="mx-score-badge ${vq.score >= 84 ? 'good' : ''}">${vq.score} 分</span>
            </button>`;
          }).join('')}
        </div>

        <div class="mx-qa-grid">
          <section class="mx-card mx-qa-score-card">
            <div class="mx-card-head">
              <h3>④ 爆款打分跃升</h3>
              <span class="mx-pill-ok">${e(curQa.grade)}</span>
            </div>
            <div class="mx-score-jump">
              <div class="mx-score-box muted"><small>改写前</small><strong>${before.score}</strong><span>${e(before.grade)}</span></div>
              <span class="mx-score-arrow">→</span>
              <div class="mx-score-box hot"><small>改写后</small><strong>${curQa.score}</strong><span>${curQa.score - before.score >= 0 ? '+' : ''}${curQa.score - before.score} 分</span></div>
            </div>
            <div class="mx-meters">
              ${metricBar('前 3 秒 / 首屏钩子', before.metrics.hook, curQa.metrics.hook)}
              ${metricBar('痛点共鸣度', before.metrics.pain, curQa.metrics.pain)}
              ${metricBar('口语自然 / 去 AI 味', before.metrics.natural, curQa.metrics.natural)}
              ${metricBar('收藏 / 互动密度', before.metrics.save_value, curQa.metrics.save_value)}
            </div>
          </section>

          <section class="mx-card mx-qa-check-card">
            <div class="mx-card-head">
              <h3>③ 过审与去重质检</h3>
              ${totalRisks === 0
                ? '<span class="mx-pill-ok">✓ 过审质检通过</span>'
                : `<button type="button" class="button mx-orange-btn" style="min-height:28px;padding:3px 10px;font-size:12px" data-nx-act="clean-risks">一键替换全部 ${totalRisks} 处风险词</button>`}
            </div>
            <div class="mx-qa-kpis">
              <div class="mx-qa-kpi ${curQa.severe_hits.length ? 'bad' : 'ok'}"><small>严重违规</small><strong>${curQa.severe_hits.length}</strong></div>
              <div class="mx-qa-kpi ${curQa.throttle_hits.length ? 'warn' : 'ok'}"><small>限流 / AI词</small><strong>${curQa.throttle_hits.length}</strong></div>
              <div class="mx-qa-kpi ok"><small>原片去重</small><strong>${curQa.dedup_rate}%</strong></div>
            </div>
            <div class="mx-risk-list">
              ${curQa.severe_hits.map(h => `<span class="mx-risk-pill bad">违规「${e(h.word)}」→ ${e(h.replace)}</span>`).join('')}
              ${curQa.throttle_hits.map(h => `<span class="mx-risk-pill warn">限流/AI「${e(h.word)}」→ ${e(h.replace)}</span>`).join('')}
              ${totalRisks === 0 ? '<p class="mx-subtle" style="margin:6px 0 0">未检测到高危违禁词、导流词或典型 AI 翻译腔，可直接进入视觉排版或发布。</p>' : ''}
            </div>
            ${rw.structure.length ? `<div class="mx-struct-strip">
              <div class="mx-subtle" style="font-weight:600;margin-bottom:6px">六点爆款结构拆解</div>
              <div class="mx-struct-grid">
                ${rw.structure.map(s => `<div class="mx-struct-item"><b>${e(s.tag)}</b><span>${e(s.text)}</span></div>`).join('')}
              </div>
            </div>` : ''}
          </section>
        </div>

        <section class="mx-card" style="margin-top:14px">
          <div class="mx-card-head">
            <h3>⑤ 最终可用成品（可直接微调后回填或出套图）</h3>
            <div class="inline">
              <button type="button" class="button" data-nx-act="copy-variant">${icon('file')} 复制成品</button>
              <button type="button" class="button" data-nx-act="apply-to-studio">${icon('check')} 回填到内容创作</button>
              <button type="button" class="button primary" data-nx-act="send-to-cards">${icon('layout')} 直送小红书套图工坊 →</button>
            </div>
          </div>
          <label class="field">
            <span>优化标题（当前 ${cur.title.length} 字）</span>
            <input data-nx-var="title" value="${e(cur.title)}">
          </label>
          <label class="field">
            <span>正文 / 口播成品</span>
            <textarea data-nx-var="body" rows="11" style="width:100%;font-size:13.5px;line-height:1.7;padding:10px 12px;border-radius:10px;border:1px solid #cbd5e1">${e(cur.body)}</textarea>
          </label>
          ${cur.tags ? `<div class="mx-subtle" style="font-size:12.5px">建议标签：<code>${e(cur.tags)}</code></div>` : ''}
        </section>`
      : `<section class="mx-card mx-rewrite-empty">
          <div class="mx-rewrite-empty-inner">
            <span class="mx-pill-hot">AI 三版改写 + 量化质检</span>
            <h2>点击「一键生成 3 版并打分」，把初稿变成高分成品</h2>
            <p class="mx-subtle">自动结合「${e(acc?.name || '当前账号')}」的专属技巧与进行中对照实验，一次生成 <strong>口语急救版 / 干货清单版 / 改稿对比版</strong>，同步输出原稿去重率%、违禁/AI腔一键替换、以及改前 → 改后 4 维打分。</p>
            <div class="mx-qa-kpis" style="max-width:440px;margin:16px auto">
              <div class="mx-qa-kpi"><small>当前原稿评分</small><strong>${before.score} 分</strong></div>
              <div class="mx-qa-kpi ${before.severe_hits.length + before.throttle_hits.length ? 'warn' : 'ok'}"><small>待清理风险词</small><strong>${before.severe_hits.length + before.throttle_hits.length} 处</strong></div>
              <div class="mx-qa-kpi"><small>当前分级</small><strong>${e(before.grade.split(' ')[0])} 级</strong></div>
            </div>
            <button type="button" class="button mx-orange-btn" style="min-height:42px;padding:0 22px;font-size:14px" data-nx-act="run-rewrite" ${rw.busy ? 'disabled' : ''}>${icon('wand')} ${rw.busy ? '正在生成 3 版并质检…' : '一键生成 3 版并打分 →'}</button>
          </div>
        </section>`;

    return `<section class="mx-preview-topbar mx-airy-bar">
      <div class="mx-studio-group">
        <button type="button" class="button" data-act="nav" data-key="studio">← 返回内容创作</button>
        <strong style="font-size:15.5px;color:#111827">AI 改写与质检画布</strong>
        <span class="tag">${e(acc?.name || '默认账号')}</span>
        ${rw.provider ? `<span class="mx-pill-ok">✓ 4 项质检就绪</span>` : ''}
      </div>
      <div class="mx-studio-group">
        <button type="button" class="button" data-nx-act="sync-draft">${icon('refresh')} 重新载入草稿</button>
        <button type="button" class="button mx-orange-btn" data-nx-act="run-rewrite" ${rw.busy ? 'disabled' : ''}>${icon('wand')} ${rw.busy ? '正在生成 3 版…' : '一键生成 3 版并打分'}</button>
      </div>
    </section>
    ${flowHtml}
    <div class="mx-rewrite-layout">
      <div class="mx-rewrite-left">
        <section class="mx-card">
          <div class="mx-card-head"><h3>① 原稿 / 对标口播输入</h3></div>
          <label class="field">
            <span>原稿标题</span>
            <input data-nx-src="sourceTitle" value="${e(rw.sourceTitle)}" placeholder="输入你的初稿标题或对标爆款标题">
          </label>
          <label class="field">
            <span>原稿正文 / 对标逐字稿</span>
            <textarea data-nx-src="sourceBody" rows="11" style="width:100%;font-size:13px;line-height:1.65;padding:10px 12px;border-radius:10px;border:1px solid #cbd5e1" placeholder="贴入你的草稿，或从「低粉爆款雷达」一键带入对标逐字稿…">${e(rw.sourceBody)}</textarea>
          </label>
          <details class="mx-disclosure">
            <summary>对标原文去重比对（选填 · 默认与原稿比对）</summary>
            <textarea data-nx-src="referenceText" rows="4" style="width:100%;margin-top:8px;font-size:12.5px;padding:8px 10px;border-radius:8px;border:1px solid #cbd5e1" placeholder="如果改写外部爆款，可把原片逐字稿贴在这里，系统会精确计算 3-gram 去重率">${e(rw.referenceText)}</textarea>
          </details>
        </section>
      </div>
      <div class="mx-rewrite-right">
        ${variantPanel}
      </div>
    </div>`;
  };

  // =========================================================================
  // PART A: LOW-FOLLOWER VIRAL RATIO RADAR (低粉爆款赞粉比雷达)
  // =========================================================================
  async function loadRadarData(redraw = true) {
    if (radar.loading) return;
    radar.loading = true;
    try {
      const qs = new URLSearchParams({
        platform: radar.platform === 'all' ? '' : radar.platform,
        min_ratio: radar.onlyHits ? '5' : '0',
        sort: radar.sort,
        include_own: radar.includeOwn ? '1' : '0',
      });
      const resp = await fetch('/api/matrix/radar?' + qs.toString());
      const data = await resp.json();
      if (resp.ok) {
        radar.works = data.works || [];
        radar.summary = data.summary || { total: 0, hitCount: 0, topRatio: null, missingFollowers: 0 };
        radar.loaded = true;
      }
    } catch {
      // ignore transient error
    } finally {
      radar.loading = false;
      if (redraw && state.route === 'benchmark') drawShell();
    }
  }

  function renderRadarView() {
    if (!radar.loaded && !radar.loading) {
      setTimeout(() => loadRadarData(true), 20);
    }
    const platBtns = [
      ['all', '全平台'], ['xhs', '小红书'], ['dy', '抖音'], ['wx', '视频号'], ['bili', 'B站'],
    ].map(([k, label]) => `<button type="button" class="mx-chip-btn ${radar.platform === k ? 'solid-accent' : ''}" data-nx-act="radar-plat" data-key="${k}">${label}</button>`).join('');

    const cards = radar.works.length
      ? `<div class="mx-radar-grid">${radar.works.map((w, idx) => {
          const rt = w.like_follower_ratio;
          const isHot = w.is_low_fan_hit || (rt !== null && rt >= 5);
          const ratioBadge = rt !== null
            ? `<span class="mx-ratio-badge ${isHot ? 'hot' : ''}">赞粉比 ${rt}x</span>`
            : `<span class="mx-ratio-badge muted">待补粉丝数</span>`;
          return `<article class="mx-radar-card ${isHot ? 'hit' : ''}">
            <div class="mx-radar-card-top">
              <div class="mx-radar-plat-wrap">
                <span class="mx-plat-tile">${e(w.platformName || w.platform)}</span>
                ${w.source === 'own' ? '<span class="tag blue">我的实测</span>' : '<span class="tag">外部对标</span>'}
                ${isHot ? '<span class="mx-pill-hot">低粉黑马</span>' : ''}
              </div>
              ${ratioBadge}
            </div>
            <h3 class="mx-radar-title" title="${e(w.title)}">${e(w.title)}</h3>
            <div class="mx-radar-author">
              <span>@${e(w.creator_name || '未知博主')}</span>
              <span>粉丝 ${w.creator_followers ? fmtNum(w.creator_followers) : '未填'}</span>
              ${w.published_at ? `<span>${e(String(w.published_at).slice(0, 10))}</span>` : ''}
            </div>
            <div class="mx-radar-metrics">
              <span>赞 <b>${fmtNum(w.likes ?? 0)}</b></span>
              <span>藏 <b>${fmtNum(w.saves ?? 0)}</b></span>
              <span>评 <b>${fmtNum(w.comments ?? 0)}</b></span>
              ${w.views ? `<span>播 <b>${fmtNum(w.views)}</b></span>` : ''}
              ${w.ctr ? `<span>CTR <b>${w.ctr}%</b></span>` : ''}
            </div>
            <div class="mx-radar-actions">
              <button type="button" class="button mx-ai-soft" style="min-height:30px;padding:4px 10px;font-size:12px" data-nx-act="radar-to-rewrite" data-idx="${idx}">${icon('wand')} 进改写质检台</button>
              <button type="button" class="button" style="min-height:30px;padding:4px 10px;font-size:12px" data-nx-act="radar-to-cards" data-idx="${idx}">${icon('layout')} 一键做套图</button>
            </div>
          </article>`;
        }).join('')}</div>`
      : `<div class="mx-card mx-empty">
          <p>${radar.onlyHits ? '当前筛选条件下暂无赞粉比 ≥ 5x 的作品。可关闭「只看低粉黑马」或点右上角快速录入/采集新爆款。' : '雷达库暂时为空。点上方「快速录入爆款算赞粉比」或启动 MediaCrawler 采集小红书/抖音关键词即可自动计算赞粉比。'}</p>
        </div>`;

    return `<section class="mx-radar-hero">
      <div class="mx-radar-hero-head">
        <div>
          <span class="mx-pill-hot">TOPIC RADAR · 低粉爆款雷达</span>
          <h2>用「赞粉比」锁定小号也能跑出自然流的真选题</h2>
          <p class="mx-subtle">大号发什么都火，不代表 30 粉新号发也能火。自动计算 <code>赞粉比 = 点赞 ÷ 粉丝数</code>，高亮标出低粉高赞黑马，一键送入改写质检台或套图工坊。</p>
        </div>
        <div class="mx-radar-kpis">
          <div class="mx-radar-kpi"><small>雷达素材</small><strong>${radar.summary.total}</strong></div>
          <div class="mx-radar-kpi hot"><small>低粉黑马</small><strong>${radar.summary.hitCount}</strong></div>
          <div class="mx-radar-kpi"><small>最高赞粉比</small><strong>${radar.summary.topRatio !== null ? radar.summary.topRatio + 'x' : '—'}</strong></div>
        </div>
      </div>
      <div class="mx-radar-toolbar">
        <div class="mx-studio-group">${platBtns}</div>
        <div class="mx-studio-group">
          <label class="mx-check"><input type="checkbox" data-nx-toggle="onlyHits" ${radar.onlyHits ? 'checked' : ''}><span>只看低粉黑马 (≥5x)</span></label>
          <label class="mx-check"><input type="checkbox" data-nx-toggle="includeOwn" ${radar.includeOwn ? 'checked' : ''}><span>含我的实测标杆</span></label>
          <select class="mx-mini-select" data-nx-select="sort">
            <option value="ratio" ${radar.sort === 'ratio' ? 'selected' : ''}>按赞粉比排序</option>
            <option value="likes" ${radar.sort === 'likes' ? 'selected' : ''}>按点赞排序</option>
            <option value="saves" ${radar.sort === 'saves' ? 'selected' : ''}>按收藏排序</option>
            <option value="recent" ${radar.sort === 'recent' ? 'selected' : ''}>按最新排序</option>
          </select>
          <button type="button" class="button mx-ai-soft" style="min-height:32px;padding:4px 12px;font-size:12.5px" data-dycli-act="open-search">${icon('search')} 抖音官方直搜</button>
          <button type="button" class="button mx-orange-btn" style="min-height:32px;padding:4px 12px;font-size:12.5px" data-nx-act="radar-quick-add">${icon('add')} 录入爆款算赞粉比</button>
          <button type="button" class="button" style="min-height:32px;padding:4px 10px;font-size:12.5px" data-nx-act="radar-refresh">${icon('refresh')} 刷新</button>
        </div>
      </div>
    </section>
    ${cards}`;
  }

  function openQuickRadarAddDialog() {
    showDialog('快速录入低粉爆款（自动算赞粉比）',
      '填上博主粉丝数和这篇爆款的点赞/收藏数，系统会自动算出赞粉比并判断是否为低粉黑马。',
      `<form data-nx-form="quick-radar-add" class="form">
        <div class="mx-form-grid">
          <label class="field"><span>平台</span>
            <select name="platform">
              <option value="xhs">小红书</option>
              <option value="dy">抖音</option>
              <option value="wx">视频号</option>
              <option value="bili">B站</option>
            </select>
          </label>
          <label class="field"><span>博主昵称</span><input name="creator_name" placeholder="例如：小陈职场笔记" required></label>
        </div>
        <div class="mx-form-grid">
          <label class="field"><span>博主粉丝数（用于算赞粉比）</span><input name="followers" type="number" min="1" placeholder="例如：850" required></label>
          <label class="field"><span>这篇作品点赞数</span><input name="likes" type="number" min="0" placeholder="例如：6200" required></label>
        </div>
        <div class="mx-form-grid">
          <label class="field"><span>收藏数（选填）</span><input name="saves" type="number" min="0" placeholder="例如：4800"></label>
          <label class="field"><span>评论数（选填）</span><input name="comments" type="number" min="0" placeholder="例如：190"></label>
        </div>
        <label class="field"><span>爆款标题</span><input name="title" placeholder="粘贴爆款标题" required></label>
        <label class="field"><span>正文 / 口播逐字稿（选填，方便一键送入改写质检台）</span><textarea name="transcript" rows="4" placeholder="粘贴爆款正文或关键段落"></textarea></label>
        <div class="form-actions">
          <button type="button" class="button" data-act="close">取消</button>
          <button type="submit" class="button primary">入库并计算赞粉比</button>
        </div>
      </form>`);
  }

  window.__mxNext = {
    renderRadarView,
    reloadRadar: () => loadRadarData(true),
    openRewriteWith({ title = '', body = '', referenceText = '' } = {}) {
      rw.sourceTitle = title;
      rw.sourceBody = body;
      rw.referenceText = referenceText || body;
      rw.draftKey = `custom|${Date.now()}`;
      rw.before = localQuickQa(rw.sourceTitle, rw.sourceBody, '');
      rw.variants = [];
      rw.structure = [];
      rw.provider = '';
      state.route = 'rewrite';
      state.mobile = false;
      drawShell();
      window.scrollTo(0, 0);
    },
  };

  // --- Event Listeners ---
  document.addEventListener('input', (ev) => {
    const srcEl = ev.target.closest('[data-nx-src]');
    if (srcEl) {
      rw[srcEl.getAttribute('data-nx-src')] = srcEl.value;
      rw.before = localQuickQa(rw.sourceTitle, rw.sourceBody, '');
      return;
    }
    const varEl = ev.target.closest('[data-nx-var]');
    if (varEl) {
      const cur = activeVariant();
      if (!cur) return;
      cur[varEl.getAttribute('data-nx-var')] = varEl.value;
      cur.qa = localQuickQa(cur.title, cur.body, rw.referenceText || rw.sourceBody);
    }
  });

  document.addEventListener('change', (ev) => {
    const tog = ev.target.closest('[data-nx-toggle]');
    if (tog) {
      radar[tog.getAttribute('data-nx-toggle')] = Boolean(tog.checked);
      loadRadarData(true);
      return;
    }
    const sel = ev.target.closest('[data-nx-select]');
    if (sel) {
      radar[sel.getAttribute('data-nx-select')] = sel.value;
      loadRadarData(true);
    }
  });

  document.addEventListener('submit', (ev) => {
    const form = ev.target.closest('form[data-nx-form="quick-radar-add"]');
    if (!form) return;
    ev.preventDefault();
    ev.stopPropagation();
    const fd = new FormData(form);
    (async () => {
      try {
        const bmResp = await fetch('/api/matrix/benchmarks/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            platform: fd.get('platform') || 'xhs',
            name: fd.get('creator_name') || '',
            followers: Number(fd.get('followers') || 0),
          }),
        });
        const bmData = await bmResp.json();
        if (!bmResp.ok || !bmData.benchmark?.id) throw new Error(bmData.error || '创建博主失败');
        const wkResp = await fetch('/api/matrix/benchmarks/work/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            benchmark_id: bmData.benchmark.id,
            title: fd.get('title') || '',
            likes: Number(fd.get('likes') || 0),
            saves: fd.get('saves') ? Number(fd.get('saves')) : null,
            comments: fd.get('comments') ? Number(fd.get('comments')) : null,
            transcript: fd.get('transcript') || '',
          }),
        });
        const wkData = await wkResp.json();
        if (!wkResp.ok) throw new Error(wkData.error || '保存爆款作品失败');
        if (typeof dlg !== 'undefined' && dlg?.open) dlg.close();
        await loadRadarData(true);
        if (window.__mxBridge?.refreshAll) window.__mxBridge.refreshAll();
        showToast('已入库并计算赞粉比');
      } catch (err) {
        showToast(err.message || '保存失败');
      }
    })();
  });

  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-nx-act]');
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    const act = btn.getAttribute('data-nx-act');
    const key = btn.getAttribute('data-key') || '';

    (async () => {
      try {
        if (act === 'open-rewrite') {
          hydrateRewriteFromDraft(true);
          state.route = 'rewrite';
          state.mobile = false;
          drawShell();
          window.scrollTo(0, 0);
        } else if (act === 'sync-draft') {
          hydrateRewriteFromDraft(true);
          drawShell();
          showToast('已同步最新内容创作草稿');
        } else if (act === 'run-rewrite') {
          await runRewritePipeline();
        } else if (act === 'pick-variant') {
          rw.activeKey = key;
          drawShell();
        } else if (act === 'clean-risks') {
          const cur = activeVariant();
          if (!cur) return;
          const qa = cur.qa || localQuickQa(cur.title, cur.body, rw.referenceText || rw.sourceBody);
          const allHits = [...qa.severe_hits, ...qa.throttle_hits];
          for (const h of allHits) {
            cur.title = cur.title.split(h.word).join(h.replace);
            cur.body = cur.body.split(h.word).join(h.replace);
          }
          cur.qa = localQuickQa(cur.title, cur.body, rw.referenceText || rw.sourceBody);
          drawShell();
          showToast(`已一键替换全部 ${allHits.length} 处风险与 AI 腔词`);
        } else if (act === 'copy-variant') {
          const cur = activeVariant();
          if (!cur) return;
          await navigator.clipboard.writeText(`${cur.title}\n\n${cur.body}${cur.tags ? '\n\n' + cur.tags : ''}`.trim());
          showToast('已复制标题、正文和标签');
        } else if (act === 'apply-to-studio') {
          const cur = activeVariant();
          if (!cur || !window.__mxBridge?.applyDraft) return;
          await window.__mxBridge.applyDraft(cur.title, cur.body, 'studio');
          showToast('已将成品回填到内容创作编辑器');
        } else if (act === 'send-to-cards') {
          const cur = activeVariant();
          if (!cur || !window.__mxBridge?.applyDraft) return;
          await window.__mxBridge.applyDraft(cur.title, cur.body, 'cards');
          showToast('已将高分成品直送小红书 3:4 套图工坊');
        } else if (act === 'radar-plat') {
          radar.platform = key || 'all';
          await loadRadarData(true);
        } else if (act === 'radar-refresh') {
          await loadRadarData(true);
          showToast('雷达赞粉比数据已刷新');
        } else if (act === 'radar-quick-add') {
          openQuickRadarAddDialog();
        } else if (act === 'radar-to-rewrite') {
          const idx = Number(btn.getAttribute('data-idx') || '0');
          const w = radar.works[idx];
          if (!w) return;
          window.__mxNext.openRewriteWith({
            title: w.title || '',
            body: w.transcript || `对标爆款标题：${w.title}\n（点赞 ${w.likes || 0}，收藏 ${w.saves || 0}，赞粉比 ${w.like_follower_ratio || '—'}x）\n\n请基于这个爆款切入角度，为我当前账号重写一篇原创高点击内容。`,
            referenceText: w.transcript || w.title || '',
          });
        } else if (act === 'radar-to-cards') {
          const idx = Number(btn.getAttribute('data-idx') || '0');
          const w = radar.works[idx];
          if (!w || !window.__mxBridge?.applyDraft) return;
          await window.__mxBridge.applyDraft(
            w.title || '',
            w.transcript || `## 01 爆款核心切入点\n${w.title}\n\n---\n\n## 02 直接可抄的 3 步框架\n1. 先抛痛点反差\n2. 给出具体前后对比\n3. 结尾引导评论区互动`,
            'cards',
          );
          showToast('已带入小红书套图工坊');
        }
      } catch (err) {
        showToast(err.message || '操作失败');
      }
    })();
  });
})();
