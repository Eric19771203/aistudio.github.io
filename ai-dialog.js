import { localOrigin, outputBranch, readWorkflow, renderFitting, selectedInputs } from './comfy.js';
import { inspectImage } from './library.js';
import { providerFields } from './provider-ui.js';
import { reviewFitting } from './fitting-jobs.js';

const key = 'fitting-studio.comfy-settings.v1';
const names = { face: '角色', outfit: '服装', makeup: '妆容', scene: '场景', prop: '道具', pose: '姿势' };
const extraPrompts = {
  makeup: 'Use the makeup in Picture 3 as the reference for cosmetic colors and placement, preserving the identity in Picture 2.',
  scene: 'Place the character in the environment shown in Picture 3 and match its lighting and camera perspective.',
  prop: 'Include the prop shown in Picture 3 in the scene at an appropriate scale, with the character naturally using or holding it when suitable.',
  pose: 'Use Picture 3 for body pose, gesture and viewing angle only. Preserve the face from Picture 2 and the outfit from Picture 1.',
};
let sessionWorkflow;

/** Bind the native two-image graph and add the third reference only when selected. */
export function fittingPreset(template, assets, extra, brief = '') {
  const has = category => assets.some(asset => asset.category === category && asset.src);
  if (!has('face') || !has('outfit')) throw new Error('内置预设需要同时选择角色和服装素材。');
  const graph = structuredClone(template);
  const assignment = { outfit: '1', face: '2' };
  if (brief.trim()) graph['10'].inputs.prompt += '\nCharacter direction: ' + brief.trim().slice(0,3500);
  if (extra) {
    if (!Object.hasOwn(extraPrompts, extra) || !has(extra)) throw new Error('第三张参考图需要是已选妆容、场景、道具或姿势。');
    assignment[extra] = '3';
    graph['3'] = { class_type: 'LoadImage', inputs: { image: 'reference.png' } };
    graph['10'].inputs.image3 = ['3', 0];
    graph['11'].inputs.image3 = ['3', 0];
    graph['10'].inputs.prompt += ' ' + extraPrompts[extra];
  }
  return { graph, assignment, outputId: '15' };
}

let sessionSettings = {};
function settings() {
  try { return JSON.parse(localStorage.getItem(key)) || sessionSettings; } catch { return sessionSettings; }
}

function saveSettings(values) {
  sessionSettings = { ...settings(), ...values };
  localStorage.setItem(key, JSON.stringify(sessionSettings));
}

function option(value, title) {
  return new Option(title, value);
}

