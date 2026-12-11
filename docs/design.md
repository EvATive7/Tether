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
| Provider | 新对话默认当前电脑第一个可用 Provider / 模型；协议提供的模型 thinking 默认值和 Provider mode 默认值优先于首项。用户手动调节后按电脑缓存；缓存 Provider / 模型 / 选项失效时回退到协议默认值，再回退首项；**对话开始后不能换 provider**，只能换模型、思考强度、权限模式 |
| 显示哪些对话 | 只显示从本 App 或 Paseo 前台开的对话，默认隐藏子 agent 和后台 agent |
| 第一阶段功能 | 扫码配对、会话列表、流式聊天、权限审批、中断、图片附件、文件上传、切换 provider（仅新对话）与模型 |
| 通知 | 先不做 |

## 交互规格

- **侧边栏**：屏幕任意位置横滑拉出，主内容跟手平移并变暗，开合状态及动画中途均可在对话列表或主页面任意位置横滑推回或返回键打断；松手按位移和速度（±500）吸附。内容：电脑 · 工作区切换、搜索、新对话、按日期分组的会话（今天 / 昨天 / 过去 7 天 / 过去 30 天 / 按月），运行中显示呼吸点、待批准显示标签；长按会话可重命名、归档（4 秒内可撤销，提交远端归档前保留撤销窗口）。
- **页面与弹层打断**：导航栈（`JSStack`）与底部弹层（`SheetHost` Portal）在动画中途均支持返回键、点击遮罩或手势直接打断返回；页面与弹层过渡保持克制无过重回弹。
- **顶栏**：左菜单，中间标题 + 「电脑 · 工作区」（点开切换），右新对话；内容滚动后出现细分隔线。
- **消息排版**：助手回复不加气泡、通栏，正文 16/27；用户消息右侧浅色圆角气泡；图片在气泡上方，点开全屏查看。
- **发送后的滚动**：打开历史对话时，不足一屏的内容从顶部自然排起，超过一屏时直接定位到最底端；发送新消息后，用户消息滚动停在视口上方，回复在下方留白里展开，不自动跟随滚动（`KeyboardChatScrollView` 的 `blankSpace`），超出视口后不再抢滚动；滑离底部一定距离时以轻盈动画浮现「回到底部」按钮，接近底部时平滑收起。键盘行为用 `keyboardLiftBehavior="persistent"`（Claude 的做法）。
- **过程信息收起**：思考折叠为「思考了 N 秒」；连续工具调用合并为一行摘要（如「读取 3 个文件，运行 2 条命令」），进行中显示当前工具标题并呼吸闪烁，点开看每条的输入输出。
- **权限请求**：时间线内卡片，「允许 / 拒绝」两个大按钮，出现时触感提醒；处理后收成一行「已允许 · …」。
- **新对话页**：极简品牌标识、问候语与当前上下文胶囊，不放建议提示词。
- **工作区选择与排序**：主页顶栏、侧边栏顶部与设置页电脑详情里的工作区列表均按最后使用时间倒序（结合该工作区会话最近活动时间与本机最近选择时间），容器限高内滑动并到底分页加载更多，避免一次性渲染长列表。
- **输入框**：圆角简洁卡片（参考 Claude App），上方渐隐；左侧「+」（相机 / 照片 / 文件）、模型胶囊（打开多层配置弹层：总览页展示 Provider、模型、思考强度、权限模式，支持下钻二级列表，新对话切换 Provider 后联动选择模型）；右侧发送键，运行中且输入为空时变停止键；运行中继续发送则排队。附件读取阶段展示真实本地读取进度，SDK 网络上传阶段仅显示不确定上传态；读取可取消，网络上传开始后不能伪称可取消。
- **发送失败**：保留 Composer 文本与附件以及失败气泡；输入未修改时再次发送复用同一 `clientMessageId`，明确显示可重试提示。新对话 draft 被 daemon 分配正式 agent ID 时维持 Composer 实例，避免键盘收起和输入丢失。
- **反馈**：所有可点元素按下有轻快缩放；使用 Android 原生短促触感反馈（`performAndroidHapticsAsync`）；复制、归档等用顶部轻提示条。
- **长按与操作**：长按消息文本可直接原生框选部分文本与复制（不弹操作框）；一键整条复制操作放在消息下方。

## 性能做法

