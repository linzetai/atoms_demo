# Forma · Atoms Web 应用工作流复刻

从自然语言生成 Web 应用。创建者可以先修订和批准计划，在项目里观察 Pi 的编码和构建操作，点选预览元素提出修改，检查代码差异，从历史版本恢复或克隆，再把选择的版本发布到独立网址。访客打开发布页即可使用应用，创建者可以在项目里查看业务记录。

- [公网 Demo](https://101.33.196.77/)
- [公开示例 · 可跨刷新保存的私有待办](https://101.33.196.77/runtime/apps/8db781f5-129c-4284/)
- [公开示例 · 周末待办](https://101.33.196.77/runtime/apps/40b2cb23-cb1c-422a/)
- [公开示例 · 读书会报名](https://101.33.196.77/runtime/apps/6e5583a8-21e6-4d79/)
- [产品设计与交付批次](docs/PLAN.md)
- [验收记录与验证证据](docs/ACCEPTANCE.md)
- [开发和 Git 约定](AGENT.md)
- [部署与备份](deploy/README.md)

## 本机启动

需要 Node.js 22.22.1、npm，以及运行中的 Docker。macOS 可用 Colima。前端是 React + Vite，API 是 Fastify，Pi SDK 运行编码工具，SQLite 和文件系统保存项目及产物。

```bash
nvm use
npm ci
cp .env.example .env
docker build -t atoms-builder:1 scaffold
npm run dev
```

将模型密钥填入本机 `.env` 的 `DEEPSEEK_API_KEY`。打开 [平台](http://localhost:5173)。生成站点使用 [独立来源](http://127.0.0.1:3001)。首页「发现」的读书会可先浏览或克隆。设置 `ATOMS_RACE=1` 后，使用 Pro 工作区可在编辑器的运行方式中选择赛马。

生产构建使用 `npm run build`，预构建发现页示例。开发期可运行 `ATOMS_FIXTURE=1 npm run dev` 使用有可见标识的测试适配器。

## 测试

```bash
npm run check
npm test
npx playwright install chromium
npm run build
npm run test:e2e
```

`ATOMS_CHROME` 可以指定已有 Chrome 的可执行文件。使用真实模型时，先运行 `npm start`，再使用 `npm run test:live`。配置 `ATOMS_TEST_ORIGIN` 可指定运行中的平台。产物与报告保存在 `.data/live-evidence/`。在本机 2 vCPU、2 GiB Linux VM 中启用赛马，用 `node scripts/issue-code.mjs <测试数据目录>` 为该实例生成一次性兑换码，通过 `ATOMS_TEST_REDEEM_CODE` 提供给 `npm run test:capacity`。脚本注册测试账户并兑换 Pro，报告保存在 `.data/capacity-evidence/`。

## 应用运行方式

### 导入已有项目

在首页或「项目」页选择「导入项目」，上传 ZIP、项目文件夹或单个 HTML。支持静态网页、Vite 前端、Node.js API 和 Forma 导出包。确认文件清单和项目名称后，在编辑器输入修改需求。导入本身免费，调用智能体沿用现有积分规则。历史中的 V1 保存导入的源码和资源，可查看差异、恢复、克隆或下载。

项目最多 200 个文件、合计 8 MB，单个 UTF-8 源文件上限 192 KB，图片和字体单个上限 4 MB。请将 index.html 放在项目根目录、frontend 或 client。静态资源请使用相对路径。导入跳过隐藏文件、依赖目录、构建产物和自定义构建配置。请自行移除源码中的私密数据。

- 生产构建读取根目录、frontend、client、backend、server 的 package.json，在隔离容器安装 npm 公共依赖，优先使用与清单一致的 npm v2/v3 官方仓库锁文件（上限 1 MB）。不执行安装脚本，使用平台 Vite 构建。不支持私有包、本地包、需原生编译的依赖和自定义构建命令。开发用的 fixture 模式只使用本机预置的依赖。
- 普通 Node.js 后端可放在 backend 或 server 子目录。支持 index、app、server 的 JS/MJS/CJS 入口或 scripts.start 中的 node 相对路径，也支持根目录 server.js。可启动 HTTP 服务或导出请求处理函数。fetch 和 XMLHttpRequest 到 /api 的 JSON 或文本请求自动指向该版本服务。每次调用在断网容器内独立执行，适合无状态接口。外部数据库、长连接、常驻进程和持久文件写入需要适配。
- 在项目菜单或历史记录下载对应版本 ZIP，保留 forma-export.json，交给其他编辑器或 Agent 修改。回到原项目对应版本，选择「回传」上传完整目录或 ZIP。新版本成为草稿，发布前线上版本保持不变。若只想另建项目，请从首页导入。

托管后端使用 `backend/index.mjs` 导出 `handlers`，并在 `app.json` 声明 `backend.actions`。前端通过 `window.atomsBackend.call(函数名, 参数)` 调用。后端函数在独立容器中运行，`backend.model` 为 `true` 时可通过 `context.model(messages)` 调用服务端模型。

### 应用账户、积分和云端记录

在 app.json 中为需要授权的集合设置 mode 为 account，可通过 window.atomsData 创建、查询、修改和删除仅本人可见的记录。预览与发布数据分开，访客不会自动产生账户记录。原有 private 集合继续按浏览器访客隔离。

~~~json
{
  "backend": {"actions":["interpret"], "model":true, "metered":["interpret"]},
  "collections": {"notes":{"mode":"account","fields":{"note":"string"}}}
}
~~~

- 调用 window.atomsAccount.status() 查看 loggedIn、display、available、freeRemaining、cost，调用 window.atomsAccount.login() 在 Forma 打开登录。应用拿不到密码、会话令牌或模型密钥。
- 以 window.atomsBackend.call('interpret', input) 发起 AI 请求。访客每个项目每天免费一次，按浏览器访客标识计算，北京时间零点重置。登录用户由 Forma 确认后从个人账户预留 1 积分，模型与函数成功返回后结算，失败释放。可在设置中的积分明细按项目核对。平台原有模型调用总量限制仍生效。


### 项目数据

生成项目可使用 React、CSS 和哈希路由。在 `app.json` 声明集合。报名表等仅提交集合用 `window.atomsData.create` 写入，项目所有者在编辑器查看预览与线上记录。待办等访客私有集合可声明为 `{"collections":{"tasks":{"mode":"private","fields":{"title":"string","done":"boolean"}}}}`。通过 `atomsData.list('tasks')` 读取本浏览器的记录，使用 `create(collection, fields)`、`update(collection, id, fields)` 和 `delete(collection, id)` 修改。预览和线上分别保存，回退版本保留数据，克隆项目从空集合开始。导出的应用在独立部署时可接入自己的数据服务。

匿名用户可直接创建项目，初始有 8 分。注册后可在设置中认领本浏览器的项目，并在其他设备登录。工作区支持通过一次性邀请加入编辑者和查看者。Free 账户初始有 20 分，兑换 Pro 增加 100 分、有效期 30 天。规划与修订各 1 分，构建 3 分，双路赛马共 6 分。失败和取消会释放相应预留积分。

## 笔试结果回收

- 线上 Demo 地址使用 [Forma 公网入口](https://101.33.196.77/)。
- 源码地址使用 [公开 GitHub 仓库](https://github.com/linzetai/atoms_demo)。
- 实现说明与验证证据附 [产品计划](docs/PLAN.md) 和 [验收记录](docs/ACCEPTANCE.md)。实现重点是从规划和真实代码生成到预览、迭代及发布的完整流程。平台采用 Pi SDK、离线容器构建和 SQLite，单机构建串行。已支持账号认领、按角色协作、积分流水和访客私有数据。访客私有数据通过原浏览器找回。
