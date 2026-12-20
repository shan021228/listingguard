"""按下一次节日计算上架窗口。"""
from datetime import date
from gates import Result

HOLIDAYS = {"万圣节": (10, 31), "圣诞节": (12, 25)}

def season_check(theme, submit_date):
    if theme not in HOLIDAYS:
        return Result("pass", "season", "非配置节日主题")
    day = date.fromisoformat(str(submit_date)[:10])
    month, number = HOLIDAYS[theme]
    next_holiday = date(day.year, month, number)
    if day > next_holiday:
        next_holiday = date(day.year + 1, month, number)
    days = (next_holiday - day).days
    if days < 14:
        return Result("hold", "season_window", f"距{theme}仅 {days} 天，窗口不足；建议放弃或小批量")
    if days <= 45:
        return Result("pass", "season_window", f"距{theme} {days} 天，请抓紧上架")
    return Result("pass", "season_window", f"距下一次{theme} {days} 天，窗口充足")

