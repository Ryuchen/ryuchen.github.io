(function () {
  "use strict";

  var SESSION_KEY = "ink_paywall_session";
  var authState = { email: "", products: [], wechatBound: false, loaded: false };

  function workerBase() {
    var raw = window.INK_PAYWALL_WORKER || "";
    if (!raw) {
      var meta = document.querySelector('meta[name="ink-paywall-worker"]');
      if (meta) raw = meta.getAttribute("content") || "";
    }
    return String(raw).trim().replace(/\/+$/, "");
  }

  function getToken() {
    try {
      return localStorage.getItem(SESSION_KEY) || "";
    } catch (_) {
      return "";
    }
  }

  function setToken(token) {
    try {
      if (token) localStorage.setItem(SESSION_KEY, token);
      else localStorage.removeItem(SESSION_KEY);
    } catch (_) {}
  }

  function authHeaders(extra) {
    var headers = Object.assign({ "Content-Type": "application/json" }, extra || {});
    var tok = getToken();
    if (tok) headers["Authorization"] = "Bearer " + tok;
    return headers;
  }

  function apiFetch(path, opts) {
    var base = workerBase();
    if (!base) return Promise.reject(new Error("登录服务尚未配置"));
    var options = Object.assign({ credentials: "include" }, opts || {});
    options.headers = authHeaders(options.headers);
    return fetch(base + path, options).then(function (res) {
      return res
        .json()
        .catch(function () {
          return {};
        })
        .then(function (data) {
          return { ok: res.ok, status: res.status, data: data };
        });
    });
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function updateTrigger() {
    var btn = document.querySelector(".sh-auth-trigger");
    if (!btn) return;
    if (authState.email) {
      var label = authState.email.split("@")[0];
      if (label.length > 10) label = label.slice(0, 10) + "…";
      btn.textContent = label;
      btn.classList.add("is-signed-in");
      btn.setAttribute("title", "已登录：" + authState.email);
    } else {
      btn.textContent = "登录";
      btn.classList.remove("is-signed-in");
      btn.setAttribute("title", "登录 / 我的权益");
    }
  }

  function refreshMe() {
    if (!workerBase()) return Promise.resolve();
    return apiFetch("/api/me", { method: "GET" })
      .then(function (r) {
        if (r.ok && r.data && r.data.email) {
          authState.email = r.data.email;
          authState.products = Array.isArray(r.data.products) ? r.data.products : [];
          authState.wechatBound = !!r.data.wechat_bound;
        } else {
          authState.email = "";
          authState.products = [];
          authState.wechatBound = false;
        }
        authState.loaded = true;
        updateTrigger();
      })
      .catch(function () {
        authState.loaded = true;
        updateTrigger();
      });
  }

  function closeModal() {
    var exist = document.getElementById("sh-auth-modal-root");
    if (exist) exist.remove();
  }

  function setMsg(root, text, isOk) {
    var el = root.querySelector(".sh-auth-msg");
    if (!el) return;
    el.textContent = text || "";
    el.className = "sh-auth-msg" + (isOk ? " is-ok" : text ? " is-err" : "");
  }

  function openModal() {
    closeModal();
    var root = document.createElement("div");
    root.id = "sh-auth-modal-root";
    root.className = "sh-auth-backdrop";

    if (authState.email) {
      var listHtml = authState.products.length
        ? authState.products.map(function (p) { return '<span class="sh-badge-paid">' + esc(p) + "</span>"; }).join("")
        : '<span class="sh-auth-muted">暂未解锁付费商品</span>';
      root.innerHTML =
        '<div class="sh-auth-modal" role="dialog" aria-modal="true" aria-label="我的账号">' +
        '<div class="sh-auth-head"><h3>我的账号</h3><button type="button" class="sh-auth-close" aria-label="关闭">×</button></div>' +
        '<div class="sh-auth-profile">' +
        '<div class="sh-auth-email">' + esc(authState.email) + "</div>" +
        (authState.wechatBound ? '<span class="sh-badge-free">已绑定公众号</span>' : "") +
        "</div>" +
        '<div class="sh-auth-section"><div class="sh-auth-label">已解锁权益</div><div class="sh-auth-tags">' + listHtml + "</div></div>" +
        '<div class="sh-auth-section"><div class="sh-auth-label">兑换码激活</div>' +
        '<div class="sh-auth-row"><input class="sh-auth-input" name="redeem_code" placeholder="输入兑换码（如 INK-XXXX-XXXX）">' +
        '<button type="button" class="sh-btn sh-btn-primary sh-auth-redeem">激活</button></div></div>' +
        '<div class="sh-auth-msg"></div>' +
        '<div class="sh-auth-foot"><button type="button" class="sh-btn sh-auth-logout">退出登录</button></div>' +
        "</div>";

      document.body.appendChild(root);
      root.querySelector(".sh-auth-redeem").addEventListener("click", function () {
        var code = (root.querySelector('input[name="redeem_code"]').value || "").trim();
        if (!code) return setMsg(root, "请输入兑换码");
        setMsg(root, "激活中…", true);
        apiFetch("/api/redeem", { method: "POST", body: JSON.stringify({ email: authState.email, code: code }) })
          .then(function (r) {
            if (!r.ok) return setMsg(root, (r.data && r.data.error) || "兑换失败");
            if (r.data && r.data.token) setToken(r.data.token);
            setMsg(root, "激活成功，正在刷新…", true);
            setTimeout(function () { window.location.reload(); }, 450);
          })
          .catch(function (e) { setMsg(root, e.message || "网络异常"); });
      });
      root.querySelector(".sh-auth-logout").addEventListener("click", function () {
        apiFetch("/api/auth/logout", { method: "POST" }).finally(function () {
          setToken("");
          authState.email = "";
          authState.products = [];
          authState.wechatBound = false;
          updateTrigger();
          closeModal();
          window.location.reload();
        });
      });
    } else {
      root.innerHTML =
        '<div class="sh-auth-modal" role="dialog" aria-modal="true" aria-label="登录 Sweet House">' +
        '<div class="sh-auth-head"><h3>登录 / 注册</h3><button type="button" class="sh-auth-close" aria-label="关闭">×</button></div>' +
        '<div class="sh-auth-tabs">' +
        '<button type="button" class="sh-auth-tab is-active" data-tab="email">邮箱验证码</button>' +
        '<button type="button" class="sh-auth-tab" data-tab="mp">公众号快捷登录</button>' +
        "</div>" +
        '<div class="sh-auth-panel" data-panel="email">' +
        '<input class="sh-auth-input" name="email" type="email" placeholder="输入邮箱（新邮箱自动注册）">' +
        '<div class="sh-auth-row"><input class="sh-auth-input" name="otp" inputmode="numeric" maxlength="6" placeholder="6 位验证码">' +
        '<button type="button" class="sh-btn sh-auth-send">发送验证码</button></div>' +
        '<button type="button" class="sh-btn sh-btn-primary sh-auth-submit-email" style="width:100%">登录 / 注册</button>' +
        "</div>" +
        '<div class="sh-auth-panel" data-panel="mp" style="display:none">' +
        '<p class="sh-auth-tip">关注公众号并回复 <strong>登录</strong>，获取 6 位验证码即可快捷登录。</p>' +
        '<input class="sh-auth-input" name="mp_code" inputmode="numeric" maxlength="6" placeholder="输入公众号返回的 6 位验证码">' +
        '<input class="sh-auth-input" name="mp_email" type="email" placeholder="可选：绑定购买邮箱以同步已购权益">' +
        '<button type="button" class="sh-btn sh-btn-primary sh-auth-submit-mp" style="width:100%">公众号验证码登录</button>' +
        "</div>" +
        '<div class="sh-auth-msg"></div>' +
        "</div>";

      document.body.appendChild(root);

      Array.prototype.forEach.call(root.querySelectorAll(".sh-auth-tab"), function (tab) {
        tab.addEventListener("click", function () {
          var target = tab.getAttribute("data-tab");
          Array.prototype.forEach.call(root.querySelectorAll(".sh-auth-tab"), function (t) {
            t.classList.toggle("is-active", t === tab);
          });
          Array.prototype.forEach.call(root.querySelectorAll(".sh-auth-panel"), function (p) {
            p.style.display = p.getAttribute("data-panel") === target ? "flex" : "none";
          });
          setMsg(root, "");
        });
      });

      root.querySelector(".sh-auth-send").addEventListener("click", function () {
        var email = (root.querySelector('input[name="email"]').value || "").trim();
        if (!email) return setMsg(root, "请先输入邮箱");
        setMsg(root, "正在发送验证码…", true);
        apiFetch("/api/auth/email/send", { method: "POST", body: JSON.stringify({ email: email }) })
          .then(function (r) {
            if (!r.ok) return setMsg(root, (r.data && r.data.error) || "发送失败");
            setMsg(root, r.data && r.data.dev_code ? "测试验证码：" + r.data.dev_code : "验证码已发送，请查收邮箱（5 分钟内有效）", true);
          })
          .catch(function (e) { setMsg(root, e.message || "网络异常"); });
      });

      root.querySelector(".sh-auth-submit-email").addEventListener("click", function () {
        var email = (root.querySelector('input[name="email"]').value || "").trim();
        var code = (root.querySelector('input[name="otp"]').value || "").trim();
        if (!email || !code) return setMsg(root, "请填写邮箱和 6 位验证码");
        apiFetch("/api/auth/email/verify", { method: "POST", body: JSON.stringify({ email: email, code: code }) })
          .then(function (r) {
            if (!r.ok) return setMsg(root, (r.data && r.data.error) || "登录失败");
            if (r.data && r.data.token) setToken(r.data.token);
            setMsg(root, "登录成功，正在同步权益…", true);
            setTimeout(function () { window.location.reload(); }, 350);
          })
          .catch(function (e) { setMsg(root, e.message || "网络异常"); });
      });

      root.querySelector(".sh-auth-submit-mp").addEventListener("click", function () {
        var code = (root.querySelector('input[name="mp_code"]').value || "").trim();
        var email = (root.querySelector('input[name="mp_email"]').value || "").trim();
        if (!code) return setMsg(root, "请输入公众号返回的 6 位验证码");
        apiFetch("/api/auth/wechat/mp-login", { method: "POST", body: JSON.stringify({ code: code, email: email }) })
          .then(function (r) {
            if (!r.ok) return setMsg(root, (r.data && r.data.error) || "登录失败");
            if (r.data && r.data.token) setToken(r.data.token);
            setMsg(root, "登录成功，正在同步权益…", true);
            setTimeout(function () { window.location.reload(); }, 350);
          })
          .catch(function (e) { setMsg(root, e.message || "网络异常"); });
      });
    }

    root.querySelector(".sh-auth-close").addEventListener("click", closeModal);
    root.addEventListener("click", function (e) {
      if (e.target === root) closeModal();
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    document.addEventListener("click", function (e) {
      var btn = e.target.closest && e.target.closest(".sh-auth-trigger");
      if (btn) openModal();
    });
    refreshMe();
  });
})();
