const categories = {
  face: "角色脸", outfit: "服装", makeup: "妆容", scene: "场景", prop: "道具", pose: "姿势",
};
const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const imageUrls = new Map();
const removed = new Set();
const trashKey = (group,id) => 'trash:'+group+':'+id;
export const isRemoved = (group,id) => removed.has(trashKey(group,id));
export async function setRemoved(group,item,value) {
  if (value && !window.confirm('将「'+item.name+'」移入回收站？已保存的造型和当前搭配仍可使用。')) return false;
  const key=trashKey(group,item.id);
  await writeSetting(key,{key,removed:value});
  if (value) removed.add(key); else removed.delete(key);
  return true;
}
let database;

function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open("forme-fitting-library", 1);
      request.onupgradeneeded = () => {
        for (const name of ["assets", "looks", "renders", "settings"]) {
          request.result.createObjectStore(name, { keyPath: "id" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); database = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => { database = undefined; throw error; });
  }
  return database;
}

async function readStore(name, id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const store = db.transaction(name).objectStore(name);
    const request = id === undefined ? store.getAll() : store.get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function writeStore(name, entries) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(name, "readwrite");
    const store = transaction.objectStore(name);
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error?.name === "QuotaExceededError"
      ? new Error("本地存储空间不足，请释放浏览器空间后重试。") : transaction.error);
    try {
      for (const entry of entries) store.put(entry);
    } catch (error) {
      transaction.abort();
      reject(error);
    }
  });
}

async function deleteStore(name, id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(name, "readwrite");
    transaction.objectStore(name).delete(id);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

export const isDemoRecord = item => item?.demo === true || String(item?.id || "").startsWith("demo-");

// URLs live only for this document. Persistent records keep Blobs and stable IDs.
function urlFor(id, blob) {
  if (!blob) return "";
  if (!imageUrls.has(id)) imageUrls.set(id, URL.createObjectURL(blob));
  return imageUrls.get(id);
}

function runtimeAsset({ blob, ...asset }) {
  return { ...asset, src: urlFor(asset.id, blob), source: "local", local: true };
}

const reviewStatuses = new Set(["pending", "rework", "approved"]);
const reviewParts = ["face", "outfit", "prop", "overall"];

/** Old saved looks have no review fields; treat them as 待审 without rewriting storage. */
export function normalizeLookReview(look) {
  const checks = {};
  for (const part of reviewParts) {
    const value = look?.reviewChecks?.[part];
    checks[part] = value === "match" || value === "deviate" ? value : null;
  }
  return {
    reviewStatus: reviewStatuses.has(look?.reviewStatus) ? look.reviewStatus : "pending",
    reviewChecks: checks,
    reviewNote: typeof look?.reviewNote === "string" ? look.reviewNote.slice(0, 800) : "",
    demo: look?.demo === true,
  };
}

function runtimeLook({ thumbnailBlob, ...look }) {
  const characterId = look.characterId || look.state?.slots?.face || null;
  return { ...look, ...normalizeLookReview(look), characterId, thumbnail: urlFor(look.id, thumbnailBlob) };
}

export async function loadLibrary() {
  const [assets, looks, draft, trash] = await Promise.all([
    readStore("assets"), readStore("looks"), readStore("settings", "draft"),listSettings('trash:'),
  ]);
  removed.clear();
  for (const row of trash) if (row.removed) removed.add(row.key);
  const newestFirst = (a, b) => b.createdAt - a.createdAt;
  return {
    assets: assets.sort(newestFirst).map(runtimeAsset),
    looks: looks.sort(newestFirst).map(runtimeLook),
    draft: draft?.state ?? null,
  };
}

export async function inspectImage(file) {
  const allowedFormat = "请使用 JPG、PNG 或 WebP 图片。";
  if (!(file instanceof Blob) || !file.size || file.size > 20 * 1024 * 1024) {
    throw new Error("每张图片须为非空文件，且不能超过 20 MB。");
  }
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const hasBytes = (values, offset = 0) => values.every((byte, index) => header[offset + index] === byte);
  let mime;
  if (hasBytes([0xff, 0xd8, 0xff])) mime = "image/jpeg";
  if (hasBytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) mime = "image/png";
  if (hasBytes([0x52, 0x49, 0x46, 0x46]) && hasBytes([0x57, 0x45, 0x42, 0x50], 8)) mime = "image/webp";
  if (!mime || (file.type && mime !== file.type)) throw new Error(allowedFormat);
  const blob = file.slice(0, file.size, mime);
  const image = new Image();
  const url = URL.createObjectURL(blob);
  try {
    image.src = url;
    await image.decode();
    return { blob, width: image.naturalWidth, height: image.naturalHeight };
  } catch {
    throw new Error("无法读取图片内容，请检查文件是否损坏。");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Validate the entire selection before committing a single import transaction. */
export async function importAssets(files, category) {
  if (!Object.hasOwn(categories, category)) throw new Error("请选择有效的素材分类。");
  const entries = [];
  for (const file of Array.from(files)) {
    let inspected;
    try {
      inspected = await inspectImage(file);
    } catch (error) {
      throw new Error(`${file?.name || "图片"}：${error.message}`);
    }
    entries.push({
      id: `local-${crypto.randomUUID()}`,
      name: (file.name || "").replace(/\.[^.]+$/, "").trim() || "未命名素材",
      category, createdAt: Date.now(), ...inspected,
    });
  }
  if (entries.length) await writeStore("assets", entries);
  return entries.map(runtimeAsset);
}

function forgetUrl(id) {
  if (!imageUrls.has(id)) return;
  URL.revokeObjectURL(imageUrls.get(id));
  imageUrls.delete(id);
}

export function writeSetting(id, value) { return writeStore("settings", [{ id, value }]); }
export async function readSetting(id) { return (await readStore("settings", id))?.value; }
export async function listSettings(prefix) {
  const db=await openDatabase();
  const request=db.transaction('settings').objectStore('settings').getAll(IDBKeyRange.bound(prefix,prefix+'\uffff'));
  return new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result.map(row=>row.value));
    request.onerror=()=>reject(request.error);
  });
}

