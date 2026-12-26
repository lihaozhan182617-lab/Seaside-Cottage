# Third-party notices / 第三方授权归属

本 R188 Island Windows 公开运行包由项目所有者授权发布。此文件说明本包所含第三方组件和素材的各自许可；它不对项目所有者的原创程序、场景或模型设立新的统一开源许可，也不改变各上游权利。

## 软件与程序化素材

| 组件 | 许可及保留声明 |
|---|---|
| [Swash](https://github.com/Zicore/swash), Zicore | MIT，原全文 `LICENSES/Swash-MIT.txt` |
| [Tidewater](https://github.com/dgreenheck/tidewater), DRG Software Solutions LLC | MIT，原全文 `LICENSES/Tidewater-MIT.txt` |
| [Bottle Sea](https://github.com/StarKnightt/bottle-sea), Prasenjit (StarKnightt) | MIT，原全文 `LICENSES/BottleSea-MIT.txt`。仅采用许可明确的程序、着色和视觉技术；不分发现存单独导出的原声文件。 |
| [three.js](https://threejs.org/) | MIT，`LICENSES/three-MIT.txt` |
| [Rapier](https://rapier.rs/) | Apache-2.0，`LICENSES/Rapier-Apache-2.0.txt` |
| [TreeGen Studio](https://github.com/samg-coder/ProcThreeTree) | MIT，`LICENSES/TreeGen-MIT.txt` |
| daedalOS navigation artwork, Dustin Brett | MIT，`third-party/daedalOS/LICENSE` |
| [Matsynth](https://github.com/xirtus/Matsynth), fixed commit 43de6b6ff9ce85756360b4a750c2d28e41ec39f0 | MPL-2.0，许可及实际使用的三份原始 WGSL、生成适配器和输出出处提供在 `docs/matsynth-trial/`，适用 MPL 的源码可在该目录和上游项目获取。原材质 A 默认；B是可选局部素材试验。 |
| Electron/Chromium 与生产宿主运行依赖 | 各上游许可及第三方声明，见 `runtime/LICENSE`、`LICENSES.chromium.html` 以及随相应运行依赖分发的许可证文件。 |

本包不包括构建工具、原 Git 仓库历史或专用 QA 工程。

## 场景、模型与材质

原始房间、室内道具、原创壁纸和房屋几何属于项目原作，依项目所有者的公开发布授权提供。外部品牌及实际商业产品参考不表示官方授权或背书。原有石块、海壳、漂木和室内表面采用 [Poly Haven](https://polyhaven.com/license) 与 [ambientCG](https://ambientcg.com/) CC0 资源和原始程序化图案。详见 `THIRD_PARTY_VISUAL_NOTICE.md`、`docs/room34/`、`docs/house-exterior/SOURCE-AND-CREDITS.txt`，包含明确来源及原有归属。

## 非音乐音效

保留既有实时合成环境声音及经出处核对的 22 个 CC0 非音乐音效。对应原作者与许可来源：
- `dist/fishing-audio/CREDITS.md`
- `dist/marine-audio/CREDITS.md`
- `dist/audio/room-foley/CREDITS.md`

公开运行包不含私人歌曲，也不含现有单独导出但再分发权限未确认的 Bottle Sea 音乐文件。播放器默认停止。用户可在本机 `LocalMusic` 自备拥有使用权的文件，不属于本发行内容。

## 虚拟电脑网站与游戏

仅提供第三方服务的普通官方链接和隔离 Chromium 浏览入口；不复制或分发这些网站或游戏本身，也不包含官方品牌图像或它们的截图。公开版使用项目原创通用标识。各网站、游戏名称及权利归原权利人所有；其服务条款、账号及网络限制仍然适用。

本项目两版完整源码与运行档，Swash MIT 上游许可证见 LICENSES/Swash-MIT.txt，非对用户原创完整项目的一揽子 MIT 授权。各第三方依其原许可。运行时 Electron/Chromium 完整许可证见 runtime/LICENSE、runtime/LICENSES.chromium.html。
