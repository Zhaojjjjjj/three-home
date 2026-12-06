# three-home · 擎天柱与美式长头牵引车

可在浏览器实时操纵的红蓝程序化机甲。长引擎盖、卧铺驾驶室、双后桥与机器人共用同一套骨架，近看可追踪胸窗、背甲和轮组如何归位。卡车可单独驾驶，也可在停车后挂上独立的双轴货厢；货厢不是从机器人身上变出来的。

纯前端、零构建。Three.js r186 和 OrbitControls 均在 `vendor/`，程序化车身和材质配合[随项目交付的 CC0 实拍机库与 HDR 光照](assets/README.md)，不需要 CDN、账号、密钥或付费服务。通过本地 HTTP 服务可离线使用。

## 本地运行

```bash
python3 -m http.server 8000
```

打开 `http://localhost:8000/`。页面使用原生 ES modules 和 importmap，需要静态 HTTP 服务。

## 操作

- **动作**：待机、行走、奔跑、挥手、出拳。点击行走或奔跑会持续前进；按下方向键后由手动输入接管。程序接口 `viewer.setAction()` 仍用于原地预览动作。
- **移动**：按住 `WASD`、方向键或屏幕方向按钮前后移动、左右转向，速度滑杆可调节。
- **空格**：机器人出拳，卡车制动。焦点位于输入控件时保留控件自身的键盘行为。
- **变形**：机器人与牵引车双向变形；变形中可反向。卡车可行驶，点击动作按钮会回到机器人后执行动作。
- **相机**：拖拽旋转，滚轮或双指缩放，可重置视角或开关移动跟随。
- **卡车设备**：变形到位后，点击画布上的「车灯」「双闪」「雨刷」，也可用 `L`、`H`、`V`。转弯时两前轮偏转、对应侧灯闪烁；驻车打方向不会让车辆原地旋转。前进时按后退先制动，再倒车；松开油门会滑行减速。
- **挂车**：首次点击「挂接货厢」会把双轴货厢配置在牵引座上。行驶时厢体绕牵引销转动；停车可开双扇后门观察厢内，关门后才能继续行驶。点击「摘下货厢」，等两侧支腿落地再驶离或变形。货厢留在原位，下次需要倒车对准牵引销才能重挂。
- **观察**：整体、正面、背部，以及随形态切换的头部／驾驶室特写。可自由旋转查看轮拱、油箱、排气管和车身接缝。手机端保留主要控件和独立观看区域。

## 动作与机构

`src/optimus.js` 创建唯一的机器人／车头零件层级，`src/motion.js` 驱动同一层级。变形分为卸锁降重心、收头折臂、车轴承重、双梁后展、引擎盖与驾驶室闭合；反向使用相同路径。零件不会通过缩放、透明交叉渐变或另一套整车替换。

行走和跑步以世界坐标中的足部支撑点驱动固定长度双连杆 IK；足跟和前掌滚动、摆腿与骨盆轨迹共同完成落脚、承重和蹬离。跑步包含短暂腾空与屈膝落地。挥手包含张掌与手腕朝向，出拳包含蓄力、骨盆和躯干转动及回收。

这是原创程序化机构与关节动画，不是电影原版精模、物理动力学仿真或专业动作捕捉资产。

## 动作与货厢精修

[变形、跑步、出拳实录与挂车截图](docs/yard-evidence/README.md) 于 2026-12-04 归档；配套自动检查记录生成于 2026-12-02。这些媒体和数字记录的是当时的版本，不代表当前工作树的验收结果。下方资料同样为历史对照。

## 历史造型截图与验收

[2026-12-02 归档的 171 项浏览器、动作与机械检查](docs/film-evidence/checks.json) 属于旧版本，不代表当前工作树。车辆灯光、雨刷、前轮转向和制动另由 `tests/road_test.py` 检查。

