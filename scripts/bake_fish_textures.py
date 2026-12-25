"""Bakes full-body fish skins (albedo + normal) and rayed fin textures.

The flank photos in scripts/source/ only cover the scaled body, so wrapping them
over a whole fish puts scales on the face. This script lays the photo from the gill
cover back and paints an anatomical head in front of it, using the same
fishAnatomy.json that the 3D mesh is built from so features line up.

Texture space: x = snout -> tail, y = back -> belly.

    pip install numpy opencv-python-headless
    python3 scripts/bake_fish_textures.py
"""
import json
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "scripts" / "source"
OUT = ROOT / "public" / "textures"
ANATOMY = json.loads((ROOT / "src/game/data/fishAnatomy.json").read_text())
W, H = 1536, 768

# crop = (x0, x1, y0, y1) of usable flank; tiles = mirrored repeats along the body
SKINS = {
    "smallmouth": dict(file="fish_smallmouth", crop=(0.17, 0.95, 0.07, 0.96), tiles=1, bars=True, cheek=0.35),
    "muskie": dict(file="fish_muskie", crop=(0.17, 0.97, 0.09, 0.95), tiles=2, bars=False, cheek=0.3),
    "pickerel": dict(file="fish_pickerel", crop=(0.03, 0.97, 0.09, 0.97), tiles=2, bars=False, cheek=0.35),
    "striped-bass": dict(file="fish_striped_bass", crop=(0.05, 0.80, 0.05, 0.97), tiles=1, bars=False, cheek=0.3),
    "sturgeon": dict(file="fish_sturgeon", crop=(0.05, 0.93, 0.09, 0.90), tiles=2, bars=False, cheek=0.0),
    "perch": dict(file="fish_perch", crop=(0.07, 0.94, 0.06, 0.97), tiles=1, bars=False, cheek=0.35),
}


# palette.dorsal from src/game/data/species.ts
DORSAL = {
    "smallmouth": (61, 70, 38), "muskie": (43, 58, 36), "striped-bass": (44, 65, 79),
    "sturgeon": (61, 57, 46), "pickerel": (45, 68, 37), "perch": (71, 82, 29),
}


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def fbm(rng, octaves, sx=1.0, sy=1.0):
    """Smooth multi-octave noise in roughly -1..1."""
    out, amp = np.zeros((H, W), np.float32), 1.0
    for o in octaves:
        g = rng.standard_normal((max(2, int(o * H / W * sy)), max(2, int(o * sx)))).astype(np.float32)
        out += amp * cv2.resize(g, (W, H), interpolation=cv2.INTER_CUBIC)
        amp *= 0.6
    return out / (np.abs(out).max() + 1e-6)


def profile(sp, s):
    p = np.array(ANATOMY[sp]["profile"], np.float32)
    return [np.interp(s, p[:, 0], p[:, k]) for k in (1, 2, 3)]


