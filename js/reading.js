const readingTools = document.querySelector('.reading-copy');
readingTools.querySelector('button').addEventListener('click', async () => {
  const status = readingTools.querySelector('[role=status]');
  const article = readingTools.closest('article');
  const prose = article.querySelector('.sh-prose').cloneNode(true);
  prose.querySelectorAll('script, style, button, .katex-mathml').forEach(node => node.remove());
  const material = [
    article.querySelector('h1').innerText,
    document.querySelector('link[rel=canonical]').href,
    prose.textContent.trim()
  ].join('\n\n');
  try {
    await navigator.clipboard.writeText(material);
    status.textContent = '已复制原文和链接。';
  } catch {
    status.textContent = '无法写入剪贴板，请选中正文手动复制。';
  }
});