[机器人](docs/film-evidence/robot.jpg) · [面罩特写](docs/film-evidence/portrait.jpg) · [牵引车](docs/film-evidence/tractor.jpg) · [侧面](docs/film-evidence/profile.jpg) · [驾驶室](docs/film-evidence/cab.jpg) · [手机](docs/film-evidence/mobile-tractor.jpg)。图片为程序运行时的浏览器截图，不是预渲染背景。可与[改造前的机器人](docs/motion-evidence/ui-desktop.png)和[卡车](docs/motion-evidence/ui-desktop-truck.png)对照。

## 原连续机构的历史录像

- [上一版正侧面视频、四倍慢放和关键帧画廊](docs/motion-evidence/index.html)
- [七项验收说明与测量结果](docs/motion-evidence/README.md)
- [浏览器与机构检查记录](docs/motion-evidence/contract-report.json)
- [逐帧足端、接触与姿态数据](docs/motion-evidence/frame-metrics.json)
- [录像清单与编码检查](docs/motion-evidence/recording-manifest.json)

桌面检查视口为 1440×900，手机为 390×844。手机模拟视口与触摸检查不等同于所有真机的性能验证。自动功能检查与视频视觉复核分别记录。

复核与重新录像（先启动静态服务器）：

```bash
python3 -m pip install playwright Pillow
python3 -m playwright install chromium
python3 -B tests/motion_contract.py
python3 -B tests/environment_visual_test.py
python3 -B tests/ui_motion_test.py
python3 -B tests/road_test.py
python3 -B tests/freight_test.py
python3 -B tests/record_motion.py
# 使用本机 Chrome 时：CHROME=/path/to/chrome python3 -B tests/motion_contract.py
# 只查机构：python3 -B tests/motion_contract.py --sections rig
# 只录侧面：python3 -B tests/record_motion.py --views side
```

Playwright、Pillow、ffmpeg 和 ffprobe 只用于开发验收与录制，运行网页不需要安装。可设置 `CHROME`、`VIEWER_URL`、`FFMPEG`、`FFPROBE` 覆盖本机工具路径。用 `MOTION_OUT=/tmp/optimus-check` 可让机构测试写到临时目录、保留历史报告；`FILM_OUT=docs/film-evidence` 让车辆测试额外拍摄两种形态及特写。`tests/browser_check.py` 是机构测试的兼容入口。

`docs/evidence/` 保留上一轮造型对比和历史验收，不代表本轮动作质量。

## 项目结构

```text
index.html                  页面与控件
styles.css                  桌面、手机布局
src/app.js                  场景、相机、输入和确定性播放接口
src/parts.js                装甲与机械零件几何
src/surfaces.js             本地材质与环境
src/optimus.js              唯一机器人／牵引车零件层级
src/robot-body.js           头雕、机械核心与四肢装甲
src/coachwork.js            车身钣金、轮拱、附件与折叠端点
src/road.js                 车辆运动、转向与灯光雨刷
src/freight.js              独立货厢、支腿、门铰链与牵引销运动
src/studio.js               环境光照与接触阴影
src/hangar.js               世界地面、机库结构与环境雾
src/kinematics.js           固定长度腿部 IK、足底滚动
src/motion.js               动作、世界足部约束和双向变形
src/truck.js                历史独立卡车实现，当前入口不加载
src/refinement.js           历史细化模块，当前入口不加载
vendor/                     本地 Three.js 与 addons
blender/                    原有 Blender 路线，保留未改
tests/motion_contract.py     动作合同、几何与双端操作检查
tests/environment_visual_test.py 机库与地面真实渲染回归
tests/ui_motion_test.py      按钮移动与低层预览语义回归
tests/record_motion.py       生产画布录像与编码校验
docs/motion-evidence/        历史视频、慢放、关键帧与测量
docs/film-evidence/          历史造型截图与自动检查记录
docs/yard-evidence/          历史动作实录与挂车截图
docs/evidence/               历史造型证据
```

原有 Blender 脚本和说明继续保留；网页不依赖 Blender，也未替换 `.blend` 或 GLB 文件。

GitHub Pages 演示地址：<https://zhaojjjjjj.github.io/three-home/>。
