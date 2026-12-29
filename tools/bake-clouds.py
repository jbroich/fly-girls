"""Bakes the clouds: grows them from spheres, lights the volume from six sides and stores the picture.

    python3 tools/bake-clouds.py [atlas file] [scale]

Needs numpy and Pillow. The atlas has eight clouds in two rows. The upper half holds the light that
reaches the eye from the right, the left and above, the lower half from below, from the front and from
behind. The shader mixes the six for any position of the sun, so one atlas serves day, storm and night.
The values are square roots, because eight bits are too coarse for the dark side otherwise.
"""
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

CELL_WIDTH, CELL_HEIGHT, DEPTH = 512, 384, 208
COLUMNS = 4
VIEW_EXTINCTION = 46.0
# Light that was scattered often gets deeper into the cloud. The second pair stands for that light.
LIGHT_EXTINCTIONS = ((19.0, 0.62), (4.2, 0.38))

CLOUDS = [
    dict(seed=61, base=6, spread=0.72, radius=0.3, levels=(7, 6, 4), rise=1.0, storeys=3, tower=0.24),
    dict(seed=14, base=7, spread=0.88, radius=0.27, levels=(7, 6, 4), rise=0.95, storeys=2, tower=0.33, lean=-0.4),
    dict(seed=29, base=7, spread=0.9, radius=0.26, levels=(7, 6, 4), rise=0.95, storeys=2, tower=0.3, lean=0.35),
    dict(seed=31, base=4, spread=0.42, radius=0.32, levels=(7, 6, 4), rise=0.9, storeys=1, tower=0.3),
    dict(seed=48, base=9, spread=0.98, radius=0.25, levels=(6, 5, 4), rise=0.8, storeys=0, tower=0.1),
    dict(seed=53, base=4, spread=0.4, radius=0.24, levels=(7, 5, 4), rise=0.7, storeys=0, tower=0.1),
    dict(seed=67, base=7, spread=0.8, radius=0.2, levels=(5, 5, 3), rise=0.7, storeys=1, tower=0.12, wisp=0.085, softness=0.17),
    dict(seed=73, base=12, spread=1.0, radius=0.17, levels=(5, 4, 0), rise=0.4, storeys=0, tower=0.02, wisp=0.07, softness=0.24),
]


def interpolate_noise(random, shape, cells):
    """Smooth noise between about -1 and 1 with the given number of cells per height of the picture."""
    grid = None
    weights = []
    for size in shape:
        count = max(2, int(round(cells * size / shape[0])))
        places = np.linspace(0, count, size, endpoint=False, dtype=np.float32)
        first = places.astype(int)
        share = places - first
        weight = np.zeros((size, count + 3), np.float32)
        rows = np.arange(size)
        weight[rows, first] = (1 - share) ** 3 / 6
        weight[rows, first + 1] = (3 * share**3 - 6 * share**2 + 4) / 6
        weight[rows, first + 2] = (-3 * share**3 + 3 * share**2 + 3 * share + 1) / 6
        weight[rows, first + 3] = share**3 / 6
        weights.append(weight)
    grid = random.normal(size=[weight.shape[1] for weight in weights]).astype(np.float32)
    for weight in weights:
        grid = np.tensordot(grid, weight, axes=(0, 1))
    return grid * 1.9


