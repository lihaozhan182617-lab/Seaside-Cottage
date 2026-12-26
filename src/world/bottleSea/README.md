# R188 Island 11 · Bottle Sea natural environment bridge
原 MIT 作者 Prasenjit (StarKnightt)，固定 commit 3c0c4bbb6a7fe1c0a40ba4ded462f772a743f8a7。用户本地 references/bottle-sea；许可证 ../../../BottleSea-MIT.txt（项目根）。未使用上游电影动画、瓶体、村庄、灯塔、音频或其它媒体。
- math.js 原 src/core/math.js 原字节，SHA256 16f70819cd96df9281ed2d5c9e36fa2b1479d0e6ecb012f5eda6fde489952d61。
- distance.js 原 src/world/terrain-worker.js 的 edt1d/distanceTo，导出函数名一处改动，原文件 SHA 62990f91b65367cd51239ddf29d226e75b725f6a8f620599ad8d034f9c9c7320，本地 aa43b651b812573945aa26f80edc6af8dda4eb29eb44df7495466ddf27618c91。
- coast.ts 适配 terrain-worker.js::coastMap 的真实距岸、基岩和背风细砂沉积算法；原 coast.js RGBA 通道布局和一次上传给GPU，不再重新创建海底。上游 coast.js SHA 6538debaca6d4ba345c253bc4ee3d5f1f22a714c32e625549d9bdbd484ded18d。
- CPU/GPU半像素双线性查找，改正原 coast.js CPU 最近邻与GPU线性不一致；见用户本地已审计 experiments/bottle-sea/coast-sampling.mjs。
- 砂泥/岩石材质读取原 Swash 地形/湿度/波面/泡沫、原颗粒和折射。新增岸带贴图存原 FarMap 原有未用 Y/Z/W；X 保持102400个已批准浮点原值（不新开GPU资源）。其它Swash场景依旧原本的 canopy/cover 格式。未来12可使用实际 shoreM/rock/exposure 选择颜色，但不可将这些通道当作冠层高、既有碰撞、真实地形或潮高。
- IslandWaterProbe 原采样位置、时间/epoch和物理真实值不动；新增可选 coast 元数据，参考床为静态，实际 bed/depth/wet/foam 仍取当前GPU样本。字段仅在320m网格内提供可信静态数据，超边界视觉因子平滑归零/回默认。保留全部 Tidewater 32+1采样和原Swash唯一海水。
- 测试URL baselinecoast=1 只关闭新增视觉材质以供同实机对照，不改变物理、岸距地质数据、分辨率或其他效果。正常启动开启。
- 本阶段不做12树灌岩体及海鸥细化、13天空云、14声光联动、17局部真实反射，完成后沿原阶段顺序。