# Z-hang Observatory

站点仍由 Astro 生成静态页面。内容、文件记录和 Owner 审阅流程沿用原有入口。网页发布与 Cloudflare Worker 部署相互独立。

## 本地预览与回归

在 `hub` 下使用仓库要求的 Node 和已有依赖，按 GitHub Pages 子路径构建。

```powershell
$env:SITE_URL = 'https://z-hang729.github.io'
$env:SITE_BASE_PATH = '/Z-hang-Homepage'
$env:PUBLIC_OWNER_BACKEND_URL = ''
npm run check
npm test
npm run build
npm run preview -- --port 4322
```

在另一窗口进入同一目录运行只面向本地预览的测试。Chrome 可以通过 `BROWSER_PATH` 指定。测试只用独立浏览器配置。

```powershell
$env:SITE_BASE_PATH = '/Z-hang-Homepage'
$env:QA_URL = 'http://127.0.0.1:4322'
npm run test:browser
node scripts/observatory-qa.mjs
node scripts/search-browser-qa.mjs
npm run test:publication
```

`observatory-qa.mjs` 检查当前首页配置、键盘与低动效、实际混排字形、图谱和资料导航。若以后经 Owner 授权修改首页可见区块或公开样本，先核对测试所依据的数据条件。`search-browser-qa.mjs` 使用回环代理给选定资源返回 503，检查人工重试、历史、筛选、快捷键和无脚本入口。`test:publication` 在隔离副本生成合成记录，检查公开页面和实际 Pagefind 片段。

原始文件以其公开页面给出的下载地址、大小和校验和为准。公开文件服务可能限制浏览器来源。本地预览收到跨域拒绝时，保留来源限制。可用已核验的六页公开讲义运行 `node scripts/pdf-bfcache-qa.mjs "讲义的本地路径"`，该脚本通过独立的本地 HTTP 服务测试真实 PDF.js 渲染与两次历史返回。省略路径时只使用合成 PDF。

## 维护要点

- `src/styles/global.css` 管理配色、文字和公共控件。档案、阅读、文件和研究页面各自引入专用样式。英文常用字形由改名的 Z-hang Observatory 字体子集提供，其余字形回退到未修改的 Adobe 原版。更新时按[字体说明](../public/fonts/NOTICE.txt)重新生成并用 `--check` 核验。常规构建直接使用已提交的 WOFF2 和 CSS，无需 Python。
- `HeroAnimationLibrary.astro` 保留服务端太阳风图。其余场景首次选择时才加载。太阳表面是程序绘制的示意纹理，`node scripts/render-solar-texture.mjs` 可重新生成。小型中文补充分片使用 `scripts/build-optics-font.py` 和原有 Site Kai 字形，常规构建无需 Python。
- 搜索专页和弹窗互斥。档案和文件库保留局部 `q`，站内检索用 `siteQ`，其他页面沿用 `q`。从弹窗打开专页时只传递全站检索词，原页的过滤条件由浏览历史保留。专页“复制搜索词链接”复制当前网址。Pagefind 的临时标签与类型勾选仅在当前控件中生效。
- 原 Pagefind UI 的 `bundlePath` 指向 `public/search-client/`。这个浏览器 Worker 只调用构建生成的 Pagefind API，检测分片请求失败并按需读取结果正文。它不持有第二份索引，也不改变页面的网络接口。升级 Pagefind 后应运行完整故障注入测试。
- 生产构建中，Markdown 编译和静态渲染各使用独立的只读知识源。公开图谱单独投影，保留父级可见性和示例标记。开发模式与命令行读取实时文件。文件在规范化前检查发布状态，直接访问权限与公开发现分开处理。
- 回滚按提交逆序进行。保留原件、内容、已有未提交修改及 Owner 发布记录。站点分支的提交不会自动上线，合入部署分支前需独立复核。
