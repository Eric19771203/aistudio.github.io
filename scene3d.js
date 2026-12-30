import * as THREE from 'three';
import { OrbitControls } from './vendor/three/addons/controls/OrbitControls.js';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { icon, decorateIcons } from './icons.js';

const MODELS = {
  female: { url: './assets/3d/female-mannequin.glb', turnaround: './assets/3d/female-turnaround.png', label: '女白模', height: 1.72 },
  male: { url: './assets/3d/male-mannequin.glb', turnaround: './assets/3d/male-turnaround.png', label: '男白模', height: 1.80 },
};

const CAMERA_PRESETS = {
  front: { label: '正面', yaw: 0, pitch: 0.08, distance: 3.15, targetY: 0.92 },
  'three-quarter': { label: '45°', yaw: Math.PI / 4, pitch: 0.1, distance: 3.2, targetY: 0.92 },
  side: { label: '侧面', yaw: Math.PI / 2, pitch: 0.08, distance: 3.15, targetY: 0.92 },
  back: { label: '背面', yaw: Math.PI, pitch: 0.08, distance: 3.15, targetY: 0.92 },
  face: { label: '脸部特写', yaw: 0.12, pitch: 0.02, distance: 0.62, targetY: 1.56 },
  full: { label: '全身', yaw: 0.18, pitch: 0.06, distance: 3.85, targetY: 0.9 },
};

const LIGHT_PRESETS = {
  soft: '棚拍柔光',
  rim: '轮廓逆光',
  drama: '戏剧侧光',
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(className, label, action) {
  const node = el('button', className, label);
  node.type = 'button';
  if (action) node.onclick = action;
  return node;
}

function downloadBlob(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('无法截取当前画面。')), 'image/png');
  });
}

