# 电影写实擎天柱 Implementation Plan

> **For Codex:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 交付一款重新塑形的红蓝擎天柱，保留网页动作、移动、相机和双向卡车变形，并用截图与浏览器检查验证已批准目标。

**Architecture:** 保留零构建与本地 Three.js。将材质、成型装甲工具、机器人、卡车、关节动画和页面展示拆为原生 ES 模块；同一套材质贯穿机器人与卡车。浏览器验收直接操作实际页面并检查模型的世界坐标、模式与资源错误。

**Tech Stack:** Three.js r186、原生 HTML/CSS/ES modules、Python 静态服务器、Playwright + 本机 Chrome（仅验证工具）。

---

### Task 1: 固定基准与回归要求

- 保存旧版 `index.html` 到会话 scratch，不修改 vendor 或 Blender 路线。
- 在 1440×900 保存旧页和固定 960×760 画布／相机的模型截图至 `docs/evidence/`。
- 新建 `tests/browser_check.py`，覆盖完整模型、五动作、移动、方向、速度、相机、变形恢复和 390×844 触屏布局；先在旧版验证新目标相关断言失败。

### Task 2: 造型与表面

- 新建 `src/parts.js`：有倒角的多边形装甲、成型截面、连杆、软管、转轴、轮胎等几何工具。
- 新建 `src/surfaces.js`：可重复生成的局部磨损、微表面、玻璃与轮胎材质，不加载外部资源。
- 新建 `src/optimus.js`：重新建立宽胸窄腰、较小头身比、长腿骨架，分别塑造头雕、胸窗、肩甲、前臂、胫甲和脚部。
- 新建 `src/truck.js`：兼容同一材质与位置坐标的完整卡车、轮胎和对接部件。

### Task 3: 展示和动作接回

- 新建 `src/motion.js`：时间步进、五种姿态、移动输入与双向变形状态。
- 重写 `index.html`，新建 `src/app.js`、`styles.css`：机库灯光与反射、语义控件、桌面与手机画布布局、整体／正面／背面／头部机位。
- 通过浏览器复核动画、轮地关系、切换恢复和完整模型取景，针对发现的问题局部修正。

### Task 4: 验收与交付

- 执行 `tests/browser_check.py`，保存 `docs/evidence/verification.json`、新版截图和同机位对比。
- 更新 `README.md` 和 `docs/evidence/README.md`，说明实际模型、运行和逐项验证结果。
- 执行 JS 模块语法检查、浏览器交互、两种视口检查与 `git diff --check`；仅在证据确认后标记完成。

不执行提交、推送或部署；本轮在当前共享工作区实施，保留 host 的目标文件和无关改动。
