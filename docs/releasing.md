# 版本发布

## 切换 Lithium

维护者在 Windows 发起私仓构建，核对六个目标的最终文件，完成签名并发布到 [lithium_release](https://github.com/DevUESTCdo/lithium_release/releases)。桌面端使用已发布的指定版本。

1. 运行 `npm run native:pin -- 0.1.2`，把示例版本替换为实际版本。工具校验签名、协议、六个引擎与四个系统验证助手的文件名、大小和摘要，全部通过才改写 `lithium.lock.json`。
2. 审阅并单独提交锁文件。用 `npm run native:check` 核对锁定版本的在线资产。打包时每台执行器还会启动本平台的引擎核对版本。

## 演练

在 [Desktop release](https://github.com/DevUESTCdo/UESTC.do/actions/workflows/release.yml) 选择 **Run workflow** 和目标分支。演练保留 7 天产物，分别提供 macOS DMG、Windows ZIP、Linux tar.gz，覆盖 x64 和 arm64。

本机执行 `npm run package && npm run archive` 可打出当前平台的归档。用 `npm run --silent changelog` 预览完整日志，加 `-- --summary` 查看发布摘要。

## 创建正式版草稿

1. 在 `dev` 用 `npm version <版本号> --no-git-tag-version` 同步两个包文件，确认 Lithium 锁定版本，提交并合并到 `main`。
2. 从最新的 `main` 创建匹配版本的标签，例如 `v0.3.0` 或 `v0.3.0-rc.1`。只推送该标签。
3. 工作流校验版本与主分支历史，在六台对应架构的执行器上构建、启动并归档应用。核对产物后生成 `SHA256SUMS` 与 `CHANGELOG.md`，最后创建 Release 草稿。带预发布后缀的版本自动标记为预发布。
4. 维护者核对文件名、校验值、安装体验和更新说明，确认签名与分发渠道后在 Releases 发布。macOS 当前使用临时签名，Windows 产物为便携包。

自动日志从上一个可达的正式版标签开始。首版使用全部提交，合并提交和例行版本调整会被过滤。已存在的发布由维护者核对后处理，重跑工作流不会覆盖原发布。

## 界面热更新

正式版发布后，在对应版本分支保留原来的应用版本号。修改界面后，用 `npm run hotfix -- <更高的补丁版本>` 在本机生成签名包，核对后追加 `--publish` 上传至原版本的 Release。私钥通过本机 `UESTC_UI_KEY_FILE` 指定。

主进程、预加载脚本、HTML 或原生登录窗口有改动时发布完整桌面版。Lithium 由独立的签名渠道分发。
