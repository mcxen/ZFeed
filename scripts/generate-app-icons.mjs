import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const require = createRequire(import.meta.url);
const { APP_ICONS } = require('../plugins/app-icon.config.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imagesDirectory = path.join(root, 'src/assets/images');
const outputDirectory = path.join(imagesDirectory, 'app-icons');
const variantSize = 1024;
const baseAssetSize = 192;
// Android guarantees that only the centered 66x66 area of a 108x108
// adaptive-icon layer survives every OEM mask: (108 - 66) / 2 = 21.
const androidAdaptiveSafeInset = 21 / 108;

const STROKE_WIDTH = 8.4;

function cubicPoint(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return [
    mt2 * mt * p0[0] +
      3 * mt2 * t * p1[0] +
      3 * mt * t2 * p2[0] +
      t2 * t * p3[0],
    mt2 * mt * p0[1] +
      3 * mt2 * t * p1[1] +
      3 * mt * t2 * p2[1] +
      t2 * t * p3[1],
  ];
}

function quadPoint(p0, p1, p2, t) {
  const mt = 1 - t;
  return [
    mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
    mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1],
  ];
}

function samplePolyline(segments, steps = 40) {
  const points = [];
  for (const seg of segments) {
    if (seg.type === 'line') {
      if (points.length === 0) points.push(seg.p0);
      points.push(seg.p1);
    } else if (seg.type === 'quad') {
      for (let i = 0; i <= steps; i += 1) {
        if (i === 0 && points.length > 0) continue;
        points.push(quadPoint(seg.p0, seg.p1, seg.p2, i / steps));
      }
    } else if (seg.type === 'cubic') {
      for (let i = 0; i <= steps; i += 1) {
        if (i === 0 && points.length > 0) continue;
        points.push(cubicPoint(seg.p0, seg.p1, seg.p2, seg.p3, i / steps));
      }
    }
  }
  return points;
}

// 古籍玉箸小篆「知」（左「矢」右「口」），在 192×192 画布中严格居中且落于 Android 安全区内
const XIAO_ZHUAN_ZHI_STROKES = [
  // 矢 - 箭镞左右双翼
  [
    {
      type: 'cubic',
      p0: [52, 67],
      p1: [58, 60],
      p2: [65, 52],
      p3: [70, 44],
    },
    {
      type: 'cubic',
      p0: [70, 44],
      p1: [75, 52],
      p2: [82, 60],
      p3: [88, 67],
    },
  ],
  // 矢 - 中横（玉箸微拱）
  [
    {
      type: 'quad',
      p0: [48, 86],
      p1: [70, 83],
      p2: [92, 86],
    },
  ],
  // 矢 - 中竖接左下撇足
  [
    { type: 'line', p0: [70, 46], p1: [70, 100] },
    {
      type: 'cubic',
      p0: [70, 100],
      p1: [70, 118],
      p2: [62, 134],
      p3: [50, 146],
    },
  ],
  // 矢 - 右下捺足
  [
    {
      type: 'cubic',
      p0: [70, 100],
      p1: [70, 118],
      p2: [78, 134],
      p3: [90, 146],
    },
  ],
  // 口 - 玉箸杯形环抱（平顶微拱，圆肩收底）
  [
    {
      type: 'quad',
      p0: [108, 88],
      p1: [125, 83],
      p2: [142, 88],
    },
    { type: 'line', p0: [142, 88], p1: [142, 110] },
    {
      type: 'cubic',
      p0: [142, 110],
      p1: [142, 126],
      p2: [135, 134],
      p3: [125, 134],
    },
    {
      type: 'cubic',
      p0: [125, 134],
      p1: [115, 134],
      p2: [108, 126],
      p3: [108, 110],
    },
    { type: 'line', p0: [108, 110], p1: [108, 88] },
  ],
];

const SAMPLED_STROKES = XIAO_ZHUAN_ZHI_STROKES.map((stroke) =>
  samplePolyline(stroke),
);

