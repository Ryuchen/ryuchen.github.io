/*!
 * Sweet House 全站搜索（Pagefind ⌘K）
 * 原生 ES6 · 零依赖 · 安全渲染：结果一律经 textContent / DOM 构建，绝不 innerHTML，不执行任何脚本。
 *
 * 挂载点：themes/ryu/layouts/partials/search-modal.html（#sh-search-modal）
 * 交互：Cmd+K / Ctrl+K 或点击 .sh-search-trigger 呼出；Esc / 点击遮罩关闭；
 *       ↑↓ 高亮结果，Enter 跳转；输入防抖 200ms。
 * 索引：动态 import data-pagefind-url（默认 /pagefind/pagefind.js）。
 *       本地预览未运行 pagefind 时优雅提示，不报错、不阻塞页面。
 */
(() => {
  'use strict';

  // ---------- 常量 ----------
  const TRIGGER_SELECTOR = '.sh-search-trigger';
  const DEBOUNCE_MS = 200;
  const MAX_RESULTS = 8;
  const EXCERPT_MAX = 160;
  const HIGHLIGHT_MAX = 5; // 单字段最多高亮的匹配数，避免超长文本卡顿
  const MISSING_INDEX_MSG = '搜索索引尚未构建，线上 Actions 发布后自动启用';
  const STYLE_ID = 'sh-search-styles';

  const modal = document.getElementById('sh-search-modal');
  if (!modal) return;

  const maskEl = modal.querySelector('[data-sh-search-mask]');
  const formEl = modal.querySelector('[data-sh-search-form]');
  const inputEl = modal.querySelector('[data-sh-search-input]');
  const statusEl = modal.querySelector('[data-sh-search-status]');
  const listEl = modal.querySelector('[data-sh-search-results]');
  const pfUrl = modal.getAttribute('data-pagefind-url') || '/pagefind/pagefind.js';

  // ---------- 状态 ----------
  let isOpen = false;
  let lastFocused = null;
  let prevOverflow = '';
  let searchApi = null;    // 初始化完成的 Pagefind 实例
  let initPromise = null;  // 初始化中的 Promise（失败即清空，允许下次重试）
  let items = [];          // [{ title, url, excerpt }]
  let activeIndex = -1;
  let reqSeq = 0;          // 请求序号：丢弃过期响应
  let debounceTimer = null;

  // ---------- 内联样式：读取 --sh-v2-* 变量，浅/暗主题自动适配 ----------
  if (!document.getElementById(STYLE_ID)) {
    const styleEl = document.createElement('style');
    styleEl.id = STYLE_ID;
    styleEl.textContent = `
#sh-search-modal{position:fixed;inset:0;z-index:1600;display:none;align-items:flex-start;justify-content:center;padding:10vh 16px 24px;}
#sh-search-modal[hidden]{display:none !important;}
#sh-search-modal.is-open{display:flex;}
.sh-search-mask{position:absolute;inset:0;background:rgba(8,9,16,.5);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);}
.sh-search-dialog{position:relative;width:min(560px,100%);max-height:76vh;display:flex;flex-direction:column;background:var(--sh-v2-surface,#fff);color:var(--sh-v2-text,#11131a);border:1px solid var(--sh-v2-border,rgba(17,19,26,.08));border-radius:14px;box-shadow:var(--sh-v2-shadow-md,0 14px 36px rgba(0,0,0,.2));overflow:hidden;}
.sh-search-form{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--sh-v2-border,rgba(17,19,26,.08));}
.sh-search-input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:inherit;font-family:inherit;font-size:16px;line-height:1.5;}
.sh-search-input::placeholder{color:var(--sh-v2-text-3,#83899e);}
.sh-search-kbd{flex:none;padding:2px 7px;font-size:11px;font-family:inherit;color:var(--sh-v2-text-3,#83899e);border:1px solid var(--sh-v2-border,rgba(17,19,26,.12));border-radius:6px;}
.sh-search-status{margin:0;padding:10px 16px 6px;font-size:12.5px;color:var(--sh-v2-text-2,#52576b);}
.sh-search-results{list-style:none;margin:0;padding:4px 8px 8px;overflow-y:auto;}
.sh-search-item{border-radius:10px;}
.sh-search-item.is-active{background:var(--sh-v2-accent-soft,rgba(108,71,230,.09));}
.sh-search-item-link{display:block;padding:9px 10px;text-decoration:none;color:inherit;border-radius:10px;}
.sh-search-item-title{display:block;font-size:14.5px;font-weight:600;line-height:1.45;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.sh-search-item-excerpt{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;margin-top:3px;font-size:12.5px;line-height:1.5;color:var(--sh-v2-text-2,#52576b);overflow:hidden;}
.sh-search-item-url{display:block;margin-top:3px;font-size:11.5px;color:var(--sh-v2-text-3,#83899e);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.sh-search-item mark{background:transparent;color:var(--sh-v2-accent,#6c47e6);font-weight:700;padding:0 1px;border-radius:3px;}
.sh-search-foot{margin:0;padding:8px 16px 12px;font-size:11.5px;color:var(--sh-v2-text-3,#83899e);border-top:1px solid var(--sh-v2-border,rgba(17,19,26,.08));}
@media (max-width:600px){#sh-search-modal{padding:6vh 10px 16px;}}
`;
    document.head.appendChild(styleEl);
  }

  // ---------- 工具函数 ----------
  const setStatus = (text) => {
    statusEl.textContent = String(text == null ? '' : text);
  };

  // 去掉外部内容里的任何标签（Pagefind excerpt 可能带 HTML），只留纯文本。
  // 先移除可执行/可发起请求的元素再取 textContent，双保险防脚本与外链请求。
  const UNSAFE_TAGS = 'script,style,iframe,object,embed,link,meta,base,form,img';
  const stripTags = (html) => {
    const s = String(html == null ? '' : html);
    if (s.indexOf('<') === -1 && s.indexOf('&') === -1) return s;
    try {
      const doc = new DOMParser().parseFromString(s, 'text/html');
      if (doc.body) doc.querySelectorAll(UNSAFE_TAGS).forEach((el) => el.remove());
      return (doc.body && doc.body.textContent) || '';
    } catch (_) {
      return s.replace(/<[^>]*>/g, '');
    }
  };

  // 安全高亮：纯 DOM 构建 <mark>，绝不拼接 HTML 字符串
  const appendHighlighted = (parent, text, query) => {
    const t = String(text == null ? '' : text);
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) {
      parent.appendChild(document.createTextNode(t));
      return;
    }
    const lower = t.toLowerCase();
    let i = 0;
    let pos;
    let marks = 0;
    while (marks < HIGHLIGHT_MAX && (pos = lower.indexOf(needle, i)) !== -1) {
      if (pos > i) parent.appendChild(document.createTextNode(t.slice(i, pos)));
      const mark = document.createElement('mark');
      mark.textContent = t.slice(pos, pos + needle.length);
      parent.appendChild(mark);
      i = pos + needle.length;
      marks += 1;
    }
    if (i < t.length) parent.appendChild(document.createTextNode(t.slice(i)));
  };

  // ---------- Pagefind 索引加载（动态 import，失败可重试） ----------
  const ensureIndex = () => {
    if (searchApi) return Promise.resolve(true);
    if (initPromise) return initPromise;
    initPromise = import(pfUrl)
      .then((mod) => {
        if (typeof mod.search === 'function') return mod;
        const factory = typeof mod === 'function' ? mod : (mod && (mod.pagefind || mod.default));
        if (typeof factory !== 'function') throw new Error('pagefind export not found');
        return factory();
      })
      .then((api) => {
        if (!api || typeof api.search !== 'function') throw new Error('invalid pagefind instance');
        searchApi = api;
        return true;
      })
      .catch(() => {
        initPromise = null; // 不缓存失败：例如本地随后启动了 pagefind，下次打开即可恢复
        return false;
      });
    return initPromise;
  };

  // ---------- 结果归一化（兼容 result.data() 与直接字段两种形态） ----------
  const normalizeResult = async (raw) => {
    if (!raw) return null;
    let data = raw;
    if (typeof raw.data === 'function') {
      try {
        data = await raw.data();
      } catch (_) {
        return null;
      }
    }
    if (!data) return null;
    const url = String(data.url || data.href || '').trim();
    if (!url) return null;
    const meta = data.meta || {};
    let excerpt = stripTags(data.excerpt || data.content || meta.description || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (excerpt.length > EXCERPT_MAX) excerpt = excerpt.slice(0, EXCERPT_MAX) + '…';
    const title = stripTags(meta.title || data.title || url).trim() || url;
    return { title, url, excerpt };
  };

  // ---------- 渲染 ----------
  const renderList = (query) => {
    listEl.textContent = '';
    items.forEach((item, idx) => {
      const li = document.createElement('li');
      li.className = 'sh-search-item' + (idx === activeIndex ? ' is-active' : '');
      li.id = 'sh-search-opt-' + idx;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', idx === activeIndex ? 'true' : 'false');

      const link = document.createElement('a');
      link.className = 'sh-search-item-link';
      link.href = item.url;

      const titleEl = document.createElement('span');
      titleEl.className = 'sh-search-item-title';
      appendHighlighted(titleEl, item.title, query);
      link.appendChild(titleEl);

      if (item.excerpt) {
        const excerptEl = document.createElement('span');
        excerptEl.className = 'sh-search-item-excerpt';
        appendHighlighted(excerptEl, item.excerpt, query);
        link.appendChild(excerptEl);
      }

      const urlEl = document.createElement('span');
      urlEl.className = 'sh-search-item-url';
      urlEl.textContent = item.url;
      link.appendChild(urlEl);

      li.appendChild(link);
      listEl.appendChild(li);
    });
    if (activeIndex >= 0 && items.length) {
      inputEl.setAttribute('aria-activedescendant', 'sh-search-opt-' + activeIndex);
    } else {
      inputEl.removeAttribute('aria-activedescendant');
    }
  };

  const setActive = (idx) => {
    if (!items.length) return;
    activeIndex = ((idx % items.length) + items.length) % items.length;
    Array.from(listEl.children).forEach((li, i) => {
      const on = i === activeIndex;
      li.classList.toggle('is-active', on);
      li.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    inputEl.setAttribute('aria-activedescendant', 'sh-search-opt-' + activeIndex);
    const el = listEl.children[activeIndex];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  };

  const moveActive = (delta) => {
    if (!items.length) return;
    if (activeIndex < 0) {
      setActive(delta > 0 ? 0 : items.length - 1);
      return;
    }
    setActive(activeIndex + delta);
  };

  // ---------- 搜索执行（防抖 + 序号防竞态） ----------
  const doSearch = async (query, mySeq) => {
    setStatus('搜索中…');
    let rawResults = [];
    try {
      const res = await searchApi.search(query);
      rawResults = Array.isArray(res) ? res : ((res && res.results) || []);
    } catch (_) {
      if (mySeq !== reqSeq) return;
      items = [];
      activeIndex = -1;
      renderList(query);
      setStatus('搜索失败，请稍后重试');
      return;
    }
    if (mySeq !== reqSeq) return;

    const normalized = [];
    for (const raw of rawResults.slice(0, MAX_RESULTS)) {
      const item = await normalizeResult(raw);
      if (item) normalized.push(item);
    }
    if (mySeq !== reqSeq) return;

    items = normalized;
    activeIndex = items.length ? 0 : -1;
    renderList(query);
    if (!items.length) {
      setStatus('没有找到与「' + query + '」相关的内容');
    } else {
      const truncated = rawResults.length > items.length ? '（仅显示前 ' + items.length + ' 条）' : '';
      setStatus('找到 ' + items.length + ' 条结果' + truncated);
    }
  };

  const runSearch = (queryRaw) => {
    const query = String(queryRaw == null ? '' : queryRaw).trim();
    reqSeq += 1;
    const mySeq = reqSeq;

    if (!query) {
      items = [];
      activeIndex = -1;
      renderList('');
      setStatus('输入关键词搜索全站内容');
      return;
    }

    if (!searchApi) {
      setStatus('正在加载搜索索引…');
      ensureIndex().then((ok) => {
        if (mySeq !== reqSeq) return;
        if (!ok) {
          setStatus(MISSING_INDEX_MSG);
          return;
        }
        doSearch(query, mySeq);
      });
      return;
    }
    doSearch(query, mySeq);
  };

  // ---------- 打开 / 关闭 ----------
  const openModal = () => {
    if (isOpen) {
      inputEl.focus();
      return;
    }
    isOpen = true;
    lastFocused = document.activeElement;
    prevOverflow = document.body.style.overflow || '';
    document.body.style.overflow = 'hidden'; // 锁定背景滚动
    modal.hidden = false;
    modal.classList.add('is-open');
    inputEl.value = '';
    items = [];
    activeIndex = -1;
    inputEl.removeAttribute('aria-activedescendant');
    renderList('');
    setStatus('输入关键词搜索全站内容');
    // 预热索引：可用则静默就绪，缺失则立即给出友好提示（用户已输入时让位给搜索流程）
    const preheatSeq = reqSeq;
    ensureIndex().then((ok) => {
      if (isOpen && !ok && preheatSeq === reqSeq) setStatus(MISSING_INDEX_MSG);
    });
    inputEl.focus();
  };

  const closeModal = () => {
    if (!isOpen) return;
    isOpen = false;
    reqSeq += 1; // 作废在途请求
    clearTimeout(debounceTimer);
    modal.classList.remove('is-open');
    modal.hidden = true;
    document.body.style.overflow = prevOverflow;
    if (lastFocused && typeof lastFocused.focus === 'function' && document.contains(lastFocused)) {
      lastFocused.focus();
    }
    lastFocused = null;
  };

  // ---------- 事件绑定 ----------
  // 全局快捷键：Cmd+K / Ctrl+K 呼出或收起（事件委托，触发器可晚于脚本出现）
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (isOpen) closeModal();
      else openModal();
      return;
    }
    if (!isOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
      return;
    }
    if (e.key === 'Enter' && activeIndex >= 0 && items[activeIndex]) {
      e.preventDefault();
      const url = items[activeIndex].url;
      closeModal();
      window.location.href = url;
    }
  });

  // 点击 .sh-search-trigger 切换弹窗（委托：按钮由其他 partial 注入也生效）
  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;
    if (!target.closest(TRIGGER_SELECTOR)) return;
    e.preventDefault();
    if (isOpen) closeModal();
    else openModal();
  });

  // 点击遮罩关闭
  if (maskEl) maskEl.addEventListener('click', closeModal);

  // 输入防抖
  inputEl.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => runSearch(inputEl.value), DEBOUNCE_MS);
  });

  // 表单提交（Enter 且无高亮项时）＝立即搜索
  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(debounceTimer);
    runSearch(inputEl.value);
  });

  // 鼠标悬停同步高亮
  listEl.addEventListener('mousemove', (e) => {
    const li = e.target.closest('.sh-search-item');
    if (!li) return;
    const idx = Array.prototype.indexOf.call(listEl.children, li);
    if (idx >= 0 && idx !== activeIndex) setActive(idx);
  });

  // 点击结果跳转（普通左键；组合键/中键新开标签时保留弹窗）
  listEl.addEventListener('click', (e) => {
    const link = e.target.closest('a.sh-search-item-link');
    if (!link) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    const href = link.getAttribute('href');
    closeModal();
    if (href) window.location.href = href;
  });

  // Tab 焦点圈定在弹窗内
  modal.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const focusables = Array.from(modal.querySelectorAll('input, a[href], button'))
      .filter((el) => el.getClientRects().length > 0);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });
})();