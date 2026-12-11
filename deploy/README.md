# 部署、证书和恢复

本机先完成测试和 `npm run build`。发布归档包含 `dist/`、`server/`、`examples/`、`scaffold/`、`scripts/`、包清单、锁文件和目标架构的生产依赖。容器构建器在本机按目标架构构建和导出，在服务器用 `docker load` 加载，并标记为 `atoms-builder:1`。

API 在服务器用 Node 22.22.1 运行。安装用户级 `atoms.service` 前，建立 `~/atoms-deploy/current` 指向当前发布目录，并在权限为 600 的 `~/atoms-deploy/environment` 配置模型密钥和下列值。

```ini
ATOMS_DATA=/绝对路径/atoms-deploy/data
ATOMS_API_PORT=4300
ATOMS_ARTIFACT_PORT=4301
ATOMS_ORIGIN=https://公网IP
ATOMS_ARTIFACT_ORIGIN=https://公网IP/runtime
ATOMS_RACE=0
```

将 `atoms.service` 安装到 `~/.config/systemd/user/`，执行 `systemctl --user daemon-reload` 及 `systemctl --user enable --now atoms.service`。部署新版时切换 `current` 再重启。为应用数据保留独立目录。

Caddy 反代两个来源，通过 TLS-ALPN-01 在 443 获取并续期公网 IP 短期证书。当前发布使用公网 443。产物请求只经 /runtime/ 转发，直接打开或嵌入时均由 CSP sandbox 创建不透明来源。资源和数据请求的 CSP 只授权该前缀。8443 对公网可达时可以用独立端口来源。使用 `Caddyfile`、独立的持久证书卷和 `ATOMS_PUBLIC_IP`。TLS 挑战使用 443，可沿用现有服务的 80 端口配置。[Caddy 证书配置](https://caddyserver.com/docs/caddyfile/directives/tls) · [Let's Encrypt 验证方式](https://letsencrypt.org/docs/challenge-types/)

```bash
node scripts/backup.mjs /绝对路径/data /绝对路径/new-backup
```

备份包括一致的 SQLite 快照及快照引用的源码和静态产物。恢复前保留当前目录，将 `ATOMS_DATA` 指向备份副本，启动后检查项目版本及持久记录。跨数据库版本发布前，先在备份副本演练升级，对比项目、版本和表单记录，并打开原发布链接。需要回退时保留升级后的数据，按旧版数据库兼容情况选择恢复点，避免丢失发布后的写入。应用版本回滚通过平台编辑器进行。