const XIAO_ZHUAN_ZHI_SVG_PATHS = [
  '  <path d="M52 67 C58 60, 65 52, 70 44 C75 52, 82 60, 88 67" stroke="white" stroke-width="8.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  '  <path d="M48 86 Q70 83, 92 86" stroke="white" stroke-width="8.4" stroke-linecap="round" fill="none"/>',
  '  <path d="M70 46 L70 100 C70 118, 62 134, 50 146" stroke="white" stroke-width="8.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  '  <path d="M70 100 C70 118, 78 134, 90 146" stroke="white" stroke-width="8.4" stroke-linecap="round" fill="none"/>',
  '  <path d="M108 88 Q125 83, 142 88 L142 110 C142 126, 135 134, 125 134 C115 134, 108 126, 108 110 Z" stroke="white" stroke-width="8.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
].join('\n');

function parseHex(hex) {
  const normalized = hex.replace('#', '');
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
    a: 255,
  };
}

function mixColor(left, right, amount) {
  return {
    r: Math.round(left.r + (right.r - left.r) * amount),
    g: Math.round(left.g + (right.g - left.g) * amount),
    b: Math.round(left.b + (right.b - left.b) * amount),
    a: 255,
  };
}

function positionInDirection(pattern, x, y) {
  const [startX, startY] = pattern.start;
  const [endX, endY] = pattern.end;
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  return Math.max(
    0,
    Math.min(
      1,
      ((x - startX) * deltaX + (y - startY) * deltaY) /
        (deltaX * deltaX + deltaY * deltaY),
    ),
  );
}

function colorAtPosition(icon, x, y) {
  if (icon.bands) {
    const progress = positionInDirection(icon.bands, x, y);
    const index = Math.min(
      Math.floor(progress * icon.bands.colors.length),
      icon.bands.colors.length - 1,
    );
    return parseHex(icon.bands.colors[index]);
  }
  if (!icon.gradient) return parseHex(icon.color);
  const progress = positionInDirection(icon.gradient, x, y);
  const colors = icon.gradient.colors.map(parseHex);
  const scaled = progress * (colors.length - 1);
  const leftIndex = Math.min(Math.floor(scaled), colors.length - 2);
  return mixColor(colors[leftIndex], colors[leftIndex + 1], scaled - leftIndex);
}

function blendPixel(image, x, y, color, alpha) {
  if (alpha <= 0) return;
  const clamped = Math.max(0, Math.min(1, alpha));
  const offset = (y * image.width + x) * 4;
  if (image.colorType === 6 && image.data[offset + 3] === 0) {
    image.data[offset] = color.r;
    image.data[offset + 1] = color.g;
    image.data[offset + 2] = color.b;
    image.data[offset + 3] = Math.round(255 * clamped);
    return;
  }
  const inv = 1 - clamped;
  image.data[offset] = Math.round(image.data[offset] * inv + color.r * clamped);
  image.data[offset + 1] = Math.round(
    image.data[offset + 1] * inv + color.g * clamped,
  );
  image.data[offset + 2] = Math.round(
    image.data[offset + 2] * inv + color.b * clamped,
  );
  if (image.colorType === 6) {
    image.data[offset + 3] = Math.round(
      image.data[offset + 3] + (255 - image.data[offset + 3]) * clamped,
    );
  } else {
    image.data[offset + 3] = 255;
  }
}

function setPixel(image, x, y, color) {
  const offset = (y * image.width + x) * 4;
  image.data[offset] = color.r;
  image.data[offset + 1] = color.g;
  image.data[offset + 2] = color.b;
  image.data[offset + 3] = color.a;
}

