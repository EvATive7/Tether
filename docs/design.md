# Tether 设计

## 定位

手机上和自己电脑里的 agent 对话。电脑上跑 Paseo daemon，Tether 是只做「对话」的 Android 客户端，不做终端、文件树、workspace 脚本这类 IDE 功能（需要时用官方 Paseo App）。

**标杆是 Claude 手机版**：流畅、快、好看、排版舒适。交互拿不准时，先看 Claude App 怎么做。官方 Paseo 手机端功能全但不顺手，问题在信息密度和交互设计，不在框架。

## 已定的决定

| 事项 | 决定 |
|---|---|
| 平台 | 只做 Android |
| 技术栈 | Expo（新架构）+ TypeScript，直接用官方 SDK `@getpaseo/client`；不做纯原生（协议无公开文档、只在源码里，原生要自己移植 Noise 加密和协议，Paseo 更新频繁） |
| 多台电脑 | 可配对多台，设置页支持扫码添加和单独输入配对链接；**同一时间只在一台电脑的一个工作区里工作**，在顶栏或侧边栏顶部切换；每台电脑记住自己的默认工作区 |
| 对话与 agent | 一个对话 = 电脑上的一个 agent |
| Provider | 新对话可选；默认取当前电脑第一个 Agent 的第一个模型，用户手动调节后按电脑缓存，未调节或该模型失效时回退到第一个 Agent 的第一个模型；**对话开始后不能换 provider**，只能换模型、思考强度、权限模式 |
| 显示哪些对话 | 只显示从本 App 或 Paseo 前台开的对话，默认隐藏子 agent 和后台 agent |
| 第一阶段功能 | 扫码配对、会话列表、流式聊天、权限审批、中断、图片附件、文件上传、切换 provider（仅新对话）与模型 |
| 通知 | 先不做 |

## 交互规格

- **侧边栏**：屏幕任意位置横滑拉出，主内容跟手平移并变暗，开合状态及动画中途均可在对话列表或主页面任意位置横滑推回或返回键打断；松手按位移和速度（±500）吸附。内容：电脑 · 工作区切换、搜索、新对话、按日期分组的会话（今天 / 昨天 / 过去 7 天 / 过去 30 天 / 按月），运行中显示呼吸点、待批准显示标签；长按会话可重命名、归档（可撤销）。
- **页面与弹层打断**：导航栈（`JSStack`）与底部弹层（`SheetHost` Portal）在动画中途均支持返回键、点击遮罩或手势直接打断返回；页面与弹层过渡保持克制无过重回弹。
- **顶栏**：左菜单，中间标题 + 「电脑 · 工作区」（点开切换），右新对话；内容滚动后出现细分隔线。
- **消息排版**：助手回复不加气泡、通栏，正文 16/27；用户消息右侧浅色圆角气泡；图片在气泡上方，点开全屏查看。
- **发送后的滚动**：用户消息停在视口上方，回复在下方留白里展开，不自动跟随滚动（`KeyboardChatScrollView` 的 `blankSpace`）；离开底部时出现回到底部按钮。键盘行为用 `keyboardLiftBehavior="persistent"`（Claude 的做法）。
- **过程信息收起**：思考折叠为「思考了 N 秒」；连续工具调用合并为一行摘要（如「读取 3 个文件，运行 2 条命令」），进行中显示当前工具标题并呼吸闪烁，点开看每条的输入输出。
- **权限请求**：时间线内卡片，「允许 / 拒绝」两个大按钮，出现时触感提醒；处理后收成一行「已允许 · …」。
- **新对话页**：极简品牌标识、问候语与当前上下文胶囊，不放建议提示词。
- **输入框**：圆角简洁卡片（参考 Claude App），上方渐隐；左侧「+」（相机 / 照片 / 文件）、模型胶囊（弹层里换模型、思考强度、权限模式）；右侧发送键，运行中且输入为空时变停止键；运行中继续发送则排队。
- **反馈**：所有可点元素按下有轻快缩放；使用 Android 原生短促触感反馈（`performAndroidHapticsAsync`）；复制、归档等用顶部轻提示条。
- **长按与操作**：长按消息文本可直接原生框选部分文本与复制（不弹操作框）；一键整条复制操作放在消息下方。

## 性能做法

- 动画全部在 UI 线程（Reanimated 4）；配合 React Compiler，共享值一律用 `.get()` / `.set()`，不用 `.value`。
- 长列表用 FlashList v2，行类型用 `getItemType` 区分。
- 流式输出：timeline 条目不可变，`src/chat/timeline.ts` 以条目对象为键缓存行对象，没变的行不重绘；Markdown 按块记忆化，流式时只重绘最后一块。
- 接入真实数据后：本地缓存会话和消息先渲染、再按 cursor 补差量；乐观发送（`messageId` 去重）；连接常驻，回到前台立即重连。

## Paseo 接入要点（读源码 `packages/protocol`、`packages/client` 得出）

- SDK 主入口不依赖 Node（Node 专用在 `./node` 子路径），官方 Expo App 用的就是它。Tether 固定 `@getpaseo/client` / `@getpaseo/protocol` 0.20.3；公共 facade 缺少 mobile hello、心跳、中断、上传与运行中配置接口，因此只允许 `src/paseo/sdk.ts` 使用包明确导出的 `internal/daemon-client` 与 React Native WebSocket factory，其余模块不得直接依赖 internal API。
- 配对二维码 / `#offer=` 是 `ConnectionOfferV2`：`serverId`、`daemonPublicKeyB64`、`relay.endpoint`、`useTls`；中继传输为 Noise NK + ChaCha20-Poly1305 端到端加密。Noise NK 客户端在每次握手生成临时密钥并在派生 transport key 后清零，协议没有客户端长期身份私钥；安全存储保存 daemon 公钥 pin、可选密码、relay/TLS 与稳定 clientId。Tether 一律要求 `protected` 模式，不接受 legacy E2EE 降级。
- 配对顺序固定为：严格解析并确认链接（已保存身份变化时必须二次确认）→ 用候选 pin 做一次性受保护连接 → 核对 `server_info.serverId` → 关闭探测客户端 → 写入 SecureStore → 交给常驻连接池；握手、密码或身份核验失败时绝不落盘。
- 每台已配对电脑各有一个常驻 `DaemonClient`。断线清理、liveness 与指数退避使用 SDK 内建实现，不在 App 层复制；Tether 只编排多主机状态、每 15 秒发送 `client_heartbeat`，后台继续允许正常退避，回到前台或网络恢复时调用 `ensureConnected({ verify: true })` 加速验证。
- 消息与操作的协议对应见 [README](../README.md#接入-paseo-时的协议对应)。SDK 文档没写中断方法，协议里是 `cancel_agent_request`。
- `agent.provider.switch.request` 支持中途换 provider，但按上面的决定不用。
- 时间线分页：`timeline.refetch({ direction: 'tail' | 'before' | 'after', cursor: { epoch, seq } })`。

## 分阶段

1. **界面原型**（已完成）：全部交互和视觉，数据 mock（`src/mock/`）。
2. **接入 Paseo**：配对与多主机连接、会话列表与时间线订阅、发送、审批、中断、附件上传、换模型；本地缓存。
3. **之后再议**：通知（可复用 `paseo-webhook-notify` 插件的事件）、语音输入、diff 查看。
