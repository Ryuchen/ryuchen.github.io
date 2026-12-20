/**
 * InkDock 付费墙前端组件（原生 ES6，零外部依赖）。
 *
 * 由 themes/ryu/layouts/partials/paywall.html 引入；槽位 <div class="ink-paywall-slot">
 * 由 scripts/split_paywall.py 生成，携带 data-slug / data-product / data-price / data-access。
 *
 * worker 地址来源（按优先级）：
 *   1. window.INK_PAYWALL_WORKER（站点参数 .Site.Params.paywallWorkerURL）
 *   2. 页面 <meta name="ink-paywall-worker" content="...">
 *
 * API 约定：
 *   GET  <workerURL>/api/content/<slug>   已解锁返回 200 + 正文；未解锁返回 401/403
 *   POST <workerURL>/api/redeem          JSON {slug, product, email, code} → {token}
 *   所有请求携带 credentials: 'include'，存在会话 token 时附 Authorization: Bearer <token>。
 */
(function () {
  'use strict';

  var SESSION_KEY = 'ink_paywall_session';
  var ACCESS_LABELS = { paid: '单篇付费', member: '会员专属' };
  // 不可安全内联的标签（脚本执行 / 外部资源注入向量）
  var UNSAFE_TAGS = ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'BASE', 'FORM'];

  function getWorkerURL() {
    var url = window.INK_PAYWALL_WORKER || '';
    if (!url) {
      var meta = document.querySelector('meta[name="ink-paywall-worker"]');
      if (meta) {
        url = meta.getAttribute('content') || '';
      }
    }
    return String(url).trim().replace(/\/+$/, '');
  }

  function getSessionToken() {
    try {
      return window.localStorage.getItem(SESSION_KEY) || '';
    } catch (err) {
      return ''; // 隐私模式等场景下 localStorage 不可用，退化为纯 cookie 会话
    }
  }

  function saveSessionToken(token) {
    try {
      if (token) {
        window.localStorage.setItem(SESSION_KEY, token);
      }
    } catch (err) {
      /* 忽略写入失败 */
    }
  }

  function buildHeaders(extra) {
    var headers = { Accept: 'application/json' };
    var token = getSessionToken();
    if (token) {
      headers.Authorization = 'Bearer ' + token;
    }
    if (extra) {
      Object.keys(extra).forEach(function (key) {
        headers[key] = extra[key];
      });
    }
    return headers;
  }

  function apiFetch(workerURL, path, init) {
    var opts = init || {};
    opts.credentials = 'include';
    opts.headers = buildHeaders(opts.headers || null);
    return fetch(workerURL + path, opts);
  }

  /** 清洗 HTML：移除脚本类标签、on* 事件属性与 javascript: 伪协议。 */
  function sanitizeHTML(htmlText) {
    var doc = new DOMParser().parseFromString(htmlText, 'text/html');
    var nodes = doc.querySelectorAll('*');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (UNSAFE_TAGS.indexOf(el.tagName) !== -1) {
        el.remove();
        continue;
      }
      var attrs = Array.prototype.slice.call(el.attributes);
      for (var j = 0; j < attrs.length; j++) {
        var name = attrs[j].name.toLowerCase();
        var value = String(attrs[j].value || '').trim().toLowerCase();
        if (name.indexOf('on') === 0) {
          el.removeAttribute(attrs[j].name);
        } else if ((name === 'href' || name === 'src') && value.indexOf('javascript:') === 0) {
          el.removeAttribute(attrs[j].name);
        }
      }
    }
    return doc.body.innerHTML;
  }

  /** 从 worker 返回体中提取正文字符串；优先 html/content/body/text 字段。 */
  function pickContentText(data) {
    if (data && typeof data === 'object') {
      var keys = ['html', 'content', 'body', 'text'];
      for (var i = 0; i < keys.length; i++) {
        var val = data[keys[i]];
        if (typeof val === 'string' && val.trim()) {
          return val;
        }
      }
      return '';
    }
    return typeof data === 'string' ? data : '';
  }

  function looksLikeHTML(text) {
    return /^\s*</.test(text);
  }

  // ---------------------------------------------------------------------------
  // 样式（一次性注入，CSS 变量 + prefers-color-scheme 适配明暗主题）
  // ---------------------------------------------------------------------------

  var STYLE_ID = 'ink-paywall-style';
  var STYLE_TEXT = [
    '.ink-paywall-card{--ink-accent:#2563eb;--ink-accent-hover:#1d4ed8;--ink-bg:#ffffff;',
    '--ink-border:#e5e7eb;--ink-text:#1f2937;--ink-muted:#6b7280;--ink-badge-bg:#fef3c7;',
    '--ink-badge-text:#92400e;--ink-input-bg:#ffffff;margin:28px 0;padding:22px 24px;',
    'border:1px solid var(--ink-border);border-radius:12px;background:var(--ink-bg);',
    'color:var(--ink-text);box-shadow:0 2px 10px rgba(0,0,0,.05);font-size:15px;line-height:1.7}',
    '.ink-paywall-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap}',
    '.ink-paywall-lock{flex:0 0 auto;width:38px;height:38px;display:flex;align-items:center;',
    'justify-content:center;border-radius:10px;background:rgba(37,99,235,.1);color:var(--ink-accent)}',
    '.ink-paywall-titles{flex:1 1 auto;min-width:0}',
    '.ink-paywall-title{font-weight:600;font-size:16px}',
    '.ink-paywall-sub{color:var(--ink-muted);font-size:13px;margin-top:2px}',
    '.ink-paywall-price{flex:0 0 auto;padding:4px 12px;border-radius:999px;font-weight:600;',
    'font-size:13px;background:var(--ink-badge-bg);color:var(--ink-badge-text);white-space:nowrap}',
    '.ink-paywall-tags{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}',
    '.ink-paywall-tag{padding:2px 10px;border-radius:999px;font-size:12px;color:var(--ink-muted);',
    'border:1px solid var(--ink-border)}',
    '.ink-paywall-form{display:grid;grid-template-columns:1fr 1fr auto;gap:10px;margin-top:16px}',
    '.ink-paywall-input{width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;',
    'border:1px solid var(--ink-border);background:var(--ink-input-bg);color:var(--ink-text);',
    'font-size:14px;font-family:inherit;outline:none}',
    '.ink-paywall-input:focus{border-color:var(--ink-accent);box-shadow:0 0 0 3px rgba(37,99,235,.15)}',
    '.ink-paywall-btn{padding:9px 18px;border:none;border-radius:8px;background:var(--ink-accent);',
    'color:#fff;font-size:14px;font-weight:600;font-family:inherit;cursor:pointer;white-space:nowrap}',
    '.ink-paywall-btn:hover{background:var(--ink-accent-hover)}',
    '.ink-paywall-btn:focus-visible{outline:2px solid var(--ink-accent);outline-offset:2px}',
    '.ink-paywall-btn[disabled]{opacity:.6;cursor:not-allowed}',
    '.ink-paywall-hint{margin:12px 0 0;color:var(--ink-muted);font-size:13px}',
    '.ink-paywall-msg{margin:12px 0 0;font-size:13px}',
    '.ink-paywall-msg[data-type="error"]{color:#dc2626}',
    '.ink-paywall-msg[data-type="ok"]{color:#16a34a}',
    '.ink-paywall-content{margin-top:4px;overflow-wrap:break-word}',
    '.ink-paywall-content img{max-width:100%;height:auto}',
    '.ink-paywall-content pre{overflow-x:auto}',
    '.ink-paywall-unlocked-mark{display:inline-block;margin-bottom:10px;padding:2px 10px;',
    'border-radius:999px;font-size:12px;background:rgba(22,163,74,.1);color:#16a34a}',
    '@media (max-width:560px){.ink-paywall-form{grid-template-columns:1fr}}',
    '@media (prefers-color-scheme:dark){.ink-paywall-card{--ink-accent:#60a5fa;--ink-accent-hover:#93c5fd;',
    '--ink-bg:#111827;--ink-border:rgba(255,255,255,.14);--ink-text:#e5e7eb;--ink-muted:#9ca3af;',
    '--ink-badge-bg:rgba(251,191,36,.15);--ink-badge-text:#fbbf24;--ink-input-bg:#1f2937;',
    'box-shadow:none}}',
    '@media (prefers-color-scheme:dark){.ink-paywall-lock{background:rgba(96,165,250,.15)}',
    '.ink-paywall-msg[data-type="error"]{color:#f87171}.ink-paywall-msg[data-type="ok"]{color:#4ade80}',
    '.ink-paywall-unlocked-mark{background:rgba(74,222,128,.15);color:#4ade80}}'
  ].join('');

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE_TEXT;
    document.head.appendChild(style);
  }

  // ---------------------------------------------------------------------------
  // 卡片构建（所有动态文本一律 textContent，杜绝注入）
  // ---------------------------------------------------------------------------

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function lockIcon() {
    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var body = document.createElementNS(svgNS, 'path');
    body.setAttribute('d', 'M5 11h14v10H5z');
    var shackle = document.createElementNS(svgNS, 'path');
    shackle.setAttribute('d', 'M8 11V7a4 4 0 0 1 8 0v4');
    svg.appendChild(body);
    svg.appendChild(shackle);
    return svg;
  }

  function setMessage(card, type, text) {
    var msg = card.querySelector('.ink-paywall-msg');
    if (!msg) {
      return;
    }
    if (!text) {
      msg.textContent = '';
      msg.hidden = true;
      return;
    }
    msg.hidden = false;
    msg.setAttribute('data-type', type || '');
    msg.textContent = text;
  }

  /**
   * 渲染付费墙卡片。返回 {card, emailInput, codeInput, button}。
   * 未配置 workerURL 时隐藏表单并提示「付费解锁服务尚未配置」。
   */
  function buildCard(slot, workerURL) {
    var slug = slot.getAttribute('data-slug') || '';
    var product = slot.getAttribute('data-product') || '';
    var price = (slot.getAttribute('data-price') || '').trim();
    var access = (slot.getAttribute('data-access') || '').trim().toLowerCase();

    var card = el('div', 'ink-paywall-card');
    card.setAttribute('role', 'region');
    card.setAttribute('aria-label', '付费内容解锁');

    // 头部：锁图标 + 标题 + 价格徽章
    var head = el('div', 'ink-paywall-head');
    var lockWrap = el('span', 'ink-paywall-lock');
    lockWrap.appendChild(lockIcon());
    head.appendChild(lockWrap);

    var titles = el('div', 'ink-paywall-titles');
    titles.appendChild(el('div', 'ink-paywall-title', '继续阅读付费内容'));
    titles.appendChild(
      el('div', 'ink-paywall-sub', '本文剩余部分为付费内容，解锁后可立即阅读。')
    );
    head.appendChild(titles);

    if (price) {
      head.appendChild(el('span', 'ink-paywall-price', price));
    }
    card.appendChild(head);

    // 标签行：access 类型（+ 商品 ID，便于排查）
    var tags = el('div', 'ink-paywall-tags');
    tags.appendChild(el('span', 'ink-paywall-tag', ACCESS_LABELS[access] || ('访问类型：' + (access || '未知'))));
    if (product) {
      tags.appendChild(el('span', 'ink-paywall-tag', '商品：' + product));
    }
    card.appendChild(tags);

    var form = null;
    var emailInput = null;
    var codeInput = null;
    var button = null;

    if (workerURL) {
      form = el('div', 'ink-paywall-form');
      emailInput = el('input', 'ink-paywall-input');
      emailInput.type = 'email';
      emailInput.placeholder = '邮箱地址';
      emailInput.setAttribute('aria-label', '邮箱地址');
      emailInput.autocomplete = 'email';

      codeInput = el('input', 'ink-paywall-input');
      codeInput.type = 'text';
      codeInput.placeholder = '兑换码';
      codeInput.setAttribute('aria-label', '兑换码');
      codeInput.autocomplete = 'one-time-code';

      button = el('button', 'ink-paywall-btn', '兑换解锁');
      button.type = 'button';

      form.appendChild(emailInput);
      form.appendChild(codeInput);
      form.appendChild(button);
      card.appendChild(form);
    }

    var hint = el(
      'p',
      'ink-paywall-hint',
      workerURL
        ? '兑换成功后当前会话内自动展开正文；兑换码与购买凭证绑定，请留意查收邮件。'
        : ''
    );
    if (hint.textContent) {
      card.appendChild(hint);
    }

    var msg = el('p', 'ink-paywall-msg');
    msg.hidden = true;
    card.appendChild(msg);

    slot.appendChild(card);
    return { card: card, form: form, emailInput: emailInput, codeInput: codeInput, button: button };
  }

  // ---------------------------------------------------------------------------
  // 正文渲染与内容拉取
  // ---------------------------------------------------------------------------

  function renderPaidContent(slot, text) {
    slot.textContent = '';

    var mark = el('span', 'ink-paywall-unlocked-mark', '已解锁');
    slot.appendChild(mark);

    var content = el('div', 'ink-paywall-content');
    if (looksLikeHTML(text)) {
      content.innerHTML = sanitizeHTML(text); // 已经 DOMParser 清洗，剥离脚本与事件属性
    } else {
      content.style.whiteSpace = 'pre-wrap';
      content.textContent = text; // 纯文本兜底：textContent 天然转义
    }
    slot.appendChild(content);

    slot.classList.add('ink-paywall-unlocked');
    slot.setAttribute('data-unlocked', '1');
    content.dispatchEvent(new CustomEvent('ink:unlocked', { bubbles: true }));
  }

  function fetchPaidContent(workerURL, slot, ui) {
    var slug = slot.getAttribute('data-slug') || '';
    if (!slug) {
      setMessage(ui.card, 'error', '付费内容标识缺失，无法加载正文。');
      return Promise.resolve();
    }

    setMessage(ui.card, '', '正在验证访问权限…');
    return apiFetch(workerURL, '/api/content/' + encodeURIComponent(slug))
      .then(function (res) {
        if (res.status === 200) {
          // 先读文本再尝试 JSON 解析：避免 body 流被重复消费
          return res.text().then(function (raw) {
            var data = raw;
            try {
              data = JSON.parse(raw);
            } catch (err) {
              /* 纯文本兜底 */
            }
            var text = pickContentText(data);
            if (!text) {
              setMessage(ui.card, 'error', '正文内容为空，请稍后重试或联系站长。');
              return;
            }
            renderPaidContent(slot, text);
          });
        }
        if (res.status === 401 || res.status === 403) {
          setMessage(
            ui.card,
            '',
            getSessionToken() ? '当前凭证尚未开通本文权限，请重新兑换。' : '输入邮箱与兑换码即可解锁本文剩余内容。'
          );
          return;
        }
        setMessage(ui.card, 'error', '付费服务返回异常（HTTP ' + res.status + '），请稍后重试。');
      })
      .catch(function () {
        setMessage(ui.card, 'error', '无法连接付费服务，请检查网络后刷新页面重试。');
      });
  }

  function extractToken(data) {
    if (!data || typeof data !== 'object') {
      return '';
    }
    if (typeof data.token === 'string') {
      return data.token;
    }
    if (typeof data.access_token === 'string') {
      return data.access_token;
    }
    if (data.data && typeof data.data === 'object') {
      return extractToken(data.data);
    }
    return '';
  }

  function bindRedeem(workerURL, slot, ui) {
    if (!ui.button) {
      return;
    }
    var submitting = false;

    function submit() {
      if (submitting) {
        return;
      }
      var email = (ui.emailInput.value || '').trim();
      var code = (ui.codeInput.value || '').trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setMessage(ui.card, 'error', '请输入有效的邮箱地址。');
        ui.emailInput.focus();
        return;
      }
      if (!code) {
        setMessage(ui.card, 'error', '请输入兑换码。');
        ui.codeInput.focus();
        return;
      }

      submitting = true;
      ui.button.disabled = true;
      setMessage(ui.card, '', '正在验证兑换码…');

      var body = JSON.stringify({
        slug: slot.getAttribute('data-slug') || '',
        product: slot.getAttribute('data-product') || '',
        email: email,
        code: code
      });

      apiFetch(workerURL, '/api/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body
      })
        .then(function (res) {
          return res.json().catch(function () {
            return null;
          }).then(function (data) {
            return { ok: res.ok, status: res.status, data: data };
          });
        })
        .then(function (result) {
          if (!result.ok) {
            var detail = '';
            if (result.data && typeof result.data === 'object') {
              detail = result.data.message || result.data.msg || result.data.error || '';
            }
            setMessage(
              ui.card,
              'error',
              detail ? '兑换失败：' + String(detail) : '兑换失败（HTTP ' + result.status + '），请核对兑换码后重试。'
            );
            return;
          }
          var token = extractToken(result.data);
          if (token) {
            saveSessionToken(token);
          }
          setMessage(ui.card, 'ok', '兑换成功，正在展开正文…');
          // 无缝衔接：立即拉取正文并展开
          return fetchPaidContent(workerURL, slot, ui);
        })
        .catch(function () {
          setMessage(ui.card, 'error', '无法连接付费服务，请稍后重试。');
        })
        .then(function () {
          submitting = false;
          if (ui.button) {
            ui.button.disabled = false;
          }
        });
    }

    ui.button.addEventListener('click', submit);
    [ui.emailInput, ui.codeInput].forEach(function (input) {
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          submit();
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // 入口
  // ---------------------------------------------------------------------------

  function init() {
    var slots = document.querySelectorAll('.ink-paywall-slot');
    if (!slots.length) {
      return; // 普通免费文章：不做任何事
    }

    ensureStyle();
    var workerURL = getWorkerURL();

    Array.prototype.forEach.call(slots, function (slot) {
      if (slot.getAttribute('data-unlocked')) {
        return; // 已渲染过，避免重复处理
      }
      var ui = buildCard(slot, workerURL);
      if (!workerURL) {
        setMessage(ui.card, 'error', '付费解锁服务尚未配置。');
        return;
      }
      bindRedeem(workerURL, slot, ui);
      fetchPaidContent(workerURL, slot, ui);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();