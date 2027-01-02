# 参与 UESTC.do

欢迎提交问题、改进界面，或补充教务与学习平台的兼容性样例。

## 加入组织

欢迎持续活跃在开源社区的开发者参与。完成项目贡献后，即可联系维护者加入 [DevUESTCdo](https://github.com/DevUESTCdo)。代码、文档、问题复现和交互设计都算贡献。

原生组件 Lithium 暂未开源。开发桌面端时，构建脚本会从[公开发行仓](https://github.com/DevUESTCdo/lithium_release/releases)下载锁定版本并校验签名。涉及引擎的问题可以附上脱敏的输入、实际输出和预期结果。

## 报告问题

在 [Issues](https://github.com/DevUESTCdo/UESTC.do/issues) 写明应用版本、系统与架构、操作步骤、期望结果和实际结果。同步问题请附平台、学期和任务状态。

截图请遮住姓名、学号和群号。页面解析问题可以提供保留表格结构的虚构样例，原始抓包、聊天记录、密钥和个人数据库请留在本机。

## 开发

使用 Node.js 24 及以上版本。macOS 需要 Xcode 命令行工具。

```sh
npm ci
npm run demo
```

演示环境使用独立数据。日常运行用 `npm start`。

| 目录 | 职责 |
| --- | --- |
| `ui/` | React 界面、主题与交互 |
| `src/` | 桌面主进程、数据存储、平台同步与提醒 |
| `browser/` | 浏览器扩展 |
| `tools/` | 构建、打包与更新工具 |

## 提交改动

1. 从 `dev` 创建分支，外部贡献者请先 Fork。PR 的目标分支选 `dev`。准备好发版后，维护者再将 `dev` 合入 `main`。
2. 每次提交只解决一个问题。标题使用 `类型(范围): 简短说明`，例如 `fix(grades): 切换学期后等待成绩表更新`。
3. 运行 `npm run typecheck` 和 `npm test`。界面改动请用 `npm run demo` 检查浅色、深色和窄窗口。涉及打包时运行 `npm run package` 与 `npm run smoke:release`。
4. PR 写明做了什么、如何验证。界面改动可附演示数据截图，修复解析问题时请附最小复现样例。

发布摘要取自 `feat`、`fix`、`perf` 和 `style` 提交。破坏性变更在类型或范围后加 `!`。详见[版本发布](docs/releasing.md)。
