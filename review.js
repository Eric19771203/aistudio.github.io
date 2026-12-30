import { seed, initialState } from './catalog.js';
import { icon } from './icons.js';
import { normalizeCharacter } from './character.js';
import { normalizeGrade } from './grading.js';
import {
  saveLook, updateLookReview, saveRender, loadRender, writeSetting, readSetting,
  normalizeLookReview, isDemoRecord, deleteLook, deleteRender, deleteSetting, listSettings,
  listLookRecords, readLookRecord, commitReviewWrites,
} from './library.js';
import { listFittingJobs, persistFittingJob, deleteFittingJob } from './fitting-jobs.js';
import { exportCharacterSheet } from './board.js';
import { loadMirror, mirrorForLook, mirrorImage } from './mirror.js';

const STATUS = { pending: '待审', rework: '需修改', approved: '已定稿' };
const FILTERS = [['all', '全部'], ['pending', '待审'], ['rework', '需修改'], ['approved', '已定稿']];
const PARTS = [['face', '脸部'], ['outfit', '服装'], ['prop', '道具'], ['overall', '整体气质']];
const STATUSES = new Set(['pending', 'rework', 'approved']);
const DEMO_LOOKS = [
  { id: 'demo-look-linxu-approved', name: '示例 · 林序 · 城市机能定稿', face: 'face-1', outfit: 'look-1', scene: 'scene-1', prop: null, status: 'approved', character: { name: '林序', age: 23, city: '上海' }, checks: { face: 'match', outfit: 'match', prop: 'match', overall: 'match' } },
  { id: 'demo-look-linxu-cream', name: '示例 · 林序 · 奶油廓形', face: 'face-1', outfit: 'look-2', scene: 'scene-1', prop: 'prop-1', status: 'pending', character: { name: '林序', age: 23, city: '上海' } },
  { id: 'demo-look-linxu-suit', name: '示例 · 林序 · 炭黑西装', face: 'face-1', outfit: 'look-6', scene: 'scene-2', prop: 'prop-2', status: 'pending', character: { name: '林序', age: 23, city: '上海' } },
  { id: 'demo-look-linxu-denim', name: '示例 · 林序 · 丹宁长裙', face: 'face-1', outfit: 'look-4', scene: 'scene-1', prop: null, status: 'rework', character: { name: '林序', age: 23, city: '上海' }, note: '裙摆长度与定稿角色设定不一致。', checks: { face: 'match', outfit: 'deviate', prop: 'match', overall: 'deviate' } },
  { id: 'demo-look-shenyan-blue', name: '示例 · 沈言 · 雾蓝套装', face: 'face-2', outfit: 'look-5', scene: 'scene-2', prop: 'prop-1', status: 'pending', character: { name: '沈言', age: 26, city: '杭州' } },
  { id: 'demo-look-shenyan-knit', name: '示例 · 沈言 · 学院针织', face: 'face-2', outfit: 'look-8', scene: 'scene-1', prop: null, status: 'pending', character: { name: '沈言', age: 26, city: '杭州' } },
];

const catalogById = id => seed.find(item => item.id === id);
const sheetKey = characterId => 'review-sheet:' + characterId;

function node(tag, className = '', text = '') {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}
function button(className, label, action) {
  const element = node('button', className, label);
  element.type = 'button';
  element.onclick = action;
  return element;
}
function photo(src, alt = '') {
  const image = new Image();
  image.src = src || '';
  image.alt = alt;
  return image;
}

async function blobFromSrc(src) {
  const response = await fetch(src);
  if (!response.ok) throw new Error('无法读取示例图片。');
  return response.blob();
}

