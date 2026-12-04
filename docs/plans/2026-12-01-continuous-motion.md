# 连续变形与动作实施约束

按已批准 `.pi/goal/重做擎天柱连续机械变形与自然动作-20261201-1558.md` 执行，不替代目标。保留原页面与红蓝材质，重做必要分件和动作；旧版源代码对照存于会话 scratch/motion-before，既有 docs/evidence 保留历史。

## 机构

只有一个机器人／牵引车 Group，280 个具名网格全程保持身份、可见性、单位缩放和不变父级。无独立挂车。骨盆从 y≈1.985 降至 .62 并后移 .16，髋下移 .11，大腿 .85、小腿 .96。先下蹲并翻下前轴承重，再左右腿依次外绕、后伸形成水平车架；脚掌转向后方形成尾架。膝盖朝向由垂直于髋踝轴的连续铰链坐标系构造，避开极向量奇点。四个小腿轮组随后沿轨道部署到 y=轮胎半径。背部两轮沿摆臂翻下成为前轮，半径 .235，载架 pivot=(±.60,.035,-.10)，轮心相对=(0,.58,-.19)，翻转 π 后接地。

头部先沿颈部滑轨收进胸腔，排气管保持长度。双臂先向后折、肘部翻折再内收，藏入驾驶室；胸窗归正。肩部四叶折叠板展开为左右车门，背部铰链板旋转为车顶。各阶段平滑解锁与归位，反向直接沿同一轨迹返回。全程对 0/20/40/60/80/100% 正侧面留图并密集采样尺寸、身份和穿地。

## 步态与手势

用规划的世界坐标足端轨迹和两骨骼解析 IK 驱动双腿，膝盖正向弯曲。承重段将足端参考点锁定在世界坐标；脚踝以足跟／前掌为支点滚动。骨盆高度预先规划，不从脚底最低包围盒逐帧抬高整机。跑步支撑比例小于半周期，形成实际双脚离地；骨盆压缩、腾空、落地，与对侧摆臂及躯干转动同步。速度调节同时改变步频、步长与前进速度。动作通过足端轨迹和上肢姿态过渡。

手掌有腕关节，四指各有三节及独立拇指。挥手一次包含抬臂、张掌、面向观众、摆动和收手；出拳有蓄力、骨盆和躯干带动、伸臂与回收。

## 可重复验证接口

`window.viewer` 继续供本地检查，新增 `rig`、`motion`、`pause()`、`step(dt,input={})`、`reset({action='idle',speed=1,view='overall',transform=0})`、`setAction(name)`、`setTransformTarget(0|1)`、`seekTransform(progress)`、`inspect()`。step 是正常帧更新与真实渲染，不另写动画模拟。reset 初始化根位置、动作、足端锚点和相机；seekTransform 用于确定性机构关键帧。正侧面视频使用同一实际渲染路径并由 ffmpeg 编码。

`inspect()` 返回 time/action/mode/progress/speed/velocity/phase/period/stride/cycleDistance/supportCount/hipY，feet 数组（side、phase、stance、plant、ankle、target、soleMinY、hipAngle、kneeAngle、reachError、plantSerial），hands.right/left（openness、palmNormal、position、fingerAngles），torsoAngles、pelvisAngles。rig.partMap 是全程稳定、具唯一 name 的网格数组；rig.joints 暴露 hips/torso/head/armL/armR/legL/legR，rig.wheels 为同一批六轮。

验证产物单独存于 docs/motion-evidence。验证脚本记录三档速度、脚底实际滑移、支撑／腾空、动作切换、中途变形反向、两种视口及浏览器异常。源文件先做语法检查，再跑浏览器与视频逐帧复核；保留所有不满足项直到修正或明确阻塞。

## 执行结果

完整验收 171 项通过、0 项失败。正逆向另做 482 次加密采样；交付 10 段正侧面视频、4 段慢放、12 张进度关键帧、联系表和短阶段连续帧。视觉观察与数值结果分别记录，详见 `docs/motion-evidence/README.md`、`visual-review.json` 和 `delivery-checks.json`。本轮未提交、推送或部署。
