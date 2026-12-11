# 笺 技术文档

这份文档面向开发者和维护者，记录架构、构建、验证与历史实现。
面向普通用户的功能介绍和安装说明见仓库根目录的 `README.md`。

## 文档维护约定

根目录 `README.md` 面向用户，只保留产品介绍、功能、安装、使用与反馈入口。
开发过程、修复经过、测试统计、本地构建路径、签名状态和待办事项统一写入 `docs/`，
不追加到 README。实现与验证分别记录在相应专题文档，构建和交付状态记录在
[Release 准备记录](release-preparation.md)；桌面产物详情记录在
[桌面集成说明](desktop-integration.md)。
本次完整代码质量与用户体验审查见 [审查报告](code-quality-ux-audit-2026-11-18.md)。
对应修复、协议变更及验证边界见 [2026-11-19 修复记录](code-quality-ux-fixes-2026-11-19.md)。

## 编译后验证约定

按用户要求，常规打包采用精简验证：构建成功后，一次核对产物类型、版本、原应用名称与
应用标识，确认本次变更涉及的资源已打入包内，并更新交付文件哈希。需要签名的产物只做
必要的签名检查。已有的同源码验证结果直接复用，不重复编译、不在打包后重跑整套回归，
也不默认追加浏览器、原生窗口或跨平台探针。

功能修改期间执行与变更直接相关的最小检查；只有失败、新修改或尚未解决的具体问题，
才追加相应的定向诊断。确需完整回归时，在源码和相关文档完成后执行一次，结果单独记录。

## 架构与当前能力

Windows、macOS、Android 与网页共用的翻译界面。`web/` 是界面、主题和交互的源码；
Windows 通过 Pake/Tauri 加载本地页面，macOS 使用 Chromium 桌面壳，Android 使用 WebView。

