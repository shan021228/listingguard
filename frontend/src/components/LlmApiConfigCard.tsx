import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LlmApiConfig, LlmProviderPresetId } from "../types";

export const LLM_STORAGE_KEY = "listingguard_llm_config_v1";

export const LLM_PRESETS: Array<{
  id: LlmProviderPresetId;
  label: string;
  baseUrl: string;
  textHint: string;
  visionHint: string;
}> = [
  {
    id: "openai",
    label: "OpenAI 兼容接口",
    baseUrl: "https://api.openai.com/v1",
    textHint: "gpt-4o-mini",
    visionHint: "gpt-4o-mini",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    textHint: "DeepSeek-V4-Flash",
    visionHint: "Qwen3.6-35B-A3B",
  },
  {
    id: "qwen",
    label: "通义千问",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    textHint: "qwen-plus",
    visionHint: "qwen-vl-plus",
  },
  {
    id: "zhipu",
    label: "智谱",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    textHint: "glm-4-flash",
    visionHint: "glm-4v-flash",
  },
  {
    id: "moonshot",
    label: "Moonshot",
    baseUrl: "https://api.moonshot.cn/v1",
    textHint: "moonshot-v1-8k",
    visionHint: "moonshot-v1-8k-vision-preview",
  },
  {
    id: "custom",
    label: "自定义",
    baseUrl: "",
    textHint: "DeepSeek-V4-Flash",
    visionHint: "Qwen3.6-35B-A3B",
  },
];

export function maskApiKey(key: string): string {
  const k = key.trim();
  if (!k) return "未填写";
  if (k.length <= 8) return "••••";
  return `${k.slice(0, 3)}••••${k.slice(-4)}`;
}

export function loadRememberedLlmConfig(): LlmApiConfig | null {
  try {
    const raw = window.localStorage.getItem(LLM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LlmApiConfig;
    if (!parsed || !parsed.rememberDevice || !parsed.apiKey) return null;
    return parsed;
  } catch {
    return null;
  }
}

interface ProbeResult {
  ok: boolean;
  ms: number;
  message: string;
}

type FieldErrors = Partial<
  Record<
    "baseUrl" | "apiKey" | "textModel" | "visionModel" | "temperature" | "maxTokens" | "timeoutSec" | "retryCount",
    string
  >
>;

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function classifyFetchError(err: unknown, status?: number, bodyText?: string): string {
  const low = (bodyText || "").toLowerCase();
  if (status === 401 || status === 403) {
    return "密钥无效或权限不足：请检查 API Key 是否正确、是否已过期。";
  }
  if (status === 404 || low.includes("model_not_found") || low.includes("does not exist")) {
    return "模型不存在或无权访问：请核对 Base URL 与模型名称拼写。";
  }
  if (status === 402 || status === 429 || low.includes("insufficient_quota") || low.includes("rate limit")) {
    return "额度不足或请求受限：请检查账户余额或稍后重试。";
  }
  if (status && status >= 500) {
    return `服务商暂时不可用（HTTP ${status}）：请稍后重试或检查网关状态。`;
  }
  if (status) {
    return `请求被拒绝（HTTP ${status}）：请检查接口参数与模型配置。`;
  }
  if (err instanceof Error && err.name === "AbortError") {
    return "网络超时：请检查网络连通性或适当增大超时秒数。";
  }
  if (err instanceof TypeError) {
    return "网络或跨域受阻：服务商可能不允许浏览器直连（CORS），请确认接口地址与跨域策略。";
  }
  return "连接失败：请检查网络、Base URL 与模型名称后重试。";
}

async function probeModel(cfg: {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutSec: number;
  isVision: boolean;
}): Promise<ProbeResult> {
  const start = performance.now();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), Math.max(3, cfg.timeoutSec) * 1000);
  try {
    const endpoint = cfg.baseUrl.replace(/\/+$/, "") + "/chat/completions";
    const userContent = cfg.isVision
      ? [
          { type: "text", text: "Reply OK" },
          { type: "image_url", image_url: { url: TINY_PNG_DATA_URL } },
        ]
      : "Reply OK";
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: cfg.model.trim(),
        max_tokens: 5,
        temperature: 0,
        messages: [{ role: "user", content: userContent }],
      }),
      signal: controller.signal,
    });
    const ms = Math.round(performance.now() - start);
    if (!resp.ok) {
      let safeBody = "";
      try {
        safeBody = (await resp.text()).slice(0, 300);
      } catch {
        // ignore body read errors
      }
      return { ok: false, ms, message: classifyFetchError(null, resp.status, safeBody) };
    }
    return { ok: true, ms, message: `连接成功（HTTP ${resp.status}）` };
  } catch (err) {
    const ms = Math.round(performance.now() - start);
    return { ok: false, ms, message: classifyFetchError(err) };
  } finally {
    window.clearTimeout(timer);
  }
}

function validateUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return "请填写 Base URL";
  let parsed: URL;
  try {
    parsed = new URL(s);
  } catch {
    return "Base URL 格式不合法，请输入完整地址（如 https://api.deepseek.com/v1）";
  }
  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  if (!isHttps && !isLocalHttp) {
    return "安全风险：必须使用 https:// 地址（仅本地 localhost / 127.0.0.1 允许 http://），已阻止保存";
  }
  return null;
}

function makeSignature(draft: {
  baseUrl: string;
  apiKey: string;
  textModel: string;
  visionModel: string;
}): string {
  return `${draft.baseUrl.trim()}|${draft.apiKey.trim().length}|${draft.apiKey.trim().slice(-4)}|${draft.textModel.trim()}|${draft.visionModel.trim()}`;
}

interface Props {
  defaultVisionModel: string;
  defaultTextModel: string;
  activeConfig: LlmApiConfig | null;
  onSaveActive: (cfg: LlmApiConfig) => void;
  onResetDefault: () => void;
  onClearKey: () => void;
  onNotify?: () => void;
}

export function LlmApiConfigCard({
  defaultVisionModel,
  defaultTextModel,
  activeConfig,
  onSaveActive,
  onResetDefault,
  onClearKey,
  onNotify,
}: Props) {
  const [modalOpen, setModalOpen] = useState(false);

  const [provider, setProvider] = useState<LlmProviderPresetId>(activeConfig?.provider ?? "deepseek");
  const [baseUrl, setBaseUrl] = useState(activeConfig?.baseUrl ?? "https://api.deepseek.com/v1");
  const [apiKey, setApiKey] = useState(activeConfig?.apiKey ?? "");
  const [showKey, setShowKey] = useState(false);
  const [textModel, setTextModel] = useState(activeConfig?.textModel ?? "");
  const [visionModel, setVisionModel] = useState(activeConfig?.visionModel ?? "");
  const [embeddingModel, setEmbeddingModel] = useState(activeConfig?.embeddingModel ?? "");
  const [temperature, setTemperature] = useState(String(activeConfig?.temperature ?? 0.2));
  const [maxTokens, setMaxTokens] = useState(String(activeConfig?.maxTokens ?? 2048));
  const [timeoutSec, setTimeoutSec] = useState(String(activeConfig?.timeoutSec ?? 30));
  const [retryCount, setRetryCount] = useState(String(activeConfig?.retryCount ?? 2));
  const [rememberDevice, setRememberDevice] = useState(Boolean(activeConfig?.rememberDevice));
  const [advOpen, setAdvOpen] = useState(false);

  const [errors, setErrors] = useState<FieldErrors>({});
  const [testing, setTesting] = useState(false);
  const [textProbe, setTextProbe] = useState<ProbeResult | null>(null);
  const [visionProbe, setVisionProbe] = useState<ProbeResult | null>(null);
  const [testedSig, setTestedSig] = useState<string>("");
  const [toast, setToast] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState<"reset" | "clearKey" | null>(null);

  const fieldRefs = useRef<Partial<Record<keyof FieldErrors, HTMLInputElement | null>>>({});

  // Lock background scroll and listen for Esc while dialog is open
  useEffect(() => {
    if (!modalOpen && !confirmMode) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (confirmMode) setConfirmMode(null);
        else setModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [modalOpen, confirmMode]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const currentSig = makeSignature({ baseUrl, apiKey, textModel, visionModel });
  const testPassedForCurrent = Boolean(
    textProbe?.ok && visionProbe?.ok && testedSig === currentSig
  );

  const handlePresetChange = (next: LlmProviderPresetId) => {
    setProvider(next);
    const preset = LLM_PRESETS.find((p) => p.id === next);
    if (preset && preset.baseUrl) {
      setBaseUrl(preset.baseUrl);
    }
    setErrors((prev) => ({ ...prev, baseUrl: undefined }));
  };

  const validateAll = (): { ok: boolean; errs: FieldErrors } => {
    const errs: FieldErrors = {};
    const urlErr = validateUrl(baseUrl);
    if (urlErr) errs.baseUrl = urlErr;
    if (!apiKey.trim()) errs.apiKey = "请填写 API Key";
    if (!textModel.trim()) errs.textModel = "请填写文本模型名称";
    if (!visionModel.trim()) errs.visionModel = "请填写视觉模型名称";

    const tempNum = Number(temperature);
    if (temperature.trim() === "" || Number.isNaN(tempNum) || tempNum < 0 || tempNum > 2) {
      errs.temperature = "温度须为 0–2 之间的数字";
    }
    const maxTokNum = Number(maxTokens);
    if (!Number.isInteger(maxTokNum) || maxTokNum < 1 || maxTokNum > 128000) {
      errs.maxTokens = "最大输出 Token 须为 1–128000 的正整数";
    }
    const toNum = Number(timeoutSec);
    if (!Number.isInteger(toNum) || toNum < 3 || toNum > 300) {
      errs.timeoutSec = "超时须为 3–300 秒的正整数";
    }
    const retryNum = Number(retryCount);
    if (!Number.isInteger(retryNum) || retryNum < 0 || retryNum > 5) {
      errs.retryCount = "重试次数须为 0–5 的整数";
    }

    setErrors(errs);
    const firstKey = Object.keys(errs)[0] as keyof FieldErrors | undefined;
    if (firstKey) {
      if (["temperature", "maxTokens", "timeoutSec", "retryCount"].includes(firstKey)) {
        setAdvOpen(true);
      }
      requestAnimationFrame(() => {
        const el = fieldRefs.current[firstKey];
        if (el) {
          el.focus();
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    }
    return { ok: !firstKey, errs };
  };

  const handleTestConnection = async () => {
    const { ok } = validateAll();
    if (!ok) {
      setToast("请先修正高亮字段后再测试连接");
      return;
    }
    setTesting(true);
    setTextProbe(null);
    setVisionProbe(null);
    const timeoutVal = Number(timeoutSec);
    const [tRes, vRes] = await Promise.all([
      probeModel({ baseUrl, apiKey, model: textModel, timeoutSec: timeoutVal, isVision: false }),
      probeModel({ baseUrl, apiKey, model: visionModel, timeoutSec: timeoutVal, isVision: true }),
    ]);
    setTextProbe(tRes);
    setVisionProbe(vRes);
    if (tRes.ok && vRes.ok) {
      setTestedSig(currentSig);
      setToast("文本与视觉模型连接测试均通过，可保存并启用");
    } else {
      setTestedSig("");
      setToast("连接测试未全部通过，暂不可保存启用");
    }
    setTesting(false);
  };

  const handleSaveEnable = () => {
    const { ok } = validateAll();
    if (!ok) return;
    if (!testPassedForCurrent) {
      setToast("请先点击「测试连接」，文本与视觉模型均通过后才能保存启用");
      return;
    }
    const nextCfg: LlmApiConfig = {
      provider,
      baseUrl: baseUrl.trim(),
      apiKey: apiKey.trim(),
      textModel: textModel.trim(),
      visionModel: visionModel.trim(),
      embeddingModel: embeddingModel.trim(),
      temperature: Number(temperature),
      maxTokens: Number(maxTokens),
      timeoutSec: Number(timeoutSec),
      retryCount: Number(retryCount),
      rememberDevice,
      savedAt: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
    };
    if (rememberDevice) {
      try {
        window.localStorage.setItem(LLM_STORAGE_KEY, JSON.stringify(nextCfg));
      } catch {
        // ignore storage quota errors
      }
    } else {
      try {
        window.localStorage.removeItem(LLM_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    setShowKey(false);
    onSaveActive(nextCfg);
    onNotify?.();
    setModalOpen(false);
  };

  const handlePasteKey = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) {
        setApiKey(txt.trim());
        setErrors((p) => ({ ...p, apiKey: undefined }));
        setToast("已从剪贴板粘贴 API Key");
      }
    } catch {
      setToast("浏览器未授权读取剪贴板，请直接在输入框内按 Ctrl+V 粘贴");
    }
  };

  const executeResetDefault = () => {
    try {
      window.localStorage.removeItem(LLM_STORAGE_KEY);
    } catch {
      // ignore
    }
    setProvider("deepseek");
    setBaseUrl("https://api.deepseek.com/v1");
    setApiKey("");
    setShowKey(false);
    setTextModel("");
    setVisionModel("");
    setEmbeddingModel("");
    setTemperature("0.2");
    setMaxTokens("2048");
    setTimeoutSec("30");
    setRetryCount("2");
    setRememberDevice(false);
    setErrors({});
    setTextProbe(null);
    setVisionProbe(null);
    setTestedSig("");
    setConfirmMode(null);
    onResetDefault();
    onNotify?.();
    setToast("已恢复默认演示模型状态");
  };

  const executeClearKey = () => {
    try {
      window.localStorage.removeItem(LLM_STORAGE_KEY);
    } catch {
      // ignore
    }
    setApiKey("");
    setShowKey(false);
    setRememberDevice(false);
    setTextProbe(null);
    setVisionProbe(null);
    setTestedSig("");
    setConfirmMode(null);
    onClearKey();
    onNotify?.();
    setToast("已清除 API Key 并停用用户配置");
  };

  const activeProviderLabel = activeConfig
    ? LLM_PRESETS.find((p) => p.id === activeConfig.provider)?.label ?? "自定义"
    : "DeepSeek";
  const currentPreset = LLM_PRESETS.find((p) => p.id === provider);
  const displayTextModel = activeConfig?.textModel || defaultTextModel;
  const displayVisionModel = activeConfig?.visionModel || defaultVisionModel;

  return (
    <>
      {/* 规则网格中的等高摘要卡（整卡可点击，键盘 Enter 打开） */}
      <button
        type="button"
        className="glass set-grid-card set-api-card"
        onClick={() => setModalOpen(true)}
        aria-label="打开大模型 API 配置弹窗"
      >
        <div className="set-card-head">
          <h2>大模型 API 配置</h2>
          <span className={`badge ${activeConfig ? "g" : "n"}`}>
            {activeConfig ? "已启用自定义" : "未自定义"}
          </span>
        </div>

        <div className="set-api-icon" aria-hidden="true">AI</div>

        <div className="set-api-status">
          {activeConfig ? "自定义已连接" : "演示默认"}
        </div>

        <div className="set-api-meta">
          <div>服务商：{activeProviderLabel}</div>
          <div>文本模型：{displayTextModel}</div>
          <div>视觉模型：{displayVisionModel}</div>
          {activeConfig?.apiKey && (
            <div>API Key：{maskApiKey(activeConfig.apiKey)}</div>
          )}
        </div>

        <div className="set-api-open">
          <span>点击配置</span>
          <span aria-hidden="true" style={{ fontSize: 18 }}>›</span>
        </div>
      </button>

      {/* 居中配置弹窗（Portal 到 body，Esc 关闭，背景不可滚动） */}
      {modalOpen &&
        createPortal(
          <div
            className="drawer-scrim"
            style={{ zIndex: 140 }}
            onClick={() => setModalOpen(false)}
            role="presentation"
          >
            <div
              className="llm-dialog"
              role="dialog"
              aria-modal="true"
              aria-label="大模型 API 配置"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="llm-dialog-head">
                <div>
                  <h2 style={{ margin: 0, fontSize: 20 }}>大模型 API 配置</h2>
                  <div className="ssub" style={{ marginTop: 4 }}>
                    {activeConfig
                      ? `已启用自定义 · ${activeProviderLabel} · ${maskApiKey(activeConfig.apiKey)}`
                      : "演示默认 · 未自定义"}
                  </div>
                </div>
                <button
                  type="button"
                  className="llm-close-btn"
                  aria-label="关闭弹窗"
                  onClick={() => setModalOpen(false)}
                >
                  ×
                </button>
              </div>

              <div className="llm-dialog-body">
                {/* 服务商预设 */}
                <div className="field-wrap">
                  <label className="field-lbl" htmlFor="llm-provider">服务商预设</label>
                  <select
                    id="llm-provider"
                    className="set-select"
                    style={{ width: "100%", padding: "10px 12px" }}
                    value={provider}
                    onChange={(e) => handlePresetChange(e.target.value as LlmProviderPresetId)}
                  >
                    {LLM_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                </div>

                {/* Base URL */}
                <div className="field-wrap">
                  <label className="field-lbl" htmlFor="llm-base-url">Base URL<i>*</i></label>
                  <input
                    id="llm-base-url"
                    ref={(el) => { fieldRefs.current.baseUrl = el; }}
                    className={`text-input rect-input${errors.baseUrl ? " invalid" : ""}`}
                    type="url"
                    value={baseUrl}
                    onChange={(e) => {
                      setBaseUrl(e.target.value);
                      setErrors((p) => ({ ...p, baseUrl: undefined }));
                    }}
                    placeholder="https://api.deepseek.com/v1"
                  />
                  {errors.baseUrl && <span className="field-err">{errors.baseUrl}</span>}
                </div>

                {/* API Key */}
                <div className="field-wrap">
                  <div className="pill-row" style={{ justifyContent: "space-between" }}>
                    <label className="field-lbl" htmlFor="llm-api-key">API Key<i>*</i></label>
                    {activeConfig?.apiKey && (
                      <span style={{ fontSize: 11.5, color: "var(--green)", fontWeight: 700 }}>
                        已保存：{maskApiKey(activeConfig.apiKey)}
                      </span>
                    )}
                  </div>
                  <div className="llm-key-row">
                    <input
                      id="llm-api-key"
                      ref={(el) => { fieldRefs.current.apiKey = el; }}
                      className={`text-input rect-input${errors.apiKey ? " invalid" : ""}`}
                      type={showKey ? "text" : "password"}
                      autoComplete="off"
                      spellCheck={false}
                      value={apiKey}
                      onChange={(e) => {
                        setApiKey(e.target.value);
                        setErrors((p) => ({ ...p, apiKey: undefined }));
                      }}
                      placeholder="sk-..."
                    />
                    <button type="button" className="btn ghost llm-key-btn" onClick={() => setShowKey((v) => !v)}>
                      {showKey ? "隐藏" : "显示"}
                    </button>
                    <button type="button" className="btn ghost llm-key-btn" onClick={handlePasteKey}>
                      粘贴
                    </button>
                    <button
                      type="button"
                      className="btn ghost llm-key-btn"
                      onClick={() => {
                        setApiKey("");
                        setErrors((p) => ({ ...p, apiKey: undefined }));
                      }}
                    >
                      清空
                    </button>
                  </div>
                  {errors.apiKey && <span className="field-err">{errors.apiKey}</span>}
                </div>

                {/* Text & Vision models */}
                <div className="llm-two-col">
                  <div className="field-wrap">
                    <label className="field-lbl" htmlFor="llm-text-model">文本模型<i>*</i></label>
                    <input
                      id="llm-text-model"
                      ref={(el) => { fieldRefs.current.textModel = el; }}
                      className={`text-input rect-input${errors.textModel ? " invalid" : ""}`}
                      type="text"
                      value={textModel}
                      onChange={(e) => {
                        setTextModel(e.target.value);
                        setErrors((p) => ({ ...p, textModel: undefined }));
                      }}
                      placeholder={currentPreset?.textHint || "DeepSeek-V4-Flash"}
                    />
                    {errors.textModel && <span className="field-err">{errors.textModel}</span>}
                  </div>
                  <div className="field-wrap">
                    <label className="field-lbl" htmlFor="llm-vision-model">视觉模型<i>*</i></label>
                    <input
                      id="llm-vision-model"
                      ref={(el) => { fieldRefs.current.visionModel = el; }}
                      className={`text-input rect-input${errors.visionModel ? " invalid" : ""}`}
                      type="text"
                      value={visionModel}
                      onChange={(e) => {
                        setVisionModel(e.target.value);
                        setErrors((p) => ({ ...p, visionModel: undefined }));
                      }}
                      placeholder={currentPreset?.visionHint || "Qwen3.6-35B-A3B"}
                    />
                    {errors.visionModel && <span className="field-err">{errors.visionModel}</span>}
                  </div>
                </div>

                {/* Embedding model */}
                <div className="field-wrap">
                  <label className="field-lbl" htmlFor="llm-embed-model">Embedding 模型（选填）</label>
                  <input
                    id="llm-embed-model"
                    className="text-input rect-input"
                    type="text"
                    value={embeddingModel}
                    onChange={(e) => setEmbeddingModel(e.target.value)}
                    placeholder="留空则沿用本地 bge 或系统默认"
                  />
                  <span style={{ fontSize: 11.5, color: "var(--faint)", fontWeight: 700 }}>
                    当前来源：{embeddingModel.trim() ? `自定义（${embeddingModel.trim()}）` : "本地 bge / 系统默认"}
                  </span>
                </div>

                {/* Advanced params */}
                <div>
                  <button
                    type="button"
                    className="pick-chip"
                    onClick={() => setAdvOpen((v) => !v)}
                  >
                    高级参数 {advOpen ? "▴" : "▾"}
                  </button>
                  {advOpen && (
                    <div className="llm-two-col" style={{ marginTop: 10 }}>
                      <div className="field-wrap">
                        <label className="field-lbl" htmlFor="llm-temp">温度（0–2）</label>
                        <input
                          id="llm-temp"
                          ref={(el) => { fieldRefs.current.temperature = el; }}
                          className={`text-input rect-input${errors.temperature ? " invalid" : ""}`}
                          type="number"
                          step="0.1"
                          min={0}
                          max={2}
                          value={temperature}
                          onChange={(e) => { setTemperature(e.target.value); setErrors((p) => ({ ...p, temperature: undefined })); }}
                        />
                        {errors.temperature && <span className="field-err">{errors.temperature}</span>}
                      </div>
                      <div className="field-wrap">
                        <label className="field-lbl" htmlFor="llm-max-tokens">最大输出 Token</label>
                        <input
                          id="llm-max-tokens"
                          ref={(el) => { fieldRefs.current.maxTokens = el; }}
                          className={`text-input rect-input${errors.maxTokens ? " invalid" : ""}`}
                          type="number"
                          step="1"
                          min={1}
                          max={128000}
                          value={maxTokens}
                          onChange={(e) => { setMaxTokens(e.target.value); setErrors((p) => ({ ...p, maxTokens: undefined })); }}
                        />
                        {errors.maxTokens && <span className="field-err">{errors.maxTokens}</span>}
                      </div>
                      <div className="field-wrap">
                        <label className="field-lbl" htmlFor="llm-timeout">请求超时（秒）</label>
                        <input
                          id="llm-timeout"
                          ref={(el) => { fieldRefs.current.timeoutSec = el; }}
                          className={`text-input rect-input${errors.timeoutSec ? " invalid" : ""}`}
                          type="number"
                          step="1"
                          min={3}
                          max={300}
                          value={timeoutSec}
                          onChange={(e) => { setTimeoutSec(e.target.value); setErrors((p) => ({ ...p, timeoutSec: undefined })); }}
                        />
                        {errors.timeoutSec && <span className="field-err">{errors.timeoutSec}</span>}
                      </div>
                      <div className="field-wrap">
                        <label className="field-lbl" htmlFor="llm-retry">失败重试次数</label>
                        <input
                          id="llm-retry"
                          ref={(el) => { fieldRefs.current.retryCount = el; }}
                          className={`text-input rect-input${errors.retryCount ? " invalid" : ""}`}
                          type="number"
                          step="1"
                          min={0}
                          max={5}
                          value={retryCount}
                          onChange={(e) => { setRetryCount(e.target.value); setErrors((p) => ({ ...p, retryCount: undefined })); }}
                        />
                        {errors.retryCount && <span className="field-err">{errors.retryCount}</span>}
                      </div>
                    </div>
                  )}
                </div>

                {/* Remember device */}
                <label className="llm-remember">
                  <input
                    type="checkbox"
                    checked={rememberDevice}
                    onChange={(e) => setRememberDevice(e.target.checked)}
                  />
                  <span>
                    <b>记住此设备</b>（默认关闭，刷新页面自动清除 API Key；开启后密钥将保存在本机浏览器，请勿在公共电脑使用）
                  </span>
                </label>

                {/* Probe results */}
                {(testing || textProbe || visionProbe) && (
                  <div className="llm-probe-box">
                    <div className="llm-probe-row">
                      <b>文本模型（{textModel || "未填"}）</b>
                      {testing && !textProbe ? (
                        <span className="badge b">测试中…</span>
                      ) : textProbe ? (
                        <span className={`badge ${textProbe.ok ? "g" : "r"}`}>
                          {textProbe.ok ? `成功 · ${textProbe.ms}ms` : `失败 · ${textProbe.ms}ms`}
                        </span>
                      ) : null}
                      {textProbe && <div className="llm-probe-msg">{textProbe.message}</div>}
                    </div>
                    <div className="llm-probe-row">
                      <b>视觉模型（{visionModel || "未填"}）</b>
                      {testing && !visionProbe ? (
                        <span className="badge b">测试中…</span>
                      ) : visionProbe ? (
                        <span className={`badge ${visionProbe.ok ? "g" : "r"}`}>
                          {visionProbe.ok ? `成功 · ${visionProbe.ms}ms` : `失败 · ${visionProbe.ms}ms`}
                        </span>
                      ) : null}
                      {visionProbe && <div className="llm-probe-msg">{visionProbe.message}</div>}
                    </div>
                  </div>
                )}

                {toast && <div className="alert-box muted" role="status">{toast}</div>}
              </div>

              <div className="llm-dialog-actions">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setConfirmMode("clearKey")}
                  disabled={!apiKey && !activeConfig}
                >
                  清除 API Key
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setConfirmMode("reset")}
                >
                  恢复默认
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={testing}
                  onClick={handleTestConnection}
                >
                  {testing ? "测试中…" : "测试连接"}
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={!testPassedForCurrent || testing}
                  onClick={handleSaveEnable}
                  title={!testPassedForCurrent ? "请先测试连接并确保文本与视觉模型均通过" : undefined}
                >
                  保存并启用
                </button>
              </div>
              <div style={{ fontSize: 11.5, color: "var(--faint)", lineHeight: 1.45, marginTop: 10 }}>
                安全说明：浏览器直连你填写的服务商，API Key 不会写入代码仓库、日志、错误提示或 URL。变更仅对新的上新任务生效，运行中的任务不中途切换模型。
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Confirm modal */}
      {confirmMode &&
        createPortal(
          <div className="drawer-scrim" style={{ zIndex: 160 }} onClick={() => setConfirmMode(null)}>
            <div
              className="modal"
              style={{ width: "min(440px, 92vw)" }}
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>
                {confirmMode === "reset" ? "确认恢复默认配置" : "确认清除 API Key"}
              </h2>
              <p style={{ margin: 0, color: "var(--sub)", lineHeight: 1.6, fontSize: 13.5 }}>
                {confirmMode === "reset"
                  ? "将清除当前用户填写的大模型配置与本地缓存，并恢复演示默认模型状态。"
                  : "将仅清除已填写/保存的 API Key 并停用自定义配置，Base URL、模型名与高级参数将保留。"}
              </p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
                <button type="button" className="btn ghost" onClick={() => setConfirmMode(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={confirmMode === "reset" ? executeResetDefault : executeClearKey}
                >
                  {confirmMode === "reset" ? "确认恢复默认" : "确认清除密钥"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