- 动画全部在 UI 线程（Reanimated 4）；配合 React Compiler，共享值一律用 `.get()` / `.set()`，不用 `.value`。
- 长列表用 FlashList v2，行类型用 `getItemType` 区分。
- 流式输出优化：直播 timeline 分片在渲染层按帧节流刷新（避免逐字重算 Markdown 与列表布局），保持引用稳定（`mapAgentConversation` 在无变更时复用原 `items` 引用），侧边栏闭合时暂停不可见的呼吸动画。
- 连接与实时更新：常驻连接池订阅全量 workspace / agent 目录元数据及 providers；agent 状态、配置与待审批信息由目录 `agent_update` 快照增量更新。timeline 按当前打开的对话按需拉取并订阅，最近 LRU 最多保留 3 个（发送中的对话固定保留），离开或淘汰时 flush 写入并释放订阅。
- 启动只从 SQLite 读目录元数据（host / workspace / provider / conversation / cursor / preference），**不读任何 timeline**；打开对话时再按需读回该对话最近的一页并先显示，然后按 cursor 补差量：已有 `(epoch, maxSeq)` cursor 走 `after`（`hasNewer` 为真继续翻页，超过 5 页改走 tail 重建），无 cursor 取 `tail` 80 条（不启用 `wholeTurns`）；上滑按 cursor 用 `before` 分页。每个对话最多缓存 300 条，timeline 总量按最近打开时间 LRU 只保留 30 个对话（淘汰时连 cursor 一起删）。provider snapshot 不阻塞目录显示；断线恢复后只重新 list 目录，并为当前对话按 cursor 补差量，不遍历所有对话的 timeline。目录 list 成功后删掉缓存里已不在结果中的会话（远端归档/删除不复活），本地 draft 与撤销窗口内的会话保留。
- SQLite 写入：目录快照在单个批量事务中写入；timeline 表是消息 payload 的唯一持久来源，conversation payload 仅存元数据。实时 row 以 `(epoch, seq)` 作为稳定回退 ID，delta 只 UPSERT 变更 row；250ms 合并落盘，turn 结束、切换会话和 runtime stop 时立即 flush。tail / epoch reset 才执行快照替换；同 epoch 更新保留旧 `minSeq` 并推进 `maxSeq`，删除主机 / 会话时连同 timeline、cursor 与 LRU 使用记录一起清理。tool 的 input/output 超过 8KB 截断保存并标记 `truncated`（不额外请求全文）。timeline 未变化项保持引用稳定。
- 流式合并按官方 reducer 语义：直播 `timeline` 事件的 assistant 分片按 `messageId`（无 id 时「末尾是用户消息、它前面是 assistant」也回填）**追加**到同一条并标记 `streaming: true`；reasoning 分片按 turn 追加到当前未完成的 thinking 条目；纯空白分片只在有目标时追加、否则丢弃。projected 页的行是权威内容（整条替换），同 `seqRange`（`seqStart..seqEnd` / `sourceSeqRanges`）的直播合并条目按范围对齐，避免重复行；页里的 `retirements` 会删掉被退役 seq 范围内的条目。turn 结束（含历史页）用承载 `turnMetrics` 的行 + `turnId` 合成 `turn-end:<turnId>`，历史对话因此也有「复制整条」。

## Paseo 接入要点（读源码 `packages/protocol`、`packages/client` 得出）