const styles = `
.comfy-dialog{box-sizing:border-box;position:fixed;inset:0;margin:auto;width:min(480px,calc(100% - 24px));max-height:min(90dvh,800px);overflow:auto;background:#222621;color:#f3f3ec;border:1px solid #586050;border-radius:19px;padding:24px;box-shadow:0 32px 100px #10161080;font:14px/1.5 system-ui,sans-serif;color-scheme:dark;z-index:100;}
.comfy-dialog:not([open]){display:none}.comfy-dialog::backdrop{background:#1519149c;backdrop-filter:blur(5px)}
.comfy-dialog *{box-sizing:border-box}.comfy-dialog .comfy-head,.comfy-dialog .comfy-actions{display:flex;align-items:center;justify-content:space-between;gap:10px}.comfy-dialog h2{font:600 23px/1.3 system-ui,sans-serif;letter-spacing:-.04em;margin:0;color:inherit}
.comfy-dialog p{margin:6px 0 12px;color:#bbc0b6;font-size:12px}.comfy-dialog label{display:block;font-size:13px;margin:12px 0 4px;color:#dce1d5}
.comfy-dialog :is(input,select){font:inherit;color:inherit;width:100%;height:39px;border:1px solid #575c53;border-radius:8px;background:#30352f;padding:0 10px;min-width:0}
.comfy-dialog input[type=file]{height:auto;padding:7px}.comfy-dialog input::file-selector-button{margin-right:8px;background:#41483d;color:inherit;border:0;border-radius:4px;padding:4px 7px}
.comfy-dialog fieldset{border:0;padding:0;margin:0;min-width:0}.comfy-dialog .comfy-map{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);align-items:center;gap:8px;margin:6px 0}.comfy-dialog .comfy-map label{margin:0;overflow-wrap:anywhere}.comfy-dialog .comfy-map select{height:34px}
.comfy-dialog button,.comfy-dialog .comfy-download{font:inherit;border:1px solid #596150;border-radius:8px;min-height:36px;padding:5px 12px;color:#e2e8d9;background:#363c33;cursor:pointer}.comfy-dialog .comfy-close{font-size:21px;width:36px;padding:0;line-height:1}.comfy-dialog .comfy-go{background:#dcf0a4;color:#263018;font-weight:650;border-color:#dcf0a4}
.comfy-dialog button:disabled{opacity:.45;cursor:default}.comfy-dialog :focus-visible{outline:2px solid #dcf0a4;outline-offset:2px}.comfy-dialog .comfy-status{min-height:20px;margin-top:10px;color:#dcecae}.comfy-dialog .comfy-status[data-error=true]{color:#ffc6b3}.comfy-dialog [hidden]{display:none!important}
.comfy-dialog .comfy-preset-inputs p,.comfy-dialog code{overflow-wrap:anywhere}.comfy-dialog summary{cursor:pointer}
.comfy-dialog .cloud-files{display:flex;gap:6px;flex-wrap:wrap}.comfy-dialog .comfy-download{display:inline-flex;align-items:center;text-decoration:none}
.comfy-dialog textarea{width:100%;resize:vertical;font:inherit;color:inherit;background:#30352f;border:1px solid #575c53;border-radius:8px;padding:8px}
`;

