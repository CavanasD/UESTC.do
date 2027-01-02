<h1 align="center">UESTC.do</h1>

<p align="center">电子科技大学学生学习事务跟进小助手<br>
<sub>macOS · Windows · Linux</sub></p>

<p align="center">
  <img src="docs/xu.png" width="168" alt="序">
</p>

<p align="center">
  <strong>「我记得你的所有截止日期。包括你故意忘掉的那些。」</strong><br>
  <sub>—— 看板郎 「序」（后面会补他的设定，喵呜～）</sub>
</p>

<p align="center">
  <a href="https://github.com/DevUESTCdo/UESTC.do/releases">「版本发布」</a>
  <a href="https://github.com/DevUESTCdo/UESTC.do/issues">「反馈问题」</a>
  <a href="CONTRIBUTING.md">「参与贡献」</a>
</p>

## 特色功能

- **课表与考试**　按学期查看课程、选课安排和考试，考前提醒带上考场与座位号。
- **慕课与作业**　按课程查看进度、未完成的测验和已提交的作业，临近截止时自动提醒。
- **QQ 联动**　通过 [WeQ](https://github.com/DevvveQ/WeQ) 的本机只读接口同步选定课程群的消息，提取作业和调课通知，显示 QQ 头像与挂件。
- **成绩与趋势**　查看平时分项、期末、绩点和历年加权均分，预测下学期走势。评估时可调单科系数或排除课程。
- **智能整理**　按截止时间和课表安排待办，也可接入自己的 AI 服务，自动识别协议并选择模型。
- **自动登录**　开启 IDAS 自动登录后，成电教务和成电慕课共用已保存的学校账号。各学习平台可分别开启自动填充。
- **本机密码库**　使用 scrypt 从主密码派生密钥，以 AES-256-GCM 加密保存账号和密码。10 分钟后自动锁定，支持 Touch ID 与 Windows Hello。

<p align="center">
  <a href="docs/screens/today.png"><img src="docs/screens/today.png" width="49%" alt="今天的待办与日程"></a>
  <a href="docs/screens/mooc.png"><img src="docs/screens/mooc.png" width="49%" alt="慕课汇总与学习进度"></a><br>
  <a href="docs/screens/transcript.png"><img src="docs/screens/transcript.png" width="49%" alt="所有学期成绩与加权均分"></a>
  <a href="docs/screens/trend.png"><img src="docs/screens/trend.png" width="49%" alt="成绩趋势、总评分布与均分预测"></a>
</p>

## 开始使用

1. 在「设置 → 成电教务」完成学校统一认证，再到「课表 → 学期设置」核对首周日期。
2. 在「学习平台」连接成电慕课、中国大学 MOOC、学习通或雨课堂。
3. 如需课程群提醒，在 [WeQ](https://github.com/DevvveQ/WeQ) 中开启本机服务，创建专用只读授权，再到「QQ 群聊」连接并选群。

打开「今天」查看近期安排，在「收件箱」确认从消息中识别出的待办。外观可选六套配色，支持浅色、深色和跟随系统。

## 本地运行

准备 Node.js 24 或更高版本。macOS 还需安装 Xcode 命令行工具。

```sh
git clone -b dev https://github.com/DevUESTCdo/UESTC.do.git
cd UESTC.do
npm ci
npm start
```

首次构建会自动下载对应平台的 [Lithium](https://github.com/DevUESTCdo/lithium_release/releases)。运行 `npm run demo` 可使用独立的示例数据体验应用。

## 参与贡献

原生组件 Lithium 暂未开源。欢迎持续活跃在开源社区的同学贡献代码、改进设计、补充文档或复现问题。完成项目贡献后，即可联系维护者加入 [DevUESTCdo](https://github.com/DevUESTCdo)。详见[贡献指南](CONTRIBUTING.md)。
