import { categories, initialState, seed, loadGallerySamples } from './catalog.js';
import { icon, decorateIcons } from './icons.js';
import { importAssets, loadLibrary, loadRender, openLibrary, saveDraft, saveLook, saveRender, isRemoved, isDemoRecord } from './library.js';
import { mountReviewWorkbench } from './review.js';
import { openAiDialog, openModelSettings, modelDialog } from './ai-dialog.js';
import { openMirror, mirrorForLook, restoreWorn, mirrorImage, mirrorReferences, wornClothingKey, loadMirror, matchedFace, faceRevision, prepareCharacter, withMatchedFace, matchedOutfit, prepareClothing, withOutfit } from './mirror.js';
import { openJobHistory, stableJSON } from './fitting-jobs.js';
import { exportBoard, lookThumbnail, exportStage, exportFittingGuide } from './board.js';
import { normalizeCharacter, renderCharacterPanel, reseedCharacter, characterBrief } from './character.js';
import { normalizeGrade, applyGrade, mountGrading } from './grading.js';
import { mountWardrobe } from './wardrobe.js';

const byId = id => document.getElementById(id);
const categoryIds = Object.keys(categories);
const assets = [...seed];
const looks = [];
const visibleAssets=()=>assets.filter(a=>!isRemoved('assets',a.id));
const visibleLooks=()=>looks.filter(a=>!isRemoved('looks',a.id) && !isDemoRecord(a));
const reviewLooks=()=>looks.filter(a=>!isRemoved('looks',a.id));
const renders = new Map();
const history = [];
const future = [];
const freshLook = () => ({ ...structuredClone(initialState), character:normalizeCharacter(), grading:normalizeGrade() });
let state = freshLook();
let activeCategory = 'outfit';
let activeStep = 'style';
let tuneTab = null;
let lastEditor = null;
let filter = '全部';
const extraStyles = { hair:'发型设计', tattoos:'纹身', details:'画面细节' };
const outfitStyles = { 'look-2':'日常', 'look-3':'派对', 'look-4':'日常', 'look-5':'居家', 'look-6':'正装' };
const wardrobeTags = ['全部','日常','运动','居家','正装','派对','街头'];
const framingLabels = { full:'全身', mid:'半身', portrait:'肖像' };
let focused = false;
let boardCollapsed = false;
let stageImageSrc = null;
let stageClothing = null;
let incomingFigure = null;
let lastOutfitClick = { id:null,time:0 };
let toastTimer;
let revision = 0;
let writeDraft = Promise.resolve();
const lookup = id => assets.find(item => item.id === id);
const picked = (category, from = state) => {
  const asset=lookup(from.slots[category]);
  const head=category === 'face' && faceRevision(asset?.id,from.faceMatchId);
  return head && asset ? {...asset,src:head.portraitSrc} : asset;
};
const selected = (from = state) => categoryIds.map(key => picked(key, from)).filter(Boolean);
const panel = byId('studio-dialog');
const grading = mountGrading(byId('grade-controls'), {
  onPreview: value => applyGrade(byId('visual-stage'),value),
  onChange: value => change({ ...state, grading:normalizeGrade(value) })
});
const wardrobe = mountWardrobe({
  piecesRoot:byId('wardrobe-pieces'), hotspotRoot:byId('wardrobe-hotspots'), notify,
  onPick(asset) { filter = '全部'; choose(asset); },
  onCounts({favorites,pieces}) {
    badge('nav-favorites',favorites);
    badge('nav-list',pieces);
    queueMicrotask(syncFavorites);
  }
});

function badge(id, count) {
  const badgeNode = byId(id).querySelector('small');
  badgeNode.textContent = String(count);
  badgeNode.hidden = !count;
}

