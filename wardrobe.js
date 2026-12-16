import { icon } from './icons.js';

const groups = [
  { id: 'tops', name: '上装', x: 63, y: 31 },
  { id: 'bottoms', name: '下装', x: 39, y: 62 },
  { id: 'full', name: '连身装', x: 58, y: 38 },
  { id: 'shoes', name: '鞋履', x: 60, y: 95 },
  { id: 'acc', name: '配饰', x: 54, y: 42 },
];

// Each entry describes the actual photograph shipped for this outfit.
const looks = {
  'look-1': { tops: [['飞行员夹克', '黑色'], ['短款贴身上衣', '白色']], bottoms: [['多袋工装裤', '军绿色']], shoes: [['厚底休闲鞋', '黑色']] },
  'look-2': { tops: [['宽松西装外套', '奶白色'], ['细肩带内搭', '白色']], bottoms: [['褶裥阔腿裤', '奶白色']], shoes: [['系带运动鞋', '白色']] },
  'look-3': { full: [['垂领缎面吊带裙', '鼠尾草绿']], shoes: [['尖头浅口鞋', '米色']] },
  'look-4': { tops: [['无袖背心', '黑色']], bottoms: [['高腰牛仔长裙', '水洗蓝']], shoes: [['圆头短靴', '黑色']] },
  'look-5': { tops: [['白边翻领睡衣', '雾蓝色']], bottoms: [['宽腿睡裤', '雾蓝色']], shoes: [['浅口平底鞋', '米白色']] },
  'look-6': { tops: [['单排扣西装外套', '炭黑色'], ['圆领内搭', '白色']], bottoms: [['直筒西裤', '炭黑色']], shoes: [['厚底乐福鞋', '黑色']] },
  'look-7': { tops: [['短款拉链训练夹克', '丁香紫'], ['运动背心', '浅紫色']], bottoms: [['高腰紧身训练裤', '丁香紫']], shoes: [['系带运动鞋', '米白色']] },
  'look-8': { tops: [['绞花针织开衫', '象牙白'], ['圆领短袖', '白色']], bottoms: [['打褶阔腿西裤', '暖灰色']], shoes: [['皮面乐福鞋', '棕色']], acc: [['方扣腰带', '棕色']] },
};

const partIndex = new Map();
for (const [outfitId, parts] of Object.entries(looks)) {
  for (const group of groups) {
    (parts[group.id] || []).forEach(([name, color], index) => {
      const id = [outfitId, group.id, index].join('/');
      partIndex.set(id, { id, name, color, group: group.name, outfitId });
    });
  }
}

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function action(label, className, handler) {
  const el = element('button', className, label);
  el.type = 'button';
  el.addEventListener('click', handler);
  return el;
}

const storageKey = 'forme.wardrobe.v1';

function preferences() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || '{}');
    const ids = value => Array.isArray(value) ? value.filter(id => typeof id === 'string') : [];
    return { favorites: new Set(ids(data.favorites)), pieces: new Set(ids(data.pieces).filter(id => partIndex.has(id))) };
  } catch {
    return { favorites: new Set(), pieces: new Set() };
  }
}

