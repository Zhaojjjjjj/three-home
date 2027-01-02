# three-home

> 擎天柱与美式长头牵引车的实时 3D 交互实验。
> 同一套零件，从红蓝机甲连续折叠成可驾驶的牵引车，再挂上独立货厢。

**[在线体验](https://zhaojjjjjj.github.io/three-home/)** · [快速开始](#快速开始) · [操作指南](#操作指南) · [技术实现](#技术实现) · [开发与测试](#开发与测试) · [历史证据](#历史证据)

**Three.js r186 · 原生 JavaScript · 程序化建模 · 纯静态部署 · 本地资源**

无需构建、账号、API 密钥或运行时 CDN。启动一个静态 HTTP 服务，即可在浏览器中观察机构、切换动作、驾驶牵引车并尝试摘挂货厢。

## 牵引车交付演示

首页可进入两条路线。[直线交付](https://zhaojjjjjj.github.io/three-home/?demo=yard) 从中央通道驶入纵向车位。[90° 转弯交付](https://zhaojjjjjj.github.io/three-home/?demo=yard&route=turn) 需要绕开黄色防撞柱，将铰接货厢摆正后驶入横向车位。向客户分享时保留地址里的查询参数。

两条路线都从已就位的 6×4 牵引车开始。倒车对准牵引销并挂接，让货厢四角全部进入绿线，保持门关闭、停稳至少 0.5 秒，再摘厢。车尾越线时仪表显示具体角点与越线距离。转弯路线会检查车头和挂厢是否碰柱，碰柱会终止本次试跑，可在原页重试。

- **交付 CSV** 在支腿落地后生成，包含停靠与朝向偏差、允许值、路线版本、四角入线结果。
- **本标签页试跑复盘** 显示最近五次的结果和各自用时最长的环节。展开后可导出 JSON，含最近 80 次尝试的路线、版本、各阶段前台用时、重试次数、退出或完成结果。碰柱会记录发生阶段、车头或货厢以及障碍物名称。暂停作业后须继续才可摘挂；暂停、失焦及后台时间不计入阶段用时。关闭标签页会结束这份会话，禁用会话存储时可在离开当前页面前导出。记录只在浏览器本地处理。
- **定制试点** 在 `src/scenarios.js` 配置取货点、车位尺寸和朝向、验收阈值、防撞柱、车型名称及轴距、货厢文字、条纹和本地徽标图片。路线变更后更新版本号。模型的挂接点和轮距仍需与所用车型匹配。
- **无法运行 WebGL 时**，页面提供当前路线的操作实录和「重新加载 3D」按钮。[直线实录](assets/demos/straight.mp4) · [转弯实录](assets/demos/turn.mp4)

**适合验证的付费场景**是物流设备经销商的售前讲解。试点可按「一款已授权车型、一条客户路线、一份可下载的交付记录」约定交付范围。销售可让采购方独立完成演示，记录对方在哪一步需要帮助，再询问是否愿意提供自己的车型资料和场地图用于下一次演示。当前数值来自简化的运动学场景，仅供演示；实际车辆能力和操作资质需要另行验证。对外收费展示前应取得相关形象授权，或换用客户有权提供的车型与品牌素材。

## 预览

以下为仓库内的**历史运行截图**：机器人归档于 2026-12-02，挂厢车队归档于 2026-12-04。画面中的照片背景、界面文案与当前版本可能不同；当前环境已改为世界空间几何机库与维修工位。

| 机器人形态 | 牵引车与独立货厢 |
| :---: | :---: |
| ![历史版本中的红蓝机器人全身与操作界面](docs/film-evidence/robot.jpg) | ![历史版本中挂接双轴货厢的长头牵引车](docs/yard-evidence/convoy.jpg) |

[反向落脚与变形折返实录](docs/motion-evidence/stride-and-fold-reversal.mp4) · [连续转弯与双向变形实录](docs/motion-evidence/steering-and-folding.mp4) · [变形实录](assets/demos/transform-side.mp4) · [跑步实录](docs/yard-evidence/run-side.mp4) · [出拳实录](docs/yard-evidence/punch-side.mp4) · [货厢内部](docs/yard-evidence/interior.jpg) · [手机视口](docs/yard-evidence/mobile-convoy.jpg)

## 项目亮点

| 能力 | 可以观察与操作的内容 |
| --- | --- |
| **连续机械变形** | 机器人与牵引车共用同一零件层级；观察头部收纳、手臂折叠、双梁展开、车轮承重与驾驶室闭合，支持中途反向。 |
| **五种机器人动作** | 待机、行走、奔跑、挥手、出拳；腿部 IK、足底滚动和骨盆换重心共同组织步态。 |
| **可驾驶牵引车** | 长引擎盖、卧铺驾驶室、双后桥；前进、倒车、转向、制动，以及车灯、双闪和雨刷。 |
| **独立货厢** | 挂接、铰接转向、双扇后门、支腿落地与倒车重挂；货厢不参与机器人变形，也不会在摘下后消失。 |
| **作业机库环境** | 世界地面、柱网、开放维修门架、侧板、顶部吊轨与检修地坪；维修区有有限使用痕迹及唯一主工位导视。 |
| **桌面与触屏操作** | 自由环绕、缩放、预设视角、移动跟随、按住式方向按钮与独立制动；窄屏保留观看区域。 |
| **可检查的实现** | 场景与动作由本地代码生成，提供调试接口、机械合同检查、真实画布捕获及录像脚本。 |

这是程序化机构与交互展示，不是电影原版精模、真实车辆动力学仿真或完整游戏。具体边界见[范围与限制](#范围与限制)。

## 快速开始

### 运行环境

- 支持 WebGL 2、ES modules 与 import maps 的现代浏览器；建议启用硬件加速。
- 任意静态 HTTP 服务。下面使用 Python 3 自带服务器，不需要 Node.js、npm 或数据库。
- 完整仓库文件，尤其是 `src/`、`vendor/` 和 `assets/`。

### 本地启动

```bash
git clone https://github.com/Zhaojjjjjj/three-home.git
cd three-home
python3 -m http.server 8000 --bind 127.0.0.1
```

在浏览器中打开 **<http://127.0.0.1:8000/>**。如果已在仓库目录中，只需运行最后一行；Windows 可按本机安装情况将 `python3` 替换为 `py` 或 `python`。

不要直接双击 `index.html`。`file://` 不满足模块和资源加载所需的 HTTP 环境。端口被占用时可换成 `8001`，并同步修改访问地址。

Three.js、控制器、程序纹理及所需环境数据均随仓库提供。拿到完整文件后，运行场景不需要外网；在线演示、源码托管与文档中的外部链接仍需要网络。

### 第一次体验

1. **先观察**。在待机或空车驻车时展开「机构分解观察」，可直接查看头部收纳、车桥承重、车顶锁止。拖动进度条可检查任意姿态，收起后恢复原机位和暂停状态。点击「侧面」看脚跟着地、车桥翻转和车顶锁止，也可以切换正面、背部与头部特写。
2. **看动作**：点击挥手或出拳，再选择行走／奔跑，观察足部与躯干的配合。
3. **切换形态**：行走时直接点击「变形 · 卡车」，观察双脚收稳、车桥承重、车门合拢和顶盖落座。驾驶中点击「变回机器人」，牵引车会先制动、回正前轮，再展开。
4. **驾驶**：按住 `W` 前进，`A`／`D` 转向；用 `S` 制动并倒车，或用空格制动。
5. **尝试货厢**：停车后首次挂接，短距离牵引，再按下方流程摘厢、驶离与重新挂接。

## 操作指南

### 控制速查

| 操作 | 鼠标／触屏／界面 | 键盘与说明 |
| --- | --- | --- |
| 环绕观察 | 拖拽画布；触屏单指拖动 | 预设视角位于观察面板。 |
| 缩放与平移 | 滚轮缩放；触屏双指缩放／平移 | 距离由相机控制器限制。 |
| 前进／后退 | 按住 `↑`／`↓` 方向按钮 | `W`／`S` 或 `↑`／`↓`。 |
| 转向 | 按住 `←`／`→` 方向按钮 | `A`／`D` 或 `←`／`→`。 |
| 动作选择 | 待机、行走、奔跑、挥手、出拳 | 机器人形态下，空格可触发出拳。 |
| 形态切换 | 「变形 · 卡车」／「变回机器人」 | 可在变形途中反向；挂厢时需先摘厢。 |
| 制动 | 卡车操作区的「制动」，按住生效 | 卡车形态下按住空格。 |
| 车灯／双闪／雨刷 | 卡车操作区对应开关 | 分别为 `L`／`H`／`V`。 |
| 速度 | 移动速度滑杆 | `0.4×–2.2×`，默认 `1.0×`。 |
| 相机跟随 | 「跟随：开／关」 | 关闭后可用世界固定机位观察移动。 |
| 重置视角 | 「重置视角」 | 恢复整体观察机位，不等于重置车辆与货厢。 |
| 暂停／继续 | 「暂停」／「继续」 | 暂停会释放移动输入，相机仍可操作。 |

键盘监听位于页面窗口，无需先聚焦画布。快捷键会避开输入框、滑杆等输入控件，并保留控件自身的键盘行为。方向按钮获得焦点后可用 Enter／空格按住操作。触屏可按住 ↖ 或 ↗ 边走边转，也可以从 ↑ 直接滑到斜向按钮。滑出方向区会释放该手指的输入，另一根手指仍可独立控制方向或制动。

### 自动前进与手动接管

点击**行走或奔跑会持续前进**，不是只播放原地动画。选择待机或其他动作可停止自动前进；按下方向键或屏幕方向按钮后，移动由手动输入接管。

手动输入释放后**不会恢复之前的自动前进**。暂停、页面失焦与隐藏等边界会清理输入，避免留下“按住不放”的状态。需要重新自动前进时，再点击行走或奔跑。

开发接口 `viewer.setAction()` 保留**原地动作预览**语义，与界面按钮不同；只有显式传入移动输入才推进根节点，见[调试接口](#调试接口)。

### 驾驶与摘挂货厢

卡车转向会驱动前轮偏转和对应侧灯闪烁。驻车打方向不会让车身原地旋转；前进时按后退会先制动，再进入倒车；松开油门后滑行减速。

| 步骤 | 操作 | 需要注意 |
| --- | --- | --- |
| 1. 首次挂接 | 变为牵引车并停车，点击「挂接货厢」。 | 第一次会直接在牵引座上配置独立双轴货厢，无需预先寻找停放点。 |
| 2. 牵引 | 保持厢门关闭，前进或转弯。 | 厢体绕牵引销转动，不与车头刚性绑定。 |
| 3. 查看内部 | 停车后点击「开厢门」。 | 开门或门尚未完全关闭时禁止驾驶与摘挂。 |
| 4. 摘下货厢 | 关门并停车，点击「摘下货厢」。 | 等待两侧支腿落地完成，再驶离或变形。 |
| 5. 重新挂接 | 倒车靠近停放货厢，对准牵引销并停车。 | 按钮会根据距离、角度及驻车状态启用；按界面提示修正位置。 |

**挂着货厢时不能变形或切换机器人动作；支腿动作完成前也不能驶离。** 摘下的货厢留在世界原位，不会自动跟随车头或瞬移回牵引座。

## 技术实现

### 同一层级，而不是模型替换

`src/optimus.js` 创建唯一的机器人／车头零件层级，`src/motion.js` 驱动动作和变形。形态切换不通过另一套整车替换、缩小零件或透明交叉渐变完成。

变形各阶段有意重叠：卸锁与降低重心、收头折臂、前轴承重、双梁后展、引擎盖与驾驶室闭合。反向使用同一路径，便于沿具体零件观察机构如何让位。

腿部采用固定长度双连杆 IK。世界坐标足部支撑点、足跟／前掌滚动、摆腿和骨盆轨迹共同组织落脚与换重心；跑步包含短暂腾空，挥手和出拳则组合手指、手腕、躯干与骨盆动作。

### 世界空间机库与程序材质

当前机库由几何地面、实例化柱网、屋面和灯具构成，不再用全景照片充当背景。维修层采用有限世界布局，不会沿车辆行驶方向无限复制设备。

维修柜、开放门架、吊轨和检修地坪复用几何与材质。钢构表面、地坪轮迹、磨损及工位导视由本地 Canvas 生成；构件级观察切除为主体留出视线通道，切换机位后恢复相应实例。

页面预加载本地 `assets/warehouse-radiance.bin`，同时组装机甲。模型就绪后即可操作。环境光经 PMREM 处理后会刷新画面，加载失败时使用备用半球光。仓库保留的 `warehouse.webp` 属于历史环境素材，不是当前场景背景；来源见[素材说明](assets/README.md)。

### 渲染与资源策略

- **原生前端**：HTML、CSS、ES modules 与 import map；Three.js 和 addons 从 `vendor/` 加载。
- **实例化环境**：重复构件批量绘制，维修层的实例数、纹理与绘制预算由专项测试约束。
- **按需渲染**：无活动的静止卡车可停止重复绘制；机器人待机动作、驾驶、附件动画与相机操作仍会唤醒画面。
- **低帧率推进**。每个前台显示帧最多补算 200 ms，运动与作业判定按不超过约 33 ms 的步长推进，每个显示帧绘制一次。回到标签页时重新计时。
- **阴影复用**：跟踪投影物体变化，避免仅调整相机时重复计算静态阴影。
- **细节分级**：依据屏幕投影尺寸切换几何绘制范围，保留同一模型层级。
- **车辆尺寸规格**：规则集中在 `src/vehicle-specs.js`：货厢构造参考尺寸、关闭状态下实测外包络，以及用于碰撞和停靠验收的命名余量分别定义。路线包络从实测外形加余量派生；余量不是额外的可见几何。调整车型或外形时，应同步更新实测包络并通过 `freight_regression.py` 校验，避免模型与交付验收尺寸悄然漂移。
- **货厢懒构建**：首次使用才创建独立货厢，后续操作复用资源。

### 调试接口

页面首帧完成后，`window.viewer.ready` 为 `true`。可在开发者工具中检查姿态，或显式推进生产模拟；这些接口用于开发与验收，不是独立的动画实现。

```js
// 暂停实时播放，准备原地行走预览。
viewer.pause();
viewer.reset({ action: 'walk', view: 'side' });
viewer.step(1 / 60, {});

// 查看当前动作、变形进度、足部与速度等状态。
viewer.inspect();

// 定位变形中间态，并立即切换观察方向。
viewer.seekTransform(0.5);
viewer.viewPreset('front', true);
```

`viewer.step(dt, input)` 可接收 `forward`、`back`、`left`、`right`、`brake` 等输入。`viewer.resume()` 恢复实时播放；调用 `viewer.reset()` 会重置模拟，包括已引入的货厢。

## 项目结构

```text
three-home/
├── index.html              页面结构、控件与模块入口
├── styles.css              桌面与手机布局
├── src/
│   ├── app.js              场景装配、输入、相机、调度与 viewer 接口
│   ├── optimus.js          唯一机器人／牵引车零件层级
│   ├── robot-body.js       头部、机械核心与四肢装甲
│   ├── coachwork.js        车身钣金、轮拱与折叠端点
│   ├── parts.js            共用零件几何
│   ├── surfaces.js         程序纹理与主体材质工具
│   ├── kinematics.js       腿部 IK 与足底滚动
│   ├── motion.js           步态、手势、动作切换与连续变形
│   ├── road.js             车辆运动、转向、灯光与雨刷
│   ├── freight.js          货厢、牵引销、支腿与门机构
│   ├── vehicle-specs.js   车型尺寸、货厢外包络与碰撞余量
│   ├── studio.js           环境光照与接触阴影
│   ├── contact-shadows.js  靴底接触影（随变形淡出）
│   ├── shadow-tracker.js   阴影投射体变化跟踪（按需重绘阴影图）
│   ├── hangar.js           世界地面、机库结构与环境雾
│   ├── workshop.js         维修工位、程序表面与观察切除
│   ├── detail.js           按屏幕尺寸选择细节绘制范围
│   ├── experience.js       引导、作业流程与停靠验收
│   ├── experience-copy.js  引导／作业文案与碰柱摘要
│   ├── tour-preference.js  引导完成／跳过偏好存储
│   ├── yard.js             交付场区与车位标记
│   ├── scenarios.js        路线、车型与验收阈值配置
│   ├── attempts.js         本地尝试记录与导出
│   ├── delivery-record.js  交付记录读数与 CSV 导出
│   ├── attempt-summary.js  试跑复盘摘要文案
│   ├── job-readout.js      作业距离／角差读数文案
│   ├── coupling-status.js  摘挂阻挡原因与对准提示文案
│   ├── input-state.js      键盘／触控输入合成
│   ├── mode-status.js      形态状态与锁定提示文案
│   ├── yard-note.js        场区摘挂提示文案
│   ├── experience-view.js  引导／作业面板显隐与标题决策
│   ├── key-route.js        键盘按键路由决策
│   ├── camera-presets.js   相机预设方向表
│   ├── status-gate.js      状态变化键与检查面板显隐决策
│   ├── road-controls.js    摘挂／厢门按钮状态决策
│   ├── transition-math.js  变形抬升权重与相机补间缓动
│   ├── frame-activity.js   帧活跃／渲染／续帧决策
│   ├── frame-schedule.js   固定步长细分与帧调度
│   ├── experience-snapshot.js 体验快照整形（位姿与作业耦合字段）
│   ├── view-distance.js    头部／货厢视角距离与车队取景决策
│   ├── key-guard.js        键盘事件忽略守卫决策
│   ├── contact-shadow.js   牵引车接触影不透明度与拉伸
│   ├── experience-focus.js 体验面板焦点迁移决策
│   ├── advance-command.js  推进子步指令选择与作业观察
│   ├── action-drive.js     动作驱动前进与头部视角重置决策
│   ├── doors-guard.js      货厢门开关守卫与提示决策
│   ├── preset-framing.js   视角预设取景距离与角度数学
│   ├── draw-framing.js     绘制跟随与变形取景决策
│   ├── obstacle-contact.js 障碍接触探测与部位选择决策
│   ├── observation-count.js 观察计数许可与预设计数决策
│   ├── subject-bounds.js   主体包围盒选择决策
│   ├── speed-label.js      速度滑杆读数格式化
│   ├── coupling-note.js    挂接提示与支腿完成决策
│   ├── transform-target.js 变形目标与头部视角重置决策
│   ├── follow-state.js     跟随开关与重置默认值决策
│   ├── free-tractor.js     牵引车自由与锁定提示决策
│   ├── yard-demo-copy.js   场内交付演示文案构建
│   ├── resize-reframe.js   尺寸变化重取景决策
│   ├── glb-model.js        Blender 精模挂铰链跟步态（?model=glb）
│   ├── inspection.js       关键姿态检查面板
│   ├── move-pad.js         触控移动垫输入
│   ├── camera-math.js      相机取景距离与位姿变化判定
│   ├── device-benchmark.js 真机帧率基准（?benchmark=1）
│   └── fallback.js         加载失败／超时时的备用影片降级
├── vendor/                 本地 Three.js 与 addons
├── assets/                 环境数据、GLB 精模与来源说明
├── tests/                  机械合同、交互、视觉与录制工具
├── docs/                   历史证据、录像、测量及设计记录
├── blender/                独立 Blender 建模探索
├── .github/workflows/      Quality gate CI 与 Pages 发布
├── .gitignore              本地环境、缓存与生成产物忽略规则
├── LICENSE                 原创代码 MIT 许可
└── requirements-dev.txt    Python 验收工具依赖
```

默认页面由 JavaScript 程序化生成，不依赖 Blender。Blender 精模以部件版 GLB（`assets/optimus-4096-parts.glb`）接入：访问 `?model=glb` 时由 `src/glb-model.js` 加载并挂铰链跟步态，仅支持机器人形态；变形与货运演示仍走程序化模型，`.blend` 源文件不进网页。

## 开发与测试

**运行网页不需要以下开发依赖。** 浏览器检查使用 Playwright；图像比较使用 Pillow；只有录制视频时才需要额外安装 ffmpeg 和 ffprobe。

### 准备独立测试环境

以下命令以 macOS／Linux shell 为例，在仓库根目录执行。Windows 可使用对应的虚拟环境激活命令与环境变量写法。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m playwright install chromium

# 下方快速验证脚本使用共用启动器；置空后使用 Playwright Chromium。
# detail_test.py 不适用此回退，运行时需覆盖为实际浏览器路径。
export CHROME=""
export MOTION_HEADLESS=1
export VIEWER_URL=http://127.0.0.1:8000/
```

`requirements-dev.txt` 固定 Playwright `1.49.1` 和 Pillow `11.0.0`。虚拟环境是本地工具目录，不应提交。

Windows PowerShell 可用 `.\.venv\Scripts\Activate.ps1` 激活，并用 `$env:VIEWER_URL = "http://127.0.0.1:8000/"` 等方式设置变量；`CHROME` 请指定本机实际浏览器路径。

测试不会替你启动网页服务器。保持前述静态服务运行，再在另一个已激活虚拟环境的终端中执行检查；更改服务端口时同步修改 `VIEWER_URL`。

### 最小发布验收

激活上述 Python 环境并选好 Chrome 后，在仓库根目录运行以下命令。脚本只复制静态部署清单内的文件，用随机本地端口启动临时服务，逐项检查首页首帧、双向变形、三个入口的影片实际播放与重载，以及键盘和触屏完成交付、下载 CSV、重试和退出。服务和临时目录会自动清理。

```bash
python -B tests/release_check.py --report /tmp/three-home-release.json
```

不指定 `--report` 时结果输出到终端。JSON 包含提交号、工作树是否有未提交改动、实际部署文件摘要、通过项与失败原因。失败时命令返回非零。此检查可在发布前独立运行。

### 自动质量门禁

`.github/workflows/quality-gate.yml` 在 PR、推送到 `main` 和手动触发时运行：`quality-gate` 作业执行 Python 单测、Node 22 状态测试与完整静态发布验收（Google Chrome Stable 验收 MP4 与交付 E2E）；并行的 `behavior-gate` 作业在配套 Playwright Chromium 下运行一组较快的确定性浏览器测试（道路、货厢回归、触屏控制）。在 GitHub Actions 的 SwiftShader 软件渲染下，动作契约 gait 仿真、环境视觉、挂接 E2E、界面移动与维修层等重渲染测试耗时过长（单次数分钟到数十分钟），作为本地验收保留，不纳入 CI。门禁不包含视觉认可、真机或软件渲染性能基准（设备基准见[手机真机性能基线](#手机真机性能基线)）。Pages 由独立的 `.github/workflows/pages.yml` 部署。

`CI=true` 为共用启动器启用 SwiftShader 软件 WebGL 和 30 秒操作等待，未指定 `CHROME` 时使用配套 Chromium。本机默认浏览器和 6 秒操作等待保持不变。软件渲染下完整 UI 检查可显式使用 `MOTION_TRANSFORM_TIMEOUT=30`；它只延长有界完成等待，不改变动作、几何或取景断言，也不是帧率承诺。

### 手机真机性能基线

在目标手机浏览器用同一版本的站点打开 `/?benchmark=1`。本机开发时可在仓库目录运行 `python3 -m http.server 8000`，手机连接同一局域网后打开 `http://电脑局域网地址:8000/?benchmark=1`。在设备型号栏填写实际型号，点击「开始性能采样」，保持页面在前台，等待三轮完成后下载 JSON。测试会重置当前展示；建议单独打开一个标签页。已有可追踪的版本号时可追加 `&revision=版本号`，完整 URL 随报告保留。

每轮使用生产动画循环依次执行变形、步行转向、挂厢驾驶，记录场景持续时间、帧间隔样本数及 P95（毫秒）。`readyMs` 从本次页面导航起点计到首页首个可操作帧。报告同时保存浏览器、视口、屏幕和渲染像素比。复测时使用相同设备、浏览器、朝向及缓存条件，并记录冷启动或热启动；切后台、失焦或手动干预会中止本轮。桌面自动化验证入口为 `tests/device_benchmark_check.py`，目标机基线以该手机导出的 JSON 为准。

### 模拟触屏基准（不是真机结果）

本轮使用 Playwright Chromium 131、SwiftShader、390×844 触屏视口、设备像素比 3（渲染上限 1.6），串行运行 CPU 1×/4×各两轮。步行与驾驶使用 15 秒窗口，保留至少 20 个帧间隔的要求；变形采到完成为止。命令为 `CI=true CHROME='' python -B tests/mobile_frame_benchmark.py --cpu 1 --rounds 2 --seconds 15`，4×组替换为 `--cpu 4`。

| 场景 | CPU 1×：两轮 P95 帧间隔（ms） | CPU 4×：两轮 P95 帧间隔（ms） |
| --- | --- | --- |
| 变形 | 1199.9 / 550.0 | 1333.3 / 500.0 |
| 步行转向 | 350.0 / 483.2 | 699.9 / 449.9 |
| 空车驾驶 | 333.3 / 566.6 | 1016.6 / 516.6 |

每场景获得 20–49 个间隔，根节点矩阵更新为 1 次/帧；动画回调 P95 为 2.9–4.8ms（1×）、15.3–20.0ms（4×）。高帧间隔反映这台桌面软件光栅化环境，不应解释为手机 GPU 或温控表现，也不是流畅度验收。首次 4.5 秒窗口因步行仅有 11 个间隔而失败，故延长窗口，未降低样本门槛。设备采样入口的中断、三轮挂厢采样和带「桌面 Chrome 流程验证」标签的 JSON 导出已通过；目标手机基线仍待补。

### 建议的快速验证

```bash
# 非浏览器单测：输出目录生命周期、录制清理与捕获合同。
python -B -m unittest discover -s tests -p '*_test.py' -v

# 启动与机构子集；不等于完整动作或视觉验收。
python -B tests/motion_contract.py --sections api,rig

# 界面移动语义与维修层专项。
python -B tests/ui_motion_test.py
python -B tests/hangar_workshop_test.py
```

浏览器测试使用独立无头进程与临时上下文，不需要连接日常浏览器。软件渲染仍会占用本机资源，建议串行运行视觉与录制脚本；不要将其速度当作真机帧率。

### 进一步检查

| 入口 | 覆盖范围 |
| --- | --- |
| [`motion_contract.py`](tests/motion_contract.py) | `--sections` 可选 `api,rig,gait,gestures,transitions,ui`；默认不含仅启动用的 `api`。 |
| [`mobile_controls_test.py`](tests/mobile_controls_test.py) | 竖屏与横屏下的变形取景、单指滑动换向、多指输入与取消。 |
| [`mobile_frame_benchmark.py`](tests/mobile_frame_benchmark.py) | 在触屏视口下测量变形、步行转弯和驾驶的帧间隔及动画回调耗时。可用 `--cpu 4 --rounds 3` 重复测量；慢速软件渲染可用 `--seconds 15` 增加样本，最少 20 个间隔的门槛不变。 |
| [`ui_motion_test.py`](tests/ui_motion_test.py) | 动作按钮持续前进、手动接管、输入释放、程序化原地预览与世界地面。 |
| [`hangar_workshop_test.py`](tests/hangar_workshop_test.py) | 维修层原始净空、UV／纹理、绘制预算、遮挡复位、取景及长程资源稳定。 |
| [`road_test.py`](tests/road_test.py) | 车辆设备、前轮转向与驾驶／制动行为。 |
| [`freight_test.py`](tests/freight_test.py) · [`freight_regression.py`](tests/freight_regression.py) | 挂接、摘厢、门与支腿联锁，以及货厢构建和重置回归。 |
| [`motion_regression.py`](tests/motion_regression.py) | 动作回归；支持 `--core` 与 `--kinds`，不是 `--sections`。 |
| [`detail_test.py`](tests/detail_test.py) | 细节分级、轮组与静态阴影回归；此入口需显式设置 `CHROME` 为本机浏览器路径。 |
| [`environment_visual_test.py`](tests/environment_visual_test.py) | 机库、世界地面、视差与遮挡的实际画布回归。 |
| [`pilot_test.py`](tests/pilot_test.py) | 三个机构特写、实际驾驶的 90° 交付和碰柱、复盘导出、15／30／60 Hz 模拟显示节奏、三个入口的备用影片播放与重载。 |
| [`yard_demo_test.py`](tests/yard_demo_test.py) | 桌面与触屏从首页进入牵引演示、完成交付、核对 CSV、重试和退出。 |
| [`optimization_test.py`](tests/optimization_test.py) | 可选 `layout,controls,render,startup`；覆盖三种面板布局、驾驶输入、渲染休眠、附件时序，以及环境光延迟和损坏时的启动行为。 |
| [`record_motion.py`](tests/record_motion.py) | 从生产画布录制视频、关键帧与接触图，并核验编码结果。 |

`detail_test.py` 不使用共用启动器的浏览器回退。运行时需覆盖前面的空值，将下面的占位路径替换为本机实际 Chrome／Chromium 可执行文件：

```bash
CHROME="/path/to/chrome" python -B tests/detail_test.py
```

`tests/browser_check.py` 是 `motion_contract.py` 的兼容入口。当前动作、环境与维修层的本地专项验证范围见[验证边界](#验证边界)；单个专项通过不代表所有脚本、设备和真人视觉认可都已完成。

### 保留媒体与录制

测试输出默认位于唯一临时运行目录，**退出时清理**。设置 `KEEP_TEST_MEDIA=1` 才保留本次媒体；`MOTION_OUT`、`WORKSHOP_OUT` 等变量指定的是**输出父目录**，不是固定报告文件名。

```bash
# 保留本次维修层截图；控制台会打印实际运行目录。
KEEP_TEST_MEDIA=1 WORKSHOP_OUT=./qa-output \
  python -B tests/hangar_workshop_test.py

# 已安装 ffmpeg / ffprobe，且二者都在 PATH 中时：
KEEP_TEST_MEDIA=1 MOTION_OUT=./qa-output \
  FFMPEG="$(command -v ffmpeg)" FFPROBE="$(command -v ffprobe)" \
  python -B tests/record_motion.py --clips transform --views side
```

录像来自 `viewer.step()` 后提交的真实 WebGL 画布，不另建一套动画模拟。慢放由原视频减速产生，不生成补间姿态；`--views` 支持 `front`、`side` 或两者。

画布读回使用 `?capture=1` 开启 `preserveDrawingBuffer`，视觉与录制工具会自动添加该参数。它不是画质开关；正常浏览无需开启。新输出请放在本地工作目录，不覆盖 `docs/` 中的历史证据。

### 常用环境变量

| 变量 | 用途 |
| --- | --- |
| `VIEWER_URL` | 已运行的页面地址，默认 `http://127.0.0.1:8000/`。 |
| `CHROME` | 浏览器可执行文件路径；共用启动器置空时使用 Playwright Chromium。未设置时本机默认 macOS Chrome，`CI=true` 默认配套 Chromium。发布验收应显式选择支持 MP4 的 Chrome；`detail_test.py` 需显式路径。 |
| `MOTION_HEADLESS` | 共用启动器默认 `1`，保持无头；`hangar_workshop_test.py` 固定无头。 |
| `CI` | `true` 时共用启动器启用 SwiftShader、30 秒操作等待；不代表真实手机 GPU。 |
| `MOTION_TRANSFORM_TIMEOUT` | UI 契约双向变形的完成等待秒数，默认 `14`；慢速软件渲染可显式设为 `30`。 |
| `KEEP_TEST_MEDIA` | `1` 时保留本次测试输出，默认清理。 |
| `MOTION_OUT`／`WORKSHOP_OUT`／`ENV_VISUAL_OUT`／`DETAIL_OUT` | 对应测试或录制的输出父目录；每次仍创建独立运行子目录。 |
| `FFMPEG`／`FFPROBE` | 视频编码及探测工具路径；录制时建议显式指定，避免依赖本机默认路径。 |

## 历史证据

历史媒体用于追踪造型与机构演进，**不是当前提交的验收证书**。报告的生成时间、媒体归档时间和当前源码版本可能不同；自动断言通过与真人视觉认可也应分开判断。

| 资料 | 内容 |
| --- | --- |
| [侧面跟拍实录](docs/motion-evidence/walk-drive-unfold.mp4) | 从迈步转弯到合拢、驾驶、驻车和展开，一次连续记录生产场景。 |
| [动作与货厢实录](docs/yard-evidence/README.md) | 2026-12-04 归档的变形、跑步、出拳和挂厢媒体；其中配套检查记录生成于 2026-12-02。 |
| [连续机构与关键帧画廊](docs/motion-evidence/index.html) | 正侧面录像、四倍慢放、变形关键帧，以及[机构与动作说明](docs/motion-evidence/README.md)。 |
| [逐帧测量](docs/motion-evidence/frame-metrics.json) · [录制清单](docs/motion-evidence/recording-manifest.json) | 足端、接触、姿态与视频编码的历史数据。 |
| [造型截图](docs/film-evidence/robot.jpg) · [旧版检查记录](docs/film-evidence/checks.json) | 2026-12-02 版本的机器人、牵引车与特写对照。 |
| [更早的造型对比](docs/evidence/README.md) | 早期外形调整与历史验证资料。 |

## 静态部署

项目没有构建产物目录，也不需要在本地运行构建。线上 GitHub Pages 由 `.github/workflows/pages.yml` 通过 GitHub Actions 发布：推送 `main` 或手动触发 `workflow_dispatch` 时，工作流只把站点所需文件复制到临时目录再上传为 Pages 产物，**不发布** `docs/` 历史媒体、`tests/`、`blender/` 或 CI 文件。

实际发布清单与 [`tests/release_check.py`](tests/release_check.py) 的静态验收一致：文件 `index.html`、`styles.css`、`favicon.svg`、`.nojekyll`，目录 `src/`、`vendor/`、`assets/`。

首次切换到 Actions 发布需在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**（一次性设置）；之后推送 `main` 即自动部署。**本地保存不会自动更新线上**，线上以已完成的 Pages 部署为准。需要历史画廊时可直接在仓库查看 `docs/`。也可使用其他静态托管服务，不需要应用服务器或后端 API。

## 常见问题

**打开后空白或资源加载失败？** 先确认通过 HTTP 访问，而不是 `file://`；检查是否保留 `vendor/`、`src/` 与 `assets/` 的相对目录，以及浏览器是否支持 WebGL 2。控制台错误和 Network 中的失败请求有助于定位问题。

**松开方向键后，为什么不继续自动走？** 手动输入会取消此前的按钮自动前进，这是控制语义，不是卡住。重新点击行走／奔跑即可再次自动前进。

**货厢挂接按钮不可用？** 确认已经停车、厢门完全关闭且支腿动作结束。重挂时还要修正牵引销距离与朝向；首次挂接和摘厢后的重挂不是同一个流程。

**浏览器测试提示找不到 Chrome？** 默认路径面向 macOS。使用共用启动器的脚本可设置 `CHROME=""` 选用已安装的 Playwright Chromium；`detail_test.py` 请设置完整可执行文件路径。

**截图空白或测试后找不到文件？** 画布读回需使用 `?capture=1` 并先提交一帧；测试工具会处理此流程。媒体默认退出即清理，保留时请设置 `KEEP_TEST_MEDIA=1`，并查看控制台打印的实际子目录。

## 范围与限制

- **机构表达而非物理仿真**：步态、车辆和货厢以运动学及程序轨迹驱动，没有完整刚体、碰撞、轮胎摩擦或载重模拟。
- **展示而非完整游戏**：包含自由观察、操作引导和两条牵引交付路线。交付记录保存终点指标，当前没有用户动作录制／回放入口。开发录像脚本不等于产品内回放。
- **程序化网页主体**：不是电影模型提取或电影级扫描资产；`blender/` 是独立探索，不是已经打通的网页资产管线。
- **有限验证覆盖**：桌面与模拟手机视口不等于所有设备；软件渲染测量也不等于手机真机 GPU 表现，不承诺统一帧率。

### 验证边界

本轮本地验证覆盖完整动作契约的 rig/gait/gestures/transitions，以及桌面/模拟触屏 UI；慢速软件渲染 UI 使用 `MOTION_TRANSFORM_TIMEOUT=30`。环境契约已通过视差、转向/倒车、关闭跟随、168.9m 往返、地面连续性、柱/屋顶遮挡、主体雾隔离及触屏低视角。道路与维修层专项通过，历史雨刷回位超时在本轮未复现。

修复了自由模式暂停时具体挂接指导被通用文案覆盖、检查入口显隐导致画布高度跳变，以及关闭跟随后 resize 意外重居中的问题。新增布局与跟随回归保留原门槛。上述是本机自动验证，不是全设备或真人视觉认证；SwiftShader 模拟基准与真机性能分开记录，目标手机测试仍待补。

提交反馈时，建议附上浏览器与系统版本、视口尺寸、操作步骤、控制台信息及截图；区分画布内容、控件布局、机械行为与性能问题，便于复现。

## 素材与许可

- **环境素材**：Sergej Majboroda 为 Poly Haven 拍摄的 [Small Hangar 01](https://polyhaven.com/a/small_hangar_01)，按 [CC0](https://polyhaven.com/license) 提供。本地全景与 HDR 数据格式见 [`assets/README.md`](assets/README.md)。
- **Three.js**：随仓库提供的库文件标注 MIT，见 [`vendor/three.module.js`](vendor/three.module.js) 中的第三方许可声明。
- **项目代码**：本仓库原创源码以 [MIT 许可](LICENSE) 发布，见根目录 [`LICENSE`](LICENSE)。该许可仅覆盖原创代码；下列第三方素材、库及角色／IP 权利不在此许可范围内。

这是非官方的角色主题技术实验；相关角色、名称与标识的权利归各自权利方所有。
