'use strict';

(function initPianshangDouyinCli() {
  const dc = {
    loaded: false,
    loading: false,
    status: null,
    syncBusy: false,
    searchResults: [],
    lastKeyword: '',
    pendingPublish: null,
    commentsVideoId: '',
    comments: [],
  };

  async function dycliApi(path, method = 'GET', body = null) {
    const opts = { method, credentials: 'same-origin', cache: 'no-store', headers: {} };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const resp = await fetch('/api/matrix/dycli/' + path, opts);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const err = new Error(data.error || `请求失败（${resp.status}）`);
      err.status = resp.status;
      err.details = data.details;
      throw err;
    }
    return data;
  }

  async function refreshStatus(redraw = true) {
    if (dc.loading) return dc.status;
    dc.loading = true;
    try {
      dc.status = await dycliApi('status');
      dc.loaded = true;
    } catch {
      dc.loaded = true;
    } finally {
      dc.loading = false;
      if (redraw && typeof drawShell === 'function') drawShell();
    }
    return dc.status;
  }

  function renderCapPills(st) {
    const caps = st?.capabilities || {};
    const items = [
      ['profile', '资料与粉丝'],
      ['videoRead', '作品/文本解析'],
      ['search', 'V3 爆款直搜'],
      ['publish', '官方视频投稿'],
      ['comment', '评论查/回'],
      ['avatar', 'AI 分身'],
    ];
    return `<div class="mx-dycli-caps">${items.map(([k, label]) =>
      `<span class="${caps[k] ? 'mx-pill-ok' : 'tag'}">${caps[k] ? '✓ ' : ''}${label}</span>`
    ).join('')}</div>`;
  }

  function renderSettingsCard() {
    if (!dc.loaded && !dc.loading) {
      setTimeout(() => refreshStatus(true), 30);
    }
    const st = dc.status;
    const badge = !st
      ? '<span class="tag">检测中…</span>'
      : !st.installed
        ? '<span class="tag peach">未检测到 CLI</span>'
        : st.loggedIn
          ? '<span class="mx-pill-ok">✓ 官方已授权</span>'
          : '<span class="mx-pill-hot">已安装 · 待扫码授权</span>';

    const infoLine = !st
      ? '正在检测本机 douyin-open-cli 安装与授权状态…'
      : !st.installed
        ? '未检测到 douyin-open-cli，请确认已安装在 ~/.local/bin/douyin-open-cli。'
        : `可执行文件：<code>${e(st.binPath)}</code> · 版本 <strong>v${e(st.version || '未知')}</strong> · 状态：<strong>${st.loggedIn ? '已登录' : '尚未扫码授权'}</strong>${st.expiresAt ? ' · 有效期至 ' + e(st.expiresAt) : ''}`;

    return `<section class="mx-card mx-airy-bar" style="margin-top:16px">
      <div class="mx-card-head">
        <h2>5. 抖音官方 CLI 深度集成（douyin-open-cli）</h2>
        ${badge}
      </div>
      <p class="mx-subtle" style="margin:0 0 10px">${infoLine}</p>
      ${st?.installed ? renderCapPills(st) : ''}
      <div class="inline" style="margin-top:12px">
        ${st?.installed ? `
          <button type="button" class="button mx-orange-btn" data-dycli-act="open-auth">${icon('external')} ${st.loggedIn ? '查看 / 重新扫码授权' : '扫码授权抖音官方 CLI'}</button>
          <button type="button" class="button" data-dycli-act="sync-account" data-key="douyin-main" ${dc.syncBusy ? 'disabled' : ''}>${icon('refresh')} ${dc.syncBusy ? '官方同步中…' : '官方同步抖音账号'}</button>
          <button type="button" class="button" data-dycli-act="open-search">${icon('search')} 抖音官方 V3 直搜</button>
          <button type="button" class="button" data-dycli-act="open-publish">${icon('send')} 官方视频投稿</button>
          <button type="button" class="button" data-dycli-act="refresh-status">${icon('refresh')} 刷新权限</button>
          ${st.loggedIn ? `<button type="button" class="button mx-danger-btn" data-dycli-act="logout">退出官方登录</button>` : ''}
        ` : `<button type="button" class="button" data-dycli-act="refresh-status">${icon('refresh')} 重新检测安装</button>`}
      </div>
    </section>`;
  }

  // --- Modal 1: Official QR Code Login (Serial begin -> user scans -> complete) ---
  async function openAuthModal(force = false) {
    showDialog('抖音官方 CLI 扫码授权', '正在请求抖音开放平台登录二维码，请稍候…', '<p class="mx-subtle">请稍候…</p>');
    try {
      const res = await dycliApi('auth/begin', 'POST', { force });
      if (res.status === 'success') {
        dc.status = res.cliStatus || await refreshStatus(false);
        drawShell();
        showDialog('抖音官方 CLI 已授权', '当前本机登录态有效，可直接使用官方同步、V3 直搜、评论和投稿能力。',
          `${renderCapPills(dc.status)}
          <div class="form-actions" style="margin-top:14px">
            <button type="button" class="button" data-dycli-act="force-reauth">强制重新扫码</button>
            <button type="button" class="button primary" data-act="close">完成</button>
          </div>`);
        return;
      }
      const qrBlock = res.qrDataUrl
        ? `<div class="mx-dycli-qr-box"><img src="${res.qrDataUrl}" alt="抖音官方登录二维码"></div>`
        : res.verificationUrl
          ? `<div class="mx-item"><p>当前二维码图片未能加载，可直接打开官方授权链接：</p><a href="${e(res.verificationUrl)}" target="_blank" rel="noopener noreferrer">${e(res.verificationUrl)}</a></div>`
          : `<div class="mx-item"><p>未能获取二维码图片，本地路径：<code>${e(res.qrPath || '无')}</code></p></div>`;

      showDialog('抖音官方 CLI 扫码授权',
        '请用抖音「扫一扫」扫描下方二维码，确认后再点「已扫码，核对登录」。',
        `<p class="mx-subtle" style="margin:0 0 10px">在使用前请阅读 <a href="${e(res.noticeUrl || '#')}" target="_blank" rel="noopener noreferrer">抖音 CLI 使用说明</a> 并知悉可能风险。${res.expiresAt ? `二维码有效期至 <strong>${e(res.expiresAt)}</strong>。` : ''}</p>
        ${qrBlock}
        <p id="mx-dycli-auth-msg" class="mx-subtle" style="text-align:center;margin:10px 0 0">手机端点击确认授权后，再点击下方按钮核对结果。</p>
        <div class="form-actions" style="margin-top:14px">
          <button type="button" class="button" data-act="close">取消</button>
          <button type="button" class="button mx-orange-btn" data-dycli-act="auth-complete">${icon('check')} 已扫码，核对登录</button>
        </div>`);
    } catch (err) {
      showDialog('发起抖音官方扫码失败', err.message || '请稍后重试',
        `<div class="form-actions"><button type="button" class="button primary" data-act="close">关闭</button></div>`);
    }
  }

  // --- Modal 2: Official V3 Search -> Viral Ratio Radar + Transcript ---
  function renderSearchModalBody() {
    const rows = dc.searchResults.length
      ? dc.searchResults.map((it, idx) => `
          <div class="mx-item" style="margin-bottom:8px;padding:10px 12px">
            <div class="mx-item-head" style="gap:8px">
              <strong style="font-size:13.5px">${e(it.title)}</strong>
              ${it.like_follower_ratio !== null
                ? `<span class="mx-ratio-badge ${it.is_low_fan_hit ? 'hot' : ''}">赞粉比 ${it.like_follower_ratio}x</span>`
                : '<span class="tag">赞 ' + e(String(it.likes || 0)) + '</span>'}
            </div>
            <div class="mx-subtle" style="font-size:12px;margin:4px 0 6px">
              @${e(it.author_name)}（粉 ${e(String(it.author_followers || '未知'))}）· 赞 ${it.likes} · 评 ${it.comments} · 藏 ${it.saves} ${it.published_at ? '· ' + e(it.published_at) : ''}
              ${it.high_quality_text ? '<span class="mx-pill-ok" style="margin-left:6px">含口播文本</span>' : ''}
            </div>
            <div class="inline">
              <button type="button" class="button mx-ai-soft" style="min-height:28px;padding:3px 9px;font-size:12px" data-dycli-act="search-to-rewrite" data-idx="${idx}">${icon('wand')} 进改写质检台</button>
              ${!it.high_quality_text && it.item_id ? `<button type="button" class="button" style="min-height:28px;padding:3px 9px;font-size:12px" data-dycli-act="fetch-text" data-idx="${idx}">提取口播逐字稿</button>` : ''}
            </div>
          </div>`).join('')
      : '<p class="mx-subtle" style="margin:6px 0">输入关键词即可通过抖音官方 V3 搜索拉取近期高赞内容，勾选「自动入库雷达」会直接算好赞粉比写进低粉爆款雷达。</p>';

    return `<form data-dycli-form="search" class="form" style="margin-bottom:12px">
      <div class="mx-form-grid">
        <label class="field"><span>搜索关键词</span><input name="keyword" value="${e(dc.lastKeyword)}" placeholder="例如：传统文化、年终述职、民间故事" required></label>
        <label class="field"><span>内容类型</span>
          <select name="mode">
            <option value="video">短视频 (V3)</option>
            <option value="image-text">图文 (V3)</option>
            <option value="all">综合搜索</option>
          </select>
        </label>
      </div>
      <div class="mx-form-grid">
        <label class="field"><span>排序方式</span>
          <select name="sort_type">
            <option value="1">最多点赞</option>
            <option value="0">综合排序</option>
            <option value="2">最新发布</option>
          </select>
        </label>
        <label class="field"><span>发布时间</span>
          <select name="publish_time">
            <option value="7">近 7 天</option>
            <option value="1">近 1 天</option>
            <option value="180">近半年</option>
            <option value="0">不限时间</option>
          </select>
        </label>
      </div>
      <div class="mx-studio-row" style="margin-top:4px">
        <label class="mx-check"><input type="checkbox" name="save_to_radar" checked><span>同时入库到「低粉爆款赞粉比雷达」</span></label>
        <button type="submit" class="button mx-orange-btn">${icon('search')} 开始官方直搜</button>
      </div>
    </form>
    <div style="max-height:46dvh;overflow-y:auto">${rows}</div>
    <div class="form-actions" style="margin-top:10px">
      <button type="button" class="button primary" data-act="close">关闭</button>
    </div>`;
  }

  function openSearchModal() {
    showDialog('抖音官方 V3 直搜 → 低粉爆款雷达', '调用本机 douyin-open-cli 官方搜索接口，免爬虫抓取爆款与口播文本。', renderSearchModalBody());
  }

  // --- Modal 3: Explicit Two-Step Confirmed Official Video Publish ---
  function openPublishModal() {
    dc.pendingPublish = null;
    const draft = window.__mxBridge?.getDraft ? window.__mxBridge.getDraft() : {};
    const defaultTitle = draft.title || '';
    showDialog('抖音官方 CLI 原生投稿（第 1 步：填写素材与文案）',
      '提交前会先核验本地文件并展示完整确认单，只有你二次确认后才会真正上传并投稿。',
      `<form data-dycli-form="publish-preview" class="form">
        <label class="field">
          <span>本地视频文件绝对路径（支持 mp4 / mov）</span>
          <input name="video_path" placeholder="/path/to/your/video.mp4" required>
        </label>
        <label class="field">
          <span>自定义封面图片绝对路径（选填，留空用默认首帧）</span>
          <input name="cover_path" placeholder="/path/to/your/cover.png">
        </label>
        <label class="field">
          <span>最终投稿标题与话题（总字数 ≤ 1000）</span>
          <textarea name="title" rows="3" required placeholder="输入确认要发布的抖音标题与 #话题">${e(defaultTitle)}</textarea>
        </label>
        <label class="field">
          <span>可见范围</span>
          <select name="private_status">
            <option value="1">仅自己可见（推荐先自见校验）</option>
            <option value="0">全部人可见（公开发布）</option>
            <option value="2">好友可见</option>
          </select>
        </label>
        <div class="form-actions">
          <button type="button" class="button" data-act="close">取消</button>
          <button type="submit" class="button mx-orange-btn">下一步：生成投稿确认单 →</button>
        </div>
      </form>`);
  }

  // --- Modal 4: Official Comments List & Confirmed Reply ---
  function renderCommentsModalBody() {
    const items = dc.comments.length
      ? dc.comments.map(c => `<div class="mx-item" style="margin-bottom:8px;padding:10px 12px">
          <div class="mx-item-head">
            <strong>@${e(c.author)}</strong>
            <span class="mx-subtle" style="font-size:12px">赞 ${c.likes} · 回复 ${c.reply_count} ${c.created_at ? '· ' + e(c.created_at) : ''}</span>
          </div>
          <p style="margin:6px 0">${e(c.text)}</p>
          ${c.comment_id ? `<button type="button" class="button" style="min-height:26px;padding:2px 9px;font-size:12px" data-dycli-act="prepare-reply" data-cid="${e(c.comment_id)}" data-author="${e(c.author)}">回复这条评论</button>` : ''}
        </div>`).join('')
      : '<p class="mx-subtle" style="margin:8px 0">输入抖音作品数字 ID（例如视频链接 /video/ 后的数字）即可通过官方 CLI 拉取评论列表。</p>';

    return `<form data-dycli-form="load-comments" class="mx-bm-bar" style="margin-bottom:10px;box-shadow:none;background:#f8fafc">
      <input name="video_id" value="${e(dc.commentsVideoId)}" placeholder="输入抖音作品 ID 或粘贴作品链接" required>
      <button type="submit" class="button primary">查询官方评论</button>
    </form>
    <div style="max-height:42dvh;overflow-y:auto">${items}</div>
    ${dc.commentsVideoId ? `<form data-dycli-form="post-comment" class="form" style="margin-top:12px;padding-top:10px;border-top:1px solid #e2e8f0">
      <input type="hidden" name="reply_comment_id" id="mx-dycli-reply-cid" value="">
      <div id="mx-dycli-reply-hint" class="mx-subtle" style="font-size:12px;margin-bottom:4px">向作品 ${e(dc.commentsVideoId)} 发表评论（发前会弹出确认）</div>
      <label class="field" style="margin-bottom:8px"><textarea name="text" rows="2" placeholder="输入要发送的置顶引导评论或回复内容" required></textarea></label>
      <div class="form-actions">
        <button type="button" class="button" data-act="close">关闭</button>
        <button type="submit" class="button mx-orange-btn">核对并发送评论</button>
      </div>
    </form>` : `<div class="form-actions" style="margin-top:10px"><button type="button" class="button primary" data-act="close">关闭</button></div>`}`;
  }

  function openCommentsModal(videoId = '') {
    if (videoId) dc.commentsVideoId = String(videoId).replace(/\D+/g, '');
    showDialog('抖音官方评论查询与互动', '通过本机 douyin-open-cli 拉取真实评论，发送前均需二次确认。', renderCommentsModalBody());
  }

  function renderCompactSettingsRow() {
    if (!dc.loaded && !dc.loading) {
      setTimeout(() => refreshStatus(true), 30);
    }
    const st = dc.status;
    const statusPill = !st
      ? '<span class="tag">检测中</span>'
      : !st.installed
        ? '<span class="tag peach">未安装</span>'
        : st.loggedIn
          ? '<span class="mx-pill-ok">✓ 已授权</span>'
          : '<span class="mx-pill-hot">待扫码</span>';

    const desc = !st
      ? '正在检查本机抖音官方连接状态…'
      : !st.installed
        ? '未检测到本机抖音官方组件。'
        : st.loggedIn
          ? '已开通抖音官方通道，支持安全投稿、官方搜索爆款与评论互动。'
          : '扫码授权后，即可直接在工作台里官方投稿、搜索抖音爆款和回复评论。';

    const primaryAction = !st?.installed
      ? `<button type="button" class="button" data-dycli-act="refresh-status">重新检测</button>`
      : st.loggedIn
        ? `<button type="button" class="button" data-dycli-act="open-auth">管理授权</button>`
        : `<button type="button" class="button mx-orange-btn" data-dycli-act="open-auth">扫码授权</button>`;

    const extraBlock = st?.installed && st.loggedIn
      ? `<div class="setv2-sub-bar">
          ${renderCapPills(st)}
          <div class="inline" style="margin-top:10px">
            <button type="button" class="button" style="min-height:30px;padding:3px 10px;font-size:12px" data-dycli-act="sync-account" data-key="douyin-main" ${dc.syncBusy ? 'disabled' : ''}>${dc.syncBusy ? '同步中…' : '同步抖音数据'}</button>
            <button type="button" class="button" style="min-height:30px;padding:3px 10px;font-size:12px" data-dycli-act="open-search">搜抖音爆款</button>
            <button type="button" class="button" style="min-height:30px;padding:3px 10px;font-size:12px" data-dycli-act="refresh-status">刷新权限</button>
            <button type="button" class="button mx-danger-btn" style="min-height:30px;padding:3px 10px;font-size:12px" data-dycli-act="logout">退出授权</button>
          </div>
        </div>`
      : '';

    return `<div class="setv2-row-wrap">
      <div class="setv2-row">
        <div class="setv2-row-info">
          <div class="setv2-row-title"><strong>抖音官方直连</strong>${statusPill}</div>
          <p class="setv2-row-desc">${desc}</p>
        </div>
        <div class="setv2-row-act">${primaryAction}</div>
      </div>
      ${extraBlock}
    </div>`;
  }

  window.__mxDyCli = {
    renderSettingsCard,
    renderCompactSettingsRow,
    refreshStatus,
    openAuthModal,
    openSearchModal,
    openPublishModal,
    openCommentsModal,
  };

  // --- Form Submissions ---
  document.addEventListener('submit', (ev) => {
    const form = ev.target.closest('form[data-dycli-form]');
    if (!form) return;
    ev.preventDefault();
    ev.stopPropagation();
    const kind = form.getAttribute('data-dycli-form');
    const fd = new FormData(form);

    (async () => {
      try {
        if (kind === 'search') {
          dc.lastKeyword = String(fd.get('keyword') || '').trim();
          showToast('正在调用抖音官方 V3 接口搜索…');
          const res = await dycliApi('search', 'POST', {
            keyword: dc.lastKeyword,
            mode: fd.get('mode') || 'video',
            count: 8,
            sort_type: Number(fd.get('sort_type') || 1),
            publish_time: Number(fd.get('publish_time') || 7),
            save_to_radar: Boolean(fd.get('save_to_radar')),
          });
          dc.searchResults = res.items || [];
          showDialog('抖音官方 V3 直搜 → 低粉爆款雷达',
            `已获取 ${res.count || 0} 条结果${res.savedToRadar ? `，已入库 ${res.savedToRadar} 条到低粉爆款雷达` : ''}`,
            renderSearchModalBody());
          if (res.savedToRadar && window.__mxNext?.reloadRadar) window.__mxNext.reloadRadar();
        } else if (kind === 'publish-preview') {
          const payload = {
            video_path: String(fd.get('video_path') || '').trim(),
            cover_path: String(fd.get('cover_path') || '').trim(),
            title: String(fd.get('title') || '').trim(),
            private_status: Number(fd.get('private_status') || 1),
            confirmed: false,
          };
          const res = await dycliApi('publish', 'POST', payload);
          dc.pendingPublish = payload;
          const p = res.plan || {};
          showDialog('确认按以上方案投稿吗？（第 2 步：最终核对）',
            '确认后将调用抖音官方 CLI 上传素材并提交投稿，过程中请勿重复点击。',
            `<div class="mx-item">
              <div><strong>视频文件：</strong>${e(p.videoFile)}（${e(String(p.videoSizeMB))} MB）</div>
              <div style="margin-top:4px"><strong>本地路径：</strong><code>${e(p.videoPath)}</code></div>
              <div style="margin-top:4px"><strong>自定义封面：</strong>${p.coverFile ? `${e(p.coverFile)}（<code>${e(p.coverPath)}</code>）` : '未指定（使用默认视频帧）'}</div>
              <div style="margin-top:4px"><strong>可见范围：</strong><span class="tag blue">${e(p.visibilityLabel)}</span></div>
              <div style="margin-top:8px"><strong>最终投稿文案：</strong></div>
              <div class="mx-prose" style="margin-top:4px">${e(p.title)}</div>
            </div>
            <div class="form-actions" style="margin-top:12px">
              <button type="button" class="button" data-dycli-act="open-publish">返回修改</button>
              <button type="button" class="button mx-orange-btn" data-dycli-act="confirm-publish">${icon('check')} 确认按以上方案正式投稿</button>
            </div>`);
        } else if (kind === 'load-comments') {
          const raw = String(fd.get('video_id') || '').trim();
          const m = raw.match(/(\d{12,24})/);
          dc.commentsVideoId = m ? m[1] : raw.replace(/\D+/g, '');
          showToast('正在通过官方 CLI 拉取评论…');
          const res = await dycliApi(`comments?video_id=${encodeURIComponent(dc.commentsVideoId)}&page_size=20`);
          dc.comments = res.comments || [];
          showDialog('抖音官方评论查询与互动', `作品 ${dc.commentsVideoId} 共拉取 ${dc.comments.length} 条评论`, renderCommentsModalBody());
        } else if (kind === 'post-comment') {
          const text = String(fd.get('text') || '').trim();
          const rcid = String(fd.get('reply_comment_id') || '').trim();
          if (!text || !dc.commentsVideoId) return;
          if (!confirm(`确认发送以下${rcid ? '回复' : '评论'}到作品 ${dc.commentsVideoId}？\n\n${text}`)) return;
          const res = await dycliApi('comment/post', 'POST', {
            video_id: dc.commentsVideoId,
            text,
            reply_comment_id: rcid,
            confirmed: true,
          });
          showToast(res.message || '评论已提交');
          const fresh = await dycliApi(`comments?video_id=${encodeURIComponent(dc.commentsVideoId)}&page_size=20`).catch(() => null);
          if (fresh) dc.comments = fresh.comments || [];
          showDialog('抖音官方评论查询与互动', res.message || '已提交', renderCommentsModalBody());
        }
      } catch (err) {
        showToast(err.message || '操作失败');
      }
    })();
  });

  // --- Click Actions ---
  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-dycli-act]');
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    const act = btn.getAttribute('data-dycli-act');
    const key = btn.getAttribute('data-key') || '';

    (async () => {
      try {
        if (act === 'open-auth') {
          await openAuthModal(false);
        } else if (act === 'force-reauth') {
          await openAuthModal(true);
        } else if (act === 'auth-complete') {
          const msgEl = document.getElementById('mx-dycli-auth-msg');
          if (msgEl) msgEl.textContent = '正在核对抖音官方授权结果…';
          const res = await dycliApi('auth/complete', 'POST', {});
          if (res.status === 'success') {
            dc.status = res.cliStatus || await refreshStatus(false);
            if (typeof dlg !== 'undefined' && dlg?.open) dlg.close();
            drawShell();
            showToast('抖音官方 CLI 授权成功！');
          } else {
            if (msgEl) msgEl.textContent = res.message || '尚未检测到扫码确认，请确认后再点一次。';
            showToast(res.message || '待手机端确认');
          }
        } else if (act === 'refresh-status') {
          await refreshStatus(true);
          showToast('已刷新抖音官方 CLI 状态与权限');
        } else if (act === 'logout') {
          if (!confirm('确认退出本机抖音官方 CLI 登录态？退出后需重新扫码授权。')) return;
          const res = await dycliApi('auth/logout', 'POST', {});
          dc.status = res.cliStatus || null;
          drawShell();
          showToast(res.message || '已退出登录');
        } else if (act === 'sync-account') {
          if (dc.syncBusy) return;
          dc.syncBusy = true;
          drawShell();
          showToast('正在通过抖音官方 CLI 同步账号资料与作品…');
          try {
            const res = await dycliApi('sync', 'POST', { account_id: key || 'douyin-main' });
            showToast(res.message || '同步完成');
            if (window.__mxBridge?.refreshAll) window.__mxBridge.refreshAll();
          } finally {
            dc.syncBusy = false;
            drawShell();
          }
        } else if (act === 'open-search') {
          openSearchModal();
        } else if (act === 'search-to-rewrite') {
          const idx = Number(btn.getAttribute('data-idx') || '0');
          const it = dc.searchResults[idx];
          if (!it || !window.__mxNext?.openRewriteWith) return;
          if (typeof dlg !== 'undefined' && dlg?.open) dlg.close();
          window.__mxNext.openRewriteWith({
            title: it.title || '',
            body: it.high_quality_text || `对标抖音爆款：${it.title}\n（点赞 ${it.likes}，赞粉比 ${it.like_follower_ratio ?? '—'}x）`,
            referenceText: it.high_quality_text || it.title || '',
          });
        } else if (act === 'fetch-text') {
          const idx = Number(btn.getAttribute('data-idx') || '0');
          const it = dc.searchResults[idx];
          if (!it?.item_id) return;
          showToast('正在通过官方接口提取作品口播文本…');
          const res = await dycliApi('video/text', 'POST', { video_id: it.item_id });
          it.high_quality_text = res.text || '';
          showToast(res.text ? `已提取 ${res.text.length} 字口播文本` : '该作品暂无可用文本');
          showDialog('抖音官方 V3 直搜 → 低粉爆款雷达', '已更新口播文本', renderSearchModalBody());
        } else if (act === 'open-publish') {
          openPublishModal();
        } else if (act === 'confirm-publish') {
          if (!dc.pendingPublish) return;
          btn.disabled = true;
          btn.textContent = '正在上传并提交投稿，请勿关闭…';
          const res = await dycliApi('publish', 'POST', { ...dc.pendingPublish, confirmed: true });
          dc.pendingPublish = null;
          showDialog('投稿已提交', res.message || '运行成功，投稿已提交',
            `<div class="mx-item">
              ${res.itemId ? `<div><strong>作品 ID：</strong><code>${e(res.itemId)}</code></div>` : ''}
              <div class="mx-subtle" style="margin-top:6px">审核与实际展示状态请在抖音创作者中心或稍后点「官方同步」核对。</div>
            </div>
            <div class="form-actions" style="margin-top:12px"><button type="button" class="button primary" data-act="close">完成</button></div>`);
        } else if (act === 'open-comments') {
          openCommentsModal(key);
        } else if (act === 'prepare-reply') {
          const cid = btn.getAttribute('data-cid') || '';
          const author = btn.getAttribute('data-author') || '';
          const hid = document.getElementById('mx-dycli-reply-cid');
          const hint = document.getElementById('mx-dycli-reply-hint');
          if (hid) hid.value = cid;
          if (hint) hint.textContent = `正在回复 @${author}（评论 ID: ${cid}，发前会弹出确认）`;
        }
      } catch (err) {
        showToast(err.message || '操作失败');
      }
    })();
  });
})();
