# 长期维护指南

按照 [持续维护清单](MAINTENANCE-MILESTONES.md) 核对长期需求、当前改动和下一批次。每次发布的实际结果追加到 [验证记录](VERIFICATION.md)。

## 内容的发布状态

旧条目未填状态时沿用正文的公开发布规则。新条目可在 YAML frontmatter 设置 `visibility: public` 或 `visibility: unlisted`。公开条目进入归档与搜索，未列出条目可以直接访问，并从公开目录、站点地图、RSS、搜索和公开知识图谱中排除。对于未列出条目，请直接分享其阅读网址。

设置 `publicationStatus: draft` 或 `draft: true` 的条目仅留在本地。归档、私密和草稿条目不生成详情页。课程章节和科研日志遵循自身及父条目中更严格的状态。工作台、研究计划及导出页面使用可公开的科研记录。

公开 Git 仓库及已上传的附件可能保留原文与历史。私密内容和原件应留在本地或需要登录的独立存储中。从站点取消发布不会移除 Git 历史或收回已分享的附件。

在 `hub/` 运行 `npm run test:publication` 可在独立副本中构建合成的公开、未列出和草稿记录。检查会覆盖直接路径、子条目、站点地图、知识图谱及实际生成的 Pagefind 索引。

## 浏览与分享科研归档

科研网格使用条目的编辑顺序。选中时间轴后，项目按记录的开始日期从新到旧排列。相同日期沿用编辑顺序。当前视图和筛选可通过网址分享，例如 `/research/?view=timeline`。卡片会显示填写过的合作者及适合公开的资料入口。

日志支持组合筛选。分享项目时间线时可保留筛选条件。单条日志有独立阅读网址，时间线锚点可直达该条。导入后的目录、科研卡片、日志、RSS 和站点地图可使用 `npm run test:archive-import` 一起核对。

