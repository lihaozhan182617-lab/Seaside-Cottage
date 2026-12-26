# 可编辑项目与本地构建

1. 下载完整仓库（GitHub Code → Download ZIP 后全部解压，或 git clone）。首次联网由 start.cmd/build.cmd 自动校验并补齐官方固定 Electron 45.8.2 的 electron.exe，随后无须另装 Node.js / Blender。关闭游戏再双击 build.cmd。
2. 编辑 src 中的 TypeScript/JavaScript/WGSL，public 中的原始 GLB/纹理/地形资源。music 静态播放页源以 src/studio/music 为准，构建会重新生成正确的独立静态导入。
3. 实际先 TypeScript，再 Vite clean build，再验证原16 Brotli 无损资源压缩；原始 public 留作可编辑源。失败保留之前运行版；成功会把原 dist 移到 .portable-builds 的本次 prior-dist 备份，自己确认不用后才手动删除该生成备份。
4. 双击 开始游戏.cmd 或 start.cmd。首次运行单独创建 Data，世界、语言与浏览数据不随原 ZIP 分发。如目录内没有 LocalMusic，请自行新建同名文件夹，再将自己有合法使用权的音频放入并重启游戏（默认空音乐库，不自动播放），不要分享该文件夹或 Data。
5. 完整目录运行于 Windows x64 / 支持 WebGPU 的显卡；Blender 仅为可选 GLB 编辑软件，不是运行或构建依赖。GitHub 仓库不附自建 ZIP Release；离线构建可使用已通过校验的内置 Electron Node。
