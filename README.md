# Forma · Atoms Web 应用工作流复刻

从自然语言生成 Web 应用。创建者可以先修订和批准计划，在项目里观察 Pi 的编码和构建操作，点选预览元素提出修改，检查代码差异，从历史版本恢复或克隆，再把选择的版本发布到独立网址。访客打开发布页即可使用应用，创建者可以在项目里查看业务记录。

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

将模型密钥填入本机 `.env` 的 `DEEPSEEK_API_KEY`。打开 [平台](http://localhost:5173)。生成站点使用 [独立来源](http://127.0.0.1:3001)。首页「发现」的读书会可先浏览或克隆。设置 `ATOMS_RACE=1` 可在编辑器的运行方式中选择赛马。

生产构建使用 `npm run build`，预构建发现页示例。开发期可运行 `ATOMS_FIXTURE=1 npm run dev` 使用有可见标识的测试适配器。

## 测试

```bash
npm run check
npm test
npx playwright install chromium
npm run build
npm run test:e2e
```

`ATOMS_CHROME` 可以指定已有 Chrome 的可执行文件。使用真实模型时，先运行 `npm start`，再使用 `npm run test:live`。配置 `ATOMS_TEST_ORIGIN` 可指定运行中的平台。产物与报告保存在 `.data/live-evidence/`。在本机 2 vCPU、2 GiB Linux VM 中启用赛马并运行 `npm run test:capacity`，报告保存在 `.data/capacity-evidence/`。

## 应用运行方式

生成项目可使用 React、CSS 和哈希路由。通过 `app.json` 声明集合，用 `window.atomsData.create` 提交记录。创建者在编辑器查看预览与线上数据。导出的应用在独立部署时可接入自己的数据服务。

匿名工作区通过当前浏览器的 Cookie 找回。团队、支付和通用应用用户鉴权属于后续迭代。公开构建有共享额度，发布应用仍可通过独立网址使用。
