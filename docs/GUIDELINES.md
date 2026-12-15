# lite_os 开发指南

这份文档沉淀当前项目的整体 UI、交互、架构与代码规范，供后续新增窗口、拖拽组件或功能时直接复用。**以本文与实际源码（`src/themes/kde/theme.css`、`tailwind.config.js`、`src/components/`）为准**；`.commandcode/design/design-system.md` 是早期版本记录，色板与尺寸已与现状不一致。

---

## 1. 项目概览

| 项 | 说明 |
|---|---|
| 产物 | 浏览器内的轻量 Linux 桌面，基于 `unkernel`（WASM 内核）+ Alpine Linux |
| 壳层 | SolidJS 只负责 `App.tsx` 挂载与生命周期 |
| UI 组件 | 原生 Custom Elements + Lit（light DOM，**不用 Shadow DOM**） |
| 样式 | Tailwind CSS + `src/themes/kde/theme.css` 中的 CSS 变量 token |
| 终端 | `@wterm/dom`（WebGL 渲染），每个 tab 常驻，不随 minimize 卸载 |
| 构建 | Vite；`npm run build` 时生成离线 Service Worker（`build/sw-template.ts`） |
| 持久化 | `localStorage`，键名统一 `liteos.*`；虚拟机磁盘走 OPFS |

### 目录职责

```
src/
├── App.tsx                  # 应用壳：创建 Machine，挂载各自定义元素
├── main.tsx                 # 入口，引主题 CSS / Lion 注册
├── machine.ts               # 唯一状态源（EventTarget），所有动作的入口
├── status.ts / network.ts   # 纯状态/配置模块
├── stickers.ts              # 便利贴数据模型、校验、localStorage
├── sticker-layout.ts        # 便利贴纯布局计算（无 DOM）
├── git-settings.ts          # 便利贴 git 配置持久化
├── files.ts / markdown.ts   # 文件与 Markdown 纯逻辑
├── tailscale.ts / terminal.ts / offline.ts / desk-interference.ts
├── storage/                 # 虚拟磁盘、云备份、快照
├── worker/kernel-worker.ts  # WASM 内核 Worker
├── themes/kde/theme.css     # 全部设计 token、主题、全局规则
├── styles/lion-theme.css    # Lion Web Component 宿主样式
├── context-menu.ts          # 全局右键菜单兜底
└── components/
    ├── lite-element.ts          # Lit 基类（light DOM）
    ├── machine-element.ts       # 绑定 Machine + 自动注销 change 监听
    ├── window-element.ts        # 桌面窗口基类：居中、边界、拖拽
    ├── drag.ts                  # ★ 统一拖拽/指针手势模块
    ├── ui.ts                    # 共享 UI 片段：closeButton/popoverPanel/textField…
    ├── liteos-terminal.ts       # 终端窗口（继承 WindowElement）
    ├── liteos-files.ts          # 文件管理器窗口（继承 WindowElement）
    ├── liteos-viewer.ts         # Markdown 查看器窗口（继承 WindowElement）
    ├── liteos-stickers.ts       # 便利贴层：拖拽/缩放/吸附/右键菜单
    ├── liteos-dock.ts           # 底部 Dock
    ├── liteos-settings.ts       # 网络 / Tailscale 面板
    ├── liteos-note-git.ts       # 笔记 git 设置面板
    ├── liteos-boot.ts           # 启动遮罩
    ├── markdown-view.ts         # Markdown 渲染（便利贴与查看器共用）
    ├── icons.ts / sticker-icons.ts
    └── desk-wallpaper.tsx       # 壁纸与干涉纹理 canvas
```

---

## 2. 整体 UI 规范

### 2.1 设计方向

- 纸感桌面：纯白/中性灰表面、1px 细线分隔、克制的单一深色强调色；不做玻璃拟态、霓虹、彩色渐变 chrome。
- 层级靠 **边框 + 轻阴影** 表达，不靠大面积模糊或发光。
- 桌面壁纸用冷调低存在感的光晕（蓝为主，辅以少量紫/青/粉），内容区保持中性。
- 暗色模式由 `:root[data-theme="dark"]` 整体切换，所有颜色必须引用 token，禁止组件里写死颜色（便利贴纸张色/墨色除外，它们属于内容语义色，已在 `liteos-stickers.ts` 的 `NOTE_BG`/`NOTE_INK` 集中定义）。

