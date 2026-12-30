import { normalizeCharacter } from './character.js';
import { applyCanvasGrade, gradeParameters } from './grading.js';

const categories = { face: '角色脸', outfit: '服装', makeup: '妆容', scene: '场景', prop: '道具', pose: '姿势', part:'试穿部件' };
const paper = '#f4f3eb';
const ink = '#22271f';
const well = '#e6e6dc';
const lime = '#d6ee99';
const font = 'system-ui, "Microsoft YaHei", sans-serif';

async function readImage(src, name) {
  try {
    const url = new URL(src, location.href);
    if (!src || url.origin !== location.origin || !['http:', 'https:', 'blob:'].includes(url.protocol)) throw new Error();
    const response = await fetch(url, {
      mode: 'same-origin', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error();
    return await createImageBitmap(await response.blob());
  } catch {
    throw new Error(`无法读取「${name}」的图片，请重新选择素材后重试。`);
  }
}

function canvasAt(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function fill(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function photo(ctx, image, x, y, width, height, cover = false) {
  const scale = (cover ? Math.max : Math.min)(width / image.width, height / image.height);
  const w = image.width * scale, h = image.height * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h);
  ctx.restore();
}

function linesFor(ctx, value, maxWidth) {
  const lines = [];
  let line = '';
  for (const char of String(value || '').trim().replace(/\s+/g, ' ')) {
    if (line && ctx.measureText(line + char).width > maxWidth) {
      lines.push(line.trimEnd());
      line = '';
    }
    line += char;
  }
  if (line) lines.push(line.trimEnd());
  return lines;
}

function png(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('浏览器未能导出 PNG 图片。')), 'image/png');
  });
}

function selected(assets) {
  return assets.filter(asset => asset && Object.hasOwn(categories, asset.category));
}

/** Produce a fully local, lossless reference sheet with all selected images and complete names. */
export async function exportBoard(assets, { resultSrc = null, resultLabel = 'AI 试装结果', title = '当前造型', brief = '' } = {}) {
  const items = selected(assets);
  if (!items.length && !resultSrc) throw new Error('请先添加至少一项素材。');
  const width = 1440, margin = 60, gap = 24;
  const usable = width - 2 * margin;
  const columns = Math.max(1, Math.min(items.length, items.length === 4 ? 2 : 3));
  const cellWidth = (usable - gap * (columns - 1)) / columns;
  const cardImageHeight = columns === 3 ? 420 : 480;
  const canvas = canvasAt(width, 1);
  const ctx = canvas.getContext('2d');
  ctx.font = `600 52px ${font}`;
  const titleLines = linesFor(ctx, title || '当前造型', usable);
  ctx.font = `400 24px ${font}`;
  const briefLines = String(brief || '').split(/\r?\n/).flatMap(paragraph => linesFor(ctx, paragraph, usable));
  const briefHeight = briefLines.length ? 81 + briefLines.length * 37 : 0;
  ctx.font = `550 24px ${font}`;
  const rows = [];
  for (let i = 0; i < items.length; i += columns) {
    const cells = items.slice(i, i + columns).map(asset => ({
      asset, lines: linesFor(ctx, asset.name || '未命名素材', cellWidth - 40),
    }));
    rows.push({ cells, height: cardImageHeight + 72 + 34 * Math.max(...cells.map(cell => cell.lines.length)) });
  }
  const top = 116 + 66 * titleLines.length;
  const resultHeight = resultSrc ? 764 : 0;
  canvas.height = top + briefHeight + resultHeight + rows.reduce((sum, row) => sum + row.height + gap, 0) + 46;
  fill(ctx, paper, 0, 0, width, canvas.height);
  ctx.textBaseline = 'middle';
  fill(ctx, lime, margin, 41, 31, 11);
  ctx.fillStyle = ink;
  ctx.font = `700 21px ${font}`;
  ctx.fillText('FORME', margin + 45, 46);
  ctx.font = `500 20px ${font}`;
  ctx.fillText('造型搭配板', margin + 145, 46);
  ctx.textAlign = 'right';
  ctx.fillText(`${items.length} 项参考素材`, width - margin, 46);
  ctx.textAlign = 'left';
  ctx.font = `600 52px ${font}`;
  titleLines.forEach((line, index) => ctx.fillText(line, margin, 112 + index * 66));
  fill(ctx, '#b9bcae', margin, top - 20, usable, 1);
  let y = top;
  if (briefLines.length) {
    ctx.fillStyle = '#5a6351';
    ctx.font = `650 20px ${font}`;
    ctx.fillText('角色设定', margin, y + 12);
    ctx.fillStyle = ink;
    ctx.font = `400 24px ${font}`;
    briefLines.forEach((line, index) => ctx.fillText(line, margin, y + 52 + index * 37));
    y += briefHeight;
  }
  if (resultSrc) {
    fill(ctx, well, margin, y, usable, 712);
    const image = await readImage(resultSrc, 'AI 试装结果');
    try { photo(ctx, image, margin + 16, y + 16, usable - 32, 680); } finally { image.close(); }
    ctx.fillStyle = ink;
    ctx.font = `550 21px ${font}`;
    ctx.fillText(resultLabel, margin, y + 735);
    y += resultHeight;
  }
  for (const { cells, height } of rows) {
    for (const [index, { asset, lines }] of cells.entries()) {
      const x = margin + index * (cellWidth + gap);
      fill(ctx, '#fbfaf4', x, y, cellWidth, height);
      fill(ctx, well, x, y, cellWidth, cardImageHeight);
      const image = await readImage(asset.src, asset.name || categories[asset.category]);
      try { photo(ctx, image, x + 13, y + 13, cellWidth - 26, cardImageHeight - 26); } finally { image.close(); }
      ctx.fillStyle = '#5a6351';
      ctx.font = `500 18px ${font}`;
      ctx.fillText(categories[asset.category], x + 20, y + cardImageHeight + 28);
      ctx.fillStyle = ink;
      ctx.font = `550 24px ${font}`;
      lines.forEach((line, n) => ctx.fillText(line, x + 20, y + cardImageHeight + 65 + n * 34));
    }
    y += height + gap;
  }
  return png(canvas);
}

