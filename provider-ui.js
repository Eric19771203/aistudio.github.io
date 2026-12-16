const templates = {
  apimart: {
    name: 'APIMart GPT Image 2',
    protocol: 'apimart',
    base: 'https://api.apimart.ai/v1',
    model: 'gpt-image-2',
    limit: 15
  },
  openai: {
    name: 'OpenAI Images',
    protocol: 'openai',
    base: 'https://api.openai.com/v1',
    model: 'chatgpt-image-latest',
    limit: 16
  },
  gemini: {
    name: 'Gemini API',
    protocol: 'gemini',
    base: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-3.1-flash-image',
    limit: 8
  }
};
export async function providerRequest(action, data) {
  let session = sessionStorage.getItem('forme.provider.session');
  if (!session) {
    session = crypto.randomUUID();
    sessionStorage.setItem('forme.provider.session', session);
  }
  const response = await fetch('/api/providers/' + action, {
    method: 'POST',
    mode: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Studio-Session': session },
    body: JSON.stringify(data)
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error('本地 API 服务未就绪，请用 Start Studio.cmd 启动最新工作台。');
  }
  if (data.protocol === 'apimart' && data.base === templates.apimart.base &&
      payload.error === '请填写有效的 HTTPS 接口根地址及协议。')
    throw new Error('当前运行的试衣台服务尚未支持 APIMart。请等进行中的任务结束，退出旧服务，再运行 Start Studio.cmd，重新输入密钥并检测。');
  if (!response.ok || payload.error) throw new Error(payload.error || '服务请求失败。');
  return payload;
}
export function providerFields(root, saved) {
  root.innerHTML =
    '<label>我的提供商<select name="profile"></select></label><label>快速填入<select name="preset"><option value="">选择模板</option><option value="gemini">Gemini 官方</option><option value="openai">OpenAI 官方</option></select></label><label>显示名称<input name="name" maxlength="70"></label><label>接口协议<select name="protocol"><option value="openai">OpenAI Images Edits</option><option value="gemini">Gemini 原生多图</option></select></label><label>服务地址<input name="base" type="url"></label><label>会话 API 密钥<input name="key" type="password" autocomplete="off" placeholder="首次使用或服务重启后输入"></label><label>模型 ID<input name="model" list="provider-model-ids"><datalist id="provider-model-ids"></datalist></label><label>此模型的参考图上限<input name="limit" type="number" min="1" max="16"></label><button type="button" class="discover">检测并读取模型</button><p>检测仅查询模型清单。也可以手动填写模型 ID。密钥仅由本机服务临时保管。</p><p role="status"></p>';
  const f = (name) => root.querySelector('[name="' + name + '"]');
  f('preset').add(new Option(templates.apimart.name, 'apimart'));
  f('protocol').add(new Option('APIMart 异步图像生成', 'apimart'));
  const profiles = structuredClone(saved.profiles || {});
  const profileSelect = f('profile'),
    status = root.querySelector('[role=status]');
  const newId = crypto.randomUUID();
  for (const [id, p] of Object.entries(profiles)) profileSelect.add(new Option(p.name, id));
  profileSelect.add(new Option('＋ 新增提供商', newId));
  profileSelect.value = profiles[saved.activeProfile] ? saved.activeProfile : newId;
  function fill(p) {
    for (const k of ['name', 'base', 'protocol', 'model', 'limit']) f(k).value = p[k];
    f('key').value = '';
    root.querySelector('datalist').replaceChildren();
    status.textContent = '';
  }
  function read(requireModel = true) {
    const p = { profile: profileSelect.value };
    for (const k of ['name', 'base', 'protocol', 'model']) p[k] = f(k).value.trim();
    p.base = p.base.replace(/\/+$/, '');
    p.limit = Number(f('limit').value);
    if (p.base===templates.apimart.base && p.protocol==='openai')
      throw new Error('此地址的 GPT 换装请在「快速填入」选择 APIMart GPT Image 2，并重新输入密钥。');
    if (p.protocol==='apimart' && (p.base!==templates.apimart.base || p.limit>15 ||
        (requireModel && !['gpt-image-2','gpt-image-2-ext'].includes(p.model))))
      throw new Error('请使用 APIMart GPT Image 2 模板中的服务地址、模型 ID 和最多 15 张参考图。');
    let u;
    try {
      u = new URL(p.base);
    } catch {}
    if (
      !u ||
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !p.name ||
      (requireModel && !p.model) ||
      !Number.isInteger(p.limit) ||
      p.limit < 1 ||
      p.limit > 16
    )
      throw new Error('请填写名称、HTTPS 服务地址、模型 ID 和 1–16 张参考图上限。');
    return p;
  }
  function refresh() {
    fill(profiles[profileSelect.value] || templates.gemini);
    f('preset').value = '';
  }
  profileSelect.onchange = refresh;
  f('preset').onchange = () => {
    if (templates[f('preset').value]) fill(templates[f('preset').value]);
  };
  for (const k of ['base', 'protocol'])
    f(k).addEventListener('input', () => {
      f('key').value = '';
      root.querySelector('datalist').replaceChildren();
    });
  async function key(p) {
    if (f('key').value) await providerRequest('key', { ...p, key: f('key').value });
  }
  root.querySelector('.discover').onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      const p = read(false);
      await key(p);
      const { models } = await providerRequest('models', p);
      if (profileSelect.value !== p.profile || f('base').value.trim().replace(/\/+$/, '') !== p.base ||
          f('protocol').value !== p.protocol) return;
      root.querySelector('datalist').replaceChildren(...models.map((m) => new Option(m, m)));
      status.textContent = p.protocol==='apimart' && !models.length
        ? '已连接 APIMart，此密钥的模型列表中没有 GPT Image 2，请检查密钥分组和模型权限。'
        : '发现 ' + models.length + ' 个模型。请选择支持图像编辑的模型。';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      b.disabled = false;
    }
  };
  refresh();
  return async () => {
    const p = read();
    await key(p);
    profiles[p.profile] = p;
    return { profiles, activeProfile: p.profile };
  };
}
export async function encodeReference(asset) {
  const response = await fetch(asset.src);
  if (!response.ok) throw new Error('读取参考图失败。');
  const blob = await response.blob();
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('读取参考图失败。'));
    reader.readAsDataURL(blob);
  });
  return { mime: blob.type, data: url.split(',')[1] };
}
