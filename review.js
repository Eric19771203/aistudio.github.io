import { seed, initialState } from './catalog.js';
import { icon } from './icons.js';
import { normalizeCharacter } from './character.js';
import { normalizeGrade } from './grading.js';
import {
  saveLook, updateLookReview, saveRender, loadRender, writeSetting, readSetting,
  normalizeLookReview,
} from './library.js';
import { listFittingJobs, persistFittingJob } from './fitting-jobs.js';
import { lookThumbnail, exportCharacterSheet } from './board.js';
import { loadMirror, mirrorForLook, mirrorImage } from './mirror.js';

const STATUS = { pending: '待审', rework: '需修改', approved: '已定稿' };
const FILTERS = [['all', '全部'], ['pending', '待审'], ['rework', '需修改'], ['approved', '已定稿']];
const PARTS = [['face', '脸部'], ['outfit', '服装'], ['prop', '道具'], ['overall', '整体气质']];
const DEMO_FLAG = 'review-demo-seeded';

const catalogById = id => seed.find(item => item.id === id);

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

function characterKey(item) {
  return item.faceId || item.characterName || '未命名角色';
}

function lookPreview(look, lookup) {
  if (look.thumbnail) return look.thumbnail;
  const outfit = lookup(look.state?.slots?.outfit);
  const face = lookup(look.state?.slots?.face);
  return outfit?.src || face?.src || '';
}

