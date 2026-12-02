import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

root = Path(r"C:\Users\Mr_Xiao_Zi\AppData\Roaming\Cursor\User\History")
rows = []
for entries in root.glob("*/entries.json"):
    data = json.loads(entries.read_text(encoding="utf-8"))
    res = data.get("resource", "")
    if "CSCI-Final-Year-Project/web" not in res:
        continue
    last = data["entries"][-1]
    path = entries.parent / last["id"]
    size = path.stat().st_size if path.exists() else -1
    stamp = datetime.fromtimestamp(last["timestamp"] / 1000, timezone(timedelta(hours=8)))
    name = res.split("web/")[-1]
    rows.append((stamp, size, name, str(path)))
for stamp, size, name, path in sorted(rows):
    print(f"{stamp.isoformat()} {size:7d} {name} {path}")
