<div align="center">

<img src="assets/icon-256.png" width="112" alt="Live Voice Input 图标：深蓝圆角方块上的麦克风和声波">

# 实时语音听写 · Live Voice Input

**开口说，字就出现。思路不用停下来。**

为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 做的实时语音听写：本地边说边转写，另有一个精打细算的 API 分段模式。

[![CI](https://github.com/northernmountai8n/dsh-live-voice-input/actions/workflows/ci.yml/badge.svg)](https://github.com/northernmountai8n/dsh-live-voice-input/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-%5E0.3.0--rc.3-4d6bfe.svg)](package.json)

[English](README.md) | 简体中文

<img src="assets/screenshot-active.png" width="928" alt="实时语音听写在 DSH 输入框里以本地模式工作的真实截图：麦克风仍在听写，识别出的中文已经进入草稿">

<sub>DSH Desktop 的本地模式真实录音：还没点停止，草稿里就已经在出字了。</sub>

</div>

## 灵感来自 xQc 的直播

看 **xQc** 在直播里用 AI 边聊边 vibe coding，最打动人的不是某个快捷键，而是那种节奏：**说话本身就是输入**。想到哪说到哪，字随着思路一起出现；不需要先按下录音、组织完整段话、再点停止等它转写。DSH 官方语音输入的流程还是“录完整段 → 点停止 → 出文字”，所以这里按直播里看到的那种实时听写手感，补了一个社区插件。

需要说明：本项目只是受 **xQc 直播中的语音工作流**启发而独立实现，**不是 xQc 使用的工具，也与 xQc 没有关联、赞助或背书关系**。

## 为什么值得装

- **边说边出字。** 本地模式约每 0.65 秒刷新当前这句话，不用等停止、不用再点确认才看见文字。
- **本地 / API 一键切换。** 默认用本机 CPU 跑免费的 SenseVoice；需要时点一下切到 DeepSeek 云端识别。两种后端都复用 DSH 官方语音输入插件，不重复造模型和账号系统。
- **API 模式省钱设计。** 每段语音只发**一次**、段与段不重叠，不为了做逐字动画把同一段音频反复上传、反复计费。
- **内置麦克风选择。** 跟随系统默认，也可以指定实际在收音的设备；选择记在浏览器里。桌面机同时插了静音 USB 麦克风和主板麦克风时，这点很实用。
- **只改自己负责的那段草稿。** 实时替换不会动光标前后的其他文字，也不会破坏原本的选区；手动编辑、撤销或发送消息时会先停下来，不覆盖你后来写的内容。
- **中文 / English 双语界面。** 使用 DSH 主题 token，跟随深浅主题；运行时零 npm 依赖，不模拟键盘、不直接改 DOM、不存音频。

<p align="center"><img src="assets/screenshot-idle.png" width="720" alt="空闲状态：麦克风、麦克风选择器、本地 / API 切换"></p>

## 两种识别方式

| | **本地**（默认） | **API** |
| --- | --- | --- |
| 复用的识别器 | 官方 `sensevoice-local`：SenseVoiceSmall + Silero VAD | 官方 `deepseek-asr`：DeepSeek 语音识别 |
| 在哪里算 | DSH Host 的本机 CPU | DeepSeek 语音识别服务 |
| 上屏节奏 | 约每 **0.65 秒**对当前这句话的累积音频重识别一次，暂时结果原地替换；停顿约 0.65 秒或你点停止后做最终定稿 | 等到自然停顿或约 **4 秒**，把这一句发一次；结果回来就追加到草稿 |
| 手感 | 近似逐词变化的实时文字 | 按句/短语的准实时追加 |
| 音频上云 | 不上传 | 只发送封好口的语音段 |
| 费用 | 本机 CPU，不产生 API 音频费用 | 由官方 DeepSeek Provider 按音频时长计费 |
| 适合 | 隐私、尽量不花钱、网络不稳 | 本地 CPU 慢，或者更喜欢云端识别 |

### API 为什么是分段，不是真正的逐字流

DeepSeek 语音接口每次接收一段**完整录音**，没有流式字幕协议。如果每秒都把不断变长的整段音频重新发一遍，看起来会更“流”，但同一秒语音会被计费很多次。这里改成语音活动检测：一句话说完或到了约 4 秒上限，就把这一段只发一次；下一段从新的位置开始，**各段不重叠**。所以计费音频基本就是你实际说话的时长，不会成倍放大。代价是 API 模式按句上屏，延迟比本地边听边刷新略高一点。

本地模式对当前句的累积音频反复推理刷新，花的是本机 CPU，不是 API 音频秒数；这句话定稿后就不会再重算。连续不停顿超过约 12 秒会在硬边界切段，切点处偶尔可能少一个音节或重复一个字。

## 环境要求

- **DeepSeek Harness 0.3.0-rc.3** 或兼容的 0.3.x。清单声明了 `engines.dsh: ^0.3.0-rc.3`，这是实际构建和验证过的版本线。
- 同一个 profile 里启用官方 **语音输入 / Voice input** 插件（`@deepseek-ai/dsh-experimental-voice-input-bundle`）。它提供 `speech` Remote、两个识别器、模型缓存、账号和 API Key。
- **本地模式**：准备好的 SenseVoice 模型。首次点麦克风会提示，点 **准备本地模型** 即由官方 Provider 下载并校验约 240 MB 的权重、词表和 VAD，缓存在 DSH 主目录。
- **API 模式**：DSH 里已登录的 DeepSeek 账号，或在模型设置里配置好的 DeepSeek API Key。
- 给 DSH 麦克风权限。

## 安装

### 从 GitHub 安装

```sh
dsh plugin --profile web add github:northernmountai8n/dsh-live-voice-input
```

把 `web` 换成你实际使用的 profile（例如 `desktop`）。这个包是纯 JavaScript，没有构建步骤、原生模块、安装脚本或运行时依赖。

### 预构建 tarball

从 [最新 GitHub Release](https://github.com/northernmountai8n/dsh-live-voice-input/releases/latest/download/dsh-live-voice-input.tgz) 下载不随版本改名的 tarball，再用 DSH 的插件安装功能安装。/ 或在 **Plugins → Add plugin** 选择它。

### 本地源码 / DSH Desktop

```sh
git clone https://github.com/northernmountai8n/dsh-live-voice-input.git
```

在 DSH 打开 **插件 → 添加插件**，选择这个目录并启用 **实时语音听写**；记得同时启用官方 **语音输入**。

### 社区插件市场

[dshmarket](https://github.com/dsh-market/dsh-market) 和 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 的目录都由仓库对应的公开条目驱动。条目生效后，可以在市场的 **语音与音频 / Voice & Audio** 分类里搜索 **实时语音听写 / Live Voice Input**。在审核收录之前，上面的 GitHub / tarball 安装已经可用，不用等上架。

## 一分钟上手

1. 在 DSH 里启用官方 **语音输入** 和本插件 **实时语音听写**，两个都保持开启。
2. 点输入框右侧的**麦克风**开始听写。默认选中 **本地**。
3. 第一次用本地模式：点提示里的 **准备本地模型**，等进度结束，界面会自动回到空闲按钮。模型会缓存，下次不用重下。
4. 正常说话。还没停止时，文字就已经出现在草稿里并在更新。
5. 点右侧实心**停止**按钮：定稿最后一句、保留文字。继续再点麦克风可接着听下一句。想整次作废，点 **×**；活动工具栏聚焦时按 `Esc` 也可以取消并还原原来的选区文字。
6. 没声音或选错输入设备：点麦克风旁边的**滑杆图标**，选择真正在拾音的麦克风。

麦克风只在你点击后打开，不会自动重开；输入框只读时也不会启动。正常停止后回到空闲控件；遇到“草稿被手动修改”等自动停止时，提示条上会保留重试入口，由你决定何时重新开始。

### 操作速查

| 控件 | 动作 |
| --- | --- |
| 麦克风按钮 | 按当前模式开始实时听写 |
| 滑杆图标 | 选择麦克风输入设备 |
| 本地 / API | 空闲时切换识别方式 |
| 实心停止圆按钮 | 完成最后一句并保留文字 |
| ×，或工具栏展开时按 `Esc` | 取消本次听写，删掉本次写入的文字并还原原来的纯文本选区 |

## 工作原理

```text
┌──────────────────────── DSH Web / Desktop 渲染进程 ────────────────────────┐
│ 麦克风 → Web Audio PCM → 重采样 → 16 kHz 单声道 PCM16                    │
│                                                  │                         │
│                     ┌────────────────────────────┴─────────────┐           │
│                     │                                          │           │
│                   本地模式                                  API 模式        │
│   对当前句累积音频约每 0.65 秒刷新             能量 VAD 在停顿或约 4 秒封口  │
│   同一时刻只跑一个识别请求                     每段只发送一次、不重叠        │
│                     │                                          │           │
│                     └───────────────┬──────────────────────────┘           │
│                                     ▼                                      │
│                 官方 speech Remote → speechToText                          │
│                                     │                                      │
│            ┌────────────────────────┴──────────────────────┐               │
│            ▼                                               ▼               │
│   sensevoice-local（Host CPU）                    deepseek-asr（云端）      │
│            │                                               │               │
│            └────────────────────────┬──────────────────────┘               │
│                                     ▼                                      │
│             按版本守卫，在开始听写时的选区位置更新草稿                       │
└────────────────────────────────────────────────────────────────────────────┘
```

- **音频路径**：`getUserMedia` → Web Audio `ScriptProcessorNode`（零增益，绝不回放到扬声器）→ 流式线性插值重采样 → 规范 16 kHz 单声道 PCM16 WAV → base64 → 官方 `speech` Remote。
- **语音分段**：本机自适应 RMS 阈值只决定什么时候算一句话的开头/停顿边界，不是第二个语音模型。本地默认约 650 ms 静音定稿、最长约 12 秒；API 默认约 450 ms 静音封口、最长约 4 秒。
- **草稿归属**：`inputActions.captureInsertion()` 捕获带版本的选区；每次更新用 `inputActions.insertText(新全文, span)` 只替换上次写入的临时范围。版本对不上就停止，不覆盖用户新打的字。取消时把原来的纯文本选区放回去。全程不模拟键盘事件，也不直接改 DOM 文本。
- **复用官方接口**：Host 入口是空操作，实际是浏览器模块；它从注入的 `remote.speech` 调用 `catalog`、`transcribe`、`prepare`。Provider 就绪状态、模型下载校验、DeepSeek 凭据、计费和失败分类都留在官方插件。
- **界面归属**：在官方麦克风所在的 slot 用更低优先级注册自己的控件，所以只有一个统一的麦克风。禁用本插件就会恢复官方的“录完再确认”界面，官方插件未被修改。

## 准确率与已知限制

这是第一个公开版本，实话实说：

- **本地的暂时文字是假设，不是最终稿。** SenseVoice 对当前句反复推理；停顿时（或点停止时）会再有最终定稿并替换。如果说完立刻按发送，可能把尚未定稿的暂时结果发出去。
- **切段可能丢边界音节。** 连续不停顿到达硬上限会被截断；正常停顿或完整说完再停通常更稳。
- **CPU 性能影响体验。** 本地第一次请求要唤醒 worker，可能要几秒；之后每刷新一次都会对当前句重算，句子越长越吃 CPU。
- **API 是按句准实时。** 用一点延迟换“不重复上传、不重复计费”。
- **不做整句标点润色或大模型改写。** 上屏的是识别器自己的输出，这样最直接、可预期。
- 不提供：唤醒词、常开后台录音、自动发送、转写历史、云同步、说话人分离、转写编辑器。
- 准确率的下一阶段方向：暂时结果稳定化、窗口/重叠策略调整、可选的更高精度本地设置。

### 常见问题

| 现象 | 可以怎么做 |
| --- | --- |
| 提示“本地模型尚未准备” | 点提示条里的 **准备本地模型**。进度会在条内更新，完成或失败都会回到可操作状态；失败可以从同一处重试。 |
| 状态显示正在听写，但草稿没出字 | 点滑杆图标换麦克风。带静音 USB 麦克风和主板麦克风阵列的机器，系统默认可能是没在收音的那个。 |
| API 提示需要登录或报错 | 在 DSH 内登录 DeepSeek，或在模型设置配置 DeepSeek API Key。错误显示在工具栏，已上屏的字会保留。 |
| 本地文字边说边变 | 这是预期行为：暂时结果会随着当前句变长而替换，停顿后定稿。更在意稳定可以稍作停顿，或用 API 模式。 |
| API 模式说很久还没有字 | 检查官方语音输入是否仍启用、DeepSeek 凭据是否可用；本插件不会自作主张把本地音频改发到付费 API。 |
| 想要回官方原来的麦克风 | 禁用 **实时语音听写** 即可，官方 **语音输入** 插件继续工作。 |

## 隐私、权限与安全

- 只有**你点了**麦克风按钮才会请求麦克风权限；没有常开或唤醒词录音。
- **本地模式**音频只交给本机 DSH Host 的 SenseVoice Provider，本插件不上传云端。
- **API 模式**在你选择 API 并听写时，由官方 DeepSeek Provider 把音频发到已配置的 DeepSeek 语音端点，使用你现有的 DeepSeek 账号或 API Key，按音频时长计费。**不会**在两种模式之间静默回退。
- 音频和转写是临时数据：插件不把音频或转写写到磁盘。它在 `localStorage` 里只记两个非敏感偏好：选的模式、选的麦克风设备 ID。
- 没有统计埋点、遥测、别的域名的网络请求、远程脚本或运行时 npm 依赖；没有安装脚本。
- 安全问题请按 [SECURITY.md](SECURITY.md) 私下报告，不要在公开 issue 里贴 API Key 或 Cookie。

## 开发与测试

需要 Node.js 22 或更新版本（维护者机器用 Node 24 验证）。**没有任何** runtime、dev 或 peer 依赖要安装。

```sh
cd dsh-live-voice-input
npm test            # 零依赖单元测试
npm run check       # 语法检查 + 测试
npm pack --dry-run  # prepack 会跑 check；查看将发布的文件
```

项目结构：

```text
.
├── client.js             # 浏览器模块：采集、VAD、LiveEngine、React 控件、双语文案
├── index.js              # Host 空操作入口（识别后端由官方 Provider 提供）
├── cordis.patch.yml      # DSH bundle 条目
├── locale/{en,zh}.json   # 插件清单标题和描述
├── icon.svg              # 原创矢量图标
├── screenshots.json      # 商店截图清单
├── assets/               # 真实界面截图和商店用 PNG 图标
├── test/engine.test.cjs  # Node 测试：假麦克风 + 假识别器驱动真实 LiveEngine
└── .github/workflows/    # CI 和 GitHub Release 打包
```

单元测试覆盖：规范 WAV 编码、48 kHz/44.1 kHz 流式重采样、暂时文字原地替换、保留选区/后缀、本地停顿定稿、停止时复用进行中的请求、API 不重叠分段与顺序、取消还原、外部编辑保护、识别器错误、`prepare` Remote 的双参数契约、指定麦克风 `deviceId` 的透传。

README 里的截图来自 Windows 上 DSH Desktop 里实际运行的插件，是真实的本地模式界面；样式使用 DSH 主题 token，截图时桌面为深色主题。

## 参与贡献

欢迎提 issue 和有边界的小 PR。保持运行时零依赖；改引擎请补对应单元测试；不要引入网络请求、未经要求的凭据存储或模拟键盘的 hack。更多约定见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 致谢与许可

- **灵感来自 xQc 直播里的 AI vibe coding 工作流**。与 xQc 无关联、无赞助、无背书。
- 基于 DeepSeek Harness 官方语音接口和 Provider：`dsh-experimental-speech-to-text`、`dsh-experimental-speech-to-text-sensevoice`、`dsh-speech-to-text-deepseek`、`dsh-experimental-api-speech-to-text`。
- SenseVoice 与其原生推理运行时归各自上游项目所有；本仓库不分发模型文件。
- 本项目使用 [MIT 许可](LICENSE)。
