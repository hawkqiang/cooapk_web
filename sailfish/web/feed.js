(() => {
  'use strict';

  // 酷安官方表情映射（来源：coolapk-desktop MIT 仓库的 coolapkEmoji 数据），
  // 以 [名称] 语法在正文中渲染为官方图片表情。
  const EMOJI_BASE_URL = 'https://static.coolapk.com/emoticons/v9/';
  const COOLAPK_EMOJI_MAP = {
    '哈哈哈': 'coolapk_emotion_1_hahaha.png', '惊讶': 'coolapk_emotion_2_jingya.png', '呲牙': 'coolapk_emotion_3_ciya.png', '流泪': 'coolapk_emotion_4_liulei.png',
    '可爱': 'coolapk_emotion_5_keai.png', '微笑': 'coolapk_emotion_6_weixiao.png', '呵呵': 'coolapk_emotion_7_hehe.png', '撇嘴': 'coolapk_emotion_8_piezui.png',
    '色': 'coolapk_emotion_9_se.png', '傲慢': 'coolapk_emotion_10_aoman.png', '疑问': 'coolapk_emotion_11_yiwen.png', '无语': 'coolapk_emotion_12_wuyu.png',
    '坏笑': 'coolapk_emotion_13_huaixiao.png', '鄙视': 'coolapk_emotion_14_bishi.png', '发怒': 'coolapk_emotion_15_fanu.png', '爆怒': 'coolapk_emotion_104_baonu.png',
    '托腮': 'coolapk_emotion_16_tuosai.png', '吐舌': 'coolapk_emotion_17_tushe.png', '汗': 'coolapk_emotion_18_han.png', '抠鼻': 'coolapk_emotion_19_koubi.png',
    '亲亲': 'coolapk_emotion_20_qinqin.png', '喷血': 'coolapk_emotion_21_penxue.png', '笑眼': 'coolapk_emotion_22_xiaoyan.png', '睡': 'coolapk_emotion_23_shui.png',
    '捂嘴笑': 'coolapk_emotion_24_wuzuixiao.png', '再见': 'coolapk_emotion_25_zaijian.png', '可怜': 'coolapk_emotion_26_kelian.png', '笑哭': 'coolapk_emotion_31_xiaoku.png',
    '强': 'coolapk_emotion_27_qiang.png', '弱': 'coolapk_emotion_28_ruo.png', '抱拳': 'coolapk_emotion_29_baoquan.png', 'ok': 'coolapk_emotion_30_ok.png',
    '嘿哈': 'coolapk_emotion_32_heiha.png', '捂脸': 'coolapk_emotion_33_wulian.png', '机智': 'coolapk_emotion_34_jizhi.png', '耶': 'coolapk_emotion_35_ye.png',
    '我最美': 'coolapk_emotion_38_wozuimei.png', '酷': 'coolapk_emotion_36_ku.png', '黑线': 'coolapk_emotion_43_heixian.png', '喷': 'coolapk_emotion_44_pen.png',
    '阴险': 'coolapk_emotion_45_yinxian.png', '难过': 'coolapk_emotion_46_nanguo.png', '委屈': 'coolapk_emotion_47_weiqu.png', '吃瓜': 'coolapk_emotion_51_chigua.png',
    '喝酒': 'coolapk_emotion_52_hejiu.png', '噗': 'coolapk_emotion_53_pu.png', '微微一笑': 'coolapk_emotion_48_weiweiyixiao.png', '欢呼': 'coolapk_emotion_49_huanhu.png',
    '白眼': 'coolapk_emotion_84_baiyan.png', '耐克嘴': 'coolapk_emotion_81_naikezui.png', 't耐克嘴': 'coolapk_emotion_105_tnaikezui.png', '害羞': 'coolapk_emotion_97_haixiu.png',
    '无奈': 'coolapk_emotion_98_wunai.png', '皱眉': 'coolapk_emotion_99_zhoumei.png', 'qqdoge': 'coolapk_emotion_100_qqdoge.png', '发呆': 'coolapk_emotion_102_fadai.png',
    '舒服': 'coolapk_emotion_106_shufu.png', '懒得理': 'coolapk_emotion_107_landeli.png', '不开心': 'coolapk_emotion_108_bukaixin.png', '挑眉坏笑': 'coolapk_emotion_109_tiaomeihuaixiao.png',
    '害怕': 'coolapk_emotion_1010_haipa.png', '哼唧': 'coolapk_emotion_1011_hengji.png', '挨打': 'coolapk_emotion_1012_aida.png', '假笑': 'coolapk_emotion_1014_jiaxiao.png',
    '偷看': 'coolapk_emotion_1015.png', '喝茶': 'coolapk_emotion_1016_hecha.png', '哦吼吼': 'coolapk_emotion_1017_houhouhou.png', '掩面笑': 'coolapk_emotion_1018_yanmianxiao.png',
    '表面哭泣': 'coolapk_emotion_1019_biaomiankuqi.png', '表面开心': 'coolapk_emotion_1020_biaomiankaixin.png', '滑稽': 'coolapk_emotion_62_huaji.png', '流汗滑稽': 'coolapk_emotion_63_liuhanhuaji.png',
    '受虐滑稽': 'coolapk_emotion_64_shounuehuaji.png', 'cos滑稽': 'coolapk_emotion_65_coshuaji.png', '斗鸡眼滑稽': 'coolapk_emotion_66_doujiyanhuaji.png', '墨镜滑稽': 'coolapk_emotion_67_mojinghuaji.png',
    '小嘴滑稽': 'coolapk_emotion_1013_xiaozuihuaji.png', 'doge': 'coolapk_emotion_37_doge.png', 'doge笑哭': 'coolapk_emotion_56_dogexiaoku.png', 'doge呵斥': 'coolapk_emotion_57_dogehechi.png',
    'doge原谅ta': 'coolapk_emotion_58_dogeyuanliangta.png', '喵喵': 'coolapk_emotion_82_miaomiao.png', '二哈': 'coolapk_emotion_59_erha.png', '二哈盯': 'coolapk_emotion_95_erhading.png',
    '爱心': 'coolapk_emotion_40_aixin.png', '心碎': 'coolapk_emotion_50_xinsui.png', '玫瑰': 'coolapk_emotion_41_meigui.png', '凋谢': 'coolapk_emotion_42_diaoxie.png',
    '菜刀': 'coolapk_emotion_39_caidao.png', '牛啤': 'coolapk_emotion_103_nb.png', 'py交易': 'coolapk_emotion_101_pyjiaoyi.png', '绿药丸': 'coolapk_emotion_55_lvyaowan.png',
    '红药丸': 'coolapk_emotion_54_hongyaowan.png', '酷安': 'coolapk_emotion_60_kuan.png', '酷安钓鱼': 'coolapk_emotion_1021_kuandiaoyu.png', '绿帽': 'coolapk_emotion_61_lvmao.png',
    '酷安绿帽': 'coolapk_emotion_96_kuanlvmao.png', '火把': 'coolapk_emotion_83_huoba.png',
    '点赞': 'coolapk_emotion_73.png', '爆赞': 'coolapk_emotion_1001_baozan.png', '真香': 'coolapk_emotion_1002_zhenxiang.png', '阿巴': 'coolapk_emotion_1003_aba.png',
    'yyds': 'coolapk_emotion_1004_yyds.png', '下次一定': 'coolapk_emotion_1005_xiacideyiding.png', '酷安土豆': 'coolapk_emotion_1006_kuandutou.png', '列文虎克': 'coolapk_emotion_1007_liewenhuke.png',
    '给我整一个': 'coolapk_emotion_1008_geiwizhengyige.png', '真正的音乐': 'coolapk_emotion_1009_zhengzhengdeyinyue.png', '感知不强': 'coolapk_emotion_1010_ganshiqiang.png', '针不戳': 'coolapk_emotion_1011_zhenbucuo.png',
    '夏阁艾迪剑': 'coolapk_emotion_1012_xiagediaidijian.png'
  };

  function getEmojiUrl(name) {
    const target = COOLAPK_EMOJI_MAP[name];
    if (!target) return '';
    if (target.startsWith('data:') || target.startsWith('http://') || target.startsWith('https://') || target.startsWith('/')) return target;
    return EMOJI_BASE_URL + target;
  }

  function renderCoolapkEmoji(html) {
    return String(html).replace(/\[([^\]\r\n]{1,20})\]/g, (match, name) => {
      const url = getEmojiUrl(name);
      if (!url) return match;
      return `<img class="coolapk-emoji" src="${url}" alt="${match}" title="${name}" loading="lazy" referrerpolicy="no-referrer">`;
    });
  }

  const channels = [
    ['recommend', '推荐', null],
    ['topic', '话题', 'V9_HOME_TAB_TOPIC'],
    ['follow', '关注', 'V9_HOME_TAB_FOLLOW'],
    ['headline', '头条', null],
    ['hot', '热榜', 'V9_HOME_TAB_RANKING'],
    ['news', '快讯', 'V11_HOME_TAB_NEWS'],
    ['new', '新机', 'V11_HOME_NEW'],
    ['photo', '摄影', 'V13_HOME_SHEYING'],
    ['unbox', '开箱', 'V13_IOSHOME_OPENSHOW'],
    ['game', '游戏', 'V8_MARKET_GAME'],
    ['guide', '教程', 'V11_HOME_TABJC'],
    ['car', '汽车', 'V11_HOME_CAR'],
    ['gear', '外设', 'V14_WAISHE'],
    ['video', '视频', 'V9_HOME_TAB_SHIPIN'],
    ['theme', '美化', 'V11_HOME_MEIHUA'],
    ['qa', '问答', 'V9_HOME_TAB_WENDA'],
    ['live', '直播', 'V9_HOME_TAB_LIVE']
  ];

  const hotBoards = [
    ['week', '周榜', '#/feed/statList?statType=7days&sortField=detailnum', '#ff6d1f', '👍'],
    ['month', '月榜', '#/feed/digestList?message_status=all&filterEmptyPicture=1&filterTag=二手交易%2C二手%2C酷安自贸区&noPushStatExpose=1&orderBy=rank_score&filterId=78', '#00bcd4', '📅'],
    ['fav', '收藏榜', '#/feed/statList?statType=7days&sortField=favnum', '#f5a623', '★'],
    ['index', '24H热榜', '#/feed/hotList', '#7b3fe4', '📈'],
    ['coolpic', '酷图榜', '#/feed/statList?statType=30days&sortField=likenum&type=8&dataListType=staggered_new', '#e91e63', '🖼']
  ];

  const digitalTabs = [
    ['home', '数码首页', 'V10_DIGITAL_HOME'],
    ['phone', '手机', 'V10_CHANNEL_SJB'],
    ['pc', '电脑', 'V8_ZHUANTI_COMPUTER_20230413'],
    ['rank', '排行榜', 'V10_CHANNEL_SMB_TOP'],
    ['rom', 'ROM/系统', 'V13_DIGITAL_ROM']
  ];

  const discoverTabs = [
    ['digest', '精选热帖', '#/feed/digestList'],
    ['goods', '好物', 'V11_FIND_GOOD_GOODS_HOME'],
    ['coolgoods', '酷品', 'V11_FIND_GOODS'],
    ['secondhand', '二手', 'V11_DISCOVERY_SECOND_HAND']
  ];

  const moreTabs = [
    ['appRank', '应用榜', '#/apk/rankList'],
    ['appMarket', '应用市场', 'V8_MARKET_APP'],
    ['gameMarket', '游戏中心', 'V8_MARKET_GAME'],
    ['albums', '应用集', null]
  ];

  const path = (route, params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
    const qs = q.toString();
    return `/v6/${route}${qs ? `?${qs}` : ''}`;
  };

  const paths = {
    home: (p) => path('main/indexV8', p),
    headline: (p) => path('main/headline', p),
    dataList: (url, p) => path('page/dataList', { url, ...p }),
    channel: (def, p) => {
      if (!def || def[0] === 'recommend') return path('main/indexV8', p);
      if (def[0] === 'headline') return path('main/headline', p);
      return path('page/dataList', { url: def[2], ...p });
    },
    coolpic: (p) => path('page/dataList', { url: 'V11_FIND_COOLPIC', ...p }),
    monthTop: (p) => path('page/dataList', { url: '#/feed/digestList?message_status=all&filterEmptyPicture=1&filterTag=二手交易%2C二手%2C酷安自贸区&noPushStatExpose=1&orderBy=rank_score&filterId=78', ...p }),
    albums: (p) => path('album/list', { listType: 'hot', ...p }),
    topics: (p) => path('topic/tagList', { sort: 'hot', ...p }),
    topicDetail: (tag) => path('topic/newTagDetail', { tag }),
    topicFeeds: (tag, p) => path('topic/tagFeedList', { tag, listType: 'lastupdate_desc', ...p }),
    detail: (id) => path('feed/detail', { id }),
    replyDetail: (id) => path('feed/replyDetail', { id }),
    hotReplies: (id, p) => path('feed/hotReplyList', { id, discussMode: 1, ...p }),
    replies: (id, p) => path('feed/replyList', { id, listType: 'lastupdate_desc', discussMode: 1, feedType: 'feed', blockStatus: 0, fromFeedAuthor: 0, ...p }),
    subReplies: (feedId, replyId, p) => path('feed/hotReplyList', { id: feedId, rid: replyId, discussMode: 1, ...p }),
    rawSubReplies: (replyId, p) => path('feed/replyList', { id: replyId, listType: '', discussMode: 0, feedType: 'feed_reply', blockStatus: 0, fromFeedAuthor: 0, ...p }),
    search: (q, type, p) => path('search', { searchValue: q, type: type || 'all', show_flag: 1, ...p }),
    suggest: (q) => path('search/suggestSearchWordsNew', { searchValue: q }),
    apkDetail: (id) => path('apk/detail', { id }),
    apkFeeds: (id, p) => path('page/dataList', { url: '#/feed/apkCommentList', id, sort: 'lastupdate_desc', ...p }),
    productDetail: (id) => path('product/detail', { id }),
    productFeeds: (id, p) => path('page/dataList', { url: '/page?url=/product/feedList', id, ...p }),
    userSpace: (uid) => path('user/space', { uid }),
    userFeeds: (uid, p) => path('user/feedList', { uid, isIncludeTop: 1, ...p }),
    followList: (uid, p) => path('user/followList', { uid, ...p }),
    checkLogin: () => path('account/checkLoginInfo'),
    collections: (p) => path('collection/list', { showDefault: 1, ...p }),
    collectionItems: (id, p) => path('collection/itemList', { id, ...p }),
    notifyCount: () => path('notification/checkCount'),
    messages: (p) => path('message/list', p),
    chat: (ukey, p) => path('message/chat', { ukey, ...p }),
    sendMessage: (uid, message) => path('message/send', { uid, message }),
    like: (id) => path('feed/like', { id }),
    unlike: (id) => path('feed/unlike', { id }),
    reply: (id, message, rid) => path('feed/reply', rid ? { id: rid, type: 'reply', message } : { id, type: 'feed', message }),
    createFeed: (message) => path('feed/createFeed', { message }),
    followUser: (uid) => path('user/follow', { uid }),
    unfollowUser: (uid) => path('user/unfollow', { uid }),
    favorite: () => '/v6/feed/favorite',
    unfavorite: () => '/v6/feed/unFavorite'
  };

  const str = (x) => typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '';
  const idOf = (x) => /^\d{1,24}$/.test(str(x)) ? str(x) : '';

  function https(value) {
    let raw = str(value).trim();
    if (/^http:\/\/([a-z0-9-]+\.)?coolapk\.com(\/|$)/i.test(raw)) {
      raw = 'https://' + raw.slice(7);
    }
    if (!/^https:\/\//i.test(raw) || /[\u0000-\u0020\u007f\\]/.test(raw)) return '';
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
    } catch { return ''; }
  }

  function mediaUrl(value) {
    const s = str(value).trim();
    if (!s) return '';
    let candidate = https(s);
    if (!candidate && s.startsWith('//')) candidate = https(`https:${s}`);
    if (!candidate && s && !/[:\\]/.test(s)) candidate = https(`https://image.coolapk.com/${s.replace(/^\/+/, '')}`);
    if (!candidate) return '';
    const u = new URL(candidate);
    return !u.port && (u.hostname === 'coolapk.com' || u.hostname.endsWith('.coolapk.com')) ? candidate : '';
  }

  // 酷安图片走阿里云 OSS：追加 x-oss-process 生成缩略图（实测 1MB 原图 → w=300 webp 仅 ~84KB）。
  // 仅对 image.coolapk.com 生效；其他酷安域（头像/表情等小图）返回原地址。
  function thumbUrl(value, width) {
    const u = mediaUrl(value);
    if (!u) return '';
    if (!/^(https:\/\/)?image\.coolapk\.com\//i.test(u)) return u;
    return u + (u.indexOf('?') >= 0 ? '&' : '?') + 'x-oss-process=image/resize,w_' + (width | 0) + '/format,webp';
  }

  const allowed = new Set('p br b i strong em a img blockquote ul ol li span div'.split(' '));
  const drop = new Set('script style iframe object embed svg math form input button link meta audio video canvas template noscript'.split(' '));

  function sanitize(html, handleLink) {
    const source = document.createElement('template');
    source.innerHTML = renderCoolapkEmoji(str(html)).slice(0, 260000);
    const result = document.createDocumentFragment();
    function copy(from, to, depth) {
      if (depth > 50) return;
      for (const child of from.childNodes) {
        if (child.nodeType === 3) { to.append(document.createTextNode(child.data)); continue; }
        if (child.nodeType !== 1 || child.namespaceURI !== 'http://www.w3.org/1999/xhtml' || drop.has(child.localName)) continue;
        const tag = child.localName;
        if (!allowed.has(tag)) { copy(child, to, depth + 1); continue; }
        const node = document.createElement(tag);
        if (tag === 'a') {
          const raw = child.getAttribute('href') || '';
          const href = https(raw) || (/^\/(?:t|topic|feed|u|apk|product)\/[^/]/u.test(raw) ? https(`https://www.coolapk.com${raw}`) : '');
          if (!href) { copy(child, to, depth + 1); continue; }
          node.href = href;
          node.rel = 'noopener noreferrer';
          for (const type of ['click', 'auxclick']) {
            node.addEventListener(type, (e) => { e.preventDefault(); if (e.button <= 1) handleLink(href); });
          }
        }
        if (tag === 'img') {
          const raw = child.getAttribute('src') || '';
          const isEmoji = String(child.getAttribute('class') || '').includes('coolapk-emoji') || String(child.className || '').includes('coolapk-emoji');
          if (isEmoji) {
            // 官方表情：仅放行酷安表情 CDN 的 HTTPS 地址
            const url = https(raw);
            if (!url || !/^(https:\/\/)?static\.coolapk\.com\//i.test(url)) continue;
            node.src = url;
            node.alt = child.getAttribute('alt') || '';
            node.title = child.getAttribute('title') || '';
            node.loading = 'lazy';
            node.decoding = 'async';
            node.referrerPolicy = 'no-referrer';
            node.className = 'coolapk-emoji';
          } else {
            const src = thumbUrl(raw, 720);
            if (!src) continue;
            node.src = src;
            node.alt = child.getAttribute('alt') || '';
            node.loading = 'lazy';
            node.decoding = 'async';
            node.referrerPolicy = 'no-referrer';
          }
        }
        copy(child, node, depth + 1);
        to.append(node);
      }
    }
    copy(source.content, result, 0);
    return result;
  }

  function pictures(row) {
    const values = [row.imageUriList, row.picArr, row.pics, row.pic, row.imageUrl];
    for (const value of values) {
      const items = Array.isArray(value) ? value : str(value).split(/\s*,\s*/);
      const urls = [...new Set(items.map((item) => mediaUrl(typeof item === 'object' && item ? item.url || item.imageUrl || item.pic : item)).filter(Boolean))];
      if (urls.length) return urls.slice(0, 30);
    }
    return [];
  }

  function formatNum(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return '0';
    if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`;
    return String(Math.floor(n));
  }

  function normalize(row, depth = 0) {
    if (!row || typeof row !== 'object' || depth > 1) return null;
    const type = str(row.entityType || row.entity_type).toLowerCase();
    const id = idOf(row.id || row.feedId || row.entityId);

    // App / Game entity
    if (type === 'apk' || row.apkname) {
      const pkg = str(row.apkname || row.packageName);
      const apkTitle = str(row.title || row.shorttitle);
      if (!apkTitle && !pkg) return null;
      return {
        kind: 'apk', id: id || pkg, pkg, title: apkTitle,
        logo: mediaUrl(row.logo || row.pic),
        score: str(row.score || row.apk_score),
        version: str(row.apkversionname),
        size: str(row.apksize),
        downloads: str(row.downnum),
        summary: str(row.shorttitle || row.description || row.changelog),
        type: 'apk', isFeed: false, pics: []
      };
    }

    // Topic entity
    if (type === 'topic') {
      const topicTitle = str(row.title);
      if (!topicTitle) return null;
      return {
        kind: 'topic', id: id || topicTitle, title: topicTitle,
        logo: mediaUrl(row.logo || row.pic),
        hotNum: Number(row.hot_num || row.hotnum || 0),
        followNum: Number(row.follownum || 0),
        commentNum: Number(row.commentnum || 0),
        summary: str(row.intro || row.description || row.subTitle),
        type: 'topic', isFeed: false, pics: []
      };
    }

    // Product entity
    if (type === 'product') {
      const prodTitle = str(row.title);
      if (!prodTitle) return null;
      return {
        kind: 'product', id: id || prodTitle, title: prodTitle,
        logo: mediaUrl(row.logo || row.pic || row.cover),
        score: str(row.star_average_score || row.score),
        hotNum: Number(row.hot_num || row.feed_num || 0),
        summary: str(row.description || row.subTitle || row.price_text),
        type: 'product', isFeed: false, pics: []
      };
    }

    // User entity
    if (type === 'user') {
      const uid = idOf(row.uid || row.id);
      const username = str(row.username);
      if (!username) return null;
      return {
        kind: 'user', id: uid || username, uid: uid || id, user: username,
        avatar: mediaUrl(row.userAvatar || row.userSmallAvatar),
        bio: str(row.bio || row.verify_title),
        level: str(row.level),
        fans: Number(row.fans || 0),
        follow: Number(row.follow || 0),
        feeds: Number(row.feed || 0),
        type: 'user', isFeed: false, pics: []
      };
    }

    // Feed / Reply / Article
    const user = str(row.username || row.userInfo?.username || row.user?.username);
    const uid = idOf(row.uid || row.userInfo?.uid || row.user?.uid);
    const message = str(row.message || row.messageHtml || row.messageBody || row.description);
    const title = str(row.title || row.message_title || row.entityTitle);
    const pics = pictures(row);
    const target = str(row.targetRow?.title);
    const relations = Array.isArray(row.relationRows)
      ? row.relationRows.slice(0, 4).map((r) => ({
          title: str(r.title),
          logo: mediaUrl(r.logo),
          url: str(r.url)
        })).filter((r) => r.title)
      : [];
    const isFeed = Boolean(
      user ||
      /^(?:feed|feed_reply|reply|article|answer|question)$/i.test(type) ||
      (id && message && !type)
    );

    // Product / Goods / Card entity
    const cardTitle = str(row.title || row.name || row.subtitle || row.subTitle);
    const cardUrl = str(row.url || row.link || row.targetUrl || row.mob_url);
    const cardLogo = mediaUrl(row.logo || row.pic || row.cover || row.image);
    const cardDesc = str(row.description || row.subTitle || row.subtitle || row.intro);
    if ((type === 'card' || type === 'goods' || type === 'image_1' || type === 'iconbutton' || type === 'pear_goods' || !isFeed) && (cardTitle || cardLogo || cardDesc || cardUrl)) {
      let displayTitle = cardTitle;
      if (!displayTitle && cardUrl) {
        try { displayTitle = decodeURIComponent(cardUrl).slice(0, 40); } catch { displayTitle = cardUrl.slice(0, 40); }
      }
      // 纯跳转/广告链接无有效标题时，用类型给出友好文案，不裸露 URL
      if (!cardTitle && (displayTitle.startsWith('http://') || displayTitle.startsWith('https://') || displayTitle.startsWith('/'))) {
        displayTitle = '查看更多推荐';
      }
      displayTitle = displayTitle || '酷安推荐内容';
      return {
        kind: 'card_item',
        id: id || cardTitle || cardUrl,
        title: displayTitle.length > 60 ? displayTitle.slice(0, 57) + '...' : displayTitle,
        summary: cardDesc || cardUrl || '',
        logo: cardLogo,
        url: cardUrl,
        type: type || 'card',
        isFeed: false,
        pics: []
      };
    }

    if (!isFeed && !title && !pics.length) return null;

    const replyRows = Array.isArray(row.replyRows)
      ? row.replyRows.slice(0, 5).map((r) => normalize(r, depth + 1)).filter(Boolean)
      : [];

    return {
      kind: isFeed ? 'feed' : 'card',
      id, uid, user, title, message, type: type || 'feed', pics, target, relations, isFeed,
      avatar: mediaUrl(row.userAvatar || row.userInfo?.userAvatar || row.user?.userAvatar),
      level: str(row.userLevel || row.userInfo?.level),
      verify: str(row.userInfo?.verify_title || row.verifyTitle),
      device: str(row.device_title || row.deviceTitle || row.device_name),
      time: Number(row.dateline || row.create_time || row.lastupdate || 0),
      top: row.isTop === 1 || row.isTop === '1' || row.isTop === true || row.top === 1 || row.is_top === 1,
      likes: Number(row.likenum || row.like_num || 0),
      replies: Number(row.replynum || row.reply_num || 0),
      shares: Number(row.sharenum || row.share_num || 0),
      favorites: Number(row.favnum || row.fav_num || 0),
      views: Number(row.readNum || row.viewnum || row.hitnum || 0),
      liked: Boolean(row.userAction?.like),
      collected: Boolean(row.userAction?.collect),
      info: str(row.infoHtml),
      replyRows,
      replyRowsMore: Number(row.replyRowsMore || 0),
      recentReplyIds: str(row.recent_reply_ids),
      fid: idOf(row.fid || row.feed_id || row.feedId),
      rid: idOf(row.rid),
      rusername: str(row.rusername),
      forward: normalize(row.forwardSourceFeed, depth + 1),
      link: https(row.url) || (/^\/(?:t|topic|feed|apk|product|u)\/[^/]/u.test(str(row.url)) ? https(`https://www.coolapk.com${row.url}`) : '')
    };
  }

  // 提取 Tab 容器卡片（如二手分类页的 iconTabLinkGridCard），返回 {title,url} 列表
  function extractTabCards(rows) {
    const out = [];
    if (!Array.isArray(rows)) return out;
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const tpl = str(row.entityTemplate);
      if (tpl === 'iconTabLinkGridCard' || tpl === 'iconLinkGridCard' || tpl === 'selectorLinkCard') {
        for (const e of row.entities || []) {
          const title = str(e.title);
          const url = str(e.url);
          if (title && url) out.push({ title, url });
        }
      }
    }
    return out.slice(0, 20);
  }

  function extractHotCapsules(rows) {
    const out = [];
    if (!Array.isArray(rows)) return out;
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const tpl = str(row.entityTemplate);
      if (tpl === 'capsuleListCard' || tpl === 'iconMiniGridCard') {
        for (const e of row.entities || []) {
          const title = str(e.title);
          if (title) out.push({ title, url: str(e.url) });
        }
      }
    }
    return out.slice(0, 14);
  }

  function entities(rows, depth = 0) {
    if (!Array.isArray(rows) || depth > 2) return [];
    const skipTemplates = new Set([
      'configCard', 'headCard', 'iconLinkGridCard', 'iconTabLinkGridCard',
      'iconMiniGridCard', 'capsuleListCard', 'selectorLinkCard',
      'sortSelectCard', 'imageCarouselCard_1'
    ]);
    return rows.slice(0, 200).flatMap((row) => {
      if (!row || typeof row !== 'object') return [];
      const tpl = str(row.entityTemplate);
      if (skipTemplates.has(tpl)) return [];
      const children = [row.entities, row.data, row.entityList].find(Array.isArray);
      const one = normalize(row);
      if (one?.isFeed || one?.kind === 'apk' || one?.kind === 'topic' || one?.kind === 'product' || one?.kind === 'user' || !children) {
        return one ? [one] : [];
      }
      const nested = entities(children, depth + 1);
      return nested.length ? nested : [];
    });
  }

  globalThis.FeedUI = {
    channels, hotBoards, digitalTabs, discoverTabs, moreTabs,
    paths, str, idOf, https, mediaUrl, thumbUrl, formatNum, sanitize, normalize, entities, extractHotCapsules, extractTabCards,
    EMOJI_MAP: COOLAPK_EMOJI_MAP, getEmojiUrl, renderCoolapkEmoji
  };
})();