export function openScene3d({ onSaveCapture, notify } = {}) {
  const dialog = el('dialog', 'scene3d-dialog');
  dialog.setAttribute('aria-labelledby', 'scene3d-title');
  const shell = el('div', 'scene3d-shell');
  const header = el('header', 'scene3d-head');
  const titles = el('div');
  titles.append(el('p', 'scene3d-kicker', 'STUDIO PREVIEW'), Object.assign(el('h2', '', '3D 预览'), { id: 'scene3d-title' }));
  const close = button('scene3d-icon', '', () => dialog.close());
  close.setAttribute('aria-label', '关闭 3D 预览');
  close.append(icon('close'));
  header.append(titles, close);

  const toolbar = el('div', 'scene3d-toolbar');
  const genderGroup = el('div', 'scene3d-group');
  genderGroup.setAttribute('role', 'group');
  genderGroup.setAttribute('aria-label', '白模');
  const cameraGroup = el('div', 'scene3d-group');
  cameraGroup.setAttribute('role', 'group');
  cameraGroup.setAttribute('aria-label', '机位');
  const lightGroup = el('div', 'scene3d-group');
  lightGroup.setAttribute('role', 'group');
  lightGroup.setAttribute('aria-label', '灯光');
  const toggleGroup = el('div', 'scene3d-group');
  const turnaroundBtn = button('scene3d-chip', '四视图参考');
  const captureBtn = button('scene3d-chip scene3d-accent', '截取参考图');
  toolbar.append(genderGroup, cameraGroup, lightGroup, toggleGroup, turnaroundBtn, captureBtn);

  const stage = el('div', 'scene3d-stage');
  const viewport = el('div', 'scene3d-viewport');
  const canvas = document.createElement('canvas');
  canvas.className = 'scene3d-canvas';
  canvas.setAttribute('aria-label', '三维白模视口，拖动旋转，滚轮缩放，右键平移');
  const status = el('p', 'scene3d-status', '正在载入女白模…');
  status.setAttribute('role', 'status');
  const turnaround = el('aside', 'scene3d-turnaround');
  turnaround.hidden = true;
  const turnaroundHead = el('div', 'scene3d-turnaround-head');
  turnaroundHead.append(el('strong', '', '四视图参考'), button('scene3d-icon', '', () => { turnaround.hidden = true; turnaroundBtn.setAttribute('aria-pressed', 'false'); }));
  turnaroundHead.lastChild.setAttribute('aria-label', '关闭四视图参考');
  turnaroundHead.lastChild.append(icon('close'));
  const turnaroundImage = el('img');
  turnaroundImage.alt = 'Blender Cycles 四视图参考';
  turnaround.append(turnaroundHead, turnaroundImage);
  viewport.append(canvas, status);
  stage.append(viewport, turnaround);

  const hint = el('p', 'scene3d-hint', '拖动旋转 · 滚轮缩放 · 右键平移');
  shell.append(header, toolbar, stage, hint);
  dialog.append(shell);
  document.body.append(dialog);

  const state = {
    gender: 'female',
    camera: 'front',
    light: 'soft',
    autoRotate: false,
    grid: false,
    disposed: false,
    capturing: false,
  };

  let renderer, scene, camera, controls, loader, clock;
  let floor, grid, modelRoot, currentModel;
  let lights = {};
  let frame = 0;
  let resizeObserver;
  let tween = null;
  const cache = new Map();

  function setPressed(group, value) {
    for (const chip of group.querySelectorAll('button')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.value === value));
    }
  }

  function makeChip(group, value, label, onPick) {
    const chip = button('scene3d-chip', label, () => onPick(value));
    chip.dataset.value = value;
    chip.setAttribute('aria-pressed', 'false');
    group.append(chip);
    return chip;
  }

  makeChip(genderGroup, 'female', '女白模', value => switchGender(value));
  makeChip(genderGroup, 'male', '男白模', value => switchGender(value));
  for (const [id, preset] of Object.entries(CAMERA_PRESETS)) {
    makeChip(cameraGroup, id, preset.label, value => applyCamera(value, true));
  }
  for (const [id, label] of Object.entries(LIGHT_PRESETS)) {
    makeChip(lightGroup, id, label, value => applyLight(value));
  }
  const rotateChip = button('scene3d-chip', '自动旋转', () => {
    state.autoRotate = !state.autoRotate;
    rotateChip.setAttribute('aria-pressed', String(state.autoRotate));
    if (controls) controls.autoRotate = state.autoRotate;
  });
  rotateChip.setAttribute('aria-pressed', 'false');
  const gridChip = button('scene3d-chip', '地面网格', () => {
    state.grid = !state.grid;
    gridChip.setAttribute('aria-pressed', String(state.grid));
    if (grid) grid.visible = state.grid;
  });
  gridChip.setAttribute('aria-pressed', 'false');
  toggleGroup.append(rotateChip, gridChip);

  function resize() {
    if (!renderer || !camera) return;
    const width = Math.max(1, viewport.clientWidth);
    const height = Math.max(1, viewport.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function applyLight(name) {
    state.light = name;
    setPressed(lightGroup, name);
    if (!lights.key) return;
    const rigs = {
      soft: {
        key: { pos: [1.7, 2.5, 2.1], intensity: 2.4, color: 0xfff4e4 },
        fill: { pos: [-2.1, 1.7, 1.4], intensity: 1.05, color: 0xdde6ff },
        rim: { pos: [-0.4, 2.3, -2.4], intensity: 1.35, color: 0xf3ffe0 },
        hemi: 0.55,
      },
      rim: {
        key: { pos: [0.3, 1.8, 2.4], intensity: 0.55, color: 0xf2f4ea },
        fill: { pos: [-1.6, 1.2, 1.1], intensity: 0.28, color: 0xc9d4c0 },
        rim: { pos: [0.1, 2.6, -2.6], intensity: 3.4, color: 0xf7ffe8 },
        hemi: 0.22,
      },
      drama: {
        key: { pos: [2.8, 2.1, 0.4], intensity: 3.6, color: 0xffe2b8 },
        fill: { pos: [-2.4, 1.1, 1.6], intensity: 0.22, color: 0x8ea0b8 },
        rim: { pos: [-1.2, 2.4, -1.8], intensity: 0.7, color: 0xd6f77a },
        hemi: 0.16,
      },
    };
    const rig = rigs[name] || rigs.soft;
    for (const key of ['key', 'fill', 'rim']) {
      lights[key].position.set(...rig[key].pos);
      lights[key].intensity = rig[key].intensity;
      lights[key].color.setHex(rig[key].color);
    }
    lights.hemi.intensity = rig.hemi;
  }

  function cameraGoal(presetId) {
    const preset = CAMERA_PRESETS[presetId] || CAMERA_PRESETS.front;
    const height = MODELS[state.gender].height;
    const targetY = preset.targetY * (height / 1.72);
    const distance = preset.distance * (presetId === 'face' ? height / 1.72 : 1);
    const target = new THREE.Vector3(0, targetY, 0);
    const offset = new THREE.Vector3(
      Math.sin(preset.yaw) * Math.cos(preset.pitch),
      Math.sin(preset.pitch) + 0.08,
      Math.cos(preset.yaw) * Math.cos(preset.pitch),
    ).multiplyScalar(distance);
    return { position: target.clone().add(offset), target };
  }

  function applyCamera(presetId, animate) {
    state.camera = presetId;
    setPressed(cameraGroup, presetId);
    if (!camera || !controls) return;
    const goal = cameraGoal(presetId);
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      camera.position.copy(goal.position);
      controls.target.copy(goal.target);
      controls.update();
      tween = null;
      return;
    }
    tween = {
      fromPos: camera.position.clone(),
      fromTarget: controls.target.clone(),
      toPos: goal.position,
      toTarget: goal.target,
      start: performance.now(),
      duration: 520,
    };
  }

  function disposeObject(object) {
    object.traverse(child => {
      if (child.geometry) child.geometry.dispose();
      const materials = child.material ? (Array.isArray(child.material) ? child.material : [child.material]) : [];
      for (const material of materials) {
        for (const value of Object.values(material)) {
          if (value && value.isTexture) value.dispose();
        }
        material.dispose();
      }
    });
  }

  async function loadModel(gender) {
    if (cache.has(gender)) return cache.get(gender);
    const gltf = await loader.loadAsync(MODELS[gender].url);
    const root = gltf.scene;
    root.traverse(child => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        if (child.material) {
          const cloth = /shorts|tank|suit/i.test(child.name);
          child.material.side = cloth ? THREE.DoubleSide : THREE.FrontSide;
          if (child.material.map) child.material.map.colorSpace = THREE.SRGBColorSpace;
        }
      }
    });
    cache.set(gender, root);
    return root;
  }

  async function switchGender(gender) {
    if (!scene || state.disposed) return;
    state.gender = gender;
    setPressed(genderGroup, gender);
    status.hidden = false;
    status.textContent = '正在载入' + MODELS[gender].label + '…';
    try {
      const next = await loadModel(gender);
      if (state.disposed) return;
      if (currentModel) modelRoot.remove(currentModel);
      currentModel = next;
      modelRoot.add(currentModel);
      applyCamera(state.camera, false);
      turnaroundImage.src = MODELS[gender].turnaround;
      turnaroundImage.alt = MODELS[gender].label + ' · Blender Cycles 四视图参考';
      status.hidden = true;
    } catch (error) {
      status.hidden = false;
      status.textContent = error.message || '白模载入失败';
      notify?.(status.textContent);
    }
  }

  function setupScene() {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
    renderer.setClearColor(0x1a1d19, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1d19);
    camera = new THREE.PerspectiveCamera(32, 1, 0.05, 40);
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.35;
    controls.maxDistance = 8;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.autoRotateSpeed = 1.15;
    controls.target.set(0, 0.92, 0);

    lights.hemi = new THREE.HemisphereLight(0xf4f1e4, 0x1a1d19, 0.55);
    lights.key = new THREE.DirectionalLight(0xfff4e4, 2.4);
    lights.fill = new THREE.DirectionalLight(0xdde6ff, 1.05);
    lights.rim = new THREE.DirectionalLight(0xf3ffe0, 1.35);
    lights.key.castShadow = true;
    lights.key.shadow.mapSize.set(1024, 1024);
    lights.key.shadow.camera.near = 0.5;
    lights.key.shadow.camera.far = 12;
    scene.add(lights.hemi, lights.key, lights.fill, lights.rim);

    floor = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 64),
      new THREE.MeshStandardMaterial({ color: 0x1a1d19, roughness: 0.92, metalness: 0.02 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    grid = new THREE.GridHelper(6, 24, 0xd6f77a, 0x3a4036);
    grid.position.y = 0.002;
    grid.visible = false;
    scene.add(grid);

    modelRoot = new THREE.Group();
    scene.add(modelRoot);
    loader = new GLTFLoader();
    clock = new THREE.Clock();
    applyLight('soft');
    applyCamera('front', false);
    resize();
  }

  function tick() {
    if (state.disposed) return;
    frame = requestAnimationFrame(tick);
    const dt = clock.getDelta();
    if (tween) {
      const t = Math.min(1, (performance.now() - tween.start) / tween.duration);
      const ease = 1 - (1 - t) ** 3;
      camera.position.lerpVectors(tween.fromPos, tween.toPos, ease);
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, ease);
      if (t >= 1) tween = null;
    }
    controls.update();
    renderer.render(scene, camera);
  }

  async function capturePortrait() {
    if (!renderer || state.capturing) return null;
    state.capturing = true;
    const width = 1080;
    const height = 1440;
    const previous = {
      size: renderer.getSize(new THREE.Vector2()),
      pixelRatio: renderer.getPixelRatio(),
      aspect: camera.aspect,
    };
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      const blob = await canvasToBlob(canvas);
      return blob;
    } finally {
      renderer.setPixelRatio(previous.pixelRatio);
      renderer.setSize(previous.size.x, previous.size.y, false);
      camera.aspect = previous.aspect;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      state.capturing = false;
    }
  }

  function openCaptureDialog(blob) {
    const overlay = el('dialog', 'scene3d-capture');
    overlay.setAttribute('aria-labelledby', 'scene3d-capture-title');
    const box = el('div', 'scene3d-capture-box');
    const title = el('h3', '', '截取参考图');
    title.id = 'scene3d-capture-title';
    const preview = el('img');
    preview.alt = '当前 3D 角度参考图';
    preview.src = URL.createObjectURL(blob);
    const actions = el('div', 'scene3d-capture-actions');
    const download = button('scene3d-chip', '下载 PNG', () => {
      downloadBlob(blob, 'FORME-3D-' + state.gender + '-' + Date.now() + '.png');
      notify?.('已下载当前角度 PNG');
    });
    const save = button('scene3d-chip scene3d-accent', '存入素材库', async () => {
      save.disabled = true;
      try {
        await onSaveCapture?.(blob, MODELS[state.gender].label + ' · ' + (CAMERA_PRESETS[state.camera]?.label || '当前角度'));
        notify?.('已将当前 3D 角度存入素材库');
        overlay.close();
      } catch (error) {
        notify?.(error.message || '存入素材库失败');
        save.disabled = false;
      }
    });
    const dismiss = button('scene3d-chip', '关闭', () => overlay.close());
    actions.append(download, save, dismiss);
    box.append(title, preview, actions);
    overlay.append(box);
    overlay.addEventListener('close', () => {
      URL.revokeObjectURL(preview.src);
      overlay.remove();
    }, { once: true });
    overlay.addEventListener('click', event => { if (event.target === overlay) overlay.close(); });
    dialog.append(overlay);
    overlay.showModal();
  }

  turnaroundBtn.onclick = () => {
    const open = turnaround.hidden;
    turnaround.hidden = !open;
    turnaroundBtn.setAttribute('aria-pressed', String(open));
    turnaroundImage.src = MODELS[state.gender].turnaround;
  };
  captureBtn.onclick = async () => {
    captureBtn.disabled = true;
    try {
      const blob = await capturePortrait();
      if (blob) openCaptureDialog(blob);
    } catch (error) {
      notify?.(error.message || '截取失败');
    } finally {
      captureBtn.disabled = false;
    }
  };

  function dispose() {
    if (state.disposed) return;
    state.disposed = true;
    cancelAnimationFrame(frame);
    resizeObserver?.disconnect();
    controls?.dispose();
    if (currentModel && modelRoot) modelRoot.remove(currentModel);
    for (const root of cache.values()) disposeObject(root);
    cache.clear();
    if (floor) {
      floor.geometry.dispose();
      floor.material.dispose();
    }
    if (grid) {
      grid.geometry.dispose();
      grid.material.dispose();
    }
    renderer?.dispose();
    renderer?.forceContextLoss?.();
    dialog.remove();
  }

  dialog.addEventListener('close', dispose, { once: true });
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('cancel', event => {
    const nested = dialog.querySelector('dialog[open]');
    if (nested) {
      event.preventDefault();
      nested.close();
    }
  });

  dialog.showModal();
  decorateIcons(dialog);
  setupScene();
  resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(viewport);
  setPressed(genderGroup, 'female');
  setPressed(cameraGroup, 'front');
  setPressed(lightGroup, 'soft');
  tick();
  switchGender('female');
  return dialog;
}
