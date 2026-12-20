"""公开演示包在离线环境中可完整展示所有评测图片。"""
import json
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parent


def test_every_result_has_small_demo_thumbnail():
    results = json.loads((ROOT / "output" / "results.json").read_text(encoding="utf-8"))
    for item in results["items"]:
        thumbnail = ROOT / "demo_images" / Path(item["image_path"]).name
        assert thumbnail.is_file(), item["id"]
        with Image.open(thumbnail) as image:
            assert max(image.size) <= 320, item["id"]
