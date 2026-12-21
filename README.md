# ListingGuard 上新智审

SHEIN 主题背景布新品上架 Agent 的演示项目：导入商品 → 确定性闸门 → 视觉合规 → 文案与 SKU → 商品包。Streamlit 工作台包含工作台、商品库、上架任务、审批中心、合规中心、店铺管理、Agent 监控、数据评测、历史记录、设置共 10 页。

## 公开只读演示

仓库随附 `output/results.json`、`output/eval_report.md`、`output/products.db`、18 份已导出商品包、`demo_images/` 中的 50 张低分辨率缩略图和 `knowledge/*.md`。这是 **2026-12-20 实测快照**：50/50 处置正确，放行 18、拦截 24、挂起 8；A 组高风险召回率 18/18 = 100%，低风险误杀率 0/16 = 0%。图片仅作合规评测演示，涉及 IP 的图在界面中标注“拦截案例”；原始高分辨率图片不进入公开仓库。演示版只读，不调用模型、不下载 embedding、不写数据库。

本地预览（PowerShell）：

```powershell
$env:DEMO_READONLY = "1"
py -m streamlit run app.py
```

部署到 Streamlit Community Cloud 时，仓库入口选 `app.py`，在 **Advanced settings → Secrets** 填入 `DEMO_READONLY = "1"`，无需提供任何 LLM API key；建议选择与本地相同的 Python 3.13。`DEMO_READONLY` 是公开模式开关，不是密钥。`.streamlit/config.toml` 提供浅色主题、深色侧栏和本地端口；Cloud 可以覆盖端口。公开版隐藏评测重跑与审批提交，所有页面只读取打包快照。部署操作由仓库所有者完成。

部署时可先选 `xxx.streamlit.app` 子域名；Community Cloud 不提供自有域名绑定。若需自有域名入口，在域名注册商或 Cloudflare 配置 URL 重定向到该子域名，应用代码无需改动。不要把 `.streamlit/secrets.toml` 提交到仓库。应用连续 12 小时无访问可能休眠，面试官首次打开时请稍等并按页面提示唤醒；投递或面试前可自行访问检查。公开版的 `requirements.txt` 仅安装界面依赖，启动时不导入 LangGraph、Chroma 或 embedding 模型。

当前公开演示从仓库 `main` 分支的 `app.py` 部署。推送前检查暂存文件：不得包含 `.env`、`.streamlit/secrets.toml` 或 `评测集/images/` 原图；公开图片只使用 `demo_images/` 缩略图。

## 启动

在项目目录运行：

```powershell
py -m pip install -r requirements-full.txt
py importer.py
py -m streamlit run app.py
```

评测与测试：

```powershell
py evaluate.py
py -m pytest -q
```

首次启用 RAG 需联网下载 BGE 模型；单独运行 `py rag.py --build`，索引保存在 `chroma_db/`。三条检索自检可用 `py test_rag_queries.py`。单元测试均使用假模型或假检索，不需联网。
只预览公开演示时，仅需安装 `requirements.txt`；本地运行评测还需另行保留未公开的 `评测集/images/` 原图。可用 `py prepare_demo_images.py` 从本地原图重新生成缩略图。

### 本地 API 配置

打开项目根目录的 `.env`，在等号右侧填写 `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_VISION_MODEL`、`LLM_TEXT_MODEL`。例如 `LLM_BASE_URL=http://你的地址/v1`；密钥只填在本机 `.env`，不要发到聊天或提交仓库。`.env` 已被 `.gitignore` 排除，`.env.example` 是不含密钥的模板。程序启动时读取一次 `.env`，已有的非空系统环境变量优先；修改 `.env` 后重新启动 Streamlit。四项仍有缺失时评测会直接退出，保留旧结果。

四期选品候选池字段为 `主题,成本,店铺,款式,定价品类`；示例在 `data/candidate_pool_example.csv`。趋势热度和竞品价格带来自 `data/*placeholder.json`，均为**占位数据，非真实市场结论**。各项先归一到 0–100：热度按输入的 0–1 乘 100；季节分按距下一节日天数连续计算，14 天内降权；价格竞争力按成本在占位价带中的位置线性计算并截断到 0–100。总分为热度 40% + 季节 35% + 价格 25%，同分优先低成本。

