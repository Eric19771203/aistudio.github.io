import { icon } from './icons.js';

const grades = {
  daylight: { label: '自然日光', filter: 'none' },
  'soft-film': {
    label: '柔和胶片', filter: 'contrast(.92) saturate(.85) brightness(1.06)',
    tintStops: ['rgba(255,226,214,.35)', 'rgba(180,200,220,.35)']
  },
  'cool-studio': {
    label: '冷调影棚', filter: 'saturate(.9) brightness(1.06) contrast(1.04)',
    tintStops: ['rgba(150,190,255,.55)', 'rgba(200,220,255,.3)']
  },
  'blue-hour': {
    label: '蓝调时刻', filter: 'brightness(.82) contrast(1.1) saturate(1.1)',
    tintStops: ['rgba(70,60,170,.75)', 'rgba(150,90,170,.55)']
  },
  mono: { label: '黑白', filter: 'grayscale(1) contrast(1.12) brightness(1.03)' },
  'golden-hour': {
    label: '金色时刻', filter: 'saturate(1.1) brightness(1.02)',
    tintStops: ['rgba(255,180,90,.6)', 'rgba(255,140,80,.4)']
  }
};

export const GRADE_IDS = Object.keys(grades);

export function normalizeGrade(raw) {
  const grade = Object.hasOwn(grades, raw?.grade) ? raw.grade : 'daylight';
  const value = raw?.realism;
  const realism = Number.isFinite(value) ? Math.round(Math.max(0, Math.min(value, 100))) : 75;
  return { grade, realism };
}

/** Scale blur radii with the export resolution, while leaving color transforms unchanged. */
export function gradeParameters(raw, pixelScale = 1) {
  const { grade, realism } = normalizeGrade(raw);
  const k = Math.max(0, (80 - realism) / 80);
  const { filter, tintStops = null } = grades[grade];
  const modelFilter = k === 0 ? 'none' :
    `saturate(${1 + k * .9}) contrast(${1 + k * .25}) blur(${k * 1.4 * pixelScale}px) brightness(${1 + k * .05})`;
  const backgroundFilter = k === 0 ? 'none' : `blur(${k * 5 * pixelScale}px) saturate(${1 + k * .5})`;
  return { filter, tintStops, modelFilter, backgroundFilter };
}

function tint(stops) {
  return stops ? `linear-gradient(180deg, ${stops.join(', ')})` : 'transparent';
}

export function applyGrade(target, settings) {
  const params = gradeParameters(settings);
  target.classList.add('graded-stage');
  target.style.setProperty('--scene-grade', params.filter);
  target.style.setProperty('--scene-tint', tint(params.tintStops));
  target.style.setProperty('--background-realism', params.backgroundFilter);
  target.style.setProperty('--figure-realism', params.modelFilter);
}

/** Apply the same overall grade after the scene and character have been composed. */
export function applyCanvasGrade(canvas, settings) {
  const { filter, tintStops } = gradeParameters(settings);
  if (filter === 'none' && !tintStops) return canvas;
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.resetTransform();
  ctx.filter = 'none';
  if (tintStops) {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, tintStops[0]);
    gradient.addColorStop(1, tintStops[1]);
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
  if (filter !== 'none') {
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    copy.getContext('2d').drawImage(canvas, 0, 0);
    ctx.globalCompositeOperation = 'copy';
    ctx.filter = filter;
    ctx.drawImage(copy, 0, 0);
  }
  ctx.restore();
  return canvas;
}