function makeBackground(icon, size, safeInset = 0, colorType = 2, radius = 0) {
  const image = new PNG({ width: size, height: size, colorType });
  const safeSize = 1 - safeInset * 2;
  const r = (radius * size) / 192;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const safeX = (x / size - safeInset) / safeSize;
      const safeY = (y / size - safeInset) / safeSize;
      const color = colorAtPosition(icon, safeX, safeY);
      if (r <= 0) {
        setPixel(image, x, y, color);
      } else {
        const right = size - 1;
        const bottom = size - 1;
        const cx = Math.max(r, Math.min(x, right - r));
        const cy = Math.max(r, Math.min(y, bottom - r));
        const dist = Math.hypot(x - cx, y - cy);
        const alpha = Math.max(0, Math.min(1, r + 0.5 - dist));
        if (alpha > 0) {
          setPixel(image, x, y, { ...color, a: Math.round(255 * alpha) });
        } else {
          setPixel(image, x, y, { r: 0, g: 0, b: 0, a: 0 });
        }
      }
    }
  }

  return image;
}

function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = Math.max(
    0,
    Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq),
  );
  const cx = ax + t * abx;
  const cy = ay + t * aby;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

function paintXiaozhuanZhi(image, size) {
  const scale = size / 192;
  const white = { r: 255, g: 255, b: 255, a: 255 };
  const halfStroke = STROKE_WIDTH * 0.5 * scale;
  const scaledStrokes = SAMPLED_STROKES.map((points) =>
    points.map(([x, y]) => [x * scale, y * scale]),
  );

  const minX = Math.max(0, Math.floor(40 * scale));
  const maxX = Math.min(size - 1, Math.ceil(152 * scale));
  const minY = Math.max(0, Math.floor(36 * scale));
  const maxY = Math.min(size - 1, Math.ceil(156 * scale));

  for (let y = minY; y <= maxY; y += 1) {
    const py = y + 0.5;
    for (let x = minX; x <= maxX; x += 1) {
      const px = x + 0.5;
      let minDistSq = Number.POSITIVE_INFINITY;
      for (const stroke of scaledStrokes) {
        for (let i = 0; i < stroke.length - 1; i += 1) {
          const dSq = pointToSegmentDistSq(
            px,
            py,
            stroke[i][0],
            stroke[i][1],
            stroke[i + 1][0],
            stroke[i + 1][1],
          );
          if (dSq < minDistSq) minDistSq = dSq;
        }
      }
      const dist = Math.sqrt(minDistSq) - halfStroke;
      const coverage = Math.max(0, Math.min(1, 0.5 - dist));
      if (coverage > 0) {
        blendPixel(image, x, y, white, coverage);
      }
    }
  }
}

function makeIcon(icon, size = variantSize, colorType = 2, radius = 0) {
  const image = makeBackground(icon, size, 0, colorType, radius);
  paintXiaozhuanZhi(image, size);
  return PNG.sync.write(image, { colorType });
}

function makeTransparentForeground(size = baseAssetSize) {
  const image = new PNG({ width: size, height: size, colorType: 6 });
  image.data.fill(0);
  paintXiaozhuanZhi(image, size);
  return PNG.sync.write(image, { colorType: 6 });
}

function makeSvg(icon, options = {}) {
  const { size = 1024, radius = 0, includeSymbol = true } = options;
  const rxAttr = radius > 0 ? ` rx="${radius}"` : '';
  let background = '';
  if (icon) {
    if (icon.gradient) {
      background = `<defs>
    <linearGradient id="background" x1="${icon.gradient.start[0]}" y1="${icon.gradient.start[1]}" x2="${icon.gradient.end[0]}" y2="${icon.gradient.end[1]}">
${icon.gradient.colors
  .map(
    (color, index) =>
      `      <stop offset="${index / (icon.gradient.colors.length - 1)}" stop-color="${color}"/>`,
  )
  .join('\n')}
    </linearGradient>
  </defs>
  <rect width="192" height="192"${rxAttr} fill="url(#background)"/>`;
    } else if (icon.bands) {
      const stops = icon.bands.colors.flatMap((color, index, colors) => {
        const start = index / colors.length;
        const end = (index + 1) / colors.length;
        return [
          `      <stop offset="${start}" stop-color="${color}"/>`,
          `      <stop offset="${end}" stop-color="${color}"/>`,
        ];
      });
      background = `<defs>
    <linearGradient id="background" x1="${icon.bands.start[0]}" y1="${icon.bands.start[1]}" x2="${icon.bands.end[0]}" y2="${icon.bands.end[1]}">
${stops.join('\n')}
    </linearGradient>
  </defs>
  <rect width="192" height="192"${rxAttr} fill="url(#background)"/>`;
    } else {
      background = `<rect width="192" height="192"${rxAttr} fill="${icon.color}"/>`;
    }
  }
  const parts = [background, includeSymbol ? XIAO_ZHUAN_ZHI_SVG_PATHS : '']
    .filter(Boolean)
    .join('\n');
  return `<svg width="${size}" height="${size}" viewBox="0 0 192 192" fill="none" xmlns="http://www.w3.org/2000/svg">
${parts}
</svg>
`;
}