当前源码版本为 `2.4.8`；既有发布包 `output/笺-2.1.0.exe`、`output/笺-2.1.0.msi`、
`output/笺-2.1.0.apk` 保留不覆盖。新发布包使用版本化文件名，校验值见 `output/SHA256SUMS.txt`。
电脑点击左上角“笺”、手机点击底栏右侧齿轮打开菜单，再进入“设置”即可调整外观与翻译偏好。
原文与译文使用 16px 桌面、15.5px 窄屏的基准字号和 1.8 倍行高，并继续乘以既有
90%–140% 正文字号设置；输入及实际译文仍采用用户选择的字体、字重和文字色。主界面的
占位提示、标题、统计和简述使用主题次级文字色。Windows 与 macOS 的划词浮窗使用
15px 正文基准字号，并继续按其独立缩放偏好排版；浮窗固定窗口尺寸与输出滚动不变。
“阅读与布局 → 界面字体粗细”复用既有 `appearance.fontWeight`，以单一设置统一控制共享界面、
原文、译文和划词浮窗的全部文字，范围 300–700、默认 400；保留旧值，实时应用并自动保存。
字重变化时同步重测下拉标签宽度，并刷新导航与模型滑块位置、液态玻璃几何；
重复应用同值时跳过这些布局操作。
模式和模型滑块支持按住横向拖动，越过相邻项阈值时立即切换；文本滚动条随主题显示为透明轨道与细圆角滑块。
设置分类使用连续滑块与内容淡入淡出；液态玻璃仅用于按钮、交互轨道和滑块，
卡片、菜单、下拉弹层和悬浮窗内容使用静态磨砂，不挂载光学图层或 backdrop 模糊。
“液态玻璃”按磨砂面板、滑块、按钮分别显示 1、4、3 项有效控件；
旧版 `card` 光学值保留保存兼容，产品面板仅消费不透明度。
手机底部 Tab 与设置入口使用相同透明按钮玻璃，设置仅显示齿轮图标。
手机窄屏在原文和译文之间放置清空、取消和翻译操作，三个模式复用同一套按钮；
桌面壳在窄窗口下仍使用固定底部操作区。有效翻译开始后收起编辑焦点，Android 同时请求关闭输入法。
文本、音节和长文的原文输入框统一为 `Enter` 换行、`Ctrl+Enter` 翻译当前模式；
输入法组合态和长按重复事件不触发快捷翻译。
所有模型与设置分类滑块始终使用液态玻璃，按住、拖动、松开或取消不切换材质；
Tab 选中滑块保留原有静止外观，并持续使用透明填充与相同折射参数。
语言下拉打开、刷新和选择后均不自动聚焦编辑字段；手动点击搜索框仍可搜索。
手机语言框展开后保留原边框，不加粉色展开描边；键盘操作继续显示焦点轮廓。
界面标签默认不可长按选择，原文、实际译文及可编辑输入保留正常选择与复制。
Tab 与设置入场前预热并检查当前尺寸的玻璃 PNG 已解码；冷目标等待准备完成，
已预热目标直接使用原动画。快速反向切换或返回会取消旧等待，不改变玻璃材质。
设置入场与分类切换还需要保持背景采样链：遮罩、对话框和分类祖先保持 `opacity:1`，
遮罩暗化、文字、磨砂填充与光学绘制层分别接收淡入进度，保留原有变换与光学参数。
数值自定义属性无法注册时使用逐帧回退；不会等整体淡入结束才补出折射。
桌面设置先读取原生偏好和系统字体，再准备最终布局的玻璃；取消后较晚的回调不能重开窗口。
原文图片使用紧凑附件缩略图，横图和纵图占用相同高度，添加、删除和替换动画继续保留；
提交翻译使用原图数据，删除附件不清空文字。Android 键盘覆盖页面，保留系统栏和刘海安全区，
IME 高度不压缩 WebView；输入焦点不再隐藏底栏或挤压卡片。
设置移除取消和保存，修改即时应用并自动保存；范围/颜色输入逐帧预览、空闲 200ms 合并持久化，
松手或关闭立即提交。桌面保存队列不锁定操作，关闭不回滚，失败保留重试状态，
旧写入和过期加载不得覆盖较新值。分组重置、背景、快捷键和更新开关均自动保存。
桌面划词悬浮窗预先准备隐藏的本地页面，不在预热时读取选区或剪贴板。
快捷键触发后先以不激活方式显示等待态，再异步取词，保留原应用焦点；
取词和翻译返回后在同一窗口更新，入场缩放、淡入与流式文字淡入均保留。
关闭或新请求会使旧请求及迟到的重试、流式片段和复制反馈失效，避免过期内容重新弹窗。
剪贴板翻译快捷键也使用这条悬浮窗文字路径，默认 Windows `Ctrl+Alt+V`、macOS `Cmd+Alt+V`；
用户触发后才读取剪贴板。图片剪贴板继续交给主窗口的图片翻译，保留同一份读取快照与图像优先级。
“显示 / 最小化窗口”快捷键默认 Windows `Ctrl+Alt+M`、macOS `Cmd+Alt+M`，复用已有
`minimize_shortcut` 配置；主窗口可见且未最小化时最小化，隐藏或已最小化时恢复、显示并聚焦。
切换前关闭悬浮窗并取消等待中的快捷键请求；`Ctrl+Alt+I` / `Cmd+Alt+I` 的显示与隐藏入口继续保留。
四项桌面快捷键统一持久化、校验冲突，并在旧设置中补全未占用的默认组合键。
交互玻璃的边缘折射带按圆角的 40% 计算，限制在 1–8px；
大胶囊不再让折射区域覆盖控件大部分内部，原高光、透明度与动画参数保留。
旧注入脚本与主题资源也已从源码和后续 Android 资源输入中移除；历史安装包继续保留。
Windows 普通窗口外圆角为 22 DIP，最大化与全屏时清除裁剪，卡片圆角仍可单独设置。
Tao 无边框阴影预留区曾在页面四边露出原生白边；当前普通窗口在 `WM_NCCALCSIZE` 后
扩展完整客户区，最大化仍服从任务栏工作区。自启动目标读取自共用的 HKCU Run 项，
界面显示真实路径与有效性；切换目标需先退出旧单实例，再从目标版本执行明确切换。
普通偏好保存不会写入 Windows 自启动项，macOS 登录项保持独立实现。设置对话框关闭后
保留透明终态并立即隐藏遮罩，关闭期间重新打开不会被旧回调隐藏。
新安装默认不启用开机自启动，也不默认隐藏到托盘；构建脚本不再传入 `--start-to-tray`，
保存后的 `start_to_tray` 值仍会覆盖构建默认值。
参考实现说明与当前运行时验收状态见 [界面主题记录](ui-theme.md) 和
[桌面集成说明](desktop-integration.md)。关于页移除渐变图标，保留名称、版本与仓库链接。
“设置 → 更新”可开关启动自动检查，也可立即检查；自动检查每 24 小时最多一次，
读取仓库的 GitHub 正式发布并提供发布页链接，失败、限流及暂无正式版本均有明确状态。
完整的父子依赖、覆盖顺序和平台差异见 [设置项关系简报](settings-audit.md)。
以下为历史 2.2.0 构建记录，既有发布包继续保留：
`output/笺-2.2.0-界面优化.exe`、`output/笺-2.2.0-界面优化.msi`、
`output/笺-2.2.0-界面优化.apk`。交互优化包为 `output/笺-2.2.0-交互优化.exe`、`output/笺-2.2.0-交互优化.msi`、
`output/笺-2.2.0-交互优化.apk`，包含手机底栏、安全区、拖动选择、滚动条和浮窗背景范围修正。
全量替换液态玻璃后的包为 `output/笺-2.2.0-液态玻璃.exe`、
`output/笺-2.2.0-液态玻璃.msi`、`output/笺-2.2.0-液态玻璃.apk`；
这些历史 Android 包使用 versionCode `5` / versionName `2.2.0`，校验值见 `output/SHA256SUMS.txt`。
历史 2.3.0 发布说明见 [v2.3.0](releases/v2.3.0.md)，2026-11-16 的版本升级阶段未重新生成本地安装包。
本轮 2.4.8 发布说明见 [v2.4.8](releases/v2.4.8.md)；维护者推送最终提交及 `v2.4.8` 标签后，
发布工作流构建三端附件并创建正式 Release。
2026-11-17 的界面连贯优化按用户要求以原身份重建 Release 包，
交付目标为 `output/笺-2.3.0-release.apk`，版本 `2.3.0` / code `6`，
保留名称“笺”和应用标识 `ink.jian.translate`。此前带额外标识的产物已被替代，
不再交付；原身份 Release 已构建并核验名称、包名、非 debuggable 标志与六项资源，
原 Release 签名仍待授权使用，签名与覆盖安装能力尚未验证。

