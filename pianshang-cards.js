'use strict';

(function initPianshangCardStudio() {
  const CARD_W = 1080;
  const CARD_H = 1440;
  const FONT_SANS = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif';
  const FONT_MONO = '"JetBrains Mono", "SFMono-Regular", ui-monospace, Menlo, monospace';

  const THEMES = {
    emergency: {
      id: 'emergency',
      name: '急救红黑',
      tag: '职场爆款推荐',
      swatch: ['#111827', '#d9483b', '#ffffff'],
      coverBg: '#111827',
      coverBg2: '#1a2234',
      coverInk: '#ffffff',
      coverSub: '#cbd5e1',
      coverAccent: '#f05a46',
      coverCardBg: 'rgba(255,255,255,0.07)',
      coverCardBorder: 'rgba(255,255,255,0.14)',
      pageBg: '#ffffff',
      pageCard: '#f8fafc',
      pageBorder: '#e2e8f0',
      ink: '#111827',
      muted: '#475569',
      accent: '#d9483b',
      accentSoft: '#fef2f2',
      accentInk: '#991b1b',
      goodBg: '#ecfdf5',
      goodBorder: '#a7f3d0',
      goodInk: '#065f46',
      badBg: '#fef2f2',
      badBorder: '#fecaca',
      badInk: '#991b1b',
    },
    editorial: {
      id: 'editorial',
      name: '极简杂志',
      tag: '高信任干货',
      swatch: ['#f7f5f0', '#141414', '#d95d39'],
      coverBg: '#f7f5f0',
      coverBg2: '#efeae0',
      coverInk: '#141414',
      coverSub: '#525252',
      coverAccent: '#d95d39',
      coverCardBg: '#ffffff',
      coverCardBorder: '#e2dcd0',
      pageBg: '#faf8f4',
      pageCard: '#ffffff',
      pageBorder: '#e5dfd3',
      ink: '#141414',
      muted: '#525252',
      accent: '#d95d39',
      accentSoft: '#fdf0ec',
      accentInk: '#9a3412',
      goodBg: '#ecfdf5',
      goodBorder: '#a7f3d0',
      goodInk: '#065f46',
      badBg: '#fef2f2',
      badBorder: '#fecaca',
      badInk: '#991b1b',
    },
    scroll: {
      id: 'scroll',
      name: '古籍暖棕',
      tag: '文化/考据',
      swatch: ['#f3ece0', '#2b2118', '#a63228'],
      coverBg: '#f3ece0',
      coverBg2: '#e9decb',
      coverInk: '#241b13',
      coverSub: '#5c4b3b',
      coverAccent: '#a63228',
      coverCardBg: 'rgba(255,252,246,0.82)',
      coverCardBorder: '#d8c8b0',
      pageBg: '#f7f2e8',
      pageCard: '#fffdf9',
      pageBorder: '#dfd1bc',
      ink: '#241b13',
      muted: '#5c4b3b',
      accent: '#a63228',
      accentSoft: '#faecea',
      accentInk: '#85241c',
      goodBg: '#eef6f0',
      goodBorder: '#bfd9c6',
      goodInk: '#245234',
      badBg: '#faecea',
      badBorder: '#e6c2be',
      badInk: '#85241c',
    },
    memo: {
      id: 'memo',
      name: '备忘录清单',
      tag: '朋友分享感',
      swatch: ['#fffdf7', '#d97706', '#1f2937'],
      coverBg: '#fffdf7',
      coverBg2: '#fef9eb',
      coverInk: '#1f2937',
      coverSub: '#6b7280',
      coverAccent: '#d97706',
      coverCardBg: '#ffffff',
      coverCardBorder: '#f3e4c2',
      pageBg: '#fffdf7',
      pageCard: '#ffffff',
      pageBorder: '#f0e4ca',
      ink: '#1f2937',
      muted: '#4b5563',
      accent: '#d97706',
      accentSoft: '#fef3c7',
      accentInk: '#92400e',
      goodBg: '#ecfdf5',
      goodBorder: '#a7f3d0',
      goodInk: '#065f46',
      badBg: '#fef2f2',
      badBorder: '#fecaca',
      badInk: '#991b1b',
    },
    obsidian: {
      id: 'obsidian',
      name: '黑金暗夜',
      tag: '避坑/金句',
      swatch: ['#12151c', '#e5b567', '#f8fafc'],
      coverBg: '#12151c',
      coverBg2: '#1b202c',
      coverInk: '#f8fafc',
      coverSub: '#94a3b8',
      coverAccent: '#e5b567',
      coverCardBg: 'rgba(255,255,255,0.06)',
      coverCardBorder: 'rgba(229,181,103,0.28)',
      pageBg: '#12151c',
      pageCard: '#1a1f2b',
      pageBorder: '#2a3142',
      ink: '#f8fafc',
      muted: '#cbd5e1',
      accent: '#e5b567',
      accentSoft: 'rgba(229,181,103,0.16)',
      accentInk: '#f3d090',
      goodBg: 'rgba(16,185,129,0.14)',
      goodBorder: 'rgba(52,211,153,0.3)',
      goodInk: '#6ee7b7',
      badBg: 'rgba(239,68,68,0.14)',
      badBorder: 'rgba(248,113,113,0.3)',
      badInk: '#fca5a5',
    },
  };

  const cs = {
    theme: 'emergency',
    kicker: '',
    coverTitle: '',
    coverSub: '',
    slidesText: '',
    includeVote: true,
    voteQuestion: '你现在最卡哪一页？评论区打数字，票最高明天直接出逐字改稿版：',
    voteOptions: '1 没业绩硬写不出亮点\n2 明年规划怕写成空口号\n3 怕老板现场追问细节',
    voteFooterCta: '点赞收藏不迷路 · 主页合集已整理全套模板',
    accountName: '',
    draftKey: '',
    aiBusy: false,
    renderedUrls: [],
    renderedSlides: [],
  };

  // --- Minimal zero-dependency ZIP (Store method + CRC32) ---
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZipBlob(files) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const f of files) {
      const nameBytes = enc.encode(f.name);
      const data = f.bytes;
      const crc = crc32(data);

      const lh = new ArrayBuffer(30 + nameBytes.length);
      const lv = new DataView(lh);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true); // store
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      new Uint8Array(lh, 30).set(nameBytes);
      localParts.push(new Uint8Array(lh), data);

      const ch = new ArrayBuffer(46 + nameBytes.length);
      const cv = new DataView(ch);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      new Uint8Array(ch, 46).set(nameBytes);
      centralParts.push(new Uint8Array(ch));

      offset += 30 + nameBytes.length + data.length;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], { type: 'application/zip' });
  }

  // --- Canvas Drawing Primitives ---
  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxW) {
    const rawParas = String(text || '').split('\n');
    const lines = [];
    for (const para of rawParas) {
      if (!para.trim()) {
        lines.push('');
        continue;
      }
      let cur = '';
      for (const ch of Array.from(para)) {
        const test = cur + ch;
        if (ctx.measureText(test).width > maxW && cur.length > 0) {
          lines.push(cur);
          cur = ch === ' ' ? '' : ch;
        } else {
          cur = test;
        }
      }
      if (cur) lines.push(cur);
    }
    return lines;
  }

  function drawHighlightedLine(ctx, line, x, y, baseColor, accentColor) {
    // Highlight digits+units or 【...】 / 「...」 phrases in accentColor
    const regex = /(【[^】]+】|「[^」]+」|\d+(?:\.\d+)?(?:%|倍|天|页|步|类|句|条|个|分钟|秒|万|千)?)/g;
    let last = 0;
    let curX = x;
    let m;
    while ((m = regex.exec(line)) !== null) {
      if (m.index > last) {
        const seg = line.slice(last, m.index);
        ctx.fillStyle = baseColor;
        ctx.fillText(seg, curX, y);
        curX += ctx.measureText(seg).width;
      }
      const hit = m[0];
      ctx.fillStyle = accentColor;
      ctx.fillText(hit, curX, y);
      curX += ctx.measureText(hit).width;
      last = m.index + hit.length;
    }
    if (last < line.length) {
      ctx.fillStyle = baseColor;
      ctx.fillText(line.slice(last), curX, y);
    }
  }

  // --- Smart Draft-to-Slides Splitter ---
  function autoSplitBodyToSlides(bodyText) {
    const clean = String(bodyText || '').trim();
    if (!clean) {
      return [
        '## 01 为什么很多人写不好\n❌ 别写：按时间流水账罗列自己干了哪些杂活。\n✅ 改成：把支持性工作翻译成「省了多少时间 / 避了多少风险 / 沉淀了什么模板」。',
        '## 02 直接能抄的 3 步结构\n1. 先给结果：一句说清帮团队解决了什么卡点。\n2. 再给证据：用具体数字、交付物或老板原话撑住。\n3. 最后给复利：说明这套做法下季度怎么复用。',
        '## 03 高分句式直接套用\n【原句】协助推进了项目上线，配合各部门做了很多沟通。\n【改写】主导跨部门联调排期，提前排查 4 处阻塞风险，保障项目按期 0 回退上线。',
      ].join('\n\n---\n\n');
    }
    if (/\n\s*---\s*\n/.test(clean)) return clean;

    const paras = clean.split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    const pagesOut = [];
    let buf = [];
    let bufLen = 0;
    for (const p of paras) {
      const isHeading = /^#{1,3}\s+/.test(p) || /^(?:第[一二三四五六七八九十\d]+[步点页部分]|[0-9一二三四五六七八九十]+[、.．])/.test(p);
      if (buf.length > 0 && (bufLen + p.length > 165 || (isHeading && bufLen > 60))) {
        pagesOut.push(buf.join('\n\n'));
        buf = [p];
        bufLen = p.length;
      } else {
        buf.push(p);
        bufLen += p.length;
      }
    }
    if (buf.length) pagesOut.push(buf.join('\n\n'));
    return pagesOut.slice(0, 7).join('\n\n---\n\n');
  }

  function parseSlideBlocks(rawSlideText, pageIndex) {
    const lines = String(rawSlideText || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    let heading = '';
    const blocks = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const hm = line.match(/^#{1,3}\s+(.+)$/);
      if (hm && !heading) {
        heading = hm[1].replace(/\*\*/g, '').trim();
        continue;
      }
      if (!heading && i === 0 && line.length <= 26 && !/^[❌✅\-*•\d]/.test(line)) {
        heading = line.replace(/\*\*/g, '').trim();
        continue;
      }
      const cleanLine = line.replace(/\*\*/g, '');
      if (/^(?:❌|别写|错误|原句|误区|【原句】)/.test(cleanLine)) {
        blocks.push({ type: 'bad', text: cleanLine.replace(/^❌\s*/, '') });
      } else if (/^(?:✅|改成|正确|改写|推荐|【改写】)/.test(cleanLine)) {
        blocks.push({ type: 'good', text: cleanLine.replace(/^✅\s*/, '') });
      } else if (/^>\s*/.test(cleanLine) || /^【[^】]{1,8}】/.test(cleanLine)) {
        blocks.push({ type: 'callout', text: cleanLine.replace(/^>\s*/, '') });
      } else if (/^(?:\d+[.、)）]|[-*•])\s*/.test(cleanLine)) {
        const m = cleanLine.match(/^(\d+)[.、)）]\s*(.+)$/);
        if (m) blocks.push({ type: 'step', num: m[1].padStart(2, '0'), text: m[2] });
        else blocks.push({ type: 'bullet', text: cleanLine.replace(/^[-*•]\s*/, '') });
      } else {
        blocks.push({ type: 'para', text: cleanLine });
      }
    }
    if (!heading) heading = `核心要点 ${String(pageIndex).padStart(2, '0')}`;
    return { heading, blocks };
  }

  function buildDeckModel() {
    const innerRaw = String(cs.slidesText || '').split(/\n\s*---\s*\n/).map(s => s.trim()).filter(Boolean);
    const totalCount = 1 + innerRaw.length + (cs.includeVote ? 1 : 0);
    const deck = [];

    deck.push({
      kind: 'cover',
      label: 'P1 封面',
      filename: '01-封面.png',
      kicker: cs.kicker || `${cs.accountName || 'SoloPress 干货'} · 实用指南`,
      title: cs.coverTitle || '未填写封面主标题',
      sub: cs.coverSub || '可直接套用的实战框架与改稿范例',
      total: totalCount,
    });

    innerRaw.forEach((txt, idx) => {
      const pNo = idx + 2;
      const parsed = parseSlideBlocks(txt, idx + 1);
      deck.push({
        kind: 'content',
        label: `P${pNo} 内容`,
        filename: `${String(pNo).padStart(2, '0')}-${parsed.heading.replace(/[\\/:*?"<>|\s]/g, '').slice(0, 12) || '内页'}.png`,
        pageNo: pNo,
        total: totalCount,
        ...parsed,
      });
    });

    if (cs.includeVote) {
      const opts = String(cs.voteOptions || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      deck.push({
        kind: 'vote',
        label: `P${totalCount} 互动末页`,
        filename: `${String(totalCount).padStart(2, '0')}-互动投票末页.png`,
        pageNo: totalCount,
        total: totalCount,
        question: cs.voteQuestion || '你现在最卡哪一步？评论区打数字：',
        options: opts.length ? opts : ['1 最缺具体案例与模板', '2 不知道怎么提炼亮点', '3 怕被追问细节'],
        cta: cs.voteFooterCta || '点赞收藏不迷路 · 主页合集持续更新',
      });
    }
    return deck;
  }

  // --- Render 1080x1440 Canvas for Each Slide Kind ---
  function renderSlideCanvas(slide, theme) {
    const canvas = document.createElement('canvas');
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const ctx = canvas.getContext('2d');
    ctx.textBaseline = 'top';

    if (slide.kind === 'cover') {
      // Background gradient
      const bg = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
      bg.addColorStop(0, theme.coverBg);
      bg.addColorStop(1, theme.coverBg2);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, CARD_W, CARD_H);

      // Subtle architectural grid lines
      ctx.strokeStyle = theme.coverCardBorder;
      ctx.lineWidth = 2;
      roundRectPath(ctx, 48, 48, CARD_W - 96, CARD_H - 96, 36);
      ctx.stroke();

      // Top accent bar
      ctx.fillStyle = theme.coverAccent;
      roundRectPath(ctx, 96, 118, 120, 12, 6);
      ctx.fill();

      // Kicker pill
      ctx.font = `700 32px ${FONT_SANS}`;
      const kTxt = slide.kicker;
      const kw = Math.min(ctx.measureText(kTxt).width + 56, CARD_W - 192);
      ctx.fillStyle = theme.coverCardBg;
      roundRectPath(ctx, 96, 168, kw, 64, 16);
      ctx.fill();
      ctx.strokeStyle = theme.coverCardBorder;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = theme.coverAccent;
      ctx.fillText(kTxt, 124, 184);

      // Giant display cover title (adaptive font size for optimal CTR readability)
      const len = slide.title.length;
      const titleSize = len <= 14 ? 98 : len <= 22 ? 86 : 74;
      const lineH = Math.round(titleSize * 1.32);
      ctx.font = `800 ${titleSize}px ${FONT_SANS}`;
      const titleLines = wrapLines(ctx, slide.title, CARD_W - 192).slice(0, 5);
      let y = 310;
      for (const ln of titleLines) {
        drawHighlightedLine(ctx, ln, 96, y, theme.coverInk, theme.coverAccent);
        y += lineH;
      }

      // Subtitle callout card
      if (slide.sub) {
        y = Math.max(y + 44, 820);
        ctx.font = `500 38px ${FONT_SANS}`;
        const subLines = wrapLines(ctx, slide.sub, CARD_W - 260).slice(0, 4);
        const boxH = 56 + subLines.length * 56;
        ctx.fillStyle = theme.coverCardBg;
        roundRectPath(ctx, 96, y, CARD_W - 192, boxH, 24);
        ctx.fill();
        ctx.strokeStyle = theme.coverCardBorder;
        ctx.lineWidth = 2;
        ctx.stroke();
        // Left accent indicator bar
        ctx.fillStyle = theme.coverAccent;
        roundRectPath(ctx, 118, y + 26, 10, boxH - 52, 5);
        ctx.fill();
        ctx.fillStyle = theme.coverSub;
        subLines.forEach((sl, idx) => {
          ctx.fillText(sl, 152, y + 32 + idx * 56);
        });
      }

      // Bottom footer bar
      ctx.strokeStyle = theme.coverCardBorder;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(96, CARD_H - 178);
      ctx.lineTo(CARD_W - 96, CARD_H - 178);
      ctx.stroke();

      ctx.font = `600 30px ${FONT_SANS}`;
      ctx.fillStyle = theme.coverSub;
      ctx.fillText(`@${cs.accountName || 'SoloPress · 独印'}`, 96, CARD_H - 144);

      const rightBadge = `左滑看干货 · 共 ${slide.total} 页 →`;
      ctx.font = `700 30px ${FONT_SANS}`;
      const rw = ctx.measureText(rightBadge).width;
      ctx.fillStyle = theme.coverAccent;
      ctx.fillText(rightBadge, CARD_W - 96 - rw, CARD_H - 144);
      return canvas;
    }

    // --- Inner Content or Vote Slide Background ---
    ctx.fillStyle = theme.pageBg;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    // Top subtle progress track
    ctx.fillStyle = theme.pageBorder;
    ctx.fillRect(0, 0, CARD_W, 12);
    ctx.fillStyle = theme.accent;
    ctx.fillRect(0, 0, Math.round(CARD_W * (slide.pageNo / Math.max(slide.total, 1))), 12);

    // Top header bar
    ctx.font = `600 28px ${FONT_SANS}`;
    ctx.fillStyle = theme.muted;
    ctx.fillText(cs.kicker || cs.accountName || '干货笔记', 84, 68);

    const pageChip = `${String(slide.pageNo).padStart(2, '0')} / ${String(slide.total).padStart(2, '0')}`;
    ctx.font = `700 26px ${FONT_MONO}`;
    const pcw = ctx.measureText(pageChip).width + 36;
    ctx.fillStyle = theme.accentSoft;
    roundRectPath(ctx, CARD_W - 84 - pcw, 58, pcw, 46, 12);
    ctx.fill();
    ctx.fillStyle = theme.accentInk;
    ctx.fillText(pageChip, CARD_W - 84 - pcw + 18, 67);

    // Header divider
    ctx.strokeStyle = theme.pageBorder;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(84, 128);
    ctx.lineTo(CARD_W - 84, 128);
    ctx.stroke();

    if (slide.kind === 'vote') {
      // Interactive Ending Vote Slide
      ctx.fillStyle = theme.accentSoft;
      roundRectPath(ctx, 84, 178, 220, 52, 12);
      ctx.fill();
      ctx.font = `700 28px ${FONT_SANS}`;
      ctx.fillStyle = theme.accentInk;
      ctx.fillText('下期你来定', 114, 190);

      ctx.font = `800 54px ${FONT_SANS}`;
      const qLines = wrapLines(ctx, slide.question, CARD_W - 168).slice(0, 3);
      let y = 266;
      for (const ql of qLines) {
        drawHighlightedLine(ctx, ql, 84, y, theme.ink, theme.accent);
        y += 74;
      }

      y += 32;
      slide.options.slice(0, 4).forEach((opt, idx) => {
        const cleanOpt = opt.replace(/^[0-9]+[、.．\s]*/, '');
        ctx.font = `600 38px ${FONT_SANS}`;
        const oLines = wrapLines(ctx, cleanOpt, CARD_W - 300).slice(0, 2);
        const cardH = Math.max(120, 52 + oLines.length * 52);
        ctx.fillStyle = theme.pageCard;
        roundRectPath(ctx, 84, y, CARD_W - 168, cardH, 24);
        ctx.fill();
        ctx.strokeStyle = theme.pageBorder;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Number badge
        ctx.fillStyle = theme.accent;
        roundRectPath(ctx, 116, y + (cardH - 64) / 2, 64, 64, 16);
        ctx.fill();
        ctx.font = `800 34px ${FONT_MONO}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(idx + 1), 137, y + (cardH - 64) / 2 + 13);

        ctx.font = `600 38px ${FONT_SANS}`;
        ctx.fillStyle = theme.ink;
        const startTextY = y + (cardH - oLines.length * 52) / 2 + 4;
        oLines.forEach((ol, li) => ctx.fillText(ol, 206, startTextY + li * 52));

        y += cardH + 26;
      });

      // Bottom CTA box
      const ctaY = Math.max(y + 24, CARD_H - 310);
      ctx.fillStyle = theme.accentSoft;
      roundRectPath(ctx, 84, ctaY, CARD_W - 168, 124, 24);
      ctx.fill();
      ctx.font = `700 34px ${FONT_SANS}`;
      const ctaLines = wrapLines(ctx, slide.cta, CARD_W - 230).slice(0, 2);
      ctx.fillStyle = theme.accentInk;
      ctaLines.forEach((cl, idx) => ctx.fillText(cl, 118, ctaY + 34 + idx * 46));
    } else {
      // Content Slide Heading
      ctx.font = `800 56px ${FONT_SANS}`;
      const hLines = wrapLines(ctx, slide.heading, CARD_W - 168).slice(0, 2);
      let y = 172;
      for (const hl of hLines) {
        drawHighlightedLine(ctx, hl, 84, y, theme.ink, theme.accent);
        y += 76;
      }
      y += 28;

      const maxY = CARD_H - 150;
      for (const blk of slide.blocks) {
        if (y > maxY - 70) break;
        if (blk.type === 'bad' || blk.type === 'good') {
          const isGood = blk.type === 'good';
          ctx.font = `500 34px ${FONT_SANS}`;
          const bLines = wrapLines(ctx, blk.text, CARD_W - 250).slice(0, 5);
          const boxH = 54 + bLines.length * 52;
          ctx.fillStyle = isGood ? theme.goodBg : theme.badBg;
          roundRectPath(ctx, 84, y, CARD_W - 168, boxH, 22);
          ctx.fill();
          ctx.strokeStyle = isGood ? theme.goodBorder : theme.badBorder;
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.font = `700 24px ${FONT_SANS}`;
          ctx.fillStyle = isGood ? theme.goodInk : theme.badInk;
          ctx.fillText(isGood ? '直接抄 / 推荐写法' : '避坑 / 常见低效写法', 118, y + 18);

          ctx.font = `500 34px ${FONT_SANS}`;
          ctx.fillStyle = theme.ink;
          bLines.forEach((bl, idx) => ctx.fillText(bl, 118, y + 58 + idx * 50));
          y += boxH + 24;
        } else if (blk.type === 'callout') {
          ctx.font = `600 35px ${FONT_SANS}`;
          const cLines = wrapLines(ctx, blk.text, CARD_W - 250).slice(0, 5);
          const boxH = 48 + cLines.length * 54;
          ctx.fillStyle = theme.accentSoft;
          roundRectPath(ctx, 84, y, CARD_W - 168, boxH, 20);
          ctx.fill();
          ctx.fillStyle = theme.accent;
          roundRectPath(ctx, 104, y + 22, 8, boxH - 44, 4);
          ctx.fill();
          ctx.fillStyle = theme.accentInk;
          cLines.forEach((cl, idx) => ctx.fillText(cl, 134, y + 26 + idx * 54));
          y += boxH + 24;
        } else if (blk.type === 'step') {
          ctx.font = `500 35px ${FONT_SANS}`;
          const sLines = wrapLines(ctx, blk.text, CARD_W - 290).slice(0, 5);
          const boxH = Math.max(106, 48 + sLines.length * 54);
          ctx.fillStyle = theme.pageCard;
          roundRectPath(ctx, 84, y, CARD_W - 168, boxH, 22);
          ctx.fill();
          ctx.strokeStyle = theme.pageBorder;
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.fillStyle = theme.accent;
          roundRectPath(ctx, 112, y + 26, 62, 52, 14);
          ctx.fill();
          ctx.font = `700 28px ${FONT_MONO}`;
          ctx.fillStyle = '#ffffff';
          ctx.fillText(blk.num, 126, y + 38);

          ctx.font = `500 35px ${FONT_SANS}`;
          sLines.forEach((sl, idx) => {
            drawHighlightedLine(ctx, sl, 198, y + 28 + idx * 54, theme.ink, theme.accent);
          });
          y += boxH + 22;
        } else if (blk.type === 'bullet') {
          ctx.font = `500 35px ${FONT_SANS}`;
          const bLines = wrapLines(ctx, blk.text, CARD_W - 224).slice(0, 5);
          ctx.fillStyle = theme.accent;
          ctx.beginPath();
          ctx.arc(104, y + 20, 8, 0, Math.PI * 2);
          ctx.fill();
          bLines.forEach((bl, idx) => {
            drawHighlightedLine(ctx, bl, 134, y + idx * 54, theme.ink, theme.accent);
          });
          y += bLines.length * 54 + 22;
        } else {
          ctx.font = `400 36px ${FONT_SANS}`;
          const pLines = wrapLines(ctx, blk.text, CARD_W - 168).slice(0, 6);
          pLines.forEach((pl, idx) => {
            drawHighlightedLine(ctx, pl, 84, y + idx * 58, theme.ink, theme.accent);
          });
          y += pLines.length * 58 + 24;
        }
      }
    }

    // Bottom Page Footer
    ctx.strokeStyle = theme.pageBorder;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(84, CARD_H - 116);
    ctx.lineTo(CARD_W - 84, CARD_H - 116);
    ctx.stroke();

    ctx.font = `600 26px ${FONT_SANS}`;
    ctx.fillStyle = theme.muted;
    ctx.fillText(`@${cs.accountName || 'SoloPress · 独印'}`, 84, CARD_H - 86);

    const hint = slide.pageNo < slide.total ? '继续左滑 →' : '觉得有用请点个收藏';
    const hw = ctx.measureText(hint).width;
    ctx.fillStyle = theme.accent;
    ctx.fillText(hint, CARD_W - 84 - hw, CARD_H - 86);

    return canvas;
  }

  function renderAllCardsNow() {
    const theme = THEMES[cs.theme] || THEMES.emergency;
    const deck = buildDeckModel();
    cs.renderedSlides = deck;
    cs.renderedUrls = deck.map(slide => renderSlideCanvas(slide, theme).toDataURL('image/png'));
    const gallery = document.getElementById('mx-cards-gallery');
    if (gallery) {
      gallery.innerHTML = renderGalleryCardsHtml();
    }
    const countBadge = document.getElementById('mx-cards-count-badge');
    if (countBadge) countBadge.textContent = `共 ${deck.length} 张 · 1080×1440`;
  }

  function renderGalleryCardsHtml() {
    if (!cs.renderedUrls.length) return '';
    return cs.renderedSlides.map((slide, idx) => {
      const url = cs.renderedUrls[idx];
      return `<article class="mx-card-tile">
        <div class="mx-card-tile-head">
          <span class="tag ${slide.kind === 'cover' ? 'peach' : slide.kind === 'vote' ? 'green' : ''}">${e(slide.label)}</span>
          <span class="mx-subtle" style="font-size:11px;font-family:var(--mx-mono)">1080×1440</span>
        </div>
        <div class="mx-card-tile-img" data-card-act="zoom-card" data-idx="${idx}" title="点击放大查看高清效果">
          <img src="${url}" alt="${e(slide.label)}">
        </div>
        <div class="mx-card-tile-foot">
          <button type="button" class="button" style="min-height:28px;padding:3px 10px;font-size:12px" data-card-act="dl-one" data-idx="${idx}">下载 PNG</button>
          ${idx === 0 ? `<button type="button" class="button" style="min-height:28px;padding:3px 10px;font-size:12px" data-card-act="use-as-cover">设为封面</button>` : ''}
        </div>
      </article>`;
    }).join('');
  }

  function hydrateFromCurrentStudioDraft(force = false) {
    const bridge = window.__mxBridge;
    const draft = bridge?.getDraft ? bridge.getDraft() : { title: '', body: '', acc: null, activeExp: null };
    const key = `${draft.projectId || ''}|${draft.acc?.id || ''}`;
    if (!force && cs.draftKey === key && cs.coverTitle) return;
    cs.draftKey = key;
    cs.accountName = draft.acc?.name || '小红书1号';
    if (draft.acc?.name?.includes('道') || draft.acc?.name?.includes('国学')) {
      cs.theme = 'scroll';
    } else if (draft.acc?.name?.includes('职场')) {
      cs.theme = 'emergency';
    }
    cs.kicker = `${cs.accountName} · 实用干货`;
    cs.coverTitle = draft.title || '今年没业绩，述职就写这 3 类隐形价值';
    const firstLine = String(draft.body || '').split('\n').map(s => s.trim()).find(s => s.length >= 8 && s.length <= 60);
    cs.coverSub = firstLine || '3 分钟直接抄作业 · 附可直接套用的高分句式';
    cs.slidesText = autoSplitBodyToSlides(draft.body || '');
    if (draft.activeExp && draft.activeExp.single_change) {
      cs.includeVote = true;
      cs.voteFooterCta = `当前实验：${draft.activeExp.title} · 点主页合集领全套模板`;
    }
  }

  // Register full-page route `views.cards`
  if (typeof pages === 'object' && pages) {
    pages.cards = '小红书套图工坊';
  }
  views.cards = function xhsCardsStudioView() {
    hydrateFromCurrentStudioDraft(false);
    const theme = THEMES[cs.theme] || THEMES.emergency;
    const deck = buildDeckModel();
    cs.renderedSlides = deck;
    cs.renderedUrls = deck.map(slide => renderSlideCanvas(slide, theme).toDataURL('image/png'));

    const themeButtons = Object.values(THEMES).map(t => `<button type="button" class="mx-theme-pill ${cs.theme === t.id ? 'active' : ''}" data-card-act="set-theme" data-key="${t.id}">
      <span class="mx-theme-dots">${t.swatch.map(c => `<i style="background:${c}"></i>`).join('')}</span>
      <span><b>${e(t.name)}</b><small>${e(t.tag)}</small></span>
    </button>`).join('');

    return `<section class="mx-preview-topbar">
      <div class="mx-studio-group">
        <button type="button" class="button" data-act="nav" data-key="studio">← 返回内容创作</button>
        <strong style="font-size:15.5px;color:#111827">小红书 3:4 套图工坊</strong>
        <span class="tag" id="mx-cards-count-badge">共 ${deck.length} 张 · 1080×1440</span>
      </div>
      <div class="mx-studio-group">
        <button type="button" class="button" data-card-act="sync-from-draft">${icon('refresh')} 重新载入当前草稿</button>
        <button type="button" class="button mx-ai-soft" data-card-act="ai-split" ${cs.aiBusy ? 'disabled' : ''}>${icon('wand')} ${cs.aiBusy ? 'AI 正在拆页…' : 'AI 一键拆成爆款套图'}</button>
        <button type="button" class="button" data-card-act="use-as-cover">${icon('layout')} 设为封面并预览</button>
        <button type="button" class="button primary" data-card-act="dl-zip">${icon('cloud')} 打包下载全部套图 (ZIP)</button>
      </div>
    </section>

    <div class="mx-cards-layout">
      <div class="mx-cards-editor">
        <section class="mx-card">
          <div class="mx-card-head"><h3>1. 选择高点击视觉主题</h3></div>
          <div class="mx-theme-grid">${themeButtons}</div>
        </section>

        <section class="mx-card">
          <div class="mx-card-head"><h3>2. 封面大字配置（P1）</h3></div>
          <label class="field">
            <span>封面主标题（数字和【】会自动高亮，建议 ≤ 20 字）</span>
            <input data-card-input="coverTitle" value="${e(cs.coverTitle)}">
          </label>
          <label class="field">
            <span>痛点副标 / 收益承诺</span>
            <input data-card-input="coverSub" value="${e(cs.coverSub)}">
          </label>
          <div class="mx-form-grid">
            <label class="field" style="margin-bottom:0"><span>顶部角标</span><input data-card-input="kicker" value="${e(cs.kicker)}"></label>
            <label class="field" style="margin-bottom:0"><span>底部署名</span><input data-card-input="accountName" value="${e(cs.accountName)}"></label>
          </div>
        </section>

        <section class="mx-card">
          <div class="mx-card-head">
            <h3>3. 内页文案（用 <code>---</code> 分页）</h3>
            <button type="button" class="button" style="min-height:28px;padding:3px 9px;font-size:12px" data-card-act="insert-divider">+ 插入分页符</button>
          </div>
          <p class="mx-subtle" style="margin:0 0 8px">支持 <code>## 标题</code>、<code>1. 要点</code>、<code>❌ 避坑</code> / <code>✅ 改写</code>、<code>【重点】</code> 自动高亮卡片。</p>
          <textarea id="mx-cards-slides-ta" data-card-input="slidesText" rows="11" style="width:100%;font-size:13px;line-height:1.65;padding:10px 12px;border-radius:10px;border:1px solid #cbd5e1">${e(cs.slidesText)}</textarea>
        </section>

        <section class="mx-card">
          <div class="mx-card-head">
            <h3>4. 末页互动投票卡（打破 0 评论）</h3>
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer">
              <input type="checkbox" data-card-toggle="includeVote" ${cs.includeVote ? 'checked' : ''}>
              <span>启用互动末页</span>
            </label>
          </div>
          ${cs.includeVote ? `
            <label class="field"><span>投票引导提问</span><input data-card-input="voteQuestion" value="${e(cs.voteQuestion)}"></label>
            <label class="field"><span>选项（每行 1 个，自动生成 1/2/3 编号卡片）</span><textarea data-card-input="voteOptions" rows="3">${e(cs.voteOptions)}</textarea></label>
            <label class="field" style="margin-bottom:0"><span>底部合集 / 转粉引导</span><input data-card-input="voteFooterCta" value="${e(cs.voteFooterCta)}"></label>
          ` : '<p class="mx-subtle" style="margin:0">已关闭末页互动卡（开启后自动附加 1/2/3 投票转粉页）。</p>'}
        </section>
      </div>

      <section class="mx-card mx-cards-stage">
        <div class="mx-card-head">
          <h2>高清 3:4 套图实时预览（点任意卡片放大）</h2>
          <span class="mx-subtle">纯本机 Canvas 渲染 · 1080×1440 标准小红书尺寸</span>
        </div>
        <div id="mx-cards-gallery" class="mx-cards-gallery">${renderGalleryCardsHtml()}</div>
      </section>
    </div>`;
  };

  function dataUrlToBytes(dataUrl) {
    const b64 = dataUrl.split(',')[1] || '';
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  let renderTimer = null;
  function scheduleLiveRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(renderAllCardsNow, 160);
  }

  document.addEventListener('input', (ev) => {
    const el = ev.target.closest('[data-card-input]');
    if (!el) return;
    const field = el.getAttribute('data-card-input');
    cs[field] = el.value;
    scheduleLiveRender();
  });

  document.addEventListener('change', (ev) => {
    const el = ev.target.closest('[data-card-toggle]');
    if (!el) return;
    cs[el.getAttribute('data-card-toggle')] = Boolean(el.checked);
    drawShell();
  });

  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-card-act]');
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    const act = btn.getAttribute('data-card-act');

    (async () => {
      try {
        if (act === 'open-studio') {
          hydrateFromCurrentStudioDraft(true);
          state.route = 'cards';
          state.mobile = false;
          drawShell();
          window.scrollTo(0, 0);
        } else if (act === 'set-theme') {
          cs.theme = btn.getAttribute('data-key') || 'emergency';
          drawShell();
        } else if (act === 'sync-from-draft') {
          hydrateFromCurrentStudioDraft(true);
          drawShell();
          showToast('已重新载入当前内容创作草稿');
        } else if (act === 'insert-divider') {
          const ta = document.getElementById('mx-cards-slides-ta');
          if (ta) {
            const pos = ta.selectionStart ?? ta.value.length;
            const before = ta.value.slice(0, pos);
            const after = ta.value.slice(pos);
            ta.value = `${before}\n\n---\n\n## 新一页标题\n${after}`;
            cs.slidesText = ta.value;
            renderAllCardsNow();
          }
        } else if (act === 'dl-one') {
          const idx = Number(btn.getAttribute('data-idx') || '0');
          const url = cs.renderedUrls[idx];
          const slide = cs.renderedSlides[idx];
          if (!url || !slide) return;
          const a = document.createElement('a');
          a.href = url;
          a.download = slide.filename;
          a.click();
          showToast(`已下载 ${slide.filename}`);
        } else if (act === 'dl-zip') {
          if (!cs.renderedUrls.length) renderAllCardsNow();
          const files = cs.renderedSlides.map((slide, idx) => ({
            name: slide.filename,
            bytes: dataUrlToBytes(cs.renderedUrls[idx]),
          }));
          const blob = buildZipBlob(files);
          const a = document.createElement('a');
          const safeAcc = (cs.accountName || '小红书').replace(/[\\/:*?"<>|]/g, '');
          a.href = URL.createObjectURL(blob);
          a.download = `${safeAcc}-套图-${new Date().toISOString().slice(0, 10)}.zip`;
          a.click();
          URL.revokeObjectURL(a.href);
          showToast(`已打包下载全套 ${files.length} 张 1080×1440 高清图`);
        } else if (act === 'use-as-cover') {
          if (!cs.renderedUrls[0]) renderAllCardsNow();
          if (window.__mxBridge?.setCover34) {
            window.__mxBridge.setCover34(cs.renderedUrls[0]);
            state.route = 'preview';
            drawShell();
            window.scrollTo(0, 0);
            showToast('已将 P1 设为 3:4 竖版封面并打开手机预览');
          }
        } else if (act === 'zoom-card') {
          const idx = Number(btn.getAttribute('data-idx') || '0');
          const url = cs.renderedUrls[idx];
          const slide = cs.renderedSlides[idx];
          if (!url || !slide) return;
          showDialog(`${slide.label}（1080 × 1440 高清预览）`,
            slide.filename,
            `<div style="text-align:center">
              <img src="${url}" style="max-height:68dvh;width:auto;margin:0 auto;border-radius:12px;border:1px solid #e2e8f0">
            </div>
            <div class="form-actions" style="margin-top:12px">
              <button type="button" class="button" data-card-act="dl-one" data-idx="${idx}">下载这张 PNG</button>
              <button type="button" class="button primary" data-act="close">关闭</button>
            </div>`);
        } else if (act === 'ai-split') {
          if (cs.aiBusy) return;
          cs.aiBusy = true;
          drawShell();
          showToast('正在按高点击小红书节奏拆页…');
          try {
            const bridge = window.__mxBridge;
            const draft = bridge?.getDraft ? bridge.getDraft() : {};
            const resp = await fetch('/api/matrix/tools/xhs-cards', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                account_id: draft.acc?.id || '',
                title: cs.coverTitle || draft.title || '',
                body: cs.slidesText || draft.body || '',
              }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || '拆页失败');
            if (data.cover_title) cs.coverTitle = data.cover_title;
            if (data.cover_sub) cs.coverSub = data.cover_sub;
            if (data.kicker) cs.kicker = data.kicker;
            if (data.slides_markdown) cs.slidesText = data.slides_markdown;
            if (data.vote_question) cs.voteQuestion = data.vote_question;
            if (Array.isArray(data.vote_options) && data.vote_options.length) {
              cs.voteOptions = data.vote_options.join('\n');
            }
            showToast(`已生成 ${data.slide_count || ''} 张高点击小红书套图结构（${data.provider || 'local'}）`);
          } finally {
            cs.aiBusy = false;
            drawShell();
          }
        }
      } catch (err) {
        showToast(err.message || '操作失败');
      }
    })();
  });
  window.__mxCardsForceHydrate = () => hydrateFromCurrentStudioDraft(true);
  window.__mxCardsApi = {
    THEMES,
    getState: () => cs,
    setTheme(id) {
      if (THEMES[id]) cs.theme = id;
    },
    syncAndRender(title, body, accountName, activeExp) {
      cs.accountName = accountName || cs.accountName || '小红书1号';
      if (!THEMES[cs.theme]) cs.theme = 'emergency';
      cs.kicker = `${cs.accountName} · 实用干货`;
      cs.coverTitle = title || '未填写封面主标题';
      const firstLine = String(body || '').split('\n').map(s => s.trim()).find(s => s.length >= 8 && s.length <= 56);
      cs.coverSub = firstLine || '3 分钟直接抄作业 · 附可直接套用的句式';
      cs.slidesText = autoSplitBodyToSlides(body || '');
      if (activeExp && activeExp.single_change) {
        cs.includeVote = true;
        cs.voteFooterCta = `当前实验：${activeExp.title} · 点主页合集领全套模板`;
      }
      const theme = THEMES[cs.theme] || THEMES.emergency;
      const deck = buildDeckModel();
      cs.renderedSlides = deck;
      cs.renderedUrls = deck.map(slide => renderSlideCanvas(slide, theme).toDataURL('image/png'));
      if (cs.renderedUrls[0] && window.__mxBridge?.setCover34Silent) {
        window.__mxBridge.setCover34Silent(cs.renderedUrls[0]);
      }
      return { deck: cs.renderedSlides, urls: cs.renderedUrls, theme };
    },
    downloadZip() {
      if (!cs.renderedUrls.length) renderAllCardsNow();
      const files = cs.renderedSlides.map((slide, idx) => ({
        name: slide.filename,
        bytes: dataUrlToBytes(cs.renderedUrls[idx]),
      }));
      const blob = buildZipBlob(files);
      const a = document.createElement('a');
      const safeAcc = (cs.accountName || '小红书').replace(/[\\/:*?"<>|]/g, '');
      a.href = URL.createObjectURL(blob);
      a.download = `${safeAcc}-套图-${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      URL.revokeObjectURL(a.href);
      return files.length;
    },
    async aiSplitCurrent(accountId, title, body) {
      const resp = await fetch('/api/matrix/tools/xhs-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account_id: accountId || '', title: title || '', body: body || '' }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'AI 拆页失败');
      if (data.cover_title) cs.coverTitle = data.cover_title;
      if (data.cover_sub) cs.coverSub = data.cover_sub;
      if (data.kicker) cs.kicker = data.kicker;
      if (data.slides_markdown) cs.slidesText = data.slides_markdown;
      if (data.vote_question) cs.voteQuestion = data.vote_question;
      if (Array.isArray(data.vote_options) && data.vote_options.length) {
        cs.voteOptions = data.vote_options.join('\n');
      }
      const theme = THEMES[cs.theme] || THEMES.emergency;
      const deck = buildDeckModel();
      cs.renderedSlides = deck;
      cs.renderedUrls = deck.map(slide => renderSlideCanvas(slide, theme).toDataURL('image/png'));
      return { data, deck: cs.renderedSlides, urls: cs.renderedUrls };
    },
  };
})();