`orchestrator.run_batch(concurrency=4)` 使用 LangGraph 节点编排；每批有独立 `run_id`/`run_type`，节点输出与耗时存于 SQLite，按同一 `run_id` 续跑时跳过已完成节点。`py orchestrator.py --concurrency 4` 运行正式批次；如需恢复指定批次，追加 `--run-id <原批次ID>`。真实模型限流时建议并发设为 1 或 2。缺四个 LLM 环境变量时主控与评测均在启动前退出，旧评测结果保留。离线并发验收见 `test_orchestrator.py`，mock 记录在监控页明确标注。

多店分配：已导出商品可执行 `py store_agent.py --assign-exported`，把最近评测已导出的款分到店1–店6；数量由 `results.json` 动态决定，命令重复运行只返回已有记录。差异化价格以商品包中的占位活动价为基准，逐店校验下限；店铺定位和竞品价带均为**占位**。

## 环境变量

| 变量 | 用途 |
| --- | --- |
| `LLM_BASE_URL` | OpenAI 兼容接口根地址，通常以 `/v1` 结尾 |
| `LLM_API_KEY` | 接口密钥，仅从环境变量读取 |
| `LLM_VISION_MODEL` | 支持图片输入的模型名 |
| `LLM_TEXT_MODEL` | 文案模型名 |
| `EMBEDDING_MODEL` | 本地 embedding 模型；默认 `BAAI/bge-small-zh-v1.5` |
| `RAG_ENABLED` | 是否检索知识库；默认开启，设为 `false` 关闭 |
| `DEMO_READONLY` | `1` 时启用公开只读演示；本地不设则保留原有可写功能 |

不要把 API Key 写入仓库、截图或报告。也可在运行程序的 PowerShell 窗口设置环境变量，例如 `$env:LLM_API_KEY = "…"`；该方式优先于 `.env`。

## 目录

- `schema.sql`、`gates.py`：SQLite 数据层与确定性闸门
- `importer.py`、`pipeline.py`、`evaluate.py`：导入、单款处理、批量评测
- `compliance.py`、`copywriter.py`：视觉预检和文案
- `season.py`、`injection.py`、`pricing.py`、`authorization.py`：扩展规则
- `knowledge/*.md`、`rag.py`：版本化知识源与本地 Chroma 检索
- `app.py`、`demo_mode.py`：10 页工作台和公开只读数据库边界
- `category_agent.py`、`sku_agent.py`、`selection_agent.py`：类目、SKU、占位趋势选品
- `graph_pipeline.py`、`orchestrator.py`：LangGraph 主控与批量并发续跑
- `store_agent.py`：明确分配多店时的差异化与逐店闸门
- `evaluation_guard.py`：配置前置检查、历史备份和原子结果发布
- `eval_fixtures.json`：CSV 缺少的评测输入，仅包含输入字段
- `评测集/`：冻结的原始 25 款、扩充 25 款、合并 50 款标注；本地原图目录 `评测集/images/` 被 Git 排除
- `demo_images/`：公开版的 50 张合规评测演示缩略图
- `requirements.txt`、`requirements-full.txt`：分别用于云端只读界面和本地完整流水线
- `output/results.json`、`output/eval_report.md`、`output/products.db`、`output/packages/*.json`：仓库内的只读实测快照
- `.streamlit/config.toml`：浅色主题、深色侧栏与本地端口

## 评测口径

A 组 34 款图片合规：高风险召回率 = 18 款预期高风险中被 block 的比例；低风险误杀率 = 16 款预期低风险中被 block 的比例。hold 不算成功拦截。B 组 6 款验证确定性闸门；E18/E45 的 15 元活动价由 `eval_fixtures.json` 提供，经编排中的正式价格下限闸门处理。C 组 10 款验证季节、定价、授权与注入处置，不并入 A 组分母。报告另列总处置正确数/50；不一致款进入 Badcase 列表，冻结标注不随运行修改。

商品包中的活动价是成本乘安全边际的占位价，不能直接上架。授权字段全符也须人工核验真实性。