export function saveDraft(state) {
  return writeStore("settings", [{ id: "draft", state: structuredClone(state) }]);
}

export async function saveLook(name, state, thumbnailBlob = null, extra = {}) {
  if (!name?.trim()) throw new Error("请填写造型名称。");
  const look = {
    id: extra.id || `look-${crypto.randomUUID()}`, name: name.trim(), state: structuredClone(state),
    thumbnailBlob, createdAt: extra.createdAt || Date.now(),
    characterId: extra.characterId || state?.slots?.face || `char-${crypto.randomUUID()}`,
    ...normalizeLookReview(extra),
  };
  forgetUrl(look.id);
  await writeStore("looks", [look]);
  return runtimeLook(look);
}

export async function updateLookReview(id, patch) {
  const look = await readStore("looks", id);
  if (!look) throw new Error("找不到这套造型。");
  const next = { ...look, ...normalizeLookReview({ ...look, ...patch }) };
  if (patch.characterId) next.characterId = patch.characterId;
  await writeStore("looks", [next]);
  return runtimeLook(next);
}

export function deleteLook(id) { return deleteStore("looks", id); }
export function deleteRender(id) { return deleteStore("renders", id); }
export function deleteSetting(id) { return deleteStore("settings", id); }

export async function readLookRecord(id) {
  return readStore("looks", id);
}

export async function listLookRecords() {
  return readStore("looks");
}

/** Write looks, fitting jobs and sheet pointers in one IndexedDB transaction. */
export async function commitReviewWrites({ lookRecords = [], settingRecords = [], deleteSettingIds = [] } = {}) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["looks", "settings"], "readwrite");
    const looks = transaction.objectStore("looks");
    const settings = transaction.objectStore("settings");
    try {
      for (const record of lookRecords) looks.put(record);
      for (const record of settingRecords) settings.put(record);
      for (const id of deleteSettingIds) settings.delete(id);
    } catch (error) {
      transaction.abort();
      reject(error);
      return;
    }
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function saveRender(blob, id = `render-${crypto.randomUUID()}`) {
  if (!(blob instanceof Blob) || !blob.size || !blob.type.startsWith("image/")) {
    throw new Error("生成结果缺少有效的图片。");
  }
  forgetUrl(id);
  await writeStore("renders", [{ id, blob }]);
  return { id, src: urlFor(id, blob) };
}

export async function loadRender(id) {
  if (!id) return null;
  const render = await readStore("renders", id);
  return render ? { id, src: urlFor(id, render.blob) } : null;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

const icons = {
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  next: '<path d="M5 12h13m-5-5 5 5-5 5"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m4 17 5-5 4 4 3-3 4 4"/>',
};
function icon(name) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  node.setAttribute("viewBox", "0 0 24 24");
  node.setAttribute("aria-hidden", "true");
  node.innerHTML = icons[name];
  return node;
}

