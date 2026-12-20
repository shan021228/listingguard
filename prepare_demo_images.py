"""从本地原图生成公开演示缩略图；原图不进入公开仓库。"""
from pathlib import Path

from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "评测集" / "images"
TARGET = ROOT / "demo_images"
MAX_SIDE = 320


def build_thumbnails(source=SOURCE, target=TARGET):
    files = sorted(source.glob("*.jpg"))
    if not files:
        raise FileNotFoundError(f"没有找到原图：{source}")
    target.mkdir(parents=True, exist_ok=True)
    for path in files:
        # EXIF 方向先归正，再等比例缩小并压缩；不扩大低分辨率原图。
        with Image.open(path) as original:
            thumbnail = ImageOps.exif_transpose(original).convert("RGB")
            thumbnail.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
            thumbnail.save(target / path.name, "JPEG", quality=62, optimize=True,
                           exif=b"")
    return len(files)


if __name__ == "__main__":
    print(f"已生成 {build_thumbnails()} 张演示缩略图：{TARGET}")
