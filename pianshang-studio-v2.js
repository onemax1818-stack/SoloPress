'use strict';

(function initPianshangStudioV2() {
  const st = {
    step: 'write', // 'write' | 'visual' | 'publish'
    ideaPrompt: '',
    aiDraftBusy: false,
    aiSplitBusy: false,
    autoSavedAt: '',
    videoPath: '',
    coverPath: '',
    xhsDeckSyncedKey: '',
    xhsUrls: [],
    xhsSlides: [],
  };

  let saveTimer = null;

  function activeAccount() {
    const bridge = window.__mxBridge;
    const d = bridge?.getDraft ? bridge.getDraft() : {};
    return d.acc || (typeof accounts !== 'undefined' && accounts[0]) || { id: 'xhs-1', name: '小红书1号', platform: 'xhs' };
  }

  function currentDraftObj() {
    const bridge = window.__mxBridge;
    const d = bridge?.getDraft ? bridge.getDraft() : { title: '', body: '', field: 'post', acc: null, activeExp: null };
    const p = typeof projectOf === 'function' ? projectOf(state.selected) : null;
    const acc = d.acc || activeAccount();
    const field = acc.platform === 'xhs' ? 'post' : 'script';
    const title = p ? (p.title || '') : (d.title || '');
    const body = p ? (p[field] || p.post || p.script || '') : (d.body || '');
    return { p, field, title, body, acc, activeExp: d.activeExp };
  }

  function platformLabel(acc) {
    if (!acc) return '';
    const map = {
      xhs: '小红书', dy: '抖音', wx: '视频号', bili: 'B站', ks: '快手', mp: '公众号', zhihu: '知乎', toutiao: '头条',
      youtube: 'YouTube', tiktok: 'TikTok', x: 'X (Twitter)', instagram: 'Instagram', threads: 'Threads', linkedin: 'LinkedIn',
    };
    const pName = map[acc.platform] || acc.platform;
    if (acc.name === pName) return acc.name;
    return `${pName} · ${acc.name}`;
  }

  function quickCheck(title, body, platform) {
    const titleLimits = { xhs: 20, dy: 30, wx: 30, bili: 80, youtube: 100, tiktok: 150, x: 280, instagram: 100, threads: 500, linkedin: 150 };
    const maxTitle = titleLimits[platform] || 30;
    const t = String(title || '').trim();
    const b = String(body || '').trim();
    const full = `${t}\n${b}`;
    const rules = [
      ['100%', '高概率'], ['绝对有效', '实测有效'], ['稳赚不赔', '风险可控'],
      ['包过', '显著提分'], ['国家级', '行业通用'], ['第一名', '头部表现'],
      ['加微信', '看主页合集'], ['加V', '看主页合集'], ['私信领', '评论区留言'],
      ['总而言之', '说白了'], ['综上所述', '一句话总结'], ['不可否认', '说实话'],
      ['值得一提的是', '还有个关键点'], ['干货满满', '直接能抄'],
      ['点击主页', '主页合集已整理'], ['免费领取', '主页合集自取'], ['宝子们', '大家'],
    ];
    const hits = rules.filter(([w]) => full.includes(w)).map(([word, replace]) => ({ word, replace }));

    let score = 56;
    if (t.length >= 8 && t.length <= maxTitle) score += 12;
    else if (t.length > 0) score += 4;
    if (/\d/.test(t)) score += 6;
    if (/[别没卡踩照改反为什么怎么]/.test(t)) score += 7;
    if (b.length >= 100) score += 6;
    if (/(?:^|\n)\s*(?:1\.|2\.|3\.|01|02|❌|✅|【)/.test(b)) score += 8;
    if (/评论|收藏|合集|打数字|打 1|留言/.test(b)) score += 6;
    score = Math.max(30, Math.min(96, score - hits.length * 8));
    const grade = score >= 84 ? 'A 可发布' : score >= 68 ? 'B 待打磨' : 'C 需优化';
    return { maxTitle, titleLen: t.length, overTitle: t.length > maxTitle, hits, score, grade };
  }

  function persistCurrentDraft(title, body) {
    const { p, field } = currentDraftObj();
    if (!p) return;
    p.title = title;
    p[field] = body;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (typeof saveProject === 'function') saveProject(p).catch(() => {});
      const now = new Date();
      st.autoSavedAt = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const badge = document.getElementById('sv2-autosave-badge');
      if (badge) badge.textContent = `已保存 ${st.autoSavedAt}`;
    }, 350);
  }

  function updateLivePreviewDom(title, body) {
    const { acc } = currentDraftObj();
    const qa = quickCheck(title, body, acc.platform);
    const tEl = document.getElementById('sv2-phone-title');
    if (tEl) tEl.textContent = title || '在这里输入标题，手机预览实时更新';
    const bEl = document.getElementById('sv2-phone-body');
    if (bEl) bEl.textContent = body || '写下正文或口播稿后，这里会立刻呈现真实发布效果。';
    const cEl = document.getElementById('sv2-title-counter');
    if (cEl) {
      cEl.textContent = qa.overTitle ? `超出 ${qa.titleLen - qa.maxTitle} 字` : `${qa.titleLen} / ${qa.maxTitle} 字`;
      cEl.className = `sv2-counter ${qa.overTitle ? 'bad' : qa.titleLen >= 8 ? 'ok' : ''}`;
    }
    const checkBox = document.getElementById('sv2-health-card');
    if (checkBox) checkBox.innerHTML = renderHealthInner(qa);
  }

  function renderHealthInner(qa) {
    const titleOk = qa.titleLen >= 6 && !qa.overTitle;
    const riskOk = qa.hits.length === 0;
    return `<div class="sv2-health-row">
        <span class="sv2-dot ${titleOk ? 'ok' : 'warn'}"></span>
        <span>标题长度</span>
        <strong>${qa.titleLen === 0 ? '未填写' : qa.overTitle ? `超出 ${qa.titleLen - qa.maxTitle} 字` : `${qa.titleLen}/${qa.maxTitle} 字 · 合适`}</strong>
      </div>
      <div class="sv2-health-row">
        <span class="sv2-dot ${riskOk ? 'ok' : 'bad'}"></span>
        <span>违规 / AI 腔词</span>
        <strong>${riskOk ? '0 处 · 通过' : `${qa.hits.length} 处待清理`}</strong>
        ${!riskOk ? `<button type="button" class="sv2-inline-fix" data-sv2-act="fix-risks">一键修复</button>` : ''}
      </div>
      <div class="sv2-health-row">
        <span class="sv2-dot ${qa.score >= 84 ? 'ok' : qa.score >= 68 ? 'warn' : 'bad'}"></span>
        <span>爆款预估分</span>
        <strong>${qa.score} 分 · ${e(qa.grade)}</strong>
      </div>`;
  }

  function ensureXhsDeck(acc, title, body, activeExp, force = false) {
    if (!window.__mxCardsApi) return;
    const key = `${acc.id}|${window.__mxCardsApi.getState().theme}|${title}|${body.slice(0, 120)}`;
    if (!force && st.xhsDeckSyncedKey === key && st.xhsUrls.length) return;
    st.xhsDeckSyncedKey = key;
    if (acc.name?.includes('道') || acc.name?.includes('守藏')) {
      if (!st.xhsUrls.length) window.__mxCardsApi.setTheme('scroll');
    } else if (acc.name?.includes('职场')) {
      if (!st.xhsUrls.length) window.__mxCardsApi.setTheme('emergency');
    }
    const res = window.__mxCardsApi.syncAndRender(title, body, acc.name, activeExp);
    st.xhsSlides = res.deck || [];
    st.xhsUrls = res.urls || [];
  }

  function renderPhonePreview(acc, title, body) {
    const isXhs = acc.platform === 'xhs';
    const isLightFeed = ['xhs', 'x', 'threads', 'linkedin', 'instagram', 'mp', 'zhihu', 'toutiao'].includes(acc.platform);
    const covers = window.__mxBridge?.getCovers ? window.__mxBridge.getCovers() : { cover34: '', cover169: '' };
    const coverImg = covers.cover34 || (isXhs && st.xhsUrls[0]) || covers.cover169 || '';
    const previewNames = {
      xhs: '小红书预览', dy: '抖音预览', wx: '视频号预览', bili: 'B站预览',
      youtube: 'YouTube 预览', tiktok: 'TikTok 预览', x: 'X / Post 预览',
      instagram: 'Instagram 预览', threads: 'Threads 预览', linkedin: 'LinkedIn 预览',
    };
    const barTitle = previewNames[acc.platform] || `${platformLabel(acc)} 预览`;

    if (isLightFeed) {
      return `<div class="sv2-phone light">
        <div class="sv2-phone-bar"><span>9:41</span><span>${e(barTitle)}</span></div>
        ${(isXhs || acc.platform === 'instagram' || coverImg) ? `<div class="sv2-phone-cover ratio-34">
          ${coverImg
            ? `<img src="${coverImg}" alt="封面预览">`
            : `<div class="sv2-cover-ph"><strong>${isXhs ? '3:4 竖版封面' : '视觉配图预览'}</strong><span>${isXhs ? '第 2 步可一键生成全套图' : '第 2 步可上传封面或卡片图'}</span></div>`}
        </div>` : ''}
        <div class="sv2-phone-content">
          <div id="sv2-phone-title" class="sv2-phone-title">${e(title || '在这里输入标题或首句钩子，预览实时更新')}</div>
          <div id="sv2-phone-body" class="sv2-phone-body">${e(body || '写下正文后，这里会实时展示目标平台的阅读排版效果。')}</div>
          <div class="sv2-phone-meta"><span>@${e(acc.name)}</span><span>${['x', 'threads', 'linkedin'].includes(acc.platform) ? 'Like · Reply · Repost' : '赞 · 藏 · 评'}</span></div>
        </div>
      </div>`;
    }

    return `<div class="sv2-phone dark">
      <div class="sv2-phone-bar"><span>9:41</span><span>${e(barTitle)}</span></div>
      <div class="sv2-phone-video-stage">
        ${coverImg
          ? `<img src="${coverImg}" alt="视频封面预览">`
          : `<div class="sv2-cover-ph dark"><strong>${acc.platform === 'youtube' ? '16:9 / Shorts 预览' : '9:16 竖屏视频'}</strong><span>第 2 步可配置双封面与视频文件</span></div>`}
        <div class="sv2-phone-overlay">
          <div class="sv2-phone-author">@${e(acc.name)}</div>
          <div id="sv2-phone-title" class="sv2-phone-title dark">${e(title || '在这里输入视频标题')}</div>
          <div id="sv2-phone-body" class="sv2-phone-body dark">${e(body || '写下口播脚本后，这里会显示字幕与简介位置参考。')}</div>
        </div>
      </div>
    </div>`;
  }

  function renderStepWrite(ctx) {
    const { title, body, acc, activeExp } = ctx;
    const qa = quickCheck(title, body, acc.platform);
    const isXhs = acc.platform === 'xhs';
    const isTextPost = ['xhs', 'x', 'threads', 'linkedin', 'instagram', 'mp', 'zhihu', 'toutiao'].includes(acc.platform);
    const ideaExample = acc.platform === 'youtube'
      ? '例如：How I built a local-first AI workflow in 1 weekend (3 lessons)'
      : acc.platform === 'x' || acc.platform === 'threads'
        ? '例如：写一条 5 段式 Build-in-Public 观点串，反直觉开头 + 实测数据'
        : acc.platform === 'tiktok'
          ? '例如：3-second visual hook + 45s story explaining one counter-intuitive insight'
          : acc.platform === 'linkedin'
            ? '例如：用真实项目复盘写一篇专业方法论长帖（前两行抓注意力）'
            : acc.platform === 'dy'
              ? '例如：3 分钟讲透一个反常识现象，前 3 秒直接抛结论'
              : '例如：写一个 3 分钟就能看懂的实用避坑清单';

    return `<div class="sv2-split">
      <div class="sv2-main-col">
        <div class="sv2-idea-bar">
          <input id="sv2-idea-input" value="${e(st.ideaPrompt)}" placeholder="${e(ideaExample)}" aria-label="输入想法让 AI 起草初稿">
          <button type="button" class="button mx-ai-soft" data-sv2-act="ai-draft" ${st.aiDraftBusy ? 'disabled' : ''}>${icon('wand')} ${st.aiDraftBusy ? '正在起草…' : 'AI 帮写初稿'}</button>
        </div>

        ${activeExp ? `<div class="sv2-exp-pill" title="${e(activeExp.title)}：${e(activeExp.single_change)}">
          <span class="sv2-dot ok"></span>
          <span class="sv2-exp-text">当前实验（${e(activeExp.title)}）：${e(activeExp.single_change)}</span>
        </div>` : ''}

        <div class="sv2-editor-card">
          <div class="sv2-field-head">
            <label for="sv2-title-input">${isXhs ? '笔记标题' : (isTextPost ? '首句钩子 / 标题' : '视频标题')}</label>
            <span id="sv2-title-counter" class="sv2-counter ${qa.overTitle ? 'bad' : qa.titleLen >= 8 ? 'ok' : ''}">
              ${qa.overTitle ? `超出 ${qa.titleLen - qa.maxTitle} 字` : `${qa.titleLen} / ${qa.maxTitle} 字`}
            </span>
          </div>
          <input id="sv2-title-input" class="sv2-title-input" data-sv2-input="title" value="${e(title)}" placeholder="${isXhs ? '例如：全是打杂没业绩，述职照抄这4句改写' : '例如：被误解千年的历史真相，其实只因为这一句话'}">

          <div class="sv2-field-head" style="margin-top:12px">
            <label for="sv2-body-input">${isXhs ? '正文内容（用 --- 可手动分页做套图）' : '口播脚本 / 视频简介'}</label>
            <span class="mx-subtle" style="font-size:12px">支持 ❌ 原句 / ✅ 改写 / 1. 2. 3. 清单格式</span>
          </div>
          <textarea id="sv2-body-input" class="sv2-body-input" data-sv2-input="body" rows="8" placeholder="${isXhs ? '写下你的干货要点、前后对比或故事，右边手机预览会同步显示…' : '写下前 3 秒钩子、中段核心论点和结尾互动引导…'}">${e(body)}</textarea>

          <div class="sv2-editor-foot">
            <button type="button" class="button" data-sv2-act="open-rewrite">${icon('wand')} 改写提分（3 版对比）</button>
            <button type="button" class="button primary sv2-primary-next" data-sv2-act="go-step" data-key="visual">下一步：${isXhs ? '生成套图封面' : '配置封面与视频'} →</button>
          </div>
        </div>
      </div>

      <aside class="sv2-preview-col">
        ${renderPhonePreview(acc, title, body)}
        <div id="sv2-health-card" class="sv2-health-card">
          ${renderHealthInner(qa)}
        </div>
      </aside>
    </div>`;
  }

  function renderStepVisual(ctx) {
    const { title, body, acc, activeExp } = ctx;
    const isXhs = acc.platform === 'xhs';

    if (isXhs) {
      ensureXhsDeck(acc, title, body, activeExp, false);
      const api = window.__mxCardsApi;
      const themes = api ? Object.values(api.THEMES) : [];
      const curTheme = api ? api.getState().theme : 'emergency';

      return `<section class="sv2-panel">
        <div class="sv2-panel-head">
          <div>
            <h2>第 2 步：一键生成小红书 3:4 套图（1080×1440）</h2>
            <p class="mx-subtle">已自动把你第 1 步写好的内容排版成封面 + 内页 + 互动末页，选个喜欢的配色就能直接下载。</p>
          </div>
          <div class="inline">
            <button type="button" class="button mx-ai-soft" data-sv2-act="xhs-ai-split" ${st.aiSplitBusy ? 'disabled' : ''}>${icon('wand')} ${st.aiSplitBusy ? 'AI 拆页中…' : 'AI 智能拆成爆款套图'}</button>
            <button type="button" class="button" data-card-act="open-studio">${icon('edit')} 精修每一页</button>
          </div>
        </div>

        <div class="sv2-theme-strip">
          ${themes.map(t => `<button type="button" class="sv2-theme-btn ${curTheme === t.id ? 'active' : ''}" data-sv2-act="pick-theme" data-key="${t.id}">
            <span class="mx-theme-dots">${t.swatch.map(c => `<i style="background:${c}"></i>`).join('')}</span>
            <span><b>${e(t.name)}</b><small>${e(t.tag)}</small></span>
          </button>`).join('')}
        </div>

        <div class="sv2-card-strip">
          ${st.xhsUrls.map((url, idx) => {
            const slide = st.xhsSlides[idx] || { label: `P${idx + 1}` };
            return `<figure class="sv2-mini-card">
              <div class="sv2-mini-card-head">
                <span class="tag ${slide.kind === 'cover' ? 'peach' : slide.kind === 'vote' ? 'green' : ''}">${e(slide.label)}</span>
                <button type="button" class="sv2-link-btn" data-card-act="dl-one" data-idx="${idx}">存图</button>
              </div>
              <div class="sv2-mini-card-img" data-card-act="zoom-card" data-idx="${idx}">
                <img src="${url}" alt="${e(slide.label)}">
              </div>
            </figure>`;
          }).join('')}
        </div>

        <div class="sv2-step-nav">
          <button type="button" class="button" data-sv2-act="go-step" data-key="write">← 返回改文案</button>
          <div class="inline">
            <button type="button" class="button" data-sv2-act="dl-xhs-zip">${icon('cloud')} 打包下载全部套图 (ZIP)</button>
            <button type="button" class="button primary" data-sv2-act="go-step" data-key="publish">下一步：去发布 →</button>
          </div>
        </div>
      </section>`;
    }

    // Douyin / WeChat Video Channels visual step
    const covers = window.__mxBridge?.getCovers ? window.__mxBridge.getCovers() : { cover34: '', cover169: '' };
    return `<div class="sv2-split">
      <div class="sv2-main-col">
        <section class="sv2-panel">
          <div class="sv2-panel-head">
            <div>
              <h2>第 2 步：配置视频文件与双封面（${acc.platform === 'dy' ? '抖音' : '视频号'}）</h2>
              <p class="mx-subtle">上传竖版 3:4 与横版 16:9 封面实时看效果；如果是抖音号，填好本机视频路径后第 3 步可直接走官方 CLI 投稿。</p>
            </div>
          </div>

          ${acc.platform === 'dy' ? `<div class="sv2-form-block">
            <label class="field">
              <span>本机成片视频路径（mp4 / mov，用于第 3 步抖音官方直发）</span>
              <input data-sv2-local="videoPath" value="${e(st.videoPath)}" placeholder="/path/to/your/video.mp4">
            </label>
            <label class="field" style="margin-bottom:0">
              <span>自定义封面图片路径（选填，留空使用视频默认首帧）</span>
              <input data-sv2-local="coverPath" value="${e(st.coverPath)}" placeholder="/path/to/your/cover.png">
            </label>
          </div>` : ''}

          <div class="sv2-cover-slots">
            <div class="sv2-cover-slot">
              <div class="sv2-field-head"><strong>3:4 竖版封面</strong><span class="mx-subtle">推荐 1080×1440</span></div>
              <div class="sv2-slot-box r34">
                ${covers.cover34 ? `<img src="${covers.cover34}" alt="3:4 竖版封面">` : '<span>未选择竖版封面</span>'}
              </div>
              <div class="inline" style="margin-top:8px">
                <button type="button" class="button" data-mx-act="pick-cover" data-key="34">选择图片</button>
                ${covers.cover34 ? `<button type="button" class="button" data-mx-act="clear-cover" data-key="34">清除</button>` : ''}
              </div>
            </div>

            <div class="sv2-cover-slot">
              <div class="sv2-field-head"><strong>16:9 横版封面</strong><span class="mx-subtle">推荐 1920×1080</span></div>
              <div class="sv2-slot-box r169">
                ${covers.cover169 ? `<img src="${covers.cover169}" alt="16:9 横版封面">` : '<span>未选择横版封面</span>'}
              </div>
              <div class="inline" style="margin-top:8px">
                <button type="button" class="button" data-mx-act="pick-cover" data-key="169">选择图片</button>
                ${covers.cover169 ? `<button type="button" class="button" data-mx-act="clear-cover" data-key="169">清除</button>` : ''}
              </div>
            </div>
          </div>

          <div class="sv2-step-nav">
            <button type="button" class="button" data-sv2-act="go-step" data-key="write">← 返回改文案</button>
            <button type="button" class="button primary" data-sv2-act="go-step" data-key="publish">下一步：去发布 →</button>
          </div>
        </section>
      </div>

      <aside class="sv2-preview-col">
        ${renderPhonePreview(acc, title, body)}
      </aside>
    </div>`;
  }

  function renderStepPublish(ctx) {
    const { title, body, acc } = ctx;
    const qa = quickCheck(title, body, acc.platform);
    const isXhs = acc.platform === 'xhs';
    const isDy = acc.platform === 'dy';

    const primaryBlock = isDy
      ? `<div class="sv2-pub-hero">
          <span class="mx-pill-ok">推荐 · 官方安全通道</span>
          <h3>通过抖音官方 CLI 直接投稿</h3>
          <p class="mx-subtle">使用你电脑上的 <code>douyin-open-cli</code> 上传视频与封面，提交前展示完整确认单，不经过第三方云端。</p>
          <button type="button" class="button mx-orange-btn sv2-pub-cta" data-sv2-act="dy-publish">${icon('send')} 打开抖音官方投稿确认单</button>
        </div>`
      : isXhs
        ? `<div class="sv2-pub-hero">
            <span class="mx-pill-ok">推荐 · 2 步完成小红书发布</span>
            <h3>下载套图 + 安全填稿到小红书</h3>
            <p class="mx-subtle">先把 ${st.xhsUrls.length || '全套'} 张 1080×1440 高清图打包下载，再一键复制文案或发到 Chrome 同步助手安全填入官方后台。</p>
            <div class="inline" style="margin-top:12px">
              <button type="button" class="button mx-orange-btn sv2-pub-cta" data-sv2-act="dl-xhs-zip">${icon('cloud')} 1. 下载全部套图 (ZIP)</button>
              <button type="button" class="button primary sv2-pub-cta" data-sv2-act="copy-all">${icon('file')} 2. 复制标题和正文</button>
            </div>
          </div>`
        : `<div class="sv2-pub-hero">
            <span class="mx-pill-ok">推荐 · 安全辅助发布</span>
            <h3>复制到视频号或发给同步助手</h3>
            <p class="mx-subtle">一键复制标题与正文，或加入本机 Chrome 同步助手队列在官方创作者后台安全填稿。</p>
            <button type="button" class="button mx-orange-btn sv2-pub-cta" data-mx-act="send-to-ext-queue">${icon('send')} 发到 Chrome 同步助手</button>
          </div>`;

    return `<div class="sv2-publish-grid">
      <section class="sv2-panel">
        <div class="sv2-panel-head">
          <div>
            <h2>发布前确认清单</h2>
            <p class="mx-subtle">目标账号：<strong>${e(platformLabel(acc))}</strong></p>
          </div>
          <span class="mx-pill-ok">${qa.score} 分 · ${e(qa.grade)}</span>
        </div>

        <div class="sv2-summary-box">
          <div class="sv2-summary-item"><small>最终标题（${qa.titleLen}/${qa.maxTitle} 字）</small><strong>${e(title || '（暂未填写标题）')}</strong></div>
          <div class="sv2-summary-item"><small>正文 / 口播摘要（共 ${body.length} 字）</small><div class="sv2-summary-body">${e(body || '（暂未填写正文）')}</div></div>
          <div class="sv2-summary-item"><small>合规检查</small><strong>${qa.hits.length === 0 ? '✓ 0 处违规或 AI 腔风险词' : `还有 ${qa.hits.length} 处风险词建议先返回清理`}</strong></div>
        </div>

        <div class="sv2-step-nav">
          <button type="button" class="button" data-sv2-act="go-step" data-key="visual">← 返回调整配图</button>
          <button type="button" class="button" data-sv2-act="copy-all">${icon('file')} 复制全部文案</button>
        </div>
      </section>

      <section class="sv2-panel">
        ${primaryBlock}
        <div class="sv2-secondary-pub">
          <h4>更多方式与发后复盘</h4>
          <div class="sv2-pub-list">
            <button type="button" class="sv2-pub-row" data-mx-act="send-to-ext-queue">
              <span><strong>发送到 Chrome 同步助手</strong><small>支持一稿多发到小红书 / 抖音 / 视频号官方后台</small></span>
              <span>→</span>
            </button>
            <button type="button" class="sv2-pub-row" data-mx-act="archive-current-draft">
              <span><strong>归档为已发布样本</strong><small>发完后点一下，方便 7 天后自动做数据复盘</small></span>
              <span>→</span>
            </button>
          </div>
        </div>
      </section>
    </div>`;
  }

  // Override `views.studio` with the clean-sheet 3-step Creator Studio!
  views.studio = function simpleThreeStepStudioView() {
    const ctx = currentDraftObj();
    const { acc, p } = ctx;
    const isXhs = acc.platform === 'xhs';
    const allAccounts = typeof accounts !== 'undefined' ? accounts : [];
    const allProjects = typeof state !== 'undefined' && Array.isArray(state.projects) ? state.projects : [];

    const accountPills = allAccounts.map(a => `<button type="button" class="sv2-acc-pill ${a.id === acc.id ? 'active' : ''}" data-sv2-act="pick-account" data-key="${e(a.id)}">
      <span class="sv2-acc-dot ${e(a.platform)}"></span>
      <span>${e(platformLabel(a))}</span>
    </button>`).join('');

    const draftOptions = allProjects.map(pr =>
      `<option value="${e(String(pr.id))}" ${String(pr.id) === String(p?.id) ? 'selected' : ''}>${e(pr.title || '未命名草稿')}</option>`
    ).join('');

    const stepsMeta = [
      { id: 'write', num: '1', label: '写内容', sub: '起稿 · 实时预览' },
      { id: 'visual', num: '2', label: isXhs ? '做套图封面' : '配封面与视频', sub: isXhs ? '3:4 套图直出' : '双封面 · 成片' },
      { id: 'publish', num: '3', label: '去发布', sub: isXhs ? '下载 · 填稿' : acc.platform === 'dy' ? '官方直发 · 归档' : '同步 · 归档' },
    ];

    const bodyHtml = st.step === 'visual'
      ? renderStepVisual(ctx)
      : st.step === 'publish'
        ? renderStepPublish(ctx)
        : renderStepWrite(ctx);

    return `<div class="sv2-shell">
      <header class="sv2-topbar">
        <div class="sv2-acc-group" role="tablist" aria-label="选择创作账号">${accountPills}</div>
        <div class="sv2-draft-group">
          <span id="sv2-autosave-badge" class="sv2-autosave">${st.autoSavedAt ? `已保存 ${st.autoSavedAt}` : '自动保存'}</span>
          <select class="sv2-draft-select" data-sv2-select="project" aria-label="切换草稿">${draftOptions}</select>
          <button type="button" class="button" style="min-height:34px;padding:4px 12px;font-size:12.5px" data-sv2-act="new-draft">${icon('add')} 新建草稿</button>
        </div>
      </header>

      <nav class="sv2-stepper" aria-label="创作步骤">
        ${stepsMeta.map((s, idx) => `<button type="button" class="sv2-step-btn ${st.step === s.id ? 'active' : ''}" data-sv2-act="go-step" data-key="${s.id}">
          <span class="sv2-step-num">${s.num}</span>
          <span><strong>${s.label}</strong><small>${s.sub}</small></span>
        </button>${idx < stepsMeta.length - 1 ? '<span class="sv2-step-arrow">›</span>' : ''}`).join('')}
      </nav>

      ${bodyHtml}
    </div>`;
  };

  // --- Events ---
  document.addEventListener('input', (ev) => {
    const ideaEl = ev.target.closest('#sv2-idea-input');
    if (ideaEl) {
      st.ideaPrompt = ideaEl.value;
      return;
    }
    const localEl = ev.target.closest('[data-sv2-local]');
    if (localEl) {
      st[localEl.getAttribute('data-sv2-local')] = localEl.value;
      return;
    }
    const inp = ev.target.closest('[data-sv2-input]');
    if (!inp) return;
    const tEl = document.getElementById('sv2-title-input');
    const bEl = document.getElementById('sv2-body-input');
    const title = tEl ? tEl.value : '';
    const body = bEl ? bEl.value : '';
    persistCurrentDraft(title, body);
    updateLivePreviewDom(title, body);
  });

  document.addEventListener('change', (ev) => {
    const sel = ev.target.closest('[data-sv2-select="project"]');
    if (!sel) return;
    const val = sel.value;
    state.selected = Number.isFinite(Number(val)) && String(Number(val)) === val ? Number(val) : val;
    st.xhsDeckSyncedKey = '';
    drawShell();
  });

  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-sv2-act]');
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    const act = btn.getAttribute('data-sv2-act');
    const key = btn.getAttribute('data-key') || '';

    (async () => {
      try {
        if (act === 'pick-account') {
          if (window.__mxBridge?.selectStudioAccount) {
            window.__mxBridge.selectStudioAccount(key);
          }
          if (window.__mxBridge?.setCover34Silent) {
            window.__mxBridge.setCover34Silent('');
          }
          st.xhsDeckSyncedKey = '';
          st.xhsUrls = [];
          drawShell();
        } else if (act === 'go-step') {
          const tEl = document.getElementById('sv2-title-input');
          const bEl = document.getElementById('sv2-body-input');
          if (tEl || bEl) {
            const { p, field } = currentDraftObj();
            if (p) {
              if (tEl) p.title = tEl.value;
              if (bEl) p[field] = bEl.value;
              if (typeof saveProject === 'function') await saveProject(p).catch(() => {});
            }
          }
          st.step = key || 'write';
          drawShell();
          window.scrollTo(0, 0);
        } else if (act === 'new-draft') {
          const { acc } = currentDraftObj();
          const newId = Date.now();
          const newProj = {
            id: newId,
            title: '',
            series: acc.name || '新创作',
            format: acc.platform === 'xhs' ? '小红书图文' : '短视频',
            status: '制作中',
            script: '',
            post: '',
            article: '',
            creationKey: `draft-${newId}`,
          };
          if (Array.isArray(state.projects)) {
            state.projects.unshift(newProj);
            state.selected = newId;
            if (typeof memory !== 'undefined' && memory.scopes) {
              memory.scopes.set(newProj.creationKey, acc.id);
            }
            if (typeof saveProject === 'function') await saveProject(newProj).catch(() => {});
          }
          st.step = 'write';
          st.ideaPrompt = '';
          st.xhsDeckSyncedKey = '';
          drawShell();
          showToast(`已为「${acc.name}」新建空白草稿`);
        } else if (act === 'ai-draft') {
          if (st.aiDraftBusy) return;
          const { p, field, acc } = currentDraftObj();
          const topic = (st.ideaPrompt || '').trim() || (p?.title || '').trim() || `${acc.name} 实用干货`;
          st.aiDraftBusy = true;
          drawShell();
          showToast(`正在按「${acc.name}」专属技巧起草初稿…`);
          try {
            const resp = await fetch('/api/matrix/tools/rewrite-pipeline', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                account_id: acc.id,
                title: topic,
                body: `主题想法：${topic}\n请直接写成一篇面向「${acc.name}」粉丝的高点击初稿。`,
              }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || 'AI 起稿失败');
            const preferredKey = acc.platform === 'xhs' ? 'contrast' : 'oral';
            const pick = (data.variants || []).find(v => v.key === preferredKey) || (data.variants || [])[0];
            if (pick && p) {
              p.title = pick.title || topic;
              p[field] = pick.body || '';
              if (typeof saveProject === 'function') await saveProject(p).catch(() => {});
              st.xhsDeckSyncedKey = '';
              showToast(`已生成初稿（预估 ${pick.qa?.score || 88} 分）`);
            }
          } finally {
            st.aiDraftBusy = false;
            drawShell();
          }
        } else if (act === 'fix-risks') {
          const { p, field, title, body, acc } = currentDraftObj();
          const qa = quickCheck(title, body, acc.platform);
          if (!qa.hits.length || !p) return;
          let nt = title;
          let nb = body;
          for (const h of qa.hits) {
            nt = nt.split(h.word).join(h.replace);
            nb = nb.split(h.word).join(h.replace);
          }
          p.title = nt;
          p[field] = nb;
          if (typeof saveProject === 'function') await saveProject(p).catch(() => {});
          drawShell();
          showToast(`已一键替换 ${qa.hits.length} 处风险与 AI 腔词`);
        } else if (act === 'open-rewrite') {
          const { title, body } = currentDraftObj();
          if (window.__mxNext?.openRewriteWith) {
            window.__mxNext.openRewriteWith({ title, body, referenceText: body });
          }
        } else if (act === 'pick-theme') {
          if (window.__mxCardsApi) {
            window.__mxCardsApi.setTheme(key);
            const { acc, title, body, activeExp } = currentDraftObj();
            ensureXhsDeck(acc, title, body, activeExp, true);
            drawShell();
          }
        } else if (act === 'xhs-ai-split') {
          if (st.aiSplitBusy || !window.__mxCardsApi) return;
          const { acc, title, body } = currentDraftObj();
          st.aiSplitBusy = true;
          drawShell();
          showToast('AI 正在按高点击节奏拆分小红书套图…');
          try {
            const res = await window.__mxCardsApi.aiSplitCurrent(acc.id, title, body);
            st.xhsSlides = res.deck || [];
            st.xhsUrls = res.urls || [];
            showToast(`已生成 ${st.xhsUrls.length} 张 1080×1440 高清套图`);
          } finally {
            st.aiSplitBusy = false;
            drawShell();
          }
        } else if (act === 'dl-xhs-zip') {
          if (!window.__mxCardsApi) return;
          const { acc, title, body, activeExp } = currentDraftObj();
          ensureXhsDeck(acc, title, body, activeExp, false);
          const n = window.__mxCardsApi.downloadZip();
          showToast(`已打包下载全套 ${n} 张 1080×1440 高清图`);
        } else if (act === 'copy-all') {
          const { title, body } = currentDraftObj();
          await navigator.clipboard.writeText(`${title}\n\n${body}`.trim());
          showToast('已复制标题和正文');
        } else if (act === 'dy-publish') {
          if (window.__mxDyCli?.openPublishModal) {
            window.__mxDyCli.openPublishModal();
            setTimeout(() => {
              const vp = document.querySelector('form[data-dycli-form="publish-preview"] input[name="video_path"]');
              const cp = document.querySelector('form[data-dycli-form="publish-preview"] input[name="cover_path"]');
              if (vp && st.videoPath) vp.value = st.videoPath;
              if (cp && st.coverPath) cp.value = st.coverPath;
            }, 30);
          }
        }
      } catch (err) {
        showToast(err.message || '操作失败');
      }
    })();
  });
})();