## 中英智能切换与 2.4.8 发布准备（2026-12-12）

文本、音节与长文翻译在提交前通过专用的 `index-mt-9b` 分类请求判断输入方向；仅在结果明确为
中文或英文、且当前目标语言与输入语言相同时自动调整语言方向。其他语言、混合文本和不确定结果
不触发自动交换。原文为“自动识别”时，交换后的目标语言使用设置中的默认目标语言；该默认语言
与当前目标相同时不自动交换。手动交换也遵循这一默认目标设置。图片翻译不依据参考文字自动交换。

完整输入不超过 2000 个 UTF-16 单元且具有足够语言证据时才发送分类请求；更长的输入保留原方向，
避免只分类开头却调换全文。链接、代码、中英混合、日文假名和信息不足的短文本会跳过判断，少数明确的
中文问候语保留判断入口。长文模式在长度条件满足时整篇判断一次，所有分块使用同一提交快照。
分类与翻译共享取消信号，分类文字不进入译文。输入、图片、语言和默认目标设置的版本保护避免迟到结果
修改新选择；已提交任务仍使用提交时的文本、模型、音节数与最终判断方向。

方向判断通过独立分类请求完成，原文选“自动识别”时，未触发交换的请求仍由翻译模型处理自动识别；
不添加本地语言识别组件。当前发布范围限定为中文和英文，不代表其他语言的自动切换已验证。
`tests/verify-language-direction.mjs` 检查模型输出、保守回退与编辑归属，并可重放实时探针报告；
`tests/verify-language-direction-handlers.mjs` 执行三个生产翻译处理器，检查请求先后、方向快照、取消、
多块长文、失败保留和图片路径。实时探针使用公开接口及合成文本，每条同时检查中文、英文两个目标，
将模型原始误报与应用证据过滤后的实际交换分开记录。

