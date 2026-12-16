import { inspectImage } from './library.js';

// Each pair describes points on the 400 × 800 front-facing mannequin.
// Fractions suggest their initial locations inside the extracted silhouette.
const registration = {
  head: ['左右眼睛中心', [186, 72, 215, 72], [], '使用双眼清晰的单人正面照。保留头部和一小段颈部，可调节颈部保留长度，避开衣领、锁骨和肩膀。'],
  top: ['左右肩端', [120, 145, 280, 145], [.14, .12, .86], '正面上衣，双肩和下摆可见，袖子自然向下。'],
  suit: ['左右肩端', [120, 145, 280, 145], [.14, .045, .86], '整套服装请正面拍全，上下装按穿着位置排列；双肩、腰线和裤脚或裙摆完整。'],
  dress: ['左右肩端', [125, 145, 275, 145], [.18, .08, .82], '正面全裙，肩部与裙摆完整。'],
  bottom: ['腰头两端', [139, 315, 261, 315], [.12, .04, .88], '正面裤子或半裙，腰头与裤脚或裙摆完整。'],
  shoes: ['两只鞋底中心', [162, 796, 240, 796], [.23, .96, .77], '一双鞋，正面朝前，鞋底在同一地面。'],
  hair: ['两侧太阳穴', [170, 65, 230, 65], [.19, .46, .81], '正面发型，发际线与两侧发丝清晰。'],
  hat: ['帽口两端', [155, 37, 245, 37], [.08, .89, .92], '正面头饰，帽口完整。'],
  neck: ['颈部两侧接点', [176, 128, 224, 128], [.17, .14, .83], '项链平展或正面佩戴，左右挂点可见。'],
  belt: ['腰部两端', [138, 328, 262, 328], [.04, .5, .96], '腰带按佩戴时的正面形状拍摄。'],
  bag: ['包身左右边缘', [247, 242, 327, 242], [.06, .67, .94], '正面包身和提带完整，可另划出身后的背带。'],
  prop: ['物品横向两端', [255, 408, 325, 408], [.05, .5, .95], '单件道具轮廓完整；可在镜中移动到手部。']
};

function surface(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
function polygon(context, points, operation) {
  context.save();
  context.globalCompositeOperation = operation;
  context.beginPath();
  points.forEach(([x, y], i) => i ? context.lineTo(x, y) : context.moveTo(x, y));
  context.closePath();
  context.fill();
  context.restore();
}
function bounds(canvas) {
  const { width, height } = canvas;
  const px = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  let left = width, top = height, right = -1, bottom = -1, count = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (px[(y * width + x) * 4 + 3] < 24) continue;
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x); bottom = Math.max(bottom, y); count++;
  }
  if (count < 32 || right - left < 4 || bottom - top < 4 || count > width * height * .97)
    throw new Error('轮廓为空、过小或仍包含整张背景，请重新提取或描边。');
  return [left, top, right - left + 1, bottom - top + 1];
}
function png(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('图层导出失败。')), 'image/png'));
}

// Work in units of eye separation so the neck cut follows a tilted or off-centre face.
function trimNeck(mask, eyes, length) {
  const [[x,y],[u,v]]=eyes, dx=u-x, dy=v-y;
  const result=surface(mask.width,mask.height), c=result.getContext('2d');
  c.drawImage(mask,0,0);
  c.setTransform(dx,dy,-dy,dx,(x+u)/2,(y+v)/2);
  c.globalCompositeOperation='destination-in';
  const far=2+Math.hypot(mask.width,mask.height)/Math.hypot(dx,dy);
  c.beginPath();
  c.moveTo(-far,-far); c.lineTo(far,-far);
  c.lineTo(far,1.12); c.lineTo(1.25,1.12);
  c.quadraticCurveTo(1.02,1.43,.62,1.62);
  c.lineTo(.59,length-.08);
  c.quadraticCurveTo(0,length+.08,-.59,length-.08);
  c.lineTo(-.62,1.62); c.quadraticCurveTo(-1.02,1.43,-1.25,1.12);
  c.lineTo(-far,1.12); c.closePath(); c.fill();
  return result;
}

