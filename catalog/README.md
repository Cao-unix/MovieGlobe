# 取景地索引

网站只下载生成好的两个 JSON 文件。这里的脚本独立运行，更新时不用豆瓣账号、Cookie 或 API 密钥，也不会读取个人片单。

## 更新与校验

在项目根目录使用 Node.js 22 以上版本执行下面的命令。

```sh
npm --prefix catalog ci
npm --prefix catalog run update
npm --prefix catalog test
```

脚本串行请求 [Wikidata Query Service](https://query.wikidata.org/)，每次查询后暂停三秒，原始结果写到本地 `.cache/catalog/`。若服务超时或限流，请等待后再运行，遵循响应中的 `Retry-After`。下载、解析失败或数据量异常下降时，脚本在替换线上数据文件前停止。检查测试结果和两个文件的差异，再按项目正常流程发布。只在本机已有一次完整、成功的快照时使用 `npm --prefix catalog run update -- --cached` 离线重建。

## 匹配规则

- [locations.json](../web/data/locations.json) 以 [豆瓣电影编号 P4529](https://www.wikidata.org/wiki/Property:P4529) 精确匹配。同一编号指向多个作品时，跳过该编号。
- [fallback.json](../web/data/fallback.json) 只含没有豆瓣编号、具备标题和首发年份的作品。仅在精确匹配失败后，使用规范化片名或原名和年份的唯一组合。多个候选、翻译差异和不同版本的上映年份都可能导致无法匹配。
- 两个文件都采用八列数组。依次为字符串编号（后备文件为空字符串）、标题、年份或 `null`、纬度、经度、地名、Wikidata 作品 Q 号、原名或其他标题。源记录链接格式为 `https://www.wikidata.org/wiki/{Q号}#P915`。
- 标题取维基数据中文标签、英文标签或 [P1476](https://www.wikidata.org/wiki/Property:P1476) 记录的标题。年份取 [P577](https://www.wikidata.org/wiki/Property:P577) 的最早年份。地名优先简体中文，再按可用语言回退。中文展示用 [OpenCC-JS](https://github.com/nk2028/opencc-js) 在构建时转换。

## 来源与精度

使用 [Wikidata 结构化数据](https://www.wikidata.org/wiki/Wikidata:Licensing)，依据 [CC0](https://creativecommons.org/publicdomain/zero/1.0/) 提供。所有坐标都来自作品的 [拍摄地点 P915](https://www.wikidata.org/wiki/Property:P915) 对应地点的 [坐标 P625](https://www.wikidata.org/wiki/Property:P625)。[P297](https://www.wikidata.org/wiki/Property:P297) 只辅助排序。查询见 [queries.mjs](queries.mjs)。

每部作品选择一个有坐标的取景地。优先选择可识别的具体场所，同级优先选择其他作品较少使用的地点。未使用剧情发生地、出品国或导演国籍补点。国家、省州和城市级的记录采用该地理实体的代表坐标，不能据此定位具体镜头。只标到大洲、没有地名、坐标越界或存在冲突的条目会被过滤。Wikidata 社区资料可能缺失或有误，可通过作品 Q 号核查。