export function openLibrary({ mode, assets, looks, onApplyAsset, onApplyLook, onImport, onPrepare, facePortrait, initialCategory='all', onLibraryChange, initialTab='list', mountReview }) {
  const isAssets = mode === "assets";
  const dialog = element("dialog", "lib-dialog");
  const view = element("section", "lib-shell");
  const header = element("header", "lib-heading");
  const titles = element("div");
  const title = element("h2", "", isAssets ? "素材库" : "造型册");
  title.id = "lib-dialog-title";
  dialog.setAttribute("aria-labelledby", title.id);
  titles.append(element("p", "lib-kicker", isAssets ? "ASSET LIBRARY" : "LOOKBOOK"), title);
  const close = element("button", "lib-icon-button");
  close.type = "button";
  close.setAttribute("aria-label", "关闭");
  close.append(icon("close"));
  close.onclick = () => dialog.close();
  header.append(titles, close);
  const lookTabs = element("div", "lib-filters lib-look-tabs");
  lookTabs.setAttribute("role", "tablist");
  lookTabs.setAttribute("aria-label", "造型册分页");
  const listTab = element("button", "lib-filter", "造型列表");
  const reviewTab = element("button", "lib-filter", "定装审看");
  listTab.type = reviewTab.type = "button";
  listTab.setAttribute("role", "tab");
  reviewTab.setAttribute("role", "tab");
  lookTabs.append(listTab, reviewTab);
  const reviewHost = element("div", "review-host");
  reviewHost.hidden = true;
  const controls = element("div", "lib-controls");
  const filters = element("div", "lib-filters");
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", "素材分类");
  const source = element("select", "lib-select");
  source.setAttribute("aria-label", "素材来源");
  source.add(new Option("全部来源", "all"));
  source.add(new Option("我导入的", "local"));
  const importButton = element("button", "lib-primary", "导入素材");
  importButton.type = "button";
  importButton.prepend(icon("plus"));
  const importArea = element("div", "lib-import");
  importArea.hidden = true;
  const uploadCategory = element("select", "lib-select");
  uploadCategory.id = "lib-import-category";
  for (const [id, label] of Object.entries(categories)) uploadCategory.add(new Option(label, id));
  if (initialCategory!=='all') uploadCategory.value=initialCategory;
  const categoryLabel = element("label", "", "导入到");
  categoryLabel.htmlFor = uploadCategory.id;
  const fileInput = element("input");
  fileInput.type = "file";
  fileInput.multiple = true;
  fileInput.accept = imageTypes.join(",");
  fileInput.hidden = true;
  const choose = element("button", "lib-secondary", "选择图片");
  choose.type = "button";
  choose.onclick = () => fileInput.click();
  importArea.append(categoryLabel, uploadCategory, choose, fileInput, element("span", "lib-hint", "JPG、PNG、WebP · 每张最多 20 MB"));
  const status = element("p", "lib-status");
  status.setAttribute("role", "status");
  const grid = element("div", "lib-grid");
  const actions = element("div", "lib-actions");
  let records = [...(isAssets ? assets : looks)];
  const syncLooks = () => { if (!isAssets) records = [...looks]; };
  let selectedCategory = initialCategory;
  let trashMode=false;
  const trash=element('button','lib-secondary','回收站');
  trash.onclick=()=>{
    if (busy) return;
    trashMode=!trashMode;
    trash.textContent=trashMode?'返回列表':'回收站';
    setStatus(''); render();
  };
  header.insertBefore(trash,close);
  let busy = false;
  function setStatus(message, error = false) {
    status.textContent = message;
    status.classList.toggle("lib-error", error);
  }
  function render() {
    const visible = records.filter(item=>isRemoved(mode,item.id)===trashMode).filter(item=>isAssets || !isDemoRecord(item)).filter(item=>!isAssets || (
      (selectedCategory === "all" || item.category === selectedCategory)
      && (source.value !== "local" || item.local || item.source === "local")
    ));
    grid.replaceChildren();
    if (!visible.length) {
      const empty = element("div", "lib-empty");
      if (trashMode) empty.append(element('p','','当前分类的回收站为空。'));
      else empty.append(icon("image"), element("h3", "", isAssets ? "此处还没有素材" : "造型册还是空的"),
        element("p", "", isAssets ? "可以切换分类，或导入自己的参考图。" : "在试衣台搭配后，点击「保存造型」即可在这里回看。"));
      grid.append(empty);
    }
    for (const item of visible) {
      const card = element("button", "lib-card");
      card.type = "button";
      card.disabled=trashMode;
      card.title = `${isAssets ? "应用素材" : "打开造型"} · ${item.name}`;
      const photo = element("div", "lib-photo");
      const portrait = isAssets && item.category === "face" && facePortrait?.(item.id);
      const src = portrait || item.thumbnail || item.thumb || (isAssets ? item.src : "");
      if (src) {
        const image = element("img");
        image.alt = "";
        image.loading = "lazy";
        image.src = src;
        photo.append(image);
      } else photo.append(icon("image"));
      const caption = element("div", "lib-caption");
      const information = element("div");
      const meta = isAssets ? categories[item.category] + (item.sample ? " · 图库试用" : "") : new Date(item.createdAt).toLocaleDateString("zh-CN");
      information.append(element("span", "lib-meta", meta), element("strong", "", item.name));
      caption.append(information, icon("next"));
      card.append(photo, caption);
      card.onclick = async () => {
        if (busy) return;
        busy = true;
        try {
          await (isAssets ? onApplyAsset(item) : onApplyLook(item));
          dialog.close();
        } catch (error) { setStatus(error?.message || "应用失败，请重试。", true); }
        finally { busy = false; }
      };
      const entry = element("div", "lib-wearable");
      entry.append(card);
      if (!trashMode && isAssets && onPrepare && ["face", "outfit", "prop"].includes(item.category)) {
        const action = item.category === "face" ? (portrait ? "重新匹配面孔" : "匹配角色面孔") : "制成试穿件";
        const prepare = element("button", "lib-prepare", action);
        prepare.type = "button";
        prepare.setAttribute("aria-label", item.name + " · " + action);
        prepare.onclick = async () => {
          if (busy) return;
          busy = true;
          try { await onPrepare(item); dialog.close(); }
          catch (error) { setStatus(error.message || "无法打开素材标准化。", true); }
          finally { busy = false; }
        };
        entry.append(prepare);
      }
      const action=trashMode?'恢复':'删除';
      const remove=element('button','lib-prepare',action);
      remove.setAttribute('aria-label',action+' · '+item.name);
      remove.onclick=async()=>{
        if (busy) return;
        busy=true;
        try {
          if(await setRemoved(mode,item,!trashMode)) {
            onLibraryChange?.(); render();
            setStatus('「'+item.name+'」'+(trashMode?'已恢复。':'已移入回收站。'));
          }
        } catch(error) {setStatus(error.message,true);}
        finally {busy=false;}
      };
      entry.append(remove); grid.append(entry);
    }
  }
  if (isAssets) {
    for (const [id, label] of Object.entries({ all: "全部", ...categories })) {
      const chip = element("button", "lib-filter", label);
      chip.type = "button";
      chip.setAttribute("aria-pressed", String(id === selectedCategory));
      chip.onclick = () => {
        selectedCategory = id;
        if (id !== "all") uploadCategory.value = id;
        for (const sibling of filters.children) sibling.setAttribute("aria-pressed", String(sibling === chip));
        setStatus("");
        render();
      };
      filters.append(chip);
    }
    source.onchange = () => { setStatus(""); render(); };
    importButton.setAttribute("aria-expanded", "false");
    importButton.onclick = () => {
      importArea.hidden = !importArea.hidden;
      importButton.setAttribute("aria-expanded", String(!importArea.hidden));
      if (!importArea.hidden) uploadCategory.focus();
    };
    fileInput.onchange = async () => {
      if (!fileInput.files.length || busy) return;
      const files = [...fileInput.files];
      const category = uploadCategory.value;
      fileInput.value = "";
      busy = true;
      choose.disabled = uploadCategory.disabled = true;
      setStatus("正在保存素材…");
      try {
        const added = await onImport(files, category);
        trashMode=false; trash.textContent='回收站';
        records = [...added, ...records];
        if (selectedCategory !== "all" && selectedCategory !== category) {
          selectedCategory = category;
          for (const button of filters.children) button.setAttribute("aria-pressed", String(button.textContent === categories[category]));
        }
        setStatus(`已导入 ${added.length} 项${categories[category]}素材。`);
        render();
      } catch (error) { setStatus(error?.message || "导入失败，请重试。", true); }
      finally { busy = false; choose.disabled = uploadCategory.disabled = false; }
    };
    actions.append(source, importButton);
    controls.append(filters, actions);
  }
  view.append(header);
  if (isAssets) view.append(controls, importArea);
  if (!isAssets && mountReview) view.append(lookTabs);
  view.append(status, grid);
  if (!isAssets && mountReview) view.append(reviewHost);
  dialog.append(view);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  document.body.append(dialog);
  function showLookTab(tab) {
    const reviewing = tab === "review";
    listTab.setAttribute("aria-pressed", String(!reviewing));
    reviewTab.setAttribute("aria-pressed", String(reviewing));
    listTab.setAttribute("aria-selected", String(!reviewing));
    reviewTab.setAttribute("aria-selected", String(reviewing));
    status.hidden = reviewing;
    grid.hidden = reviewing;
    trash.hidden = reviewing;
    reviewHost.hidden = !reviewing;
    dialog.classList.toggle("lib-dialog-review", reviewing);
    if (reviewing) mountReview(reviewHost, { dialog, showList: () => showLookTab("list"), refreshLooks: () => { syncLooks(); render(); } });
    else render();
  }
  if (!isAssets && mountReview) {
    listTab.onclick = () => showLookTab("list");
    reviewTab.onclick = () => showLookTab("review");
    showLookTab(initialTab === "review" ? "review" : "list");
  } else render();
  dialog.showModal();
  return dialog;
}
