import { categories } from './catalog.js';

const formats = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function localOrigin(address) {
  let url;
  try { url = new URL(address); } catch { /* Handled by the same validation below. */ }
  if (!url || url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('请输入本机 HTTP 服务地址，例如 http://127.0.0.1:8188。');
  }
  return url.origin;
}

/** Accept an API graph exported by ComfyUI, optionally inside its API request envelope. */
export function readWorkflow(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error('文件内容不是有效的 JSON。'); }
  const graph = data?.prompt ?? data;
  if (!isRecord(graph) || !Object.keys(graph).length || !Object.entries(graph).every(([id, node]) =>
    /^[\w.:-]+$/.test(id) && isRecord(node) && typeof node.class_type === 'string' && isRecord(node.inputs))) {
    throw new Error('请选择 ComfyUI 导出的 API 格式工作流 JSON。');
  }
  if (!Object.values(graph).some(n => n.class_type === 'LoadImage') ||
      !Object.values(graph).some(n => n.class_type === 'SaveImage')) {
    throw new Error('工作流需要包含 LoadImage 素材输入和 SaveImage 结果输出。');
  }
  return graph;
}

/** ComfyUI queues every output of a submitted graph. Keep only the chosen output's ancestors. */
export function outputBranch(graph, outputId) {
  if (!Object.hasOwn(graph, outputId) || graph[outputId].class_type !== 'SaveImage') {
    throw new Error('请选择一个 SaveImage 输出节点。');
  }
  const seen = new Set();
  const pending = [outputId];
  while (pending.length) {
    const id = pending.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const ref of Object.values(graph[id].inputs)) {
      if (Array.isArray(ref) && ref.length === 2 && Number.isInteger(ref[1]) && Object.hasOwn(graph, String(ref[0]))) {
        pending.push(String(ref[0]));
      }
    }
  }
  return Object.fromEntries([...seen].map(id => [id, structuredClone(graph[id])]));
}

export function selectedInputs(graph, assets, assignment) {
  const selected = [];
  const used = new Set();
  for (const asset of assets) {
    const nodeId = assignment[asset.category];
    if (!nodeId || !Object.hasOwn(categories, asset.category)) continue;
    if (!Object.hasOwn(graph, nodeId) || graph[nodeId].class_type !== 'LoadImage') {
      throw new Error('素材输入必须连接到所选输出的 LoadImage 节点。');
    }
    if (used.has(nodeId)) throw new Error('每个素材需要独立的输入节点。');
    used.add(nodeId);
    selected.push({ asset, nodeId });
  }
  if (!selected.length) throw new Error('请至少为一项素材选择输入节点。');
  return selected;
}

async function request(url, signal, options = {}) {
  const response = await fetch(url, {
    signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store', ...options,
  });
  if (!response.ok) {
    if (url.endsWith('/prompt') && response.status === 400) {
      throw new Error('ComfyUI 未通过工作流验证。请在本机检查节点连线、输入素材和模型。');
    }
    throw new Error(`请求失败（HTTP ${response.status}）。请检查素材和本机 ComfyUI 状态。`);
  }
  return response;
}

async function raster(response) {
  const blob = await response.blob();
  if (!blob.size || !Object.hasOwn(formats, blob.type)) {
    throw new Error('素材或输出需要是 PNG、JPEG 或 WebP 图片。');
  }
  return blob;
}

function pause(ms, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', cancel, { once: true });
  });
}

/** Queue exactly once per invocation and surface ComfyUI's selected terminal output. */
export async function renderFitting({ address, workflow, outputId, assets, assignment, signal,
  onProgress = () => {}, timeoutMs = 600000, pollMs = 1500 }) {
  const base = localOrigin(address);
  const prompt = outputBranch(workflow, outputId);
  const inputs = selectedInputs(prompt, assets, assignment);
  const deadline = AbortSignal.timeout(timeoutMs);
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let submitted = false;
  try {
    for (const { asset, nodeId } of inputs) {
      onProgress(`正在上传「${asset.name}」…`);
      const source = new URL(asset.src, location.href);
      if (source.origin !== location.origin || !['blob:', 'http:', 'https:'].includes(source.protocol)) {
        throw new Error('请从当前工作区选择已导入的本地图片。');
      }
      const blob = await raster(await request(source.href, active));
      const file = new FormData();
      file.set('image', blob, `${asset.category}-${crypto.randomUUID()}.${formats[blob.type]}`);
      file.set('type', 'input');
      file.set('subfolder', 'fitting-studio');
      const uploaded = await (await request(`${base}/upload/image`, active, { method: 'POST', body: file })).json();
      if (typeof uploaded.name !== 'string' || !uploaded.name) throw new Error('本机服务未返回素材文件名。');
      prompt[nodeId].inputs.image = [uploaded.subfolder, uploaded.name].filter(Boolean).join('/');
    }
    onProgress('素材已就绪，正在提交工作流…');
    submitted = true;
    const queued = await (await request(`${base}/prompt`, active, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, client_id: crypto.randomUUID() }),
    })).json();
    if (!queued.prompt_id) throw new Error('服务未返回任务编号。请先检查本机 ComfyUI 队列。');
    const jobId = String(queued.prompt_id);
    onProgress(`正在等待本机生成 · 任务 ${jobId.slice(0, 8)}`);
    for (;;) {
      const history = await (await request(`${base}/history/${encodeURIComponent(jobId)}`, active)).json();
      const job = history[jobId];
      if (job?.status?.status_str === 'error' || job?.status?.messages?.some(([type]) =>
        type === 'execution_error' || type === 'execution_interrupted')) {
        throw new Error('本机工作流执行失败或被中断。请在 ComfyUI 历史记录中检查节点。');
      }
      const image = job?.outputs?.[outputId]?.images?.[0];
      if (image?.filename) {
        const params = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || '', type: image.type || 'output' });
        onProgress('正在取回试装图…');
        return await raster(await request(`${base}/view?${params}`, active));
      }
      if (job?.status?.completed) throw new Error('本机任务已完成，所选节点没有输出图片。');
      await pause(pollMs, active);
    }
  } catch (error) {
    if (active.aborted) {
      const message = deadline.aborted ? '等待已超时。' : '已停止等待。';
      throw new Error(message + (submitted ? '已提交的任务可在本机 ComfyUI 中查看。' : '可以重新打开试装配置。'));
    }
    if (error instanceof TypeError) {
      const hint = submitted ? '请先检查本机队列，避免重复生成。' : '请检查服务地址和对本工作台来源的 CORS 授权。';
      throw new Error('无法连接本机服务或读取图片。' + hint);
    }
    throw error;
  }
}
