export const categories = {
  face: { label: '角色面孔', title: '角色库', short: '角色' },
  outfit: { label: '服装造型', title: '服装库', short: '服装' },
  makeup: { label: '妆容参考', title: '妆容库', short: '妆容' },
  scene: { label: '场景空间', title: '场景库', short: '场景' },
  prop: { label: '随身道具', title: '道具库', short: '道具' },
  pose: { label: '姿势参考', title: '姿势库', short: '姿势' }
};
const outfit = (n, name, tag, tone) => ({
  id: 'look-' + n, name, category: 'outfit', src: './assets/look-' + n + '.webp', tag, tone, figure: true
});
export const seed = [
  { id: 'face-1', name: '林序', category: 'face', src: './assets/face.webp', tag: '角色' },
  { id: 'face-2', name: '沈言', category: 'face', src: './assets/extra/face-2.webp', tag: '角色' },
  outfit(1, '城市机能', '街头', '#b3b4a8'),
  outfit(2, '奶油廓形', '通勤', '#bdb8ac'),
  outfit(3, '鼠尾草吊带裙', '日常', '#b3b2a5'),
  outfit(4, '丹宁长裙', '街头', '#b4b0aa'),
  outfit(5, '雾蓝套装', '日常', '#abaaad'),
  outfit(6, '炭黑西装', '通勤', '#b9b6af'),
  { ...outfit(7, '丁香训练服', '运动', '#b9b1c0'), src: './assets/wardrobe/look-7.webp' },
  { ...outfit(8, '学院针织', '日常', '#c1bbae'), src: './assets/wardrobe/look-8.webp' },
  { id: 'makeup-1', name: '清透裸妆', category: 'makeup', src: './assets/extra/makeup-natural.webp' },
  { id: 'makeup-2', name: '冷调烟熏', category: 'makeup', src: './assets/extra/makeup-smoke.webp' },
  { id: 'scene-1', name: '日光影棚', category: 'scene', src: './assets/loft.webp' },
  { id: 'scene-2', name: '暖陶影棚', category: 'scene', src: './assets/scene-2.webp' },
  { id: 'prop-1', name: '黑色肩包', category: 'prop', src: './assets/extra/prop-bag.webp' },
  { id: 'prop-2', name: '窄框墨镜', category: 'prop', src: './assets/extra/prop-glasses.webp' }
];
export const initialState = {
  slots: { face: 'face-1', outfit: 'look-1', makeup: null, scene: 'scene-1', prop: null, pose: null },
  renderId: null
};

let galleryPack;
export function loadGallerySamples() {
  if (globalThis.document?.documentElement.dataset.edition === 'web') return Promise.resolve(null);
  galleryPack ??= fetch('./assets/gallery-samples/pack.json')
    .then(response => response.ok ? response.json() : null)
    .then(pack => Array.isArray(pack?.assets) && Array.isArray(pack.parts) ? pack : null)
    .catch(() => null);
  return galleryPack;
}