async function withImage(src, name, draw) {
  const image = await readImage(src, name);
  try { draw(image); } finally { image.close(); }
}

/** Compose a clean stage at its target resolution, keeping the camera anchored near the head. */
async function composeStage(width, height, { stageSrc, sceneSrc, resultSrc, character, grading, position }) {
  if (!stageSrc && !sceneSrc && !resultSrc) throw new Error('请先选择场景或可预览的试装图。');
  const canvas = canvasAt(width, height);
  const ctx = canvas.getContext('2d');
  const { modelFilter, backgroundFilter } = gradeParameters(grading, height / 900);
  fill(ctx, '#b2b3aa', 0, 0, width, height);
  if (sceneSrc) {
    ctx.filter = backgroundFilter;
    await withImage(sceneSrc, '试衣场景', image => photo(ctx, image, 0, 0, width, height, true));
  }
  ctx.filter = modelFilter;
  if (resultSrc) {
    await withImage(resultSrc, 'AI 试装结果', image => photo(ctx, image, 0, 0, width, height));
  } else if (stageSrc) {
    ctx.translate((position?.x || 0)*width,(position?.y || 0)*height);
    const c = normalizeCharacter(character);
    const zoom = { full:1, mid:1.52, portrait:2.45 }[c.framing];
    const scaleX = zoom;
    const scaleY = zoom;
    await withImage(stageSrc, '试装人物', image => {
      const fit = Math.min(width * .88 / image.width, height * .84 / image.height);
      const w = image.width * fit * scaleX;
      const h = image.height * fit * scaleY;
      const top = height * .068 + image.height * fit * .04 * (1 - scaleY);
      if (c.framing === 'full') {
        ctx.save();
        ctx.filter = 'none';
        ctx.translate(width / 2, top + h);
        ctx.scale(w * .43, height * .015);
        const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        shadow.addColorStop(0, 'rgba(25,27,20,.37)');
        shadow.addColorStop(1, 'rgba(25,27,20,0)');
        ctx.fillStyle = shadow;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      }
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, (width - w) / 2, top, w, h);
    });
  }
  ctx.filter = 'none';
  return applyCanvasGrade(canvas, grading);
}