- SDK 主入口不依赖 Node（Node 专用在 `./node` 子路径），官方 Expo App 用的就是它。Tether 固定 `@getpaseo/client` / `@getpaseo/protocol` 0.20.3；公共 facade 缺少 mobile hello、心跳、中断、上传与运行中配置接口，因此只允许 `src/paseo/sdk.ts` 使用包明确导出的 `internal/daemon-client` 与 React Native WebSocket factory，其余模块不得直接依赖 internal API。
- 配对二维码 / `#offer=` 是 `ConnectionOfferV2`：`serverId`、`daemonPublicKeyB64`、`relay.endpoint`、`useTls`；中继传输为 Noise NK + ChaCha20-Poly1305 端到端加密。Noise NK 客户端在每次握手生成临时密钥并在派生 transport key 后清零，协议没有客户端长期身份私钥；安全存储保存 daemon 公钥 pin、可选密码、relay/TLS 与稳定 clientId。Tether 一律要求 `protected` 模式，不接受 legacy E2EE 降级。
- 配对顺序固定为：严格解析并确认链接（已保存身份变化时必须二次确认）→ 用候选 pin 做一次性受保护连接 → 核对 `server_info.serverId` → 关闭探测客户端 → 写入 SecureStore → 交给常驻连接池；握手、密码或身份核验失败时绝不落盘。
- 每台已配对电脑各有一个常驻 `DaemonClient`。断线清理、liveness 与指数退避使用 SDK 内建实现，不在 App 层复制；Tether 只编排多主机状态、每 15 秒发送 `client_heartbeat`，后台继续允许正常退避，回到前台或网络恢复时调用 `ensureConnected({ verify: true })` 加速验证。
- 消息与操作的协议对应见 [README](../README.md#接入-paseo-时的协议对应)。SDK 文档没写中断方法，协议里是 `cancel_agent_request`。
- `agent.provider.switch.request` 支持中途换 provider，但按上面的决定不用。
- 目录同步使用 `workspaces.list({ subscribe: {} })`、`agents.list({ subscribe: {} })` 与 `providers.subscribe()` 建立协议级全量目录元数据订阅；目录快照只映射会话元数据和本地已缓存 items，不拉 timeline。目录 `agent_update` 已提供 agent 快照（包括 `status`、配置和 `pendingPermissions`），因此无需为每个可见 agent 单独订阅 `PaseoAgentHandle`。timeline 仅为当前打开的对话按需 tail / after 拉取并订阅，最近 LRU 最多保留 3 个；发送中的对话在发送期间固定保留。`providers.snapshot()` 与 `providers_snapshot_update` 在 0.20 线上只带 `compactSnapshot`（`entries` 为空），客户端保持 SDK 默认的展开模式（不设 `providerSnapshots: 'wire'`），否则 Provider / 模型列表会始终为空。
- 首屏 timeline 不启用 `wholeTurns`，避免长 turn 把 tail 扩张为数百/数千条；`tail` 限制 80 条，`before` 分页仍按 cursor 补历史。时间线按可用条目序列独立映射思考、工具摘要及 turn_end 行，不要求每次拉取都包含完整 turn。0.20.3 wire schema 中真实存在 `turn_started/completed/failed/canceled`、permission、timeline 等 stream 事件；虽然 `agent-types.ts` 的静态 union 还列出 `model_changed`、`thinking_option_changed`、`mode_changed`、`usage_updated`，实际 `AgentStreamEventPayloadSchema` 并不接受它们。配置与状态变化必须从真实目录 `agent_update` 快照读取，不得假造 stream 支持。
- 新建对话用当前选中工作区的 `workspaces.ref(workspaceId).agents.create` 创建，绑定该工作区：只传 `cwd` 时 daemon 会为同一目录另建工作区记录，新对话就不在侧边栏当前工作区里（重启后从列表消失）。创建时不传本地 draft 字符串作 `agentId`：Paseo 协议要求可选 `agentId` 为 UUID，省略时由 daemon 分配；用稳定 `idempotencyKey` 应对创建重试，创建后按 daemon 返回的 agent ID 原子迁移本地对话。乐观用户消息以同一个 `clientMessageId` 重试并与服务端确认合并，保留 `id` / `createdAt`。
- 附件发送按 Paseo 协议先用 `file.upload.request` 上传，再把响应的 `uploaded_file` 放入 `send_agent_message.attachments`；图片附件设置 `role: "image"`。协议 `images` 字段是 inline base64，不是上传文件描述；Tether 不把文件转 base64 塞进该字段。0.20.3 SDK 上传入口只接受完整 `Uint8Array | ArrayBuffer`，没有网络传输进度 / `AbortSignal`，协议也没有 upload-cancel opcode；因此本地 FileHandle 按 1MiB 分块读取（最大 32MiB）时显示真实读取进度，SDK 传输阶段显示不确定状态，传输开始前可取消，失败可按相同消息 ID 重试。未上传的设备不可访问大文件不进入 `Image` uri；`UploadedImage.path` 是 daemon 本地路径，只保存为远端元数据，不直接作为设备资源加载。
- 时间线分页通过 `timeline.refetch({ direction: 'tail' | 'before' | 'after', cursor: { epoch, seq } })`；`subscription_restored` 后从保存的 `(epoch, maxSeq)` 补 after，replacement / rewind / gap / staleCursor 重新拉 tail。
- Agent 改名使用 SDK internal adapter 中真实的 `updateAgent(agentId, { name })` → `update_agent_request`；归档使用 `PaseoAgentHandle.archive()`。workspace / provider / conversation timeline 与 UI 偏好分表缓存；theme / haptics 使用非敏感 SQLite preference，配对凭据仍只放 SecureStore。
- **图片查看只接受设备本地 `file:///` 或 Android `content://` URI**。历史消息只有 daemon 远端文件路径时，显示「仅保留在电脑」占位，不把远端路径传给 `expo-image` 或 viewer。
- **归档撤销的能力边界**：0.20.3 `PaseoAgentHandle` 暴露归档但没有 agent unarchive；Tether 因而先本地隐藏并延迟 4.2 秒提交远端归档，4 秒内可撤销。Drawer 卸载时立即提交待处理归档；提交失败则恢复本地会话并提示。

## 分阶段

1. **界面原型**（已完成）：最初交互与视觉原型已交付；真实业务状态由 Paseo 运行时提供，不再依赖 mock 数据。
2. **接入 Paseo**（已完成）：配对与多主机连接、目录 / timeline 同步、SQLite 离线缓存、发送、审批、中断、附件上传与运行中配置均已接入。
3. **之后再议**：通知（可复用 `paseo-webhook-notify` 插件的事件）、语音输入、diff 查看。
