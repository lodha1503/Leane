# Makes the small, fast versions the website uses -> frontend/public/products/*.webp
from pathlib import Path
from PIL import Image
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT.parent.parent / "frontend" / "public" / "products"
for master in sorted((ROOT / "masters").glob("*.png")):
    image = Image.open(master)
    image.save(OUT / f"{master.stem}.webp", quality=88, method=6)
    image.resize((560, round(560 * image.height / image.width)), Image.LANCZOS).save(OUT / f"{master.stem}-small.webp", quality=86, method=6)
    print(master.stem)