### 2.2 Token（定义在 `src/themes/kde/theme.css`）

**字体**
- `--k-font-sans`：系统无衬线（SF Pro / Segoe UI / system-ui）
- `--k-font-mono`：SF Mono / JetBrains Mono / ui-monospace

**圆角 / 尺寸**
- `--k-radius-window: 12px`、`--k-radius-panel: 12px`、`--k-radius-control: 8px`、`--k-radius-chip: 6px`
- `--k-dock-h: 50px`
- Tailwind 映射：`rounded-win` / `rounded-panel` / `rounded-control` / `rounded-chip`、`h-dock`、`spacing.dock`

**颜色角色（浅色 / 暗色）**
- 背景：`canvas`（页面底）、`canvas-deep`、`canvas-raise`、`surface`（面板/窗口）、`raised`（hover/次级面）、`sunken`
- 文字：`ink`（正文）、`muted`（次级）、`subtle`（辅助信息）、`faint`（占位/禁用）
- 线：`line`（装饰分隔/边框）、`line-strong`（控件边界）
- 强调：`accent`（浅色近黑 / 暗色近白）、`accent-ink`（反色文字）、`accent-soft`（浅底）
- 状态：`positive`、`warning`、`warning-soft`、`negative`
- 蒙层：`scrim`

**阴影 / 高度**
- `shadow-window` 静态窗口；`shadow-window-focus` 叠放/激活窗口
- `shadow-panel` 面板级；`shadow-popup` 浮层/菜单
- 便利贴专用 `--k-elev-note` / `--k-elev-note-lifted`（向右下偏移的纸张投影）

**动效**
- 统一缓动 `--k-ease: cubic-bezier(0.4, 0, 0.2, 1)` → `ease-sharp`
- 时长：`duration-120` / `duration-180` / `duration-240`（弹出动画 160ms）
- 关键帧：`animate-window-in`（scale 0.985 → 1，`both`）、`animate-popover-in`（上移 6px + scale）、`animate-boot-in`、`animate-mark-spin`、`animate-breathe`
- `prefers-reduced-motion: reduce` 时全局动画/过渡压到 0.001ms，组件不要再单独写反向逻辑

### 2.3 布局与层级

```
#app  (fixed inset-0, flex column)
├── .kde-wallpaper        z-0（壁纸 + 干涉纹理 canvas）
├── #desktop              z-1，pointer-events: none，内部窗口再开启 pointer-events-auto
│   ├── liteos-terminal
│   ├── liteos-files      z-[75]
│   ├── liteos-viewer     z-[78]
├── liteos-stickers
│   ├── 普通便利贴层      z-0（位于窗口下方）
│   └── onTop 便利贴层    z-[70]（位于窗口上方）
├── liteos-dock           z-[100]
├── liteos-settings       popoverPanel 默认 z-[200]
├── liteos-note-git       z-[210]
├── 弹出菜单              桌面/应用菜单 z-[300]，便利贴菜单 z-[320]
└── liteos-boot           z-[999]
```

新增浮层的 z-index 规则：
- 普通弹层 / 面板：`z-[200]`–`z-[219]`
- 应用启动器、文件右键菜单：`z-[300]`
- 便利贴菜单：`z-[320]`
- 启动遮罩：`z-[999]`
- 不要随意插值；需要新层级时在本文更新此表。

### 2.4 组件形态规范

**桌面窗口**
- 结构：`[data-window]` 根（`absolute flex flex-col overflow-hidden bg-surface`）→ 标题栏 `[data-drag-handle]`（`h-9`、底部 `border-b border-line`、左侧图标 chip + 居中标题 + 右侧控制按钮）→ 内容区。
- 尺寸：非最大化用 `h-[min(...,calc(100%-48px))] w-[min(...,calc(100%-48px))]`；移动端用 `inset-x-2 top-8 bottom-[calc(var(--k-dock-h)+8px)]`。（终端最大化时 `inset-0 rounded-none shadow-none`。）
- 外观：`rounded-win border border-line bg-surface shadow-window-focus animate-window-in`。
- 标题：`text-[12px] font-medium text-muted`；图标 chip：`h-4 w-4 rounded-chip bg-accent-soft`。
- 标题栏按钮：图形按钮 `h-6 w-6 rounded-control text-muted hover:bg-raised hover:text-ink`；关闭按钮用 `closeButton({ variant: "titlebar" })`。
- 行为：继承 `WindowElement`，自动获得居中加入、边界 clamp、拖拽、resize 重新贴合；只写自己的内容区域。

