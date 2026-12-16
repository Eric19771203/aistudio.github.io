import { prepareAsset, restoreHeadDetail } from "./mirror-prep.js";
import { seed, loadGallerySamples } from './catalog.js';
import { listSettings, writeSetting, isRemoved, setRemoved } from './library.js';

const slots = {
  head: '头部',
  top: '上装',
  suit: '套装',
  bottom: '下装',
  shoes: '鞋',
  dress: '连衣裙',
  hair: '发型',
  hat: '头饰',
  neck: '颈饰',
  belt: '腰带',
  bag: '背包',
  prop: '道具'
};
const targets = {
  head: [200, 107, 104],
  top: [200, 126, 196],
  suit: [200, 126, 196],
  bottom: [200, 329, 151],
  shoes: [200, 744, 133],
  dress: [200, 132, 192],
  hair: [200, 4, 100],
  hat: [200, -4, 106],
  neck: [200, 119, 74],
  belt: [200, 327, 132],
  bag: [273, 161, 100],
  prop: [290, 402, 90]
};
const floor = 875,
  unit = 4.5,
  baseHeight = 168 * unit;
const models = new Map(),
  bitmaps = new Map();
let loaded;
const defaults = new Map();
const characterHeads = new Map();
const emptyLayer = (id) => ({
  id,
  dx: 0,
  dy: 0,
  scale: 1,
  angle: 0,
  depth: 'auto',
  visible: true,
  ...defaults.get(id)
});
export const defaultMirror = () => ({
  layers: Object.fromEntries(['head', 'top', 'bottom', 'shoes'].map((s) => [s, emptyLayer(s + '-1')]))
});

