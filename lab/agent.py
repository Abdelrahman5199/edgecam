"""Offline agent: answers Arabic or English questions from the event log.

It is rule-based on purpose: every answer is computed from stored events, and
it needs no API key.
"""
import re
from datetime import datetime, timedelta

DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
UNITS = [(r"دقيق|دقايق|دقائق|minute", 60), (r"ساع|hour", 3600), (r"يوم|ايام|day", 86400)]
NAMES = {"person": "شخص", "vehicle": "عربية", "unknown": "حركة غير محددة"}
HEALTH = {"ok": "الكاميرا شغالة طبيعي", "no_signal": "إشارة الكاميرا مقطوعة", "frozen": "الصورة مجمّدة على نفس الكادر",
          "connecting": "الكاميرا لسه بتتوصل"}


def normalize(q):
    q = re.sub("[؟?!.,،]", " ", q.lower().translate(DIGITS))
    return re.sub("[أإآ]", "ا", q).replace("ة", "ه").replace("ى", "ي")


def parse(question, now=None):
    now = now or datetime.now()
    q = normalize(question)
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    since, until, period = None, None, "في كل السجل"
    if re.search(r"امبارح|yesterday", q):
        since, until, period = midnight - timedelta(days=1), midnight, "امبارح"
    elif re.search(r"النهارده|انهارده|اليوم|today", q):
        since, period = midnight, "النهارده"
    else:
        m = re.search(r"(?:اخر|last)\s+(\d+)?\s*(\S+)", q)
        for pattern, sec in UNITS if m else []:
            if re.search(pattern, m[2]):
                n = min(int(m[1] or 1), 100000)
                since, period = now - timedelta(seconds=n * sec), f"في {m[0].strip()}"
                break
    label = None
    if re.search(r"عربي|سيار|car|vehicle", q):
        label = "vehicle"
    if re.search(r"شخص|اشخاص|ناس|حد |مين|person|people|who", q + " "):
        label = None if label else "person"
    if re.search(r"مشكل|عطل|اعطال|سليم|حاله|health|status|problem|wrong", q):
        intent = "health"
    elif re.search(r"كام|عدد|how many|count", q):
        intent = "count"
    else:
        intent = "list"
    return {"intent": intent, "label": label, "since": since, "until": until, "period": period,
            "night": bool(re.search(r"بالليل|بليل|ليلا|night", q))}


def answer(question, fetch, now=None):
    """fetch(path, params) returns parsed JSON from nvrd."""
    p = parse(question, now)
    if p["intent"] == "health":
        s = fetch("/api/status", {})
        lines = [HEALTH.get(s["health"], s["health"]) + "."]
        if s["corrupt"]:
            lines.append(f"اتشال {s['corrupt']} فريم تالف (CRC غلط). لو الرقم بيزيد، راجع وصلة الكاميرا.")
        if s["reconnects"] > 1:
            lines.append(f"الاتصال رجع بعد انقطاع {s['reconnects'] - 1} مرة.")
        if s["recorder_failures"]:
            lines.append(f"فشل تسجيل {s['recorder_failures']} مقطع. راجع المساحة وبرنامج الضغط.")
        return {"text": " ".join(lines), "events": []}
    params = {"limit": 1000}
    if p["label"]:
        params["label"] = p["label"]
    if p["since"]:
        params["since"] = int(p["since"].timestamp() * 1000)
    if p["until"]:
        params["until"] = int(p["until"].timestamp() * 1000) - 1
    ev = fetch("/api/events", params)
    if p["night"]:
        hour = lambda e: datetime.fromtimestamp(e["start_ms"] / 1000).hour
        ev = [e for e in ev if hour(e) >= 18 or hour(e) < 6]
    when = p["period"] + (" بالليل (6م - 6ص)" if p["night"] else "")
    if not ev:
        return {"text": f"مفيش أحداث مطابقة {when}.", "events": []}
    counts = {}
    for e in ev:
        counts[e["label"]] = counts.get(e["label"], 0) + 1
    detail = "، ".join(f"{NAMES[k]}: {v}" for k, v in counts.items())
    text = f"لقيت {len(ev)} حدث {when} ({detail})."
    if p["intent"] == "list":
        last = datetime.fromtimestamp(ev[0]["start_ms"] / 1000)
        text += f" آخرهم {NAMES[ev[0]['label']]} الساعة {last:%H:%M:%S} يوم {last:%Y-%m-%d}."
    return {"text": text, "events": ev[:10]}