**弹出面板（popoverPanel）**
- 使用 `src/components/ui.ts` 的 `popoverPanel({ label, width, header, body, z })`：一个 `fixed inset-0` 容器，内含全屏 scrim（点击关闭）与右下角贴 Dock 的面板。
- 面板必须显式 `border border-line bg-surface shadow-popup`，不能只靠阴影悬浮。
- 头部：图标/标题 + 状态 chip + `closeButton({ variant: "panel" })`；正文有 `u-scrollbar` 滚动容器。
- 关闭 / 打开由 `Machine` 的布尔状态驱动，组件在关闭时 `render()` 返回 `nothing`。

**右键菜单**
- `fixed`、`rounded-panel border border-line bg-surface py-1 shadow-popup`、`role="menu"`，条目 `role="menuitem"`。
- 分组标题：`text-[10px] font-medium uppercase tracking-wide text-subtle`；分隔线 `my-1 h-px bg-line`。
- 条目：`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] hover:bg-raised`；危险操作用 `text-[var(--k-negative)]`。
- 点击外部、Escape、切换时统一在组件内关闭；可编辑输入框保留浏览器原生菜单（`context-menu.ts` 只拦截非可编辑区域）。

**便利贴**
- 默认 260×260，范围 180×110 ~ 560×460；位置以桌面比例（0..1）存于模型。
- 外观：`.note-glass`（磨砂纸张，`--note-bg` / `--note-ink` 由模型颜色映射），无边框，右下偏移阴影。
- 堆叠：`note-stacked` + `--peek-x`，悬停/选中向左滑出；拖出堆叠区会自动解除堆叠。
- 工具栏（hover 或编辑态显示）：置顶（`data-top`）、钉住（`data-pin`）、归档（`data-archive`）、删除（`data-delete`，二次确认 5s）。
- **钉住语义**：`pinned` 时禁止拖动、缩放、双击编辑，工具栏中的置顶/归档/删除禁用；但右键菜单的编辑、置顶、层级、归档、删除、堆叠等操作不受钉住限制。
- 拖拽时显示对齐参考线（单一 fixed overlay，仅 transform/opacity 变化）；`SNAP = 10px`。

**Dock**
- 高度 `h-dock`（50px），`bg-surface border-t border-line`，图标按钮 `h-9 w-9` / 任务按钮 `h-9 px-2.5`，激活项 `bg-accent-soft` + 底部 2px `bg-accent` 指示条。
- 启动器菜单从 Dock 上方弹出，`w-[268px] rounded-panel border border-line bg-surface p-1.5 shadow-popup`。

**启动遮罩**
- 覆盖整个视口，带进度环 + 进度条 + 最近 4 行日志；`phase === "ready"` 后不再渲染。

### 2.5 排版与交互细节

- 文案：界面英文，短句、动词开头；标题 12px/500–600，正文 12–13px，辅助 10–11px，机器生成内容用 mono。
- 数字（时钟、计数）用 `tabular-nums`。
- 所有可交互控件是真实 `<button>` 或 `lion-button`，有 `aria-label` 或可见文本；状态不单靠颜色表达。
- 焦点可见：统一使用 `.u-focus` 或 `lion-button:focus-visible` 的 2px `--k-focus`、2px offset，不得移除 outline。
- 图标按钮命中区：Dock 为 36×36（`h-9 w-9`），窗口标题栏 24×24，面板关闭 28×28。
- 表单：`textField` / `checkField` 来自 `ui.ts`，输入框 `h-8 rounded-control border border-line bg-sunken`，focus 时 `border-line-strong`。
- 禁用态：`disabled:opacity-50`（Lion 由 `lion-button[disabled]` 统一处理）或 `disabled:opacity-30`（便利贴工具栏）。

---

## 3. 窗口与拖拽：统一复用方案

### 3.1 架构