function downloadBlob(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

function slotName(context, id, fallback) {
  return context.lookup(id)?.name || catalogById(id)?.name || fallback;
}

function reviewOf(record) {
  return normalizeLookReview(record);
}

async function ensureCharacterId(kind, record, state) {
  if (record.characterId) return record.characterId;
  if (state?.slots?.face) return state.slots.face;
  const generated = 'char-' + crypto.randomUUID();
  if (kind === 'look') await updateLookReview(record.id, { characterId: generated });
  else await persistFittingJob({ ...record, characterId: generated });
  record.characterId = generated;
  return generated;
}

function lookPreview(look, lookup) {
  if (look.thumbnail) return look.thumbnail;
  return lookup(look.state?.slots?.outfit)?.src || lookup(look.state?.slots?.face)?.src || '';
}

export async function collectReviewItems(context) {
  const items = [];
  for (const look of context.looks()) {
    const state = look.state || {};
    const characterId = await ensureCharacterId('look', look, state);
    const face = context.lookup(state.slots?.face);
    const review = reviewOf(look);
    items.push({
      kind: 'look',
      id: look.id,
      name: look.name,
      createdAt: look.createdAt,
      characterId,
      characterName: state.character?.name || face?.name || '未命名角色',
      previewSrc: lookPreview(look, context.lookup),
      state,
      review,
      demo: isDemoRecord(look),
      source: look,
    });
  }
  for (const job of await listFittingJobs()) {
    if (job.state !== 'done' || !job.result) continue;
    const render = context.renders.get(job.result) || await loadRender(job.result);
    if (render) context.renders.set(job.result, render);
    const state = job.snapshot || {};
    const characterId = await ensureCharacterId('job', job, state);
    const face = context.lookup(state.slots?.face);
    items.push({
      kind: 'job',
      id: job.id,
      name: (isDemoRecord(job) ? '示例定装 · ' : '定装成图 · ') + (face?.name || state.character?.name || '角色'),
      createdAt: job.createdAt,
      characterId,
      characterName: state.character?.name || face?.name || '未命名角色',
      previewSrc: render?.src || '',
      state,
      review: reviewOf(job),
      demo: isDemoRecord(job),
      source: job,
    });
  }
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

function itemAlive(item, context) {
  if (!item) return false;
  if (item.kind === 'look' && context.isRemoved?.(item.id)) return false;
  if (!item.previewSrc) return false;
  return item.review.reviewStatus === 'approved';
}

export async function approvedSheet(characterId, items, context) {
  const pointer = await readSetting(sheetKey(characterId));
  const pointed = pointer && items.find(item => item.kind === pointer.kind && item.id === pointer.id && item.characterId === characterId);
  if (itemAlive(pointed, context)) return { item: pointed, fallback: false, label: '定稿角色设定' };
  const latest = items
    .filter(item => item.characterId === characterId && itemAlive(item, context))
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  if (latest) return { item: latest, fallback: true, label: '定稿角色设定' };
  const faceId = items.find(item => item.characterId === characterId)?.state?.slots?.face || characterId;
  const face = context.lookup(faceId);
  return {
    item: face ? { previewSrc: face.src, name: face.name, characterName: face.name } : null,
    fallback: true,
    label: '暂无定稿，以角色脸对照',
  };
}

export function approveBlockReason(review) {
  const missing = PARTS.filter(([part]) => review.reviewChecks[part] !== 'match' && review.reviewChecks[part] !== 'deviate').map(([, label]) => label);
  const deviate = PARTS.filter(([part]) => review.reviewChecks[part] === 'deviate').map(([, label]) => label);
  if (missing.length) return '还有未标记项：' + missing.join('、') + '。请先完成 4 项检查；若有偏差，请标记「需修改」。';
  if (deviate.length) return '存在「有偏差」项：' + deviate.join('、') + '。不能设为定稿，请标记「需修改」。';
  return '';
}

function applyReviewMemory(item, review) {
  const next = { ...reviewOf(review), characterId: item.characterId };
  Object.assign(item.source, next);
  item.review = reviewOf(item.source);
  item.characterId = next.characterId;
  return next;
}

async function lookRecordWithReview(item, review) {
  const look = await readLookRecord(item.id);
  if (!look) throw new Error('找不到这套造型。');
  return { ...look, ...reviewOf(review), characterId: item.characterId };
}

function jobRecordWithReview(item, review) {
  return { ...item.source, ...reviewOf(review), characterId: item.characterId };
}

async function commitItemReviews(writes, pointerOp) {
  const lookRecords = [];
  const settingRecords = [];
  const deleteSettingIds = [];
  for (const { item, review } of writes) {
    applyReviewMemory(item, review);
    if (item.kind === 'look') lookRecords.push(await lookRecordWithReview(item, review));
    else settingRecords.push({ id: 'fitting-job:' + item.id, value: jobRecordWithReview(item, review) });
  }
  if (pointerOp?.clear) deleteSettingIds.push(sheetKey(pointerOp.characterId));
  else if (pointerOp?.item) {
    settingRecords.push({
      id: sheetKey(pointerOp.characterId),
      value: { kind: pointerOp.item.kind, id: pointerOp.item.id, characterId: pointerOp.characterId, updatedAt: Date.now() },
    });
  }
  await commitReviewWrites({ lookRecords, settingRecords, deleteSettingIds });
}

async function writeReview(item, review) {
  await commitItemReviews([{ item, review }]);
  return item.source;
}

async function writePointer(characterId, item) {
  if (!item) {
    await deleteSetting(sheetKey(characterId));
    return;
  }
  await writeSetting(sheetKey(characterId), { kind: item.kind, id: item.id, characterId, updatedAt: Date.now() });
}

export async function transitionReview({ item, nextStatus, draft, items, context, confirmReplace }) {
  if (!STATUSES.has(nextStatus)) throw new Error('无效的审看状态。');
  const review = {
    ...reviewOf(item.review),
    reviewChecks: { ...draft.reviewChecks },
    reviewNote: draft.reviewNote || '',
    reviewStatus: nextStatus,
  };
  if (nextStatus === 'approved') {
    const blocked = approveBlockReason(review);
    if (blocked) throw new Error(blocked);
    const current = await approvedSheet(item.characterId, items, context);
    const other = current.item && current.item.id && !(current.item.kind === item.kind && current.item.id === item.id) && current.item.review?.reviewStatus === 'approved'
      ? current.item : null;
    const writes = [{ item, review }];
    if (other) {
      const ok = confirmReplace ? await confirmReplace(other) : window.confirm('该角色已有定稿「' + other.name + '」。确认后将把旧定稿退回待审，并设定当前项为定稿。');
      if (!ok) throw new Error('已取消定稿。');
      writes.unshift({ item: other, review: { ...other.review, reviewStatus: 'pending' } });
    }
    await commitItemReviews(writes, { characterId: item.characterId, item });
    return item;
  }
  const pointer = await readSetting(sheetKey(item.characterId));
  const clearPointer = Boolean(pointer && pointer.kind === item.kind && pointer.id === item.id);
  await commitItemReviews([{ item, review }], clearPointer ? { characterId: item.characterId, clear: true } : null);
  return item;
}

export async function saveReviewDraft(item, draft) {
  return writeReview(item, {
    ...reviewOf(item.review),
    reviewChecks: { ...draft.reviewChecks },
    reviewNote: draft.reviewNote || '',
    reviewStatus: item.review.reviewStatus,
  });
}

async function portraitThumb(stageSrc) {
  const blob = await blobFromSrc(stageSrc);
  const image = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1a1d19';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const fit = Math.min(canvas.width / image.width, canvas.height / image.height);
  const width = image.width * fit;
  const height = image.height * fit;
  ctx.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  image.close();
  return new Promise((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('示例竖幅图生成失败。')), 'image/png'));
}

async function composeDemoThumb(context, state) {
  await loadMirror();
  const mirror = mirrorForLook(state);
  state.mirror = mirror;
  const stageSrc = await mirrorImage(mirror, state.character);
  const thumbnail = await portraitThumb(stageSrc);
  return { thumbnail, stageSrc };
}

export async function seedReviewDemo(context) {
  await clearReviewDemo(context);
  await loadMirror();
  const looks = [];
  for (const recipe of DEMO_LOOKS) {
    const state = {
      ...structuredClone(initialState),
      slots: { face: recipe.face, outfit: recipe.outfit, makeup: null, scene: recipe.scene, prop: recipe.prop, pose: null },
      character: normalizeCharacter(recipe.character),
      grading: normalizeGrade(),
      renderId: null,
    };
    const { thumbnail } = await composeDemoThumb(context, state);
    const saved = await saveLook(recipe.name, state, thumbnail, {
      id: recipe.id, characterId: recipe.face, reviewStatus: recipe.status,
      reviewNote: recipe.note || '', reviewChecks: recipe.checks, demo: true,
    });
    looks.push(saved);
  }
  await writePointer('face-1', { kind: 'look', id: 'demo-look-linxu-approved' });

  const jobState = {
    ...structuredClone(initialState),
    slots: { face: 'face-1', outfit: 'look-3', makeup: 'makeup-1', scene: 'scene-1', prop: 'prop-2', pose: null },
    character: normalizeCharacter({ name: '林序', age: 23, city: '上海' }),
    grading: normalizeGrade(),
    renderId: null,
  };
  const { stageSrc } = await composeDemoThumb(context, jobState);
  let blob = await blobFromSrc(stageSrc);
  if (!blob.type.startsWith('image/')) blob = blob.slice(0, blob.size, 'image/png');
  const render = await saveRender(blob, 'demo-render-fitting-linxu');
  context.renders.set(render.id, render);
  await persistFittingJob({
    id: 'demo-fitting-linxu',
    createdAt: Date.now(),
    snapshot: jobState,
    indices: [0, 1, 2],
    prompt: '示例数据 · 本地样片，无付费接口。',
    signature: 'demo-fitting-linxu',
    route: 'web',
    state: 'done',
    result: render.id,
    demo: true,
    characterId: 'face-1',
    reviewStatus: 'pending',
    reviewChecks: { face: null, outfit: null, prop: null, overall: null },
    reviewNote: '',
  });
  context.onLooksAdded?.(looks);
  return looks;
}

export async function clearReviewDemo(context) {
  const looks = (await listLookRecords()).filter(isDemoRecord);
  const jobs = (await listFittingJobs()).filter(isDemoRecord);
  for (const look of looks) {
    await deleteLook(look.id);
    await deleteSetting('trash:looks:' + look.id).catch(() => {});
  }
  for (const job of jobs) {
    if (job.result) await deleteRender(job.result).catch(() => {});
    await deleteFittingJob(job.id);
    context.renders.delete(job.result);
  }
  await deleteRender('demo-render-fitting-linxu').catch(() => {});
  const pointers = await listSettings('review-sheet:');
  for (const pointer of pointers) {
    if (String(pointer?.id || '').startsWith('demo-') && pointer.characterId) {
      await deleteSetting(sheetKey(pointer.characterId));
    }
  }
  await deleteSetting('review-demo-seeded').catch(() => {});
  context.onLooksRemoved?.(looks.map(look => look.id));
}

function bindSyncedView(panes) {
  const view = { scale: 1, cx: 0.5, cy: 0.5, pixel: false };
  const metrics = pane => {
    const img = pane.querySelector('img');
    const box = pane.getBoundingClientRect();
    if (!img?.naturalWidth || !box.width) return null;
    const fit = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
    const scale = view.pixel ? (1 / fit) : view.scale;
    return { img, box, fit, scale, dw: img.naturalWidth * fit, dh: img.naturalHeight * fit };
  };
  const currentScale = info => view.pixel && info ? (1 / info.fit) : view.scale;
  const clamp = () => {
    const info = metrics(panes.find(pane => pane.querySelector('img')) || panes[0]);
    const scale = currentScale(info);
    if (!view.pixel && scale <= 1.001) {
      view.scale = 1;
      view.cx = 0.5;
      view.cy = 0.5;
      return;
    }
    view.cx = Math.min(1, Math.max(0, view.cx));
    view.cy = Math.min(1, Math.max(0, view.cy));
  };
  const apply = () => {
    clamp();
    for (const pane of panes) {
      const info = metrics(pane);
      if (!info) continue;
      const { img, box, dw, dh, scale } = info;
      img.style.position = 'absolute';
      img.style.left = '0';
      img.style.top = '0';
      img.style.width = dw + 'px';
      img.style.height = dh + 'px';
      img.style.maxWidth = 'none';
      img.style.objectFit = 'contain';
      const x = box.width / 2 - view.cx * dw * scale;
      const y = box.height / 2 - view.cy * dh * scale;
      img.style.transformOrigin = '0 0';
      img.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    }
  };
  for (const pane of panes) {
    const img = pane.querySelector('img');
    if (img && !img.complete) img.addEventListener('load', apply, { once: true });
    pane.addEventListener('wheel', event => {
      event.preventDefault();
      const info = metrics(pane);
      if (!info) return;
      const rect = pane.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const scale = info.scale;
      const beforeX = (px - (info.box.width / 2 - view.cx * info.dw * scale)) / (info.dw * scale);
      const beforeY = (py - (info.box.height / 2 - view.cy * info.dh * scale)) / (info.dh * scale);
      const next = Math.min(8, Math.max(1, scale * (event.deltaY < 0 ? 1.12 : 1 / 1.12)));
      view.pixel = false;
      view.scale = next;
      if (view.scale === 1) {
        view.cx = 0.5;
        view.cy = 0.5;
      } else {
        view.cx = beforeX - (px - info.box.width / 2) / (info.dw * view.scale);
        view.cy = beforeY - (py - info.box.height / 2) / (info.dh * view.scale);
      }
      apply();
    }, { passive: false });
    let drag = null;
    pane.addEventListener('pointerdown', event => {
      const info = metrics(pane);
      if (event.button !== 0 || currentScale(info) <= 1) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, cx: view.cx, cy: view.cy, dw: info.dw, dh: info.dh, scale: info.scale };
      pane.setPointerCapture(event.pointerId);
    });
    pane.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      view.cx = drag.cx - (event.clientX - drag.x) / (drag.dw * drag.scale);
      view.cy = drag.cy - (event.clientY - drag.y) / (drag.dh * drag.scale);
      apply();
    });
    pane.addEventListener('pointerup', event => {
      if (drag?.id === event.pointerId) drag = null;
    });
  }
  requestAnimationFrame(apply);
  return {
    apply,
    fit() { view.pixel = false; view.scale = 1; view.cx = 0.5; view.cy = 0.5; apply(); },
    oneToOne() { view.pixel = true; apply(); },
    lookFace() { view.pixel = false; view.scale = Math.max(view.scale, 2.4); view.cx = 0.5; view.cy = 0.16; apply(); },
    lookOutfit() { view.pixel = false; view.scale = Math.max(view.scale, 2); view.cx = 0.5; view.cy = 0.46; apply(); },
  };
}

