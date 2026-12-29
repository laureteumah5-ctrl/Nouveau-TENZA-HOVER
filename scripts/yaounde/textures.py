#!/usr/bin/env python3
"""The materials of Yaounde, from Poly Haven's CC0 textures (https://polyhaven.com): public/worlds/yaounde/tex.webp,
16 squares of 512 px in one picture (4 x 4). See-through parts (alpha about half) are glass: they light up at night.

  python3 scripts/yaounde/textures.py <folder with <name>.jpg, 1k diffuse> <repo>
"""
import random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
SRC, REPO = sys.argv[1], sys.argv[2]
N = 512
random.seed(3)


def load(n, crop=1.0):
    im = Image.open(f'{SRC}/{n}.jpg').convert('RGB')
    w = int(im.width * crop)
    return np.asarray(im.crop((0, 0, w, w)).resize((N, N), Image.LANCZOS)).astype('f4')


def tint(a, rgb, keep=0.0, gain=1.0):
    """a, its grain kept, brought to a colour (keep: of its own colour)."""
    g = a.mean(-1, keepdims=True)
    g = (g / g.mean() - 1) * gain + 1
    own = a / a.mean((0, 1), keepdims=True)
    return np.clip(np.array(rgb) * (g * (1 - keep) + own * keep), 0, 255)


def img(a): return Image.fromarray(np.clip(a, 0, 255).astype('u1')).convert('RGBA')


plaster = tint(load('painted_plaster_wall'), (222, 218, 208), 0.3, 1.3)
stained = tint(load('plastered_wall'), (206, 200, 190), 0.4, 1.2)
block = tint(load('concrete_block_wall'), (150, 144, 134), 0.4, 0.9)
shutter = tint(load('painted_metal_shutter'), (200, 204, 208), 0.0, 1.5)


def grime(im, k=0.35):
    """Splashes of red earth at the foot of the walls, rain marks under the roof."""
    a = np.asarray(im).astype('f4')
    v = np.linspace(0, 1, N)[:, None]
    noise = np.asarray(Image.fromarray(np.random.default_rng(1).integers(0, 255, (24, 40), 'u1')).resize((N, N), Image.BICUBIC)).astype('f4') / 255
    foot = np.clip((v - 0.78) / 0.22, 0, 1) ** 1.6 * (0.4 + 0.9 * noise) * k
    a[..., :3] = a[..., :3] * (1 - foot[..., None]) + np.array([142, 84, 52]) * foot[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype('u1'), 'RGBA')


def glass(d, im, x0, y0, x1, y1, c=(44, 58, 68)):
    g = Image.new('RGBA', (x1 - x0, y1 - y0))
    p = g.load()
    for y in range(g.height):
        k = 1.25 - 0.5 * y / g.height
        for x in range(g.width): p[x, y] = (int(c[0] * k), int(c[1] * k), int(c[2] * k), 128)
    im.paste(g, (x0, y0))