def grow_spheres(random, kind, half_width, half_depth):
    spheres = []

    def add(center, radius):
        margin = 0.07
        if abs(center[0]) + radius > half_width - margin or center[1] + radius > 2 - margin or abs(center[2]) + radius > half_depth - 0.02:
            return False
        spheres.append((*center, radius))
        return True

    # Every storey is narrower than the one below, as real clouds climb.
    parents = []
    for storey in range(kind["storeys"] + 1):
        count = max(1, kind["base"] - storey * 2)
        for index in range(count):
            share = 0 if count == 1 else index / (count - 1) * 2 - 1
            narrow = kind["spread"] * 0.62**storey
            x = share * narrow + kind.get("lean", 0) * (kind["spread"] - narrow) + random.normal() * 0.03
            middle = max(0, 1 - abs(share - kind.get("lean", 0) * 0.5) ** 1.6)
            radius = kind["radius"] * (0.55 + 0.5 * middle) * random.uniform(0.85, 1.12) * 0.94**storey
            y = 0.12 + radius * 0.55 + storey * kind["tower"] + middle * 0.12 * random.uniform(0.4, 1)
            center = np.array([x, y, random.normal() * 0.06])
            while not add(center, radius) and radius > 0.05:
                radius *= 0.92
            parents.append((center, radius))
    for count in kind["levels"]:
        children = []
        for center, radius in parents:
            for _ in range(count):
                direction = random.normal(size=3)
                direction[1] = abs(direction[1]) * kind["rise"] + 0.1
                direction[2] = direction[2] * 0.8 + 0.25
                direction /= np.linalg.norm(direction)
                size = radius * random.uniform(0.38, 0.66)
                place = center + direction * radius * random.uniform(0.78, 0.98)
                if add(place, size):
                    children.append((place, size))
        parents = children
    return spheres


def build_density(kind, scale):
    random = np.random.default_rng(kind["seed"])
    height, width, depth = int(CELL_HEIGHT * scale), int(CELL_WIDTH * scale), int(DEPTH * scale)
    step = 2 / height
    ys = (np.arange(height, dtype=np.float32) + 0.5) * step
    xs = (np.arange(width, dtype=np.float32) + 0.5 - width / 2) * step
    zs = (np.arange(depth, dtype=np.float32) + 0.5 - depth / 2) * step
    blend = 0.01
    total = np.full((height, width, depth), np.exp(-0.17 / blend), np.float32)
    for x, y, z, radius in grow_spheres(random, kind, width * step / 2, depth * step / 2):
        reach = radius + 0.14
        ranges = [slice(*np.searchsorted(axis, (center - reach, center + reach))) for axis, center in ((ys, y), (xs, x), (zs, z))]
        distance = np.sqrt((ys[ranges[0], None, None] - y) ** 2 + (xs[None, ranges[1], None] - x) ** 2 + (zs[None, None, ranges[2]] - z) ** 2) - radius
        total[tuple(ranges)] += np.exp(np.clip(-distance / blend, -30, 40))
    distance = -blend * np.log(total)
    del total
    wisp = kind.get("wisp", 0.024)
    # The absolute value makes round bulges with sharp valleys between them.
    for cells, strength in ((7, 1.0), (15, 0.62), (31, 0.36), (64, 0.2)):
        if cells * 2 < height:
            distance += (np.abs(interpolate_noise(random, distance.shape, cells)) - 0.45) * strength * wisp
    # A cloud ends below in torn shreds.
    ragged = 0.13 + 0.05 * interpolate_noise(random, (height, width, depth), 5)
    softness = kind.get("softness", 0.055)
    density = np.clip(-distance / softness, 0, 1)
    del distance
    density *= density * (3 - 2 * density) if "wisp" not in kind else density
    density *= np.clip((ys[:, None, None] - ragged) / 0.16, 0, 1) ** 1.4
    # Nothing may touch the border of the picture.
    edge = np.clip((width * step / 2 - np.abs(xs)) / 0.08, 0, 1)
    density *= edge[None, :, None] * np.clip((2 - ys) / 0.08, 0, 1)[:, None, None]
    return density[::-1].copy(), step  # the first row is on top, as in a picture


def soften(light, strength):
    """Light spreads a little on every step through the cloud, which makes it look milky."""
    result = light * (1 - strength)
    for axis in (0, 1):
        padded = np.pad(light, [(1, 1) if side == axis else (0, 0) for side in (0, 1)], mode="edge")
        lower = [slice(None), slice(None)]
        upper = [slice(None), slice(None)]
        lower[axis], upper[axis] = slice(0, -2), slice(2, None)
        result += (padded[tuple(lower)] + padded[tuple(upper)]) * (strength / 4)
    return result


