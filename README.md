# MovieGlobe · 电影地球

**[打开网站](https://cao-unix.github.io/MovieGlobe/)　·　[先看 30 部电影的示例](https://cao-unix.github.io/MovieGlobe/#example)**

输入豆瓣 ID 或个人主页链接，就能在浏览器里转动地球，探索公开「看过」片单里的电影在哪里拍摄。手机和电脑均可使用。无需安装程序、登录豆瓣或提供 Cookie。

![MovieGlobe 首页](docs/movieglobe.jpg)

## 怎么用

1. 在豆瓣个人主页复制网址，粘贴到输入框，点 **生成地球**。也可以只填网址中 `/people/` 后面的 ID 或自定义用户名。
2. 首批影片读完就能操作。拖动或双指缩放，点击光点查看影片。数字代表同一地点或相邻位置的影片数量。放大地球可分开附近的点，卡片上的「附近」可以切换影片。
3. 搜索中文片名、原名、年份或取景地。选择「待定位」查看没有匹配到可靠地点的作品。点影片卡片的「取景出处」核对原始资料。
4. 复制链接分享，或下载 JSON。豆瓣片单的分享链接包含用户名或 ID，访问者将重新读取公开片单。导入 JSON 可以在本机重新查看，文件内容只在浏览器处理。

**进度和隐私**　一次 37 页的实际浏览器测试中，首批约 2 秒出现，读取完 536 条公开记录约 73 秒，其中 260 部有取景地，合并为 161 个坐标。这是单次样本，速度和覆盖率随豆瓣响应、网络与片单变化。豆瓣可能隐藏部分记录、要求登录或暂停访问。遇到限制会停止，保留已完成的进度。待限制解除后点击「继续读取」。如果片单已改变，使用刷新按钮重新读取。

**公开副本**　在首页输入 `@ashuuu` 或直接打开 [Ashuuu 的电影地球](https://cao-unix.github.io/MovieGlobe/#archive/ashuuu)。影片来自作者的个人网站，可能晚于豆瓣更新。读取、刷新和分享副本只使用别名。没有 `@` 的用户名按普通豆瓣账号处理，读取失败时不会跳到同名副本。

自行部署时，可在 `web/import.mjs` 的 `archives` 中移除示例，或为自己的 [个人网站](https://github.com/Cao-unix/douban-to-personal-site) 配置独立别名、显示名和站点地址。别名使用小写英文字母、数字、下划线或连字符，长度不超过 48 个字符。站点地址以 `/` 结尾，并允许跨域读取 `data/works.json`。

公开站点的读取服务按页访问豆瓣，只返回影片编号、片名、原名、年份、封面地址及匹配的取景信息。应用服务端不保存个人报告、短评或评分。当前浏览器可复用最近一份片单 24 小时，可在「使用说明」中清除。浏览器可能直接请求封面，资源站不可用时显示按影片生成的插画。演示片单的部分缩略图来自作者已有的公开画廊。

## 地图标了什么

取景地来自 [Wikidata P915](https://www.wikidata.org/wiki/Property:P915)，坐标来自对应地点的 [P625](https://www.wikidata.org/wiki/Property:P625)。每部作品选一个有坐标的拍摄地点。优先按豆瓣条目编号查找，未命中时用唯一的片名与年份组合尝试后备匹配。片名匹配可能出错，地点有时只精确到城市或地区，区域中心不代表某个具体镜头的机位。缺失记录不会用制片国家或剧情地点补齐。

- [取景地索引的生成、来源和精度](catalog/README.md)
- [NASA 夜间灯光与 Natural Earth 底图说明](web/assets/earth.md)

## 本地开发

主站使用原生 ES 模块，开发服务器只需要 Node.js 22 或更新版本。在仓库根目录运行以下命令。

```sh
node serve.mjs
```

打开 [本机开发站](http://127.0.0.1:4190/)。本地服务只监听回环地址，静态文件来自 `web/`，`/page` 使用与线上相同的公开列表解析逻辑。可以通过环境变量 `PORT` 更改端口。

| 路径 | 用途 |
| --- | --- |
| `web/globe.mjs` | WebGL 球面、Canvas 降级、屏幕网格聚合与视口拾取。隐藏时停止绘制 |
| `web/library.mjs` | 豆瓣 ID 哈希索引、片名年份匹配、按最短相邻字符索引缩小搜索范围 |
| `web/import.mjs` | 分页、取消与断点续读。线上每两秒启动一次请求，同时在途最多两页 |
| `server/worker.mjs` | 无状态的公开片单读取服务，固定豆瓣域名，限制请求大小和并发 |
| `catalog/` | 从 Wikidata 构建可静态托管的取景地索引 |
| `tests/` | 模拟数据测试，不需要访问豆瓣 |

### 测试和维护

```sh
node --test tests/*.test.mjs
npm --prefix catalog ci
npm --prefix catalog test
```

更新取景地库时执行 `npm --prefix catalog run update`，再跑索引测试并检查 `web/data/` 的变动。更新与日常读取相互独立。更新索引后请重新发布 Worker 和静态资源。取景地快照随代码维护，当前没有定时更新任务。

### 部署

本项目的公开入口使用 GitHub Pages，列表读取服务单独部署为 Worker。前端首次打开只加载界面、示例和本地球面纹理。在线读取时由 Worker 直接返回取景坐标，浏览器无需下载完整索引。仅使用个人主页副本、本地开发、导入缺少坐标的 JSON 和兼容旧缓存时才在浏览器加载索引。

1. 在 `server/worker.mjs` 配置自己的 HTTPS 站点源 `origin` 和跳转入口 `home`。运行 `node server/bundle.mjs movieglobe-worker.local` 构建内含坐标索引的单文件，将生成文件作为 ES module 单独部署至支持 Fetch API 的 Worker 服务。线上访问 `/` 会跳转到站点，`POST /page` 只接受该站点的来源。
2. 把 `web/import.mjs` 的 `remote` 指向自己的服务地址，`serve.mjs` 中的本地开发适配来源也要同步。若更换示例图床，可修改 `web/ui.mjs` 的 `poster`。无需数据库或豆瓣登录凭据。
3. 在主分支提交变更后，运行 `git subtree push --prefix web origin gh-pages`。首次发布在 GitHub Pages 选择 `gh-pages` 分支根目录。以后只更新静态资源时重复这条命令，读取服务单独发布。

### 保留的开发版本

- **Python + React**　Python 3.10+ 下执行 `python start.py`，按提示输入 ID。生成 `frontend/public/movies.json` 后进入 `frontend`，依次运行 `npm ci` 和 `npm run dev`。本地导入器仅使用精确编号匹配。
- **FastAPI + SQLite**　如需自行托管持久报告，请看 [Python 服务说明](public_app/README.md)。报告对能访问该服务并知道 ID 的人可见。默认仅在本机监听。

原仓库里的 `scraper` 是一个没有子模块网址的 Git 引用。现有 Python 入口直接使用 `public_app/pipeline.py` 和仓库里的坐标索引，不需要找回旧模块或申请 API 密钥。
