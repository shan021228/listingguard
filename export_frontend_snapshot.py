"""导出静态快照给 Vercel 前端部署使用（仅读取现有 results.json / products.db / demo_images）。"""
import json
import os
from pathlib import Path
import shutil

os.environ["DEMO_READONLY"] = "1"
import api_server  # noqa: E402

ROOT = Path(__file__).resolve().parent
PUB = ROOT / "frontend" / "public"
IMG_DST = PUB / "demo_images"
PUB.mkdir(parents=True, exist_ok=True)
IMG_DST.mkdir(parents=True, exist_ok=True)

snapshot = api_server.bootstrap()
(PUB / "snapshot.json").write_text(
    json.dumps(snapshot, ensure_ascii=False, indent=2),
    encoding="utf-8",
)

for img in (ROOT / "demo_images").iterdir():
    if img.is_file():
        shutil.copy2(img, IMG_DST / img.name)

print("EXPORTED:", PUB / "snapshot.json", "| images:", len(list(IMG_DST.iterdir())))
