import { inspectImage, listSettings, writeSetting, loadRender, deleteSetting } from './library.js';
import { encodeReference, providerRequest } from './provider-ui.js';

const sites = {
  gemini: ['Gemini', 'https://gemini.google.com/app'],
  chatgpt: ['ChatGPT', 'https://chatgpt.com/'],
  cloud: ['千问', 'https://huggingface.co/spaces/Qwen/Qwen-Image-Edit-2509']
};
const nameOf = (j) => j.provider?.name || sites[j.route]?.[0] || '试装';
const persist = (j) => writeSetting('fitting-job:' + j.id, j);
export const persistFittingJob = persist;
export async function listFittingJobs() {
  return recent();
}
export async function deleteFittingJob(id) {
  return deleteSetting('fitting-job:' + id);
}
export const stableJSON = (value) =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]])
        )
      : v
  );
const recent = async () => (await listSettings('fitting-job:')).sort((a, b) => b.createdAt - a.createdAt);
const el = (tag, text = '') => {
  const n = document.createElement(tag);
  n.textContent = text;
  return n;
};
function action(text, run) {
  const b = el('button', text);
  b.type = 'button';
  b.onclick = async () => {
    b.disabled = true;
    try {
      await run();
    } catch (e) {
      const msg = b.closest('dialog')?.querySelector('[role=status]');
      if (msg) msg.textContent = e.message;
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
function status(dialog, text) {
  dialog.querySelector('[role=status]').textContent = text;
}
async function finish(job, blob, context) {
  const { blob: checked } = await inspectImage(blob);
  const result = await context.save(job, checked);
  job.result = result.id;
  job.state = 'done';
  await persist(job);
  return result;
}
function compare(dialog, guide, result) {
  const pair = el('div');
  pair.className = 'compare-images';
  for (const [title, src] of [
    ['搭配参考', guide],
    ['定装成图', result]
  ])
    if (src) {
      const box = el('div'),
        img = new Image();
      img.alt = title;
      img.src = src;
      box.append(img, el('p', title));
      pair.append(box);
    }
  dialog.insertBefore(pair, dialog.querySelector('[role=status]'));
}
async function showJob(job, context) {
  const dialog = context.dialog(nameOf(job) + ' · 定装任务', '<p role="status" class="comfy-status"></p>');
  const controls = el('div');
  controls.className = 'mirror-buttons';
  dialog.append(controls);
  const refs = await context.references(job.snapshot);
  const inputs = job.indices.map((i) => refs[i]).filter(Boolean);
  const guide =
    refs.find((r) => r.category === 'guide')?.src ||
    refs.find((r) => r.category === 'outfit')?.src ||
    refs[0]?.src;
  async function completed(result) {
    controls.replaceChildren();
    compare(dialog, guide, result.src);
    status(dialog, '成图已保存在这版搭配中。');
    controls.append(
      action('载入这版造型', async () => {
        await context.apply(job);
        dialog.close();
      })
    );
  }
  if (job.result) {
    const result = await loadRender(job.result);
    if (result) await completed(result);
    else status(dialog, '本机找不到该成图。');
    return;
  }
  if (sites[job.route]) {
    status(dialog, '按编号上传参考图，并粘贴指令。稍后可从「更多操作 → 定装任务」导回。');
    const links = el('div');
    links.className = 'fitting-refs';
    inputs.forEach((r, i) => {
      const a = el('a', i + 1 + ' · ' + r.name);
      a.href = r.src;
      a.download = i + 1 + '-' + r.name;
      const img = new Image();
      img.src = r.src;
      a.prepend(img);
      links.append(a);
    });
    const prompt = el('textarea');
    prompt.readOnly = true;
    prompt.value = job.prompt;
    const link = el('a', '打开 ' + sites[job.route][0] + ' ↗');
    link.className = 'comfy-download';
    link.href = sites[job.route][1];
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const input = el('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp';
    input.setAttribute('aria-label', '导回定装图');
    const drop = el('div', '拖入、粘贴或选择生成结果');
    drop.className = 'cloud-drop';
    drop.tabIndex = 0;
    drop.append(input);
    let busy = false;
    async function accept(file) {
      if (!file || busy || job.result) return;
      busy = true;
      try {
        const result = await finish(job, file, context);
        drop.remove();
        await completed(result);
      } catch (e) {
        status(dialog, e.message);
        input.value = '';
      } finally {
        busy = false;
      }
    }
    input.onchange = () => accept(input.files[0]);
    drop.ondragover = (e) => e.preventDefault();
    drop.ondrop = (e) => {
      e.preventDefault();
      accept(e.dataTransfer.files[0]);
    };
    dialog.onpaste = (e) => {
      if (e.clipboardData.files.length) {
        e.preventDefault();
        accept(e.clipboardData.files[0]);
      }
    };
    dialog.insertBefore(links, controls);
    dialog.insertBefore(prompt, controls);
    controls.append(
      action('复制指令', async () => {
        try {
          await navigator.clipboard.writeText(prompt.value);
        } catch {
          prompt.select();
        }
      }),
      link,
      drop
    );
    return;
  }
  const poll = async () => {
    while (dialog.open) {
      const reply = await providerRequest('status', { id: job.id });
      if (reply.remoteId && reply.remoteId!==job.remoteId) {
        job.remoteId=reply.remoteId;
        await persist(job);
      }
      const receipt=job.remoteId ? ' 服务商任务编号 '+job.remoteId : '';
      if (reply.state === 'done') {
        const { image } = reply;
        const blob = await (await fetch('data:' + image.mime + ';base64,' + image.data)).blob();
        await completed(await finish(job, blob, context));
        return;
      }
      if (reply.state !== 'running') {
        job.state = reply.state;
        await persist(job);
        status(dialog, (reply.message || '未找到服务端任务。请先核查服务商记录，再决定是否重新生成。')+receipt);
        return;
      }
      status(dialog, '已提交，正在等待服务商。关闭后可在定装任务继续查看。'+receipt);
      await new Promise((resolve) => setTimeout(resolve, 1400));
    }
  };
  try {
    await poll();
  } catch (e) {
    status(dialog, e.message);
    controls.append(action('查询本次任务', poll));
  }
}
export async function openJobHistory(context) {
  const jobs = (await recent()).filter(job => !(job.demo === true || String(job.id || '').startsWith('demo-')));
  const dialog = context.dialog('定装任务', '<p role="status" class="comfy-status"></p>');
  status(dialog, jobs.length ? '选择任务查看或导回成图。' : '生成定装图后，可在此查看对应搭配和结果。');
  for (const j of jobs)
    dialog.append(
      action(
        nameOf(j) +
          ' · ' +
          new Date(j.createdAt).toLocaleString() +
          ' · ' +
          ({ done: '已完成', web: '等待导回', running: '等待结果', error: '服务异常', unknown: '待核查' }[
            j.state
          ] || '待核查'),
        async () => {
          dialog.close();
          await showJob(j, context);
        }
      )
    );
}
export async function reviewFitting(route, provider, context) {
  const refs = await context.references(context.snapshot);
  const dialog = context.dialog(
    '生成定装图',
    '<p class="job-description"></p><div class="fitting-refs"></div><label>定装指令<textarea rows="4"></textarea></label><p role="status" class="comfy-status"></p><div class="mirror-buttons"></div>'
  );
  const max = route === 'api' ? provider.limit : route === 'cloud' ? 3 : 16;
  dialog.querySelector('.job-description').textContent =
    (provider ? provider.name + ' / ' + provider.model : sites[route][0] + ' 网页账号') +
    ' · 输出 1 张 · 最多 ' +
    max +
    ' 张参考图';
  const list = dialog.querySelector('.fitting-refs'),
    prompt = dialog.querySelector('textarea'),
    actions = dialog.querySelector('.mirror-buttons');
  const selected = () => [...list.querySelectorAll('input')].flatMap((c, i) => (c.checked ? [i] : []));
  const snapshot = structuredClone(context.snapshot);
  snapshot.renderId = null;
  const signature = (indices) =>
    stableJSON([snapshot, route, provider?.base, provider?.protocol, provider?.model, indices, prompt.value]);
  let autoPrompt = '';
  let submitting = false;
  const jobs = await recent();
  function update() {
    const indices = selected();
    const text =
      indices.map((i, n) => '图' + (n + 1) + '：' + refs[i].name).join('；') +
      '。根据参考图制作单人全身定装照，保留角色五官和衣物款式、色彩、纹理，按搭配参考安排配饰。' +
      (indices.some(i => refs[i].category === 'pose') ? '姿势图仅用于参考身体动作、手势和视角。' : '') +
      context.brief;
    if (!prompt.value || prompt.value === autoPrompt) prompt.value = text;
    autoPrompt = text;
    const valid = indices.length && indices.length <= max && prompt.value.trim();
    go.disabled = !valid || submitting;
    const matched = jobs.find((j) => j.result && j.signature === signature(indices));
    cached.hidden = !matched;
    cached.onclick = async () => {
      if (matched) {
        dialog.close();
        await showJob(matched, context);
      }
    };
    go.textContent =
      route === 'api' ? (matched ? '再生成一版（可能计费）' : '提交生成 1 张（可能计费）') : '准备网页试装';
    status(
      dialog,
      indices.length > max
        ? '已超出此模型参考图上限，请取消部分图片。'
        : '已选 ' + indices.length + ' 张；跳过 ' + (refs.length - indices.length) + ' 张。'
    );
  }
  refs.forEach((r, i) => {
    const label = el('label', r.name),
      check = el('input'),
      img = new Image();
    check.type = 'checkbox';
    check.checked = i < max;
    check.onchange = update;
    img.src = r.src;
    label.prepend(check, img);
    list.append(label);
  });
  const cached = action('查看已生成结果', () => {});
  const go = action('生成', async () => {
    const indices = selected();
    if (!indices.length || indices.length > max) return;
    if (submitting) return;
    submitting = true;
    for (const field of dialog.querySelectorAll('input,textarea')) field.disabled = true;
    try {
      const job = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        snapshot,
        indices,
        prompt: prompt.value,
        signature: signature(indices),
        route,
        provider,
        state: route === 'api' ? 'running' : 'web'
      };
      if (route === 'api') {
        const images = await Promise.all(indices.map((i) => encodeReference(refs[i])));
        if (images.reduce((n, i) => n + i.data.length, 0) > 27 * 1024 * 1024)
          throw new Error('参考图过大，请减少图片或缩小后重试。');
        await persist(job);
        try {
          await providerRequest('generate', { ...provider, id: job.id, prompt: job.prompt, images });
        } catch (e) {
          job.state = 'unknown';
          await persist(job);
          dialog.close();
          const error = context.dialog('提交状态待核查', '<p role="status"></p>');
          status(error, e.message + ' 请在定装任务中核查，避免重复付费。');
          return;
        }
      } else await persist(job);
      if (dialog.open) {
        dialog.close();
        await showJob(job, context);
      }
    } finally {
      submitting = false;
      for (const field of dialog.querySelectorAll('input,textarea')) field.disabled = false;
    }
  });
  actions.append(cached, go);
  prompt.oninput = update;
  update();
}
