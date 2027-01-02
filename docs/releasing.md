# 版本发布

## 切换 Lithium

维护者在 Windows 发起私仓构建，核对六个目标的最终文件，完成签名并发布到 [lithium_release](https://github.com/DevUESTCdo/lithium_release/releases)。桌面端使用已发布的指定版本。

1. 运行 `npm run native:pin -- 0.1.2`，把示例版本替换为实际版本。工具校验签名、协议、六个引擎与四个系统验证助手的文件名、大小和摘要，全部通过才改写 `lithium.lock.json`。
2. 审阅并单独提交锁文件。用 `npm run native:check` 核对锁定版本的在线资产。打包时每台执行器还会启动本平台的引擎核对版本。

## 演练

在同仓 `dev → main` 的 PR 上添加 `release-check` 标签，或在 [Desktop release](https://github.com/DevUESTCdo/UESTC.do/actions/workflows/release.yml) 选择 **Run workflow** 和目标分支。两种演练都只构建和验证，保留 7 天产物，分别提供 macOS DMG、Windows ZIP、Linux tar.gz，覆盖 x64 和 arm64。

本机执行 `npm run package && npm run archive` 可打出当前平台的归档。用 `npm run --silent changelog` 预览完整日志，加 `-- --summary` 查看发布摘要。

## 合入 main 即发布

1. 在 `dev` 用 `npm version <版本号> --no-git-tag-version` 同步两个包文件，确认 Lithium 锁定版本，提交并开 PR 到 `main`。
2. 合并前核对演练产物、安装体验、签名与更新说明。macOS 当前使用临时签名，Windows 产物为便携包。
3. 合并后，工作流核对主分支与版本，在对应架构的执行器上构建、启动并归档应用，生成 `SHA256SUMS` 与 `CHANGELOG.md`。所有检查都通过后，自动为这次合并创建版本标签并发布 Release。
4. `alpha`、`beta`、`rc` 标为预发布。`dev` 版本只用来演练。版本号需要高于已发布的正式版，且标签尚未使用。

自动日志从上一个可达的正式版标签开始。首版使用全部提交，合并提交和例行版本调整会被过滤。已存在的发布由维护者核对后处理，重跑工作流不会覆盖原发布。

## 界面热更新

正式版发布后，在对应版本分支保留原来的应用版本号。修改界面后，用 `npm run hotfix -- <更高的补丁版本>` 在本机生成签名包，核对后追加 `--publish` 上传至原版本的 Release。私钥通过本机 `UESTC_UI_KEY_FILE` 指定。

主进程、预加载脚本、HTML 或原生登录窗口有改动时发布完整桌面版。Lithium 由独立的签名渠道分发。