def window(im, x0, y0, x1, y1, bars=True, frame=(236, 236, 232)):
    d = ImageDraw.Draw(im)
    d.rectangle([x0 - 10, y0 - 10, x1 + 10, y1 + 10], fill=(150, 145, 138, 255))
    d.rectangle([x0 - 5, y0 - 5, x1 + 5, y1 + 5], fill=frame + (255,))
    glass(d, im, x0, y0, x1, y1)
    m = (x0 + x1) // 2
    d.rectangle([m - 3, y0, m + 3, y1], fill=frame + (255,))
    if bars:
        for x in range(x0 + 14, x1, 22): d.line([x, y0, x, y1], fill=(40, 40, 44, 255), width=3)
        for y in (y0 + (y1 - y0) // 3, y0 + 2 * (y1 - y0) // 3): d.line([x0, y, x1, y], fill=(40, 40, 44, 255), width=3)
    d.rectangle([x0 - 16, y1 + 8, x1 + 16, y1 + 20], fill=(188, 182, 172, 255))


def house(door=False):
    im = grime(img(plaster))
    if door:
        d = ImageDraw.Draw(im)
        d.rectangle([92, 150, 236, 511], fill=(120, 112, 104, 255))
        d.rectangle([102, 160, 226, 511], fill=(96, 58, 34, 255))
        for y in (185, 300, 410): d.rectangle([118, y, 210, y + 85], outline=(66, 38, 22, 255), width=6)
        d.ellipse([205, 330, 217, 342], fill=(212, 190, 120, 255))
        window(im, 320, 170, 440, 300)
    else: window(im, 150, 150, 362, 318)
    return im


def shop():
    im = grime(img(plaster), 0.45)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 60, 512, 128], fill=(250, 250, 250, 255))
    d.rectangle([24, 78, 330, 90], fill=(110, 110, 116, 255)); d.rectangle([24, 98, 250, 108], fill=(150, 150, 156, 255))
    s = img(shutter)
    im.paste(s.resize((196, 360)), (28, 146))
    d.rectangle([24, 142, 228, 511], outline=(70, 72, 76, 255), width=7)
    d.rectangle([270, 142, 490, 511], fill=(38, 32, 30, 255))
    glass(d, im, 278, 150, 482, 505, (70, 54, 40))
    # the goods on their shelves
    for y in (215, 290, 365):
        d.rectangle([278, y + 40, 482, y + 46], fill=(120, 90, 60, 255))
        x = 284
        while x < 468:
            w = random.randint(10, 22)
            d.rectangle([x, y + random.randint(4, 14), x + w, y + 40], fill=random.choice([(190, 50, 40), (225, 180, 50), (60, 120, 70), (50, 90, 160), (220, 220, 215), (200, 110, 50)]) + (255,))
            x += w + random.randint(2, 7)
    d.rectangle([278, 430, 482, 511], fill=(128, 98, 66, 255))
    return im


def flat():
    im = img(stained)
    d = ImageDraw.Draw(im)
    window(im, 60, 120, 200, 330, bars=False, frame=(210, 212, 214))
    d.rectangle([270, 96, 470, 440], fill=(150, 146, 140, 255))
    glass(d, im, 282, 108, 458, 430, (38, 46, 52))
    d.rectangle([366, 108, 374, 430], fill=(208, 210, 212, 255))
    d.rectangle([236, 440, 508, 470], fill=(176, 172, 164, 255))
    for x in range(240, 508, 18): d.rectangle([x, 330, x + 5, 440], fill=(60, 62, 66, 255))
    d.rectangle([236, 322, 508, 334], fill=(60, 62, 66, 255))
    d.rectangle([0, 484, 512, 512], fill=(170, 165, 156, 255))
    return im


def office():
    im = img(tint(load('concrete_pavement'), (206, 200, 188), 0.2, 0.7))
    d = ImageDraw.Draw(im)
    glass(d, im, 0, 130, 512, 400, (40, 62, 78))
    for x in range(0, 512, 128): d.rectangle([x - 5, 126, x + 5, 404], fill=(178, 182, 186, 255))
    d.rectangle([0, 262, 512, 268], fill=(178, 182, 186, 255))
    d.rectangle([0, 400, 512, 414], fill=(150, 146, 138, 255))
    return im


def ribs(a, rgb, keep=0.35):
    return img(tint(a, rgb, keep, 1.35))


rust = load('rusty_corrugated_iron')
worn = load('worn_corrugated_iron')
layers = [
    img(tint(load('asphalt_04'), (90, 89, 88), 0.2, 0.75)),
    img(tint(load('red_dirt_mud_01'), (164, 98, 62), 0.55, 0.9)),
    img(tint(load('concrete_pavement'), (168, 162, 152), 0.3, 1.0)),
    img(tint(load('grass_ground'), (150, 150, 150), 0.25, 1.5)),
    ribs(np.rot90(load('corrugated_iron_02')) if False else load('corrugated_iron_02'), (176, 180, 182)),
    img(tint(worn, (150, 128, 112), 0.25, 1.0) * 0.45 + tint(rust, (146, 84, 56), 0.4, 1.0) * 0.55),
    ribs(load('box_profile_metal_sheet'), (205, 205, 205), 0.0),
    img(tint(load('plastered_wall'), (150, 146, 140), 0.4, 1.5)),
    grime(img(plaster)), grime(img(block)),
    house(), house(True), shop(), flat(), office(),
    grime(img(stained), 0.25),
]
sheet = Image.new('RGBA', (N * 4, N * 4))
for i, l in enumerate(layers): sheet.paste(l, (i % 4 * N, i // 4 * N))
sheet.save(f'{REPO}/public/worlds/yaounde/tex.webp', quality=84, alpha_quality=90, method=6)