版本统一为 `2.4.8`，Android versionCode 为 `15`，共享 `app.js` 缓存查询参数递增至 `29`；
Android 七项共享前端资源由 Gradle 同步清单复制。相关定向检查和本地发布准备状态见
[Release 准备记录](release-preparation.md)。

## 历史：窗口快捷键、输入与 2.4.7 发布准备（2026-12-11）

Windows 与 macOS 复用原有最小化快捷键实现显示 / 最小化切换，保留持久化字段、自定义值和
四项快捷键的冲突检查。切换时使挂起的划词与剪贴板请求失效、关闭悬浮窗，再按主窗口的
可见性与最小化状态决定最小化或恢复；恢复只显示并聚焦主窗口。

共享前端在文本、音节、长文的原文输入框绑定 `Ctrl+Enter`，执行各自已有的翻译处理器。
普通 `Enter` 继续由文本框换行，输入法组合态与重复事件不启动翻译。按钮和快捷键共用
已有的输入校验、任务归属及手机输入法收起流程。

应用版本统一为 `2.4.7`，Android versionCode 为 `14`，`app.js` 缓存查询版本递增至 `28`；
Android 七项镜像同步，macOS 共享浮窗与资源清单由离线验证准备步骤重新生成。
本轮验证与本地发布准备状态见 [Release 准备记录](release-preparation.md)。

## 历史：内存优化与 2.4.6 发布准备（2026-12-10）

流式请求用迭代读取和单个待取消回调，界面删除重复译文缓冲；网页与桌面文件选择、粘贴
使用 File/Blob 临时 URL 直接解码并释放图片、画布与选择器资源。Android 原生相册/相机
导入流程保持不变。设置快照仅复制容器，壁纸字符串共享，保存去重改为结构比较。Windows
剪贴板图片编码减少复制，共享浮窗关闭后清空内容、payload 和绘制队列。
合成资源指标及完整验证的实际边界见 [性能记录](performance.md)。

应用版本统一为 `2.4.6`，Android versionCode 为 `13`，`app.js` 缓存查询版本递增至 `27`；
Android 七项镜像同步，macOS 共享浮窗与资源清单由离线验证准备步骤重新生成。
发布状态与验证结果见 [Release 准备记录](release-preparation.md)。

## 历史：手机操作区与输入法（2026-11-22）

非桌面壳在宽度不超过 760px 时使用“原文、操作区、译文”三行网格，覆盖文本/图片、音节、
长文模式，复用既有按钮、任务状态和事件处理，取消按钮只在当前模式翻译时显示。
按钮触控高度至少 48px，未选中操作区保留布局高度，短屏由面板滚动容纳内容。
桌面壳包含窄窗口时继续使用固定底部操作区。

原有卡壳与内容的一镜到底交接保留；操作按钮使用当前位置与目标位置的二维位移承接，
快速反向切换继续从当前绘制状态采样，玻璃预热、按压反馈和减少动态效果支持沿用。
只有有效请求获准开始后才在手机端移除编辑焦点；Android 还调用可选隐藏输入法桥接，
宽屏或横屏 Android 同样执行。无效输入和已有任务不会额外收起输入法。
原生 `adjustNothing` 与系统栏/刘海 insets 消费方式保持既有处理，输入法不缩放或平移页面。

本轮资源缓存为 `theme.css?v=23`、`app.js?v=25`，Android 镜像同步；版本仍为 `2.4.5` /
versionCode `12`。`node tests/verify-mobile-actions.mjs` 的 **8/8** 合成检查及任务归属检查通过。
本轮 `node scripts/verify-release.mjs` 便携离线门槛 **18/18** 通过，包含版本、Android 镜像、
共享浮窗资源及传输边界 **25/25** 检查。

隔离浏览器以合成 fetch 和原生桥接替身检查 390×844、360×640 三种模式，确认中间操作区、
48px 按钮命中、翻译前关闭输入法桥接顺序，以及取消中止请求和清空行为。逐帧检查卡壳从
原矩形开始承接、按钮纵向位移及连续快速切页对在途动画的重定向；360px 桌面窄窗口与
1180×900 双栏桌面仍使用固定底部操作区。短屏因内容横移产生的暂时横向滚动条已修复并复查。
预览图为 `.build/mobile-actions-preview.jpg`，摘要为 `.build/mobile-actions-browser.json`；
早期布局记录包含动画中间帧，摘要不代表完整逐帧报告。未调用真实接口，真实 Android
输入法关闭和原生安装包仍需设备与构建验收。

