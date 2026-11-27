(() => {
  'use strict';

  const {
    channels, hotBoards, digitalTabs, discoverTabs, moreTabs,
    paths, str, idOf, https, mediaUrl, thumbUrl, formatNum, sanitize, normalize, entities, extractHotCapsules, extractTabCards,
    EMOJI_MAP, getEmojiUrl
  } = FeedUI;

  const $ = (id) => document.getElementById(id);
  const view = $('view');
  const channelsNav = $('channels');
  const subnavWrap = $('subnav-wrap');

  const KEYS = {
    theme: 'cooapk:theme',
    wide: 'cooapk:wide',
    startPage: 'cooapk:start',
    history: 'cooapk:history',
    favorites: 'cooapk:favorites'
  };

  const storage = {
    getItem(k) { try { return localStorage.getItem(k); } catch { return null; } },
    setItem(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } }
  };

  function loadList(k) {
    try { return JSON.parse(storage.getItem(k) || '[]').filter((x) => x && idOf(x.id)).slice(0, 80); }
    catch { return []; }
  }

  let favorites = loadList(KEYS.favorites);
  let historyList = loadList(KEYS.history);
  let authState = { activeUid: '', accounts: [] };
  let routeVersion = 0;
  let observer = null;
  let topicRailPage = 1;
  let lbImages = [];
  let lbIndex = 0;
  let toastTimer = null;
  const memory = new Map();

  // --- DOM Helpers ---
  function el(tag, text, cls) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function mkLink(text, href, cls) { const a = el('a', text, cls); a.href = href; return a; }
  function mkBtn(text, onClick, cls) {
    const b = el('button', text, cls);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
  function mkImg(src, alt, cls, eager = false) {
    const i = el('img', null, cls);
    i.alt = alt || '';
    if (!eager) i.loading = 'lazy';
    i.referrerPolicy = 'no-referrer';
    i.src = src;
    i.addEventListener('error', () => { i.style.visibility = 'hidden'; });
    return i;
  }
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }
  function relativeTime(sec) {
    if (!Number.isFinite(sec) || sec <= 0 || sec > 8.64e12) return '';
    const d = Math.max(0, Math.floor(Date.now() / 1000 - sec));
    if (d < 60) return '刚刚';
    if (d < 3600) return `${Math.floor(d / 60)} 分钟前`;
    if (d < 86400) return `${Math.floor(d / 3600)} 小时前`;
    if (d < 31536000) return `${Math.floor(d / 86400)} 天前`;
    return new Intl.DateTimeFormat('zh-CN').format(new Date(sec * 1000));
  }
  function plainSummary(html) {
    return sanitize(html, () => {}).textContent.trim().replace(/\s+/g, ' ').slice(0, 110);
  }
  function rememberFeed(row) {
    if (!row || !row.id) return;
    memory.set(row.id, row);
    if (memory.size > 150) memory.delete(memory.keys().next().value);
  }
  function saveLocal(key, list, row, remove = false) {
    const snap = {
      id: row.id,
      title: (row.title || plainSummary(row.message) || `动态 ${row.id}`).slice(0, 140),
      user: str(row.user).slice(0, 60),
      time: Math.floor(Date.now() / 1000)
    };
    const next = list.filter((x) => x.id !== row.id);
    if (!remove) next.unshift(snap);
    const trimmed = next.slice(0, 80);
    storage.setItem(key, JSON.stringify(trimmed));
    return trimmed;
  }

  // --- API & Bridge Layer ---
  function isLoggedIn() { return Boolean(authState.activeUid); }
  function activeAccount() {
    return authState.accounts.find((a) => a.uid === authState.activeUid) || null;
  }

  // 导入的设备码（已废弃此兜底途径）
  function importedDeviceCode() {
    return '';
  }

  // 全程使用的设备码：优先用导入的官方码，否则用本地持久化的随机码
  function currentDeviceCode() {
    return importedDeviceCode() || CoolapkAuth.getDeviceCode(storage);
  }

  async function api(path, opts = {}) {
    if (!globalThis.CoolapkAuth || !globalThis.CoolapkBridge || !CoolapkBridge.hasHost()) {
      throw new Error('请在 cooapk_web 桌面客户端中打开此页面以访问酷安接口。');
    }
    // 全程用同一个持久化设备码：登录授权与后续 API 身份一致，避免被风控换设备拦截
    const deviceCode = currentDeviceCode();
    const headers = CoolapkAuth.getHeaders(deviceCode);
    const resp = await CoolapkBridge.request(opts.method || 'GET', path, {
      headers,
      form: opts.form || null,
      guest: !!opts.guest
    });
    let body = null;
    try { body = JSON.parse(resp.body); } catch { /* handled below */ }
    const msg = str(body?.message || body?.error || resp.error);
    if (!resp.ok || Number(resp.status) !== 200) {
      throw new Error(msg || `网络请求失败（HTTP ${resp.status || 0}）`);
    }
    if (!body) throw new Error('接口未返回有效 JSON。');
    if (body.status != null && ![0, 200].includes(Number(body.status))) {
      throw new Error(msg || `接口返回状态 ${body.status}`);
    }
    if (body.code != null && Number(body.code) !== 200) {
      throw new Error(msg || `接口错误（code ${body.code}）`);
    }
    return body;
  }

  // --- Navigation Helpers ---
  const enc = encodeURIComponent;
  const go = (hash) => { if (location.hash === hash) renderRoute(); else location.hash = hash; };

  // 从酷安 /page?url=xxx 或 #/page?url=xxx 路由中提取内层 dataList url
  function extractPageUrl(s) {
    const m = /(?:^|[?&])url=([^&#]+)/.exec(s || '');
    if (!m) return '';
    try { return decodeURIComponent(m[1]); } catch { return m[1]; }
  }

  // 酷安站内路由统一解析器：把官方 App 内部路由转成应用内导航
  function openCoolapkLink(raw, forceExternal = false) {
    const s = str(raw).trim();
    if (!s) return;

    // 官方 App hash 路由 #/xxx
    if (!forceExternal && s.startsWith('#/')) {
      const route = s.slice(1);
      // /page?url=XXX&selectedTab=N 保留完整参数，供列表页自动选中分类
      if (route.startsWith('/page?')) return go(`#list/${enc(route)}`);
      const inner = extractPageUrl(route);
      return go(`#list/${enc(inner || route)}`);
    }

    // 站内相对路径 /xxx
    if (!forceExternal && s.startsWith('/')) {
      let m;
      if (/^\/page\?/.test(s)) return go(`#list/${enc(s)}`);
      const inner = extractPageUrl(s);
      if (inner) return go(`#list/${enc(inner)}`);
      if ((m = /^\/(?:t|topic)\/([^/?#]+)/.exec(s))) return go(`#topic/${enc(decodeURIComponent(m[1]))}`);
      if ((m = /^\/feed\/(\d{1,24})/.exec(s))) return go(`#detail/${m[1]}`);
      if ((m = /^\/apk\/([^/?#]+)/.exec(s))) return go(`#apk/${enc(decodeURIComponent(m[1]))}`);
      if ((m = /^\/u\/(\d{1,24})/.exec(s))) return go(`#user/${m[1]}`);
      if ((m = /^\/product\/(\d{1,24})/.exec(s))) return go(`#product/${m[1]}`);
      return go(`#list/${enc(s)}`);
    }

    const href = https(s);
    if (!href) return;
    if (!forceExternal) {
      try {
        const u = new URL(href);
        if (!u.port && (u.hostname === 'coolapk.com' || u.hostname.endsWith('.coolapk.com'))) {
          // 酷安跳转中转页 /link?url=真实外链 → 交系统浏览器
          if (u.pathname === '/link' || u.pathname === '/link/') {
            const target = u.searchParams.get('url');
            if (target) { CoolapkBridge?.openExternal(target); return; }
          }
          let m;
          if ((m = /^\/feed\/(\d{1,24})/.exec(u.pathname))) return go(`#detail/${m[1]}`);
          if ((m = /^\/(?:t|topic)\/([^/?#]+)/.exec(u.pathname))) return go(`#topic/${enc(decodeURIComponent(m[1]))}`);
          if ((m = /^\/apk\/([^/?#]+)/.exec(u.pathname))) return go(`#apk/${enc(decodeURIComponent(m[1]))}`);
          if ((m = /^\/u\/(\d{1,24})/.exec(u.pathname))) return go(`#user/${m[1]}`);
          if ((m = /^\/product\/(\d{1,24})/.exec(u.pathname))) return go(`#product/${m[1]}`);
          const route = u.pathname + u.search;
          const inner = extractPageUrl(route);
          return go(`#list/${enc(inner || route)}`);
        }
      } catch { /* fallback to browser */ }
    }
    CoolapkBridge?.openExternal(href);
  }

  // --- Lightbox ---
  function openLightbox(urls, idx) {
    lbImages = urls;
    lbIndex = Math.max(0, Math.min(idx, urls.length - 1));
    updateLightbox();
    $('lightbox').showModal();
  }
  function updateLightbox() {
    if (!lbImages.length) return;
    $('lb-img').src = lbImages[lbIndex];
    $('lb-counter').textContent = `${lbIndex + 1} / ${lbImages.length}`;
    $('lb-prev').disabled = lbIndex <= 0;
    $('lb-next').disabled = lbIndex >= lbImages.length - 1;
  }

  // --- Account & Auth UI ---
  function renderAccountUI() {
    const acc = activeAccount();
    const av = $('account-avatar');
    const nm = $('account-name');
    av.replaceChildren();
    if (acc) {
      if (acc.avatar) av.append(mkImg(acc.avatar, '', ''));
      else av.textContent = (acc.username || '酷').slice(0, 1);
      nm.textContent = acc.username || `UID ${acc.uid}`;
    } else {
      av.textContent = '游';
      nm.textContent = '登录';
    }
  }

  async function syncAuthState() {
    if (!CoolapkBridge?.hasHost()) return;
    const res = await CoolapkBridge.call('authStatus');
    if (res.ok) {
      try { authState = JSON.parse(res.body); } catch { /* ignore */ }
      renderAccountUI();
      if (isLoggedIn()) {
        api(paths.notifyCount()).then((r) => {
          const d = r?.data || {};
          const total = Number(d.badge || d.cloudInstall || 0) + Number(d.atme || 0) + Number(d.atcommentme || 0) + Number(d.message || 0);
          $('notify-dot').hidden = total <= 0;
        }).catch(() => {});
      } else {
        $('notify-dot').hidden = true;
      }
    }
  }

  function renderSavedAccountsModal() {
    const box = $('saved-accounts');
    box.replaceChildren();
    if (!authState.accounts.length) {
      box.append(el('p', '当前为游客模式。公开浏览无需登录；发帖、评论、点赞、私信、同步收藏需要登录。', 'hint'));
      return;
    }
    for (const acc of authState.accounts) {
      const isActive = acc.uid === authState.activeUid;
      const row = el('div', null, `account-row${isActive ? ' active' : ''}`);
      const info = el('div');
      info.append(el('strong', acc.username || `用户 ${acc.uid}`), el('div', `UID: ${acc.uid}${isActive ? ' · 当前使用' : ''}`, 'hint'));
      const btns = el('div', null, 'topbar-right');
      if (!isActive) {
        btns.append(mkBtn('切换', async () => {
          const r = await CoolapkBridge.call('authSwitchAccount', { uid: acc.uid });
          if (r.ok) { authState = JSON.parse(r.body); renderAccountUI(); renderSavedAccountsModal(); toast(`已切换到 ${acc.username || acc.uid}`); renderRoute(); }
        }, 'secondary-btn'));
      } else {
        btns.append(mkBtn('切游客', async () => {
          const r = await CoolapkBridge.call('authLogout');
          if (r.ok) { authState = JSON.parse(r.body); renderAccountUI(); renderSavedAccountsModal(); toast('已切换为游客模式'); renderRoute(); }
        }, 'secondary-btn'));
      }
      btns.append(mkBtn('移除', async () => {
        const r = await CoolapkBridge.call('authRemoveAccount', { uid: acc.uid });
        if (r.ok) { authState = JSON.parse(r.body); renderAccountUI(); renderSavedAccountsModal(); toast('已移除账号'); }
      }, 'danger-btn'));
      row.append(info, btns);
      box.append(row);
    }
  }

  function openLoginModal() {
    $('login-status').textContent = '';
    renderSavedAccountsModal();
    $('login-modal').showModal();
  }

  // --- Card Renderers ---
  // 行内回复表单：文本输入 + 表情面板 + 提交
  function buildInlineReplyForm({ placeholder = '写下你的回复…', target = '', submitText = '发送', onSubmit }) {
    const form = el('form', null, 'reply-form');
    const input = el('textarea');
    input.rows = 2;
    input.maxLength = 500;
    input.placeholder = placeholder;
    input.value = target;

    const toolbar = el('div', null, 'reply-toolbar');
    const emojiToggle = mkBtn('😀 表情', null, 'text-btn');
    const emojiPanel = el('div', null, 'emoji-panel');
    emojiPanel.hidden = true;

    const emojiNames = Object.keys(EMOJI_MAP);
    for (const name of emojiNames) {
      const url = getEmojiUrl(name);
      if (!url) continue;
      const btn = mkBtn('', () => {
        const marker = `[${name}]`;
        const cur = input.value;
        const selected = cur.slice(input.selectionStart, input.selectionEnd);
        input.value = cur.slice(0, input.selectionStart) + marker + cur.slice(input.selectionEnd || input.selectionStart);
        input.focus();
        input.selectionStart = input.selectionEnd = (input.selectionStart || 0) + marker.length;
        void selected;
      }, 'emoji-btn');
      btn.type = 'button';
      const img = mkImg(url, name, '');
      img.loading = 'lazy';
      btn.append(img);
      btn.title = name;
      btn.setAttribute('aria-label', `插入表情 ${name}`);
      emojiPanel.append(btn);
    }

    emojiToggle.addEventListener('click', () => {
      emojiPanel.hidden = !emojiPanel.hidden;
      if (!emojiPanel.hidden) emojiPanel.scrollIntoView({ block: 'nearest' });
    });

    const submit = el('button', submitText, 'primary-btn');
    submit.type = 'submit';
    const status = el('span', '', 'status-line');

    toolbar.append(emojiToggle, status);
    form.append(input, toolbar, emojiPanel, submit);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) { input.focus(); return; }
      if (!isLoggedIn()) { openLoginModal(); return; }
      submit.disabled = true;
      status.textContent = '发送中…';
      try {
        const done = await onSubmit(text);
        if (done) { form.reset(); input.value = target; status.textContent = ''; emojiPanel.hidden = true; }
        else status.textContent = '';
      } catch (err) {
        status.textContent = `发送失败：${err.message}`;
      } finally {
        submit.disabled = false;
      }
    });
    return form;
  }

  function renderPhotoGrid(pics) {
    const count = Math.min(3, pics.length);
    const grid = el('div', null, `photos count-${count}`);
    // 九宫格/双图用 CDN 缩略图（w=320 webp），点击灯箱仍加载原图
    const thumbW = count === 1 ? 720 : 320;
    pics.slice(0, 9).forEach((url, i) => {
      const b = el('button', null, 'photo-btn');
      b.type = 'button';
      b.setAttribute('aria-label', `预览第 ${i + 1} 张图片`);
      b.append(mkImg(thumbUrl(url, thumbW), '', ''));
      if (i === 8 && pics.length > 9) {
        b.append(el('span', `+${pics.length - 9}`, 'more-img-mask'));
      }
      b.addEventListener('click', (e) => { e.stopPropagation(); openLightbox(pics, i); });
      grid.append(b);
    });
    return grid;
  }

  function renderFeedCard(row, opts = {}) {
    const { detail = false, comment = false, nested = false } = opts;
    const parentFeedId = str(opts.feedId || row.fid);
    if (row.kind === 'apk') return renderApkCard(row);
    if (row.kind === 'topic') return renderTopicCard(row);
    if (row.kind === 'product') return renderProductCard(row);
    if (row.kind === 'user') return renderUserCard(row);
    if (row.kind === 'card_item') return renderCardItem(row);

    const navigable = Boolean(row.id && row.isFeed && !comment);
    const card = el('article', null, `card post${navigable && !detail && !nested ? ' clickable' : ''}${nested ? ' nested' : ''}`);

    if (row.user) {
      const head = el('header', null, 'author');
      const avNode = row.avatar ? mkImg(row.avatar, '', 'avatar', true) : el('span', row.user.slice(0, 1), 'avatar');
      if (row.uid) {
        const avLink = mkLink('', `#user/${row.uid}`);
        avLink.append(avNode);
        head.append(avLink);
      } else {
        head.append(avNode);
      }
      const info = el('div', null, 'author-info');
      const nameRow = el('div', null, 'author-name');
      nameRow.append(row.uid ? mkLink(row.user, `#user/${row.uid}`, 'author-link') : el('strong', row.user, 'author-link'));
      if (row.rusername && comment) nameRow.append(el('span', `回复 @${row.rusername}`, 'hint'));
      if (row.level) nameRow.append(el('span', `Lv.${row.level}`, 'badge'));
      if (row.verify) nameRow.append(el('span', row.verify, 'badge verify-badge'));
      if (row.top) nameRow.append(el('span', 'TOP', 'badge top-badge'));

      const meta = el('div', null, 'author-meta');
      const rt = relativeTime(row.time);
      if (rt) meta.append(el('span', rt));
      if (row.device) meta.append(el('span', row.device, 'device-tag'));
      info.append(nameRow, meta);
      head.append(info);
      card.append(head);
    }

    if (row.title && row.title !== `${row.user}的动态`) {
      const h = el(nested || comment ? 'h3' : 'h2', null, 'post-title');
      h.append(navigable && !detail ? mkLink(row.title, `#detail/${row.id}`) : el('span', row.title));
      card.append(h);
    }

    if (row.message) {
      const m = el('div', null, `message${detail || comment ? '' : ' excerpt'}`);
      m.append(sanitize(row.message, openCoolapkLink));
      card.append(m);
    }

    if (row.pics && row.pics.length) card.append(renderPhotoGrid(row.pics));
    if (row.forward && !nested) card.append(renderFeedCard(row.forward, { nested: true }));

    if (!comment && (row.target || (row.relations && row.relations.length))) {
      const rel = el('div', null, 'rel-row');
      const seenRel = new Set();
      const addChip = (title, logo, url) => {
        if (!title || seenRel.has(title)) return;
        seenRel.add(title);
        const chip = mkLink('', `#topic/${enc(title)}`, 'chip');
        if (logo) chip.append(mkImg(logo, '', ''));
        chip.append(el('span', title));
        if (url && url.startsWith('/product/')) chip.href = `#product/${url.replace('/product/', '').split(/[/?]/)[0]}`;
        else if (url && url.startsWith('/apk/')) chip.href = `#apk/${enc(url.replace('/apk/', '').split(/[/?]/)[0])}`;
        rel.append(chip);
      };
      if (row.target) addChip(row.target, '', '');
      for (const r of row.relations || []) addChip(r.title, r.logo, r.url);
      if (rel.children.length) card.append(rel);
    }

    // Embedded sub-replies in comments
    if (comment && row.replyRows && row.replyRows.length) {
      const subBox = el('div', null, 'sub-replies');
      const linesBox = el('div', null, 'sub-lines');
      subBox.append(linesBox);

      const renderSubLines = (items) => {
        linesBox.replaceChildren();
        for (const sub of items) {
          const line = el('div');
          line.append(el('strong', `${sub.user}${sub.rusername ? ` 回复 ${sub.rusername}` : ''}：`));
          line.append(sanitize(sub.message, openCoolapkLink));
          linesBox.append(line);
        }
      };

      // 默认先展示内嵌的前几条
      renderSubLines(row.replyRows);

      if (row.replyRowsMore > 0 && row.id) {
        let expanded = false;
        let subPage = 1;
        let fetchedSubs = [];
        let canLoadMore = true;

        const actionBtnBox = el('div', null, 'rel-row');
        actionBtnBox.style.marginTop = '6px';
        const moreSub = mkBtn(`展开更多 ${row.replyRowsMore} 条回复 ›`, null, 'text-btn');
        const collapseBtn = mkBtn('收起 ⌃', null, 'text-btn');
        collapseBtn.hidden = true;
        actionBtnBox.append(moreSub, collapseBtn);
        subBox.append(actionBtnBox);

        const loadSubReplies = async () => {
          moreSub.disabled = true;
          moreSub.textContent = '加载中…';
          try {
            let effectiveFid = parentFeedId;
            if (!effectiveFid) {
              const d = await api(paths.replyDetail(row.id));
              effectiveFid = str(d?.data?.fid);
            }
            if (!effectiveFid) throw new Error('未找到所属动态');
            const res = await api(paths.subReplies(effectiveFid, row.id, { page: subPage }));
            const rawArr = Array.isArray(res.data) ? res.data : [];
            const newItems = entities(rawArr).filter((x) => x.id && x.id !== row.id);
            if (subPage === 1) {
              fetchedSubs = newItems.length ? newItems : [...row.replyRows];
            } else {
              const seen = new Set(fetchedSubs.map((x) => x.id));
              for (const it of newItems) {
                if (!seen.has(it.id)) {
                  seen.add(it.id);
                  fetchedSubs.push(it);
                }
              }
            }
            renderSubLines(fetchedSubs);
            expanded = true;
            collapseBtn.hidden = false;
            canLoadMore = newItems.length >= 18;
            if (canLoadMore) {
              moreSub.disabled = false;
              moreSub.textContent = '加载更多回复 ›';
            } else {
              moreSub.hidden = true;
            }
          } catch (err) {
            // 优雅后备：若 hotReplyList(rid) 未成功，尝试从 replyDetail(recent_reply_ids) 补全
            try {
              const detailRes = await api(paths.replyDetail(row.id));
              const idsRaw = str(detailRes?.data?.recent_reply_ids);
              const existingIds = new Set(row.replyRows.map((x) => x.id).filter(Boolean));
              const extraIds = idsRaw.split(',').map((s) => idOf(s.trim())).filter((x) => x && !existingIds.has(x)).slice(0, 8);
              const fetched = (await Promise.all(extraIds.map((cid) =>
                api(paths.replyDetail(cid)).then((r) => normalize(r?.data)).catch(() => null)
              ))).filter(Boolean);
              const merged = [...row.replyRows, ...fetched];
              renderSubLines(merged);
              moreSub.hidden = true;
              collapseBtn.hidden = false;
            } catch {
              moreSub.disabled = false;
              moreSub.textContent = `展开失败（${err.message}），点击重试`;
            }
          }
        };

        moreSub.addEventListener('click', () => {
          if (!expanded) {
            subPage = 1;
            loadSubReplies();
          } else {
            subPage++;
            loadSubReplies();
          }
        });

        collapseBtn.addEventListener('click', () => {
          expanded = false;
          renderSubLines(row.replyRows);
          collapseBtn.hidden = true;
          moreSub.hidden = false;
          moreSub.disabled = false;
          moreSub.textContent = `展开更多 ${row.replyRowsMore} 条回复 ›`;
        });
      }
      card.append(subBox);
    }

    // 评论卡：点击「回复」在下方展开行内回复框（支持表情）
    if (comment && row.id && row.fid) {
      let replyBox = null;
      const toggleReply = () => {
        if (replyBox && replyBox.isConnected) { replyBox.remove(); replyBox = null; return; }
        replyBox = buildInlineReplyForm({
          placeholder: `回复 @${row.user || '酷友'}：`,
          target: `@${row.user} `,
          submitText: '发送回复',
          onSubmit: async (text) => {
            if (!isLoggedIn()) { openLoginModal(); return false; }
            await api(paths.reply(row.fid, text, row.id));
            toast('回复已发布');
            return true;
          }
        });
        card.append(replyBox);
        replyBox.querySelector('input, textarea')?.focus();
      };
      const replyAction = mkBtn('↩ 回复', (e) => { e.stopPropagation(); toggleReply(); }, 'action-btn');
      const actionsRow = el('div', null, 'rel-row');
      actionsRow.style.marginTop = '8px';
      actionsRow.append(replyAction);
      card.append(actionsRow);
    }

    if (navigable && !nested) {
      const footer = el('footer', null, 'actions');

      // Like button
      let liked = row.liked;
      let likeCount = row.likes;
      const likeBtn = mkBtn('', async (e) => {
        e.stopPropagation();
        if (!isLoggedIn()) { toast('请先登录酷安账号以点赞'); openLoginModal(); return; }
        try {
          await api(liked ? paths.unlike(row.id) : paths.like(row.id));
          liked = !liked;
          likeCount = Math.max(0, likeCount + (liked ? 1 : -1));
          row.liked = liked; row.likes = likeCount;
          likeBtn.textContent = `${liked ? '♥' : '♡'} ${formatNum(likeCount)}`;
          likeBtn.classList.toggle('active', liked);
        } catch (err) { toast(`点赞失败：${err.message}`); }
      }, `action-btn${liked ? ' active' : ''}`);
      likeBtn.textContent = `${liked ? '♥' : '♡'} ${formatNum(likeCount)}`;

      // Comment button
      const replyNode = detail
        ? mkBtn(`💬 ${formatNum(row.replies)}`, () => {
            document.querySelector('#comment-form textarea')?.focus();
            document.querySelector('#comment-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 'action-btn')
        : mkLink(`💬 ${formatNum(row.replies)}`, `#detail/${row.id}`, 'action-btn');

      // Share count
      const shareNode = el('span', `↻ ${formatNum(row.shares)}`, 'action-btn');

      // Favorite button (local always works; syncs cloud when logged in)
      const favBtn = mkBtn('', async (e) => {
        e.stopPropagation();
        const saved = favorites.some((x) => x.id === row.id);
        favorites = saveLocal(KEYS.favorites, favorites, row, saved);
        if (isLoggedIn()) {
          api(saved ? paths.unfavorite() : paths.favorite(), {
            method: 'POST',
            form: saved ? { id: row.id, targetType: 'feed' } : { id: row.id }
          }).catch(() => {});
        }
        updateFav();
        toast(saved ? '已取消收藏' : '已收藏');
      }, 'action-btn');
      const updateFav = () => {
        const saved = favorites.some((x) => x.id === row.id);
        favBtn.textContent = `${saved ? '★' : '☆'} ${formatNum(row.favorites)}`;
        favBtn.classList.toggle('active', saved);
      };
      updateFav();

      footer.append(likeBtn, replyNode, shareNode, favBtn);
      if (row.views > 0) footer.append(el('span', `👁 ${formatNum(row.views)}`, 'action-btn'));
      card.append(footer);

      if (!detail) {
        card.addEventListener('click', (e) => {
          if (!e.target.closest('a, button') && !window.getSelection()?.toString()) go(`#detail/${row.id}`);
        });
      }
    } else if (navigable && nested) {
      card.append(mkLink('查看原动态 ›', `#detail/${row.id}`, 'text-btn'));
    }

    return card;
  }

  function renderApkCard(row) {
    const c = el('div', null, 'entity-card');
    c.append(row.logo ? mkImg(row.logo, '', 'entity-logo') : el('span', 'APP', 'entity-logo'));
    const b = el('div', null, 'entity-body');
    b.append(
      el('div', row.title, 'entity-title'),
      el('div', row.summary || row.pkg, 'entity-sub'),
      el('div', [row.score ? `★ ${row.score}` : '', row.version ? `v${row.version}` : '', row.size, row.downloads ? `${row.downloads}下载` : ''].filter(Boolean).join(' · '), 'entity-meta')
    );
    c.append(b);
    c.addEventListener('click', () => go(`#apk/${enc(row.pkg || row.id)}`));
    return c;
  }

  function renderTopicCard(row) {
    const c = el('div', null, 'entity-card');
    c.append(row.logo ? mkImg(row.logo, '', 'entity-logo') : el('span', '#', 'entity-logo'));
    const b = el('div', null, 'entity-body');
    b.append(
      el('div', `# ${row.title}`, 'entity-title'),
      el('div', row.summary || '点击查看话题动态', 'entity-sub'),
      el('div', [row.hotNum ? `${formatNum(row.hotNum)} 热度` : '', row.followNum ? `${formatNum(row.followNum)} 关注` : '', row.commentNum ? `${formatNum(row.commentNum)} 讨论` : ''].filter(Boolean).join(' · '), 'entity-meta')
    );
    c.append(b);
    c.addEventListener('click', () => go(`#topic/${enc(row.title)}`));
    return c;
  }

  function renderProductCard(row) {
    const c = el('div', null, 'entity-card');
    c.append(row.logo ? mkImg(row.logo, '', 'entity-logo') : el('span', '数码', 'entity-logo'));
    const b = el('div', null, 'entity-body');
    b.append(
      el('div', row.title, 'entity-title'),
      el('div', row.summary || '数码产品', 'entity-sub'),
      el('div', [row.score ? `评分 ${row.score}` : '', row.hotNum ? `${formatNum(row.hotNum)} 热度` : ''].filter(Boolean).join(' · '), 'entity-meta')
    );
    c.append(b);
    c.addEventListener('click', () => go(`#product/${enc(row.id)}`));
    return c;
  }

  function renderUserCard(row) {
    const c = el('div', null, 'entity-card');
    c.append(row.avatar ? mkImg(row.avatar, '', 'entity-logo') : el('span', row.user.slice(0, 1), 'entity-logo'));
    const b = el('div', null, 'entity-body');
    b.append(
      el('div', `${row.user}${row.level ? `  Lv.${row.level}` : ''}`, 'entity-title'),
      el('div', row.bio || '酷友', 'entity-sub'),
      el('div', `动态 ${formatNum(row.feeds)} · 关注 ${formatNum(row.follow)} · 粉丝 ${formatNum(row.fans)}`, 'entity-meta')
    );
    c.append(b);
    c.addEventListener('click', () => go(`#user/${row.uid}`));
    return c;
  }

  function renderCardItem(row) {
    const c = el('div', null, 'entry-item');
    const title = str(row.title).trim();
    const thumb = row.logo
      ? mkImg(thumbUrl(row.logo, 128), '', 'entry-thumb')
      : el('span', title.slice(0, 1) || '酷', 'entry-thumb entry-thumb-text');
    const info = el('div', null, 'entry-info');
    info.append(
      el('div', title || '更多内容', 'entry-title'),
      el('div', row.url ? '点击进入 ›' : '推荐内容', 'entry-hint')
    );
    c.append(thumb, info);
    if (row.url) {
      c.classList.add('clickable');
      c.addEventListener('click', () => openCoolapkLink(row.url));
    }
    return c;
  }

  // --- Infinite Paginator ---
  function mountFeedStream(container, fetchPage, stamp, opts = {}) {
    const {
      emptyText = '暂无内容',
      gridMode = false,
      autoLoad = true,
      filter = () => true,
      renderItem = (row) => { rememberFeed(row); return renderFeedCard(row); },
      onFirstRaw = null,
      onEmptyWithRaw = null
    } = opts;

    const listBox = el('div', null, gridMode ? 'entity-grid' : 'posts');
    const pager = el('div', null, 'pager');
    const state = el('div', '正在加载…', 'hint');
    const moreBtn = mkBtn('加载更多', () => load(), 'secondary-btn');
    moreBtn.hidden = true;
    pager.append(state, moreBtn);
    container.append(listBox, pager);

    let page = 1, firstItem = '', lastItem = '', loading = false, done = false, totalShown = 0;
    const seen = new Set();
    const MAX_DOM_NODES = 80; // 有界列表：DOM 中最多保留 80 条卡片，防止长浏览内存持续增长
    let seenOrder = [];

    function markSeen(key) {
      if (seen.has(key)) return false;
      seen.add(key);
      seenOrder.push(key);
      if (seenOrder.length > 600) {
        const old = seenOrder.shift();
        seen.delete(old);
      }
      return true;
    }

    function appendBounded(node) {
      listBox.append(node);
      while (listBox.children.length > MAX_DOM_NODES) {
        listBox.removeChild(listBox.firstElementChild);
      }
    }

    async function load() {
      if (loading || done || stamp !== routeVersion) return;
      loading = true;
      moreBtn.disabled = true;
      state.textContent = '正在加载…';
      try {
        const res = await fetchPage({ page, firstItem: page > 1 ? firstItem : '', lastItem: page > 1 ? lastItem : '' });
        if (stamp !== routeVersion) return;
        const rawArr = Array.isArray(res.data) ? res.data : Array.isArray(res.data?.data) ? res.data.data : [];
        if (page === 1 && onFirstRaw) onFirstRaw(rawArr);
        const rows = entities(rawArr).filter(filter);
        // 页面返回的是 Tab 容器（如二手分类）：解析 0 条但原始有数据 → 渲染 Tab 宫格
        if (page === 1 && onEmptyWithRaw && rows.length === 0 && rawArr.length > 0) {
          const tabs = extractTabCards(rawArr);
          if (tabs.length) {
            const grid = el('div', null, 'entry-tab-grid');
            for (const tab of tabs) {
              const item = el('div', null, 'entry-item clickable');
              item.append(el('span', tab.title, 'entry-title'));
              item.addEventListener('click', () => openCoolapkLink(tab.url));
              grid.append(item);
            }
            listBox.replaceChildren(grid);
            done = true;
            state.textContent = '';
            moreBtn.hidden = true;
            return;
          }
        }
        let added = 0;
        for (const row of rows) {
          const key = `${row.kind}:${row.id || row.title}`;
          if (seen.has(key)) continue;
          markSeen(key);
          appendBounded(renderItem(row));
          added++;
          totalShown++;
        }
        if (!firstItem) firstItem = str(res.firstItem) || idOf(rawArr[0]?.id || rows[0]?.id);
        lastItem = str(res.lastItem) || idOf(rawArr[rawArr.length - 1]?.id || rows[rows.length - 1]?.id) || lastItem;
        done = !rawArr.length || (page > 1 && added === 0);
        page++;
        state.textContent = done ? (totalShown ? '— 已加载全部内容 —' : emptyText) : '';
        moreBtn.hidden = done;
        moreBtn.textContent = '加载更多';
        if (!done && autoLoad && added > 0 && 'IntersectionObserver' in window) {
          observer?.disconnect();
          observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) load(); }, { rootMargin: '320px' });
          observer.observe(moreBtn);
        } else {
          observer?.disconnect();
        }
      } catch (err) {
        if (stamp !== routeVersion) return;
        observer?.disconnect();
        state.textContent = err.message || '加载失败';
        moreBtn.textContent = '重试';
        moreBtn.hidden = false;
      } finally {
        loading = false;
        moreBtn.disabled = false;
      }
    }
    load();
  }

  // --- Right Rail (本月热榜 + 热门话题) ---
  async function loadRankRail() {
    const box = $('ranking');
    box.replaceChildren(el('p', '加载中…', 'hint'));
    try {
      const res = await api(paths.monthTop({ page: 1 }), { guest: true });
      const rows = entities(res.data).filter((x) => x.isFeed && x.id).slice(0, 6);
      box.replaceChildren();
      rows.forEach((row, i) => {
        rememberFeed(row);
        const item = mkLink('', `#detail/${row.id}`, 'rank-item');
        const no = el('span', String(i + 1), `rank-no${i < 3 ? ` top${i + 1}` : ''}`);
        const body = el('div', null, 'rank-text');
        body.append(
          el('span', row.title || `${row.user}的动态`, 'rank-title'),
          el('span', `${formatNum(row.replies)} 评论 · ${formatNum(row.likes)} 点赞`, 'rank-stats')
        );
        item.append(no, body);
        box.append(item);
      });
      if (!rows.length) box.append(el('p', '暂无热榜数据', 'hint'));
    } catch (err) {
      box.replaceChildren(el('p', err.message, 'hint'));
    }
  }

  async function loadTopicRail(page = 1) {
    const box = $('trending');
    box.replaceChildren(el('p', '加载中…', 'hint'));
    try {
      const res = await api(paths.topics({ page }), { guest: true });
      const rows = entities(res.data).filter((x) => x.title).slice(0, 6);
      box.replaceChildren();
      rows.forEach((row, i) => {
        const item = mkLink('', `#topic/${enc(row.title)}`, 'rank-item');
        const no = el('span', String(i + 1), `rank-no${i < 3 ? ` top${i + 1}` : ''}`);
        const body = el('div', null, 'rank-text');
        body.append(
          el('span', row.title, 'rank-title'),
          el('span', row.hotNum ? `🔥 ${formatNum(row.hotNum)} 热度` : '热门话题', 'rank-stats')
        );
        item.append(no, body);
        box.append(item);
      });
      if (!rows.length) { topicRailPage = 1; box.append(el('p', '暂无话题', 'hint')); }
    } catch (err) {
      box.replaceChildren(el('p', err.message, 'hint'));
    }
  }

  // --- Pages ---
  function renderSubTabs(items, activeKey, buildHref) {
    subnavWrap.hidden = false;
    channelsNav.replaceChildren();
    for (const item of items) {
      const a = mkLink(item[1], buildHref(item[0]), 'tab-item');
      if (item[0] === activeKey) a.setAttribute('aria-current', 'page');
      channelsNav.append(a);
    }
  }

  function renderHomePage(sub, extra, stamp) {
    const activeKey = channels.some((c) => c[0] === sub) ? sub : 'hot';
    renderSubTabs(channels, activeKey, (k) => `#home/${k}`);

    if (activeKey === 'follow' && !isLoggedIn()) {
      const c = el('div', null, 'card state-card');
      c.append(el('p', '查看「关注」信息流需要登录酷安账号。'), mkBtn('立即登录', openLoginModal, 'primary-btn'));
      view.append(c);
      return;
    }

    if (activeKey === 'hot') {
      const boardKey = hotBoards.some((b) => b[0] === extra) ? extra : 'week';
      const boardBar = el('div', null, 'hot-boards');
      for (const [k, label, , color, icon] of hotBoards) {
        const b = mkLink('', `#home/hot/${k}`, `hot-board-btn${k === boardKey ? ' active' : ''}`);
        const ico = el('span', icon, 'hb-ico');
        ico.style.background = color;
        b.append(ico, el('span', label, 'hb-name'));
        boardBar.append(b);
      }
      view.append(boardBar);

      const capsuleWrap = el('div', null, 'capsule-bar');
      view.append(capsuleWrap);
      // Load capsules from V9_HOME_TAB_RANKING in background
      api(paths.dataList('V9_HOME_TAB_RANKING', { page: 1 }), { guest: true }).then((r) => {
        if (stamp !== routeVersion) return;
        const caps = extractHotCapsules(r.data);
        capsuleWrap.replaceChildren();
        for (const cap of caps) {
          const a = mkLink(cap.title, cap.url?.startsWith('/t/') ? `#topic/${enc(cap.title)}` : `#search/all/${enc(cap.title)}`, 'capsule');
          capsuleWrap.append(a);
        }
      }).catch(() => {});

      const boardDef = hotBoards.find((b) => b[0] === boardKey);
      mountFeedStream(view, (p) => api(paths.dataList(boardDef[2], p)), stamp);
      return;
    }

    const def = channels.find((c) => c[0] === activeKey);
    mountFeedStream(view, (p) => api(paths.channel(def, p)), stamp);
  }

  function renderDigitalPage(sub, stamp) {
    const k = digitalTabs.some((t) => t[0] === sub) ? sub : 'home';
    renderSubTabs(digitalTabs, k, (x) => `#digital/${x}`);
    const def = digitalTabs.find((t) => t[0] === k);
    mountFeedStream(view, (p) => api(paths.dataList(def[2], p)), stamp);
  }

  function renderDiscoverPage(sub, stamp) {
    const k = discoverTabs.some((t) => t[0] === sub) ? sub : 'digest';
    renderSubTabs(discoverTabs, k, (x) => `#discover/${x}`);
    const def = discoverTabs.find((t) => t[0] === k);
    mountFeedStream(view, (p) => api(paths.dataList(def[2], p)), stamp);
  }

  function renderMorePage(sub, stamp) {
    const k = moreTabs.some((t) => t[0] === sub) ? sub : 'appRank';
    renderSubTabs(moreTabs, k, (x) => `#more/${x}`);
    const def = moreTabs.find((t) => t[0] === k);
    const req = k === 'albums' ? (p) => api(paths.albums(p)) : (p) => api(paths.dataList(def[2], p));
    mountFeedStream(view, req, stamp, { gridMode: k !== 'albums' });
  }

  function renderTopicsPage(stamp) {
    subnavWrap.hidden = true;
    const h = el('div', null, 'detail-bar');
    h.append(el('h2', '话题广场'));
    view.append(h);
    mountFeedStream(view, (p) => api(paths.topics(p)), stamp, { gridMode: true });
  }

  async function renderTopicDetailPage(tag, stamp) {
    subnavWrap.hidden = true;
    const bar = el('div', null, 'detail-bar');
    bar.append(mkBtn('‹ 返回', () => window.history.back(), 'back-btn'), el('strong', `# ${tag}`));
    view.append(bar);
    const headCard = el('div', '正在加载话题信息…', 'card');
    view.append(headCard);
    api(paths.topicDetail(tag)).then((res) => {
      if (stamp !== routeVersion) return;
      const d = res.data || {};
      headCard.replaceChildren();
      const wrap = el('div', null, 'author');
      if (d.logo) wrap.append(mkImg(FeedUI.mediaUrl(d.logo), '', 'entity-logo'));
      const info = el('div', null, 'author-info');
      info.append(
        el('strong', `# ${d.title || tag}`),
        el('div', d.intro || d.description || '酷安话题讨论区', 'hint'),
        el('div', `${formatNum(d.hot_num)} 热度 · ${formatNum(d.follownum)} 关注 · ${formatNum(d.commentnum)} 讨论`, 'author-meta')
      );
      wrap.append(info);
      headCard.append(wrap);
    }).catch(() => { headCard.textContent = `# ${tag}`; });
    mountFeedStream(view, (p) => api(paths.topicFeeds(tag, p)), stamp);
  }

  function renderCoolpicPage(stamp) {
    subnavWrap.hidden = true;
    mountFeedStream(view, (p) => api(paths.coolpic(p)), stamp);
  }

  async function renderDetailPage(id, stamp) {
    subnavWrap.hidden = true;
    const bar = el('div', null, 'detail-bar');
    bar.append(
      mkBtn('‹ 返回', () => window.history.back(), 'back-btn'),
      mkBtn('酷安网页打开 ↗', () => openCoolapkLink(`https://www.coolapk.com/feed/${id}`, true), 'secondary-btn')
    );
    view.append(bar);

    const postBox = el('div', null, 'posts');
    view.append(postBox);
    const cached = memory.get(id);
    if (cached) {
      postBox.append(renderFeedCard(cached, { detail: true }));
      historyList = saveLocal(KEYS.history, historyList, cached);
    } else {
      postBox.append(el('div', '正在加载动态详情…', 'card state-card'));
    }

    // Fetch full detail (silently keeps cached preview if guest hits -419)
    api(paths.detail(id)).then((res) => {
      if (stamp !== routeVersion) return;
      const row = Array.isArray(res.data) ? entities(res.data).find((x) => x.isFeed) : normalize(res.data);
      if (row) {
        row.id = row.id || id;
        row.isFeed = true;
        rememberFeed(row);
        postBox.replaceChildren(renderFeedCard(row, { detail: true }));
        historyList = saveLocal(KEYS.history, historyList, row);
      }
    }).catch((err) => {
      if (stamp !== routeVersion) return;
      if (!cached) {
        const errCard = el('div', null, 'card state-card');
        errCard.append(
          el('p', `无法在游客模式下直接拉取该动态详情（${err.message}）。`),
          el('p', '提示：从信息流列表点击进入可查看完整预览，或登录账号后直接打开任意动态链接。', 'hint'),
          mkBtn('登录账号', openLoginModal, 'primary-btn')
        );
        postBox.replaceChildren(errCard);
      }
    });

    // Reply box
    const commentCard = el('section', null, 'card');
    commentCard.style.marginTop = '12px';
    const cHead = el('div', null, 'detail-bar');
    cHead.append(el('h3', '评论列表'));
    const tabBar = el('div', null, 'pill-tabs');
    // 酷安对 /v6/feed/replyList 有服务端风控：实测游客态、登录 Cookie、UID 派生设备码
    // 分别返回“评论接口异常 / 需要验证码”，只有 hotReplyList 稳定可用。
    // 因此统一使用热门评论，不再尝试会被拦截的完整排序，避免暴露报错。
    const tabDefs = [['hot', '热门评论']];
    let sortMode = 'hot';
    const commentStreamHost = el('div');

    const loadComments = () => {
      commentStreamHost.replaceChildren();
      const req = async (p) => api(paths.hotReplies(id, p));
      mountFeedStream(commentStreamHost, req, stamp, {
        autoLoad: false,
        emptyText: '还没有评论。',
        renderItem: (row) => renderFeedCard(row, { comment: true, feedId: id })
      });
    };

    for (const [m, label] of tabDefs) {
      const b = mkBtn(label, () => {
        sortMode = m;
        tabBar.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
        loadComments();
      }, `pill-tab${m === sortMode ? ' active' : ''}`);
      tabBar.append(b);
    }
    cHead.append(tabBar);
    commentCard.append(cHead);

    // 如实说明接口限制（避免用户以为是 bug 或反复刷新）
    const note = el('p', '酷安服务端限制了第三方客户端读取完整评论列表，此处展示热门评论；楼中楼可展开查看。', 'hint');
    note.style.cssText = 'margin:0 0 8px;font-size:12px;';
    commentCard.append(note);

    // Reply form (with emoji panel)
    const replyForm = buildInlineReplyForm({
      placeholder: isLoggedIn() ? '写下你的评论…' : '登录后发表评论',
      submitText: '发送评论',
      onSubmit: async (text) => {
        if (!isLoggedIn()) { openLoginModal(); return false; }
        await api(paths.reply(id, text));
        toast('评论已发布');
        loadComments();
        return true;
      }
    });
    replyForm.id = 'comment-form';
    commentCard.append(replyForm, commentStreamHost);
    view.append(commentCard);
    loadComments();
  }

  async function renderApkDetailPage(pkg, stamp) {
    subnavWrap.hidden = true;
    const bar = el('div', null, 'detail-bar');
    bar.append(mkBtn('‹ 返回', () => window.history.back(), 'back-btn'), el('strong', '应用详情'));
    view.append(bar);
    const infoCard = el('div', '正在加载应用信息…', 'card');
    view.append(infoCard);
    api(paths.apkDetail(pkg)).then((res) => {
      if (stamp !== routeVersion) return;
      const d = res.data || {};
      infoCard.replaceChildren();
      const head = el('div', null, 'author');
      if (d.logo) head.append(mkImg(FeedUI.mediaUrl(d.logo), '', 'entity-logo'));
      const b = el('div', null, 'author-info');
      b.append(
        el('strong', `${d.title || pkg} ${d.apkversionname ? `v${d.apkversionname}` : ''}`),
        el('div', `${d.apkname || pkg} · 评分 ★ ${d.score || '-'} · ${d.apksize || ''} · ${d.downnum || ''} 下载`, 'author-meta')
      );
      head.append(b, mkBtn('官网打开 ↗', () => openCoolapkLink(`https://www.coolapk.com/apk/${pkg}`, true), 'secondary-btn'));
      infoCard.append(head);
      if (d.introduce || d.description) {
        const desc = el('div', null, 'message');
        desc.style.marginTop = '10px';
        desc.append(sanitize(d.introduce || d.description, openCoolapkLink));
        infoCard.append(desc);
      }
    }).catch((err) => { infoCard.textContent = `加载应用详情失败：${err.message}`; });
    mountFeedStream(view, (p) => api(paths.apkFeeds(pkg, p)), stamp);
  }

  async function renderProductDetailPage(id, stamp) {
    subnavWrap.hidden = true;
    const bar = el('div', null, 'detail-bar');
    bar.append(mkBtn('‹ 返回', () => window.history.back(), 'back-btn'), el('strong', '数码产品'));
    view.append(bar);
    const infoCard = el('div', '正在加载产品信息…', 'card');
    view.append(infoCard);
    api(paths.productDetail(id)).then((res) => {
      if (stamp !== routeVersion) return;
      const d = res.data || {};
      infoCard.replaceChildren();
      const head = el('div', null, 'author');
      if (d.logo || d.cover) head.append(mkImg(FeedUI.mediaUrl(d.logo || d.cover), '', 'entity-logo'));
      const b = el('div', null, 'author-info');
      b.append(
        el('strong', d.title || `产品 ${id}`),
        el('div', `评分 ${d.star_average_score || '-'} · ${formatNum(d.hot_num)} 热度 · ${formatNum(d.feed_num)} 讨论`, 'author-meta'),
        el('div', d.description || '', 'hint')
      );
      head.append(b);
      infoCard.append(head);
    }).catch((err) => { infoCard.textContent = `加载失败：${err.message}`; });
    mountFeedStream(view, (p) => api(paths.productFeeds(id, p)), stamp);
  }

  async function renderUserPage(uid, stamp) {
    subnavWrap.hidden = true;
    const bar = el('div', null, 'detail-bar');
    bar.append(mkBtn('‹ 返回', () => window.history.back(), 'back-btn'), el('strong', '用户主页'));
    view.append(bar);
    const headCard = el('div', `用户 UID ${uid}`, 'card');
    view.append(headCard);
    if (isLoggedIn()) {
      api(paths.userSpace(uid)).then((res) => {
        if (stamp !== routeVersion) return;
        const d = res.data || {};
        headCard.replaceChildren();
        const wrap = el('div', null, 'author');
        if (d.userAvatar) wrap.append(mkImg(FeedUI.mediaUrl(d.userAvatar), '', 'avatar'));
        const info = el('div', null, 'author-info');
        info.append(
          el('strong', `${d.username || uid} ${d.level ? `Lv.${d.level}` : ''}`),
          el('div', d.bio || d.verify_title || '', 'hint'),
          el('div', `动态 ${formatNum(d.feed)} · 关注 ${formatNum(d.follow)} · 粉丝 ${formatNum(d.fans)}`, 'author-meta')
        );
        let following = Boolean(d.isFollow);
        const fBtn = mkBtn(following ? '已关注' : '+ 关注', async () => {
          try {
            await api(following ? paths.unfollowUser(uid) : paths.followUser(uid));
            following = !following;
            fBtn.textContent = following ? '已关注' : '+ 关注';
            toast(following ? '已关注' : '已取消关注');
          } catch (err) { toast(err.message); }
        }, following ? 'secondary-btn' : 'primary-btn');
        wrap.append(info, fBtn);
        headCard.append(wrap);
      }).catch(() => {});
    }
    mountFeedStream(view, (p) => api(paths.userFeeds(uid, p)), stamp);
  }

  function renderSearchPage(type, q, stamp) {
    subnavWrap.hidden = true;
    const searchTypes = [['all', '全部'], ['feed', '动态'], ['apk', '应用'], ['game', '游戏'], ['topic', '话题'], ['user', '用户'], ['product', '数码']];
    const activeType = searchTypes.some((t) => t[0] === type) ? type : 'all';
    $('global-search-input').value = q;

    const tabs = el('div', null, 'pill-tabs');
    for (const [k, label] of searchTypes) {
      tabs.append(mkLink(label, `#search/${k}/${enc(q)}`, `pill-tab${k === activeType ? ' active' : ''}`));
    }
    view.append(tabs);

    if (!q) {
      view.append(el('div', '在顶部搜索框输入关键词（快捷键 Ctrl+K）以搜索动态、应用、话题、用户或数码产品。', 'card state-card'));
      return;
    }
    const isGrid = ['apk', 'game', 'topic', 'user', 'product'].includes(activeType);
    mountFeedStream(view, (p) => api(paths.search(q, activeType, p)), stamp, { gridMode: isGrid, emptyText: `未找到与「${q}」相关的结果。` });
  }

  function renderLocalListPage(kind) {
    subnavWrap.hidden = true;
    const isFav = kind === 'favorites';
    const bar = el('div', null, 'detail-bar');
    bar.append(el('h2', isFav ? '我的收藏' : '浏览历史'));
    if (!isFav && historyList.length) {
      bar.append(mkBtn('清空历史', () => {
        historyList = []; storage.setItem(KEYS.history, '[]'); renderRoute(); toast('已清空浏览历史');
      }, 'danger-btn'));
    }
    view.append(bar);

    if (isFav && isLoggedIn()) {
      const cloudBox = el('div', null, 'card');
      cloudBox.style.marginBottom = '12px';
      cloudBox.append(el('h3', '云端收藏单'));
      const cList = el('div', '加载云端收藏单…', 'hint');
      cloudBox.append(cList);
      view.append(cloudBox);
      api(paths.collections({ page: 1 })).then((res) => {
        const items = Array.isArray(res.data) ? res.data : [];
        cList.replaceChildren();
        if (!items.length) { cList.textContent = '暂无云端收藏单。'; return; }
        const grid = el('div', null, 'entity-grid');
        for (const col of items) {
          const card = el('div', null, 'entity-card');
          const b = el('div', null, 'entity-body');
          b.append(el('div', col.title || '默认收藏单', 'entity-title'), el('div', `${col.item_num || 0} 条内容`, 'entity-meta'));
          card.append(b);
          card.addEventListener('click', () => go(`#collection/${col.id}/${enc(col.title || '收藏单')}`));
          grid.append(card);
        }
        cList.append(grid);
      }).catch((err) => { cList.textContent = `云端收藏单加载失败：${err.message}`; });
    }

    const rows = isFav ? favorites : historyList;
    const card = el('div', null, 'card');
    card.append(el('h3', isFav ? '本地收藏（离线可用）' : '最近浏览'));
    if (!rows.length) {
      card.append(el('p', isFav ? '还没有收藏任何动态。' : '还没有浏览历史。', 'hint'));
    } else {
      for (const item of rows) {
        const row = el('div', null, 'setting-row');
        const info = el('div');
        info.append(mkLink(item.title, `#detail/${item.id}`, 'author-link'), el('div', `${item.user || '酷友'} · ${relativeTime(item.time)}`, 'hint'));
        const rm = mkBtn(isFav ? '取消收藏' : '删除', () => {
          if (isFav) { favorites = favorites.filter((x) => x.id !== item.id); storage.setItem(KEYS.favorites, JSON.stringify(favorites)); }
          else { historyList = historyList.filter((x) => x.id !== item.id); storage.setItem(KEYS.history, JSON.stringify(historyList)); }
          renderRoute();
        }, 'secondary-btn');
        row.append(info, rm);
        card.append(row);
      }
    }
    view.append(card);
  }

  function renderCollectionDetail(id, title, stamp) {
    subnavWrap.hidden = true;
    const bar = el('div', null, 'detail-bar');
    bar.append(mkBtn('‹ 返回收藏', () => go('#favorites'), 'back-btn'), el('strong', title || '收藏单'));
    view.append(bar);
    mountFeedStream(view, (p) => api(paths.collectionItems(id, p)), stamp);
  }

  function renderFollowingPage(stamp) {
    subnavWrap.hidden = true;
    if (!isLoggedIn()) {
      const c = el('div', null, 'card state-card');
      c.append(el('p', '登录后可查看我关注的酷友列表与实时关注动态。'), mkBtn('立即登录', openLoginModal, 'primary-btn'));
      view.append(c);
      return;
    }
    const bar = el('div', null, 'detail-bar');
    bar.append(el('h2', '我关注的'));
    view.append(bar);
    mountFeedStream(view, (p) => api(paths.followList(authState.activeUid, p)), stamp, { gridMode: true });
  }

  async function renderMessagesPage(stamp) {
    subnavWrap.hidden = true;
    if (!isLoggedIn()) {
      const c = el('div', null, 'card state-card');
      c.append(el('p', '登录后可查看和发送酷安私信。'), mkBtn('立即登录', openLoginModal, 'primary-btn'));
      view.append(c);
      return;
    }
    const layout = el('div', null, 'chat-layout');
    const left = el('div', '加载会话列表…', 'card chat-list');
    const right = el('div', null, 'card chat-pane');
    const msgsBox = el('div', '请选择左侧会话', 'chat-messages');
    const form = el('form', null, 'reply-box');
    const input = el('input');
    input.placeholder = '输入私信内容…';
    const sendBtn = el('button', '发送', 'primary-btn');
    sendBtn.type = 'submit';
    form.append(input, sendBtn);
    form.hidden = true;
    right.append(msgsBox, form);
    layout.append(left, right);
    view.append(layout);

    let currentPeerUid = '';
    let currentUkey = '';

    async function openChat(ukey, peerUid, peerName) {
      currentUkey = ukey;
      currentPeerUid = peerUid;
      form.hidden = false;
      msgsBox.replaceChildren(el('p', `正在加载与 ${peerName} 的聊天记录…`, 'hint'));
      try {
        const res = await api(paths.chat(ukey, { page: 1 }));
        if (stamp !== routeVersion) return;
        const rows = (Array.isArray(res.data) ? res.data : []).slice().reverse();
        msgsBox.replaceChildren();
        for (const m of rows) {
          const isMe = str(m.fromuid) === authState.activeUid;
          const b = el('div', null, `bubble${isMe ? ' me' : ''}`);
          b.append(sanitize(m.message || '', openCoolapkLink));
          msgsBox.append(b);
        }
        msgsBox.scrollTop = msgsBox.scrollHeight;
      } catch (err) { msgsBox.textContent = err.message; }
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || !currentPeerUid) return;
      sendBtn.disabled = true;
      try {
        await api(paths.sendMessage(currentPeerUid, text));
        input.value = '';
        await openChat(currentUkey, currentPeerUid, '');
      } catch (err) { toast(`发送失败：${err.message}`); }
      finally { sendBtn.disabled = false; }
    });

    try {
      const res = await api(paths.messages({ page: 1 }));
      if (stamp !== routeVersion) return;
      const chats = Array.isArray(res.data) ? res.data : [];
      left.replaceChildren();
      if (!chats.length) { left.textContent = '暂无私信会话。'; return; }
      for (const ch of chats) {
        const peerName = ch.messageUserInfo?.username || ch.username || '酷友';
        const peerUid = idOf(ch.messageUserInfo?.uid || ch.fromuid);
        const item = el('div', null, 'account-row');
        item.style.cursor = 'pointer';
        const info = el('div');
        info.append(el('strong', peerName), el('div', plainSummary(ch.message || ''), 'hint'));
        item.append(info);
        item.addEventListener('click', () => openChat(ch.ukey, peerUid, peerName));
        left.append(item);
      }
    } catch (err) { left.textContent = err.message; }
  }

  async function renderNotificationsPage() {
    subnavWrap.hidden = true;
    const card = el('div', null, 'card');
    card.append(el('h2', '通知中心'));
    if (!isLoggedIn()) {
      card.append(el('p', '登录后可查看未读通知计数。', 'hint'), mkBtn('立即登录', openLoginModal, 'primary-btn'));
      view.append(card);
      return;
    }
    const status = el('p', '正在获取未读统计…', 'hint');
    card.append(status);
    view.append(card);
    try {
      const res = await api(paths.notifyCount());
      const d = res.data || {};
      status.textContent = `未读总数：${d.badge || 0}（@我：${d.atme || 0} · 评论回复：${d.atcommentme || 0} · 私信：${d.message || 0} · 点赞：${d.feedlike || 0}）`;
    } catch (err) { status.textContent = err.message; }
  }

  function renderMePage(stamp) {
    if (!isLoggedIn()) {
      subnavWrap.hidden = true;
      const c = el('div', null, 'card state-card');
      c.append(el('p', '尚未登录酷安账号。登录后可查看个人主页、动态、云端收藏与私信。'), mkBtn('立即登录 / 切换账号', openLoginModal, 'primary-btn'));
      view.append(c);
      return;
    }
    renderUserPage(authState.activeUid, stamp);
  }

  async function renderSettingsPage(stamp) {
    subnavWrap.hidden = true;
    const wrap = el('div', null, 'settings-grid');

    // Appearance
    const pref = el('section', null, 'card');
    pref.append(el('h2', '外观与布局'));

    const rowTheme = el('div', null, 'setting-row');
    rowTheme.append(el('div', '深浅色主题'), mkBtn(document.documentElement.dataset.theme === 'dark' ? '切换浅色 ☀' : '切换深色 🌙', () => { toggleTheme(); renderSettingsPage(stamp); }, 'secondary-btn'));

    const rowWide = el('div', null, 'setting-row');
    rowWide.append(el('div', '宽幅平铺模式（隐藏右侧栏）'), mkBtn(document.body.classList.contains('wide-mode') ? '恢复三栏布局' : '开启宽幅平铺', () => {
      const next = !document.body.classList.contains('wide-mode');
      document.body.classList.toggle('wide-mode', next);
      storage.setItem(KEYS.wide, next ? '1' : '0');
      renderRoute();
    }, 'secondary-btn'));

    const rowCache = el('div', null, 'setting-row');
    rowCache.append(el('div', '本地缓存与浏览历史'), mkBtn('清理内存与历史', () => {
      historyList = []; storage.setItem(KEYS.history, '[]'); memory.clear(); toast('已清理本地历史与缓存');
    }, 'secondary-btn'));

    pref.append(rowTheme, rowWide, rowCache);

    // Performance Metrics Panel
    const perf = el('section', null, 'card');
    perf.append(el('h2', '运行资源与性能监测（实时）'));
    const mGrid = el('div', '正在读取宿主性能数据…', 'metrics-grid');
    perf.append(mGrid);

    // About
    const about = el('section', null, 'card');
    about.append(
      el('h2', '关于 cooapk_web'),
      el('p', '基于原生 HTML/CSS/JavaScript 与 Microsoft Edge WebView2 Evergreen Runtime 构建的轻量级酷安第三方桌面客户端。不打包 Electron 或独立浏览器内核，前端与平台宿主通过 CoolapkBridge 解耦，便于后续迁移至 Linux / Android / ARM64。', 'hint'),
      el('p', '免责声明：本项目为社区学习交流用途的非官方客户端，参考 MIT 协议的 coolapk-desktop 公开接口规范独立实现，与酷安官方无隶属或授权关系。所有登录凭据仅保存在本机 data/ 目录，不上传任何第三方服务器。', 'hint')
    );

    wrap.append(pref, perf, about);
    view.append(wrap);

    if (CoolapkBridge?.hasHost()) {
      const res = await CoolapkBridge.call('metrics');
      if (stamp !== routeVersion) return;
      if (res.ok) {
        const m = JSON.parse(res.body);
        mGrid.replaceChildren();
        const items = [
          ['独占提交内存 (Private Bytes)', `${m.privateBytesMiB} MiB`],
          ['工作集合计 (含共享重复计算)', `${m.workingSetMiB} MiB`],
          ['JS 堆', `${m.jsHeapMiB} MiB`],
          ['DOM 节点 / 监听器', `${m.domNodes} / ${m.jsEventListeners}`],
          ['首屏启动耗时', `${m.startupMs} ms`],
          ['WebView2 进程数', `${m.processCount} 个`],
          ['程序磁盘占用', `${(m.appBytes / 1048576).toFixed(2)} MiB`],
          ['配置缓存占用', `${(m.profileBytes / 1048576).toFixed(2)} MiB`],
          ['运行架构 / CPU', `${m.arch} / ${m.logicalCpus} 核`],
          ['WebView2 版本', m.webview2Version || '-']
        ];
        for (const [k, v] of items) {
          const box = el('div', null, 'metric-box');
          box.append(el('div', k, 'metric-k'), el('div', v, 'metric-v'));
          mGrid.append(box);
        }
        // 按进程类型拆分内存（定位真实占用来源）
        if (Array.isArray(m.processes)) {
          for (const p of m.processes) {
            const box = el('div', null, 'metric-box');
            box.append(
              el('div', `${p.kind} × ${p.count}`, 'metric-k'),
              el('div', `${p.privateBytesMiB} MiB`, 'metric-v')
            );
            mGrid.append(box);
          }
        }
      }
    }
  }

  // 通用列表页：承载酷安 App 内部路由（入口卡片点击后在此应用内打开）
  function renderListPage(routeUrl, stamp) {
    subnavWrap.hidden = true;
    const raw = str(routeUrl);

    // 解析 /page?url=XXX&selectedTab=N 中的参数
    let decoded = raw;
    let selectedTab = -1;
    const tabMatch = /(?:^|[?&])selectedTab=(\d+)/.exec(raw);
    if (tabMatch) selectedTab = parseInt(tabMatch[1], 10);
    const inner = extractPageUrl(raw);
    if (inner) decoded = inner;

    const bar = el('div', null, 'detail-bar');
    bar.append(mkBtn('‹ 返回', () => window.history.back(), 'back-btn'), el('strong', '列表'));
    view.append(bar);

    // 话题入口 /t/xxx
    const tagRoute = /^\/?(?:t|topic)\/([^/?#]+)/.exec(decoded);
    if (tagRoute) {
      const tag = decodeURIComponent(tagRoute[1]);
      bar.lastElementChild.textContent = `# ${tag}`;
      mountFeedStream(view, (p) => api(paths.topicFeeds(tag, p)), stamp);
      return;
    }

    // 产品列表 #/product/productList?id=xxx
    const prodMatch = /productList\?id=(\d+)/.exec(decoded);
    if (prodMatch) {
      bar.lastElementChild.textContent = '产品列表';
      mountFeedStream(view, (p) => api(paths.dataList('/page?url=/product/feedList', { id: prodMatch[1], ...p })), stamp);
      return;
    }

    // 带 selectedTab 的容器页：先取容器数据，按索引自动加载对应分类，避免多一层
    if (selectedTab >= 0) {
      api(paths.dataList(decoded, { page: 1 })).then((res) => {
        if (stamp !== routeVersion) return;
        const tabs = extractTabCards(res.data);
        if (tabs.length && selectedTab < tabs.length) {
          const target = tabs[selectedTab];
          bar.lastElementChild.textContent = target.title;
          // 用目标 tab 的 url 直接加载真实内容
          mountFeedStream(view, (p) => api(paths.dataList(target.url, p)), stamp);
          return;
        }
        // 无对应 tab 时回退到普通列表
        mountFeedStream(view, (p) => api(paths.dataList(decoded, p)), stamp);
      }).catch(() => {
        if (stamp !== routeVersion) return;
        mountFeedStream(view, (p) => api(paths.dataList(decoded, p)), stamp);
      });
      return;
    }

    // 其余：直接作为 dataList 的 url 参数
    mountFeedStream(view, (p) => api(paths.dataList(decoded, p)), stamp, {
      onEmptyWithRaw: () => {}
    });
  }

  // --- Router ---
  function renderRoute() {
    const rawHash = location.hash || storage.getItem(KEYS.startPage) || '#home/hot';
    if (rawHash === '#content') return;
    const stamp = ++routeVersion;
    observer?.disconnect();
    observer = null;
    $('sidebar').classList.remove('mobile-open');

    const parts = rawHash.slice(1).split('/');
    const page = parts[0] || 'home';
    const sub = parts[1] ? decodeURIComponent(parts[1]) : '';
    const extra = parts[2] ? decodeURIComponent(parts[2]) : '';

    view.replaceChildren();
    document.querySelectorAll('.sidebar .nav-link').forEach((a) => a.removeAttribute('aria-current'));
    $(`nav-${page}`)?.setAttribute('aria-current', 'page');

    if (page === 'home') renderHomePage(sub || 'hot', extra, stamp);
    else if (page === 'digital') renderDigitalPage(sub, stamp);
    else if (page === 'discover') renderDiscoverPage(sub, stamp);
    else if (page === 'topics') renderTopicsPage(stamp);
    else if (page === 'topic' && sub) renderTopicDetailPage(sub, stamp);
    else if (page === 'list' && sub) renderListPage(sub, stamp);
    else if (page === 'coolpic') renderCoolpicPage(stamp);
    else if (page === 'more') renderMorePage(sub, stamp);
    else if (page === 'detail' && idOf(sub)) renderDetailPage(sub, stamp);
    else if (page === 'apk' && sub) renderApkDetailPage(sub, stamp);
    else if (page === 'product' && sub) renderProductDetailPage(sub, stamp);
    else if (page === 'user' && idOf(sub)) renderUserPage(sub, stamp);
    else if (page === 'search') renderSearchPage(sub || 'all', extra, stamp);
    else if (page === 'favorites' || page === 'history') renderLocalListPage(page);
    else if (page === 'collection' && sub) renderCollectionDetail(sub, extra, stamp);
    else if (page === 'following') renderFollowingPage(stamp);
    else if (page === 'messages') renderMessagesPage(stamp);
    else if (page === 'notifications') renderNotificationsPage();
    else if (page === 'me') renderMePage(stamp);
    else if (page === 'settings') renderSettingsPage(stamp);
    else renderHomePage('hot', '', stamp);

    window.scrollTo(0, 0);
  }

  // --- Bootstrap Sidebar & Global Controls ---
  const primaryNav = [
    ['home', '🏠', '首页', '#home/hot'],
    ['digital', '📱', '数码', '#digital/home'],
    ['discover', '🧭', '发现', '#discover/digest'],
    ['topics', '#', '话题', '#topics'],
    ['coolpic', '🖼', '酷图', '#coolpic'],
    ['more', '⊞', '更多', '#more/appRank']
  ];
  const personalNav = [
    ['notifications', '🔔', '通知', '#notifications'],
    ['messages', '✉', '消息', '#messages'],
    ['history', '🕒', '历史', '#history'],
    ['favorites', '☆', '收藏', '#favorites'],
    ['following', '👥', '我关注的', '#following'],
    ['me', '👤', '我的', '#me']
  ];
  const systemNav = [['settings', '⚙', '设置', '#settings']];

  function mountNav(containerId, items) {
    const box = $(containerId);
    for (const [key, ico, label, href] of items) {
      const a = mkLink('', href, 'nav-link');
      a.id = `nav-${key}`;
      a.append(el('span', ico, 'nav-ico'), el('span', label, 'nav-label'));
      box.append(a);
    }
  }
  mountNav('nav-primary', primaryNav);
  mountNav('nav-personal', personalNav);
  mountNav('nav-system', systemNav);

  // Theme init
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    $('btn-theme').textContent = t === 'dark' ? '☀' : '🌙';
    storage.setItem(KEYS.theme, t);
  }
  function toggleTheme() { applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); }
  applyTheme(storage.getItem(KEYS.theme) === 'dark' ? 'dark' : 'light');
  if (storage.getItem(KEYS.wide) === '1') document.body.classList.add('wide-mode');

  // Topbar bindings
  $('menu-toggle').addEventListener('click', () => {
    if (window.innerWidth <= 780) $('sidebar').classList.toggle('mobile-open');
    else document.body.classList.toggle('sidebar-collapsed');
  });
  $('btn-back').addEventListener('click', () => window.history.back());
  $('btn-forward').addEventListener('click', () => window.history.forward());
  $('btn-refresh').addEventListener('click', () => { renderRoute(); toast('已刷新'); });
  $('btn-top').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  $('btn-theme').addEventListener('click', toggleTheme);
  $('btn-notify').addEventListener('click', () => go('#notifications'));
  $('btn-msg').addEventListener('click', () => go('#messages'));
  $('btn-account').addEventListener('click', openLoginModal);
  $('btn-compose').addEventListener('click', () => { injectComposeEmoji(); $('compose-status').textContent = ''; $('compose-text').value = ''; $('compose-modal').showModal(); });

  // Search box & live suggestions
  const searchInput = $('global-search-input');
  const suggestBox = $('search-suggest');
  let suggestTimer = null;
  $('global-search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    suggestBox.hidden = true;
    const q = searchInput.value.trim();
    if (!q) return;
    go(`#search/all/${enc(q)}`);
  });
  searchInput.addEventListener('input', () => {
    clearTimeout(suggestTimer);
    const q = searchInput.value.trim();
    if (!q) { suggestBox.hidden = true; return; }
    suggestTimer = setTimeout(async () => {
      try {
        const res = await api(paths.suggest(q), { guest: true });
        const words = (Array.isArray(res.data) ? res.data : []).map((x) => str(x.title || x.word || x)).filter(Boolean).slice(0, 6);
        suggestBox.replaceChildren();
        for (const w of words) {
          suggestBox.append(mkBtn(w, () => {
            searchInput.value = w; suggestBox.hidden = true; go(`#search/all/${enc(w)}`);
          }, 'suggest-item'));
        }
        suggestBox.hidden = !words.length;
      } catch { suggestBox.hidden = true; }
    }, 280);
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-box')) suggestBox.hidden = true;
  });

  // Keyboard shortcuts (Ctrl+K search, Lightbox arrows)
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
    if ($('lightbox').open) {
      if (e.key === 'ArrowLeft' && lbIndex > 0) { lbIndex--; updateLightbox(); }
      if (e.key === 'ArrowRight' && lbIndex < lbImages.length - 1) { lbIndex++; updateLightbox(); }
    }
  });

  // Lightbox & Modal buttons
  $('lb-prev').addEventListener('click', () => { if (lbIndex > 0) { lbIndex--; updateLightbox(); } });
  $('lb-next').addEventListener('click', () => { if (lbIndex < lbImages.length - 1) { lbIndex++; updateLightbox(); } });
  $('lb-open').addEventListener('click', () => { if (lbImages[lbIndex]) openCoolapkLink(lbImages[lbIndex], true); });
  $('lb-close').addEventListener('click', () => $('lightbox').close());
  document.querySelectorAll('.modal-close').forEach((b) => {
    b.addEventListener('click', () => $(b.dataset.close)?.close());
  });

  // OAuth Login & Cookie Import
  $('btn-oauth-login').addEventListener('click', async () => {
    $('login-status').textContent = '正在打开酷安官方授权窗口…';
    const deviceCode = CoolapkAuth.getDeviceCode(storage);
    const deviceId = CoolapkAuth.getDeviceIdFromCode(deviceCode);
    const res = await CoolapkBridge.call('authLogin', { deviceId: deviceId });
    if (res.ok) {
      authState = JSON.parse(res.body);
      renderAccountUI();
      renderSavedAccountsModal();
      $('login-status').textContent = '登录成功！';
      toast('登录成功');
      $('login-modal').close();
      syncAuthState();
      renderRoute();
    } else {
      $('login-status').textContent = res.error || '登录未完成';
    }
  });

  $('cookie-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = $('cookie-input').value.trim();
    if (!raw) return;
    $('login-status').textContent = '正在导入并校验 Cookie…';
    const res = await CoolapkBridge.call('authImportCookie', { cookie: raw });
    if (res.ok) {
      $('login-status').textContent = '导入成功！';
      $('cookie-input').value = '';
      renderAccountUI();
      renderSavedAccountsModal();
      toast('Cookie 导入成功');
      syncAuthState();
      renderRoute();
    } else {
      $('login-status').textContent = res.error || '导入失败';
    }
  });

  // Compose feed submit
  let composeEmojiInjected = false;
  function injectComposeEmoji() {
    if (composeEmojiInjected) return;
    composeEmojiInjected = true;
    const form = $('compose-form');
    const area = $('compose-text');
    const bar = el('div', null, 'reply-toolbar');
    const toggle = mkBtn('😀 表情', null, 'text-btn');
    const panel = el('div', null, 'emoji-panel');
    panel.hidden = true;
    for (const name of Object.keys(EMOJI_MAP)) {
      const url = getEmojiUrl(name);
      if (!url) continue;
      const btn = mkBtn('', () => {
        const marker = `[${name}]`;
        const cur = area.value;
        const at = area.selectionStart ?? cur.length;
        area.value = cur.slice(0, at) + marker + cur.slice(area.selectionEnd ?? at);
        area.focus();
        area.selectionStart = area.selectionEnd = at + marker.length;
      }, 'emoji-btn');
      btn.type = 'button';
      const img = mkImg(url, name, '');
      img.loading = 'lazy';
      btn.append(img);
      btn.title = name;
      btn.setAttribute('aria-label', `插入表情 ${name}`);
      panel.append(btn);
    }
    toggle.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) panel.scrollIntoView({ block: 'nearest' });
    });
    bar.append(toggle);
    form.insertBefore(bar, form.lastElementChild);
    form.insertBefore(panel, form.lastElementChild);
  }
  $('btn-compose').addEventListener('click', () => { injectComposeEmoji(); }, { once: true });
  $('compose-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('compose-text').value.trim();
    if (!text) return;
    $('compose-status').textContent = '发布中…';
    try {
      await api(paths.createFeed(text));
      $('compose-text').value = '';
      $('compose-modal').close();
      toast('动态已发布');
      renderRoute();
    } catch (err) {
      $('compose-status').textContent = `发布失败：${err.message}`;
    }
  });

  // Right rail auto load and manual refresh
  $('refresh-rank').addEventListener('click', () => {
    loadRankRail();
    toast('热榜已刷新');
  });
  $('next-topics').addEventListener('click', () => {
    topicRailPage = (topicRailPage % 5) + 1;
    loadTopicRail(topicRailPage);
    toast('已切换热门话题');
  });

  // Startup
  window.addEventListener('hashchange', renderRoute);
  syncAuthState().finally(() => {
    renderRoute();
    // 右侧栏无条件首次加载（不再依赖窗口宽度，避免窄窗口启动后一直空白）
    loadRankRail();
    loadTopicRail(1);
  });
  // 窗口从窄变宽时补加载一次
  let railWasWide = window.innerWidth > 1120;
  window.addEventListener('resize', () => {
    const wide = window.innerWidth > 1120;
    if (wide && !railWasWide) { loadRankRail(); loadTopicRail(1); }
    railWasWide = wide;
  });
})();
