# Pack pictures

| Folder | What | Edit by hand? |
|---|---|---|
| `originals/` | The photos as received. Never change or overwrite these. | No |
| `masters/` | Full quality, transparent background (PNG). Use these for Instagram, print or design work. | Made by the scripts |
| `../../frontend/public/products/` | Small WebP versions the website loads (`-small` is for cards) | Made by the scripts |

Chocolate Brownie and Cookies & Cream are the real packs. Peanut Butter Blast, Berry Blast, Coffee
Mocha and Vanilla Almond are **mock-ups** made from them; replace them with real photos.

## Add or replace a picture

1. Save the photo in `originals/`, named after the product: `berry-blast.jpeg`.
2. Save a version without background in `masters/` with the same name: `berry-blast.png`.
   When it replaces a mock-up, remove its `pack(...)` line from `scripts/2_make_mockups.py`,
   or that script will overwrite it.
3. Run `python scripts/3_export_web.py`.
4. For a new flavour, add an entry to `frontend/src/packs.js`.

Scripts: `pip install -r scripts/requirements.txt`, and `npm install` in `frontend/` (for the font).
Run them in number order to rebuild everything.
