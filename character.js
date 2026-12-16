const postures = { relaxed: '放松', confident: '挺拔', editorial: '时装大片' };
const framings = { full: '全身', mid: '半身', portrait: '肖像' };
const axisNames = { openness: '开放度', energy: '活力', warmth: '亲和力', focus: '专注力', humour: '幽默感' };
const traits = {
  好奇: [94, 67, 63, 58, 72], 大胆: [82, 91, 48, 61, 65],
  沉静: [64, 34, 70, 90, 46], 机敏: [78, 73, 53, 70, 93],
  浪漫: [89, 48, 86, 49, 60], 坚定: [56, 79, 51, 94, 39],
  活泼: [80, 94, 74, 42, 89], 温和: [63, 43, 94, 67, 59],
  创意: [93, 66, 61, 71, 78], 忠诚: [49, 55, 85, 83, 46]
};
const startingTraits = ['好奇', '创意', '温和'];
const pageTitles = {
  dna: ['IDENTITY', '角色身份'], body: ['BODY', '体型与姿态'],
  personality: ['PERSONALITY', '角色性格'], story: ['STORY', '角色小传'],
  face: ['FACE', '面部设定'], hair: ['HAIR', '发型设定'], makeup: ['MAKEUP', '妆容设定'],
  accessories: ['ACCESSORIES', '配饰设定'], tattoos: ['TATTOOS', '纹身设定'], details: ['DETAILS', '画面细节']
};
const tuneSpecs = {
  face: { presets: ['柔和', '立体', '自然', '雕塑感'], initial: '自然',
    sliders: { smile: ['微笑', 35], jawline: ['下颌轮廓', 50], freckles: ['雀斑', 10] } },
  hair: { presets: ['高丸子头', '低发髻', '长直发', '短波波头', '马尾'],
    colors: { 黑色: '#14110f', 深棕: '#3b2a20', 栗棕: '#6b4a35', 浅棕: '#a07c5a', 亚麻金: '#d9c3a1' },
    sliders: { volume: ['蓬松度', 60], shine: ['光泽', 70] } },
  makeup: { presets: ['裸妆', '水光肌', '柔焦妆', '杂志妆'],
    colors: { 裸粉: '#e8b4a8', 玫瑰: '#d98c8c', 砖红: '#b5525e', 梅子: '#8e3c4a' },
    sliders: { blush: ['腮红', 30], lip: ['唇色浓度', 45], glow: ['高光', 55] } },
  accessories: { items: ['金色耳圈', '银链', '单肩包', '墨镜', '腕表', '发夹'] },
  tattoos: { presets: ['无', '细线', '花卉', '文字', '极简点阵'], sliders: { opacity: ['不透明度', 40] } },
  details: { presets: ['影棚', '自然', '电影感'],
    sliders: { skin: ['皮肤纹理', 70], fabric: ['服装纹理', 80], softness: ['光线柔和度', 60] } }
};

