"""The wear map of the containers: four grey maps of a square of old paint in one tiling image.

  red    chips: a height field, so the shader cuts more or less paint away with a threshold (modules/boxPaint.ts)
  green  runs of rust and dirt below the chips
  blue   scratches, most of them level
  alpha  grime, drawn out downwards

Made from seeded noise, no photograph. Needs numpy and Pillow only (no Blender):

  python src/sims/terminal-twin/assets/generators/tt_assets/wear_map.py
"""
import os

import numpy as np
from PIL import Image

SIZE = 1024
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'textures', 'container-wear.webp')


def unit(a):
    return np.clip(a, 0.0, 1.0)


def frequencies(across=1.0, down=1.0):
    fx = np.fft.fftfreq(SIZE)[None, :] * SIZE * across
    fy = np.fft.fftfreq(SIZE)[:, None] * SIZE * down
    return np.hypot(fx, fy)


def noise(random, slope, across=1.0, down=1.0):
    """Tiling noise with mean 0 and deviation 1; a larger slope is smoother, `down` above 1 draws it out downwards."""
    k = frequencies(across, down)
    k[0, 0] = 1.0
    field = np.fft.ifft2(np.fft.fft2(random.normal(size=(SIZE, SIZE))) / k ** slope).real
    return (field - field.mean()) / field.std()


def blur(a, across, down):
    """Tiling Gaussian blur, deviations in pixels."""
    fx = np.fft.fftfreq(SIZE)[None, :]
    fy = np.fft.fftfreq(SIZE)[:, None]
    return np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * np.pi ** 2 * ((fx * across) ** 2 + (fy * down) ** 2))).real


def make():
    random = np.random.default_rng(5)
    islands = noise(random, 1.35) + 0.8 * noise(random, 2.1)
    chips = unit(0.5 + 0.13 * islands)
    # rust weeps down from the worst chips; row 0 is the bottom of the square
    source = blur(unit((chips - 0.78) * 9), 1.2, 0)
    runs = np.zeros_like(source)
    carried = np.zeros(SIZE)
    for _ in range(2):
        for y in range(SIZE - 1, -1, -1):
            carried = np.maximum(carried * 0.990, source[y])
            runs[y] = carried
    runs = unit(blur(runs, 1.0, 3.0) * (0.75 + 0.25 * noise(random, 0.9, 1, 8)) + 0.16 * unit(noise(random, 1.0, 1, 12) - 0.6))
    scratches = np.zeros((SIZE, SIZE))
    for _ in range(200):
        length = int(random.exponential(70) + 12)
        x, y = random.uniform(0, SIZE, 2)
        angle = random.normal(0, 0.10) if random.random() < 0.75 else random.uniform(-1.4, 1.4)
        t = np.arange(length)
        xs = (x + t * np.cos(angle)).astype(int) % SIZE
        ys = (y + t * np.sin(angle) + np.cumsum(random.normal(0, 0.04, length))).astype(int) % SIZE
        strength = np.sin(np.pi * (t + 0.5) / length) ** 0.4 * random.uniform(0.25, 1) * (random.random(length) > 0.12)
        scratches[ys, xs] = np.maximum(scratches[ys, xs], strength)
    scratches = unit(blur(scratches, 0.55, 0.55) * 1.7)
    grime = np.clip(0.5 + 0.17 * (0.6 * noise(random, 1.1) + 0.8 * noise(random, 1.0, 1, 7)), 0.05, 1.0)
    return np.stack([chips, runs, scratches, grime], axis=-1)


if __name__ == '__main__':
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    Image.fromarray((make() * 255).astype('uint8'), 'RGBA').save(OUT, quality=62, alpha_quality=60, method=6, exact=True)
    print(OUT, os.path.getsize(OUT))
