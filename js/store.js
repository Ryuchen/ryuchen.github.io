const labels = {
  software: "独立软件",
  series: "付费专栏",
  resource: "数字资源",
  consulting: "技术咨询",
  sponsor: "赞助",
};

function node(name, text, style) {
  const el = document.createElement(name);
  el.textContent = text;
  if (style) el.className = style;
  return el;
}

function button(label, action) {
  const el = node("button", label, "sh-btn");
  el.type = "button";
  el.addEventListener("click", action);
  return el;
}

function row(item, caption) {
  const line = node("article", "", "store-line");
  const info = node("div", "");
  info.append(node("small", labels[item.kind] + " · " + caption), node("h3", item.title));
  if (item.summary) info.append(node("p", item.summary));
  line.append(info);
  return line;
}

export function render(shop, request, login) {
  const catalog = shop.querySelector("#offers");
  const mine = shop.querySelector("#purchases");
  const contact = (item) =>
    "mailto:" + shop.dataset.email + "?subject=" + encodeURIComponent(item.title + " · " + item.id);

  function offer(item) {
    const price = item.price ? "¥" + (item.price / 100).toFixed(2) : item.kind === "sponsor" ? "金额随意" : "面议";
    const line = row(item, price);
    const external = /^https:\/\//i.test(item.checkout);
    const link = node("a", external ? "前往收款页 ↗" : "邮件联系 ↗", "sh-btn");
    link.href = external ? item.checkout : contact(item);
    link.rel = "noreferrer";
    line.append(link);
    return line;
  }

  function purchase(item) {
    const line = row(item, new Date(item.created).toLocaleDateString("zh-CN"));
    if (item.kind === "series") {
      const link = node("a", "开始阅读", "sh-btn");
      link.href = shop.dataset.posts + encodeURIComponent(item.entry) + "/";
      line.append(link);
    } else if (item.kind === "resource") {
      const download = button("下载 ZIP", async () => {
        download.disabled = true;
        download.textContent = "正在下载…";
        try {
          const response = await request("/api/store/download", {
            method: "POST",
            body: JSON.stringify({ id: item.product }),
          });
          if (!response.ok || response.headers.get("Content-Type") !== "application/zip") throw Error();
          const link = node("a", "");
          link.href = URL.createObjectURL(await response.blob());
          link.download = item.product + ".zip";
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 30000);
          download.textContent = "再次下载";
        } catch {
          download.textContent = "下载失败，重试";
        } finally {
          download.disabled = false;
        }
      });
      line.append(download);
    } else if (item.kind === "software") {
      const output = node("output", "");
      const reveal = button("查看许可证", () => {
        output.textContent = output.textContent ? "" : item.license;
        reveal.textContent = output.textContent ? "隐藏许可证" : "查看许可证";
      });
      line.firstChild.append(output);
      line.append(reveal);
    } else {
      line.append(
        node(
          "span",
          item.kind === "sponsor"
            ? "感谢支持"
            : item.status === "pending"
              ? "待交付 · 请通过邮件约定时间"
              : "已交付",
        ),
      );
    }
    return line;
  }

  const loaded = request("/api/store/catalog")
    .then(async (response) => {
      if (!response.ok) throw Error();
      const { offers } = await response.json();
      catalog.replaceChildren(...offers.map(offer));
      if (!offers.length) catalog.textContent = "暂无上架作品。";
    })
    .catch(() => {
      catalog.textContent = "目录暂不可用，请稍后刷新或通过邮件联系。";
    });

  const purchases = request("/api/store/mine")
    .then(async (response) => {
      if (response.status === 401) {
        mine.replaceChildren(
          button("登录或切换账号", login),
          node("p", "用购买邮箱登录。仅凭兑换码登录的账号请先退出。"),
        );
        return;
      }
      if (!response.ok) throw Error();
      const { orders } = await response.json();
      mine.replaceChildren(...orders.map(purchase));
      if (!orders.length) mine.textContent = "暂无记录。已付款请等待核对。";
    })
    .catch(() => {
      mine.textContent = "暂时无法核对购买记录，请稍后刷新。";
    });
  if (location.hash === "#mine" || location.hash === "#contact") {
    Promise.all([loaded, purchases]).then(() => {
      if (location.hash === "#mine" || location.hash === "#contact")
        shop.querySelector(location.hash).scrollIntoView();
    });
  }
}