所有可拖拽元素共用 `src/components/drag.ts`，不再各写一套 pointer 监听：

- **`beginDrag<T>(options)`**：位置拖拽会话。
  - 输入：目标元素、可移动边界 `bounds`、起始位置 `x/y`、元素 `width/height`、指针抓取偏移 `grabX/grabY`、触发事件。
  - 可选 `constrain(point, ctx)`：吸附/约束（不改变模型），返回调整后的点与自定义 `meta`。
  - 可选 `onMove(point, meta, ctx)` / `onEnd(point, moved, meta)` / `onCancel()`。
  - 行为：pointer capture；`window` 级 pointermove 合并到 **requestAnimationFrame**；每帧只写 `el.style.transform = translate3d(dx, dy, 0)`；自动 clamp 到 `bounds`；在 `pointerup` / `pointercancel` / `window blur` / pointermove 检测到按键已释放时结束；结束时清理属性并清空 transform。
- **`beginPointerSession(options)`**：通用指针手势（用于缩放等非平移交互）：同样的 rAF 节流、pointer capture、释放检测与清理；由调用方在 `onFrame` 中自行更新样式。
- 公共特性：
  - 手势进行时在元素上设置 `data-dragging`（或自定义属性，如 `data-resizing`）。
  - 结束前先 flush 最后一帧，避免丢最后一段位移。
  - `cancel()` 用于窗口 resize / 组件卸载等情况：还原 transform、不触发 `onEnd` 持久化。
  - 元素在移动期间 **left/top 保持不变**，位移完全在合成层 transform 上；`onEnd` 再把最终坐标写回 `left/top` 或模型。

### 3.2 桌面窗口：继承 `WindowElement`

`WindowElement`（`src/components/window-element.ts`）已封装：
- 初始居中（`centerOffset` 可叠加偏移防止叠窗）
- 移动端判定（`<= 768px` 时不可拖）
- 拖拽句柄选择：`[data-drag-handle]`，自动忽略其中的 `button/input/select/textarea/a/lion-button`
- 拖拽前取消入场动画（`animate-window-in` 用了 `fill: both`，不取消会覆盖 inline transform）
- 拖拽结束写回 `left/top`，`resize` 时重新 clamp
- `canDrag` getter（默认 `!isMobile`，如终端在最大化时返回 false）

新增窗口的最小步骤：

1. 新建 `src/components/liteos-xxx.ts`，`export class LiteOSXxx extends WindowElement`。
2. `static properties = { machine: { attribute: false } }`，`declare machine: Machine`。
3. `connectedCallback` / `disconnectedCallback` 里成对 `addEventListener` / `removeEventListener`（务必 `super.connectedCallback()` / `super.disconnectedCallback()`）。
4. `updated(changed)` 先 `super.updated(changed)`，再调用 `this.syncGeometry()`。
5. `render()` 输出一个 `[data-window]` 根，标题栏加 `[data-drag-handle]`；结构/类名套用 2.4 的窗口规范。
6. 如需不同居中位置覆盖 `centerOffset`；如需条件拖拽覆盖 `canDrag`；窗口尺寸变化后需要重排内部内容（如 wterm `fit()`）实现 `onDeskResized`。
7. 在 `App.tsx` 的 `#desktop` 内挂载，并在 `lion-setup.ts` 的 `IntrinsicElements` 声明标签；在 `App.tsx` 顶部 import 模块（注册自定义元素）。
8. 选定 z-index（普通窗口 70–79；与便利贴 onTop 层 70 保持正确关系）。

### 3.3 便利贴：`beginDrag` + `beginPointerSession`

`liteos-stickers.ts` 的拖拽流程：
1. `pointerdown` 时缓存桌面 rect、元素 rect、吸附目标（一次 `getBoundingClientRect`，**不要每帧测量**）。
2. 调用 `beginDrag`：`bounds` 为桌面 rect，`constrain` 中做边/中线吸附并记录参考线，`onMove` 画参考线，`onEnd` 调 `machine.moveSticker(id, nx, ny)`（位置以比例归一化）。
3. 缩放使用 `beginPointerSession`，`onFrame` 更新宽高并做尺寸吸附，`onEnd` 调 `machine.resizeSticker`。

