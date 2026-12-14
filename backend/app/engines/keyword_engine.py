import re
from typing import Any

GROWTH_RE = re.compile(r"(?:同比增长|预增|增长|增加)[^\d]{0,8}(\d+(?:\.\d+)?)%")
DROP_RE = re.compile(r"(?:同比下降|预减|减少|下滑)[^\d]{0,8}(\d+(?:\.\d+)?)%")


def score_text_with_rules(text: str, rules: list[dict[str, Any]]) -> dict[str, Any]:
    """Pure local, zero-API keyword + negation + numeric-boost announcement scorer."""
    if not text:
        return {
            "score": 0,
            "sentiment": "neutral",
            "is_mine_alert": False,
            "matched_keywords": [],
        }

    neg_words = [
        r["keyword"]
        for r in rules
        if r.get("enabled", 1) and r.get("category") == "否定反转"
    ]

    total = 0
    is_mine = False
    matched: list[str] = []

    for r in rules:
        if not r.get("enabled", 1):
            continue
        cat = r.get("category", "")
        if cat == "否定反转":
            continue
        kw = r.get("keyword", "")
        if not kw:
            continue
        idx = text.find(kw)
        if idx < 0:
            continue

        weight = int(r.get("weight", 0))
        ctx_start = max(0, idx - 12)
        ctx_end = min(len(text), idx + len(kw) + 12)
        ctx = text[ctx_start:ctx_end]

        neg_hit = next((nw for nw in neg_words if nw and nw in ctx), None)
        if neg_hit and weight > 0:
            rev = -max(8, int(round(weight * 0.75)))
            total += rev
            matched.append(f"否定词[{neg_hit}]反转[{kw}]({rev})")
        else:
            total += weight
            if cat == "排雷红线":
                is_mine = True
                matched.append(f"{kw}({weight}/红牌)")
            else:
                sign = "+" if weight > 0 else ""
                matched.append(f"{kw}({sign}{weight})")

    # Numeric growth / drop bonus extraction
    gm = GROWTH_RE.search(text)
    if gm:
        try:
            pct = float(gm.group(1))
            if pct >= 100:
                total += 12
                matched.append(f"增幅{pct:.0f}%(+12)")
            elif pct >= 50:
                total += 8
                matched.append(f"增幅{pct:.0f}%(+8)")
        except ValueError:
            pass

    dm = DROP_RE.search(text)
    if dm:
        try:
            pct = float(dm.group(1))
            if pct >= 50:
                total -= 10
                matched.append(f"降幅{pct:.0f}%(-10)")
        except ValueError:
            pass

    # Cap score reasonably unless red-card mine
    if not is_mine:
        total = max(-45, min(40, total))

    if is_mine:
        sentiment = "mine"
    elif total >= 8:
        sentiment = "positive"
    elif total <= -8:
        sentiment = "negative"
    else:
        sentiment = "neutral"

    return {
        "score": total,
        "sentiment": sentiment,
        "is_mine_alert": is_mine,
        "matched_keywords": matched,
    }