export async function loadMirror() {
  if (!loaded)
    loaded = (async () => {
      const response = await fetch('./assets/mirror/pack.json');
      if (!response.ok) throw new Error('试衣镜素材未能载入。');
      const pack = await response.json();
      const gallery = await loadGallerySamples();
      for (const [parts, sources, folder] of [[pack, seed, 'mirror'], [gallery?.parts || [], gallery?.assets || [], 'gallery-samples']]) {
        for (const item of parts) {
          const source = sources.find(asset => asset.id === item.sourceId);
          const name = item.name || (source?.name + (item.slot === 'shoes' ? '配鞋' : ''));
          const part = { ...item, name, src: './assets/' + folder + '/' + item.id + '.webp' };
          models.set(item.id, part);
          if (item.slot === 'head' && source) characterHeads.set(source.id, part);
        }
      }
      for (const item of await listSettings('mirror-item:')) {
        let restored=item;
        try { restored=await restoreHeadDetail(item); } catch { /* Older records remain usable. */ }
        registerItem(restored);
      }
      for (const item of await listSettings('mirror-cal:')) defaults.set(item.id, item.transform);
    })().catch((error) => {
      loaded = null;
      throw error;
    });
  return loaded;
}
function registerItem(item) {
  const portraitSrc = item.portrait && URL.createObjectURL(item.portrait);
  models.set(item.id, {
    ...item,
    portraitSrc,
    src: URL.createObjectURL(item.bitmap),
    backSrc: item.backBitmap && URL.createObjectURL(item.backBitmap),
    originalSrc: URL.createObjectURL(item.original)
  });
  if (portraitSrc && item.sourceId && item.slot === 'head' && item.preparedAt >= (characterHeads.get(item.sourceId)?.preparedAt || 0))
    characterHeads.set(item.sourceId, models.get(item.id));
}
export const matchedFace = sourceId => {
  const head=characterHeads.get(sourceId);
  if (!head || !isRemoved('parts',head.id)) return head;
  return latestPart(sourceId,['head']);
};
function latestPart(sourceId, allowed, excludePairedShoes=false) {
  if (isRemoved('assets',sourceId)) return null;
  return [...models.values()].filter(p=>p.sourceId===sourceId && allowed.includes(p.slot) && !isRemoved('parts',p.id) &&
    !(excludePairedShoes && p.slot==='shoes' && !p.preparedAt))
    .sort((a,b)=>(b.preparedAt||0)-(a.preparedAt||0))[0];
}
const clothingSlots=['top','bottom','suit','dress','shoes'];
export function matchedOutfit(id) {
  const bundled=models.get('garment-'+id);
  if (bundled && !isRemoved('assets',id) && !isRemoved('parts',bundled.id)) return bundled;
  return latestPart(id,clothingSlots,true);
}
function wear(layers,slot,id) {
  if (layers[slot]?.id === id && layers[slot].visible && !(['top','bottom'].includes(slot) && (layers.suit || layers.dress))) return;
  const previous = models.get(layers.suit?.id);
  const next = models.get(id);
  if (next?.footwearId && layers.shoes?.id && layers.shoes.id === previous?.footwearId && layers.shoes.visible &&
      !layers.shoes.dx && !layers.shoes.dy && !layers.shoes.angle && layers.shoes.scale===1 && layers.shoes.depth==='auto')
    layers.shoes = emptyLayer(next.footwearId);
  if (['suit','dress','top','bottom'].includes(slot)) {
    if (slot!=='suit') delete layers.suit;
    if (slot!=='dress') delete layers.dress;
  }
  layers[slot]=emptyLayer(id);
}
export function withOutfit(mirror,item,head) {
  const next=structuredClone(mirror || (head?withMatchedFace(null,head):defaultMirror()));
  wear(next.layers,item.slot,item.id);
  return next;
}
export function faceRevision(sourceId, id) {
  const item=models.get(id);
  return sourceId && item?.sourceId === sourceId && item.portraitSrc ? item : null;
}
export function withMatchedFace(mirror, item) {
  const next = structuredClone(mirror || defaultMirror());
  wear(next.layers,'head',item.id);
  return next;
}
export function mirrorForLook(snapshot) {
  if (snapshot.mirror) return structuredClone(snapshot.mirror);
  const mirror = defaultMirror();
  const head = faceRevision(snapshot.slots.face,snapshot.faceMatchId) || matchedFace(snapshot.slots.face);
  if (head) wear(mirror.layers,'head',head.id);
  else delete mirror.layers.head;
  const garment = matchedOutfit(snapshot.slots.outfit);
  if (garment) {
    if (garment.footwearId) mirror.layers.shoes = emptyLayer(garment.footwearId);
    wear(mirror.layers,garment.slot,garment.id);
  }
  return mirror;
}
export function restoreWorn(snapshot) {
  // Earlier editors could apply a default mannequin while the catalog still held a confirmed look.
  const mirror=structuredClone(snapshot.mirror);
  const neutral=slot=>{
    const layer=mirror.layers[slot];
    return layer?.id===slot+'-1' && layer.visible && !layer.dx && !layer.dy &&
      !layer.angle && layer.depth==='auto' && layer.scale===1;
  };
  if (neutral('head') && snapshot.slots.face && snapshot.slots.face!=='face-1') {
    const head=faceRevision(snapshot.slots.face,snapshot.faceMatchId) || matchedFace(snapshot.slots.face);
    if (head) wear(mirror.layers,'head',head.id);
  }
  if (!mirror.layers.suit && !mirror.layers.dress && ['top','bottom','shoes'].every(neutral)) {
    const outfit=matchedOutfit(snapshot.slots.outfit);
    if (outfit) {
      if (outfit.footwearId) mirror.layers.shoes=emptyLayer(outfit.footwearId);
      wear(mirror.layers,outfit.slot,outfit.id);
    }
  }
  return mirror;
}
async function bitmap(src) {
  if (!bitmaps.has(src)) {
    const image = new Image();
    image.src = src;
    bitmaps.set(
      src,
      image
        .decode()
        .then(() => image)
        .catch((error) => {
          bitmaps.delete(src);
          throw error;
        })
    );
  }
  return bitmaps.get(src);
}
function geometry(character) {
  const height = character.height || 168,
    broad = character.build >= 60;
  const heightPx = height * unit,
    headPx = (110 * baseHeight) / 800,
    below = (heightPx - headPx) / 690;
  const y = (v) => floor - heightPx + (v <= 110 ? (v * baseHeight) / 800 : headPx + (v - 110) * below);
  return { broad, y, bodyScale: below, regular: baseHeight / 800 };
}
function entries(mirror, temporary) {
  const selected = Object.entries(mirror.layers).filter(
    ([slot, l]) =>
      slots[slot] &&
      l?.visible &&
      (models.has(l.id) || l.id === temporary?.id) &&
      !((mirror.layers.dress?.visible || mirror.layers.suit?.visible) && ['bottom', 'top'].includes(slot))
  );
  return selected;
}
export function wornClothingKey(mirror) {
  return JSON.stringify(entries(mirror).filter(([slot])=>clothingSlots.includes(slot))
    .map(([slot,layer])=>slot+'='+layer.id).sort());
}
export function mirrorReferences(mirror) {
  return entries(mirror).sort(([a],[b])=>Number(b==='head')-Number(a==='head')).map(([slot, l]) => {
    const item = models.get(l.id);
    return {
      name: slots[slot] + ' · ' + (slot==='head' && seed.find(a=>a.id===item.sourceId)?.name || item.name),
      category: slot === 'head' ? 'face' : 'part',
      src: item.portraitSrc || (item.preparation && !item.backSrc ? item.src : item.originalSrc || item.src),
      sourceId: item.sourceId,
      id: item.id,
      slot
    };
  });
}
async function paint(mirror, character, temporary, density=1, viewport=[0,0,420,900]) {
  const resolve = id => temporary && id === temporary.id ? temporary : models.get(id);
  await loadMirror();
  const canvas = document.createElement('canvas');
  canvas.width = viewport[2]*density;
  canvas.height = viewport[3]*density;
  const ctx = canvas.getContext('2d'),
    g = geometry(character);
  ctx.scale(density,density);
  ctx.translate(-viewport[0],-viewport[1]);
  ctx.imageSmoothingQuality='high';
  const base = models.get(g.broad ? 'base-wide' : 'base-slim');
  const active = entries(mirror, temporary);
  const handLayer = models.get(g.broad ? 'hands-wide' : 'hands-slim');
  const suit = mirror.layers.suit;
  const body = suit?.visible && suit.depth==='auto' && !suit.dx && !suit.dy && !suit.angle && suit.scale===1 && resolve(suit.id);
  const dressed = body?.bodySrc;
  const all = [base, ...active.map(([, l]) => resolve(l.id)), handLayer].filter(Boolean);
  await Promise.all(all.filter(a => a !== temporary).map((a) => bitmap(a.src)));
  async function layer(item, settings, slot) {
    const [x, y, w, h] = item.rect;
    const anchor = targets[slot] || [200, 110];
    const rigid = ['head', 'hair', 'hat', 'neck', 'bag', 'belt', 'prop', 'shoes'].includes(slot);
    const sx =
      g.regular * (g.broad && !['head', 'hair', 'hat'].includes(slot) && item.slot !== 'body' ? 1.12 : 1);
    const sy = rigid ? g.regular : g.bodyScale;
    const px = anchor[0],
      py = slot === 'shoes' ? 800 : anchor[1];
    ctx.save();
    ctx.translate(210 + (px - 200) * sx + settings.dx, g.y(py) + settings.dy);
    ctx.rotate((settings.angle * Math.PI) / 180);
    ctx.scale(settings.scale, settings.scale);
    ctx.drawImage(item.src instanceof HTMLCanvasElement ? item.src : await bitmap(item.src), (x - px) * sx, (y - py) * sy, w * sx, h * sy);
    ctx.restore();
  }
  const order = ['bottom', 'shoes', 'top', 'dress', 'suit', 'head', 'neck', 'hair', 'belt', 'bag', 'prop', 'hat'];
  const byDepth = (depth) =>
    active.filter(([, l]) => l.depth === depth).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  async function drawGroup(group) {
    for (const [slot, setting] of group) {
      const item = resolve(setting.id);
      await layer(item.frontSrc ? { ...item, src: item.frontSrc } : item, setting, slot);
    }
  }
  for (const [slot, l] of active) {
    const item = resolve(l.id);
    if (item.backSrc) await layer({ ...item, src: item.backSrc }, l, slot);
  }
  await drawGroup(byDepth('back'));
  ctx.save();
  const pants = active.find(([slot]) => slot === 'bottom')?.[1];
  if (pants && ['bottom-1', 'bottom-2'].includes(pants.id) && pants.depth !== 'back' &&
      !pants.dx && !pants.dy && !pants.angle && pants.scale === 1) {
    // The pre-aligned trousers replace the covered legs, including their inner silhouettes.
    ctx.beginPath();
    ctx.rect(0, 0, 420, g.y(451));
    ctx.rect(0, g.y(747), 420, 900 - g.y(747));
    ctx.clip();
  }
  const shoes = mirror.layers.shoes;
  if (shoes?.visible && ['shoes-1', 'shoes-2'].includes(shoes.id) && shoes.depth !== 'back' &&
      !shoes.dx && !shoes.dy && !shoes.angle && shoes.scale === 1) {
    ctx.beginPath();
    ctx.rect(0, 0, 420, g.y(756));
    ctx.clip();
  }
  if (!dressed) await layer(base, emptyLayer(base.id), 'body');
  ctx.restore();
  if (dressed) await layer({...body,src:dressed,rect:body.bodyRect},suit,'suit');
  await drawGroup(byDepth('auto').filter(([s]) => clothingSlots.includes(s) && !(dressed && s==='suit')));
  if (!dressed && handLayer) await layer(handLayer, emptyLayer(handLayer.id), 'body');
  await drawGroup(byDepth('auto').filter(([s]) => !clothingSlots.includes(s)));
  await drawGroup(byDepth('front'));
  return canvas;
}
const renderCache = new Map();
export async function mirrorImage(mirror, character, density = models.get(mirror.layers.head?.id)?.preparation ? 2 : 1) {
  const key = JSON.stringify([mirror, character.height, character.build >= 60,density]);
  if (!renderCache.has(key)) {
    if (renderCache.size >= 20) {
      const oldest = renderCache.keys().next().value;
      renderCache.get(oldest).then(
        (url) => setTimeout(() => URL.revokeObjectURL(url), 60000),
        () => {}
      );
      renderCache.delete(oldest);
    }
    renderCache.set(
      key,
      paint(structuredClone(mirror), { ...character },undefined,density)
        .then(
          (c) =>
            new Promise((resolve, reject) =>
              c.toBlob(
                (blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject(new Error('镜面导出失败。'))),
                'image/png'
              )
            )
        )
        .catch((error) => {
          renderCache.delete(key);
          throw error;
        })
    );
  }
  return renderCache.get(key);
}