复用要点：
- 不要在 `pointermove` 里调用 `getBoundingClientRect` / `getComputedStyle`。
- 拖拽期间 CSS 加 `[data-dragging] { will-change: transform; }`；若元素有 `backdrop-filter`（如 `.note-glass`），拖拽时临时关闭以降低重绘成本（见 `theme.css`）。
- 若元素有入场动画且 `animation-fill-mode: both`，拖拽开始前取消动画（`el.getAnimations().forEach(a => a.cancel())`）。
- 关闭/失焦/卸载时调用 `handle.cancel()`，避免遗留全局监听和卡在跟随状态。

### 3.4 其它可拖拽表面

任何新的可拖拽面板/浮层直接复用 `beginDrag`：

```ts
import { beginDrag } from "./drag";

const handle = beginDrag({
  el,
  event: e,
  bounds: deskRect,
  x: leftInDesk,
  y: topInDesk,
  width: rect.width,
  height: rect.height,
  grabX: e.clientX - rect.left,
  grabY: e.clientY - rect.top,
  onMove: (p) => { /* 更新状态/参考线，不写 left/top */ },
  onEnd: (p, moved) => { /* 持久化最终坐标，写回 left/top 或模型 */ },
});
```

注意：
- `el` 必须在拖拽期间保持同一 DOM 节点（Lit 复用节点即可；不要每次 render 重建）。
- `el.style.transform` 由 `beginDrag` 独占；若有静态变换，请放在外层容器。
- 需要 pointer capture 的元素若位于 `#desktop` 内，确认祖先没有 `pointer-events: none` 导致事件无法命中；拖拽元素自身需 `pointer-events: auto`。
- 移动端如需禁用，在调用前判断 `window.innerWidth <= 768`（窗口类已由 `WindowElement` 处理）。

---

## 4. 代码规范

### 4.1 分层与状态

- **Machine 是唯一状态源**：`src/machine.ts` 继承 `EventTarget`，修改状态后调用 `this.changed()` 派发 `change`。组件只读 `machine.xxx` 并调用其方法，禁止组件间直接互调，禁止组件直接碰 Worker。
- **事件驱动**：Worker 消息在 `Machine` 内转为事件（`console-output`、`pty-output`、`pty-closed`、`tab-attached`、`tab-error`）；组件通过 `MachineElement` 自动订阅 `change`，不再手动绑定。
- **持久化模块**：配置类模块独立成 `src/*-settings.ts` / `src/*.ts`（如 `stickers.ts`、`git-settings.ts`、`network.ts`），负责 `load/save` + 入参校验 + 默认值兜底；`localStorage` 访问必须 `try/catch`，键名 `liteos.<feature>`。
- **纯逻辑分离**：位置计算、布局算法等与 DOM 无关的逻辑放纯模块（如 `sticker-layout.ts`），`Machine` 调用后提交结果。

### 4.2 Lit 组件约定

- 组件继承 `LiteElement` 或 `MachineElement`，渲染到 light DOM（`createRenderRoot() { return this; }` 已由基类提供）。
- 作为顶层挂载的自定义元素需要 `display: contents`（见 `theme.css` 末尾）；新增顶层标签时补上这条规则。
- 状态属性：
  - 公开输入：`static properties = { machine: { attribute: false } }` + `declare machine: Machine`。
  - 内部响应式状态：设为 `{ state: true }`，并在 `constructor()` 初始化（不要用类字段赋值，否则会遮蔽 Lit 的 accessor）。
- 生命周期：
  - `connectedCallback()` / `disconnectedCallback()` 成对增删监听；父类调用必须保留。
  - `updated(changed)` 必须先 `super.updated(changed)`；需要绑定 Machine 的额外初始化放在 `onMachineBound`。
  - 卸载时取消 rAF / 定时器 / 拖拽会话，移除 window 级监听。
- 事件处理：用箭头函数类字段（如 `private onClick = (e: Event) => …`），确保 `addEventListener` 与 `removeEventListener` 引用一致。
- 事件委托：在宿主上监听 `click` / `pointerdown`，用 `(e.target as HTMLElement).closest("[data-xxx]")` 找目标；交互元素挂 `data-*` 钩子（`data-action`、`data-field`、`data-window`、`data-drag-handle`、`data-sticker` 等）。
- 模板：用 `html` 模板 + `nothing`；条件用三元或 `?attr=${}`；列表 `.map` 需有稳定 key（Lit 默认按索引，必要时加 `keyed` 或 data-id 定位）。
- 注册：文件末尾
  ```ts
  if (!customElements.get("liteos-xxx")) customElements.define("liteos-xxx", LiteOSXxx);
  declare global { interface HTMLElementTagNameMap { "liteos-xxx": LiteOSXxx; } }
  ```