function jobPreview(job, renders) {
  return renders.get(job.result)?.src || '';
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

function bindSyncedView(panes) {
  const state = { scale: 1, x: 0, y: 0 };
  const apply = () => {
    for (const pane of panes) {
      const image = pane.querySelector('img');
      if (image) image.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.scale})`;
    }
  };
  for (const pane of panes) {
    pane.addEventListener('wheel', event => {
      event.preventDefault();
      const next = Math.min(4, Math.max(1, state.scale + (event.deltaY < 0 ? 0.12 : -0.12)));
      state.scale = next;
      if (state.scale === 1) { state.x = 0; state.y = 0; }
      apply();
    }, { passive: false });
    let drag = null;
    pane.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, ox: state.x, oy: state.y };
      pane.setPointerCapture(event.pointerId);
    });
    pane.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      state.x = drag.ox + event.clientX - drag.x;
      state.y = drag.oy + event.clientY - drag.y;
      apply();
    });
    pane.addEventListener('pointerup', event => {
      if (drag?.id === event.pointerId) drag = null;
    });
  }
  return {
    reset() { state.scale = 1; state.x = 0; state.y = 0; apply(); },
  };
}

async function collectItems(context) {
  const looks = context.looks().filter(look => !context.isRemoved?.(look.id));
  const jobs = await listFittingJobs();
  const items = [];
  for (const look of looks) {
    const review = normalizeLookReview(look);
    const face = context.lookup(look.state?.slots?.face);
    items.push({
      kind: 'look',
      id: look.id,
      name: look.name,
      createdAt: look.createdAt,
      preview: lookPreview(look, context.lookup),
      faceId: look.state?.slots?.face || '',
      characterName: look.state?.character?.name || face?.name || '未命名角色',
      outfitId: look.state?.slots?.outfit || '',
      sceneId: look.state?.slots?.scene || '',
      propId: look.state?.slots?.prop || '',
      state: look.state,
      demo: review.demo,
      ...review,
      source: look,
    });
  }
  for (const job of jobs) {
    if (job.state !== 'done' || !job.result) continue;
    const render = context.renders.get(job.result) || await loadRender(job.result);
    if (render) context.renders.set(job.result, render);
    const review = normalizeLookReview(job);
    const face = context.lookup(job.snapshot?.slots?.face);
    items.push({
      kind: 'job',
      id: 'job-' + job.id,
      jobId: job.id,
      name: (job.demo ? '示例定装 · ' : '定装成图 · ') + (face?.name || job.snapshot?.character?.name || '角色'),
      createdAt: job.createdAt,
      preview: jobPreview(job, context.renders),
      faceId: job.snapshot?.slots?.face || '',
      characterName: job.snapshot?.character?.name || face?.name || '未命名角色',
      outfitId: job.snapshot?.slots?.outfit || '',
      sceneId: job.snapshot?.slots?.scene || '',
      propId: job.snapshot?.slots?.prop || '',
      state: job.snapshot,
      demo: job.demo === true,
      ...review,
      source: job,
    });
  }
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

async function approvedSheet(characterId, items, context) {
  const stored = await readSetting('review-sheet:' + characterId);
  const approved = items.find(item => item.kind === 'look' && item.id === stored?.lookId)
    || items.find(item => characterKey(item) === characterId && item.reviewStatus === 'approved' && item.kind === 'look');
  if (approved) return approved;
  const face = context.lookup(characterId);
  return face ? { preview: face.src, name: face.name + ' · 角色脸', characterName: face.name } : null;
}

function slotName(context, id, fallback) {
  return context.lookup(id)?.name || catalogById(id)?.name || fallback;
}

function diffLines(selected, context) {
  const fields = [
    ['服装', item => slotName(context, item.outfitId, '未选服装')],
    ['场景', item => slotName(context, item.sceneId, '未选场景')],
    ['道具', item => slotName(context, item.propId, '未选道具')],
  ];
  return fields.map(([label, read]) => {
    const values = selected.map(read);
    const same = values.every(value => value === values[0]);
    return { label, values, same };
  });
}

async function persistItem(item, patch) {
  const next = { ...normalizeLookReview(item), ...patch };
  if (item.kind === 'look') {
    const saved = await updateLookReview(item.id, next);
    Object.assign(item.source, saved);
    Object.assign(item, normalizeLookReview(saved));
    return saved;
  }
  const job = { ...item.source, ...next };
  await persistFittingJob(job);
  Object.assign(item.source, job);
  Object.assign(item, next);
  return job;
}

export async function seedReviewDemo(context) {
  const existing = context.looks().filter(look => look.demo);
  const jobs = await listFittingJobs();
  if (existing.length && jobs.some(job => job.demo && job.result)) return existing;
  await loadMirror().catch(() => {});
  const looks = [];
  const recipes = existing.length ? [] : [
    { name: '示例 · 林序 · 城市机能定稿', face: 'face-1', outfit: 'look-1', scene: 'scene-1', prop: null, status: 'approved', character: { name: '林序', age: 23, city: '上海' } },
    { name: '示例 · 林序 · 奶油廓形', face: 'face-1', outfit: 'look-2', scene: 'scene-1', prop: 'prop-1', status: 'pending', character: { name: '林序', age: 23, city: '上海' } },
    { name: '示例 · 林序 · 炭黑西装', face: 'face-1', outfit: 'look-6', scene: 'scene-2', prop: 'prop-2', status: 'pending', character: { name: '林序', age: 23, city: '上海' } },
    { name: '示例 · 林序 · 丹宁长裙', face: 'face-1', outfit: 'look-4', scene: 'scene-1', prop: null, status: 'rework', character: { name: '林序', age: 23, city: '上海' }, note: '裙摆长度与定稿角色设定不一致。' },
    { name: '示例 · 沈言 · 雾蓝套装', face: 'face-2', outfit: 'look-5', scene: 'scene-2', prop: 'prop-1', status: 'pending', character: { name: '沈言', age: 26, city: '杭州' } },
    { name: '示例 · 沈言 · 学院针织', face: 'face-2', outfit: 'look-8', scene: 'scene-1', prop: null, status: 'pending', character: { name: '沈言', age: 26, city: '杭州' } },
  ];
  for (const recipe of recipes) {
    const state = {
      ...structuredClone(initialState),
      slots: { face: recipe.face, outfit: recipe.outfit, makeup: null, scene: recipe.scene, prop: recipe.prop, pose: null },
      character: normalizeCharacter(recipe.character),
      grading: normalizeGrade(),
      renderId: null,
    };
    try {
      const mirror = mirrorForLook(state);
      state.mirror = mirror;
      const stageSrc = await mirrorImage(mirror, state.character);
      const assets = ['face', 'outfit', 'scene', 'prop'].map(key => context.lookup(state.slots[key])).filter(Boolean);
      const thumbnail = await lookThumbnail(assets, {
        stageSrc, sceneSrc: context.lookup(state.slots.scene)?.src, character: state.character, grading: state.grading,
      });
      const saved = await saveLook(recipe.name, state, thumbnail, {
        reviewStatus: recipe.status, reviewNote: recipe.note || '', demo: true,
      });
      looks.push(saved);
    } catch {
      const outfit = context.lookup(recipe.outfit);
      const thumbnail = outfit?.src ? await blobFromSrc(outfit.src) : null;
      const saved = await saveLook(recipe.name, state, thumbnail, {
        reviewStatus: recipe.status, reviewNote: recipe.note || '', demo: true,
      });
      looks.push(saved);
    }
  }
  const approved = looks.find(look => look.reviewStatus === 'approved');
  if (approved) await writeSetting('review-sheet:face-1', { lookId: approved.id, updatedAt: Date.now() });

  const jobState = {
    ...structuredClone(initialState),
    slots: { face: 'face-1', outfit: 'look-3', makeup: 'makeup-1', scene: 'scene-1', prop: 'prop-2', pose: null },
    character: normalizeCharacter({ name: '林序', age: 23, city: '上海' }),
    grading: normalizeGrade(),
    renderId: null,
  };
  if (!jobs.some(job => job.demo && job.result)) {
  let typed;
  try {
    await loadMirror();
    const mirror = mirrorForLook(jobState);
    jobState.mirror = mirror;
    const stageSrc = await mirrorImage(mirror, jobState.character);
    typed = await blobFromSrc(stageSrc);
  } catch {
    const resultBlob = await blobFromSrc(context.lookup('look-3')?.src || './assets/look-3.webp');
    typed = resultBlob.type.startsWith('image/') ? resultBlob : resultBlob.slice(0, resultBlob.size, 'image/webp');
  }
  if (!typed.type.startsWith('image/')) typed = typed.slice(0, typed.size, 'image/png');
  const render = await saveRender(typed, 'render-demo-fitting-linxu');
  context.renders.set(render.id, render);
  const job = {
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
    reviewStatus: 'pending',
    reviewChecks: { face: null, outfit: null, prop: null, overall: null },
    reviewNote: '',
  };
  await persistFittingJob(job);
  }
  await writeSetting(DEMO_FLAG, { seededAt: Date.now() });
  if (looks.length) context.onLooksAdded?.(looks);
  return looks.length ? looks : existing;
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
  seedButton.title = '示例数据 · 使用内置样片，不调用付费接口';
  const compareButton = ui.button('lib-secondary', '并排对比', () => openCompare());
  compareButton.disabled = true;
  compareBar.append(seedButton, compareButton);
  toolbar.append(filters, compareBar);

  const hint = ui.node('p', 'review-hint', '人工对照定稿角色设定，逐项标记一致或有偏差。示例数据仅供本机演示。');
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

  function setStatus(message, error = false) {
    status.textContent = message || '';
    status.classList.toggle('lib-error', error);
  }

  function visibleItems() {
    return items.filter(item => filter === 'all' || item.reviewStatus === filter);
  }

  function renderFilters() {
    filters.replaceChildren(...FILTERS.map(([id, label]) => {
      const chip = ui.button('lib-filter', label, () => { filter = id; renderGrid(); });
      chip.setAttribute('aria-pressed', String(filter === id));
      return chip;
    }));
  }

  function renderGrid() {
    renderFilters();
    grid.hidden = false;
    stage.hidden = true;
    toolbar.hidden = false;
    hint.hidden = false;
    const visible = visibleItems();
    compareButton.disabled = selected.size < 2 || selected.size > 3;
    compareButton.textContent = selected.size ? `并排对比 · ${selected.size}` : '并排对比';
    grid.replaceChildren();
    if (!items.length) {
      const empty = ui.node('div', 'lib-empty');
      empty.append(icon('book'), ui.node('h3', '', '还没有可审看的造型'),
        ui.node('p', '', '保存造型或完成定装任务后会出现在这里。也可以先载入标注为「示例数据」的样片。'));
      const again = ui.button('lib-primary', '载入示例数据', () => runSeed());
      empty.append(again);
      grid.append(empty);
      return;
    }
    if (!visible.length) {
      grid.append(ui.node('p', 'dialog-hint', '这一状态下没有造型。'));
      return;
    }
    const groups = new Map();
    for (const item of visible) {
      const key = characterKey(item);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    for (const [key, group] of groups) {
      const section = ui.node('section', 'review-group');
      const heading = ui.node('header', 'review-group-head');
      const face = context.lookup(group[0].faceId);
      if (face?.src) heading.append(ui.photo(face.src, ''));
      const copy = ui.node('div');
      copy.append(ui.node('strong', '', group[0].characterName), ui.node('small', '', group.length + ' 套造型'));
      heading.append(copy);
      const cards = ui.node('div', 'review-card-grid');
      for (const item of group) cards.append(renderCard(item));
      section.append(heading, cards);
      grid.append(section);
    }
  }

  function renderCard(item) {
    const wrap = ui.node('div', 'review-card-wrap');
    const card = ui.button('review-card', '', () => openReview(item));
    card.title = '审看 · ' + item.name;
    const photoWrap = ui.node('span', 'review-card-photo');
    if (item.preview) photoWrap.append(ui.photo(item.preview, item.name));
    const meta = ui.node('span', 'review-card-meta');
    const tags = ui.node('span', 'review-card-tags');
    tags.append(ui.node('em', 'review-status review-status-' + item.reviewStatus, STATUS[item.reviewStatus]));
    if (item.demo) tags.append(ui.node('em', 'review-demo-tag', '示例数据'));
    if (item.kind === 'job') tags.append(ui.node('em', 'review-job-tag', '定装任务'));
    meta.append(tags, ui.node('strong', '', item.name));
    card.append(photoWrap, meta);
    const pick = ui.node('label', 'review-pick');
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = selected.has(item.id);
    check.setAttribute('aria-label', '选择对比 · ' + item.name);
    check.onchange = () => {
      if (check.checked) {
        if (selected.size >= 3) { check.checked = false; notify('一次最多对比 3 套造型。'); return; }
        selected.add(item.id);
      } else selected.delete(item.id);
      compareButton.disabled = selected.size < 2 || selected.size > 3;
      compareButton.textContent = selected.size ? `并排对比 · ${selected.size}` : '并排对比';
    };
    pick.append(check, ui.node('span', '', '对比'));
    wrap.append(card, pick);
    return wrap;
  }

  async function openReview(item) {
    grid.hidden = true;
    toolbar.hidden = true;
    hint.hidden = true;
    stage.hidden = false;
    stage.replaceChildren();
    const sheet = await approvedSheet(characterKey(item), items, context);
    const back = ui.button('lib-secondary', '返回列表', () => renderGrid());
    const title = ui.node('div', 'review-stage-head');
    title.append(back, ui.node('h3', '', item.characterName + ' · ' + item.name));
    const pair = ui.node('div', 'review-pair');
    const left = ui.node('section', 'review-pane');
    left.append(ui.node('p', 'review-pane-label', '定稿角色设定'));
    const leftView = ui.node('div', 'review-zoom');
    if (sheet?.preview) leftView.append(ui.photo(sheet.preview, sheet.name || '定稿角色设定'));
    else leftView.append(ui.node('p', 'dialog-hint', '该角色还没有定稿造型，先用角色脸作为对照。'));
    const refs = ui.node('div', 'review-refs');
    for (const [slot, label] of [['face', '脸部'], ['outfit', '服装'], ['prop', '道具']]) {
      const asset = context.lookup(item.state?.slots?.[slot]);
      const chip = ui.node('figure', 'review-ref');
      if (asset?.src) chip.append(ui.photo(asset.src, asset.name));
      chip.append(ui.node('figcaption', '', label + ' · ' + (asset?.name || '未选择')));
      refs.append(chip);
    }
    left.append(leftView, refs);
    const right = ui.node('section', 'review-pane');
    right.append(ui.node('p', 'review-pane-label', item.kind === 'job' ? '定装任务成图' : '候选造型'));
    const rightView = ui.node('div', 'review-zoom');
    if (item.preview) rightView.append(ui.photo(item.preview, item.name));
    right.append(rightView);
    pair.append(left, right);
    const zoom = bindSyncedView([leftView, rightView]);
    const zoomBar = ui.node('div', 'review-zoom-bar');
    zoomBar.append(ui.node('span', '', '滚轮同步缩放，拖动同步平移'), ui.button('lib-secondary', '复位视图', () => zoom.reset()));

    const checks = ui.node('div', 'review-checks');
    const current = normalizeLookReview(item);
    for (const [part, label] of PARTS) {
      const row = ui.node('div', 'review-check-row');
      row.append(ui.node('strong', '', label));
      for (const [value, text] of [['match', '一致'], ['deviate', '有偏差']]) {
        const chip = ui.button('lib-filter', text, async () => {
          current.reviewChecks[part] = current.reviewChecks[part] === value ? null : value;
          await persistItem(item, { reviewChecks: current.reviewChecks, reviewNote: note.value, reviewStatus: item.reviewStatus });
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
        chip.setAttribute('aria-pressed', String(current.reviewChecks[chip.dataset.part] === chip.dataset.value));
      }
    }
    paintChecks();
    const note = document.createElement('textarea');
    note.className = 'review-note';
    note.rows = 3;
    note.maxLength = 800;
    note.placeholder = '写下偏差说明，例如袖长、道具位置或整体气质。不使用自动评分。';
    note.value = current.reviewNote;
    note.onchange = () => persistItem(item, { reviewChecks: current.reviewChecks, reviewNote: note.value, reviewStatus: item.reviewStatus });

    const actions = ui.node('div', 'review-actions');
    actions.append(
      ui.button('lib-primary', '设为定稿', async () => {
        await persistItem(item, { reviewStatus: 'approved', reviewChecks: current.reviewChecks, reviewNote: note.value });
        if (item.kind === 'look') await writeSetting('review-sheet:' + characterKey(item), { lookId: item.id, updatedAt: Date.now() });
        notify('「' + item.name + '」已设为定稿');
        await reload();
        renderGrid();
      }),
      ui.button('lib-secondary', '标记需修改', async () => {
        await persistItem(item, { reviewStatus: 'rework', reviewChecks: current.reviewChecks, reviewNote: note.value });
        notify('「' + item.name + '」已标记需修改');
        await reload();
        renderGrid();
      }),
      ui.button('lib-secondary', '返回修改', async () => {
        context.dialog?.close();
        await context.returnToEdit(item);
      }),
      ui.button('lib-secondary', '导出角色设定', async () => {
        try {
          const approved = item.reviewStatus === 'approved' ? item : (sheet || item);
          const blob = await exportCharacterSheet({
            approvedSrc: approved.preview || item.preview,
            lookName: approved.name || item.name,
            characterName: item.characterName,
            faceSrc: context.lookup(item.state?.slots?.face)?.src,
            outfitSrc: context.lookup(item.state?.slots?.outfit)?.src,
            propSrc: context.lookup(item.state?.slots?.prop)?.src,
            faceName: slotName(context, item.state?.slots?.face, '未选角色脸'),
            outfitName: slotName(context, item.state?.slots?.outfit, '未选服装'),
            propName: slotName(context, item.state?.slots?.prop, '未选道具'),
            note: note.value,
          });
          downloadBlob(blob, 'FORME-character-sheet-' + Date.now() + '.png');
          notify('角色设定已导出为 PNG');
        } catch (error) { notify(error.message); }
      }),
    );
    stage.append(title, pair, zoomBar, checks, note, actions);
  }

  function openCompare() {
    const chosen = items.filter(item => selected.has(item.id));
    if (chosen.length < 2 || chosen.length > 3) { notify('请选择 2 到 3 套造型再对比。'); return; }
    grid.hidden = true;
    toolbar.hidden = true;
    hint.hidden = true;
    stage.hidden = false;
    stage.replaceChildren();
    const back = ui.button('lib-secondary', '返回列表', () => renderGrid());
    const title = ui.node('div', 'review-stage-head');
    title.append(back, ui.node('h3', '', '并排对比'));
    const row = ui.node('div', 'review-compare-row');
    const panes = [];
    for (const item of chosen) {
      const pane = ui.node('section', 'review-pane');
      pane.append(ui.node('p', 'review-pane-label', item.name));
      const view = ui.node('div', 'review-zoom');
      if (item.preview) view.append(ui.photo(item.preview, item.name));
      pane.append(view, ui.node('small', '', STATUS[item.reviewStatus] + (item.demo ? ' · 示例数据' : '')));
      row.append(pane);
      panes.push(view);
    }
    bindSyncedView(panes);
    const diffs = ui.node('ul', 'review-diff');
    for (const line of diffLines(chosen, context)) {
      const entry = ui.node('li', line.same ? 'review-diff-same' : 'review-diff-changed');
      entry.append(ui.node('strong', '', line.label + ' · ' + (line.same ? '相同' : '有差异')));
      entry.append(ui.node('span', '', line.values.join('  ·  ')));
      diffs.append(entry);
    }
    stage.append(title, row, ui.node('p', 'review-pane-label', '服装、场景与道具差异'), diffs);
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
      notify('示例数据已载入造型册');
      context.refreshLooks?.();
    } catch (error) {
      setStatus(error.message || '示例数据载入失败。', true);
    } finally {
      busy = false;
      seedButton.disabled = false;
    }
  }

  async function reload() {
    items = await collectItems(context);
    selected.clear();
    renderGrid();
  }

  reload().then(async () => {
    if (!items.length) setStatus('造型册还是空的。可载入示例数据后立即审看。');
  }).catch(error => setStatus(error.message, true));
}