## 翻译重复输出保护（2026-11-22）

共享 `web/translation-stream.js` 在传输层检查新到达的译文，文字、图片、音节、文档分块
和桌面划词浮窗使用相同的请求保护。持续相邻重复达到异常门槛时，停止请求、取消流读取并
返回可重试的错误；异常译文不进入成功结果保存流程。文档分块翻译保留之前已完成的分块，
不会把失败分块记为完成。Android 的同名资源与共享源码保持同步。

检查以 UTF-16 编码单元计数，扫描的重复周期限制为 1–512，至少同时达到 8 个周期和
64 个编码单元后才判断异常。原文分析只取前 16,000 个 UTF-16 编码单元，并取已检查的
全部重复周期中的最大连续次数，将全局允许次数提高到至少 `2 × 原文最大连续次数 + 2`，
以控制超长音节输入等场景的分析开销；这一范围只限制原文分析，译文仍完整地按增量检查。
短强调与纯标点分隔不作为持续内容循环处理。
这是有界的启发式检查，用于及时阻断明确的连续循环，不保证识别全部语义重复；
超过扫描周期的长段落重复仍需结合服务端结束信息和既有请求超时处理。

针对性回归使用内存中的合成 SSE/JSON 响应执行生产传输函数，覆盖词句循环、网络分片、
取消与资源清理、正常短重复和原文重复容许范围，不读取真实翻译内容或调用翻译服务。
重复输出修复阶段的 `node scripts/verify-release.mjs` 便携离线门槛 **17/17** 通过，其中传输边界检查
**25/25**；原文分析预算、Unicode 代理对分片、生产请求适配层、文字/图片/音节错误处理及
文档已完成分块保留检查通过。版本、Android 镜像及生成浮窗共享资源检查通过。
这些离线结果不替代真实接口、原生设备或安装包验收。
重复输出修复阶段的共享入口缓存为 `translation-stream.js?v=2`、`app.js?v=24`；
后续手机布局调整的资源缓存见上文，Android 镜像同步。

## 本地验证

需要 Node.js 22 或以上以及 Chrome。无需安装前端依赖。
`verify-android-ime` 还需要 JDK 17 的 `javac` / `java`，使用合成平台替身，不依赖 Android SDK 或真实设备。
性能优化的实现、前后测量与复现方式见 [性能优化记录](performance.md)。

不启动浏览器和原生工具链的完整可移植离线验证使用：

```powershell
node scripts/verify-release.mjs
python -X utf8 tests/verify-desktop-patch.py
```

前者先生成 macOS 共享悬浮窗及网页资源清单，再运行全部可移植 Node 回归，包括流式等待、
图片回收、设置快照和悬浮窗生命周期四项内存检查。运行前需将 `web/` 的七项共享资源同步
到 `android/app/src/main/assets/`。结果保存至 `.build/audit-release-verification.json`。
这组检查不运行 Chrome、Rust、JDK 或实际剪贴板，不代表原生打包和设备验收。

```powershell
node tests/serve-preview.mjs web 8899
```

另开独立 Chrome 调试会话，指定 `--remote-debugging-port=9223` 和位于 `.build/` 的
独立 `--user-data-dir`，然后执行：

```powershell
node tests/verify-motion.mjs
node tests/verify-liquid-glass.mjs
node tests/verify-stream-writer.mjs
node tests/verify-mobile-actions.mjs
node tests/verify-translation-stream.mjs
node tests/verify-stream-boundaries.mjs
node tests/verify-image-import.mjs
node tests/verify-settings-preview.mjs
node tests/verify-segment-drag.mjs
node tests/verify-glass-readiness.mjs
node tests/verify-settings-compositor.mjs
node tests/verify-attachment-layout.mjs
node tests/verify-android-ime.mjs
node tests/verify-updates.mjs
node app/macos/build.mjs --prepare-only
node tests/verify-macos.mjs
python -X utf8 tests/verify-desktop-patch.py
node tests/verify-autostart-ui.mjs
node tests/verify-settings-close.mjs
node tests/verify-windows-autostart.mjs
node tests/verify-windows-frame.mjs
```