await mkdir(outputDirectory, { recursive: true });
await Promise.all(
  APP_ICONS.map(async (icon) => {
    const writes = [
      writeFile(
        path.join(outputDirectory, `${icon.id}.png`),
        makeIcon(icon, variantSize, 2, 0),
      ),
      writeFile(
        path.join(outputDirectory, `${icon.id}.svg`),
        makeSvg(icon, { size: variantSize }),
      ),
    ];
    if (icon.gradient || icon.bands) {
      writes.push(
        writeFile(
          path.join(outputDirectory, `${icon.id}-background.png`),
          PNG.sync.write(
            makeBackground(icon, variantSize, androidAdaptiveSafeInset, 2, 0),
            { colorType: 2 },
          ),
        ),
      );
    }
    await Promise.all(writes);
  }),
);

const defaultIcon = APP_ICONS[0];
const roundedIconPng = makeIcon(defaultIcon, baseAssetSize, 6, 42);
const roundedIconSvg = makeSvg(defaultIcon, {
  size: baseAssetSize,
  radius: 42,
});
const foregroundPng = makeTransparentForeground(baseAssetSize);
const foregroundSvg = makeSvg(null, { size: baseAssetSize });
const backgroundPng = PNG.sync.write(
  makeBackground(defaultIcon, baseAssetSize, 0, 6, 42),
  { colorType: 6 },
);
const backgroundSvg = makeSvg(defaultIcon, {
  size: baseAssetSize,
  radius: 42,
  includeSymbol: false,
});

await Promise.all([
  writeFile(path.join(imagesDirectory, 'icon.png'), roundedIconPng),
  writeFile(path.join(imagesDirectory, 'icon.svg'), roundedIconSvg),
  writeFile(path.join(imagesDirectory, 'favicon.png'), roundedIconPng),
  writeFile(path.join(imagesDirectory, 'favicon.svg'), roundedIconSvg),
  writeFile(path.join(imagesDirectory, 'splash-icon.png'), roundedIconPng),
  writeFile(path.join(imagesDirectory, 'splash-icon.svg'), roundedIconSvg),
  writeFile(
    path.join(imagesDirectory, 'android-icon-foreground.png'),
    foregroundPng,
  ),
  writeFile(
    path.join(imagesDirectory, 'android-icon-foreground.svg'),
    foregroundSvg,
  ),
  writeFile(
    path.join(imagesDirectory, 'android-icon-monochrome.png'),
    foregroundPng,
  ),
  writeFile(
    path.join(imagesDirectory, 'android-icon-monochrome.svg'),
    foregroundSvg,
  ),
  writeFile(
    path.join(imagesDirectory, 'android-icon-background.png'),
    backgroundPng,
  ),
  writeFile(
    path.join(imagesDirectory, 'android-icon-background.svg'),
    backgroundSvg,
  ),
]);

console.log(
  `Generated ${APP_ICONS.length} ZFeed Xiaozhuan app icon variants and base assets in ${imagesDirectory}`,
);