def light_cloud(density, step):
    optical = density * (VIEW_EXTINCTION * step)
    # The viewer is at the end of the third axis.
    behind = np.cumsum(optical[:, :, ::-1], axis=2)[:, :, ::-1]
    seen = np.exp(-(behind - optical)) * (1 - np.exp(-optical))
    alpha = 1 - np.exp(-behind[:, :, 0])
    del behind, optical
    channels = []
    for axis, is_reversed in ((1, True), (1, False), (0, False), (0, True), (2, True), (2, False)):
        picture = np.zeros(density.shape[:2], np.float32)
        slices = np.moveaxis(density, axis, 0)
        seen_slices = np.moveaxis(seen, axis, 0)
        order = range(slices.shape[0] - 1, -1, -1) if is_reversed else range(slices.shape[0])
        for extinction, weight in LIGHT_EXTINCTIONS:
            light = np.full(slices.shape[1:], weight, np.float32)
            for index in order:
                part = light * seen_slices[index]
                if axis == 1:
                    picture[:, index] += part.sum(axis=1)
                elif axis == 0:
                    picture[index] += part.sum(axis=1)
                else:
                    picture += part
                light = soften(light * np.exp(slices[index] * (-extinction * step)), 0.5)
        channels.append(picture / np.maximum(alpha, 1e-4))
    return np.stack(channels, axis=2), alpha


def fill_hidden(colors, alpha):
    """Continues the colors into the invisible area, so that neither compression nor mipmaps bring in black."""
    levels = [(colors * alpha[..., None], alpha)]
    while min(levels[-1][1].shape) % 2 == 0 and min(levels[-1][1].shape) > 2:
        color, weight = levels[-1]
        height, width = weight.shape[0] // 2, weight.shape[1] // 2
        levels.append((color.reshape(height, 2, width, 2, -1).mean(axis=(1, 3)), weight.reshape(height, 2, width, 2).mean(axis=(1, 3))))
    color, weight = levels[-1]
    filled = np.where(weight[..., None] > 1e-3, color / np.maximum(weight, 1e-3)[..., None], color.sum(axis=(0, 1)) / max(weight.sum(), 1e-3))
    for color, weight in reversed(levels[:-1]):
        coarse = filled.repeat(2, axis=0).repeat(2, axis=1)
        share = np.clip(weight * 8, 0, 1)[..., None]
        filled = coarse * (1 - share) + color / np.maximum(weight, 1e-3)[..., None] * share
    return filled


def bake(arguments):
    kind, scale = arguments
    density, step = build_density(kind, scale)
    colors, alpha = light_cloud(density, step)
    return fill_hidden(colors, alpha), alpha


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else "src/client/assets/clouds.webp"
    scale = float(sys.argv[2]) if len(sys.argv) > 2 else 1
    with ProcessPoolExecutor(4) as pool:
        baked = list(pool.map(bake, [(kind, scale) for kind in CLOUDS]))
    height, width = baked[0][1].shape
    rows = -(-len(baked) // COLUMNS)
    atlas = np.zeros((height * rows * 2, width * COLUMNS, 4), np.float32)
    for index, (colors, alpha) in enumerate(baked):
        row, column = divmod(index, COLUMNS)
        for half in (0, 1):
            top = (half * rows + row) * height
            cell = atlas[top:top + height, column * width:(column + 1) * width]
            cell[..., :3] = np.sqrt(np.clip(colors[..., half * 3:half * 3 + 3], 0, 1))
            cell[..., 3] = alpha
    Image.fromarray((atlas * 255 + 0.5).astype(np.uint8), "RGBA").save(target, quality=90, method=6, exact=True)


if __name__ == "__main__":
    main()