桌面划词提前显示的最小定向检查为：

```powershell
node tests/verify-popup-latency.mjs
node tests/verify-windows-popup-lifecycle.mjs
node tests/verify-windows-popup-native.mjs
node tests/verify-macos-popup-lifecycle.mjs
```

共享渲染探针复用独立 Chromium 调试地址，默认端口 `9240`，也可通过 `IT_CDP_ORIGIN` 指定；
它只创建自己的 `about:blank` 页面，使用延迟网络与剪贴板替身，检查真实入场和文字动画。
Windows 定向检查需要本机 Rust 编译器，将实际生产函数提取到合成 Win32/Tauri 边界；
macOS 定向检查用 Electron 窗口和延迟取词替身执行实际生命周期函数。
共享渲染、Windows 生命周期及 macOS 生命周期分别为 **22/22**、**19/19**、**20/20** 通过，
不读取真实选区、剪贴板、偏好或浏览器会话。Windows 自有离屏 HWND 探针另为 **3/3**，
复现旧的窗口可见性缓存失步，并验证生产显示函数在真实 Tao 下连续 12 次隐藏、重开；
不创建 WebView、不发送输入、不激活窗口，不能替代实际应用的取词和焦点验收。
结果分别为 `.build/popup-latency.json`、`.build/windows-popup-lifecycle.json` 与
`.build/macos-popup-lifecycle.json`。Windows 目标离线 `cargo check` 与最终 Release
构建已通过，源码提交为 `26b644c`；`output/笺-2.3.0.exe` /
`output/笺-2.3.0.msi` 已更新为包含快速重用修复的产物。
真实窗口焦点仍需设备验收。主窗口唤起时排除预热浮窗的补丁另有四项定向检查，
入口为 `python tests/verify-desktop-patch.py DesktopPopupRevealTests`。

回归使用本地桥接替身并拦截外部请求，不调用翻译接口。界面设计、验证记录和历史成品说明见
[ui-theme.md](ui-theme.md)。
`IT_CDP_ORIGIN` 可指定其他 Chrome 调试地址，`IT_PREVIEW_ORIGIN` 可指定其他本地预览地址。
Android 连续输入、拖动、窗口变化与后台光学图生成另由
`node tests/verify-android-interactions.mjs` 验证；该探针使用合成 Android 桥、
390 × 844 / DPR 3 视口和 CPU 4 倍降速，不依赖真实照片或翻译内容。
支持 Worker / OffscreenCanvas 的 Android WebView 使用后台生成光学贴图，
不支持或生成失败时使用原算法完整回退；六项网页资源与桌面共用的方式不变。
首帧玻璃准备、取消竞争、PNG 解码、语言边框与文字选择的独立回归见
`tests/verify-glass-readiness.mjs`，默认本地预览端口 `8874`、Chrome 调试端口 `9238`，
同样可用 `IT_PREVIEW_ORIGIN` / `IT_CDP_ORIGIN` 覆盖。
新增设置合成探针在实际动画 30%、65%、99.5%、100% 对比真实位移滤镜的像素变化，
默认输出 `.build/settings-compositor-optimized.json`；附件布局探针默认输出
`.build/attachment-layout.json`。这两个探针默认预览端口 `8875`、Chrome 调试端口 `9240`，
复用独立测试会话。Android IME 探针用生产 insets 逻辑和平台替身验证稳定视口、旧系统、
旋转及刘海；它不能替代某款真实输入法的设备验收。
本轮界面任务的唯一一次完整回归已记录在 `.build/ui-polish-final-verification.log` 与
`.build/ui-polish-final-results.json`，结果为 **15/16 组**。两处设置测试状态依赖修正后，
受影响场景单独检查 **53/53** 通过，记录在 `.build/ui-polish-settings-targeted.json`。
随后增加的划词提前显示功能只执行上述相关定向检查，不重新运行整套，
也不将局部通过合并成一次全量通过声明。