export function mountWardrobe({ piecesRoot, hotspotRoot, onPick, notify, onCounts }) {
  piecesRoot.classList.add('ward-pieces');
  hotspotRoot.classList.add('ward-hotspots');
  let saved = preferences();
  let catalog = [];
  let current;
  let dialog;
  let dialogMode;
  let canSeePieces = false;

  function counts() {
    const visible=new Set(catalog.map(asset=>asset.id));
    onCounts?.({ favorites:[...saved.favorites].filter(id=>visible.has(id)).length,
      pieces:[...saved.pieces].filter(id=>visible.has(partIndex.get(id)?.outfitId)).length });
  }

  function syncButtons() {
    const favorite = piecesRoot.querySelector('.ward-favorite');
    if (favorite && current) {
      const active = saved.favorites.has(current.id);
      favorite.textContent = active ? '♥ 已收藏' : '♡ 收藏';
      favorite.setAttribute('aria-pressed', String(active));
      favorite.setAttribute('aria-label', (active ? '取消收藏' : '收藏') + current.name);
    }
    for (const button of piecesRoot.querySelectorAll('[data-part]')) {
      const active = saved.pieces.has(button.dataset.part);
      const part = partIndex.get(button.dataset.part);
      button.textContent = active ? '✓' : '+';
      button.setAttribute('aria-pressed', String(active));
      button.setAttribute('aria-label', (active ? '移出备装清单：' : '加入备装清单：') + part.name);
      button.title = button.getAttribute('aria-label');
    }
  }

  function toggle(key, id) {
    // Read current values before writing so another open tab's selections are preserved.
    try {
      if (localStorage.getItem(storageKey)) saved = preferences();
    } catch { /* In-memory selections are available when browser storage is disabled. */ }
    const active = !saved[key].has(id);
    if (active) saved[key].add(id);
    else saved[key].delete(id);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ favorites: [...saved.favorites], pieces: [...saved.pieces] }));
    } catch {
      notify?.('浏览器存储不可用，本次选择仅在当前页面保留。');
    }
    syncButtons();
    counts();
    if (dialog?.open) drawDialog();
    return active;
  }

  function toggleFavorite(asset) {
    if (asset?.category !== 'outfit') return false;
    const active = toggle('favorites', asset.id);
    notify?.(active ? '已收藏「' + asset.name + '」' : '已取消收藏「' + asset.name + '」');
    return active;
  }

  function fillPieces() {
    piecesRoot.replaceChildren();
    if (!current) return;
    const header = element('div', 'ward-heading');
    header.append(element('h3', '', '服装部件'), action('', 'ward-favorite', () => toggleFavorite(current)));
    piecesRoot.append(header);
    const parts = looks[current.id];
    if (!parts) {
      piecesRoot.append(element('p', 'ward-empty', '这张服装参考图尚无分件记录。'));
      return;
    }
    const list = element('div', 'ward-groups');
    for (const group of groups) {
      const rows = parts[group.id] || [];
      const details = element('details', 'ward-group');
      details.dataset.group = group.id;
      details.name = 'forme-wardrobe-pieces';
      const summary = element('summary');
      summary.append(element('span', '', group.name), element('small', '', String(rows.length)), icon('chevron-down'));
      details.append(summary);
      rows.forEach(([name, color], index) => {
        const item = element('div', 'ward-part');
        const id = [current.id, group.id, index].join('/');
        const togglePart = action('', 'ward-add', () => toggle('pieces', id));
        togglePart.dataset.part = id;
        item.append(element('span', '', name), element('small', '', color), togglePart);
        details.append(item);
      });
      if (!rows.length) details.append(element('p', 'ward-empty', '这套造型未记录该类部件。'));
      list.append(details);
    }
    piecesRoot.append(list);
  }

  function fillHotspots() {
    hotspotRoot.replaceChildren();
    const parts = looks[current?.id];
    if (!parts) return;
    for (const group of groups.filter(group => parts[group.id]?.length)) {
      const label = parts[group.id].map(([name, color]) => name + ' · ' + color).join(' / ');
      const marker = action('', 'ward-marker', () => {
        if (!canSeePieces) onPick?.(current);
        const details = piecesRoot.querySelector('[data-group="' + group.id + '"]');
        if (details && !piecesRoot.hidden) {
          const disclosure = piecesRoot.closest('details');
          if (disclosure) disclosure.open = true;
          details.open = true;
          const summary = details.querySelector('summary');
          summary.focus({ preventScroll: true });
          details.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      });
      marker.setAttribute('aria-label', '查看' + group.name + '：' + label);
      marker.style.left = group.x + '%';
      marker.style.top = group.y + '%';
      marker.append(element('span', 'ward-tooltip', label));
      hotspotRoot.append(marker);
    }
  }

  function render({ outfit, full, showPieces, showHotspots, assets }) {
    if (assets) { catalog = assets; counts(); }
    const changed = current?.id !== outfit?.id;
    current = outfit;
    canSeePieces = Boolean(outfit && showPieces);
    piecesRoot.hidden = !canSeePieces;
    hotspotRoot.hidden = !full || !showHotspots || !looks[outfit?.id];
    if (changed) {
      fillPieces();
      fillHotspots();
      syncButtons();
    }
  }

  function drawDialog() {
    const isList = dialogMode === 'pieces';
    const ids = isList ? saved.pieces : saved.favorites;
    const title = isList ? '备装清单' : '收藏的服装';
    const header = element('div', 'ward-dialog-head');
    const heading = element('h2', '', title);
    const close = action('', 'ward-close', () => dialog.close());
    close.setAttribute('aria-label', '关闭' + title);
    close.append(icon('close'));
    header.append(heading, close);
    const body = element('div', 'ward-dialog-body');
    for (const id of ids) {
      const part = isList ? partIndex.get(id) : null;
      const asset = catalog.find(asset => asset.id === (isList ? part?.outfitId : id));
      if (!asset || (isList && !part)) continue;
      const row = element('div', 'ward-saved-row');
      const pick = action('', 'ward-pick', () => { dialog.close(); onPick?.(asset); });
      pick.setAttribute('aria-label', '试穿' + asset.name);
      const thumb = element('img');
      thumb.alt = ''; thumb.src = asset.src;
      const info = element('span', 'ward-saved-info');
      info.append(element('strong', '', part?.name || asset.name),
        element('small', '', isList ? [asset.name, part.group, part.color].join(' · ') : (asset.tag || '导入服装')));
      pick.append(thumb, info);
      const remove = action(isList ? '移出' : '取消收藏', 'ward-remove', () => {
        toggle(dialogMode, id);
        dialog.querySelector('.ward-remove, .ward-close')?.focus({ preventScroll: true });
      });
      remove.setAttribute('aria-label', (isList ? '移出' : '取消收藏') + (part?.name || asset.name));
      row.append(pick, remove);
      body.append(row);
    }
    if (!body.childElementCount) {
      body.append(element('p', 'ward-empty', isList ? '展开服装部件，点 + 加入需要准备的单品。' : '在服装部件上方点「收藏」，即可在这里找回这套服装。'));
    }
    dialog.replaceChildren(header, body);
  }

  function open(mode) {
    if (dialog?.open) return;
    dialogMode = mode;
    const modal = element('dialog', 'ward-dialog');
    dialog = modal;
    modal.setAttribute('aria-label', mode === 'pieces' ? '备装清单' : '收藏的服装');
    drawDialog();
    modal.addEventListener('click', event => {
      if (event.target !== modal) return;
      const rect = modal.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) modal.close();
    });
    modal.addEventListener('close', () => { modal.remove(); if (dialog === modal) dialog = null; }, { once: true });
    document.body.append(modal);
    modal.showModal();
  }

  window.addEventListener('storage', event => {
    if (event.key !== null && event.key !== storageKey) return;
    saved = preferences();
    syncButtons();
    counts();
    if (dialog?.open) drawDialog();
  });
  counts();
  return {
    render, toggleFavorite, isFavorite: id => saved.favorites.has(id),
    openFavorites: () => open('favorites'), openList: () => open('pieces'),
  };
}
