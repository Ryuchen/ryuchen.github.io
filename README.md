# Sweet House · GitHub Pages

[访问博客](https://ryuchen.github.io/) · [编辑文章](https://github.com/Ryuchen/Hugo-Blog/tree/develop/content/posts) · [浏览线上版本](https://github.com/Ryuchen/ryuchen.github.io/tree/main)

这里保存浏览器最终收到的 HTML、样式、脚本和静态资源。GitHub 默认展示 `develop` 的维护说明，线上站点由 **`main` 根目录** 提供。`legacy` 保存分支迁移时的发布版本。

## 一次发布经过哪些检查

1. 在 [Hugo-Blog](https://github.com/Ryuchen/Hugo-Blog) 确认待发布的 `main` 提交，使用 Hugo Extended 0.148.2 构建并检查图床。
2. 用 [pages-compat.sh](scripts/pages-compat.sh) 检查旧页面路由并保留历史图片。比对文件清单，特别留意批量删除的 CSS、JS 与图片。
3. 同步到这里的 `main`，保留 `.git`、`.github`、`.nojekyll` 和 `scripts`。推送后核对 Pages 的构建提交、首页、目标文章与一条旧链接。

## 只做预演

在 [Publish Hugo blog](.github/workflows/publish-hugo.yml) 中选择 `main`，填入源码仓库 `main` 当前完整 SHA，保持 `publish` 关闭。工作流会比对提交并上传 `pages-preview`。源码已前进时请重新审核。当前发布方式为分支发布，工作流的正式部署选项仅供改用 GitHub Actions 托管后使用。

## 线上出现异常

文章内容有误时回到源码修订。若仅本次产物有问题，可审阅后在 `main` 上回退对应发布提交，并确认 Pages 重建成功。回退前保留后续文章和兼容资源，避免用过期快照覆盖整站。
