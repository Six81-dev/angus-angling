"""Bakes tileable water normals, refracted-light caustics and a dense leaf-cluster cutout.

    pip install numpy opencv-python-headless
    python3 scripts/bake_environment_textures.py
"""
from pathlib import Path

import cv2
import numpy as np

OUT = Path(__file__).resolve().parent.parent / "public" / "textures"
rng = np.random.default_rng(1845)


def wave_field(n, k_lo, k_hi, power, wind=(1.0, 0.25), spread=1.0):
    """Tileable random sea: energy between k_lo..k_hi cycles per tile, biased along the wind."""
    k = np.fft.fftfreq(n) * n
    kx, ky = np.meshgrid(k, k)
    mag = np.hypot(kx, ky)
    mag[0, 0] = 1
    w = np.array(wind) / np.hypot(*wind)
    align = np.abs((kx * w[0] + ky * w[1]) / mag) ** spread
    amp = mag ** -power * (0.25 + 0.75 * align)
    amp *= np.exp(-((k_lo / mag) ** 4)) * np.exp(-((mag / k_hi) ** 4))
    amp[0, 0] = 0
    spec = amp * np.exp(2j * np.pi * rng.random((n, n)))
    h = np.fft.ifft2(spec).real
    return h / h.std()


def water_normal():
    n = 512
    h = wave_field(n, 3, 70, 2.1, spread=1.4)
    # sharpen crests a little, as wind ripples do
    h = h + 0.22 * (np.abs(h) ** 1.5)
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    s = 0.30 / np.hypot(gx, gy).std()
    nrm = np.dstack([-gx * s, -gy * s, np.ones_like(gx)])
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    img = ((nrm[..., ::-1] * 0.5 + 0.5) * 255).round().astype(np.uint8)
    cv2.imwrite(str(OUT / "water_normal.webp"), img, [cv2.IMWRITE_WEBP_QUALITY, 96])


def caustics():
    """Refracts a grid of light rays through a wavy surface and counts where they land."""
    n, up = 512, 6
    h = wave_field(n, 2, 15, 1.6, spread=0.0)
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    pad = lambda a: cv2.resize(np.pad(a, 4, mode="wrap").astype(np.float32), None, fx=up, fy=up, interpolation=cv2.INTER_CUBIC)[4 * up:-4 * up, 4 * up:-4 * up]
    GX, GY = pad(gx), pad(gy)
    yy, xx = np.mgrid[0:n * up, 0:n * up].astype(np.float32) / up
    focus = 150.0
    px = np.mod(xx + GX * focus, n)
    py = np.mod(yy + GY * focus, n)
    img = np.zeros((n, n))
    ix, iy = np.floor(px).astype(int), np.floor(py).astype(int)
    fx, fy = px - ix, py - iy
    for dx, dy, wt in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)), (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
        img += np.bincount((((iy + dy) % n) * n + (ix + dx) % n).ravel(), weights=wt.ravel(), minlength=n * n).reshape(n, n)
    img /= img.mean()
    # spread the thinnest filaments: the sun is a disc, not a point
    img = cv2.GaussianBlur(np.tile(img, (3, 3)), (0, 0), 2.6)[n:2 * n, n:2 * n]
    img = np.clip((img - 0.45) / 2.6, 0, 1)
    cv2.imwrite(str(OUT / "caustics.webp"), (img * 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 90])


def leaf_mass():
    """Many small sprays layered into one cluster. Near-neutral so tree tints set the colour."""
    spray = cv2.imread(str(OUT.parent.parent / "scripts/source/foliage_maple.png"), cv2.IMREAD_UNCHANGED).astype(np.float32) / 255
    lum = spray[..., :3].mean(2, keepdims=True)
    lum = lum / lum[spray[..., 3] > 0.8].mean() * 0.62
    spray[..., :3] = np.clip(0.72 * lum + 0.28 * spray[..., :3] * 1.25, 0, 1)
    n = 512
    can = np.zeros((n, n, 4), np.float32)
    count = 175
    for i in range(count):
        d = i / count
        size = int(rng.uniform(50, 84))
        ang = rng.uniform(0, 360)
        rad = np.sqrt(rng.random()) * (0.44 if d > 0.35 else 0.34) * n
        phi = rng.uniform(0, 2 * np.pi)
        cx, cy = n / 2 + rad * np.cos(phi), n / 2 + rad * np.sin(phi) * 0.94
        M = cv2.getRotationMatrix2D((256, 256), ang, size / 512)
        M[:, 2] += (cx - 256, cy - 256)
        s = cv2.warpAffine(np.dstack([spray[..., :3] * spray[..., 3:], spray[..., 3:]]), M, (n, n), flags=cv2.INTER_AREA)
        s = cv2.GaussianBlur(s, (0, 0), 0.4)
        shade = (0.30 + 0.80 * d) * rng.uniform(0.72, 1.18)
        a = s[..., 3:]
        can[..., :3] = s[..., :3] * shade + can[..., :3] * (1 - a)
        can[..., 3:] = a + can[..., 3:] * (1 - a)
    rgb = can[..., :3] / np.maximum(can[..., 3:], 1e-3)
    # bleed colour outward so mipmaps don't pick up dark fringes
    solid = (can[..., 3] > 0.3).astype(np.float32)
    fill = cv2.GaussianBlur(rgb * solid[..., None], (0, 0), 12) / (cv2.GaussianBlur(solid, (0, 0), 12)[..., None] + 1e-3)
    rgb = rgb * solid[..., None] + fill * (1 - solid[..., None])
    img = (np.clip(np.dstack([rgb, can[..., 3]]), 0, 1) * 255).astype(np.uint8)
    cv2.imwrite(str(OUT / "foliage_leafmass.webp"), img, [cv2.IMWRITE_WEBP_QUALITY, 88])


if __name__ == "__main__":
    water_normal()
    caustics()
    leaf_mass()
