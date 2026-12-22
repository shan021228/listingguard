export type SeasonTier = "in_window" | "too_far" | "too_close";

export interface SeasonAssessment {
  festival: string;
  month: number;
  day: number;
  daysUntil: number;
  prepWindowLabel: string;
  tier: SeasonTier;
  summaryText: string;
  detailText: string;
  suggestion: string;
}

const FESTIVALS: Array<{
  festival: string;
  match: string[];
  month: number;
  day: number;
  prepWindowLabel: string;
}> = [
  {
    festival: "万圣节",
    match: ["万圣节", "万圣"],
    month: 10,
    day: 31,
    prepWindowLabel: "8–9 月",
  },
  {
    festival: "圣诞节",
    match: ["圣诞节", "圣诞"],
    month: 12,
    day: 25,
    prepWindowLabel: "9–10 月",
  },
];

export const TOO_FAR_DAYS = 120;
export const TOO_CLOSE_DAYS = 21;

export function daysUntilFestival(month: number, day: number, now = new Date()): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(now.getFullYear(), month - 1, day);
  if (target < today) {
    target.setFullYear(now.getFullYear() + 1);
  }
  return Math.ceil((target.getTime() - today.getTime()) / 86400000);
}

export function evaluateSeasonWindow(
  theme: string,
  reason: string,
  stage?: string,
  now = new Date()
): SeasonAssessment | null {
  const isSeasonFlagged =
    stage === "season_window" || (reason || "").includes("窗口") || /距.*(?:仅|还有)\s*\d+\s*天/.test(reason || "");
  if (!isSeasonFlagged) return null;

  const text = `${theme || ""} ${reason || ""}`;
  const def = FESTIVALS.find((f) => f.match.some((m) => text.includes(m)));
  if (!def) return null;

  const daysUntil = daysUntilFestival(def.month, def.day, now);

  if (daysUntil > TOO_FAR_DAYS) {
    return {
      festival: def.festival,
      month: def.month,
      day: def.day,
      daysUntil,
      prepWindowLabel: def.prepWindowLabel,
      tier: "too_far",
      summaryText: `当前不在${def.festival}备货窗口，已暂缓至 ${def.prepWindowLabel}再评估上架`,
      detailText: `距下一届${def.festival}（${def.month}月${def.day}日）还有 ${daysUntil} 天，当前不在备货窗口，已暂缓至 ${def.prepWindowLabel}再评估上架。`,
      suggestion: `距离${def.festival}尚早，已自动放入「季节待上架池」，待 ${def.prepWindowLabel}进入备货窗口后再启动合规与上架流程。如需反季测试，请主动点击「反季小批量上架」并二次确认。`,
    };
  }

  if (daysUntil < TOO_CLOSE_DAYS) {
    return {
      festival: def.festival,
      month: def.month,
      day: def.day,
      daysUntil,
      prepWindowLabel: def.prepWindowLabel,
      tier: "too_close",
      summaryText: `距${def.festival}临近截止，物流和平台审核恐来不及；请确认是否小批量快速上架`,
      detailText: `距${def.festival}（${def.month}月${def.day}日）仅剩 ${daysUntil} 天，物流和平台审核存在截止风险，需人工决定是否小批量快速上架或延至下季 ${def.prepWindowLabel}评估。`,
      suggestion: `当前临近${def.festival}截止日期，履约与平台审核时间紧张；请人工确认是否小批量快速上架，或顺延至下一备货窗口（${def.prepWindowLabel}）再评估。`,
    };
  }

  return {
    festival: def.festival,
    month: def.month,
    day: def.day,
    daysUntil,
    prepWindowLabel: def.prepWindowLabel,
    tier: "in_window",
    summaryText: `处于${def.festival}备货窗口内（建议启动：${def.prepWindowLabel}），可正常推进`,
    detailText: `距${def.festival}（${def.month}月${def.day}日）还有 ${daysUntil} 天，处于合理备货窗口内，可正常进入合规、类目、SKU、定价与文案流程。`,
    suggestion: `当前处于${def.festival}备货窗口内，建议按标准流程推进。`,
  };
}