function integer(value, fallback, min = 0, max = 100) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
}
function textValue(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function selectedItems(value, choices) {
  return [...new Set(Array.isArray(value) ? value.filter(item => choices.includes(item)) : [])];
}
function traitAxes(selected) {
  return Object.fromEntries(Object.keys(axisNames).map((key, i) => [
    key, selected.length ? Math.round(selected.reduce((sum, name) => sum + traits[name][i], 0) / selected.length) : 50
  ]));
}
function normalizeTuning(spec, raw = {}) {
  const item = { enabled: raw?.enabled === true };
  if (spec.presets) item.preset = spec.presets.includes(raw?.preset) ? raw.preset : spec.initial || spec.presets[0];
  if (spec.colors) item.color = Object.hasOwn(spec.colors, raw?.color) ? raw.color : Object.keys(spec.colors)[0];
  if (spec.items) item.items = selectedItems(raw?.items, spec.items);
  for (const [key, [,base]] of Object.entries(spec.sliders || {})) item[key] = integer(raw?.[key], base);
  return item;
}

/** Restore missing editor fields in looks created before the character editor existed. */
export function normalizeCharacter(raw) {
  const source = raw || {};
  const selected = Array.isArray(source.traits)
    ? selectedItems(source.traits, Object.keys(traits)).slice(-3) : [...startingTraits];
  const axes = traitAxes(selected);
  for (const key of Object.keys(axes)) axes[key] = integer(source.axes?.[key], axes[key]);
  return {
    seed: integer(source.seed, 423, 0, 999999), name: textValue(source.name, 60),
    age: integer(source.age, 23, 1, 110), city: textValue(source.city, 80),
    region: textValue(source.region, 80), eyes: textValue(source.eyes, 40),
    height: integer(source.height, 168, 150, 185), build: integer(source.build, 50),
    posture: Object.hasOwn(postures, source.posture) ? source.posture : 'relaxed',
    framing: Object.hasOwn(framings, source.framing) ? source.framing : 'full',
    traits: selected, axes, story: textValue(source.story, 2000),
    storyVariant: integer(source.storyVariant, 0, 0, 3),
    tune: Object.fromEntries(Object.entries(tuneSpecs).map(([key, spec]) =>
      [key, normalizeTuning(spec, source.tune?.[key])]))
  };
}

const identities = [
  ['林序', 23, '上海'], ['沈言', 26, '杭州'], ['姜禾', 24, '成都'],
  ['许澄', 27, '厦门'], ['乔安', 25, '大连'], ['苏棠', 22, '南京']
];

/** Rotate the fictional identity independently of the imported face reference. */
export function reseedCharacter(raw) {
  const character = normalizeCharacter(raw);
  const seed = (character.seed + 1 + Math.floor(Math.random() * 999998)) % 1000000;
  const pool = identities.filter(([name]) => name !== (character.name || '林序'));
  const [name, age, city] = pool[seed % pool.length];
  return { ...character, seed, name, age, city, story: '' };
}

function storyFor(character, faceName, outfitName) {
  if (character.story) return character.story;
  const name = character.name || faceName || '角色';
  const place = character.city || '城里';
  const look = outfitName ? '穿着' + outfitName : '整理好衣装';
  const nature = character.traits.length ? '熟悉的人说，' + name + '身上有' + character.traits.join('、') + '的气质。' : '';
  const leads = [
    `${name}今年${character.age}岁，在${place}生活。清早，${name}${look}走进工作室，把路上的见闻一笔笔记进速写本。`,
    `在${place}的一间小剧场，${name}总是第一个到场。这天，${character.age}岁的${name}${look}，把排练日程夹进随身的笔记本。`,
    `雨刚停，${name}${look}出门。对这位住在${place}的${character.age}岁年轻人来说，街角刚开门的小店就是今天故事的起点。`,
    `${place}的末班车还有十分钟。${character.age}岁的${name}${look}站在月台，一面看表，一面反复练习明天见面时的第一句话。`
  ];
  return leads[character.storyVariant] + nature;
}

/** Build the character direction supplied to production exports and compatible AI workflows. */
export function characterBrief(raw) {
  const c = normalizeCharacter(raw);
  const lines = [];
  if (c.name) lines.push('角色名 ' + c.name);
  lines.push(`年龄 ${c.age} 岁，身高 ${c.height} 厘米，体型 ${c.build}/100，姿态${postures[c.posture]}，${framings[c.framing]}构图`);
  if (c.city || c.region || c.eyes) lines.push([c.city && '生活城市 ' + c.city, c.region && '成长地区 ' + c.region, c.eyes && '眼睛颜色 ' + c.eyes].filter(Boolean).join('，'));
  if (c.traits.length) lines.push('性格 ' + c.traits.join('、'));
  for (const [key, spec] of Object.entries(tuneSpecs)) {
    const tuning = c.tune[key];
    if (!tuning.enabled) continue;
    const fields = [tuning.preset, tuning.color, tuning.items?.join('、') || (spec.items ? '无配饰' : '')].filter(Boolean);
    for (const [param, [label]] of Object.entries(spec.sliders || {})) fields.push(label + ' ' + tuning[param] + '/100');
    lines.push(pageTitles[key][1] + '：' + fields.join('，'));
  }
  if (c.story) lines.push('小传：' + c.story);
  return lines.join('。').replace(/。{2,}/g, '。');
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function control(label, action, className = 'char-button') {
  const button = el('button', className, label);
  button.type = 'button';
  button.onclick = action;
  return button;
}
function group(title, ...children) {
  const section = el('div', 'char-group');
  section.append(el('h3', '', title), ...children);
  return section;
}
function chips(options, selected, choose) {
  const wrap = el('div', 'char-chips');
  for (const [value, name] of Object.entries(options)) {
    const chip = control(name, () => choose(value), 'char-chip');
    chip.setAttribute('aria-pressed', String(Array.isArray(selected) ? selected.includes(value) : selected === value));
    wrap.append(chip);
  }
  return wrap;
}
const named = values => Object.fromEntries(values.map(value => [value, value]));
function slider(label, value, min, max, suffix, preview, commit) {
  const wrap = el('label', 'char-range');
  const line = el('span');
  const output = el('span', 'char-value', value + suffix);
  line.append(el('span', '', label), output);
  const input = el('input');
  input.type = 'range';
  input.min = min;
  input.max = max;
  input.value = value;
  input.setAttribute('aria-label', label);
  const display = () => {
    output.textContent = input.value + suffix;
    input.style.setProperty('--char-value', ((input.valueAsNumber - min) / (max - min) * 100) + '%');
  };
  display();
  input.oninput = () => { display(); preview(input.valueAsNumber); };
  input.onchange = () => commit(input.valueAsNumber);
  wrap.append(line, input);
  return wrap;
}
function svgNode(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}
function drawHelix() {
  const svg = svgNode('svg', { viewBox:'0 0 300 88', class:'char-helix', 'aria-hidden':'true' });
  for (let i = 0; i < 26; i++) {
    const x = 12 + i * 11;
    const rung = svgNode('g', { class:'char-dna-rung' });
    rung.style.animationDelay = (-i * .26) + 's';
    rung.style.setProperty('--char-flat', Math.sin(i * .42));
    rung.append(svgNode('line',{ x1:x, y1:16, x2:x, y2:72 }),
      svgNode('circle', { cx:x, cy:16, r:2.9 }), svgNode('circle',{ cx:x, cy:72, r:2.3 }));
    svg.append(rung);
  }
  return svg;
}
function drawRadar(axes) {
  const svg = svgNode('svg', { viewBox:'0 0 270 181', class:'char-radar', role:'img',
    'aria-label':Object.entries(axisNames).map(([key,name]) => name + ' ' + axes[key]).join('，') });
  const keys = Object.keys(axisNames);
  const point = (i, r) => [135 + r * Math.sin(i * Math.PI * 2 / 5), 91 - r * Math.cos(i * Math.PI * 2 / 5)];
  for (const radius of [15, 30, 45, 60]) {
    svg.append(svgNode('polygon', { points:keys.map((_, i) => point(i,radius).join(',')).join(' '), class:'char-radar-grid' }));
  }
  const points = [];
  keys.forEach((key, i) => {
    const [x, y] = point(i,60);
    svg.append(svgNode('line',{ x1:135, y1:91, x2:x, y2:y, class:'char-radar-grid' }));
    const [lx, ly] = point(i,74);
    const label = svgNode('text', { x:lx, y:ly, 'text-anchor':i === 0 ? 'middle' : i < 3 ? 'start' : 'end' });
    label.textContent = axisNames[key] + ' ' + axes[key];
    svg.append(label);
    points.push(point(i,60 * axes[key] / 100));
  });
  svg.append(svgNode('polygon',{ class:'char-radar-fill',points:points.map(p => p.join(',')).join(' ') }));
  for (const [cx,cy] of points) svg.append(svgNode('circle',{ cx,cy,r:2.4,class:'char-radar-dot' }));
  return svg;
}

function identityEditor(panel, c, faceName, commit) {
  const dna = el('div', 'char-dna');
  dna.append(drawHelix(), el('span','char-seed','FM · ' + String(c.seed).padStart(6, '0')));
  const form = el('form', 'char-form');
  const entries = [
    ['name','角色名',faceName || '沿用角色素材名',60], ['age','年龄','',3],
    ['city','生活城市','填写城市',80], ['region','成长地区','填写地区',80], ['eyes','眼睛颜色','沿用角色图',40]
  ];
  for (const [key,label,placeholder,maxLength] of entries) {
    const field = el('label', 'char-field');
    const input = el('input');
    input.name = key;
    input.value = c[key];
    input.placeholder = placeholder;
    input.maxLength = maxLength;
    if (key === 'age') { input.type = 'number'; input.min = 1; input.max = 110; input.required = true; }
    field.append(el('span','',label),input);
    form.append(field);
  }
  const save = el('button','char-button char-primary','保存身份');
  save.type = 'submit';
  const actions = el('div','char-actions');
  actions.append(save, control('重新组合身份', () => commit(reseedCharacter(c))));
  form.append(actions);
  form.onsubmit = event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    commit(normalizeCharacter({ ...c, ...values, age:Number(values.age) }));
  };
  panel.append(dna,form);
}

function bodyEditor(panel, c, commit, preview, layered) {
  panel.append(
    el('p','char-note','身高和体型在分件试衣镜中预览。整张照片保持原比例，定装时使用当前身材设定。'),
    slider('身高', c.height, 150, 185, ' cm', value => preview({...c,height:value}), value => commit({...c,height:value})),
    layered ? group('试衣底模',chips({standard:'标准体型',broad:'丰实体型'},c.build>=60?'broad':'standard',v=>commit({...c,build:v==='broad'?80:50})))
      : slider('体型', c.build, 0, 100, '%', value => preview({...c,build:value}), value => commit({...c,build:value})),
    group('姿态', chips(postures, c.posture, posture => commit({...c,posture}))),
    group('取景', chips(framings, c.framing, framing => commit({...c,framing})))
  );
}

function personalityEditor(panel, c, commit) {
  const list = chips(named(Object.keys(traits)), c.traits, key => {
    const next = c.traits.includes(key) ? c.traits.filter(value => value !== key) : [...c.traits,key].slice(-3);
    commit({...c,traits:next,axes:traitAxes(next)});
  });
  const radar = el('div','char-diagram');
  radar.append(drawRadar(c.axes));
  panel.append(group('性格标签 · ' + c.traits.length + '/3', list), radar);
  for (const key of ['openness','energy']) {
    const update = value => ({...c.axes,[key]:value});
    panel.append(slider(axisNames[key], c.axes[key], 0, 100, '%',
      value => radar.replaceChildren(drawRadar(update(value))),
      value => commit({...c,axes:update(value)})));
  }
}

function storyEditor(panel, c, faceName, outfitName, commit) {
  const story = storyFor(c,faceName,outfitName);
  const text = el('p','char-story');
  const narration = el('span', 'char-story-text', story);
  const accessibleText = el('span', 'char-sr', story);
  narration.setAttribute('aria-hidden','true');
  text.append(narration,accessibleText);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !c.story) {
    let length = 0;
    const copy = [...story];
    narration.textContent = '';
    narration.classList.add('char-typing');
    function type() {
      if (!narration.isConnected) return;
      length += 2;
      narration.textContent = copy.slice(0,length).join('');
      if (length < copy.length) setTimeout(type,22);
      else narration.classList.remove('char-typing');
    }
    requestAnimationFrame(type);
  }
  const actions = el('div','char-actions');
  const edit = control('编辑小传', () => {
    const area = el('textarea','char-story char-manuscript');
    area.setAttribute('aria-label','编辑角色小传');
    area.maxLength = 2000;
    area.value = story;
    text.replaceWith(area);
    narration.textContent = story;
    narration.classList.remove('char-typing');
    const finish = () => { area.replaceWith(text); actions.replaceChildren(edit,rewrite,copy); edit.focus(); };
    actions.replaceChildren(control('保存小传', () => {
      commit({...c,story:area.value.trim()});
      if (area.isConnected) finish();
    }, 'char-button char-primary'), control('取消', finish));
    area.focus();
  });
  const rewrite = control('改写', () => commit({...c,story:'',storyVariant:(c.storyVariant + 1) % 4}));
  const copy = control('复制', async () => {
    try { await navigator.clipboard.writeText(story); copy.textContent = '已复制'; }
    catch {
      narration.textContent = story;
      const range = document.createRange(); range.selectNodeContents(narration);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      copy.textContent = '已选中，可复制';
    }
  });
  actions.append(edit,rewrite,copy);
  panel.append(text,actions);
}

