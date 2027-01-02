# 机库环境

`warehouse.webp` 和 `warehouse-radiance.bin` 来自 Sergej Majboroda 为 Poly Haven 实拍的 [Small Hangar 01](https://polyhaven.com/a/small_hangar_01)，按 [CC0](https://polyhaven.com/license) 提供。前者是色调映射全景的 3072×1536 本地副本，后者是同一地点 HDR 辐照数据的 512×256 RGBA 半浮点缩略图（小端，顶行在先）。当前运行时只加载 `warehouse-radiance.bin` 做环境反射，无运行时联网请求；`warehouse.webp` 是保留的历史环境素材，当前入口不加载（与根目录 README 的说明一致）。机器人及车辆没有使用照片贴片或电影模型。

## GLB 精模

`optimus-4096-parts.glb` 是 Blender 精模的 4096 图集烘焙部件版导出（Draco 压缩），仅在访问 `?model=glb` 时由 `src/glb-model.js` 加载并挂铰链跟步态，机器人形态专用；默认页面不加载它，变形与货运演示仍走程序化模型。

## 作业演示素材

`demos/transform-side.mp4` 是首页降级播放的双向变形实录。`demos/straight.mp4` 与 `demos/turn.mp4` 录自本项目的 WebGL 画布，分别展示直线和转弯作业从取货到支腿落地的完整操作。`demos/yard-mark.png` 是转弯场景专用的几何转向图案。替换货厢徽标时，将有权使用的图片放在本地并修改对应路线的 `skin.logo`。