export function modelDialog(title, content) {
  const dialog = document.createElement('dialog');
  dialog.className = 'comfy-dialog';
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = `<style>${styles}</style><div class="comfy-head"><h2></h2><button class="comfy-close" aria-label="关闭">×</button></div>${content}`;
  dialog.querySelector('h2').textContent = title;
  dialog.querySelector('.comfy-close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove(), { once:true });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

const templateUrl = new URL('./workflows/qwen-fitting-2509.json', import.meta.url);
async function loadPreset() {
  const response = await fetch(templateUrl, { mode:'same-origin', redirect:'error' });
  if (!response.ok) throw new Error('无法读取内置工作流文件。');
  return readWorkflow(await response.text());
}

async function checkLocal(address, signal) {
  const origin = localOrigin(address);
  async function read(path) {
    const response = await fetch(origin + path, { signal, credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer' });
    if (!response.ok) throw new Error();
    return response.json();
  }
  let stats;
  try { stats = await read('/system_stats'); } catch { /* Report a browser-actionable diagnosis below. */ }
  if (!Array.isArray(stats?.devices)) throw new Error('未能连接 ComfyUI。请确认已启动、地址正确，并允许此工作台跨域访问。');
  const device = stats.devices.map(item => item.name).filter(Boolean).join('、') || '设备未报告';
  const graph = await loadPreset();
  const weights = [['diffusion_models', graph['4'].inputs.unet_name], ['text_encoders', graph['5'].inputs.clip_name], ['vae', graph['6'].inputs.vae_name]];
  let inventory;
  try {
    inventory = await Promise.all(weights.map(async ([folder, file]) => {
      const files = await read('/models/' + folder);
      if (!Array.isArray(files)) throw new Error();
      return files.includes(file) ? null : folder + '/' + file;
    }));
  } catch { return '已连接 · ' + device + '。无法读取模型清单，请在 ComfyUI 中检查内置预设所需文件。'; }
  const missing = inventory.filter(Boolean);
  return '已连接 · ' + device + (missing.length ? '。内置预设缺少：' + missing.join('、') : '。内置预设的三个模型文件均已找到；实际生成需在试装时验证。');
}

function currentMode(saved) {
  const mode = saved.mode || (saved.address ? 'local' : 'preview');
  return isWebEdition() && ['api', 'local'].includes(mode) ? 'preview' : mode;
}

const isWebEdition = () => document.documentElement.dataset.edition === 'web';

export function openModelSettings(onSaved, forFitting = false) {
  if (document.querySelector('.comfy-dialog[open]')) return;
  const saved = settings();
  const dialog = modelDialog('模型设置', `
    <label for="model-mode">试装方式</label>
    <select id="model-mode"><option value="preview">即时预览 · 日常搭配推荐</option><option value="gemini">Gemini 网页账号</option><option value="chatgpt">ChatGPT 网页账号</option><option value="cloud">云端试装 · Qwen Image Edit 2509</option><option value="api">我的 API 提供商</option><option value="local">本机生成 · ComfyUI</option></select>
    <p data-info="gemini">使用浏览器中自己的 Gemini 账号提交，成图可粘贴回原搭配。</p>
    <p data-info="chatgpt">使用浏览器中自己的 ChatGPT 账号提交，成图可粘贴回原搭配。</p>
    <section data-info="api"></section>
    <p data-info="preview">点选内置服装即可换装。自有图片可组合成搭配参考板，全程无需安装模型。</p>
    <p data-info="cloud">适合没有独立显卡的电脑。工作台准备角色、服装和提示词，你在千问官方演示页手动上传并生成，再把成图带回当前造型。无需在这里填写 API 密钥。</p>
    <section data-info="local"><p>适合已有 ComfyUI 的电脑。内置 Qwen 预设仅主模型和编码器就约 30 GB，核显电脑建议选择云端试装。</p>
      <label for="model-address">本机服务地址</label><input id="model-address" type="url" spellcheck="false">
      <label for="model-workflow">生成工作流</label><select id="model-workflow"><option value="preset">内置 Qwen Image Edit 2509</option><option value="custom">自定义 ComfyUI API 工作流</option></select>
      <p>自定义工作流在「AI 试装」中导入。检测会读取设备和内置预设的模型清单。</p>
      <button type="button" id="model-check">检测本机连接与模型</button>
      <details><summary>本机连接说明</summary><p>启动 ComfyUI，然后用此参数允许工作台访问：</p><code></code></details>
    </section>
    <p class="comfy-status" role="status" style="overflow-wrap:anywhere"></p>
    <div class="comfy-actions"><button class="comfy-go">保存设置</button></div>`);
  const get = s => dialog.querySelector(s);
  const mode = get('#model-mode'), address = get('#model-address'), workflow = get('#model-workflow'), status = get('[role=status]');
  const check = get('#model-check');
  const web = isWebEdition();
  if (web) {
    for (const value of ['api', 'local']) mode.querySelector(`option[value=${value}]`).remove();
    get('[data-info=preview]').insertAdjacentHTML('beforeend', ' API 直连、自动抠图和 ComfyUI 请使用<a href="./#download">本地完整版</a>。');
  }
  const saveProvider = web ? null : providerFields(get('[data-info=api]'), saved);
  let probe;
  function resetProbe() { probe?.abort(); probe = null; status.textContent = ''; check.disabled = false; }
  function refresh() {
    resetProbe();
    dialog.querySelectorAll('[data-info]').forEach(el => { el.hidden = el.dataset.info !== mode.value; });
    get('.comfy-go').textContent = forFitting && mode.value !== 'preview' ? '保存并进入试装' : '保存设置';
  }
  mode.value = currentMode(saved);
  address.value = saved.address || 'http://127.0.0.1:8188';
  workflow.value = saved.workflow || 'preset';
  get('code').textContent = '--enable-cors-header ' + location.origin;
  mode.onchange = refresh; address.oninput = resetProbe;
  dialog.addEventListener('close', resetProbe, { once:true });
  check.onclick = async () => {
    const job = new AbortController();
    probe = job;
    check.disabled = true;
    status.textContent = '正在检测本机服务…';
    const timeout = setTimeout(() => job.abort(), 6000);
    try {
      const message = await checkLocal(address.value, job.signal);
      if (probe === job) status.textContent = message;
    } catch (err) { if (probe === job) status.textContent = err.message; }
    finally { clearTimeout(timeout); if (probe === job) check.disabled = false; }
  };
  refresh();
  get('.comfy-go').onclick = async event => {
    const submit=event.currentTarget;
    submit.disabled=true;
    try {
      const values = {mode:mode.value};
      if (mode.value === 'api') Object.assign(values,await saveProvider());
      if (mode.value === 'local') Object.assign(values, {address:localOrigin(address.value), workflow:workflow.value});
      saveSettings(values);
      dialog.close();
      onSaved?.(mode.value);
    } catch (err) { status.textContent = err.message; } finally {submit.disabled=false;}
  };
}

function cloudFitting({ assets, brief, onResult }) {
  const dialog = modelDialog('云端试装', `
    <label>1 · 准备参考图</label><p>下载所选素材，在千问演示页按顺序上传。</p><div class="cloud-files"></div>
    <label for="cloud-extra" hidden>第三张参考图（可选）</label><select id="cloud-extra" hidden><option value="">仅使用角色与服装</option></select>
    <label for="cloud-prompt">2 · 复制试装指令</label><textarea id="cloud-prompt" rows="4" readonly></textarea><button type="button" id="copy-cloud-prompt">复制指令</button>
    <p><a class="comfy-download" href="https://huggingface.co/spaces/Qwen/Qwen-Image-Edit-2509" target="_blank" rel="noopener noreferrer">打开千问官方演示 ↗</a></p>
    <label for="cloud-result">3 · 将生成结果导回当前搭配</label><input id="cloud-result" type="file" accept="image/png,image/jpeg,image/webp">
    <p>选择从云端保存的 PNG、JPG 或 WebP 图片，最大 20 MB。</p><p role="status" class="comfy-status"></p>`);
  const prompt = dialog.querySelector('textarea');
  const references = ['outfit','face'].map(category => assets.find(a => a.category === category));
  const status = dialog.querySelector('[role=status]');
  const file = dialog.querySelector('input');
  const extra = dialog.querySelector('#cloud-extra');
  const extraAssets = assets.filter(a => Object.hasOwn(extraPrompts, a.category));
  for (const asset of extraAssets) extra.append(option(asset.category, names[asset.category] + ' · ' + asset.name));
  extra.hidden = dialog.querySelector('label[for=cloud-extra]').hidden = !extraAssets.length;
  function addLink(asset, index) {
    if (!asset) return;
    const link = document.createElement('a');
    link.className = 'comfy-download';
    link.href = asset.src;
    link.download = asset.name;
    link.textContent = (index + 1) + ' · ' + asset.name;
    dialog.querySelector('.cloud-files').append(link);
  }
  function drawReferences() {
    const third = extraAssets.find(a => a.category === extra.value);
    dialog.querySelector('.cloud-files').replaceChildren();
    [...references,third].forEach(addLink);
    prompt.value = '让图二的角色穿上图一的服装，保留图二的面部特征和图一服装的剪裁、色彩与材质，生成一张从头到脚的单人定装照。' + (third ? '图三用作' + names[third.category] + '参考。' : '') + (brief ? '\n' + brief : '');
  }
  extra.onchange = drawReferences;
  drawReferences();
  dialog.querySelector('#copy-cloud-prompt').onclick = async () => {
    try { await navigator.clipboard.writeText(prompt.value); status.textContent = '已复制试装指令。'; }
    catch { prompt.select(); status.textContent = '已选中指令，可使用系统复制操作。'; }
  };
  if (references.some(asset => !asset)) status.textContent = '请先回工作台选齐角色与服装，再使用这条双图试装指令。';
  file.onchange = async () => {
    if (!file.files.length) return;
    file.disabled = true;
    try {
      const {blob} = await inspectImage(file.files[0]);
      if (!dialog.open) return;
      await onResult(blob);
      dialog.close();
    } catch (err) { status.textContent = err.message; file.value = ''; file.disabled = false; }
  };
}

export function openAiDialog(options) {
  const saved=settings(),mode=currentMode(saved);
  if (mode === 'local') return localFitting(options);
  if (['api','gemini','chatgpt'].includes(mode) || (mode==='cloud' && options.snapshot?.mirror)) {
    const provider=mode==='api'?saved.profiles?.[saved.activeProfile]:null;
    if(mode==='api'&&!provider)return openModelSettings(()=>openAiDialog(options),true);
    return reviewFitting(mode,provider,{...options,dialog:modelDialog});
  }
  if (mode === 'cloud') return cloudFitting(options);
  openModelSettings(next => { if (next !== 'preview') openAiDialog(options); }, true);
}

function localFitting({ assets, brief = '', onResult }) {
  if (document.querySelector('.comfy-dialog[open]')) return;
  const saved = settings();
  const dialog = document.createElement('dialog');
  dialog.className = 'comfy-dialog';
  dialog.setAttribute('aria-labelledby', 'comfy-title');
  dialog.innerHTML = `<style>${styles}</style>
    <div class="comfy-head"><h2 id="comfy-title">AI 试装</h2><button class="comfy-close" type="button" aria-label="关闭">×</button></div>
    <p>使用本机 ComfyUI 生成试装图。</p>
    <form><fieldset>
      <label for="comfy-address">本机服务地址</label><input id="comfy-address" type="url" required autocomplete="off" spellcheck="false">
      <label>试装工作流</label><button type="button" class="comfy-preset">使用内置试装工作流</button>
      <label for="comfy-file">或导入自定义 API 工作流</label><input id="comfy-file" type="file" accept=".json,application/json">
      <p class="comfy-file-info"></p>
      <div class="comfy-preset-inputs" hidden><label for="comfy-extra">第三张参考图（可选）</label><select id="comfy-extra"></select>
        <details class="comfy-brief"><summary>角色与造型指示</summary><p></p></details>
        <p class="comfy-included"></p><p class="comfy-skipped"></p>
        <details><summary>本机所需模型文件</summary><p>扩散模型 · qwen_image_edit_2509_fp8_e4m3fn.safetensors<br>文本编码器 · qwen_2.5_vl_7b_fp8_scaled.safetensors<br>VAE · qwen_image_vae.safetensors</p></details></div>
      <div class="comfy-bindings" hidden><label for="comfy-output">结果输出</label><select id="comfy-output"></select>
        <p>将素材对应到工作流的图片输入节点。</p><div class="comfy-inputs"></div></div>
    </fieldset>
    <p>点击生成会将已映射的素材发送到上方本机服务。请使用已验证的本地推理工作流。</p>
    <p class="comfy-status" role="status" aria-live="polite"></p>
    <div class="comfy-actions"><button type="button" class="comfy-cancel">关闭</button><a class="comfy-download" hidden>下载结果</a><button type="submit" class="comfy-go">发送并生成</button></div>
    </form>`;
  const get = selector => dialog.querySelector(selector);
  const fileInput = get('#comfy-file');
  const address = get('#comfy-address');
  const output = get('#comfy-output');
  const bindArea = get('.comfy-inputs');
  const info = get('.comfy-file-info');
  const extra = get('#comfy-extra');
  const go = get('.comfy-go');
  const cancel = get('.comfy-cancel');
  const status = get('.comfy-status');
  get('.comfy-brief').hidden = !brief;
  get('.comfy-brief p').textContent = brief;
  const download = get('.comfy-download');
  const assetsHere = assets.filter(a => a && Object.hasOwn(names, a.category) && a.src);
  let assignment = { ...saved.assignment };
  let controller;
  let resultUrl;
  let saving = false;
  let reading = false;
  let loadVersion = 0;
  try { address.value = localOrigin(saved.address); } catch { address.value = 'http://127.0.0.1:8188'; }

  function notice(message, error = false) {
    status.textContent = message;
    status.dataset.error = String(error);
  }

  function configuration() {
    if (!sessionWorkflow) throw new Error('请选择内置试装预设或导入 API 工作流。');
    if (sessionWorkflow.preset) return fittingPreset(sessionWorkflow.graph, assetsHere, extra.value, brief);
    return { graph: sessionWorkflow.graph, assignment, outputId: output.value };
  }

  function updateReady() {
    let reason = '';
    try {
      localOrigin(address.value);
      const config = configuration();
      selectedInputs(outputBranch(config.graph, config.outputId), assetsHere, config.assignment);
    } catch (error) { reason = error.message; }
    go.disabled = Boolean(reason || controller || reading || resultUrl);
    if (!controller && !resultUrl) notice(reason);
  }

  function drawInputs() {
    const branch = outputBranch(sessionWorkflow.graph, output.value);
    const loads = Object.entries(branch).filter(([, node]) => node.class_type === 'LoadImage');
    bindArea.replaceChildren();
    for (const asset of assetsHere) {
      const row = document.createElement('div');
      row.className = 'comfy-map';
      const label = document.createElement('label');
      label.textContent = `${names[asset.category]} · ${asset.name}`;
      const select = document.createElement('select');
      label.htmlFor = select.id = `comfy-map-${asset.category}`;
      select.append(option('', '跳过此项'));
      loads.forEach(([id, node]) => select.append(option(id, `#${id} · ${node._meta?.title || 'LoadImage'}`)));
      select.value = loads.some(([id]) => assignment[asset.category] === id) ? assignment[asset.category] : '';
      assignment[asset.category] = select.value;
      select.onchange = () => { assignment[asset.category] = select.value; updateReady(); };
      row.append(label, select);
      bindArea.append(row);
    }
    updateReady();
  }

  function showWorkflow() {
    get('.comfy-bindings').hidden = !sessionWorkflow || Boolean(sessionWorkflow.preset);
    get('.comfy-preset-inputs').hidden = !sessionWorkflow?.preset;
    if (!sessionWorkflow) {
      info.textContent = '在 ComfyUI 中将已跑通的工作流导出为 API 格式。';
      updateReady();
      return;
    }
    if (sessionWorkflow.preset) {
      info.textContent = 'Qwen Image Edit 2509 · 角色与服装，可再添加一张妆容、场景或道具。需本机已安装下列模型。';
      extra.replaceChildren(option('', '仅使用角色与服装'));
      for (const asset of assetsHere.filter(a => Object.hasOwn(extraPrompts, a.category))) {
        extra.append(option(asset.category, `${names[asset.category]} · ${asset.name}`));
      }
      if ([...extra.options].some(item => item.value === saved.extra)) extra.value = saved.extra;
      showPresetInputs();
      return;
    }
    info.textContent = `已载入 ${sessionWorkflow.name}`;
    output.replaceChildren();
    Object.entries(sessionWorkflow.graph).filter(([, node]) => node.class_type === 'SaveImage')
      .forEach(([id, node]) => output.append(option(id, `#${id} · ${node._meta?.title || 'SaveImage'}`)));
    if ([...output.options].some(item => item.value === saved.outputId)) output.value = saved.outputId;
    drawInputs();
  }

  function showPresetInputs() {
    const sent = new Set(['outfit', 'face', extra.value]);
    const display = a => `${names[a.category]} · ${a.name}`;
    const used = assetsHere.filter(a => sent.has(a.category)).map(display);
    const skipped = assetsHere.filter(a => !sent.has(a.category)).map(display);
    get('.comfy-included').textContent = '本次输入：' + (used.join('，') || '暂无');
    get('.comfy-skipped').textContent = '本次跳过：' + (skipped.join('，') || '无');
    updateReady();
  }

  address.oninput = updateReady;
  output.onchange = drawInputs;
  extra.onchange = showPresetInputs;
  get('.comfy-preset').onclick = async () => {
    const version = ++loadVersion;
    reading = true;
    sessionWorkflow = undefined;
    fileInput.value = '';
    showWorkflow();
    try {
      const graph = await loadPreset();
      if (version !== loadVersion || !dialog.open) return;
      sessionWorkflow = { name: 'Qwen Image Edit 2509', graph, preset: true };
      reading = false;
      showWorkflow();
    } catch {
      if (version !== loadVersion || !dialog.open) return;
      reading = false;
      notice('无法读取内置工作流文件，请检查本地工作台是否完整。', true);
    }
  };
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    if (!file) return;
    const version = ++loadVersion;
    reading = true;
    sessionWorkflow = undefined;
    showWorkflow();
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('请选择 5 MB 以内的工作流 JSON 文件。');
      const graph = readWorkflow(await file.text());
      if (version !== loadVersion || !dialog.open) return;
      sessionWorkflow = { name: file.name, graph };
      reading = false;
      showWorkflow();
    } catch (error) {
      if (version !== loadVersion || !dialog.open) return;
      reading = false;
      notice(error.message, true);
    }
  };

  function dismiss() {
    if (saving) return;
    if (controller) controller.abort();
    else dialog.close();
  }
  get('.comfy-close').onclick = dismiss;
  cancel.onclick = dismiss;
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  dialog.addEventListener('close', () => {
    controller?.abort();
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    dialog.remove();
  }, { once: true });

  get('form').onsubmit = async event => {
    event.preventDefault();
    if (go.disabled || controller || !sessionWorkflow) return;
    controller = new AbortController();
    go.disabled = true;
    get('fieldset').disabled = true;
    cancel.textContent = '停止等待';
    try {
      const origin = localOrigin(address.value);
      const config = configuration();
      const prefs = sessionWorkflow.preset ? { ...saved, extra: extra.value } : { ...saved, assignment, outputId: output.value };
      try { saveSettings({ ...prefs, address:origin, mode:'local', workflow:sessionWorkflow.preset ? 'preset' : 'custom' }); } catch { /* Session use remains available. */ }
      const blob = await renderFitting({ address: origin, workflow: config.graph, outputId: config.outputId,
        assets: assetsHere, assignment: config.assignment, signal: controller.signal, onProgress: text => notice(text) });
      saving = true;
      try {
        await onResult(blob);
        dialog.close();
      } catch {
        resultUrl = URL.createObjectURL(blob);
        download.href = resultUrl;
        download.download = `fitting-result.${blob.type.split('/')[1]}`;
        download.hidden = false;
        notice('生成已完成，工作台保存失败。可以下载本次结果。', true);
      }
    } catch (error) {
      notice(error.message || '试装失败，请查看本机任务记录。', true);
    } finally {
      saving = false;
      controller = undefined;
      if (dialog.open) {
        go.disabled = Boolean(resultUrl);
        get('fieldset').disabled = Boolean(resultUrl);
        cancel.textContent = '关闭';
      }
    }
  };
  if (sessionWorkflow && Boolean(sessionWorkflow.preset) !== (saved.workflow !== 'custom')) sessionWorkflow = undefined;
  showWorkflow();
  document.body.append(dialog);
  dialog.showModal();
  if (!sessionWorkflow && saved.workflow !== 'custom') get('.comfy-preset').click();
}