function element(tag, text = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function button(text, run) {
  const b = element('button', text);
  b.type = 'button';
  b.onclick = run;
  return b;
}
function range(parent, title, min, max, value, onInput) {
  const label = element('label', title),
    output = element('output', value),
    input = element('input');
  input.type = 'range';
  input.min = min;
  input.max = max;
  input.value = value;
  input.setAttribute('aria-label', title);
  input.oninput = () => {
    output.value = input.value;
    onInput(+input.value);
  };
  label.append(output, input);
  parent.append(label);
}
function point(event, canvas) {
  const box = canvas.getBoundingClientRect();
  return [
    ((event.clientX - box.left) * canvas.width) / box.width,
    ((event.clientY - box.top) * canvas.height) / box.height
  ];
}
async function previewPart(mirror, character, item) {
  const draft = structuredClone(mirror || defaultMirror());
  wear(draft.layers,item.slot,'preview');
  const part={...item,id:'preview',src:item.front,backSrc:item.back};
  return item.slot==='head' ? paint(draft,character,part,3,[120,geometry(character).y(0)-24,180,220]) : paint(draft,character,part);
}
async function savePart(item) {
  await writeSetting('mirror-item:' + item.id, item);
  registerItem(item);
}
async function sourceFile(asset) {
  const response = await fetch(asset.src);
  if (!response.ok) throw new Error('素材原图未能读取。');
  const blob = await response.blob();
  return new File([blob], asset.name, {type:blob.type});
}
export async function prepareCharacter(asset, snapshot) {
  await loadMirror();
  const {closed} = await prepareAsset({ file: await sourceFile(asset), initialSlot:'head', slots:{head:slots.head},
    sourceId:asset.id, characterName:asset.name, kind:'person', save:savePart,
    preview:item => previewPart(mirrorForLook(snapshot),snapshot.character,item) });
  return models.get(await closed);
}
export async function prepareClothing(asset,snapshot) {
  await loadMirror();
  const {closed}=await prepareAsset({file:await sourceFile(asset),initialSlot:'suit',
    slots:Object.fromEntries(clothingSlots.map(s=>[s,slots[s]])),sourceId:asset.id,save:savePart,
    preview:item=>previewPart(mirrorForLook(snapshot),snapshot.character,item)});
  return models.get(await closed);
}
export async function openMirror({ snapshot, assets, sourceAsset, scene, resultSrc, onApply, onCompare, onGenerate }) {
  await loadMirror();
  if (document.querySelector('.mirror-dialog[open]')) return;
  const dialog = element('dialog');
  dialog.className = 'mirror-dialog';
  dialog.setAttribute('aria-label', '分件试衣镜');
  dialog.innerHTML =
    '<header><div><small>FORME / FITTING MIRROR</small><h2>分件试衣镜</h2></div><button aria-label="关闭试衣镜">×</button></header><div class="mirror-layout"><div class="mirror-stage"><canvas width="420" height="900" aria-label="试衣镜合成预览"></canvas></div><section class="mirror-controls"><nav class="mirror-slots"></nav><div class="mirror-items"></div><div class="mirror-adjust"></div><div class="mirror-buttons mirror-imports"></div><details class="mirror-body"><summary>体型与身高</summary><div></div></details></section></div><footer><span role="status"></span><div class="mirror-buttons"></div></footer>';
  let mirror = mirrorForLook(snapshot),
    character = structuredClone(snapshot.character),
    slot = 'top', trashMode = false;
  let sequence = 0,
    ruler = true,
    dragging,
    past = [],
    future = [];
  const get = (s) => dialog.querySelector(s),
    canvas = get('canvas'),
    ctx = canvas.getContext('2d');
  const status = get('[role=status]');
  const stage=canvas.parentElement;
  const scanline=element('div');
  scanline.className='scanline';
  stage.append(scanline);
  let paintedClothing, outgoing;
  if (scene)
    get('.mirror-stage').style.backgroundImage = 'linear-gradient(#e9e4d95c,#d5d2c866),url("' + scene + '")';
  const checkpoint = () => ({ mirror: structuredClone(mirror), character: structuredClone(character) });
  function remember() {
    past.push(checkpoint());
    if (past.length > 50) past.shift();
    future = [];
  }
  function travel(source, target) {
    if (!source.length) return;
    target.push(checkpoint());
    ({ mirror, character } = source.pop());
    refresh();
  }
  async function redraw() {
    const seq = ++sequence;
    try {
      const layer = await paint(structuredClone(mirror), { ...character });
      if (seq !== sequence || !dialog.open) return;
      const clothing=wornClothingKey(mirror);
      const animate=paintedClothing!==undefined && paintedClothing!==clothing &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches;
      paintedClothing=clothing;
      outgoing?.remove();
      stage.classList.remove('changing');
      if (animate) {
        const previous=document.createElement('canvas');
        previous.width=canvas.width; previous.height=canvas.height;
        previous.setAttribute('aria-hidden','true');
        previous.getContext('2d').drawImage(canvas,0,0);
        outgoing=previous;
        stage.append(previous);
        stage.getBoundingClientRect();
        stage.classList.add('changing');
        previous.addEventListener('animationend',()=>{
          if (outgoing!==previous) return;
          previous.remove(); outgoing=null;
          stage.classList.remove('changing');
        },{once:true});
      }
      ctx.clearRect(0, 0, 420, 900);
      ctx.drawImage(layer, 0, 0);
      if (ruler) {
        ctx.fillStyle = '#fafaf1';
        ctx.strokeStyle = '#424b40';
        ctx.font = '13px system-ui';
        for (let cm = 0; cm <= 190; cm += 10) {
          const y = floor - unit * cm;
          ctx.fillRect(4, y, cm % 20 ? 8 : 17, 1.5);
          if (cm % 20 === 0) {
            ctx.strokeText(cm + '', 22, y + 4);
            ctx.fillText(cm + '', 22, y + 4);
          }
        }
      }
    } catch (e) {
      if (seq === sequence) status.textContent = e.message;
    }
  }
  function select(id) {
    remember();
    if (id) wear(mirror.layers,slot,id);
    else delete mirror.layers[slot];
    refresh();
  }
  function refresh() {
    get('.mirror-slots').replaceChildren(
      ...Object.entries(slots).map(([key, name]) => {
        const b = button(name, () => {
          slot = key;
          refresh();
        });
        b.setAttribute('aria-pressed', String(slot === key));
        return b;
      })
    );
    const items = get('.mirror-items');
    items.replaceChildren();
    for (const item of models.values())
      if (item.slot === slot && !isRemoved('assets',item.sourceId) && isRemoved('parts',item.id)===trashMode) {
        const b = button(item.name, () => select(item.id)),
          img = new Image();
        img.src = item.src;
        img.alt = '';
        b.prepend(img);
        b.setAttribute('aria-pressed', String(mirror.layers[slot]?.id === item.id));
        b.disabled=trashMode;
        const row=element('div');
        row.className='mirror-item-actions';
        const action=trashMode?'恢复':'删除';
        const remove=button(action,async()=>{
          remove.disabled=true;
          try { if(await setRemoved('parts',item,!trashMode)) refresh(); }
          catch(error) {status.textContent=error.message;}
          finally {remove.disabled=false;}
        });
        remove.setAttribute('aria-label',action+' · '+item.name);
        row.append(b,remove); items.append(row);
      }
    if (!items.childElementCount)
      items.append(element('p', trashMode?'此部位的回收站为空。':'导入一张' + slots[slot] + '图片后即可在镜中对位。'));
    trash.textContent=trashMode?'返回部件列表':'部件回收站';
    const settings = mirror.layers[slot],
      adjust = get('.mirror-adjust');
    adjust.replaceChildren();
    if (settings) {
      const sliders = element('div');
      range(sliders, '大小', 30, 220, Math.round(settings.scale * 100), (v) => {
        settings.scale = v / 100;
        redraw();
      });
      range(sliders, '角度', -90, 90, settings.angle, (v) => {
        settings.angle = v;
        redraw();
      });
      range(sliders, '水平位置', -190, 190, settings.dx, (v) => {
        settings.dx = v;
        redraw();
      });
      range(sliders, '垂直位置', -350, 350, settings.dy, (v) => {
        settings.dy = v;
        redraw();
      });
      for (const input of sliders.querySelectorAll('input')) {
        input.onpointerdown = remember;
        input.onkeydown = (e) => {
          if (e.key.startsWith('Arrow')) remember();
        };
      }
      const actions = element('div');
      actions.className = 'mirror-buttons';
      const depth = element('select');
      depth.setAttribute('aria-label', '图层顺序');
      for (const [value, label] of [
        ['auto', '默认层次'],
        ['front', '置于最前'],
        ['back', '置于身后']
      ])
        depth.add(new Option(label, value));
      depth.value = settings.depth;
      depth.onchange = () => {
        remember();
        settings.depth = depth.value;
        redraw();
      };
      actions.append(
        depth,
        button(settings.visible ? '隐藏' : '显示', () => {
          remember();
          settings.visible = !settings.visible;
          refresh();
        }),
        button('卸下', () => select(null))
      );
      actions.append(
        button('记住对位', async () => {
          try {
            const { dx, dy, scale, angle, depth } = settings,
              transform = { dx, dy, scale, angle, depth };
            await writeSetting('mirror-cal:' + settings.id, { id: settings.id, transform });
            defaults.set(settings.id, transform);
            status.textContent = '已保存此素材的默认对位。';
          } catch (e) {
            status.textContent = e.message;
          }
        })
      );
      const item = models.get(settings.id);
      if (item?.original) actions.append(button('从原图重新标准化', () =>
        prepare(new File([item.original], item.name, {type:item.original.type}), assets.find(a => a.id === item.sourceId))
          .catch(err => { status.textContent = err.message; })));
      adjust.append(sliders, actions);
    }
    const body = get('.mirror-body div');
    body.replaceChildren();
    range(body, '身高 cm', 150, 185, character.height, (v) => {
      character.height = v;
      redraw();
    });
    body.querySelector('input').onpointerdown = remember;
    body.querySelector('input').onkeydown = (e) => {
      if (e.key.startsWith('Arrow')) remember();
    };
    for (const [label, v] of [
      ['标准体型', 50],
      ['丰实体型', 80]
    ]) {
      const b = button(label, () => {
        remember();
        character.build = v;
        refresh();
      });
      b.setAttribute('aria-pressed', String(character.build >= 60 === v >= 60));
      body.append(b);
    }
    body.append(
      button(ruler ? '隐藏身高尺' : '显示身高尺', () => {
        ruler = !ruler;
        refresh();
      })
    );
    redraw();
  }
  async function prepare(file, asset, initialSlot = slot) {
    await prepareAsset({file, initialSlot, slots, sourceId: asset?.id,
      kind: asset?.figure || asset?.category === 'face' ? 'person' : 'auto',
      preview:item => previewPart(mirror,character,item),
      async save(item) {
        await savePart(item);
        slot = item.slot;
        select(item.id);
      }
    });
  }
  async function prepareFromLibrary(asset, initialSlot) {
    try {
      await prepare(await sourceFile(asset), asset, initialSlot);
    } catch (err) { status.textContent = err.message; }
  }
  const input = element('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg,image/webp';
  input.hidden = true;
  input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if (file)
      try {
        await prepare(file);
      } catch (e) {
        status.textContent = e.message;
      }
  };
  const trash=button('部件回收站',()=>{trashMode=!trashMode;refresh();});
  get('.mirror-imports').append(
    input,
    trash,
    button('导入' + '试穿素材', () => input.click()),
    button('撤销', () => travel(past, future)),
    button('重做', () => travel(future, past))
  );
  const fromLibrary = element('select');
  fromLibrary.setAttribute('aria-label', '从素材库取图');
  fromLibrary.add(new Option('从素材库取图…', ''));
  for (const a of assets.filter(a => ['outfit','face','prop'].includes(a.category))) fromLibrary.add(new Option(a.name, a.id));
  fromLibrary.onchange = async () => {
    const asset = assets.find((a) => a.id === fromLibrary.value);
    fromLibrary.value = '';
    if (!asset) return;
    if (asset.category === 'outfit') {
      const garment=matchedOutfit(asset.id);
      if (garment) { slot=garment.slot; select(garment.id); return; }
      await prepareFromLibrary(asset, 'suit'); return;
    }
    if (asset.category === 'face' && slot !== 'hair') {
      slot='head';
      const head=matchedFace(asset.id);
      if (head) { select(head.id); return; }
    }
    await prepareFromLibrary(asset, slot);
  };
  get('.mirror-imports').append(fromLibrary);
  canvas.onpointerdown = (e) => {
    const l = mirror.layers[slot];
    if (!l) return;
    remember();
    dragging = { p: point(e, canvas), dx: l.dx, dy: l.dy };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!dragging) return;
    const p = point(e, canvas),
      l = mirror.layers[slot];
    l.dx = Math.round(Math.max(-190, Math.min(190, dragging.dx + p[0] - dragging.p[0])));
    l.dy = Math.round(Math.max(-350, Math.min(350, dragging.dy + p[1] - dragging.p[1])));
    redraw();
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    if (dragging) {
      dragging = null;
      refresh();
    }
  };
  const footer = get('footer .mirror-buttons');
  if (resultSrc) footer.append(button('对照成图', () => onCompare()));
  let applying = false;
  async function finish(generate) {
    if (applying) return;
    applying = true;
    try {
      status.textContent = '正在应用搭配…';
      await mirrorImage(mirror, character);
      if (!dialog.open) return;
      await onApply(mirror, character);
      dialog.close();
      if (generate) onGenerate();
    } catch (e) {
      status.textContent = e.message;
    } finally {
      applying = false;
    }
  }
  footer.append(
    button('应用搭配', () => finish(false)),
    button('生成定装图', () => finish(true))
  );
  get('header button').onclick = () => dialog.close();
  dialog.onclose = () => {
    sequence++;
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();
  refresh();
  if (sourceAsset) await prepareFromLibrary(sourceAsset, {face:'head', outfit:'suit', prop:'prop'}[sourceAsset.category] || slot);
}
