# GitHub 原始目录版首启验证

- 来源：已正式验收 17U8 的公开安全版；开发版正常登离、真实退岸 49/49、双语 101/102 等证据和运行内容不变。公开安全便携包曾经从独立解包真实启动并保存、重启读回 F6 和偏好语言。具体功能边界见 RELEASE_NOTES.md。
- GitHub 普通仓库单文件限制：仅 runtime/electron.exe（250,922,496 B）不直接提交，不使用 Git LFS 或另行发布 ZIP。其余 72 个 runtime 文件、完整预编译 dist、raw public、源码、依赖与许可均直接保留。
- 首启实际在独立 Git 工作副本运行 start.cmd --check-runtime；从 Electron 官方固定 v45.8.2 Windows x64 下载 158,598,101 B ZIP，按官方 SHA256 995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3 校验，精确提取并核验 electron.exe 的 SHA256 6c5e608d5ad6aabc47d95d1ff1769187f511c8d25a3c825ea8c06f47a2063391，73 个运行文件通过，内置 Node 输出 v24.24.0。
- 第二次启动键检查使用仅 Windows 系统目录的 PATH，Node 与 Blender 均无法从系统 PATH 找到；不再下载，直接实际校验本地 runtime 并输出 v24.24.0。Windows 用户/机器执行策略保持原样，启动器仅在自己的 PowerShell 子进程使用 RemoteSigned 策略。
- 本次仓库引导验证不重复启动 WebGPU 游戏窗口；公开安全版正式运行及完整源码 TSC/Vite 构建已验证，详见 README/BUILD-RECEIPT。
- GitHub 普通源码下载不包含 exe；启动器首次需访问官方固定URL。仓库的 FILES-SHA256.json 是发布前的实际直接Git文件列表，原完整便携包参考清单在 original-public-archive-files-sha256.json。
