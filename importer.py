"""把评测集导入商品表。"""
import csv
from decimal import Decimal
from pathlib import Path
import argparse

from gates import init_db

ROOT = Path(__file__).resolve().parent
CSV_PATH = ROOT / "评测集" / "评测集-50款.csv"


def import_products(db, csv_path=CSV_PATH):
    count = 0
    with Path(csv_path).open(encoding="utf-8-sig", newline="") as source, db:
        for row in csv.DictReader(source):
            cents = Decimal(row["成本(元)"]) * 100
            if cents != cents.to_integral_value():
                raise ValueError(f"{row['编号']} 成本不能精确到分")
            # 保留相对路径，商品包移动到其他机器时可由项目根目录解析。
            image_path = (Path("评测集") / "images" / row["图片文件"]).as_posix()
            db.execute(
                "INSERT INTO products "
                "(id,theme,style,size,material,cost_cents,image_path,status) "
                "VALUES (?,?,?,?,?,?,?,'pending') "
                "ON CONFLICT(id) DO UPDATE SET "
                "theme=excluded.theme,style=excluded.style,size=excluded.size,"
                "material=excluded.material,cost_cents=excluded.cost_cents,"
                "image_path=excluded.image_path",
                (row["编号"], row["主题"], row["款式描述"], row["尺寸"],
                 row["材质"], int(cents), image_path),
            )
            count += 1
    # 同一版本按当天日期种子写入；重复导入不重复写。
    from datetime import date
    with db:
        for term in ("最佳", "第一", "顶级", "100%", "绝对", "官方正品"):
            db.execute(
                "INSERT OR IGNORE INTO rules(rule_type,content,version,effective_at) "
                "VALUES ('forbidden_term',?,'v1',?)", (term, date.today().isoformat())
            )
    return count


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default=str(ROOT / "output" / "products.db"))
    args = parser.parse_args()
    Path(args.db).parent.mkdir(parents=True, exist_ok=True)
    with init_db(args.db) as db:
        print(f"导入 {import_products(db)} 款商品")


if __name__ == "__main__":
    main()