// Only the alpha mask comes from analysis resolution. Sample colour directly from the photograph.
function headFrame(image, sourceSize, eyes, frame, targetEye, eyeSpan, mask, registered = false) {
  const [[x,y],[u,v]]=eyes, dx=u-x, dy=v-y, distance=Math.hypot(dx,dy);
  const [left,top,w,h]=frame;
  if (!distance || w<=0 || h<=0) throw new Error('头部对位参数无效，请从原图重新匹配。');
  const density=Math.min(3072/Math.max(w,h),Math.max(1,distance*image.width/sourceSize[0]/eyeSpan));
  const canvas=surface(Math.max(1,Math.round(w*density)),Math.max(1,Math.round(h*density)));
  const c=canvas.getContext('2d'), a=eyeSpan*dx/(distance*distance), b=-eyeSpan*dy/(distance*distance);
  c.imageSmoothingQuality='high';
  c.scale(canvas.width/w,canvas.height/h);
  c.transform(a,b,-b,a,targetEye[0]-a*x+b*y-left,targetEye[1]-b*x-a*y-top);
  c.drawImage(image,0,0,...sourceSize);
  c.globalCompositeOperation='destination-in';
  if (registered) {
    c.resetTransform();
    c.drawImage(mask,0,0,canvas.width,canvas.height);
  } else c.drawImage(mask,0,0,...sourceSize);
  return canvas;
}

export async function restoreHeadDetail(item) {
  if (item.slot !== 'head' || item.preparation?.version !== 2 || !item.original || !item.portrait) return item;
  const images=[];
  try {
    for (const blob of [item.original,item.bitmap,item.portrait]) images.push(await createImageBitmap(blob));
    const [image,head,portrait]=images, {sourceSize,anchors}=item.preparation;
    const layer=headFrame(image,sourceSize,anchors,item.rect,[186,72],29,head,true);
    const frame=headFrame(image,sourceSize,anchors,[0,0,384,480],[140,214],104,portrait,true);
    return {...item,bitmap:await png(layer),portrait:await png(frame)};
  } finally { images.forEach(image=>image.close()); }
}

async function requestMask(src,slot,kind,signal) {
  const image=src.toDataURL('image/png').split(',')[1];
  async function read(part) {
    const response=await fetch('./api/mirror/extract',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({image,slot:part,kind}),signal});
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('本地提取服务未就绪。');
    return response.json();
  }
  const result=await read(slot);
  // Existing loopback sessions may still be running the extractor from before the suit slot.
  if (slot==='suit' && result.error==='请选择素材类型和试穿部位。') {
    const upper=await read('top');
    if (upper.kind==='product' && upper.mask) return upper;
    if (upper.mask) {
      const lower=await read('bottom');
      if (lower.mask) {
        const merged=surface(src.width,src.height), c=merged.getContext('2d');
        c.globalCompositeOperation='lighten';
        for (const part of [upper,lower]) {
          const mask=new Image(); mask.src='data:image/png;base64,'+part.mask;
          await mask.decode(); c.drawImage(mask,0,0);
        }
        return {kind:'person',mask:merged.toDataURL('image/png').split(',')[1]};
      }
    }
    const dress=await read('dress');
    if (dress.mask) return dress;
    throw new Error('请使用上下装均可见的全身照，或选择单件部位。');
  }
  if (!result.mask) throw new Error(result.error || '提取失败。');
  return result;
}