export function mountGrading(root, { onChange, onPreview }) {
  root.innerHTML = `
    <button class="grade-mobile-toggle" type="button" aria-haspopup="dialog">画面调校</button>
    <div class="grade-dock">
      <div class="grade-panel grade-real">
        <label for="grade-realism">写实度 <output for="grade-realism">75%</output></label>
        <input id="grade-realism" type="range" min="0" max="100" step="1" value="75">
        <div class="grade-scale"><span>风格化</span><span>写实</span></div>
      </div>
      <div class="grade-panel grade-picker">
        <label class="grade-select-label">画面滤镜 <select class="grade-select" aria-label="画面滤镜"></select></label>
        <div class="grade-thumbnails" role="group" aria-label="滤镜预览"></div>
        <button class="grade-next" type="button" aria-label="下一组滤镜" title="下一组滤镜"></button>
      </div>
    </div>
    <dialog class="grade-dialog" aria-label="画面调校">
      <div class="grade-dialog-head"><strong>画面调校</strong><button type="button" aria-label="关闭画面调校"></button></div>
    </dialog>`;
  const find = selector => root.querySelector(selector);
  const dock = find('.grade-dock');
  const range = find('input');
  const output = find('output');
  const select = find('.grade-select');
  const thumbs = find('.grade-thumbnails');
  const dialog = find('.grade-dialog');
  const toggle = find('.grade-mobile-toggle');
  const next = find('.grade-next');
  toggle.prepend(icon('eye'));
  next.append(icon('chevron-right'));
  find('.grade-dialog-head button').append(icon('close'));
  for (const id of GRADE_IDS) select.add(new Option(grades[id].label, id));

  let values = normalizeGrade();
  let offset = 0;
  let portrait = '';
  let outfitCrop = false;
  const thumbnailButtons = Array.from({ length: 5 }, () => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'grade-thumb';
    const frame = document.createElement('span');
    const image = new Image();
    image.alt = '';
    frame.append(image);
    button.append(frame);
    button.onclick = () => chooseGrade(button.dataset.grade);
    thumbs.append(button);
    return button;
  });

  function drawThumbs() {
    for (const [i, button] of thumbnailButtons.entries()) {
      const id = GRADE_IDS[(offset + i) % GRADE_IDS.length];
      const { label, filter, tintStops } = grades[id];
      button.dataset.grade = id;
      button.setAttribute('aria-pressed', String(id === values.grade));
      button.setAttribute('aria-label', label + '滤镜');
      button.title = label;
      button.classList.toggle('grade-outfit-crop', outfitCrop);
      button.style.setProperty('--thumb-grade', filter);
      button.style.setProperty('--thumb-tint', tint(tintStops));
      const image = button.querySelector('img');
      if (!portrait) image.removeAttribute('src');
      else if (image.getAttribute('src') !== portrait) image.src = portrait;
    }
  }

  function updateRange(value) {
    range.value = String(value);
    output.value = value + '%';
    range.setAttribute('aria-valuetext', output.value);
    range.style.setProperty('--realism-stop', output.value);
  }

  function render(settings, faceSrc = '', fullBody = false) {
    const normalized = normalizeGrade(settings);
    if (normalized.grade !== values.grade) {
      const active = GRADE_IDS.indexOf(normalized.grade);
      if ((active - offset + GRADE_IDS.length) % GRADE_IDS.length >= thumbnailButtons.length) offset = active;
    }
    values = normalized;
    portrait = faceSrc;
    outfitCrop = fullBody;
    select.value = values.grade;
    updateRange(values.realism);
    drawThumbs();
  }

  function chooseGrade(grade) {
    if (grade === values.grade) return;
    render({ ...values, grade }, portrait, outfitCrop);
    onChange({ ...values });
  }

  select.onchange = () => chooseGrade(select.value);
  next.onclick = () => { offset = (offset + 1) % GRADE_IDS.length; drawThumbs(); };
  range.oninput = () => {
    const realism = range.valueAsNumber;
    updateRange(realism);
    onPreview?.({ ...values, realism });
  };
  range.onchange = () => {
    values = { ...values, realism: range.valueAsNumber };
    updateRange(values.realism);
    onChange({ ...values });
  };

  // A native modal keeps the same controls and focus targets usable on a small stage.
  toggle.onclick = () => {
    dialog.append(dock);
    dialog.showModal();
  };
  find('.grade-dialog-head button').onclick = () => dialog.close();
  dialog.addEventListener('close', () => root.insertBefore(dock, dialog));
  const small = matchMedia('(max-width: 800px)');
  small.addEventListener('change', () => { if (!small.matches && dialog.open) dialog.close(); });
  render(values);
  return { render };
}
