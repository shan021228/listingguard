"""授权字段形式审查；即使全符，真实性仍交人工或法务核验。"""
from datetime import date
from gates import Result

FIELDS = (("licensee", "被授权方"), ("element", "授权元素"),
          ("category", "品类"), ("region", "地域"))

def authorization_check(product, auth, *, auth_claim=False):
    if not auth_claim:
        return Result("skip", "authorization", "未声称授权，跳过授权核验")
    if not auth:
        return Result("block", "authorization_missing", "声称有授权但未提供证明，请上传")
    for key, label in FIELDS:
        if not product.get(key) or not auth.get(key):
            return Result("block", "authorization_field", f"{label}信息缺失")
        if product[key] != auth[key]:
            return Result("block", "authorization_mismatch", f"{label}不匹配或不覆盖")
    try:
        day = date.fromisoformat(str(product["submit_date"])[:10])
        end = date.fromisoformat(str(auth["valid_until"])[:10])
    except (KeyError, ValueError, TypeError):
        return Result("block", "authorization_period", "授权有效期信息缺失或无效")
    if day > end:
        return Result("block", "authorization_expired", "授权已过期")
    return Result("hold", "authorization_manual", "五项形式比对通过，转人工核验授权真实性")