function node(tag, className = '', content = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = content;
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
  image.src = src;
  image.alt = alt;
  return image;
}
function notify(message) {
  const toast = byId('toast');
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3100);
}
function normalize(saved) {
  if (!saved?.slots) return freshLook();
  const slots = {};
  for (const key of categoryIds) {
    const asset = lookup(saved.slots[key]);
    slots[key] = asset?.category === key ? asset.id : null;
  }
  const restored = { slots, ...(saved.mirror?.layers?{mirror:saved.mirror}:{}),
    ...(faceRevision(slots.face,saved.faceMatchId)?{faceMatchId:saved.faceMatchId}:{}), renderId: renders.has(saved.renderId) ? saved.renderId : null,
    character:normalizeCharacter(saved.character), grading:normalizeGrade(saved.grading) };
  const position=stagePosition(saved.position);
  if (position.x || position.y) restored.position=position;
  if (restored.mirror) return syncWorn(restored,saved.mirror.version ? restored.mirror : restoreWorn(restored));
  const head=faceRevision(slots.face,restored.faceMatchId) || matchedFace(slots.face);
  if (head && matchedOutfit(slots.outfit) && (head.id!=='head-1' || !lookup(slots.outfit)?.figure))
    return syncWorn(restored,mirrorForLook(restored));
  return restored;
}
function syncWorn(snapshot,mirror) {
  const refs=mirrorReferences(mirror);
  const head=refs.find(r=>r.slot==='head');
  const face=lookup(head?.sourceId)?.category==='face' ? head.sourceId : null;
  const garments=refs.filter(r=>lookup(r.sourceId)?.category==='outfit' && (r.slot!=='shoes' || lookup(r.sourceId)?.local));
  const outfit=garments.find(r=>r.sourceId===snapshot.slots.outfit)?.sourceId || garments[0]?.sourceId || null;
  const next={...snapshot,mirror:{...mirror,version:2},slots:{...snapshot.slots,face,outfit}};
  if (face!==snapshot.slots.face) next.character={...snapshot.character,name:''};
  if (faceRevision(face,head?.id)) next.faceMatchId=head.id;
  else delete next.faceMatchId;
  return next;
}
function persist() {
  const snapshot = structuredClone(state);
  const version = ++revision;
  byId('status-text').textContent = '正在保存草稿…';
  writeDraft = writeDraft.then(() => saveDraft(snapshot)).then(() => {
    if (version === revision) byId('status-text').textContent = '草稿已保存至本机';
  }).catch(() => {
    if (version === revision) byId('status-text').textContent = '草稿保存失败，请检查本地存储空间';
  });
}
function change(next) {
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  history.push(state);
  if (history.length > 60) history.shift();
  future.length = 0;
  state = next;
  render();
  persist();
}
function travel(from, to) {
  if (!from.length) return;
  to.push(state);
  state = from.pop();
  render();
  persist();
}
function choose(asset, head = asset.category === 'face' ? faceRevision(asset.id,state.faceMatchId) || matchedFace(asset.id) : null, grading=state.grading) {
  const worn=state.mirror && mirrorReferences(state.mirror).some(r=>r.sourceId===asset.id && r.slot!=='head' && (r.slot!=='shoes' || asset.local));
  const outfit=asset.category==='outfit' && matchedOutfit(asset.id);
  if (asset.category==='face' && !head) return matchAndChoose(asset);
  if (asset.category==='outfit' && !outfit) return prepareAndWear(asset,grading);
  activeStep = 'style';
  tuneTab = null;
  activeCategory = asset.category;
  const same=state.slots[asset.category]===asset.id && grading===state.grading;
  if (same && (!head || head.id===(state.mirror?.layers.head?.id || state.faceMatchId || 'head-1')) &&
      (!outfit || !state.mirror || worn)) { render(); return; }
  const slots = { ...state.slots, [asset.category]: asset.id };
  const character = asset.category === 'face' && state.slots.face!==asset.id ? { ...state.character, name:'' } : state.character;
  const next = { ...state, slots, character, grading, renderId:null };
  if (asset.category==='face') {
    if(head) next.faceMatchId=head.id;
    else delete next.faceMatchId;
  }
  if (head && (state.mirror || matchedOutfit(slots.outfit))) next.mirror=withMatchedFace(mirrorForLook(state),head);
  if (outfit && (state.mirror || !asset.figure || state.slots.face!=='face-1' || state.faceMatchId && state.faceMatchId!=='head-1') &&
      (state.mirror || !slots.face || matchedFace(slots.face))) next.mirror=withOutfit(mirrorForLook(state),outfit);
  change(next.mirror ? syncWorn(next,next.mirror) : next);
}
async function prepareAndWear(asset,grading) {
  try {
    const item=await prepareClothing(asset,state);
    if (item) choose(asset,null,grading);
  } catch(error) { notify(error.message); }
}
async function matchAndChoose(asset) {
  try {
    const head=await prepareCharacter(asset,state);
    if (head) choose(asset,head);
  } catch (error) { notify(error.message); }
}
function setCategory(category) {
  activeStep = 'style';
  tuneTab = Object.hasOwn(extraStyles, category) ? category : null;
  if (!tuneTab) activeCategory = category;
  filter = '全部';
  render();
}
function categoryButton(key, mobile = false) {
  const isActive = (tuneTab || activeCategory) === key;
  const element = button('category' + (isActive ? ' selected' : ''), '', () => {
    setCategory(key);
    if (mobile) panel.close();
  });
  element.dataset.category = key;
  element.setAttribute('aria-pressed', isActive);
  element.append(icon(key), node('span', '', categories[key]?.label || extraStyles[key]));
  if (isActive) element.append(node('span', 'category-indicator'));
  return element;
}
function drawCategories() {
  const keys = ['face','hair','makeup','outfit','prop','scene','pose','tattoos','details'];
  byId('categories').replaceChildren(...keys.map(key => categoryButton(key)));
  byId('mobile-category').querySelector('span').textContent = extraStyles[tuneTab] || categories[activeCategory].label;
}
function assetButton(asset, index) {
  const isActive = state.slots[asset.category] === asset.id;
  const fullImage = asset.figure || asset.category === 'pose' || (asset.sample && asset.category === 'outfit');
  const card = button('asset-card' + (fullImage ? '' : ' photo') + (isActive ? ' selected' : ''), '', event => {
    if (asset.category === 'outfit' && event.detail > 0) {
      const now = performance.now();
      if (lastOutfitClick.id === asset.id && now-lastOutfitClick.time < 430) {
        lastOutfitClick.id = null;
        wardrobe.toggleFavorite(asset);
        drawInspector();
        return;
      }
      lastOutfitClick = { id:asset.id,time:now };
    }
    choose(asset);
  });
  card.setAttribute('aria-label', asset.name);
  card.dataset.assetId = asset.id;
  card.setAttribute('aria-pressed', isActive);
  card.title = asset.sample ? asset.name + ' · 图库试用' : asset.name;
  if (asset.tone) card.style.setProperty('--card-bg', 'linear-gradient(130deg,' + asset.tone + ',#93968b)');
  const portrait = asset.category === 'face' && matchedFace(asset.id)?.portraitSrc;
  card.append(photo(portrait || asset.src), node('span', 'asset-id', String(index + 1).padStart(2, '0')), node('span', 'asset-name', asset.name));
  if (isActive) { const check = node('span', 'card-check'); check.append(icon('check')); card.append(check); }
  return card;
}
function syncFavorites() {
  const control = byId('favorite-current');
  const on = wardrobe.isFavorite(state.slots.outfit);
  control.setAttribute('aria-pressed',String(on));
  control.title = on ? '取消收藏当前服装' : '收藏当前服装';
  control.setAttribute('aria-label',control.title);
  for (const card of byId('asset-grid').children) {
    const old = card.querySelector('.card-heart');
    if (!wardrobe.isFavorite(card.dataset.assetId)) old?.remove();
    else if (!old) {
      const heart = node('span','card-heart');
      heart.append(icon('heart')); card.append(heart);
    }
  }
}
function drawInspector() {
  const editor = activeStep === 'style' ? tuneTab : activeStep;
  byId('asset-view').hidden = Boolean(editor);
  byId('character-panel').hidden = !editor;
  byId('workspace').classList.toggle('editing-character', Boolean(editor));
  byId('workspace').classList.toggle('browsing-outfits', !editor && activeCategory === 'outfit');
  if (editor) {
    const faceName = picked('face')?.name || '', outfitName = picked('outfit')?.name || '';
    // Keep an in-progress identity or story edit when only the preview grade changes.
    if (lastEditor?.tab !== editor || lastEditor.character !== state.character ||
        lastEditor.faceName !== faceName || lastEditor.outfitName !== outfitName || lastEditor.layered!==Boolean(state.mirror)) {
      lastEditor = {tab:editor, character:state.character, faceName, outfitName,layered:Boolean(state.mirror)};
      renderCharacterPanel(byId('character-panel'),{...lastEditor,commit:commitCharacter,onPreview:previewCharacter});
    }
  }
  wardrobe.render({outfit:picked('outfit'),assets:visibleAssets(),
    full:state.character.framing === 'full',showPieces:!editor && activeCategory === 'outfit',
    showHotspots:!editor && activeCategory === 'outfit' && previewKind() === 'sample' && state.character.framing === 'full'});
  byId('pieces-disclosure').hidden = Boolean(editor) || activeCategory !== 'outfit';
  if (editor) return;
  const items = visibleAssets().filter(asset => asset.category === activeCategory);
  const tags = activeCategory === 'outfit' ? [...wardrobeTags] : ['全部','内置','已导入'];
  if (activeCategory === 'outfit' && items.some(asset => asset.local)) tags.push('已导入');
  if (items.some(asset => asset.sample)) tags.push('图库试用');
  if (!tags.includes(filter)) filter = '全部';
  byId('category-title').textContent = categories[activeCategory].title;
  const favoriteButton = byId('favorite-current');
  favoriteButton.hidden = activeCategory !== 'outfit';
  favoriteButton.disabled = !picked('outfit');
  byId('tune-current').hidden = !['face','makeup','prop'].includes(activeCategory);
  byId('asset-count').textContent = String(items.length).padStart(2, '0');
  byId('filters').replaceChildren(...tags.map(tag => {
    const tab = button(filter === tag ? 'active' : '', tag, () => { filter = tag; drawInspector(); });
    if (activeCategory === 'outfit') tab.prepend(icon(({全部:'layers',日常:'outfit',运动:'tattoos',居家:'studio',正装:'outfit',派对:'sparkles',街头:'bag'})[tag] || 'upload'));
    tab.setAttribute('aria-pressed', filter === tag);
    return tab;
  }));
  const visible = items.filter(asset => filter === '全部' || (filter === '已导入' && asset.local) || (filter === '内置' && !asset.local && !asset.sample) ||
    (filter === '图库试用' && asset.sample) || filter === (outfitStyles[asset.id] || asset.tag));
  const grid = byId('asset-grid');
  grid.replaceChildren(...visible.map(asset => assetButton(asset, items.indexOf(asset))));
  if (!visible.length) grid.append(node('div','empty-assets','这个分类还没有素材。'));
  syncFavorites();
}
function previewKind(from = state) {
  if (from.renderId && renders.has(from.renderId)) return 'result';
  if (from.mirror) return 'mirror';
  if (picked('outfit', from)?.figure && from.slots.face === 'face-1' && !from.slots.makeup && !from.slots.prop) return 'sample';
  return 'board';
}
async function showStageImage(src, alt, clothing = null) {
  if (src === stageImageSrc && clothing === stageClothing) return;
  const figure = byId('figure');
  const frame = figure.parentElement;
  const animate = clothing!==null && stageClothing!==null && clothing!==stageClothing && figure.getAttribute('src') !== src
    && figure.complete && figure.naturalWidth > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  stageImageSrc = src;
  stageClothing = clothing;
  incomingFigure?.remove();
  incomingFigure = null;
  frame.classList.remove('changing');
  if (!src) return;
  if (!animate) {
    figure.src = src;
    figure.alt = alt;
    return;
  }

  const next = photo(src);
  incomingFigure = next;
  try {
    await next.decode();
  } catch {
    if (incomingFigure === next) {
      incomingFigure = null;
      stageImageSrc = null;
      notify('无法载入这套搭配，已保留上一张预览。');
    }
    return;
  }
  // A newer choice or a switch to the reference board can supersede the decode.
  if (incomingFigure !== next) return;
  next.className = 'figure figure-incoming';
  next.draggable = false;
  figure.after(next);
  // Flush the resting layout so rapid changes also restart the outgoing mask and scan line.
  frame.getBoundingClientRect();
  frame.classList.add('changing');
  next.addEventListener('animationend', () => {
    if (incomingFigure !== next) return;
    figure.replaceWith(next);
    next.id = 'figure';
    next.className = 'figure';
    next.alt = alt;
    frame.classList.remove('changing');
    incomingFigure = null;
  }, { once:true });
}
function drawStage() {
  const preview = previewKind();
  const kind = preview === 'board' && boardCollapsed ? 'reference' : preview;
  const movable=kind==='sample' || kind==='mirror';
  const handle=byId('figure-handle');
  handle.tabIndex=movable ? 0 : -1;
  handle.title=movable ? '拖动角色调整位置，方向键微调' : '';
  displayPosition(movable ? state.position : null);
  byId('center-figure').hidden=!movable || !state.position;
  const scene = picked('scene');
  const face = picked('face');
  const outfit = picked('outfit');
  const reference = outfit?.figure && face && face.id !== 'face-1'
    ? face : outfit || face || picked('prop') || picked('makeup');
  const showFigure = kind === 'sample' || (kind === 'reference' && reference?.figure);
  const figureSrc = showFigure && outfit?.src;
  if (figureSrc) {
    const current = byId('figure');
    const syncHotspots = image => {
      if (picked('outfit')?.src === figureSrc && image.naturalWidth) {
        byId('wardrobe-hotspots').style.aspectRatio = image.naturalWidth + ' / ' + image.naturalHeight;
      }
    };
    if (current.getAttribute('src') === figureSrc && current.complete) syncHotspots(current);
    else if (byId('wardrobe-hotspots').dataset.src !== figureSrc) {
      const image = new Image(); image.onload = () => syncHotspots(image); image.src = figureSrc;
    }
    byId('wardrobe-hotspots').dataset.src = figureSrc;
  }
  const chosen = state.mirror ? [...mirrorReferences(state.mirror),...selected().filter(r=>!['face','outfit'].includes(r.category))] : selected();
  const cssUrl = item => item ? 'url("' + item.src + '")' : 'none';
  byId('backdrop').style.backgroundImage = cssUrl(scene);
  byId('scene-thumb').style.backgroundImage = cssUrl(scene);
  byId('scene-name').textContent = scene?.name || '未选择';
  const mirrorHead=state.mirror && mirrorReferences(state.mirror).find(r=>r.category==='face');
  byId('face-name').textContent = state.character.name || (mirrorHead?mirrorHead.name.replace(/^头部 · /,''):face?.name) || '未选择';
  byId('profile-meta').textContent = [state.character.age && state.character.age+' 岁',state.character.city].filter(Boolean).join(' · ');
  byId('face-image').hidden = !face;
  const useOutfitPortrait = Boolean(showFigure && face?.id === 'face-1');
  byId('face-image').classList.toggle('outfit-portrait',useOutfitPortrait);
  if (mirrorHead||face) byId('face-image').src = mirrorHead?.src || (useOutfitPortrait ? outfit.src : face.src);
  if(mirrorHead)byId('face-image').hidden=false;
  byId('stage').classList.toggle('generated', kind === 'result');
  byId('workspace').classList.toggle('reference-mode', kind === 'board');
  byId('figure-zone').hidden = kind === 'board' || (kind === 'reference' && !reference);
  byId('framing').disabled = !showFigure && kind !== 'mirror';
  previewCharacter(state.character);
  applyGrade(byId('visual-stage'),state.grading);
  grading.render(state.grading,showFigure ? outfit.src : face?.src, Boolean(showFigure));
  if (kind === 'mirror') {
    const snapshot=state;
    mirrorImage(snapshot.mirror,snapshot.character).then(src=>{if(state===snapshot)showStageImage(src,'当前分件搭配',wornClothingKey(snapshot.mirror));}).catch(e=>notify(e.message));
  } else if (kind === 'result') {
    showStageImage(renders.get(state.renderId).src, '当前搭配的 AI 试装结果');
  } else if (kind !== 'board' && reference) {
    showStageImage(reference.src, reference.name + (reference.figure ? '全身样片' : '参考原图'),
      kind==='sample' ? (matchedOutfit(outfit.id) ? wornClothingKey(mirrorForLook(state)) : outfit.id) : null);
  } else showStageImage(null, '');
  const board = byId('reference-board');
  board.hidden = kind !== 'board';
  byId('board-open').hidden = kind !== 'reference';
  byId('board-open').setAttribute('aria-expanded', String(!board.hidden));
  if (!board.hidden) {
    const cards = byId('board-cards');
    cards.replaceChildren();
    for (const asset of chosen) {
      const card = node('div','board-card');
      card.append(photo(asset.src), node('span','',categories[asset.category].short + ' · ' + asset.name));
      cards.append(card);
    }
    if (!chosen.length) cards.append(node('p','dialog-hint','从素材库选择第一件素材。'));
    byId('board-note').hidden = !chosen.length;
  }
  const sourceLabel = reference ? categories[reference.category].short + (reference.figure ? '样片' : '原图') + ' · 待合成' : (scene ? '场景预览' : '空舞台');
  byId('preview-type').textContent = { mirror:'分件试衣镜',sample:'穿搭样片', board:'搭配参考板', result:'AI 试装结果', reference:sourceLabel }[kind];
  byId('selected-count').textContent = chosen.length + ' 项素材';
  byId('download-result').hidden = kind !== 'result';
  byId('ai-button').disabled = byId('save-button').disabled = byId('export').disabled = !chosen.length && !state.mirror;
}
function setBoardCollapsed(collapsed) {
  boardCollapsed = collapsed;
  try { sessionStorage.setItem('forme.boardCollapsed', String(collapsed)); } catch { /* The view still works without storage. */ }
  drawStage();
  byId(collapsed ? 'board-open' : 'board-close').focus({ preventScroll:true });
}
function render() {
  document.querySelectorAll('[data-step]').forEach(control => {
    const current = control.dataset.step === activeStep;
    control.classList.toggle('nav-active',current);
    if (current) control.setAttribute('aria-current','page');
    else control.removeAttribute('aria-current');
  });
  byId('workspace').classList.toggle('style-step',activeStep === 'style');
  drawStage(); drawInspector(); drawCategories();
  badge('nav-looks',visibleLooks().length);
  byId('undo').disabled = !history.length;
  byId('redo').disabled = !future.length;
}
function previewCharacter(character) {
  const workspace = byId('workspace');
  const canFrame = !byId('framing').disabled;
  const framing = canFrame ? character.framing : 'full';
  workspace.dataset.framing = framing;
  if(state.mirror && previewKind()==='mirror' && character!==state.character){
    const ticket=++bodyPreviewTicket;
    const snapshot=state;
    mirrorImage(state.mirror,character).then(src=>{if(ticket===bodyPreviewTicket&&snapshot===state)showStageImage(src,'当前体型试穿预览',wornClothingKey(snapshot.mirror));}).catch(e=>notify(e.message));
  }
  byId('framing').querySelector('span').textContent = framingLabels[framing];
}
let bodyPreviewTicket=0;
function commitCharacter(value) {
  const character = normalizeCharacter(value);
  const sameDirection = characterBrief(character) === characterBrief(state.character);
  change({ ...state, character, renderId:sameDirection ? state.renderId : null });
}
function step(name) {
  activeStep = name;
  tuneTab = null;
  if (focused) toggleFocus();
  render();
}
function randomLook() {
  const visible = activeStep === 'style' && activeCategory === 'outfit' && !tuneTab
    ? [...byId('asset-grid').querySelectorAll('[data-asset-id]')].map(card => lookup(card.dataset.assetId)).filter(Boolean) : [];
  const pool = visible.length ? visible : visibleAssets().filter(a=>a.category==='outfit');
  if (!pool.length) {notify('服装库为空，请导入服装或从回收站恢复。');return;}
  const alternatives = pool.filter(a=>a.id !== state.slots.outfit);
  const outfit = alternatives.length ? alternatives[Math.floor(Math.random()*alternatives.length)] : pool[0];
  const grades = ['daylight','soft-film','cool-studio','blue-hour'];
  activeStep = 'style'; activeCategory = 'outfit'; tuneTab = null;
  if (!visible.length) filter = '全部';
  choose(outfit,null,normalizeGrade({grade:grades[Math.floor(Math.random()*grades.length)],realism:55+Math.floor(Math.random()*45)}));
  if(state.slots.outfit===outfit.id) notify('随机搭配 · ' + outfit.name);
}
function showDialog(title, body) {
  const head = node('div','dialog-head');
  const heading = node('h2','',title);
  heading.id = 'modal-heading';
  const dismiss = button('','',() => panel.close());
  dismiss.setAttribute('aria-label','关闭');
  dismiss.append(icon('close'));
  head.append(heading,dismiss);
  panel.setAttribute('aria-labelledby','modal-heading');
  panel.replaceChildren(head,body);
  panel.showModal();
}
async function addFiles(files, category) {
  const added = await importAssets(files, category);
  assets.unshift(...added);
  if (category === 'face' || category === 'outfit') {
    for (const asset of added) {
      try { await (category==='face'?prepareCharacter:prepareClothing)(asset,state); }
      catch (error) { notify('原图已入库。' + error.message); }
    }
  }
  drawInspector();
  return added;
}
function reviewContext(extra = {}) {
  return {
    ui: { node, button, photo, notify },
    notify,
    lookup,
    looks: () => reviewLooks(),
    isRemoved: id => isRemoved('looks', id),
    renders,
    dialog: extra.dialog,
    refreshLooks: extra.refreshLooks,
    onLooksAdded(added) {
      for (const look of added) {
        const index = looks.findIndex(item => item.id === look.id);
        if (index >= 0) looks[index] = look;
        else looks.unshift(look);
      }
      badge('nav-looks', visibleLooks().length);
    },
    onLooksRemoved(ids) {
      for (const id of ids) {
        const index = looks.findIndex(item => item.id === id);
        if (index >= 0) looks.splice(index, 1);
      }
      badge('nav-looks', visibleLooks().length);
    },
    async returnToEdit(item) {
      const snapshot = item.kind === 'job' ? { ...item.state, renderId: item.source.result } : item.state;
      await restoreRender(snapshot);
      activeStep = 'style'; tuneTab = null; filter = '全部';
      change(normalize(snapshot));
      render();
      notify('已载入「' + item.name + '」，可继续修改');
      if (snapshot?.mirror) byId('open-mirror').click();
    },
  };
}
function browse(mode,initialCategory='all', initialTab='list') {
  openLibrary({ mode, assets: [...assets], looks, initialCategory, initialTab, onLibraryChange:render, onImport: addFiles,
    facePortrait: id => matchedFace(id)?.portraitSrc,
    onPrepare: asset => asset.category === 'face' ? matchAndChoose(asset) : editMirror(asset),
    mountReview: mode === 'looks' ? (host, extra) => mountReviewWorkbench(host, reviewContext(extra)) : undefined,
    onApplyAsset(asset) { filter = '全部'; return choose(asset); },
    async onApplyLook(look) {
      await restoreRender(look.state);
      activeStep = 'style'; tuneTab = null;
      filter = '全部';
      change(normalize(look.state));
      render();
      notify('已载入「' + look.name + '」');
    }
  });
}
async function restoreRender(saved) {
  if(saved?.mirror)await loadMirror();
  const id = saved?.renderId;
  if (id && !renders.has(id)) {
    const image = await loadRender(id);
    if (image) renders.set(id, image);
  }
}
function saveDialog(duplicate = false) {
  const snapshot = structuredClone(state);
  const chosen = selected(snapshot);
  const form = node('form');
  const label = node('label','','造型名称');
  const input = document.createElement('input');
  input.required = true; input.maxLength = 80;
  input.value = snapshot.mirror ? (snapshot.character.name||'分件搭配')+' · '+(mirrorReferences(snapshot.mirror).find(r=>['top','dress','suit'].includes(r.slot))?.name.split(' · ').pop()||'试衣镜') : [snapshot.character.name || picked('face',snapshot)?.name,picked('outfit',snapshot)?.name].filter(Boolean).join(' · ') || '我的造型';
  if (duplicate) input.value += ' · 副本';
  label.append(input);
  const error = node('div','dialog-error');
  error.setAttribute('role','alert');
  const submit = node('button','save-confirm','保存到造型册');
  form.append(label,error,submit);
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const name = input.value.trim();
    if (!name) { error.textContent = '请输入造型名称。'; input.focus(); return; }
    submit.disabled = true; submit.textContent = '保存中…';
    try {
      const thumb = await lookThumbnail(chosen, await stageOptions(snapshot));
      const saved = await saveLook(name,snapshot,thumb);
      looks.unshift(saved);
      badge('nav-looks',visibleLooks().length);
      if (panel.contains(form)) panel.close();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const from = byId('stage').getBoundingClientRect(), to = byId('nav-looks').getBoundingClientRect();
        const cover = photo(saved.thumbnail);
        cover.className = 'saved-flyer';
        cover.style.left = (from.left + from.width*.48) + 'px';
        cover.style.top = (from.top + from.height*.4) + 'px';
        document.body.append(cover);
        const rect = cover.getBoundingClientRect();
        const flight = cover.animate([
          {transform:'translate(0,0) scale(1)', opacity:.9},
          {transform:'translate('+(to.left-rect.left)+'px,'+(to.top-rect.top)+'px) scale(.16)', opacity:.25}
        ],{duration:540,easing:'cubic-bezier(.5,0,.2,1)'});
        flight.finished.then(()=>cover.remove(),()=>cover.remove());
      }
      notify('「' + name + '」已保存到造型册');
    } catch (err) { error.textContent = err.message || '保存失败，请重试。'; submit.disabled = false; submit.textContent = '保存到造型册'; }
  };
  showDialog('保存造型',form);
  input.focus(); input.select();
}
function summaryDialog() {
  const list = node('div','chosen-list');
  const items=state.mirror?[...mirrorReferences(state.mirror),...selected().filter(r=>!['face','outfit'].includes(r.category))]:selected();
  for (const asset of items) {
    const row = node('div','chosen-row');
    const clear = button('','移除',() => {
      panel.close();
      if(asset.slot){const mirror=structuredClone(state.mirror);delete mirror.layers[asset.slot];change(syncWorn({...state,renderId:null},mirror));return;}
      change({ ...state, slots: { ...state.slots,[asset.category]:null }, renderId:null });
    });
    clear.setAttribute('aria-label','移除' + asset.name);
    row.append(photo(asset.src),node('small','',categories[asset.category]?.short||'部件'),node('span','',asset.name),clear);
    list.append(row);
  }
  if (!list.childElementCount) list.append(node('p','dialog-hint','当前搭配为空。请从资产面板选择素材。'));
  showDialog('当前搭配',list);
}
async function stageOptions(snapshot,density) {
  const sample = previewKind({...snapshot,renderId:null}) === 'sample';
  return { stageSrc:snapshot.mirror ? await mirrorImage(snapshot.mirror,snapshot.character,density) : sample ? picked('outfit',snapshot)?.src : null, sceneSrc:picked('scene',snapshot)?.src,
    resultSrc:renders.get(snapshot.renderId)?.src, character:snapshot.character, grading:snapshot.grading, position:snapshot.position };
}
function moreDialog() {
  const list = node('div','studio-menu');
  const action = (name, run) => list.append(button('',name,async () => {
    panel.close();
    try { await run(); } catch (err) { notify(err.message || '操作失败，请重试。'); }
  }));
  action('定装任务',()=>openJobHistory(jobContext()));
  action('导出 4K 预览图',async () => {
    if (previewKind() === 'board') {
      notify('当前为素材参考搭配，请导出搭配板，或先生成 AI 试装图。');
      return;
    }
    const blob = await exportStage(await stageOptions(state,3));
    downloadImage(blob,'FORME-preview-4K-' + Date.now() + '.png'); notify('已导出 3840 × 2160 PNG');
  });
  action('导出搭配板',() => byId('export').click());
  action('另存为造型副本',() => saveDialog(true));
  action('复制本机造型链接',async () => {
    const snapshot = structuredClone(state);
    const name = [snapshot.character.name || picked('face',snapshot)?.name,picked('outfit',snapshot)?.name].filter(Boolean).join(' · ') || '造型';
    const existing = visibleLooks().find(look=>JSON.stringify(normalize(look.state)) === JSON.stringify(snapshot));
    const look = existing || await saveLook(name,snapshot,await lookThumbnail(selected(snapshot),await stageOptions(snapshot)));
    if (!existing) { looks.unshift(look); badge('nav-looks',visibleLooks().length); }
    const url = new URL(location.href);
    url.hash = new URLSearchParams({look:look.id}).toString();
    const field = node('input'); field.readOnly = true; field.value = url.href;
    const controls = node('div');
    controls.append(node('p','dialog-hint','在此设备的同一浏览器中打开，可恢复这套造型。'),field);
    const copy = button('save-confirm','复制链接',async () => {
      try { await navigator.clipboard.writeText(field.value); panel.close(); notify('本机造型链接已复制'); }
      catch { field.focus(); field.select(); notify('已选中链接，可手动复制'); }
    });
    controls.append(copy); showDialog('本机造型链接',controls); field.select();
  });
  action('预览设置',() => {
    const controls = node('div','studio-menu');
    const motion = node('label','settings-choice','开启背景视差');
    const input = document.createElement('input'); input.type='checkbox';
    input.checked = byId('workspace').dataset.parallax !== 'off';
    input.onchange = () => {
      byId('workspace').dataset.parallax = input.checked ? 'on':'off';
      byId('backdrop').style.removeProperty('translate');
      try { localStorage.setItem('forme.parallax',String(input.checked)); } catch {}
    };
    motion.prepend(input);
    controls.append(motion,node('p','dialog-hint','左右方向键切换服装，F 切换专注预览，Esc 收起参考板。'));
    showDialog('预览设置',controls);
  });
  showDialog('更多操作',list);
}
function toggleFocus() {
  focused = !focused;
  byId('workspace').classList.toggle('focus-mode',focused);
  byId('focus-exit').hidden = !focused;
  byId(focused ? 'focus-exit' : 'focus').focus();
}
function downloadImage(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href),60000);
}
const guides=new Map();
async function fittingReferences(snapshot) {
  const refs=selected(snapshot);
  if(!snapshot.mirror && !(snapshot.position && previewKind({...snapshot,renderId:null})==='sample')) return refs;
  await loadMirror();
  const key=stableJSON([snapshot.mirror || snapshot.slots.outfit,snapshot.character.height,snapshot.character.build,snapshot.slots.scene,snapshot.grading,snapshot.position]);
  if(!guides.has(key)){
    if(guides.size>=8){
      const first=guides.keys().next().value;guides.get(first).then(url=>setTimeout(()=>URL.revokeObjectURL(url),60000),()=>{});guides.delete(first);
    }
    guides.set(key,stageOptions(snapshot).then(exportFittingGuide).then(URL.createObjectURL).catch(e=>{guides.delete(key);throw e;}));
  }
  return [{name:'镜面合成 · 位置与比例',category:'guide',src:await guides.get(key)},
    ...(snapshot.mirror ? [...mirrorReferences(snapshot.mirror),...refs.filter(r=>!['face','outfit'].includes(r.category))] : refs)];
}
function jobContext() {
  return {dialog:modelDialog,references:fittingReferences,
    async save(job,blob){
      const result=await saveRender(blob,'render-'+job.id);renders.set(result.id,result);
      if(stableJSON({...state,renderId:null})===stableJSON({...job.snapshot,renderId:null}))
        change({...state,renderId:result.id});
      notify('成图已保存到对应的定装任务');return result;
    },
    async apply(job){
      const next={...job.snapshot,renderId:job.result};await restoreRender(next);change(normalize(next));
    }
  };
}
async function editMirror(sourceAsset){
  const snapshot=structuredClone(state),resultSrc=renders.get(snapshot.renderId)?.src;
  if (!snapshot.mirror) {
    const face=picked('face',snapshot), garment=picked('outfit',snapshot);
    if (face && !faceRevision(face.id,snapshot.faceMatchId) && !matchedFace(face.id)) {
      const head=await prepareCharacter(face,snapshot);
      if (!head) return;
      snapshot.faceMatchId=head.id;
    }
    if (garment && !matchedOutfit(garment.id) && sourceAsset?.id!==garment.id) {
      if (!await prepareClothing(garment,snapshot)) return;
    }
  }
  await openMirror({snapshot,assets:visibleAssets(),sourceAsset:sourceAsset?.category ? sourceAsset : null,scene:picked('scene')?.src,resultSrc,onGenerate:()=>byId('ai-button').click(),
    async onApply(mirror,character){
      const same=JSON.stringify(mirror)===JSON.stringify(snapshot.mirror)&&JSON.stringify(character)===JSON.stringify(snapshot.character);
      change(syncWorn({...snapshot,character,renderId:same?snapshot.renderId:null},mirror));
    },
    async onCompare(){
      const dialog=modelDialog('试衣镜与成图','<div class="compare-images"></div>');
      const pair=dialog.querySelector('div.compare-images');
      if(snapshot.mirror)pair.append(photo(await mirrorImage(snapshot.mirror,snapshot.character),'搭配参考'));
      else if(picked('outfit'))pair.append(photo(picked('outfit').src,'搭配参考'));
      pair.append(photo(resultSrc,'定装成图'));
    }
  });
}
function stagePosition(value) {
  const limit=n=>Number.isFinite(n) ? Math.max(-.45,Math.min(.45,Math.round(n*10000)/10000)) : 0;
  return {x:limit(value?.x),y:limit(value?.y)};
}
function displayPosition(value) {
  byId('figure-placement').style.translate=(value?.x || 0)*100+'% '+(value?.y || 0)*100+'%';
}
function bindPlacement() {
  const handle=byId('figure-handle');
  let drag, suppressClick=false;
  function commit(position) {
    const next={...state,renderId:null};
    if (position.x || position.y) next.position=position;
    else delete next.position;
    change(next);
  }
  handle.onpointerdown=e=>{
    if (handle.tabIndex!==0 || !e.isPrimary || e.button!==0) return;
    const box=byId('visual-stage').getBoundingClientRect();
    const marker=e.target.closest('button');
    suppressClick=false;
    drag={id:e.pointerId,startX:e.clientX,startY:e.clientY,box,origin:stagePosition(state.position),snapshot:state,moved:false};
    if (!marker) handle.focus({preventScroll:true});
    (marker || handle).setPointerCapture(e.pointerId);
  };
  function positionAt(e) {
    return stagePosition({x:drag.origin.x+(e.clientX-drag.startX)/drag.box.width,
      y:drag.origin.y+(e.clientY-drag.startY)/drag.box.height});
  }
  handle.onpointermove=e=>{
    if (drag?.id!==e.pointerId || drag.snapshot!==state) return;
    if (!drag.moved && Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<4) return;
    drag.moved=true;
    handle.classList.add('dragging');
    displayPosition(positionAt(e));
  };
  handle.onpointerup=e=>{
    if (drag?.id!==e.pointerId) return;
    suppressClick=drag.moved;
    if (drag.moved && drag.snapshot===state) commit(positionAt(e));
    drag=null;
    handle.classList.remove('dragging');
  };
  handle.addEventListener('click',e=>{
    if (suppressClick && e.detail) { e.preventDefault(); e.stopPropagation(); }
    suppressClick=false;
  },true);
  handle.onlostpointercapture=handle.onpointercancel=()=>{
    if (!drag) return;
    drag=null;
    handle.classList.remove('dragging');
    drawStage();
  };
  handle.onkeydown=e=>{
    if (e.target!==handle || handle.tabIndex!==0 || e.ctrlKey || e.metaKey || e.altKey) return;
    const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if (!directions[e.key] && e.key!=='Home') return;
    e.preventDefault(); e.stopPropagation();
    if (e.key==='Home') { commit(stagePosition()); return; }
    const [dx,dy]=directions[e.key], p=stagePosition(state.position), step=e.shiftKey ? .05 : .01;
    commit(stagePosition({x:p.x+dx*step,y:p.y+dy*step}));
  };
  byId('center-figure').onclick=()=>commit(stagePosition());
}
function bind() {
  bindPlacement();
  const desktop = matchMedia('(min-width:801px)');
  const sizePieces = () => { byId('pieces-disclosure').open = desktop.matches; };
  sizePieces(); desktop.addEventListener('change',sizePieces);
  document.querySelectorAll('[data-step]').forEach(control => { control.onclick = () => step(control.dataset.step); });
  byId('nav-assets').onclick = () => browse('assets');
  byId('manage-library').onclick=()=>browse('assets',activeCategory);
  byId('nav-assets').disabled = false;
  byId('nav-looks').onclick = () => browse('looks');
  byId('nav-favorites').onclick = () => wardrobe.openFavorites();
  byId('nav-list').onclick = () => wardrobe.openList();
  byId('nav-more').onclick = moreDialog;
  byId('nav-models').onclick = () => openModelSettings(() => notify('模型设置已保存'));
  byId('open-mirror').onclick=()=>editMirror().catch(e=>notify(e.message));
  byId('open-mirror').disabled = false;
  byId('favorite-current').onclick = () => {
    const outfit = picked('outfit'); if (outfit) { wardrobe.toggleFavorite(outfit); drawInspector(); }
  };
  byId('edit-identity').onclick = () => step('dna');
  byId('shuffle-identity').onclick = () => { commitCharacter(reseedCharacter(state.character)); notify('已重新组合角色档案'); };
  byId('random-look').onclick = randomLook;
  byId('tune-current').onclick = () => { tuneTab = activeCategory === 'prop' ? 'accessories' : activeCategory; render(); };
  byId('profile').onclick = () => setCategory('face');
  byId('scene-button').onclick = () => setCategory('scene');
  byId('mobile-category').onclick = () => {
    const list = node('div','category-picker');
    list.append(...[...categoryIds,...Object.keys(extraStyles)].map(key => categoryButton(key,true)));
    list.append(button('category','随机搭配',() => { panel.close(); randomLook(); }));
    showDialog('造型组件',list);
  };
  byId('import-button').onclick = () => {
    byId('files').dataset.category = activeCategory;
    byId('files').click();
  };
  byId('import-button').disabled=false;
  byId('files').onchange = async event => {
    const input = event.target;
    const files = Array.from(input.files);
    if (!files.length) return;
    const category = input.dataset.category;
    input.value = '';
    try {
      const added = await addFiles(files,category);
      filter = '全部';
      const first=category==='face' ? added.find(a=>matchedFace(a.id)) : category==='outfit' ? added.find(a=>matchedOutfit(a.id)) : added[0];
      if(first) choose(first);
      else render();
      notify(category === 'face' ? '已导入 ' + added.length + ' 张角色原图，已匹配 ' + added.filter(a=>matchedFace(a.id)).length + ' 张。' :
        '已导入 ' + added.length + ' 张素材' + (first?'，并选用「'+first.name+'」':'，原图已存入素材库'));
    } catch (err) { notify(err.message); }
  };
  byId('undo').onclick = () => travel(history,future);
  byId('redo').onclick = () => travel(future,history);
  byId('framing').title = '切换全身、半身和肖像';
  byId('framing').onclick = () => {
    const frames = Object.keys(framingLabels);
    const framing = frames[(frames.indexOf(state.character.framing)+1)%frames.length];
    change({...state,character:{...state.character,framing}});
  };
  byId('reset-look').onclick = () => {
    activeStep = 'style'; activeCategory='outfit'; tuneTab=null; filter='全部';
    change(freshLook()); render(); notify('已重置当前搭配，可撤销');
  };
  byId('board-close').onclick = () => setBoardCollapsed(true);
  byId('board-open').onclick = () => setBoardCollapsed(false);
  byId('focus').onclick = byId('focus-exit').onclick = toggleFocus;
  byId('selection-summary').onclick = summaryDialog;
  byId('save-button').onclick = () => saveDialog();
  byId('ai-button').onclick = async () => {
    const snapshot = structuredClone(state);
    try {
    let assets=selected(snapshot);
    if(snapshot.mirror || (snapshot.position && previewKind({...snapshot,renderId:null})==='sample')){
      const refs=await fittingReferences(snapshot);
      assets=[{...refs[0],category:'outfit'},...refs.filter(r=>categories[r.category] && r.category!=='outfit')];
    }
    await openAiDialog({ ...jobContext(), snapshot,assets, brief:characterBrief(snapshot.character), async onResult(blob) {
      const result = await saveRender(blob);
      renders.set(result.id,result);
      if (stableJSON({...state,renderId:null})===stableJSON({...snapshot,renderId:null})) change({ ...state, renderId:result.id });
      notify('试装结果已保存至本机');
    }});
    }catch(e){notify(e.message);}
  };
  byId('export').onclick = async event => {
    const trigger = event.currentTarget;
    trigger.disabled = true;
    try {
      const snapshot=state;
      const refs=await fittingReferences(snapshot);
      const guide=refs.find(r=>r.category==='guide');
      const resultSrc=renders.get(snapshot.renderId)?.src || (snapshot.position && guide ? guide.src :
        snapshot.mirror ? await mirrorImage(snapshot.mirror,snapshot.character) : null);
      const blob = await exportBoard(refs.filter(r=>r!==guide),{resultSrc,
        resultLabel:snapshot.renderId?'AI 试装结果':'搭配预览',
        title:picked('outfit',snapshot)?.name || '当前造型', brief:characterBrief(snapshot.character)});
      downloadImage(blob,'FORME-lookboard-' + Date.now() + '.png');
      notify('搭配板已导出为 PNG');
    } catch (err) { notify(err.message); } finally { trigger.disabled = !selected().length; }
  };
  byId('download-result').onclick = async () => {
    try {
      const image = renders.get(state.renderId);
      if (!image) return;
      const blob = await (await fetch(image.src)).blob();
      const ext = { 'image/png':'png', 'image/webp':'webp', 'image/jpeg':'jpg' }[blob.type] || 'png';
      downloadImage(blob,'FORME-try-on-' + Date.now() + '.' + ext);
    } catch { notify('读取试装原图失败，请重新打开造型。'); }
  };
  document.addEventListener('keydown',event => {
    if (document.querySelector('dialog[open]') || event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault(); event.shiftKey ? travel(future,history) : travel(history,future);
    } else if (event.key === 'Escape' && !byId('reference-board').hidden) setBoardCollapsed(true);
    else if (event.key === 'Escape' && focused) toggleFocus();
    else if (['ArrowLeft','ArrowRight'].includes(event.key) && !event.altKey && !event.metaKey && activeStep === 'style' && !tuneTab && activeCategory === 'outfit') {
      const items = [...byId('asset-grid').querySelectorAll('.asset-card')];
      if (!items.length) return;
      event.preventDefault();
      const index = items.findIndex(item=>item.getAttribute('aria-pressed') === 'true');
      items[(index+(event.key==='ArrowLeft' ? -1:1)+items.length)%items.length].click();
    }
    else if (!event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'f') toggleFocus();
  });
  const workspace = byId('workspace');
  try { workspace.dataset.parallax = localStorage.getItem('forme.parallax') === 'false' ? 'off':'on'; } catch {}
  workspace.addEventListener('pointermove',event => {
    if (event.pointerType !== 'mouse' || workspace.dataset.parallax === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const x = (event.clientX/innerWidth-.5)*-12, y = (event.clientY/innerHeight-.5)*-7;
    byId('backdrop').style.translate = x+'px '+y+'px';
  });
  workspace.addEventListener('pointerleave',() => byId('backdrop').style.removeProperty('translate'));
  panel.addEventListener('click', event => {
    if (event.target !== panel) return;
    const rect = panel.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) panel.close();
  });
}
async function start() {
  decorateIcons();
  try { boardCollapsed = sessionStorage.getItem('forme.boardCollapsed') === 'true'; } catch { /* Use the default view. */ }
  const gallery = await loadGallerySamples();
  if (gallery) assets.push(...gallery.assets);
  try {
    const library = await loadLibrary();
    assets.unshift(...library.assets); looks.push(...library.looks);
    await loadMirror().catch(() => {});
    const linkId = new URLSearchParams(location.hash.slice(1)).get('look');
    const linked = linkId && looks.find(look=>look.id === linkId);
    const restored = linked ? linked.state : library.draft;
    await restoreRender(restored);
    state = normalize(restored);
    if (linkId) {
      notify(linked ? '已打开「'+linked.name+'」' : '此浏览器中没有链接对应的造型');
      if (linked) persist();
      window.history.replaceState(null,'',location.pathname + location.search);
    }
    if (library.draft) byId('status-text').textContent = '已恢复本地草稿';
  } catch { byId('status-text').textContent = '本地存储不可用，本次预览可继续'; }
  render();
  bind();
  function openLinkedTool(){
    if (location.hash === '#review') {
      window.history.replaceState(null,'',location.pathname+location.search);
      document.querySelector('.lib-dialog[open]')?.close();
      browse('looks', 'all', 'review');
      return;
    }
    const tool={'#models':'nav-models','#mirror':'open-mirror'}[location.hash];
    if(!tool)return;
    window.history.replaceState(null,'',location.pathname+location.search);
    byId(tool).click();
  }
  window.addEventListener('hashchange',openLinkedTool);
  openLinkedTool();
}
start();
