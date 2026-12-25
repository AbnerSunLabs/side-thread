/* ==========================================================================
   SideThread · X 侧栏 UI 优化交互脚本（离线假数据，零外部请求）
   ========================================================================== */

(() => {
  // --------------------------------------------------------------------------
  // 1. 离线 SVG 示意图素材（替代外部图片，保证本地 file:// 打开高清清晰）
  // --------------------------------------------------------------------------
  function svgUri(svg) {
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.trim());
  }

  const ASSETS = {
    benchChart: svgUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">
        <rect width="640" height="400" fill="#181b22"/>
        <rect x="24" y="24" width="592" height="352" rx="12" fill="#20242e" stroke="#313746"/>
        <text x="48" y="64" fill="#cfd4de" font-family="sans-serif" font-size="18" font-weight="600">Sidebar First-Paint &amp; Scan Density</text>
        <text x="48" y="88" fill="#88909f" font-family="monospace" font-size="13">360px webview · flat timeline vs nested cards</text>
        <line x1="48" y1="112" x2="592" y2="112" stroke="#2c3240"/>
        <text x="48" y="156" fill="#abb2bf" font-family="sans-serif" font-size="14">正文字宽利用率</text>
        <rect x="190" y="140" width="356" height="22" rx="5" fill="#4e596e"/>
        <text x="556" y="156" fill="#cfd4de" font-family="monospace" font-size="13">91%</text>
        <text x="48" y="206" fill="#88909f" font-family="sans-serif" font-size="14">旧版卡片容器</text>
        <rect x="190" y="190" width="252" height="22" rx="5" fill="#2f3543"/>
        <text x="452" y="206" fill="#88909f" font-family="monospace" font-size="13">68%</text>
        <text x="48" y="264" fill="#abb2bf" font-family="sans-serif" font-size="14">顶栏一次触达操作</text>
        <rect x="190" y="248" width="330" height="22" rx="5" fill="#61afef" fill-opacity="0.72"/>
        <text x="530" y="264" fill="#cfd4de" font-family="monospace" font-size="13">1 click</text>
        <text x="48" y="314" fill="#88909f" font-family="sans-serif" font-size="14">旧版悬浮球菜单</text>
        <rect x="190" y="298" width="160" height="22" rx="5" fill="#2f3543"/>
        <text x="360" y="314" fill="#88909f" font-family="monospace" font-size="13">2-3 clicks</text>
      </svg>
    `),
    layoutBefore: svgUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360">
        <rect width="480" height="360" fill="#191c23"/>
        <rect x="30" y="24" width="420" height="312" rx="10" fill="#212630" stroke="#313847"/>
        <rect x="50" y="48" width="380" height="24" rx="5" fill="#2b313e"/>
        <rect x="50" y="88" width="380" height="92" rx="8" fill="#1b1f27" stroke="#2f3544"/>
        <circle cx="76" cy="114" r="14" fill="#465066"/>
        <rect x="100" y="104" width="120" height="10" rx="4" fill="#505a70"/>
        <rect x="100" y="122" width="290" height="8" rx="4" fill="#323949"/>
        <rect x="100" y="138" width="240" height="8" rx="4" fill="#323949"/>
        <rect x="50" y="196" width="380" height="114" rx="8" fill="#1b1f27" stroke="#2f3544"/>
        <rect x="70" y="218" width="340" height="10" rx="4" fill="#3a4254"/>
        <rect x="70" y="238" width="280" height="10" rx="4" fill="#313848"/>
        <text x="50" y="324" fill="#88909f" font-family="monospace" font-size="12">Layout sketch · 360px grid</text>
      </svg>
    `),
    typeContrast: svgUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360">
        <rect width="480" height="360" fill="#1a1d24"/>
        <rect x="28" y="28" width="424" height="304" rx="10" fill="#222630" stroke="#323847"/>
        <text x="52" y="84" fill="#cfd4de" font-family="sans-serif" font-size="22" font-weight="600">Aa 14px · 1.62</text>
        <text x="52" y="120" fill="#88909f" font-family="sans-serif" font-size="14">窄栏阅读不靠花哨色彩，靠克制的字阶与留白。</text>
        <line x1="52" y1="146" x2="428" y2="146" stroke="#303645"/>
        <rect x="52" y="172" width="108" height="36" rx="6" fill="#1a1c22" stroke="#343a45"/>
        <text x="66" y="195" fill="#abb2bf" font-family="monospace" font-size="12">#1a1c22</text>
        <rect x="174" y="172" width="108" height="36" rx="6" fill="#404754"/>
        <text x="188" y="195" fill="#f8fafd" font-family="monospace" font-size="12">#404754</text>
        <rect x="296" y="172" width="108" height="36" rx="6" fill="#61afef" fill-opacity="0.2" stroke="#61afef"/>
        <text x="310" y="195" fill="#61afef" font-family="monospace" font-size="12">#61afef</text>
        <text x="52" y="254" fill="#88909f" font-family="monospace" font-size="12">ylw-dark · VS Code semantic tokens</text>
      </svg>
    `),
    articleCover: svgUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 280">
        <rect width="640" height="280" fill="#1b1f27"/>
        <rect x="0" y="0" width="640" height="280" fill="url(#g)" opacity="0.5"/>
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#2c3342"/>
            <stop offset="100%" stop-color="#181b22"/>
          </linearGradient>
        </defs>
        <rect x="36" y="42" width="144" height="196" rx="8" fill="#15181f" stroke="#3b4354"/>
        <rect x="50" y="60" width="116" height="10" rx="3" fill="#4c5569"/>
        <rect x="50" y="84" width="116" height="44" rx="4" fill="#232834"/>
        <rect x="50" y="140" width="116" height="44" rx="4" fill="#232834"/>
        <rect x="50" y="196" width="84" height="24" rx="4" fill="#2d3444"/>
        <text x="214" y="114" fill="#cfd4de" font-family="sans-serif" font-size="24" font-weight="600">Narrow-First UI</text>
        <text x="214" y="150" fill="#88909f" font-family="sans-serif" font-size="15">为 360px 编辑器侧栏重新思考信息层级</text>
        <text x="214" y="216" fill="#61afef" font-family="monospace" font-size="13">NOTES ON IDE WEBVIEW DESIGN</text>
      </svg>
    `),
    videoPoster: svgUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
        <rect width="640" height="360" fill="#161920"/>
        <rect x="44" y="34" width="552" height="292" rx="10" fill="#1f232d" stroke="#313746"/>
        <circle cx="72" cy="58" r="5" fill="#464e60"/>
        <circle cx="90" cy="58" r="5" fill="#464e60"/>
        <circle cx="108" cy="58" r="5" fill="#464e60"/>
        <rect x="68" y="88" width="150" height="210" rx="6" fill="#181b22" stroke="#2f3543"/>
        <rect x="234" y="88" width="336" height="210" rx="6" fill="#181b22" stroke="#2f3543"/>
        <rect x="84" y="106" width="118" height="12" rx="3" fill="#465066"/>
        <rect x="84" y="132" width="118" height="40" rx="4" fill="#262c38"/>
        <rect x="84" y="184" width="118" height="40" rx="4" fill="#262c38"/>
        <rect x="256" y="114" width="190" height="10" rx="3" fill="#3a4252"/>
        <rect x="256" y="138" width="260" height="10" rx="3" fill="#2d3341"/>
        <rect x="256" y="162" width="220" height="10" rx="3" fill="#2d3341"/>
        <text x="256" y="274" fill="#88909f" font-family="monospace" font-size="13">demo_clip_sidebar_flow.mp4</text>
      </svg>
    `),
    quotePhoto: svgUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 320">
        <rect width="600" height="320" fill="#191c24"/>
        <rect x="26" y="26" width="548" height="268" rx="10" fill="#222631" stroke="#333a49"/>
        <text x="52" y="86" fill="#cfd4de" font-family="monospace" font-size="17">$ git diff --stat x/src/style</text>
        <text x="52" y="128" fill="#98c379" font-family="monospace" font-size="14">+ removed 3 stacked FloatButtons</text>
        <text x="52" y="158" fill="#98c379" font-family="monospace" font-size="14">+ replaced boxed ant-card with hairline feed</text>
        <text x="52" y="188" fill="#61afef" font-family="monospace" font-size="14">+ unified --vscode-* tokens (ylw-dark &amp; light)</text>
        <text x="52" y="246" fill="#88909f" font-family="monospace" font-size="13">4 files changed, much calmer to read</text>
      </svg>
    `),
    sampleUpload1: svgUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
        <rect width="400" height="300" fill="#1d212a"/>
        <rect x="24" y="24" width="352" height="252" rx="10" fill="#252a35" stroke="#394152"/>
        <text x="48" y="96" fill="#cfd4de" font-family="sans-serif" font-size="18" font-weight="600">侧栏实拍截图 #1</text>
        <text x="48" y="132" fill="#88909f" font-family="monospace" font-size="13">SideThread X · 360px preview</text>
      </svg>
    `),
    sampleUpload2: svgUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
        <rect width="400" height="300" fill="#1b2028"/>
        <rect x="24" y="24" width="352" height="252" rx="10" fill="#232936" stroke="#394152"/>
        <text x="48" y="96" fill="#cfd4de" font-family="sans-serif" font-size="18" font-weight="600">配色对比图 #2</text>
        <text x="48" y="132" fill="#61afef" font-family="monospace" font-size="13">ylw-dark vs light tokens</text>
      </svg>
    `),
  };

  // --------------------------------------------------------------------------
  // 2. 用户与时间线假数据
  // --------------------------------------------------------------------------
  const USERS = {
    me: {
      id: "me",
      name: "AbnerSun",
      handle: "abner_dev",
      avatarBg: "#475569",
      bio: "正在打磨 SideThread，在编辑器侧栏里顺手刷点有意思的东西。",
      followingCount: "142",
      followersCount: "1.8k",
      isOwner: true,
      following: false,
      followingIds: ["lin", "kyle", "momo", "chen"],
    },
    kyle: {
      id: "kyle",
      name: "Kyle Vance",
      handle: "kyle_builds",
      avatarBg: "#52607a",
      bio: "Design engineer building calm developer tools & editor extensions.",
      followingCount: "318",
      followersCount: "24.6k",
      following: false,
      followingIds: ["lin", "momo"],
    },
    lin: {
      id: "lin",
      name: "林觉",
      handle: "lin_dev",
      avatarBg: "#3d6b66",
      bio: "前端与 VS Code 插件折腾者，偏好克制、高密度的工具界面。",
      followingCount: "206",
      followersCount: "8.4k",
      following: true,
      followingIds: ["kyle", "chen", "momo"],
    },
    momo: {
      id: "momo",
      name: "莫默 Momo",
      handle: "momo_ux",
      avatarBg: "#6d597a",
      bio: "Product Designer · 专注桌面端效率工具与排版细节。",
      followingCount: "164",
      followersCount: "15.2k",
      following: true,
      followingIds: ["lin", "chen"],
    },
    chen: {
      id: "chen",
      name: "陈屿",
      handle: "chenyu_code",
      avatarBg: "#7a5c4d",
      bio: "TypeScript / Rust / 写点小工具顺便记录日常思考。",
      followingCount: "95",
      followersCount: "3.9k",
      following: true,
      followingIds: ["lin", "kyle"],
    },
    nova: {
      id: "nova",
      name: "Nova Labs",
      handle: "novalabs_io",
      avatarBg: "#495867",
      bio: "Notes on fast local-first interfaces and keyboard workflows.",
      followingCount: "48",
      followersCount: "41.3k",
      following: false,
      followingIds: ["kyle", "momo"],
    },
  };

  let nextId = 200;

  const INITIAL_TWEETS = [
    {
      id: "t1",
      feeds: ["hot"],
      userId: "kyle",
      time: "12分钟前",
      text: "Spent an hour redesigning an IDE sidebar feed for #Cursor and #VSCode. Removing nested card borders and rainbow FABs immediately doubled reading comfort at 360px width. cc @lin_dev",
      translation:
        "花了一小时重新设计 #Cursor 和 #VSCode 的侧栏信息流。去掉嵌套卡片边框和花花绿绿的悬浮球后，360px 宽度下的阅读舒适度直接翻倍。@lin_dev",
      showTranslation: false,
      hasTranslationCache: false,
      isTranslating: false,
      media: [{ type: "image", src: ASSETS.benchChart, caption: "360px 侧栏扫描效率对比" }],
      reposts: 18,
      commentsCount: 2,
      likes: 126,
      liked: false,
      comments: [
        {
          id: "c1",
          userId: "lin",
          time: "8分钟前",
          text: "深有同感，在 360px 里每个卡片多 16px 内外边距，一行就少看四五个字。",
          likes: 11,
          liked: false,
          children: [
            {
              id: "c1_1",
              userId: "kyle",
              time: "5分钟前",
              text: "Exactly. Hairline dividers beat boxed cards in narrow panes.",
              translation: "没错，在窄面板里，细分割线远胜过盒状卡片。",
              showTranslation: false,
              likes: 4,
              liked: false,
            },
          ],
        },
        {
          id: "c2",
          userId: "momo",
          time: "3分钟前",
          text: "把搜索和发帖放到顶栏图标后，视线干净太多了 #Design",
          likes: 7,
          liked: true,
        },
      ],
    },
    {
      id: "t2",
      feeds: ["hot", "latest"],
      userId: "lin",
      time: "28分钟前",
      text: "把编辑器里的 #Webview 插件界面重新理了一遍，总结了四条特别适合窄侧栏的习惯：\n1. 顶栏放高频动作（搜索、发帖、刷新、主页），彻底删掉遮挡正文的悬浮球；\n2. 正文行高控制在 1.6 左右，别用 2.0 把一条短推撑成一整屏；",
      longText:
        "把编辑器里的 #Webview 插件界面重新理了一遍，总结了四条特别适合窄侧栏的习惯：\n1. 顶栏放高频动作（搜索、发帖、刷新、主页），彻底删掉遮挡正文的悬浮球；\n2. 正文行高控制在 1.6 左右，别用 2.0 把一条短推撑成一整屏；\n3. 无图模式做成顶栏一键开关，隐藏后只留一行极轻的占位条，单条想看随时点开；\n4. 所有按钮和边框老老实实走 --vscode-* 语义变量，别让组件库默认蓝和红色取关按钮抢戏。",
      isLongText: true,
      expanded: false,
      media: [
        { type: "image", src: ASSETS.layoutBefore, caption: "360px 侧栏栅格草图" },
        { type: "image", src: ASSETS.typeContrast, caption: "ylw-dark 字阶与配色变量" },
      ],
      reposts: 34,
      commentsCount: 1,
      likes: 215,
      liked: true,
      comments: [
        {
          id: "c3",
          userId: "chen",
          time: "19分钟前",
          text: "第 3 条太实用了，工位上切无图模式瞬间安心。",
          likes: 9,
          liked: false,
        },
      ],
    },
    {
      id: "t3",
      feeds: ["hot", "latest"],
      userId: "momo",
      time: "1小时前",
      text: "引用一下这条改动记录，已关注按钮平时弱化、悬停再提示「取关」这个细节很舒服，不再满屏红按钮了 #侧栏设计",
      quoted: {
        userId: "chen",
        time: "2小时前",
        text: "今晚把 X 侧栏的样式清了一轮：去掉波浪线和多层嵌套卡片，改完以后终于像编辑器原生面板了。",
        image: ASSETS.quotePhoto,
      },
      reposts: 12,
      commentsCount: 1,
      likes: 89,
      liked: false,
      comments: [
        {
          id: "c4",
          userId: "lin",
          time: "41分钟前",
          text: "终于不会一刷时间线满眼红色「取关」了。",
          likes: 5,
          liked: false,
        },
      ],
    },
    {
      id: "t4",
      feeds: ["hot", "latest"],
      userId: "chen",
      time: "2小时前",
      text: "写了一篇关于窄屏信息流排版的短笔记，顺手整理了评论区和二级视图怎么拉开层级 #AI #Design",
      article: {
        id: "art-101",
        title: "为什么编辑器侧栏不该直接搬网页端布局",
        preview:
          "当视口宽度从 1280px 压缩到 360px，卡片嵌套、悬浮球和半透明抽屉会同时制造视觉噪音。通过统一顶栏与实底二级视图，可以让阅读回归安静。",
        cover: ASSETS.articleCover,
      },
      reposts: 27,
      commentsCount: 0,
      likes: 164,
      liked: false,
      comments: [],
    },
    {
      id: "t5",
      feeds: ["hot"],
      userId: "nova",
      time: "3小时前",
      text: "Quick 38-second walkthrough of keyboard-friendly sidebar browsing inside Cursor. Clean transitions, zero layout shift. #Cursor",
      translation:
        "38 秒快速演示在 Cursor 侧栏里顺滑浏览时间线的交互：过渡克制，零布局抖动。#Cursor",
      showTranslation: false,
      hasTranslationCache: false,
      isTranslating: false,
      video: {
        poster: ASSETS.videoPoster,
        duration: "0:38",
        playing: false,
      },
      reposts: 15,
      commentsCount: 0,
      likes: 92,
      liked: false,
      comments: [],
    },
    {
      id: "t6",
      feeds: ["hot", "latest"],
      userId: "kyle",
      retweetedById: "lin",
      time: "5小时前",
      text: "The best complement to an editor theme is a plugin that knows when to stay quiet. Follow the host background, keep icons monochrome, let content breathe.",
      translation:
        "最衬编辑器主题的插件，懂得什么时候保持安静：顺应宿主底色、图标单色克制，让内容本身透气。",
      showTranslation: false,
      hasTranslationCache: false,
      isTranslating: false,
      reposts: 41,
      commentsCount: 1,
      likes: 308,
      liked: false,
      comments: [
        {
          id: "c5",
          userId: "me",
          time: "4小时前",
          text: "深以为然，单色图标配 ylw-dark 舒服太多。",
          likes: 3,
          liked: false,
        },
      ],
    },
    {
      id: "t7",
      feeds: ["latest"],
      userId: "me",
      time: "昨天",
      text: "准备把 SideThread 的 X 侧栏理一遍：去掉悬浮球、走编辑器语义色、保留全部现役能力 #VSCode #侧栏设计",
      reposts: 2,
      commentsCount: 0,
      likes: 16,
      liked: false,
      comments: [],
    },
  ];

  // --------------------------------------------------------------------------
  // 3. 全局状态
  // --------------------------------------------------------------------------
  const state = {
    theme: "ylw-dark",
    activeTab: "hot",
    showImg: true,
    fontSize: 14,
    tweets: INITIAL_TWEETS,
    // 记录每条推文展开的面板："comment" | "repost" | null
    openPanelByTweet: {},
    // 无图模式下，单条推文临时展开媒体
    localMediaReveal: {},
    // 搜索状态
    searchOpen: false,
    searchQuery: "",
    // 个人主页导航栈（支持多层点进他人主页后逐层返回）
    profileStack: [], // [{ userId, tab: "tweets" | "following" }]
    // 发帖抽屉
    composeOpen: false,
    composeImages: [],
    // Toast 定时器
    toastTimer: null,
  };

  // --------------------------------------------------------------------------
  // 4. DOM 引用
  // --------------------------------------------------------------------------
  const el = {
    html: document.documentElement,
    themeToggle: document.getElementById("themeToggle"),
    themeToggleLabel: document.getElementById("themeToggleLabel"),
    sidebarStatus: document.getElementById("sidebarStatus"),
    statusThemeName: document.getElementById("statusThemeName"),
    tabs: Array.from(document.querySelectorAll(".x-tab")),
    btnSearch: document.getElementById("btnSearch"),
    btnCompose: document.getElementById("btnCompose"),
    btnRefresh: document.getElementById("btnRefresh"),
    btnProfile: document.getElementById("btnProfile"),
    btnToggleImg: document.getElementById("btnToggleImg"),
    toggleImgIcon: document.getElementById("toggleImgIcon"),
    toggleImgText: document.getElementById("toggleImgText"),
    btnFontDec: document.getElementById("btnFontDec"),
    btnFontInc: document.getElementById("btnFontInc"),
    fontSizeVal: document.getElementById("fontSizeVal"),
    refreshProgress: document.getElementById("refreshProgress"),
    feedContainer: document.getElementById("feedContainer"),
    feedList: document.getElementById("feedList"),
    feedEnd: document.getElementById("feedEnd"),
    btnBackTop: document.getElementById("btnBackTop"),
    // 搜索
    searchView: document.getElementById("searchView"),
    btnCloseSearch: document.getElementById("btnCloseSearch"),
    searchForm: document.getElementById("searchForm"),
    searchInput: document.getElementById("searchInput"),
    btnClearSearch: document.getElementById("btnClearSearch"),
    searchSuggest: document.getElementById("searchSuggest"),
    searchChips: document.getElementById("searchChips"),
    searchMeta: document.getElementById("searchMeta"),
    searchResults: document.getElementById("searchResults"),
    // 主页
    profileView: document.getElementById("profileView"),
    btnCloseProfile: document.getElementById("btnCloseProfile"),
    profileHeaderName: document.getElementById("profileHeaderName"),
    profileHeaderSub: document.getElementById("profileHeaderSub"),
    profileBody: document.getElementById("profileBody"),
    // 发帖
    composeBackdrop: document.getElementById("composeBackdrop"),
    btnCancelCompose: document.getElementById("btnCancelCompose"),
    btnSubmitCompose: document.getElementById("btnSubmitCompose"),
    composeTextarea: document.getElementById("composeTextarea"),
    composeImages: document.getElementById("composeImages"),
    btnAddSampleImg: document.getElementById("btnAddSampleImg"),
    composeImgCount: document.getElementById("composeImgCount"),
    composeCharCount: document.getElementById("composeCharCount"),
    // Toast & Lightbox
    toast: document.getElementById("xToast"),
    lightbox: document.getElementById("lightbox"),
    lightboxCaption: document.getElementById("lightboxCaption"),
    lightboxStage: document.getElementById("lightboxStage"),
    btnLightboxZoom: document.getElementById("btnLightboxZoom"),
    btnLightboxClose: document.getElementById("btnLightboxClose"),
  };

  // --------------------------------------------------------------------------
  // 5. 通用工具
  // --------------------------------------------------------------------------
  function escapeHtml(str = "") {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatRichText(text = "") {
    const safe = escapeHtml(text);
    return safe
      .replace(
        /#([\w\u4e00-\u9fa5]+)/g,
        '<span class="inline-link" data-action="topic" data-topic="#$1">#$1</span>',
      )
      .replace(
        /@([a-zA-Z0-9_]+)/g,
        '<span class="inline-link" data-action="mention" data-handle="$1">@$1</span>',
      );
  }

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 1800);
  }

  function getUserByHandle(handle) {
    return Object.values(USERS).find((u) => u.handle === handle);
  }

  function getTweetById(id) {
    return state.tweets.find((t) => t.id === id);
  }

  function findCommentRecursive(comments, commentId) {
    for (const c of comments || []) {
      if (c.id === commentId) return c;
      if (c.children) {
        const hit = findCommentRecursive(c.children, commentId);
        if (hit) return hit;
      }
    }
    return null;
  }

  // --------------------------------------------------------------------------
  // 6. 图标片段
  // --------------------------------------------------------------------------
  const ICONS = {
    eye: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1.8 8s2.4-4 6.2-4 6.2 4 6.2 4-2.4 4-6.2 4-6.2-4-6.2-4Z"/><circle cx="8" cy="8" r="1.8"/></svg>`,
    eyeOff: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2.2 2.2 13.8 13.8M6.4 4.3A6.6 6.6 0 0 1 8 4c3.8 0 6.2 4 6.2 4a11 11 0 0 1-2.1 2.4M4.1 5.6A11.3 11.3 0 0 0 1.8 8s2.4 4 6.2 4c.9 0 1.8-.2 2.5-.5" stroke-linecap="round"/></svg>`,
    comment: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2.8 4.2A1.7 1.7 0 0 1 4.5 2.5h7a1.7 1.7 0 0 1 1.7 1.7v5.2a1.7 1.7 0 0 1-1.7 1.7H7.2l-3 2.4v-2.4h-.1a1.3 1.3 0 0 1-1.3-1.3V4.2Z" stroke-linejoin="round"/></svg>`,
    repost: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M11.5 3.5H4.8a1.8 1.8 0 0 0-1.8 1.8v1.5M9.8 1.8l1.9 1.7-1.9 1.7M4.5 12.5h6.7a1.8 1.8 0 0 0 1.8-1.8V9.2M6.2 14.2l-1.9-1.7 1.9-1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    heart: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M8 13.4S2.2 9.8 2.2 5.7A3.2 3.2 0 0 1 8 3.8a3.2 3.2 0 0 1 5.8 1.9C13.8 9.8 8 13.4 8 13.4Z" stroke-linejoin="round"/></svg>`,
    heartFilled: `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 13.6S2 9.9 2 5.7A3.3 3.3 0 0 1 8 3.6a3.3 3.3 0 0 1 6 2.1c0 4.2-6 7.9-6 7.9Z"/></svg>`,
    link: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M6.7 9.3a2.7 2.7 0 0 0 3.8 0l2.1-2.1a2.7 2.7 0 0 0-3.8-3.8L7.6 4.6M9.3 6.7a2.7 2.7 0 0 0-3.8 0L3.4 8.8a2.7 2.7 0 0 0 3.8 3.8l1.2-1.2" stroke-linecap="round"/></svg>`,
    play: `<svg viewBox="0 0 16 16" fill="currentColor" width="16" height="16"><path d="M5 3.4 12.6 8 5 12.6V3.4Z"/></svg>`,
    translate: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" width="12" height="12"><path d="M2.5 4h7M6 2.5V4m2 0c-.5 2.4-2.1 4.6-4.8 5.8M4.5 6.2c.8 1.4 2.1 2.7 3.7 3.6M8.8 13.5l2.5-6.5 2.5 6.5M9.6 11.4h3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  };

  // --------------------------------------------------------------------------
  // 7. 推文与评论渲染
  // --------------------------------------------------------------------------
  function renderFollowButton(user) {
    if (!user || user.isOwner) return "";
    if (user.following) {
      return `
        <button type="button" class="follow-btn is-following" data-action="toggle-follow" data-userid="${user.id}">
          <span class="label-following">已关注</span>
          <span class="label-unfollow">取关</span>
        </button>
      `;
    }
    return `
      <button type="button" class="follow-btn" data-action="toggle-follow" data-userid="${user.id}">
        关注
      </button>
    `;
  }

  function renderMedia(tweet, scope) {
    const revealKey = `${scope}:${tweet.id}`;
    const localRevealed = !!state.localMediaReveal[revealKey];
    const shouldShow = state.showImg || localRevealed;

    if (tweet.media && tweet.media.length > 0) {
      if (!shouldShow) {
        return `
          <button type="button" class="media-hidden-bar" data-action="reveal-media" data-reveal-key="${revealKey}">
            <span>已隐藏 ${tweet.media.length} 张图片</span>
            <span>点击查看</span>
          </button>
        `;
      }
      const countClass = `count-${Math.min(tweet.media.length, 4)}`;
      return `
        <div class="media-grid ${countClass}">
          ${tweet.media
            .map(
              (m, idx) => `
            <span class="media-card" data-action="preview-img" data-src="${m.src}" data-caption="${escapeHtml(m.caption || `图片 ${idx + 1}`)}">
              <img src="${m.src}" alt="${escapeHtml(m.caption || "推文图片")}" />
            </span>
          `,
            )
            .join("")}
        </div>
        ${
          !state.showImg
            ? `<button type="button" class="media-collapse-btn" data-action="hide-media" data-reveal-key="${revealKey}">收起图片</button>`
            : ""
        }
      `;
    }

    if (tweet.video) {
      if (!shouldShow) {
        return `
          <button type="button" class="media-hidden-bar" data-action="reveal-media" data-reveal-key="${revealKey}">
            <span>已隐藏视频 · ${tweet.video.duration}</span>
            <span>点击查看</span>
          </button>
        `;
      }
      if (tweet.video.playing) {
        return `
          <div class="video-box" data-action="toggle-video" data-id="${tweet.id}">
            <div class="video-playing-stage">
              <div style="font-size:11.5px;color:#88909f;">正在播放示例视频 · ${tweet.video.duration}</div>
              <div class="video-playing-bars">
                <span></span><span></span><span></span><span></span><span></span>
              </div>
              <div class="video-playing-controls">
                <span>0:14 / ${tweet.video.duration}</span>
                <span>点击暂停</span>
              </div>
            </div>
          </div>
          ${
            !state.showImg
              ? `<button type="button" class="media-collapse-btn" data-action="hide-media" data-reveal-key="${revealKey}">收起视频</button>`
              : ""
          }
        `;
      }
      return `
        <div class="video-box" data-action="toggle-video" data-id="${tweet.id}">
          <img src="${tweet.video.poster}" alt="视频封面" />
          <div class="video-play-overlay">
            <span class="video-play-circle">${ICONS.play}</span>
          </div>
          <span class="video-duration">${tweet.video.duration}</span>
        </div>
        ${
          !state.showImg
            ? `<button type="button" class="media-collapse-btn" data-action="hide-media" data-reveal-key="${revealKey}">收起视频</button>`
            : ""
        }
      `;
    }

    return "";
  }

  function renderArticle(tweet) {
    if (!tweet.article) return "";
    return `
      <div class="article-card" data-action="open-article" data-title="${escapeHtml(tweet.article.title)}">
        ${state.showImg ? `<img class="article-cover" src="${tweet.article.cover}" alt="文章封面" />` : ""}
        <div class="article-body">
          <div class="article-title">${escapeHtml(tweet.article.title)}</div>
          <div class="article-excerpt">${escapeHtml(tweet.article.preview)}</div>
          <div class="article-foot">阅读全文 ↗</div>
        </div>
      </div>
    `;
  }

  function renderQuote(tweet) {
    if (!tweet.quoted) return "";
    const qUser = USERS[tweet.quoted.userId];
    return `
      <div class="quote-card">
        <div class="quote-head">
          <span class="avatar avatar-xs" style="background:${qUser.avatarBg}" data-action="open-user" data-userid="${qUser.id}">${escapeHtml(qUser.name.slice(0, 1))}</span>
          <span class="author-name" data-action="open-user" data-userid="${qUser.id}">${escapeHtml(qUser.name)}</span>
          <span class="author-time">· ${escapeHtml(tweet.quoted.time)}</span>
        </div>
        <div class="quote-text">${formatRichText(tweet.quoted.text)}</div>
        ${
          tweet.quoted.image && state.showImg
            ? `<div class="media-grid count-1" style="margin-top:7px;"><span class="media-card" data-action="preview-img" data-src="${tweet.quoted.image}" data-caption="引用推文图片"><img src="${tweet.quoted.image}" alt="引用推文图片" /></span></div>`
            : ""
        }
      </div>
    `;
  }

  function renderCommentNode(tweetId, c) {
    const u = USERS[c.userId];
    const hasTrans = !!c.translation;
    return `
      <div class="comment-item">
        <span class="avatar avatar-sm" style="background:${u.avatarBg}" data-action="open-user" data-userid="${u.id}">${escapeHtml(u.name.slice(0, 1))}</span>
        <div class="comment-main">
          <div class="comment-head">
            <span class="author-name" data-action="open-user" data-userid="${u.id}">${escapeHtml(u.name)}</span>
            <span class="author-time">${escapeHtml(c.time)}</span>
          </div>
          <div class="comment-body">
            ${
              c.showTranslation
                ? `<div class="translation-banner"><span>翻译自 Grok</span><button type="button" class="text-tool-btn primary-link" data-action="toggle-comment-trans" data-tweet-id="${tweetId}" data-comment-id="${c.id}">显示原文</button></div><div class="translation-text">${formatRichText(c.translation)}</div>`
                : formatRichText(c.text)
            }
          </div>
          <div class="comment-foot">
            <button type="button" class="comment-like-btn ${c.liked ? "liked" : ""}" data-action="like-comment" data-tweet-id="${tweetId}" data-comment-id="${c.id}">
              ${c.liked ? ICONS.heartFilled : ICONS.heart}
              <span>${c.likes}</span>
            </button>
            ${
              hasTrans && !c.showTranslation
                ? `<button type="button" class="text-tool-btn" data-action="toggle-comment-trans" data-tweet-id="${tweetId}" data-comment-id="${c.id}">翻译</button>`
                : ""
            }
          </div>
          ${
            c.children && c.children.length > 0
              ? `<div class="comment-children">${c.children.map((child) => renderCommentNode(tweetId, child)).join("")}</div>`
              : ""
          }
        </div>
      </div>
    `;
  }

  function renderInlinePanel(tweet, scope) {
    const panelKey = `${scope}:${tweet.id}`;
    const activePanel = state.openPanelByTweet[panelKey];
    if (!activePanel) return "";

    if (activePanel === "repost") {
      return `
        <div class="inline-panel">
          <form class="inline-composer" data-action="submit-repost" data-id="${tweet.id}" data-panel-key="${panelKey}">
            <textarea class="inline-textarea" name="repostText" rows="2" maxlength="200" placeholder="顺手加一句转发评语（可留空直接转发）…"></textarea>
            <div class="inline-composer-bar">
              <span class="inline-hint">转发到你的时间线</span>
              <div class="inline-composer-btns">
                <button type="button" class="btn btn-ghost btn-sm" data-action="close-panel" data-panel-key="${panelKey}">取消</button>
                <button type="submit" class="btn btn-primary btn-sm">转发</button>
              </div>
            </div>
          </form>
        </div>
      `;
    }

    if (activePanel === "comment") {
      return `
        <div class="inline-panel">
          <form class="inline-composer" data-action="submit-comment" data-id="${tweet.id}" data-panel-key="${panelKey}">
            <textarea class="inline-textarea" name="commentText" rows="2" maxlength="140" placeholder="写下你的评论…"></textarea>
            <div class="inline-composer-bar">
              <span class="inline-hint">共 ${tweet.comments.length} 条评论</span>
              <div class="inline-composer-btns">
                <button type="button" class="btn btn-ghost btn-sm" data-action="close-panel" data-panel-key="${panelKey}">收起</button>
                <button type="submit" class="btn btn-primary btn-sm">评论</button>
              </div>
            </div>
          </form>
          ${
            tweet.comments.length > 0
              ? `<div class="comment-list">${tweet.comments.map((c) => renderCommentNode(tweet.id, c)).join("")}</div>`
              : `<div class="empty-state" style="padding:16px 8px 6px;">还没有评论，来说第一句</div>`
          }
        </div>
      `;
    }

    return "";
  }

  function renderTweetCard(tweet, { scope = "feed", showFollow = true } = {}) {
    const user = USERS[tweet.userId];
    const retweetUser = tweet.retweetedById ? USERS[tweet.retweetedById] : null;
    const panelKey = `${scope}:${tweet.id}`;
    const activePanel = state.openPanelByTweet[panelKey];

    const bodyText =
      tweet.isLongText && tweet.expanded && tweet.longText
        ? tweet.longText
        : tweet.text;

    const canTranslate = !!tweet.translation;
    const textTools = [];

    if (tweet.isLongText && !tweet.showTranslation) {
      textTools.push(`
        <button type="button" class="text-tool-btn primary-link" data-action="toggle-expand" data-id="${tweet.id}">
          ${tweet.expanded ? "收起全文" : "展开全文"}
        </button>
      `);
    }

    if (canTranslate && !tweet.showTranslation) {
      textTools.push(`
        <button type="button" class="text-tool-btn" data-action="translate-tweet" data-id="${tweet.id}">
          ${ICONS.translate}
          <span>${tweet.isTranslating ? "翻译中…" : tweet.hasTranslationCache ? "显示翻译" : "翻译"}</span>
        </button>
      `);
    }

    return `
      <article class="tweet-item" data-tweet-id="${tweet.id}">
        ${
          retweetUser
            ? `
          <div class="tweet-retweet-meta">
            ${ICONS.repost}
            <span class="tweet-retweet-author" data-action="open-user" data-userid="${retweetUser.id}">${escapeHtml(retweetUser.name)}</span>
            <span>转发了</span>
          </div>
        `
            : ""
        }

        <div class="tweet-head">
          <div class="tweet-author-wrap">
            <span class="avatar" style="background:${user.avatarBg}" data-action="open-user" data-userid="${user.id}">${escapeHtml(user.name.slice(0, 1))}</span>
            <div class="author-meta">
              <div class="author-line">
                <span class="author-name" data-action="open-user" data-userid="${user.id}">${escapeHtml(user.name)}</span>
                <span class="author-handle">@${escapeHtml(user.handle)}</span>
                <span class="author-time">· ${escapeHtml(tweet.time)}</span>
              </div>
            </div>
          </div>
          ${showFollow ? renderFollowButton(user) : ""}
        </div>

        <div class="tweet-body">
          ${
            tweet.showTranslation
              ? `<div class="translation-banner"><span>翻译自 Grok</span><button type="button" class="text-tool-btn primary-link" data-action="clear-translation" data-id="${tweet.id}">显示原文</button></div><div class="translation-text">${formatRichText(tweet.translation)}</div>`
              : `<div class="tweet-text">${formatRichText(bodyText)}</div>`
          }
        </div>

        ${textTools.length > 0 ? `<div class="tweet-text-tools">${textTools.join("")}</div>` : ""}

        ${renderMedia(tweet, scope)}
        ${renderArticle(tweet)}
        ${renderQuote(tweet)}

        <div class="tweet-actions">
          <button
            type="button"
            class="action-btn ${activePanel === "comment" ? "active" : ""}"
            data-action="toggle-panel"
            data-panel="comment"
            data-panel-key="${panelKey}"
            title="查看或发表评论"
          >
            ${ICONS.comment}
            <span>${tweet.commentsCount}</span>
          </button>

          <button
            type="button"
            class="action-btn ${activePanel === "repost" ? "active" : ""}"
            data-action="toggle-panel"
            data-panel="repost"
            data-panel-key="${panelKey}"
            title="转发或引用"
          >
            ${ICONS.repost}
            <span>${tweet.reposts}</span>
          </button>

          <button
            type="button"
            class="action-btn ${tweet.liked ? "liked" : ""}"
            data-action="toggle-like"
            data-id="${tweet.id}"
            title="${tweet.liked ? "取消点赞" : "点赞"}"
          >
            ${tweet.liked ? ICONS.heartFilled : ICONS.heart}
            <span>${tweet.likes}</span>
          </button>

          <button
            type="button"
            class="action-btn"
            data-action="copy-link"
            data-id="${tweet.id}"
            title="复制推文链接"
          >
            ${ICONS.link}
          </button>
        </div>

        ${renderInlinePanel(tweet, scope)}
      </article>
    `;
  }

  // --------------------------------------------------------------------------
  // 8. 视图渲染：主时间线 / 搜索 / 个人主页 / 发帖 / 工具栏
  // --------------------------------------------------------------------------
  function renderUtilityBar() {
    el.toggleImgIcon.innerHTML = state.showImg ? ICONS.eye : ICONS.eyeOff;
    el.toggleImgText.textContent = state.showImg ? "显示图片" : "无图模式";
    el.btnToggleImg.setAttribute("aria-pressed", String(!state.showImg));

    el.html.style.setProperty("--app-font-size", `${state.fontSize}px`);
    el.fontSizeVal.textContent = String(state.fontSize);
    el.btnFontDec.disabled = state.fontSize <= 12;
    el.btnFontInc.disabled = state.fontSize >= 18;
  }

  function renderFeed() {
    const visibleTweets = state.tweets.filter((t) => {
      if (state.activeTab === "hot") return t.feeds.includes("hot");
      // 正在关注：显示标为 latest 或当前已关注作者/自己的推文
      const u = USERS[t.userId];
      return t.feeds.includes("latest") || u.following || u.isOwner;
    });

    if (visibleTweets.length === 0) {
      el.feedList.innerHTML = `<div class="empty-state">当前时间线暂无推文</div>`;
      el.feedEnd.textContent = "";
      return;
    }

    el.feedList.innerHTML = visibleTweets
      .map((t) => renderTweetCard(t, { scope: "feed", showFollow: true }))
      .join("");
    el.feedEnd.textContent = `已经到底了 · 共 ${visibleTweets.length} 条`;
  }

  function renderSearch() {
    el.searchView.hidden = !state.searchOpen;
    if (!state.searchOpen) return;

    const q = state.searchQuery.trim();
    el.searchInput.value = state.searchQuery;
    el.btnClearSearch.hidden = !state.searchQuery;

    const hotTopics = ["#Cursor", "#Webview", "#Design", "#AI", "#侧栏设计", "VSCode"];
    el.searchChips.innerHTML = hotTopics
      .map(
        (topic) =>
          `<button type="button" class="topic-chip" data-action="quick-search" data-topic="${escapeHtml(topic)}">${escapeHtml(topic)}</button>`,
      )
      .join("");

    if (!q) {
      el.searchSuggest.hidden = false;
      el.searchMeta.hidden = true;
      el.searchResults.innerHTML = "";
      return;
    }

    el.searchSuggest.hidden = true;
    const lower = q.toLowerCase();
    const matches = state.tweets.filter((t) => {
      const u = USERS[t.userId];
      const hay = [
        t.text,
        t.longText,
        t.translation,
        t.article?.title,
        t.quoted?.text,
        u.name,
        u.handle,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(lower);
    });

    el.searchMeta.hidden = false;
    el.searchMeta.textContent = `「${q}」共找到 ${matches.length} 条相关推文`;

    if (matches.length === 0) {
      el.searchResults.innerHTML = `<div class="empty-state">没有找到匹配「${escapeHtml(q)}」的推文</div>`;
      return;
    }

    el.searchResults.innerHTML = matches
      .map((t) => renderTweetCard(t, { scope: "search", showFollow: false }))
      .join("");
  }

  function renderProfile() {
    const current = state.profileStack[state.profileStack.length - 1];
    el.profileView.hidden = !current;
    if (!current) return;

    const user = USERS[current.userId];
    const userTweets = state.tweets.filter((t) => t.userId === user.id);
    const followingUsers = (user.followingIds || []).map((id) => USERS[id]).filter(Boolean);

    el.profileHeaderName.textContent = user.name;
    el.profileHeaderSub.textContent = `${userTweets.length} 条推文`;

    const tabContent =
      current.tab === "tweets"
        ? userTweets.length > 0
          ? userTweets
              .map((t) => renderTweetCard(t, { scope: "profile", showFollow: false }))
              .join("")
          : `<div class="empty-state">暂无推文</div>`
        : followingUsers.length > 0
          ? followingUsers
              .map(
                (fu) => `
              <div class="user-row" data-action="open-user" data-userid="${fu.id}">
                <span class="avatar" style="background:${fu.avatarBg}">${escapeHtml(fu.name.slice(0, 1))}</span>
                <div class="user-row-info">
                  <div class="author-line">
                    <span class="author-name">${escapeHtml(fu.name)}</span>
                    <span class="author-handle">@${escapeHtml(fu.handle)}</span>
                  </div>
                  <div class="user-row-bio">${escapeHtml(fu.bio)}</div>
                </div>
                ${renderFollowButton(fu)}
              </div>
            `,
              )
              .join("")
          : `<div class="empty-state">暂无关注列表</div>`;

    el.profileBody.innerHTML = `
      <div class="profile-card">
        <div class="profile-top">
          <div class="profile-identity">
            <span class="avatar avatar-lg" style="background:${user.avatarBg}">${escapeHtml(user.name.slice(0, 1))}</span>
            <div>
              <div class="profile-name-row">
                <span class="profile-name">${escapeHtml(user.name)}</span>
                ${user.isOwner ? `<span class="owner-badge">本账号</span>` : ""}
              </div>
              <div class="profile-handle">@${escapeHtml(user.handle)}</div>
            </div>
          </div>
          ${renderFollowButton(user)}
        </div>

        <div class="profile-bio">${escapeHtml(user.bio)}</div>

        <div class="profile-stats">
          <button type="button" class="profile-stat-btn" data-action="profile-tab" data-tab="following">
            <span class="profile-stat-num">${escapeHtml(user.followingCount)}</span>正在关注
          </button>
          <span><span class="profile-stat-num">${escapeHtml(user.followersCount)}</span>粉丝</span>
        </div>
      </div>

      <div class="profile-subtabs">
        <button type="button" class="profile-subtab ${current.tab === "tweets" ? "active" : ""}" data-action="profile-tab" data-tab="tweets">推文</button>
        <button type="button" class="profile-subtab ${current.tab === "following" ? "active" : ""}" data-action="profile-tab" data-tab="following">关注</button>
      </div>

      <div>${tabContent}</div>
    `;
  }

  function renderCompose() {
    el.composeBackdrop.hidden = !state.composeOpen;
    if (!state.composeOpen) return;

    const text = el.composeTextarea.value;
    el.composeCharCount.textContent = `${text.length} / 1000`;
    el.btnSubmitCompose.disabled = !text.trim();
    el.composeImgCount.textContent = `(${state.composeImages.length}/4)`;
    el.btnAddSampleImg.disabled = state.composeImages.length >= 4;

    el.composeImages.innerHTML = state.composeImages
      .map(
        (img, idx) => `
        <div class="compose-img-thumb">
          <img src="${img.src}" alt="待上传图片" />
          <button type="button" class="compose-img-remove" data-action="remove-compose-img" data-idx="${idx}" title="移除">×</button>
        </div>
      `,
      )
      .join("");
  }

  function renderAll() {
    renderUtilityBar();
    renderFeed();
    renderSearch();
    renderProfile();
    renderCompose();
  }

  // --------------------------------------------------------------------------
  // 9. 事件与交互逻辑
  // --------------------------------------------------------------------------

  // 主题切换（ylw-dark <-> 浅色）
  el.themeToggle.addEventListener("click", () => {
    state.theme = state.theme === "ylw-dark" ? "light" : "ylw-dark";
    el.html.setAttribute("data-theme", state.theme);
    const isLight = state.theme === "light";
    el.themeToggleLabel.textContent = isLight ? "切回 ylw-dark" : "切换浅色";
    el.sidebarStatus.textContent = isLight ? "light" : "ylw-dark";
    el.statusThemeName.textContent = isLight ? "Light Modern" : "ylw-dark";
  });

  // 顶栏 Tab 切换
  el.tabs.forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => {
      const nextTab = tabBtn.dataset.tab;
      if (state.activeTab === nextTab) return;
      state.activeTab = nextTab;
      el.tabs.forEach((b) => {
        const active = b.dataset.tab === nextTab;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      el.feedContainer.scrollTop = 0;
      renderFeed();
    });
  });

  // 顶栏动作：搜索 / 发帖 / 刷新 / 个人主页
  function openSearch(initialKeyword = "") {
    state.searchOpen = true;
    state.searchQuery = initialKeyword;
    renderSearch();
    setTimeout(() => el.searchInput.focus(), 40);
  }

  function openProfile(userId) {
    const top = state.profileStack[state.profileStack.length - 1];
    if (top && top.userId === userId) return;
    state.profileStack.push({ userId, tab: "tweets" });
    renderProfile();
    el.profileBody.scrollTop = 0;
  }

  el.btnSearch.addEventListener("click", () => openSearch(""));

  el.btnCloseSearch.addEventListener("click", () => {
    state.searchOpen = false;
    state.searchQuery = "";
    renderSearch();
  });

  el.searchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    state.searchQuery = el.searchInput.value;
    renderSearch();
  });

  el.searchInput.addEventListener("input", () => {
    state.searchQuery = el.searchInput.value;
    el.btnClearSearch.hidden = !state.searchQuery;
    if (!state.searchQuery.trim()) renderSearch();
  });

  el.btnClearSearch.addEventListener("click", () => {
    state.searchQuery = "";
    renderSearch();
    el.searchInput.focus();
  });

  el.btnProfile.addEventListener("click", () => openProfile("me"));

  el.btnCloseProfile.addEventListener("click", () => {
    state.profileStack.pop();
    renderProfile();
  });

  el.btnCompose.addEventListener("click", () => {
    state.composeOpen = true;
    renderCompose();
    setTimeout(() => el.composeTextarea.focus(), 40);
  });

  function closeCompose() {
    state.composeOpen = false;
    el.composeTextarea.value = "";
    state.composeImages = [];
    renderCompose();
  }

  el.btnCancelCompose.addEventListener("click", closeCompose);
  el.composeBackdrop.addEventListener("click", (e) => {
    if (e.target === el.composeBackdrop) closeCompose();
  });

  el.composeTextarea.addEventListener("input", renderCompose);

  const SAMPLE_POOL = [
    { src: ASSETS.sampleUpload1, caption: "侧栏实拍截图 #1" },
    { src: ASSETS.sampleUpload2, caption: "配色对比图 #2" },
    { src: ASSETS.layoutBefore, caption: "360px 布局草图" },
    { src: ASSETS.typeContrast, caption: "排版字阶参考" },
  ];

  el.btnAddSampleImg.addEventListener("click", () => {
    if (state.composeImages.length >= 4) return;
    const sample = SAMPLE_POOL[state.composeImages.length % SAMPLE_POOL.length];
    state.composeImages.push({ type: "image", ...sample });
    renderCompose();
  });

  el.btnSubmitCompose.addEventListener("click", () => {
    const content = el.composeTextarea.value.trim();
    if (!content) return;
    const newTweet = {
      id: `t${++nextId}`,
      feeds: ["hot", "latest"],
      userId: "me",
      time: "刚刚",
      text: content,
      media: state.composeImages.slice(),
      reposts: 0,
      commentsCount: 0,
      likes: 0,
      liked: false,
      comments: [],
    };
    state.tweets.unshift(newTweet);
    closeCompose();
    el.feedContainer.scrollTo({ top: 0, behavior: "smooth" });
    renderAll();
    showToast("推文已发布");
  });

  // 刷新时间线
  el.btnRefresh.addEventListener("click", () => {
    if (el.btnRefresh.classList.contains("is-spinning")) return;
    el.btnRefresh.classList.add("is-spinning");
    el.refreshProgress.classList.add("active");
    setTimeout(() => {
      el.btnRefresh.classList.remove("is-spinning");
      el.refreshProgress.classList.remove("active");
      el.feedContainer.scrollTo({ top: 0, behavior: "smooth" });
      showToast("已刷新当前时间线");
    }, 520);
  });

  // 显隐图片（无图模式）
  el.btnToggleImg.addEventListener("click", () => {
    state.showImg = !state.showImg;
    state.localMediaReveal = {};
    renderAll();
    showToast(state.showImg ? "已恢复显示图片" : "已开启无图模式");
  });

  // 字号调整
  el.btnFontDec.addEventListener("click", () => {
    if (state.fontSize <= 12) return;
    state.fontSize -= 1;
    renderUtilityBar();
  });

  el.btnFontInc.addEventListener("click", () => {
    if (state.fontSize >= 18) return;
    state.fontSize += 1;
    renderUtilityBar();
  });

  // 滚动检测与单颗回顶
  el.feedContainer.addEventListener("scroll", () => {
    el.btnBackTop.hidden = el.feedContainer.scrollTop < 140;
  });

  el.btnBackTop.addEventListener("click", () => {
    el.feedContainer.scrollTo({ top: 0, behavior: "smooth" });
  });

  // 灯箱预览
  function openLightbox(src, caption) {
    el.lightboxCaption.textContent = caption || "图片预览";
    el.lightboxStage.innerHTML = `<img src="${src}" alt="${escapeHtml(caption || "图片预览")}" id="lightboxImg" />`;
    el.btnLightboxZoom.textContent = "放大";
    el.lightbox.hidden = false;
  }

  el.btnLightboxClose.addEventListener("click", () => {
    el.lightbox.hidden = true;
  });

  el.lightbox.addEventListener("click", (e) => {
    if (e.target === el.lightboxStage) el.lightbox.hidden = true;
  });

  el.btnLightboxZoom.addEventListener("click", () => {
    const img = document.getElementById("lightboxImg");
    if (!img) return;
    const zoomed = img.classList.toggle("zoomed");
    el.btnLightboxZoom.textContent = zoomed ? "还原" : "放大";
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!el.lightbox.hidden) {
      el.lightbox.hidden = true;
    } else if (state.composeOpen) {
      closeCompose();
    } else if (state.profileStack.length > 0) {
      state.profileStack.pop();
      renderProfile();
    } else if (state.searchOpen) {
      state.searchOpen = false;
      renderSearch();
    }
  });

  // --------------------------------------------------------------------------
  // 10. 统一事件委托（覆盖主时间线、搜索结果、个人主页、发帖图片）
  // --------------------------------------------------------------------------
  document.getElementById("xWebview").addEventListener("click", (e) => {
    const target = e.target.closest("[data-action]");
    if (!target) return;

    const action = target.dataset.action;

    if (action === "open-user") {
      e.stopPropagation();
      openProfile(target.dataset.userid);
      return;
    }

    if (action === "mention") {
      e.stopPropagation();
      const user = getUserByHandle(target.dataset.handle);
      if (user) openProfile(user.id);
      else showToast(`未找到用户 @${target.dataset.handle}`);
      return;
    }

    if (action === "topic") {
      e.stopPropagation();
      openSearch(target.dataset.topic);
      return;
    }

    if (action === "quick-search") {
      state.searchQuery = target.dataset.topic;
      renderSearch();
      return;
    }

    if (action === "toggle-follow") {
      e.stopPropagation();
      const user = USERS[target.dataset.userid];
      if (!user || user.isOwner) return;
      user.following = !user.following;
      if (user.following) {
        if (!USERS.me.followingIds.includes(user.id)) {
          USERS.me.followingIds.unshift(user.id);
        }
        showToast(`已关注 ${user.name}`);
      } else {
        USERS.me.followingIds = USERS.me.followingIds.filter((id) => id !== user.id);
        showToast(`已取消关注 ${user.name}`);
      }
      renderAll();
      return;
    }

    if (action === "toggle-expand") {
      const tweet = getTweetById(target.dataset.id);
      if (!tweet) return;
      tweet.expanded = !tweet.expanded;
      renderAll();
      return;
    }

    if (action === "translate-tweet") {
      const tweet = getTweetById(target.dataset.id);
      if (!tweet || tweet.isTranslating) return;
      if (tweet.hasTranslationCache) {
        tweet.showTranslation = true;
        renderAll();
        return;
      }
      tweet.isTranslating = true;
      renderAll();
      setTimeout(() => {
        tweet.isTranslating = false;
        tweet.hasTranslationCache = true;
        tweet.showTranslation = true;
        renderAll();
      }, 260);
      return;
    }

    if (action === "clear-translation") {
      const tweet = getTweetById(target.dataset.id);
      if (!tweet) return;
      tweet.showTranslation = false;
      renderAll();
      return;
    }

    if (action === "toggle-like") {
      const tweet = getTweetById(target.dataset.id);
      if (!tweet) return;
      tweet.liked = !tweet.liked;
      tweet.likes += tweet.liked ? 1 : -1;
      renderAll();
      return;
    }

    if (action === "copy-link") {
      const tweet = getTweetById(target.dataset.id);
      const user = tweet ? USERS[tweet.userId] : null;
      const fakeUrl = user
        ? `https://x.com/${user.handle}/status/${tweet.id}`
        : "https://x.com";
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(fakeUrl).catch(() => {});
      }
      showToast("已复制推文链接");
      return;
    }

    if (action === "toggle-panel") {
      const key = target.dataset.panelKey;
      const panel = target.dataset.panel;
      state.openPanelByTweet[key] =
        state.openPanelByTweet[key] === panel ? null : panel;
      renderAll();
      return;
    }

    if (action === "close-panel") {
      state.openPanelByTweet[target.dataset.panelKey] = null;
      renderAll();
      return;
    }

    if (action === "reveal-media") {
      state.localMediaReveal[target.dataset.revealKey] = true;
      renderAll();
      return;
    }

    if (action === "hide-media") {
      state.localMediaReveal[target.dataset.revealKey] = false;
      renderAll();
      return;
    }

    if (action === "preview-img") {
      openLightbox(target.dataset.src, target.dataset.caption);
      return;
    }

    if (action === "toggle-video") {
      const tweet = getTweetById(target.dataset.id);
      if (!tweet?.video) return;
      tweet.video.playing = !tweet.video.playing;
      renderAll();
      return;
    }

    if (action === "open-article") {
      showToast(`预览模式：将打开文章「${target.dataset.title}」`);
      return;
    }

    if (action === "like-comment") {
      const tweet = getTweetById(target.dataset.tweetId);
      const c = findCommentRecursive(tweet?.comments, target.dataset.commentId);
      if (!c) return;
      c.liked = !c.liked;
      c.likes += c.liked ? 1 : -1;
      renderAll();
      return;
    }

    if (action === "toggle-comment-trans") {
      const tweet = getTweetById(target.dataset.tweetId);
      const c = findCommentRecursive(tweet?.comments, target.dataset.commentId);
      if (!c) return;
      c.showTranslation = !c.showTranslation;
      renderAll();
      return;
    }

    if (action === "profile-tab") {
      const current = state.profileStack[state.profileStack.length - 1];
      if (!current) return;
      current.tab = target.dataset.tab;
      renderProfile();
      return;
    }

    if (action === "remove-compose-img") {
      const idx = Number(target.dataset.idx);
      state.composeImages.splice(idx, 1);
      renderCompose();
      return;
    }
  });

  // 行内评论 & 转发提交
  document.getElementById("xWebview").addEventListener("submit", (e) => {
    const form = e.target.closest("form[data-action]");
    if (!form) return;
    e.preventDefault();

    const action = form.dataset.action;
    const tweet = getTweetById(form.dataset.id);
    if (!tweet) return;

    if (action === "submit-comment") {
      const input = form.querySelector("textarea");
      const text = input.value.trim();
      if (!text) {
        showToast("请输入评论内容");
        return;
      }
      tweet.comments.unshift({
        id: `c${++nextId}`,
        userId: "me",
        time: "刚刚",
        text,
        likes: 0,
        liked: false,
      });
      tweet.commentsCount += 1;
      renderAll();
      showToast("评论已发送");
      return;
    }

    if (action === "submit-repost") {
      const input = form.querySelector("textarea");
      const comment = input.value.trim();
      tweet.reposts += 1;
      const originUser = USERS[tweet.userId];
      if (comment) {
        state.tweets.unshift({
          id: `t${++nextId}`,
          feeds: ["hot", "latest"],
          userId: "me",
          time: "刚刚",
          text: comment,
          quoted: {
            userId: originUser.id,
            time: tweet.time,
            text: tweet.text,
          },
          reposts: 0,
          commentsCount: 0,
          likes: 0,
          liked: false,
          comments: [],
        });
      }
      state.openPanelByTweet[form.dataset.panelKey] = null;
      renderAll();
      showToast(comment ? "已引用转发到时间线" : "已转发");
    }
  });

  // 初始渲染
  renderAll();
})();
