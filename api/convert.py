import os
import sys
from PIL import Image

# Usage:
#   python convert.py            -> make ban images only for heroes that don't have one yet
#   python convert.py 130 132    -> (re)make ban images for these hero IDs, even if they exist

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PICK_DIR = os.path.join(BASE_DIR, 'images', 'pick')
BAN_DIR = os.path.join(BASE_DIR, 'images', 'ban')
EXTENSIONS = ('.png', '.jpg', '.jpeg')

# Sizes used by the existing images
PICK_SIZE = (145, 238)
BAN_SIZE = (85, 85)

# Square face crop taken from the 145x238 pick image: (x, y, size)
DEFAULT_CROP = (15, 15, 115)
# Per-hero crop when the face isn't in the default spot, e.g. 130: (30, 40, 70)
CROP_OVERRIDES = {
    132: (45, 20, 85),  # Marcel
    133: (30, 15, 90),  # Hirara
}


def fit_to_pick_size(img):
    # Scale to cover 145x238, then center-crop, so portraits of any size match the existing ones
    img = img.convert('RGB')
    scale = max(PICK_SIZE[0] / img.width, PICK_SIZE[1] / img.height)
    w, h = round(img.width * scale), round(img.height * scale)
    img = img.resize((w, h), Image.LANCZOS)
    left, top = (w - PICK_SIZE[0]) // 2, (h - PICK_SIZE[1]) // 2
    return img.crop((left, top, left + PICK_SIZE[0], top + PICK_SIZE[1]))


def has_ban_image(hero_id):
    return any(os.path.exists(os.path.join(BAN_DIR, hero_id + ext)) for ext in EXTENSIONS)


os.makedirs(BAN_DIR, exist_ok=True)
forced_ids = set(sys.argv[1:])
made = []

for filename in sorted(os.listdir(PICK_DIR)):
    hero_id, ext = os.path.splitext(filename)
    if ext.lower() not in EXTENSIONS:
        continue
    pick_path = os.path.join(PICK_DIR, filename)

    with Image.open(pick_path) as img:
        needs_resize = img.size != PICK_SIZE
        pick = fit_to_pick_size(img) if needs_resize else img.convert('RGB')
    if needs_resize:
        pick.save(pick_path)
        print(f'resized pick/{filename} to {PICK_SIZE[0]}x{PICK_SIZE[1]}')

    if has_ban_image(hero_id) and hero_id not in forced_ids:
        continue

    x, y, size = CROP_OVERRIDES.get(int(hero_id) if hero_id.isdigit() else hero_id, DEFAULT_CROP)
    ban = pick.crop((x, y, x + size, y + size)).resize(BAN_SIZE, Image.LANCZOS)
    ban.convert('L').convert('RGB').save(os.path.join(BAN_DIR, hero_id + '.png'))
    made.append(hero_id)

print(f'✅ Made {len(made)} ban image(s): {", ".join(made) if made else "none"}')
