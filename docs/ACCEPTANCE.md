# 验收记录

2026 年 12 月 11 日通过本机回归和公网浏览器验收。公网部署版本为 [`8373ea2`](https://github.com/linzetai/atoms_demo/tree/8373ea2)，后续提交补充回归与证据。评审可打开 [Forma 公网 Demo](https://101.33.196.77/) 或直接操作 [现场生成的周末待办](https://101.33.196.77/runtime/apps/40b2cb23-cb1c-422a/)。

| 用例 | 批次 | 操作与预期 | 实际结果与证据 |
|---|---|---|---|
| DOC-01 | B0 | 从开发指南定位产品、交付与测试方法 | 通过。[`58b9a1b`](https://github.com/linzetai/atoms_demo/commit/58b9a1b) · [产品计划](PLAN.md) |
| RUN-01 | B1 | 无登录新建待办，添加并完成任务，刷新找回项目 | 公网通过。DeepSeek Flash 运行 `fc3575cf-8b6a-431a-9f8f-c0322fb8af1e)。[公网编辑器](evidence/public-editor.png) |
| RUN-02 | B2 | 保存计划再批准，确认只启动一个构建。断开后续看事件，分别触发失败、取消、超时与重启 | API 回归通过。事件按游标续传，失败或取消后最近成功版本仍可打开。[`e88e374`](https://github.com/linzetai/atoms_demo/commit/e88e374) · [API 回归](../test/platform.test.mjs) |
| EDIT-01 | B3 | 在手机预览点中报名按钮，提出修改，打开差异 | Chrome 测试适配器通过。另用真实 DeepSeek Flash 迭代同类产品。[手机预览](evidence/design-mobile.png) · [真实工具记录](evidence/live.json) |
| VER-01 | B4 | 操作发现页后克隆，恢复旧版本，导出源码 | 窄屏克隆与 API 恢复通过。将真实生成的 ZIP 解压到空目录，`npm ci` 与 `npm run build` 均成功。[`4d82f7e`](https://github.com/linzetai/atoms_demo/commit/4d82f7e) · [浏览器回归](../test/browser/workflow.spec.mjs) |
| PUB-01 | B5 | 在预览和独立访客会话分别报名；同一网址显式更新、回滚并保留记录 | 公网预览和独立访客分别报名，创建者读到两套记录。数据库副本恢复后还能打开发布版并读到原业务记录。[公网报名截图](evidence/public-registration.png) · [可操作的读书会](https://101.33.196.77/runtime/apps/6e5583a8-21e6-4d79/) ·[`b2fec30`](https://github.com/linzetai/atoms_demo/commit/b2fec30) · [真实场景记录](evidence/live.json) |
| RACE-01 | B6 | 验证候选各自独立，选 B 并继续，注入 A 失败 | API 回归通过。等规格真实模型环境两路均构建成功并选定候选。[`902fab1`](https://github.com/linzetai/atoms_demo/commit/902fab1) · [容量报告](evidence/capacity.json) |
| LIVE-01 | B7 | 读书会和费用清单各用真实模型生成，再各迭代一次 | 两种需求均通过。读书会实测规划、修改、独立会话报名及记录查询。费用清单在改标题前后均保留即时筛选。[读书会](evidence/reading-club.png) · [费用清单](evidence/expenses.png) · [运行 ID 与耗时](evidence/live.json) |
| CAP-01 | B7 | 本机 2 vCPU、2 GiB 的 Linux VM 连续三次生成，随后真实双路赛马，同时访问已上线应用 | 五路构建均成功。139 次发布页探测零失败，p95 8 ms，最低可用内存 1,372 MiB，内核日志无 OOM。公网已启用赛马。[容量报告](evidence/capacity.json) |
| DEP-01 | B7 | 独立浏览器打开公网，真实生成、编辑并发布，另开会话操作访客应用 | 通过。公网 HTTPS 证书有效，访客可操作发布版，访问创建者项目返回 404。仓库无需登录即可访问。[公网首页](evidence/public-home.png) · [访客手机视图](evidence/public-mobile.png) |

## 如何复验

1. 在 [公网首页](https://101.33.196.77/) 输入自己的需求。可以选择「计划」，先修改并保存方案，再批准，观察真实工具活动。
2. 在项目预览操作生成页面。切换手机视口，点击「选择元素」，选中按钮后要求修改。打开代码差异确认结果。
3. 发布当前草稿，用独立浏览器访问发布链接。修改草稿并更新前后分别访问同一链接，在历史里恢复上一版本并再次发布。
4. 要验证持久数据，可从发现克隆读书会。在预览和已发布应用分别用测试数据报名，再回到项目「数据」查看两条记录。
5. 本机按 README 命令复现。Playwright 用例使用带标记的测试适配器。运行 `ATOMS_SHARED_ENTRY=1 npm run test:e2e` 可检验生产的同端口入口，覆盖沙箱不透明来源及平台 API 隔离。真实模型与容量测试各有独立命令和报告。

公网 8443 入站探测超时，本次发布从 443 的 `/runtime/` 路径转发到独立产物服务。Chrome 验证生成页面的文档来源为 `null`，产物 CSP 只授权该路径的资源和数据请求。证书通过 443 完成自动管理。

## 第二阶段验收

| 用例 | 批次 | 操作与预期 | 实际结果 | 提交及证据 |
|---|---|---|---|---|
| ACCOUNT | B8 | 原浏览器认领旧项目，第二浏览器登录并重启服务，项目、设置、版本、公开链接和记录均可找回 | 待执行 | 待记录 |
| TEAM | B9 | 邀请编辑者与查看者，按角色检查项目、运行、预览、发布和移除后的授权 | 待执行 | 待记录 |
| CREDITS | B10 | 兑换、生成、重复请求、赛马、失败和取消，核对余额与流水 | 待执行 | 待记录 |
| DATA | B11 | 真实待办跨刷新，独立访客隔离，报名名单仅所有者可见，验证版本与重启 | 待执行 | 待记录 |
| DESIGN | B12 | 检查 1440 px 和 390 px 的首页、项目、编辑器、设置和套餐 | 待执行 | 待记录 |
| RELEASE | B13 | 迁移、恢复、真模型、容量与公网冒烟 | 待执行 | 待记录 |