function tuningEditor(panel, tab, c, commit) {
  const spec = tuneSpecs[tab];
  const item = c.tune[tab];
  const set = changes => commit({...c,tune:{...c.tune,[tab]:{...item,...changes,enabled:true}}});
  panel.append(el('p','char-note','这些设定会写入角色描述，可用于 AI 试装。'));
  if (spec.colors) {
    const swatches = el('div','char-swatches');
    for (const [name,color] of Object.entries(spec.colors)) {
      const swatch = control('',() => set({color:name}),'char-swatch');
      swatch.setAttribute('aria-label',name); swatch.title = name;
      swatch.style.setProperty('--char-color',color);
      swatch.setAttribute('aria-pressed',String(name === item.color));
      swatches.append(swatch);
    }
    panel.append(group('色调 · ' + item.color, swatches));
  }
  if (spec.presets) panel.append(group('样式',chips(named(spec.presets),item.preset,preset => set({preset}))));
  if (spec.items) panel.append(group('配饰 · 可多选',chips(named(spec.items),item.items, value => {
    const next = item.items.includes(value) ? item.items.filter(key => key !== value) : [...item.items,value];
    set({items:next});
  })));
  for (const [key,[label]] of Object.entries(spec.sliders || {})) {
    panel.append(slider(label,item[key],0,100,'%',() => {},value => set({[key]:value})));
  }
  if (item.enabled) panel.append(control('恢复参照图设定',() =>
    commit({...c,tune:{...c.tune,[tab]:normalizeTuning(spec)}}),'char-reset'));
}