def bake(sp, cfg):
    a = ANATOMY[sp]
    rng = np.random.default_rng(sum(map(ord, sp)))
    src = cv2.imread(str(SRC / f"{cfg['file']}.jpg")).astype(np.float32) / 255
    h, w = src.shape[:2]
    x0, x1, y0, y1 = cfg["crop"]
    flank = src[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)]

    # even out the photo's own lighting along the body, keeping its markings
    col = cv2.GaussianBlur(flank, (0, 0), flank.shape[1] / 5)
    flank = np.clip(flank * (col.mean(axis=1, keepdims=True) / (col + 1e-4)) ** 0.6, 0, 1)

    strip = np.concatenate([flank if i % 2 == 0 else flank[:, ::-1] for i in range(cfg["tiles"])], axis=1)
    gs = a["gillS"]
    bx0 = int((gs - 0.13) * W)
    body = np.zeros((H, W, 3), np.float32)
    body[:, bx0:] = cv2.resize(strip, (W - bx0, H), interpolation=cv2.INTER_AREA if cfg["tiles"] > 1 else cv2.INTER_CUBIC)
    body[:, :bx0] = body[:, bx0:bx0 * 2][:, ::-1][:, -bx0:]

    s = np.broadcast_to((np.arange(W, dtype=np.float32) / (W - 1) - 0.01) / 0.98, (H, W))
    th = np.broadcast_to((np.arange(H, dtype=np.float32) / (H - 1))[:, None], (H, W))  # 0 back, 1 belly

    # rear edge of the gill cover: a backward-bulging arc
    gill = gs - 0.075 * np.clip(np.abs((th - 0.52) / 0.33), 0, 1.25) ** 2.2
    in_gill = sstep(0.17, 0.27, th) * (1 - sstep(0.84, 0.95, th))
    soft = 0.0025 + 0.022 * (1 - in_gill)
    body_mask = sstep(-1, 1, (s - gill) / soft)

    # --- head skin: the body's own back-to-belly colour ramp, unscaled and mottled
    ramp = cv2.GaussianBlur(np.median(flank[:, : flank.shape[1] // 2], axis=1, keepdims=True), (0, 0), sigmaX=1, sigmaY=flank.shape[0] / 22)
    ramp = cv2.resize(ramp, (1, H), interpolation=cv2.INTER_CUBIC)
    head = np.repeat(ramp, W, axis=1)
    mott = fbm(rng, (14, 34, 80, 190))
    fine = fbm(rng, (330, 700))
    head = head * (1 + 0.17 * mott + 0.05 * fine)[..., None]
    head *= (1 - 0.16 * (1 - sstep(0.0, 0.1, s)))[..., None]
    height = 0.10 * fine + 0.12 * mott

    # small, faint cheek scales between eye and gill plate
    if cfg["cheek"]:
        small = cv2.resize(flank, (int(W * 0.42), int(H * 0.5)), interpolation=cv2.INTER_AREA)
        tile = np.tile(np.concatenate([small, small[:, ::-1]], 1), (1, 3, 1))[:, :W]
        tile = np.concatenate([tile, tile[::-1]], 0)[:H]
        lum = tile.mean(2)
        det = np.clip((lum - cv2.GaussianBlur(lum, (0, 0), 6)) * 2.4, -0.5, 0.5)
        cm = sstep(a["eye"]["s"] + 0.02, a["eye"]["s"] + 0.06, s) * (1 - sstep(gs - 0.055, gs - 0.03, s)) \
            * sstep(0.3, 0.4, th) * (1 - sstep(0.68, 0.8, th))
        head *= (1 + cfg["cheek"] * det * cm)[..., None]
        height += 0.8 * det * cm

    # distances measured in body lengths so painted features are not stretched
    hr = {"smallmouth": .36, "muskie": .225, "pickerel": .205, "striped-bass": .315, "sturgeon": .195, "perch": .37}[sp]
    top, bot, _ = profile(sp, s)
    girth = np.pi / 2 * (top - bot) * 0.5 * hr * 0.85  # half circumference
    es, et, er = a["eye"]["s"], a["eye"]["theta"], a["eye"]["radius"]
    dx, dy = s - es, (th - et) * girth
    de = np.hypot(dx, dy)

    if cfg["bars"]:  # smallmouth's three dark bars fanning back from the eye
        ang = np.arctan2(dy, dx)
        for ctr in (0.0, 0.55, 1.12):
            wdt = 0.10 + 0.03 * mott
            b = np.exp(-((ang - ctr) / wdt) ** 2) * sstep(er, er * 1.5, de) * (1 - sstep(0.10, 0.17, de))
            head *= (1 - 0.42 * b)[..., None]

    # orbit: darker rim fading into the skin
    head *= (1 - 0.45 * np.exp(-((de - er * 1.08) / (er * 0.22)) ** 2))[..., None]
    height += 0.5 * np.exp(-((de - er * 1.35) / (er * 0.25)) ** 2)

    # preopercle groove, a second arc ahead of the gill edge
    pre = gill - (0.075 if sp not in ("muskie", "pickerel") else 0.06) - 0.01 * np.cos(th * 9)
    pm = sstep(0.34, 0.44, th) * (1 - sstep(0.78, 0.88, th))
    groove = np.exp(-((s - pre) / 0.0035) ** 2) * pm
    head *= (1 - 0.32 * groove)[..., None]
    height -= 0.9 * groove
    height += 0.5 * np.exp(-((s - pre + 0.012) / 0.009) ** 2) * pm

    # nostrils
    for k in (0.42, 0.56):
        ns, nt = es * k, et * 0.72
        d = np.hypot(s - ns, (th - nt) * girth)
        n = np.exp(-(d / (0.0036 if k > .5 else .0028)) ** 2)
        head *= (1 - 0.75 * n)[..., None]
        height -= n

    m = a["mouth"]
    if m:
        # lips: the line where the jaw mesh meets the skull, plus the maxilla plate
        ym = m["y0"] + (m["y1"] - m["y0"]) * np.clip(s / m["s"], 0, 1.4) ** 1.15
        mid, half = (top + bot) / 2, (top - bot) / 2
        tm = np.arccos(np.clip((ym - mid) / half, -1, 1)) / np.pi
        dl = (th - tm) * girth
        ahead = 1 - sstep(m["s"], m["s"] + 0.008, s)
        lip = np.exp(-(dl / 0.0032) ** 2) * ahead
        head *= (1 - 0.6 * lip)[..., None]
        mw = 0.013 * sstep(0, m["s"], s) + 0.003
        edge = np.exp(-((dl + mw) / 0.0022) ** 2) * (1 - sstep(m["s"], m["s"] + 0.012, s)) * sstep(0.015, 0.04, s)
        head *= (1 - 0.38 * edge)[..., None]
        height -= 0.7 * edge
        height += 0.5 * sstep(-mw, -mw * 0.6, dl) * (1 - sstep(-0.002, 0.002, dl)) * ahead
        rear = np.exp(-(np.hypot(s - m["s"], dl + mw * .5) / 0.006) ** 2)
        head *= (1 - 0.3 * rear)[..., None]

    # --- gill cover: pale bony margin, then a contact shadow on the body behind it
    d = s - gill
    head *= (1 + 0.16 * np.exp(-((d + 0.006) / 0.004) ** 2) * in_gill)[..., None]
    body *= (1 - 0.62 * np.exp(-np.clip(d, 0, 1) / 0.009) * in_gill)[..., None]

    # lateral line
    if sp != "sturgeon":
        tl = 0.47 - 0.07 * np.exp(-((s - 0.42) / 0.2) ** 2)
        dots = 0.5 + 0.5 * np.sin(s * 2 * np.pi * 68)
        ll = np.exp(-((th - tl) / 0.0055) ** 2) * dots
        body *= (1 - 0.3 * ll)[..., None]

    # scales shrink and fade into smooth skin at the tail root and along the back
    bl = body.mean(2)
    relief = np.clip((bl - cv2.GaussianBlur(bl, (0, 0), 9)) * 5.0, -1, 1)
    relief = cv2.GaussianBlur(relief, (0, 0), 1.3)

    m3 = body_mask[..., None]
    rgb = np.clip(head * (1 - m3) + body * m3, 0, 1)
    # pull the back toward the species' real dorsal colour (the photos have sky glare there)
    back = np.array(DORSAL[sp][::-1], np.float32) / 255
    k = (0.85 * (1 - sstep(0.06, 0.36, th)))[..., None]
    lum = rgb.mean(2, keepdims=True)
    rgb = rgb * (1 - k) + back * (0.55 + 1.3 * lum) * k
    # countershade so the belly reads pale and the back dark at any light angle
    shade = 1.0 - 0.20 * (1 - sstep(0.0, 0.3, th)) + 0.10 * sstep(0.8, 1.0, th)
    rgb = np.clip(rgb * shade[..., None], 0, 1)
    hgt = height * (1 - body_mask) + relief * body_mask
    hgt = hgt + 1.6 * (1 - sstep(-0.004, 0.004, d)) * in_gill * sstep(gs - 0.12, gs, s + 0.05)

    hgt = cv2.resize(cv2.GaussianBlur(hgt.astype(np.float32), (0, 0), 0.8), (W // 2, H // 2), interpolation=cv2.INTER_AREA)
    gx = cv2.Sobel(hgt, cv2.CV_32F, 1, 0) / 8 * 1.9
    gy = cv2.Sobel(hgt, cv2.CV_32F, 0, 1) / 8 * 1.9
    n = np.dstack([-gx, gy, np.ones_like(gx)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    name = cfg["file"]
    cv2.imwrite(str(OUT / f"{name}.webp"), (rgb * 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 86])
    cv2.imwrite(str(OUT / f"{name}_normal.webp"), ((n[..., ::-1] * .5 + .5) * 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 90])


def bake_fin(name, spiny=False, spots=False, rays=8):
    """Tileable strip of `rays` fin rays; y = 0 is the fin edge, bottom is the root."""
    fw, fh = 512, 256
    rng = np.random.default_rng(7)
    u = np.arange(fw * 2) / (fw * 2) * rays
    t = 1 - np.arange(fh * 2) / (fh * 2 - 1)
    U, T = np.meshgrid(u, t)
    fr = U - np.floor(U) - 0.5
    if spiny:
        width = 0.10 * (1 - 0.65 * T) + 0.012
        ray = np.exp(-(fr / width) ** 4)
        cross = np.zeros_like(ray)
    else:
        # each soft ray splits into two, then four, toward the edge
        s1 = 0.13 * sstep(0.30, 0.75, T)
        s2 = 0.065 * sstep(0.62, 1.0, T)
        width = 0.085 * (1 - 0.72 * T) + 0.012
        ray = np.zeros_like(fr)
        for a in (-1, 1):
            for b in (-1, 1):
                ray = np.maximum(ray, np.exp(-((fr - a * s1 - b * s2) / width) ** 2))
        cross = ray * (np.sin(T * np.pi * 2 * 26) > 0.72) * sstep(0.12, 0.3, T)
    membrane = 0.80 + 0.05 * np.sin(U * 2 * np.pi * 3 + T * 5)
    lum = membrane * (1 - ray) + 0.52 * ray - 0.10 * cross
    lum *= 0.80 + 0.20 * sstep(0.0, 0.35, T)
    if spots:
        g = np.zeros_like(lum)
        for _ in range(46):
            cx, cy, r = rng.random() * rays, 0.12 + rng.random() * 0.8, 0.10 + rng.random() * 0.14
            ddx = np.abs(U - cx)
            ddx = np.minimum(ddx, rays - ddx)
            g = np.maximum(g, np.exp(-((ddx / r) ** 2 + ((T - cy) / (r * 0.36)) ** 2) ** 1.5))
        lum *= 1 - 0.55 * g
    fray = 1 - (0.012 + 0.030 * (0.5 + 0.5 * np.cos(fr * 2 * np.pi * (1 if spiny else 4) + np.pi)))
    alpha = (T < fray).astype(np.float64)
    img = np.dstack([lum * 0.95, lum * 0.985, lum, alpha]) * 255
    img = cv2.resize(np.clip(img, 0, 255), (fw, fh), interpolation=cv2.INTER_AREA).astype(np.uint8)
    cv2.imwrite(str(OUT / f"{name}.webp"), img, [cv2.IMWRITE_WEBP_QUALITY, 92])


if __name__ == "__main__":
    for species, cfg in SKINS.items():
        bake(species, cfg)
        print("baked", species)
    bake_fin("fin_soft")
    bake_fin("fin_spiny", spiny=True)
    bake_fin("fin_spotted", spots=True)