function diffLines(selected, context) {
  const fields = [
    ['服装', item => slotName(context, item.state?.slots?.outfit, '未选服装')],
    ['场景', item => slotName(context, item.state?.slots?.scene, '未选场景')],
    ['道具', item => slotName(context, item.state?.slots?.prop, '未选道具')],
  ];
  return fields.map(([label, read]) => {
    const values = selected.map(read);
    return { label, values, same: values.every(value => value === values[0]) };
  });
}

export function mountReviewWorkbench(host, context) {
  const ui = context.ui || { node, button, photo, notify: context.notify || (() => {}) };
  const notify = ui.notify || context.notify;
  host.replaceChildren();
  host.classList.add('review-workbench');

  const toolbar = ui.node('div', 'review-toolbar');
  const filters = ui.node('div', 'review-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', '审看状态');
  const compareBar = ui.node('div', 'review-compare-bar');
  const seedButton = ui.button('lib-primary', '载入示例数据', () => runSeed());
  const clearButton = ui.button('lib-secondary', '清除示例数据', () => runClear());
  const compareButton = ui.button('lib-secondary', '并排对比', () => openCompare());
  compareButton.disabled = true;
  compareBar.append(seedButton, clearButton, compareButton);
  toolbar.append(filters, compareBar);

  const hint = ui.node('p', 'review-hint', '人工对照定稿角色设定，逐项标记一致或有偏差。示例数据仅供本机演示，不会写入造型列表。');
  const status = ui.node('p', 'lib-status');
  status.setAttribute('role', 'status');
  const grid = ui.node('div', 'review-groups');
  const stage = ui.node('div', 'review-stage');
  stage.hidden = true;
  host.append(toolbar, hint, status, grid, stage);

  let filter = 'all';
  let items = [];
  const selected = new Set();
  let busy = false;
  let session = null;

  function setStatus(message, error = false) {
    status.textContent = message || '';
    status.classList.toggle('lib-error', error);
  }

  function selectedCharacter() {
    const first = items.find(item => selected.has(item.id));
    return first?.characterId || null;
  }

  function syncCompareButton() {
    compareButton.disabled = selected.size < 2 || selected.size > 3;
    compareButton.textContent = selected.size ? `并排对比 · ${selected.size}` : '并排对比';
  }

  function visibleItems() {
    return items.filter(item => filter === 'all' || item.review.reviewStatus === filter);
  }

  function renderFilters() {
    filters.replaceChildren(...FILTERS.map(([id, label]) => {
      const chip = ui.button('lib-filter', label, () => { filter = id; renderGrid(); });
      chip.setAttribute('aria-pressed', String(filter === id));
      return chip;
    }));
  }

  async function confirmLeave() {
    if (!session?.dirty) return true;
    if (window.confirm('审看草稿尚未保存。确定保存后再离开？')) {
      await session.save();
      return true;
    }
    return window.confirm('放弃未保存的审看修改？');
  }

  function renderGrid() {
    session = null;
    host.dataset.dirty = '0';
    renderFilters();
    grid.hidden = false;
    stage.hidden = true;
    toolbar.hidden = false;
    hint.hidden = false;
    status.hidden = false;
    syncCompareButton();
    grid.replaceChildren();
    if (!items.length) {
      const empty = ui.node('div', 'lib-empty');
      empty.append(icon('book'), ui.node('h3', '', '还没有可审看的造型'),
        ui.node('p', '', '保存造型或完成定装任务后会出现在这里。也可以先载入标注为「示例数据」的样片。'));
      empty.append(ui.button('lib-primary', '载入示例数据', () => runSeed()));
      grid.append(empty);
      return;
    }
    const visible = visibleItems();
    if (!visible.length) {
      grid.append(ui.node('p', 'dialog-hint', '这一状态下没有造型。'));
      return;
    }
    const groups = new Map();
    for (const item of visible) {
      if (!groups.has(item.characterId)) groups.set(item.characterId, []);
      groups.get(item.characterId).push(item);
    }
    const locked = selectedCharacter();
    for (const [characterId, group] of groups) {
      const section = ui.node('section', 'review-group');
      const heading = ui.node('header', 'review-group-head');
      const face = context.lookup(group[0].state?.slots?.face);
      if (face?.src) heading.append(ui.photo(face.src, ''));
      const copy = ui.node('div');
      copy.append(ui.node('strong', '', group[0].characterName), ui.node('small', '', group.length + ' 套造型'));
      heading.append(copy);
      const cards = ui.node('div', 'review-card-grid');
      for (const item of group) cards.append(renderCard(item, locked && locked !== characterId));
      section.append(heading, cards);
      grid.append(section);
    }
  }

  function renderCard(item, lockedOut) {
    const wrap = ui.node('div', 'review-card-wrap');
    const card = ui.button('review-card', '', () => openReview(item));
    card.title = '审看 · ' + item.name;
    const photoWrap = ui.node('span', 'review-card-photo');
    if (item.previewSrc) photoWrap.append(ui.photo(item.previewSrc, item.name));
    const meta = ui.node('span', 'review-card-meta');
    const tags = ui.node('span', 'review-card-tags');
    tags.append(ui.node('em', 'review-status review-status-' + item.review.reviewStatus, STATUS[item.review.reviewStatus]));
    if (item.demo) tags.append(ui.node('em', 'review-demo-tag', '示例数据'));
    if (item.kind === 'job') tags.append(ui.node('em', 'review-job-tag', '定装任务'));
    meta.append(tags, ui.node('strong', '', item.name));
    card.append(photoWrap, meta);
    const pick = ui.node('label', 'review-pick');
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = selected.has(item.id);
    check.disabled = Boolean(lockedOut);
    check.setAttribute('aria-label', '选择对比 · ' + item.name);
    check.onchange = () => {
      if (check.checked) {
        const locked = selectedCharacter();
        if (locked && locked !== item.characterId) {
          check.checked = false;
          notify('并排对比只能选择同一角色的造型。');
          return;
        }
        if (selected.size >= 3) { check.checked = false; notify('一次最多对比 3 套造型。'); return; }
        selected.add(item.id);
      } else selected.delete(item.id);
      renderGrid();
    };
    pick.append(check, ui.node('span', '', lockedOut ? '不可跨角色' : '对比'));
    wrap.append(card, pick);
    return wrap;
  }

  async function openReview(item) {
    if (!await confirmLeave()) return;
    setStatus('');
    grid.hidden = true;
    toolbar.hidden = true;
    hint.hidden = true;
    status.hidden = true;
    stage.hidden = false;
    stage.replaceChildren();
    const sheet = await approvedSheet(item.characterId, items, context);
    const draft = {
      reviewChecks: { ...item.review.reviewChecks },
      reviewNote: item.review.reviewNote || '',
    };
    const markDirty = () => {
      session.dirty = JSON.stringify(draft) !== JSON.stringify({
        reviewChecks: item.review.reviewChecks, reviewNote: item.review.reviewNote || '',
      });
      host.dataset.dirty = session.dirty ? '1' : '0';
    };
    session = {
      dirty: false,
      async save() {
        await saveReviewDraft(item, draft);
        session.dirty = false;
        host.dataset.dirty = '0';
      },
    };

    const back = ui.button('lib-secondary', '返回列表', async () => {
      if (!await confirmLeave()) return;
      await reload();
    });
    const title = ui.node('div', 'review-stage-head');
    title.append(back, ui.node('h3', '', item.characterName + ' · ' + item.name));

    const pair = ui.node('div', 'review-pair');
    const left = ui.node('section', 'review-pane');
    const leftLabel = ui.node('p', 'review-pane-label', sheet.label);
    left.append(leftLabel);
    const leftView = ui.node('div', 'review-zoom');
    const leftSrc = sheet.item?.previewSrc;
    if (leftSrc) leftView.append(ui.photo(leftSrc, sheet.item.name || sheet.label));
    else leftView.append(ui.node('p', 'dialog-hint', '暂无定稿，以角色脸对照'));
    const refs = ui.node('div', 'review-refs');
    for (const [slot, label] of [['face', '脸部'], ['outfit', '服装'], ['prop', '道具']]) {
      const asset = context.lookup(item.state?.slots?.[slot]);
      const chip = ui.button('review-ref', '', () => {
        if (!asset?.src) return;
        leftView.replaceChildren(ui.photo(asset.src, asset.name));
        leftLabel.textContent = '临时对照 · ' + label;
        zoom.apply();
      });
      if (asset?.src) chip.append(ui.photo(asset.src, asset.name));
      chip.append(ui.node('span', '', label + ' · ' + (asset?.name || '未选择')));
      refs.append(chip);
    }
    left.append(leftView, refs);
    const right = ui.node('section', 'review-pane');
    right.append(ui.node('p', 'review-pane-label', item.kind === 'job' ? '定装任务成图' : '候选造型'));
    const rightView = ui.node('div', 'review-zoom');
    if (item.previewSrc) rightView.append(ui.photo(item.previewSrc, item.name));
    right.append(rightView);
    pair.append(left, right);
    const zoom = bindSyncedView([leftView, rightView]);
    const zoomBar = ui.node('div', 'review-zoom-bar');
    zoomBar.append(
      ui.button('lib-secondary', '适配', () => zoom.fit()),
      ui.button('lib-secondary', '1:1', () => zoom.oneToOne()),
      ui.button('lib-secondary', '看脸部', () => zoom.lookFace()),
      ui.button('lib-secondary', '看服装', () => zoom.lookOutfit()),
    );

    const checks = ui.node('div', 'review-checks');
    for (const [part, label] of PARTS) {
      const row = ui.node('div', 'review-check-row');
      row.append(ui.node('strong', '', label));
      for (const [value, text] of [['match', '一致'], ['deviate', '有偏差']]) {
        const chip = ui.button('lib-filter', text, () => {
          draft.reviewChecks[part] = draft.reviewChecks[part] === value ? null : value;
          markDirty();
          paintChecks();
        });
        chip.dataset.part = part;
        chip.dataset.value = value;
        row.append(chip);
      }
      checks.append(row);
    }
    function paintChecks() {
      for (const chip of checks.querySelectorAll('[data-part]')) {
        chip.setAttribute('aria-pressed', String(draft.reviewChecks[chip.dataset.part] === chip.dataset.value));
      }
    }
    paintChecks();
    const note = document.createElement('textarea');
    note.className = 'review-note';
    note.rows = 3;
    note.maxLength = 800;
    note.placeholder = '写下偏差说明，例如袖长、道具位置或整体气质。不使用自动评分。';
    note.value = draft.reviewNote;
    note.oninput = () => { draft.reviewNote = note.value; markDirty(); };

    const actions = ui.node('div', 'review-actions');
    const runTransition = async nextStatus => {
      try {
        await transitionReview({ item, nextStatus, draft, items, context });
        session.dirty = false;
        notify(nextStatus === 'approved' ? '「' + item.name + '」已设为定稿'
          : nextStatus === 'rework' ? '「' + item.name + '」已标记需修改'
            : '「' + item.name + '」已退回待审');
        await reload();
      } catch (error) {
        setStatus(error.message, true);
        status.hidden = false;
        notify(error.message);
      }
    };
    actions.append(
      ui.button('lib-secondary', '保存审看', async () => {
        await session.save();
        notify('审看草稿已保存');
      }),
      ui.button('lib-primary', '设为定稿', () => runTransition('approved')),
      ui.button('lib-secondary', '标记需修改', () => runTransition('rework')),
      ui.button('lib-secondary', '退回待审', () => runTransition('pending')),
      ui.button('lib-secondary', '返回修改', async () => {
        await session.save();
        if (!window.confirm('将保存当前审看草稿，并用这套造型替换工作台草稿。可用撤销恢复刚才的搭配。')) return;
        context.dialog?.close();
        await context.returnToEdit(item);
      }),
      ui.button('lib-secondary', item.review.reviewStatus === 'approved' ? '导出定稿设定' : '导出候选审看稿', async () => {
        try {
          await session.save();
          const blob = await exportCharacterSheet({
            previewSrc: item.previewSrc,
            name: item.name,
            characterName: item.characterName,
            reviewStatus: item.review.reviewStatus,
            reviewChecks: item.review.reviewChecks,
            reviewNote: item.review.reviewNote,
            faceSrc: context.lookup(item.state?.slots?.face)?.src,
            outfitSrc: context.lookup(item.state?.slots?.outfit)?.src,
            propSrc: context.lookup(item.state?.slots?.prop)?.src,
            faceName: slotName(context, item.state?.slots?.face, '未选角色脸'),
            outfitName: slotName(context, item.state?.slots?.outfit, '未选服装'),
            propName: slotName(context, item.state?.slots?.prop, '未选道具'),
          });
          downloadBlob(blob, (item.review.reviewStatus === 'approved' ? 'FORME-character-sheet-' : 'FORME-review-draft-') + Date.now() + '.png');
          notify(item.review.reviewStatus === 'approved' ? '定稿设定已导出为 PNG' : '候选审看稿已导出为 PNG');
        } catch (error) { notify(error.message); }
      }),
    );
    stage.append(title, pair, zoomBar, checks, note, actions);
  }

  function openCompare() {
    const chosen = items.filter(item => selected.has(item.id));
    if (chosen.length < 2 || chosen.length > 3) { notify('请选择 2 到 3 套造型再对比。'); return; }
    if (new Set(chosen.map(item => item.characterId)).size !== 1) { notify('并排对比只能选择同一角色的造型。'); return; }
    setStatus('');
    grid.hidden = true;
    toolbar.hidden = true;
    hint.hidden = true;
    stage.hidden = false;
    stage.replaceChildren();
    const back = ui.button('lib-secondary', '返回列表', () => renderGrid());
    const title = ui.node('div', 'review-stage-head');
    title.append(back, ui.node('h3', '', chosen[0].characterName + ' · 并排对比'));
    const row = ui.node('div', 'review-compare-row');
    const panes = [];
    for (const item of chosen) {
      const pane = ui.node('section', 'review-pane');
      pane.append(ui.node('p', 'review-pane-label', item.name));
      const view = ui.node('div', 'review-zoom');
      if (item.previewSrc) view.append(ui.photo(item.previewSrc, item.name));
      pane.append(view, ui.node('small', '', STATUS[item.review.reviewStatus] + (item.demo ? ' · 示例数据' : '')));
      row.append(pane);
      panes.push(view);
    }
    const zoom = bindSyncedView(panes);
    const zoomBar = ui.node('div', 'review-zoom-bar');
    zoomBar.append(
      ui.button('lib-secondary', '适配', () => zoom.fit()),
      ui.button('lib-secondary', '1:1', () => zoom.oneToOne()),
      ui.button('lib-secondary', '看脸部', () => zoom.lookFace()),
      ui.button('lib-secondary', '看服装', () => zoom.lookOutfit()),
    );
    const diffs = ui.node('ul', 'review-diff');
    for (const line of diffLines(chosen, context)) {
      const entry = ui.node('li', line.same ? 'review-diff-same' : 'review-diff-changed');
      entry.append(ui.node('strong', '', line.label + ' · ' + (line.same ? '相同' : '有差异')));
      entry.append(ui.node('span', '', line.values.join('  ·  ')));
      diffs.append(entry);
    }
    stage.append(title, row, zoomBar, ui.node('p', 'review-pane-label', '服装、场景与道具差异'), diffs);
  }

  async function runSeed() {
    if (busy) return;
    busy = true;
    seedButton.disabled = true;
    setStatus('正在载入示例数据…');
    try {
      await seedReviewDemo(context);
      await reload();
      setStatus('已载入示例数据，可直接点开待审造型。');
      notify('示例数据已载入定装审看');
      context.refreshLooks?.();
    } catch (error) {
      setStatus(error.message || '示例数据载入失败。', true);
    } finally {
      busy = false;
      seedButton.disabled = false;
    }
  }

  async function runClear() {
    if (busy) return;
    if (!window.confirm('只清除示例数据，不会删除你保存的造型和定装任务。')) return;
    busy = true;
    try {
      await clearReviewDemo(context);
      selected.clear();
      await reload();
      setStatus('示例数据已清除。');
      notify('示例数据已清除');
      context.refreshLooks?.();
    } catch (error) {
      setStatus(error.message || '清除示例数据失败。', true);
    } finally {
      busy = false;
    }
  }

  async function reload() {
    items = await collectReviewItems(context);
    selected.clear();
    renderGrid();
  }

  if (context.dialog && !context.dialog.dataset.reviewGuard) {
    const rawClose = context.dialog.close.bind(context.dialog);
    context.dialog.close = () => {
      if (!session?.dirty) { rawClose(); return; }
      if (window.confirm('审看草稿尚未保存。确定保存后再离开？')) {
        session.save().finally(rawClose);
        return;
      }
      if (window.confirm('放弃未保存的审看修改？')) rawClose();
    };
    context.dialog.dataset.reviewGuard = '1';
  }

  reload().then(() => {
    if (!items.length) setStatus('造型册还是空的。可载入示例数据后立即审看。');
  }).catch(error => setStatus(error.message, true));
}