/** Render one inspector tab. Range drags preview without committing history until release. */
export function renderCharacterPanel(root,{tab,character,faceName,outfitName,commit,layered=false,onPreview = () => {}}) {
  const metadata = pageTitles[tab];
  if (!metadata) { root.replaceChildren(); return; }
  const c = normalizeCharacter(character);
  const previousTab = root.dataset.characterTab;
  const oldScroll = root.scrollTop;
  const active = root.contains(document.activeElement) ? document.activeElement : null;
  const focusLabel = active?.getAttribute('aria-label');
  const focusText = active?.tagName === 'BUTTON' ? active.textContent : '';
  const panel = el('section','char-editor');
  const heading = el('header','char-heading');
  heading.append(el('span','char-kicker', metadata[0]), el('h2','',metadata[1]));
  panel.append(heading);
  if (tab === 'dna') identityEditor(panel,c,faceName,commit);
  else if (tab === 'body') bodyEditor(panel,c,commit,onPreview,layered);
  else if (tab === 'personality') personalityEditor(panel,c,commit);
  else if (tab === 'story') storyEditor(panel,c,faceName,outfitName,commit);
  else tuningEditor(panel,tab,c,commit);
  root.replaceChildren(panel);
  root.dataset.characterTab = tab;
  if (previousTab === tab) {
    root.scrollTop = oldScroll;
    if (active) {
      const keep = [...panel.querySelectorAll('button,input')].find(node => focusLabel
        ? node.getAttribute('aria-label') === focusLabel : focusText && node.textContent === focusText);
      keep?.focus({preventScroll:true});
    }
  } else root.scrollTop = 0;
}
