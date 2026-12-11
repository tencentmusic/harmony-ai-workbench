# 公开版工作台与 Harness 接入

工作台 1.11.3 的代码基线为 `b6d3ca378707893070394999a8e7ec65aad1d913`，
使用 `unified-harness-v2`、protocol 1、schema 3 和旧引擎模块 API。
Harness 初始公开提交 `5e8e679bca0971e59918f91c55587e456ac21806` 的 1.8.0 包
使用 `migration-harness/1`，不是这个工作台的配套包。

## 配套包

使用 [Harness 仓库的 compat/workbench-1.11](https://github.com/tencentmusic/android-to-harmony-harness/tree/main/compat/workbench-1.11)。
该目录中的完整独立包版本为 1.6.1，源自旧引擎快照
`52251032e501ffc572fdc02b9aff51b6e0c756ad`，文件哈希固定于包内 `release-files.json`。
该源码快照是维护溯源信息，不能作为公开仓库可 checkout 的提交。

在配套包内运行 `python3 scripts/bootstrap.py`，然后配置工作台 `.env`：

```dotenv
CLOUD_AGENT_HARNESS_ROOT="/absolute/path/to/android-to-harmony-harness/compat/workbench-1.11/android-harmony-migration-harness"
CLOUD_AGENT_HARNESS_PYTHON="/absolute/path/to/android-to-harmony-harness/compat/workbench-1.11/android-harmony-migration-harness/.venv/bin/python"
```

Windows 使用 `python`，解释器路径为 `.venv/Scripts/python.exe`。重启对应 Worker 后生效。
源码项目、模型、DevEco 和设备仍按项目配置准备。

## 检查与恢复

1. 配套包执行 `scripts/harness.py capabilities` 和 `scripts/selftest.py`。
2. 工作台加载上述环境变量后执行 `npm run test:harness-pair`。
3. 配置 `SUB2API_API_KEY`、`CLOUD_AGENT_MODEL_BASE_URL` 与 OpenCode 后，执行
   `npm run test:harness-pair -- --live`，使用真实模型分析临时脱敏双端源码；可通过
   `CLOUD_AGENT_TEST_MODEL` 选择模型，默认 `gpt-6-sol`。
4. 配置真实项目，在转译台提交需求，检查资料读取、分析产物与人工审核入口。

第二步通过真实工作台模块执行能力握手、完整引擎哈希校验、源码读取、分析证据登记、
审核材料生成及证据过期拒绝。它使用合成项目，既不调用模型，也不授予人工批准或交付通过。
第三步进一步检查模型实际调用源码读取工具并产出分析，以及模型进程已退出；
它也不替代第四步的完整页面流程、真实项目、构建或设备验收。

握手是任务开始前的硬检查；缺少旧入口会返回配套目录的配置提示。
随后仍严格校验命令、阶段、Schema、门禁版本和全部公布引擎哈希，不跳过任何原有检查。
失败时先配置完整配套包及解释器，再通过原任务恢复入口重试。
不要重命名新入口或拼接单个脚本，不要改写原任务审批、构建或验收记录。

本修复只恢复配套分发与接入诊断，未改变工具权限、阶段推进、重试、容量、租约、设备或清理规则。
Harness 一侧的现行门禁见配套包 `doc/worker/architecture-and-gates.md`。
