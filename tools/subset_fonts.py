"""
產生介面用的字型子集（SIL OFL 授權，見 docs/CREDITS.md）。
掃描語系檔與 HTML 用到的字元，輸出 WOFF 到 client/assets/fonts/。
需要 Python 3 與 fontTools：pip install fonttools
"""
import pathlib
import sys
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "client" / "assets" / "fonts"
SOURCES = {
    "anton": ["/usr/share/fonts/truetype/google-fonts/ofl/anton/Anton-Regular.ttf"],
    "medium": ["/usr/share/fonts/opentype/noto/NotoSansCJK-Medium.ttc"],
    "black": ["/usr/share/fonts/opentype/noto/NotoSansCJK-Black.ttc"],
}


def collect_chars() -> str:
    chars = set(chr(c) for c in range(0x20, 0x7F))
    chars.update("−…／°·×—–「」、，。：；！？（）＋＝　")
    # 只掃描介面文字來源（語系檔、HTML），不含程式註解，子集才會小
    for path in list((ROOT / "client" / "i18n").glob("*.ts")) + list((ROOT / "client").glob("*.html")):
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith(("//", "/*", "*")):
                continue
            chars.update(line)
    # 3D 招牌、預設暱稱等不在語系檔中的字
    chars.update("終點起車手繁體中文")
    return "".join(sorted(c for c in chars if c.isprintable() or c == "　"))


def find(paths):
    for p in paths:
        if pathlib.Path(p).exists():
            return p
    return None


def tc_index(path: str) -> int:
    from fontTools.ttLib import TTCollection
    col = TTCollection(path)
    for i, f in enumerate(col.fonts):
        if "TC" in f["name"].getDebugName(1):
            return i
    return 0


def make(src: str, out: pathlib.Path, text: str, number: int = 0) -> None:
    opts = subset.Options()
    opts.flavor = "woff"
    opts.layout_features = ["*"]
    opts.name_IDs = ["*"]
    opts.hinting = False
    opts.desubroutinize = True
    font = TTFont(src, fontNumber=number) if src.endswith(".ttc") else TTFont(src)
    sub = subset.Subsetter(opts)
    sub.populate(text=text)
    sub.subset(font)
    font.flavor = "woff"
    font.save(str(out))
    print(f"{out.name}: {out.stat().st_size / 1024:.1f} KB")


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    text = collect_chars()
    print(f"characters: {len(text)}")
    anton = find(SOURCES["anton"])
    medium = find(SOURCES["medium"])
    black = find(SOURCES["black"])
    if not (anton and medium and black):
        print("找不到來源字型（Anton、Noto Sans CJK）。已提交的 WOFF 檔可直接使用。")
        return 1
    latin = "".join(c for c in text if ord(c) < 0x2000)
    make(anton, OUT / "anton-subset.woff", latin)
    make(medium, OUT / "notosanstc-medium-subset.woff", text, tc_index(medium))
    make(black, OUT / "notosanstc-black-subset.woff", text, tc_index(black))
    return 0


if __name__ == "__main__":
    sys.exit(main())
