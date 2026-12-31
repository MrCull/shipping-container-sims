"""Elevations of the trains' sides and ends, drawn with Pillow: livery, lettering, seams, louvres and bolts (#564)."""
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONTS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'fonts')
SS = 2  # drawn this much larger, then reduced


class Drawing:
    """A side seen square on, in metres: `box` = (left, right, bottom, top) as the viewer sees it, y up."""

    def __init__(self, box, px_per_m=96):
        self.a0, self.a1, self.y0, self.y1 = box
        self.k = px_per_m * SS
        size = (round((self.a1 - self.a0) * self.k), round((self.y1 - self.y0) * self.k))
        self.colour = Image.new('RGBA', size, (0, 0, 0, 0))
        self.relief = Image.new('L', size, 128)
        self.c = ImageDraw.Draw(self.colour)
        self.r = ImageDraw.Draw(self.relief)

    def q(self, a, y):
        return ((a - self.a0) * self.k, (self.y1 - y) * self.k)

    def _rect(self, a0, y0, a1, y1):
        p, q = self.q(min(a0, a1), max(y0, y1)), self.q(max(a0, a1), min(y0, y1))
        return [*p, *q]

    def fill(self, a0, y0, a1, y1, colour):
        self.c.rectangle(self._rect(a0, y0, a1, y1), fill=colour)

    def poly(self, points, colour):
        self.c.polygon([self.q(*p) for p in points], fill=colour)

    def raise_(self, a0, y0, a1, y1, m, r=0.0):
        """Raises (m > 0) or sinks a plate by `m` metres."""
        self.r.rounded_rectangle(self._rect(a0, y0, a1, y1), radius=r * self.k, fill=round(128 + m / 0.06 * 255))

    def seam(self, points, width=0.012, depth=0.008, dark='#00000090'):
        pts = [self.q(*p) for p in points]
        self.r.line(pts, fill=round(128 - depth / 0.06 * 255), width=max(1, round(width * self.k)))
        over = Image.new('RGBA', self.colour.size, (0, 0, 0, 0))
        ImageDraw.Draw(over).line(pts, fill=dark, width=max(1, round(width * 0.7 * self.k)))
        self.colour = Image.alpha_composite(self.colour, over)
        self.c = ImageDraw.Draw(self.colour)

    def door(self, a0, y0, a1, y1, hinges=0, latch=True):
        self.seam([(a0, y0), (a1, y0), (a1, y1), (a0, y1), (a0, y0)])
        for i in range(hinges):
            y = y0 + (y1 - y0) * (i + 0.5) / hinges
            self.raise_(a0 - 0.03, y - 0.05, a0 + 0.05, y + 0.05, 0.012)
        if latch:
            self.raise_(a1 - 0.12, (y0 + y1) / 2 - 0.06, a1 - 0.05, (y0 + y1) / 2 + 0.06, 0.014)

    def bolts(self, a0, y0, a1, y1, pitch=0.12, r=0.011):
        n = max(1, round(max(abs(a1 - a0), abs(y1 - y0)) / pitch))
        for i in range(n + 1):
            a, y = a0 + (a1 - a0) * i / n, y0 + (y1 - y0) * i / n
            p, q = self.q(a - r, y + r), self.q(a + r, y - r)
            self.r.ellipse([*p, *q], fill=150)

    def text(self, s, a, y, height, colour, font='Archivo-ExtraBold.ttf', anchor='mm', outline=None, stretch=1.0):
        """Capitals `height` metres tall."""
        f = ImageFont.truetype(os.path.join(FONTS, font), round(height * self.k / 0.7))
        box = f.getbbox(s, anchor='ls')
        pad = round(0.03 * self.k)
        img = Image.new('RGBA', (box[2] + 2 * pad, box[3] - box[1] + 2 * pad), (0, 0, 0, 0))
        ImageDraw.Draw(img).text((pad, pad - box[1]), s, font=f, fill=colour, anchor='ls', stroke_width=round(0.016 * self.k) if outline else 0, stroke_fill=outline)
        img = img.resize((max(1, round(img.width * stretch)), img.height), Image.LANCZOS)
        x, yy = self.q(a, y)
        left = {'l': x, 'm': x - img.width / 2, 'r': x - img.width}[anchor[0]]
        self.colour.alpha_composite(img, (max(0, round(left)), max(0, round(yy - img.height / 2))))
        self.c = ImageDraw.Draw(self.colour)

    def arrays(self):
        size = (self.colour.width // SS, self.colour.height // SS)
        # colour under transparent pixels follows the paint next to them, so no dark fringe appears
        c = np.asarray(self.colour.resize(size, Image.LANCZOS), dtype=np.float32) / 255
        h = np.asarray(self.relief.resize(size, Image.LANCZOS), dtype=np.float32)[..., None] / 255
        return c, np.concatenate([h, h, h, np.ones_like(h)], axis=2)

    def layer(self):
        """As `rail_kit.wear_material` takes it, with the box in the viewer's own direction."""
        return (*self.arrays(), (self.a0, self.a1, self.y0, self.y1))