/** Export an approved look with face, outfit and prop reference thumbnails. */
export async function exportCharacterSheet({
  approvedSrc, lookName = '已定稿造型', characterName = '角色',
  faceSrc = null, outfitSrc = null, propSrc = null,
  faceName = '角色脸', outfitName = '服装', propName = '道具', note = '',
} = {}) {
  if (!approvedSrc) throw new Error('请先选定一套定稿造型再导出角色设定。');
  const width = 1440, margin = 60, gap = 24;
  const usable = width - 2 * margin;
  const canvas = canvasAt(width, 1);
  const ctx = canvas.getContext('2d');
  ctx.font = `600 48px ${font}`;
  const titleLines = linesFor(ctx, characterName + ' · ' + lookName, usable);
  ctx.font = `400 22px ${font}`;
  const noteLines = String(note || '').split(/\r?\n/).flatMap(paragraph => linesFor(ctx, paragraph, usable));
  const top = 116 + 62 * titleLines.length;
  const heroHeight = 820;
  const stripTop = top + heroHeight + 36;
  const stripHeight = 280;
  const noteHeight = noteLines.length ? 48 + noteLines.length * 34 : 0;
  canvas.height = stripTop + stripHeight + noteHeight + 56;
  fill(ctx, paper, 0, 0, width, canvas.height);
  ctx.textBaseline = 'middle';
  fill(ctx, lime, margin, 41, 31, 11);
  ctx.fillStyle = ink;
  ctx.font = `700 21px ${font}`;
  ctx.fillText('FORME', margin + 45, 46);
  ctx.font = `500 20px ${font}`;
  ctx.fillText('角色定装设定', margin + 145, 46);
  ctx.textAlign = 'right';
  ctx.fillText('已定稿', width - margin, 46);
  ctx.textAlign = 'left';
  ctx.font = `600 48px ${font}`;
  titleLines.forEach((line, index) => ctx.fillText(line, margin, 112 + index * 62));
  fill(ctx, '#b9bcae', margin, top - 20, usable, 1);
  fill(ctx, well, margin, top, usable, heroHeight);
  await withImage(approvedSrc, lookName, image => photo(ctx, image, margin + 18, top + 18, usable - 36, heroHeight - 36));
  const refs = [
    { src: faceSrc, label: '脸部', name: faceName },
    { src: outfitSrc, label: '服装', name: outfitName },
    { src: propSrc, label: '道具', name: propName },
  ];
  const cell = (usable - gap * 2) / 3;
  for (const [index, ref] of refs.entries()) {
    const x = margin + index * (cell + gap);
    fill(ctx, '#fbfaf4', x, stripTop, cell, stripHeight);
    fill(ctx, well, x, stripTop, cell, 196);
    if (ref.src) {
      try { await withImage(ref.src, ref.name, image => photo(ctx, image, x + 12, stripTop + 12, cell - 24, 172)); }
      catch { /* Keep the labeled well when a reference image is missing. */ }
    }
    ctx.fillStyle = '#5a6351';
    ctx.font = `500 18px ${font}`;
    ctx.fillText(ref.label, x + 16, stripTop + 222);
    ctx.fillStyle = ink;
    ctx.font = `550 22px ${font}`;
    ctx.fillText(ref.name || '未选择', x + 16, stripTop + 252);
  }
  if (noteLines.length) {
    const y = stripTop + stripHeight + 28;
    ctx.fillStyle = '#5a6351';
    ctx.font = `650 18px ${font}`;
    ctx.fillText('审看备注', margin, y);
    ctx.fillStyle = ink;
    ctx.font = `400 22px ${font}`;
    noteLines.forEach((line, index) => ctx.fillText(line, margin, y + 36 + index * 34));
  }
  return png(canvas);
}

export async function exportStage(options = {}) {
  return png(await composeStage(3840, 2160, options));
}

export async function exportFittingGuide(options) {
  return png(await composeStage(900, 1200, {...options,resultSrc:null,character:{...options.character,framing:'full'}}));
}

/** Use the stage composition for previewable looks and retain a reference collage for other looks. */
export async function lookThumbnail(assets, options = {}) {
  const width = 480, height = 516;
  if (options.stageSrc || options.resultSrc) return png(await composeStage(width, height, options));
  const items = selected(assets);
  if (!items.length) throw new Error('请先添加至少一项素材。');
  const canvas = canvasAt(width, height);
  const ctx = canvas.getContext('2d');
  fill(ctx, well, 0, 0, width, height);
  const columns = Math.min(2, items.length);
  const rows = Math.ceil(items.length / columns);
  const gap = 8, pad = 12;
  const w = (width - 2 * pad - (columns - 1) * gap) / columns;
  const h = (height - 2 * pad - (rows - 1) * gap) / rows;
  for (const [index, asset] of items.entries()) {
    const x = pad + (index % columns) * (w + gap);
    const y = pad + Math.floor(index / columns) * (h + gap);
    fill(ctx, paper, x, y, w, h);
    await withImage(asset.src, asset.name || categories[asset.category],
      image => photo(ctx, image, x + 5, y + 5, w - 10, h - 10));
  }
  return png(canvas);
}