历史任务最终离线浏览器回归为 `127/128`；覆盖连续动画、设置事务、窗口桥接契约、
移动端触控、旧偏好迁移和高对比背景下真实折射像素变化。唯一失败是语言轮盘反向动画的固定帧采样，
针对性动画时钟探针已确认正向与反向位移正常；液态玻璃计算测试由
`node tests/verify-liquid-glass.mjs` 单独验证。离线 Chromium 结果不代表已完成打包后 Windows
WebView2 或 Android System WebView 的实机视觉验收。
本轮新增预设、更新检查与 macOS 桥接的验证记录见桌面集成文档。

## Windows 构建

需要 Git Bash、Node.js、Rust MSVC 工具链及 WebView2。当前补丁针对 **Pake 3.18.0**；
将该版本安装在 `.build/npm-global`，仅在构建进程设置 `npm_config_prefix` 指向该目录，
再用 Git Bash 执行 `app/rebuild.sh`。补丁应用器会把 `desktop/` 的源码复制到本地 Pake 模板。

```powershell
$env:npm_config_prefix = "$PWD/.build/npm-global"
$env:IT_OUT_DIR = "$PWD/.build/release-stage"
& 'D:\Program Files\Git\usr\bin\bash.exe' app/rebuild.sh
```

Git Bash 安装位置因机器而异，使用本机实际路径。默认构建输出在 `output/`；设置 `IT_OUT_DIR`
可把产物写到隔离目录，正在运行的桌面程序可以继续工作。

## macOS 构建

在 Mac 安装 Node.js 22 或以上，然后在 `app/macos/` 执行 `npm ci` 和 `npm run build`。
构建使用锁定的 Electron/Chromium，生成通用架构 DMG/ZIP；`app/rebuild.sh` 在 Darwin
同样转交此构建流程。详情和平台验收范围见 [macOS 适配](macos.md)。
当前 Windows 环境不能替代 Mac 的构建、签名、公证或原生交互验收。

## Android 构建

需要 JDK 17、Android SDK 35 和 Gradle wrapper。`android/local.properties` 仅存本机 SDK
路径；发布签名从 `android/signing.properties` 读取，可参考同目录的 example。密钥和真实
签名配置均不入库。本轮在隔离工程中复制公开源码，保留原应用名称和应用标识；
原 Release 签名的使用仍待明确授权，不以可用文件或工具权限代替授权。
后续交付 APK 均使用 Release 构建，不自行增加应用名称文字或包名后缀。
签名一致性需核验后才能确认覆盖安装能力。

构建前的 `syncWebAssets` 只覆盖 `web/` 七项共享资源，不删除源资源或 assets 目录。
在 `android/` 执行：

```powershell
.\gradlew.bat -g ..\.build\gradle-home :app:assembleRelease --offline --console=plain
```

当前版本为 Android versionCode `15` / versionName `2.4.8`，Windows 与 macOS 构建版本均为 `2.4.8`。

## 自动发布

推送 `v*` 标签会触发 [.github/workflows/release.yml](.github/workflows/release.yml)。
工作流分别在 Windows、macOS 与 Ubuntu 运行器上构建三端产物，最后调用
`scripts/prepare-release.mjs` 生成规范命名附件、`RELEASE_NOTES.md`、`SHA256SUMS.txt`
和来源清单。标签构建会把附件与发布说明上传到对应的 GitHub Release；
工作流仅在标签事件上运行，普通分支推送不会再触发构建。

Android Release 优先读取 `ANDROID_KEYSTORE_BASE64` 和
`ANDROID_SIGNING_PROPERTIES_BASE64` 两个仓库 Secrets，并在构建前还原到
Gradle 已配置的 `android/keystore/release.keystore` 与 `android/signing.properties`。
发布前必须配置这两个 Secrets；缺失或配置不完整时工作流明确失败，不会上传无签名或临时签名 APK。
本次未读取本机密钥或仓库 Secrets。macOS 包未做 Developer ID 公证，
首次打开仍需按系统提示确认。发布说明模板在 `docs/releases/v<版本>.md`，
新增版本前应先补充对应文案。

## 版本管理

源码、资源、Gradle wrapper、文档和测试入库。依赖缓存、构建目录、发布二进制、预览媒体、
本机配置与签名文件保留在工作区但由 Git 忽略。`output/SHA256SUMS.txt` 记录发布包校验值。