### 4.3 样式约定

- 优先 Tailwind 原子类；颜色、圆角、阴影、字体、时长一律用 token 映射类（如 `bg-surface`、`text-muted`、`border-line`、`rounded-panel`、`shadow-popup`、`duration-120`、`ease-sharp`）。
- 需要动态值（坐标、CSS 变量、transform、由模型计算的宽高）时用内联 `style`，不要为此写大量自定义 CSS；复杂主题规则放 `theme.css`。
- 不需要写新的 CSS 文件；组件样式不写 `<style>`（无 Shadow DOM）。
- 全局滚动条用 `.u-scrollbar`；焦点用 `.u-focus`。
- 不要重复定义 token 字面量；新增 token 需同时更新 `theme.css`（浅色 + 暗色）与 `tailwind.config.js` 映射，并更新本文档。

### 4.4 TypeScript 与导入

- `strict: true`，`noEmit`；类型导入使用 `import type`；避免 `any`（确需时集中局部处理）。
- 路径均为相对导入；组件按 `./foo`、跨目录 `../foo`。
- 每个组件一个文件；共享的 UI 小件放 `ui.ts`，图标放 `icons.ts` / `sticker-icons.ts`，不要重复实现 `closeButton` 之类。
- 对外/复杂逻辑用简短 JSDoc 说明意图即可；代码内注释保持简短自然，解释“为什么”而不是“是什么”，避免模板化套话。

### 4.5 构建与验证

```bash
npm run build      # 必须通过；产出 dist/ 与 dist/sw.js
npm run preview    # 本地预览构建产物（默认 8080）
npm run dev        # 开发服务器
```

- 说明：`npx tsc --noEmit` 目前在 `src/storage/*` 与 `src/worker/kernel-worker.ts` 存在存量类型错误；改动后应确保你修改的文件没有新增类型错误，并以 `npm run build` 成功为提交门槛。
- UI/交互改动需在浏览器中实际验证关键路径（拖动、缩放、右键菜单、窗口边界、移动端/窄屏等）。
- 离线/Service Worker 相关改动注意：SW 可能被浏览器回收重启，**不要依赖顶层内存变量保存状态**；镜像数据是否就绪必须以 CacheStorage 为准，Range 请求必须由缓存切片本地返回（见 `build/sw-template.ts` 注释）。

### 4.6 Git 提交约定

- 只有用户要求时才提交；提交信息简洁自然，贴合实际改动，避免空泛套话。
- 提交前确认 `npm run build` 通过，且未把构建产物/临时文件加入版本库（`dist/`、`node_modules/`、`.commandcode/` 已忽略）。

---

## 5. 复用检查清单

新增窗口 / 拖拽组件时逐项确认：

- [ ] 窗口继承 `WindowElement`，包含 `[data-window]` 与 `[data-drag-handle]`，`updated()` 调用 `syncGeometry()`
- [ ] 拖拽只通过 `beginDrag` / `beginPointerSession`，没有自写 pointermove/rAF/pointerup 逻辑
- [ ] 拖动过程只改 `transform`，结束才提交 `left/top` 或模型坐标
- [ ] 入场动画不会覆盖 inline transform（`fill: both` 动画在拖拽前 cancel）
- [ ] 移动端（<= 768px）按窗口规范禁用拖拽或切为铺满布局
- [ ] 拖拽期间的 `will-change` / 关闭 `backdrop-filter` 等性能样式已加在 `theme.css`
- [ ] 全局监听、rAF、拖拽会话在 `disconnectedCallback` / 窗口 resize 时清理
- [ ] z-index 落在本文 2.3 的层级表中
- [ ] 新 token 同时更新了浅色/暗色、Tailwind 映射与本文档
- [ ] 交互控件有 `aria-label` 或可见文本，焦点样式未被移除
- [ ] `npm run build` 通过并在浏览器实测
