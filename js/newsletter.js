/**
 * 邮件订阅组件（原生 ES6，零外部依赖）。
 *
 * 由 themes/ryu/layouts/partials/newsletter.html 引入：
 *   表单 .sh-newsletter-form，卡片容器 .sh-newsletter，状态提示区 .sh-newsletter-msg。
 *
 * worker 地址来源：window.INK_PAYWALL_WORKER
 *   （partials/paywall.html 经站点参数 paywallWorkerURL / 页面参数 ink-paywall-worker 注入）。
 *
 * API 约定：
 *   POST <workerURL>/api/newsletter/subscribe   JSON { email } → 成功后需在邮箱确认
 */
(function () {
    'use strict';

    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const SUBMITTING_TEXT = '正在提交…';
    const SUCCESS_TEXT = '如尚未订阅，请在 24 小时内打开确认邮件。已订阅的邮箱无需重复操作。';

    function getWorkerURL() {
        return String(window.INK_PAYWALL_WORKER || '').trim().replace(/\/+$/, '');
    }

    /** 在状态提示区写入消息；type ∈ { '', 'ok', 'error' }，空文本则隐藏。 */
    function setMessage(msg, type, text) {
        if (!msg) {
            return;
        }
        if (!text) {
            msg.textContent = '';
            msg.hidden = true;
            return;
        }
        msg.hidden = false;
        if (type) {
            msg.setAttribute('data-type', type);
        } else {
            msg.removeAttribute('data-type');
        }
        msg.textContent = text;
    }

    /** 从 worker 返回体中尽力提取可读错误信息。 */
    function pickErrorDetail(data) {
        if (!data || typeof data !== 'object') {
            return '';
        }
        const detail = data.message || data.msg || data.error || '';
        return typeof detail === 'string' ? detail.trim() : '';
    }

    function bindForm(form) {
        const card = form.closest('.sh-newsletter');
        if (!card) {
            return;
        }
        const msg = card.querySelector('.sh-newsletter-msg');
        const input = form.querySelector('.sh-newsletter-input') || form.querySelector('input[type="email"]');
        const button = form.querySelector('.sh-newsletter-btn') || form.querySelector('button[type="submit"]');
        if (!input) {
            return;
        }

        let submitting = false;

        form.addEventListener('submit', function (ev) {
            ev.preventDefault();
            if (submitting) {
                return;
            }

            const email = String(input.value || '').trim();
            if (!EMAIL_RE.test(email)) {
                setMessage(msg, 'error', '请输入有效的邮箱地址。');
                input.focus();
                return;
            }

            const workerURL = getWorkerURL();
            if (!workerURL) {
                setMessage(msg, 'error', '订阅服务尚未配置，请稍后重试，或通过下方 RSS 链接订阅。');
                return;
            }

            submitting = true;
            if (button) {
                button.disabled = true;
            }
            setMessage(msg, '', SUBMITTING_TEXT);

            fetch(workerURL + '/api/newsletter/subscribe', {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ email: email })
            })
                .then(function (res) {
                    // 先解析再判状态：避免 body 流被重复消费；非 JSON 响应退化为 null
                    return res.json().catch(function () {
                        return null;
                    }).then(function (data) {
                        return { ok: res.ok, status: res.status, data: data };
                    });
                })
                .then(function (result) {
                    if (!result.ok || !result.data || result.data.ok !== true) {
                        const detail = pickErrorDetail(result.data);
                        setMessage(
                            msg,
                            'error',
                            detail
                                ? '订阅失败：' + detail
                                : '订阅失败（HTTP ' + result.status + '），请稍后重试。'
                        );
                        return;
                    }
                    setMessage(msg, 'ok', SUCCESS_TEXT);
                    form.reset();
                })
                .catch(function () {
                    setMessage(msg, 'error', '无法连接订阅服务，请检查网络后重试。');
                })
                .then(function () {
                    // ES6 无 Promise.finally：用尾随 then 复位提交态
                    submitting = false;
                    if (button) {
                        button.disabled = false;
                    }
                });
        });
    }

    function init() {
        const forms = document.querySelectorAll('.sh-newsletter-form');
        Array.prototype.forEach.call(forms, bindForm);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();