分享 PNG 使用 `profile.yaml` 中已有的显示名、研究方向和学校信息。原件或记录改动后填写相应的更新日期。站点地图优先使用这些已记录的日期，项目页还会考虑实际显示的公开日志。[站点地图协议](https://www.sitemaps.org/protocol.html)

## 半年以后从哪里开始

进入 `academic-site/hub/`，读取 README 与 `package.json`，确认使用 Node.js 24。运行 `npm ci`、`npm run dev`，先查看网站和已有内容，再修改。源码在 `src/`，公开附件在 `public/`；`dist/` 为自动生成文件，修改它不会持续保留。

常规更新顺序：`git pull --ff-only` → 编辑或 `npm run admin` → 浏览器预览 → `npm run check` → `npm test` → `npm run build` → `git diff` → commit / push。若没有远程仓库，跳过 pull / push，先保留本地备份。

## 新增科研、课程和项目

复制同类别的 `index.md` 到新 slug 目录，修改全部 frontmatter。将 `demo` 改为 `false` 的前提是正文确实描述你的真实工作；不要仅去掉 Demo 标签而保留样例结论。填写有效的 `date` 与 `updated`，后者不能早于前者。

- 科研：`src/content/research/{slug}/index.md`，填写 status。
- 课程：`src/content/notes/{slug}/index.md`，填写 course / semester / category / progress。
- 项目：`src/content/projects/{slug}/index.md`，填写 techStack 与真实链接。

设置 `featured: true` 可加入主页精选，最近内容与标签由 collection 自动计算。新建内容不需要修改 Astro 路由。稳定 URL 由文件夹决定；更名标题不更改目录。确需改 slug 时，同时更新日志的 project、内容链接以及引用它的附件路径，并保留迁移记录。

## 添加科研日志

在 `src/content/logs/{research-slug}/` 新建 `YYYY-MM-DD.md`，frontmatter 写 `title`、`project`、`date`。当天多次更新可用 `YYYY-MM-DD-topic.md`，日期字段仍使用有效的日历日期。每条日志记录问题、输入、假设、实现版本、结果与下一步；区分实际结果与计划。项目页面按日期组织日志。

导入新项目时，可把更新放在源文件夹的 `logs/`。导入器根据文件名中的日期或 YAML `date` 生成日志页面。两处都有日期时必须一致。标题可来自 YAML 或正文一级标题。无日期的说明文档仍生成普通阅读页。使用 `--dry-run` 预览每条日志的网址。

## 导入整个文件夹

用 README 的 import 命令或本地 Admin 导入。源目录保持不变，目标已经存在时停止导入。请选择新的 slug 或先手动整理，不要通过删除已有目录解决冲突。生成的 `metadata.yaml` 记录原文件名、层级、文件类型、字节数与略过原因。

本地 `/admin/` 的 **导入文件夹** 接受单个文件夹。选择条目类型并补填需要指定的字段，点击 **预览导入**，核对目标、原件和日志，再点击 **导入到本地网站**。有待确认的预览或正在处理导入时，刷新和离页会触发浏览器确认。浏览器入口按 140 MiB 的单次 JSON 请求大小检查，其中包括 Base64 编码。较大的导入可使用 CLI。公开 `/admin/` 提供只读说明。

在 CLI 命令末尾加 `--dry-run` 可先查看目标、文件分类、略过原因和选中的 README 与封面。此模式跳过交互问答并使用提供的参数与默认值。移除该选项后，导入器会重新扫描目录并检查冲突。只在适合公开的目录执行正式导入。

修改展示信息只编辑 `index.md` frontmatter。阅读子页面位于项目的 `files/`，公开副本位于 `public/uploads/`。后续修改阅读内容应编辑网站副本，原始研究文件仍在原目录管理。import 不是双向同步工具；重新导入也不会覆盖既有网站资料。

导入的日志阅读副本位于 `src/content/logs/{research-slug}/`。原件可从日志页下载，同一项目内的相对链接会指到对应日志、文档或附件。带非公开状态的源日志保留在本地，清单仅记录数量。准备公开一条日志后，可用 Owner 的 **Add research log** 为已有项目新增条目。

导入的 Markdown / MDX 视为资料：原文件名和内容保留在下载副本中，阅读页统一生成 `.md`，MDX 的 import、export、表达式和组件不执行。原始 HTML 显示为文本；代码块、公式、Markdown 图片和链接继续正常显示。若同一目录有同名的 `.md` 与 `.mdx`，导入会停止以避免阅读 URL 冲突，请先给其中一份资料改名。需要使用可执行 MDX 组件时，应由你在网站源码中审查并手工添加。

用 `npm run test:archive-import` 检查真实导入命令与构建。在隔离目录中，它会生成一套嵌套科研与课程文件、验证原件校验值，并检查课程阅读、PDF、数学和代码，以及从合成 FITS 到文件、数据集、运行和图表的关联。合成夹具仅用于验收。

## 添加 PDF、图片和代码

将可公开的小文件放到 `public/uploads/{kind}/{slug}/`，在 attachments 写 `/uploads/{kind}/{slug}/filename.pdf`。使用 title 给文件一个易读标题，`type: pdf` 提供 PDF 预览。

图片在正文使用 Markdown 图片语法并填写有意义的 alt 文本，说明图注、数据来源、处理方式和单位。图像大小适度，保持清晰；原始观测数据不作为网页图片上传。代码说明环境、依赖、用途和运行限制；没有实际执行验证时不要宣称可独立运行。

FITS / FTS / FIT、IDL SAVE、视频、压缩包等原件通过 Owner 文件队列保存到 GitHub Releases；超过当前安全中转容量的文件需要配置 R2 浏览器直传，也可以录入稳定外部链接。网站源码只保存 metadata 与阅读页，不把大型原件放进 Git 历史。研究归档保留本机原始资料；公开资源同时记录提供者、版本、日期精度、许可或公开范围。需要永久学术引用时使用 DOI / 机构稳定地址。操作见 [FILE-STORAGE.md](FILE-STORAGE.md)。

为大型 FITS 图像准备网站预览时，可先本地生成小型 PNG，再关联到带原件校验值的 File Library 记录。命令和支持范围见 [文件库的 FITS 快速预览说明](FILE-LIBRARY.md#为较大的-fits-原件生成快速预览)。

## 修改头像、CV 和联系方式

上传真实头像和 CV PDF 到 `public/uploads/`，编辑 `profile.yaml` 的 `avatar` 与 `cvPdf`；确认文件存在后再设置路径。`email`、`github`、其他 links 都是公开信息，空字符串代表不公开。未知 ORCID、Scholar、论文、奖项、导师信息保持空，不填占位链接。

网页 CV 与默认下载 PDF 都使用同一份履历数据。构建会生成默认 PDF。若在 `cvPdf` 中指定了独立 PDF，请在更新履历时同时检查该文件。

## 修改主页和全站样式

主页个人信息、Currently、教育和 timeline 编辑 `profile.yaml`；导航编辑 `navigation.yaml`；网站日志编辑 `changelog.yaml`。精选顺序与状态由内容的 metadata 控制。布局变化才编辑 `src/pages/`、`src/components/`、`src/layouts/`。

颜色、字号、间距与组件状态集中在 `src/styles/`。同时检查 light / dark，320–390 px 手机与桌面宽度。用 Tab 检查焦点、键盘菜单和搜索；启用 reduced motion 后动画应停止或减少。长标题、中文、数学、代码、表格与 PDF 是常见溢出来源。

## 搜索、数学和图表

Pagefind 索引由 build 生成，每次发布前必须重新 build。开发服务器提示索引未生成时，运行 build 后用 preview 验证。正文数学使用 KaTeX 支持的 LaTeX 命令；复杂宏、错误括号、遗漏 `$` 会导致渲染失败。Mermaid 用 fenced block，图中文字避免非必要 HTML；先查看控制台和图本身。

## 部署与域名

GitHub Pages 设置 Source 为 GitHub Actions，工作流构建 `hub/`。自动从 Pages 配置读取 origin / base，必要时用 repository Variables 覆盖 `SITE_URL` 与 `SITE_BASE_PATH`。`REPO_URL` 来自当前仓库，未配置远程时源码与 Edit 链接不伪造。

用户名站点通常使用 `/`；普通项目站点使用 `/仓库名`。base 只在构建配置中设置，内容写根相对路径。自定义域名需配置真实 DNS、Pages 域名与 `public/CNAME`，重新构建后检查 HTTPS、canonical、sitemap 与 RSS。

首次实际发布需要 GitHub 账号、仓库选择与授权；本地 build 成功不等于已部署。线上检查 Actions deployment 的实际 URL 和完成状态。

## 回滚

若已发布提交有问题，先记录错误提交。在有远端的正常分支上，使用 `git revert COMMIT_SHA` 创建一个反向提交，验证后 push，工作流重新发布。不要对共享 main 使用 reset + force push。

仅撤回一个尚未提交的文件时，先保存你的本地副本，再用 `git restore -- path/to/file`；这是会丢失该文件未提交编辑的动作，必须明确知道要撤回什么。新的素材目录不要直接批量删除，先确认备份和引用。

## 备份与升级

Git 保存网站源码和公开附件；原始科学数据、旧网站本地数据库、私人课程资料另做备份。需要脱离 GitHub 的恢复副本时，可在父目录运行 `git bundle create academic-site-backup.bundle --all`；该 bundle 只包含已提交历史，未提交文件和原始数据仍需单独备份。

依赖升级在独立分支进行：检查官方 release / migration 文档，更新 package 与 lockfile，运行 check / test / build 与浏览器 QA。不要定期盲目使用 `npm audit fix --force`。README 的版本描述应与实际 lockfile 保持一致。

## 核对页面的加载表现

先完整构建当前版本，在 `.local/` 中保留一份基线 `dist`。使用相同的 `SITE_BASE_PATH` 构建候选版本后，在 `hub/` 中运行以下命令。

```powershell
node scripts/performance-qa.mjs --baseline .local/perf-baseline --candidate dist --runs 3 --verify-language yes
```

报告默认写入 `.local/performance-qa/results.json`。对比用同一台 Chrome 或 Edge、相同网络与 CPU 设置的三次冷加载中位数。需要复验时可用 `--routes /,/notes/` 缩短范围。把资源体积和布局偏移一起核对。实测中位数用于本机复现，真实访客 Core Web Vitals 使用现场数据。[Web Vitals 指标说明](https://web.dev/articles/vitals)

浏览页的封面和头像可使用本地生成的 WebP 显示副本，原件下载继续使用其公开地址。英文首次访问只加载语言开关，选择中文时载入词库。Owner 编辑样式随编辑功能载入；支持数学正文的页面仍带公式样式。

中文界面优先使用设备已有的楷体。缺少楷体时，浏览器从本站加载对应字符的 WOFF2 字库。源字体是 [霞鹜文楷 GB 轻便版 v1.530](https://github.com/lxgw/LxgwWenKaiGB-Lite/releases/tag/v1.530)，许可证位于 `public/fonts/`。新增大量中文文案时可用 `uv run --no-project --with 'fonttools[woff]==4.69.1' python scripts/build-kai-font.py <原版 TTF> <原版 OFL.txt>` 重建常用字和扩展字库。普通构建直接使用仓库里的字体产物。

## 未来扩展

publications collection 已预留 Paper / Conference / Poster / Talk / Software / Dataset。真实成果出现后再填。书目已支持 BibTeX 导出。中英文界面目前共用阅读网址，并通过浏览器保存选定语言。

旧网站迁移应独立审查原始文件、来源、可公开范围、旧 URL 与新 metadata 的映射，保持历史数据与提供者文件名。新站不会自动下载旧 Sites 或原研究目录的全部资产。