export async function prepareAsset({ file, initialSlot, slots, kind = 'auto', sourceId, preview, save, characterName }) {
  const { blob } = await inspectImage(file);
  const image = await createImageBitmap(blob);
  const scale = Math.min(1, 900 / Math.max(image.width, image.height));
  const src = surface(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
  const sourceContext = src.getContext('2d', { willReadFrequently: true });
  sourceContext.drawImage(image, 0, 0, src.width, src.height);
  const original = sourceContext.getImageData(0, 0, src.width, src.height);
  const dialog = document.createElement('dialog');
  dialog.className = 'mirror-import';
  dialog.setAttribute('aria-label', '试穿素材标准化');
  dialog.innerHTML = `<header><h2>试穿素材标准化</h2><button type="button" data-close aria-label="关闭标准化">×</button></header>
    <div class="prep-fields"><label>试穿部位 <select data-slot></select></label>
    <label>原图类型 <select data-kind><option value="auto">自动识别</option><option value="person">人物穿搭照</option><option value="product">单件商品图</option><option value="alpha">已抠好的单件</option></select></label>
    <label hidden data-neck-control>颈部保留长度 <input data-neck type="range" min="172" max="214" value="190"></label></div>
    <p data-guide></p><div class="prep-panels"><figure><figcaption>部件轮廓与定位点</figcaption><div class="cutout-canvas"></div></figure>
    <figure><figcaption>模特试穿预览</figcaption><div class="prep-preview"><canvas width="420" height="900"></canvas></div></figure></div>
    <div class="prep-tools"><button data-auto>重新提取</button><button data-outline>手动描边</button><button data-remove>擦除区域</button><button data-extend>补选区域</button><button data-back>划出身后区域</button><button data-anchor>校准定位点</button><button data-undo>撤销一点</button></div>
    <p role="status" aria-live="polite"></p><footer><button data-close>取消</button><button data-save disabled>使用此素材</button></footer>`;
  const find = q => dialog.querySelector(q);
  const web = document.documentElement.dataset.edition === 'web';
  const display = surface(src.width, src.height);
  find('.cutout-canvas').append(display);
  const view = find('.prep-preview canvas');
  const status = find('[role=status]');
  const slotInput = find('[data-slot]'), kindInput = find('[data-kind]'), commit = find('[data-save]');
  for (const [id, name] of Object.entries(slots)) slotInput.add(new Option(name, id));
  slotInput.value = initialSlot; kindInput.value = kind;
  if (!slots.head && slots.suit) {
    find('h2').textContent='服装试穿类型 · '+file.name;
    dialog.querySelector('footer [data-close]').textContent='仅存参考图';
  }
  if (characterName) {
    dialog.setAttribute('aria-label','角色面孔标准化');
    find('h2').textContent = '角色面孔标准化 · ' + characterName;
    commit.textContent = '保存匹配面孔';
    slotInput.closest('label').hidden = true;
    kindInput.querySelector('[value=auto]').remove();
    kindInput.querySelector('[value=product]').remove();
    kindInput.options[0].textContent = '角色照片';
    kindInput.options[1].textContent = '透明头部图';
  }
  let finish, savedItem;
  const closed = new Promise(resolve => { finish = resolve; });
  let eyePoints = [];
  let isolated, beforeEdit, box, anchors = [], outline = [], rear = [], mode = '', method = '', detected,
      request, revision = 0, candidate, saving = false;
  let crop = [0, 0, src.width, src.height];
  const invalidate = () => { candidate = null; commit.disabled = true; revision++; };
  function paintSource(mask=isolated, visibleBox=box) {
    for (const [key, state] of [['outline','outline'], ['back','rear'], ['anchor','anchors'], ['extend','extend'], ['remove','remove']])
      find('[data-'+key+']').setAttribute('aria-pressed', String(mode === state));
    crop = [0, 0, src.width, src.height];
    if (isolated && !['outline','extend','remove'].includes(mode)) {
      const [x,y,w,h] = visibleBox, pad = Math.ceil(Math.max(w,h) * .08);
      const left = Math.max(0,x-pad), top = Math.max(0,y-pad);
      crop = [left,top,Math.min(src.width,x+w+pad)-left,Math.min(src.height,y+h+pad)-top];
    }
    display.width = crop[2]; display.height = crop[3];
    const c = display.getContext('2d');
    c.translate(-crop[0], -crop[1]);
    c.drawImage(mode === 'outline' || mode === 'extend' || !isolated ? src : mask, 0, 0);
    const points = mode === 'rear' ? rear : !mode || mode === 'anchors' ? anchors : outline;
    c.lineWidth = Math.max(1.5, display.height / 260);
    c.strokeStyle = '#497318'; c.fillStyle = '#d8ff73';
    c.beginPath();
    points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
    if (mode && mode !== 'anchors') c.closePath();
    c.stroke();
    for (const [x, y] of points) {
      c.beginPath(); c.arc(x, y, Math.max(3, display.height / 110), 0, Math.PI * 2); c.fill(); c.stroke();
    }
  }
  function establish(layer) {
    box = bounds(layer);
    isolated = layer;
    const [x, y, w, h] = box;
    const [left, line, right] = registration[slotInput.value][2];
    anchors = slotInput.value === 'head' ? eyePoints.slice() : [[x + left*w, y + line*h], [x + right*w, y + line*h]];
    const c = layer.getContext('2d');
    if (['top','suit','bottom','dress','belt'].includes(slotInput.value)) {
      const row = c.getImageData(x, Math.round(y + line*h), w, 1).data;
      let first = w, last = -1;
      for (let u=0; u<w; u++) if (row[u*4+3] > 90) {
        first = Math.min(first,u); last = u;
      }
      if (last-first > w*.45) {
        anchors[0][0] = x + first;
        anchors[1][0] = x + last;
      }
    }
    if (slotInput.value === 'shoes') {
      // Use each visible sole centre. A single product-view shoe cannot span both feet.
      const pixels = c.getImageData(x,y,w,h).data, start = Math.floor(h*.58);
      const groups = [];
      for (let u=0; u<w; u++) {
        let sole = -1;
        for (let v=h-1; v>=start; v--) if (pixels[(v*w+u)*4+3] > 90) { sole=v; break; }
        if (sole < 0) continue;
        const last = groups.at(-1);
        if (!last || u-last.right > Math.max(2,w*.025)) groups.push({left:u,right:u,sole});
        else { last.right=u; last.sole=Math.max(last.sole,sole); }
      }
      const feet = groups.filter(g=>g.right-g.left > w*.10).sort((a,b)=>(b.right-b.left)-(a.right-a.left)).slice(0,2);
      anchors = feet.sort((a,b)=>a.left-b.left).map(g=>[x+(g.left+g.right)/2,y+g.sole]);
    }
  }
  async function refresh() {
    invalidate();
    const seq = revision;
    paintSource();
    view.getContext('2d').clearRect(0, 0, view.width, view.height);
    if (!isolated || anchors.length !== 2 || (mode === 'rear' && rear.length > 0 && rear.length < 3)) return;
    if (['extend','remove'].includes(mode) && outline.length < 3) return;
    const slot = slotInput.value;
    const [ax, ay, bx, by] = registration[slot][1];
    const [[x, y], [x2, y2]] = anchors;
    const dx = x2-x, dy = y2-y, distance = Math.hypot(dx, dy);
    if (slot === 'head' && anchors.some(([u,v]) => u<0 || v<0 || u>=src.width || v>=src.height ||
        isolated.getContext('2d').getImageData(Math.floor(u),Math.floor(v),1,1).data[3] < 24)) {
      status.textContent='两个眼睛中心都须位于保留的头部轮廓内，请校准定位点或补选轮廓。'; return;
    }
    if (slot === 'head' && dx < .65*distance) {
      status.textContent='双眼定位线接近垂直，请检查点选顺序或将照片转正。'; return;
    }
    if (dx < 2 || distance < Math.max(4, box[2] * .08)) {
      status.textContent = '定位点太近或顺序相反，请从画面左到右重新校准。'; return;
    }
    const a = (bx-ax)*dx/(distance*distance), b = -(bx-ax)*dy/(distance*distance);
    const map = ([u,v]) => [ax + a*(u-x) - b*(v-y), ay + b*(u-x) + a*(v-y)];
    let mask=isolated, visibleBox=box;
    if (slot==='head') {
      mask=trimNeck(isolated,anchors,find('[data-neck]').valueAsNumber/100);
      try { visibleBox=bounds(mask); }
      catch (err) { status.textContent=err.message; return; }
      if (!mode || mode==='anchors') paintSource(mask,mode==='anchors' ? box : visibleBox);
    }
    const [l,t,w,h] = visibleBox;
    const corners = [[l,t],[l+w,t],[l,t+h],[l+w,t+h]].map(map);
    const xs = corners.map(p=>p[0]), ys = corners.map(p=>p[1]);
    const left = Math.floor(Math.min(...xs)), top = Math.floor(Math.min(...ys));
    const width = Math.ceil(Math.max(...xs))-left, height = Math.ceil(Math.max(...ys))-top;
    if (width > 800 || height > 1200 || top+height < 0 || top > 800) {
      status.textContent = '对位后的部件超出模特范围，请按提示重选两个定位点。'; return;
    }
    const front = slot === 'head' ? headFrame(image,[src.width,src.height],anchors,[left,top,width,height],[ax,ay],bx-ax,mask) : surface(width, height);
    const context = front.getContext('2d');
    context.setTransform(a, b, -b, a, ax-a*x+b*y-left, ay-b*x-a*y-top);
    if (slot !== 'head') context.drawImage(isolated, 0, 0);
    let back;
    if (rear.length >= 3) {
      back = surface(width, height);
      const c = back.getContext('2d');
      c.drawImage(front, 0, 0);
      c.setTransform(context.getTransform());
      polygon(c, rear, 'destination-in');
      polygon(context, rear, 'destination-out');
    }
    const item = {slot, rect: [left,top,width,height], front, back, mask};
    try {
      const rendered = await preview(item);
      if (revision !== seq || !dialog.open) return;
      view.width=rendered.width; view.height=rendered.height;
      view.style.width='min(100cqw,' + (100*view.width/view.height) + 'cqh)';
      view.getContext('2d').drawImage(rendered, 0, 0);
      candidate = item;
      commit.disabled = false;
    } catch { if (seq === revision) status.textContent = '预览未能载入，请重新提取。'; }
  }
  function stopRequest() { request?.abort(); request = null; }
  async function automatic() {
    stopRequest();
    const controller = new AbortController(); request = controller;
    mode = ''; isolated = null; anchors = []; eyePoints = []; outline = []; rear = [];
    find('[data-back]').hidden = slotInput.value === 'head';
    find('[data-neck-control]').hidden=slotInput.value!=='head';
    find('[data-anchor]').textContent = slotInput.value === 'head' ? '校准双眼' : '校准定位点';
    find('[data-guide]').textContent = registration[slotInput.value][3] + ' 定位依据：' + registration[slotInput.value][0] + '。';
    if (web && kindInput.value !== 'alpha') {
      find('[data-outline]').click();
      status.textContent = '请沿部件轮廓逐点描边。透明素材可选“已抠好的单件”，自动提取请使用本地完整版。';
      return;
    }
    status.textContent = '正在本机提取部件…';
    refresh();
    try {
      let layer = src;
      detected = kindInput.value;
      if (detected !== 'alpha') {
        const result=await requestMask(src,slotInput.value,detected,controller.signal);
        const mask = new Image(); mask.src = 'data:image/png;base64,' + result.mask; await mask.decode();
        if (controller.signal.aborted) return;
        if (mask.width !== src.width || mask.height !== src.height) throw new Error('遮罩尺寸不一致。');
        layer = surface(src.width, src.height);
        const c = layer.getContext('2d'); c.drawImage(mask, 0, 0);
        const masked = c.getImageData(0, 0, src.width, src.height);
        for (let i=0; i<masked.data.length; i+=4) {
          masked.data[i+3] = masked.data[i];
          for(let k=0; k<3; k++) masked.data[i+k] = original.data[i+k];
        }
        c.putImageData(masked, 0, 0); detected = result.kind;
        if (slotInput.value === 'head' && result.eyes?.length === 2) eyePoints=result.eyes;
      }
      establish(layer);
      method = kindInput.value === 'alpha' ? 'alpha' : 'local-mask';
      status.textContent = (detected === 'person' ? '已从人物照提取可见部件。' : '已提取单件轮廓。') + '请核对试穿效果，可点“校准定位点”修正。';
      if (anchors.length !== 2) {
        mode='anchors'; anchors=[];
        status.textContent=slotInput.value === 'head' ? '请从画面左到右，依次点选两个眼睛的中心。侧脸或遮住双眼时，请改用正面照。' : '未分清两只鞋底。请在一双鞋的正面图上从左到右点选两个鞋底中心；单只鞋的侧面图请换图。';
      } else if (slotInput.value === 'head') {
        status.textContent='双眼已对齐模特。请检查脸的大小与颈部衔接，需要时可校准双眼或修剪轮廓。';
      }
      refresh();
    } catch (err) {
      if (controller.signal.aborted) return;
      status.textContent = err.message + ' 可手动描边，透明单件也可选择“已抠好的单件”。';
    }
  }
  find('[data-outline]').onclick = () => {
    stopRequest(); mode='outline'; method='outline'; detected=kindInput.value;
    outline=[]; rear=[]; isolated=null; anchors=[];
    status.textContent='沿所需部件的外轮廓逐点点击，至少三点。每加一点都会更新试穿预览。'; refresh();
  };
  find('[data-anchor]').onclick = () => {
    if (!isolated) { status.textContent='请先提取部件或完成外轮廓。'; return; }
    mode='anchors'; anchors=[]; eyePoints=[];
    status.textContent='请从画面左到右，依次点击' + registration[slotInput.value][0] + '。'; refresh();
  };
  find('[data-back]').onclick = () => {
    if (!isolated) { status.textContent='请先提取部件或完成外轮廓。'; return; }
    mode='rear'; rear=[]; status.textContent='点选应遮在身体后面的部分，例如包带，至少三点。'; refresh();
  };
  for (const action of ['extend','remove']) find('[data-'+action+']').onclick = () => {
    if (!isolated) { status.textContent='请先提取部件或完成外轮廓。'; return; }
    beforeEdit=isolated; mode=action; outline=[];
    status.textContent=action === 'extend' ? '在原图上圈出遗漏的部分，例如另一只鞋。' : '圈出要擦除的区域，例如包带中间残留的背景。';
    refresh();
  };
  function edited() {
    if (['outline','extend','remove'].includes(mode)) {
      isolated=mode === 'outline' ? null : beforeEdit;
      anchors=[];
      if (outline.length >= 3) {
        const layer = surface(src.width, src.height);
        const c = layer.getContext('2d');
        if (mode === 'remove') {
          c.drawImage(beforeEdit, 0, 0); polygon(c, outline, 'destination-out');
        } else {
          c.drawImage(src, 0, 0); polygon(c, outline, 'destination-in');
          if (mode === 'extend') {
            c.globalCompositeOperation='destination-over';
            c.drawImage(beforeEdit, 0, 0);
          }
        }
        method = mode === 'outline' ? 'outline' : 'corrected-mask';
        try {
          establish(layer);
          if (slotInput.value === 'head' && anchors.length !== 2) status.textContent='轮廓就绪后点“校准双眼”，从画面左到右点击两个眼睛中心。';
        } catch (err) { status.textContent=err.message; }
      }
    }
    refresh();
  }
  display.onclick = e => {
    if (!mode || saving) return;
    const rect=display.getBoundingClientRect();
    const p=[crop[0]+(e.clientX-rect.left)*crop[2]/rect.width, crop[1]+(e.clientY-rect.top)*crop[3]/rect.height];
    if (mode === 'anchors' && anchors.length === 2) anchors=[];
    (mode === 'anchors' ? anchors : mode === 'rear' ? rear : outline).push(p);
    if(mode === 'anchors' && slotInput.value === 'head') eyePoints=anchors.slice();
    edited();
  };
  find('[data-undo]').onclick = () => {
    if (!mode) return;
    (mode === 'anchors' ? anchors : mode === 'rear' ? rear : outline).pop();
    if(mode === 'anchors' && slotInput.value === 'head') eyePoints=anchors.slice();
    edited();
  };
  commit.onclick = async () => {
    if (!candidate || saving) return;
    saving=true; dialog.inert=true;
    const item=candidate;
    try {
      let portrait;
      if (item.slot === 'head') {
        const frame=headFrame(image,[src.width,src.height],anchors,[0,0,384,480],[140,214],104,item.mask);
        portrait = await png(frame);
      }
      const record = {id:crypto.randomUUID(), name:characterName || file.name.replace(/\.[^.]+$/, ''), original:blob, sourceId,
        slot:item.slot, rect:item.rect, bitmap:await png(item.front), backBitmap:item.back && await png(item.back),
        preparedAt:Date.now(), ...(portrait ? {portrait} : {}),
        preparation:{version:portrait?3:1, ...(portrait?{neckLength:find('[data-neck]').valueAsNumber/100}:{}), method, kind:detected, anchors, sourceSize:[src.width,src.height]}};
      await save(record);
      savedItem=record.id;
      dialog.close();
    } catch (err) { status.textContent=err.message; }
    finally { saving=false; dialog.inert=false; }
  };
  dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>dialog.close());
  dialog.oncancel=e=>{if(saving)e.preventDefault();};
  kindInput.onchange=slotInput.onchange=find('[data-auto]').onclick=automatic;
  find('[data-neck]').oninput=refresh;
  dialog.onclose=()=>{stopRequest(); invalidate(); image.close(); dialog.remove(); finish(savedItem);};
  document.body.append(dialog); dialog.showModal(); automatic();
  return {closed};
}
