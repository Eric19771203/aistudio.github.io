const shapes = {
  heart:'<path d="M20 5c-2.5-2.4-6-1.7-8 1-2-2.7-5.5-3.4-8-1-2.7 2.6-1.2 6 1 8.6L12 21l7-7.4c2.2-2.6 3.7-6 1-8.6z"/>',
  bag:'<path d="M5 7h14l1 14H4zM9 9V6a3 3 0 0 1 6 0v3"/>',
  more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  reset:'<path d="M3 5v6h6M3 11a8.5 8.5 0 1 1 .9 5"/>',
  shuffle:'<path d="M3 6h3c4 0 8 12 12 12h3m-3-3 3 3-3 3M3 18h3c2 0 3-2 4-4m3-4c2-3 3-4 5-4h3m-3-3 3 3-3 3"/>',
  pencil:'<path d="m4 16 12-12c1.5-1.5 5 2 3.5 3.5L8 20l-5 1zM14 6l4 4"/>',
  hair:'<path d="M4 20V12a8 8 0 0 1 16 0v8M8 20v-8l5-5c.5 4 2 5 3 6v7"/>',
  tattoos:'<path d="m13 2-8 12h6l-1 8 9-13h-7z"/>',
  details:'<path d="M3 6h18M3 12h18M3 18h18"/><path d="M8 3v6m8 0v6m-6 0v6" stroke-width="3"/>',
  studio:'<rect x="3" y="3.5" width="18" height="17" rx="3"/><path d="M8 4v16m8-12-4 4 4 4"/>',
  layers:'<path d="m3 8 9-5 9 5-9 5z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  book:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18m4-13h4m-4 4h4"/>',
  face:'<path d="M5 8V5a1 1 0 0 1 1-1h3m6 0h3a1 1 0 0 1 1 1v3m0 8v3a1 1 0 0 1-1 1h-3m-6 0H6a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="10" r="2.8"/><path d="M8 16c1.8-3 6.2-3 8 0"/>',
  outfit:'<path d="m8 3-6 4 3 5 3-1v10h8V11l3 1 3-5-6-4a4.2 4.2 0 0 1-8 0z"/>',
  makeup:'<path d="m9 13 7-9c1-1 3-1 4 0s1 3 0 4l-8 8-3-3zM9 13c-2 .1-3.5 1.2-3.9 3-.3 1.7-1 2.9-2.1 3.7 3.9 1.1 7.5.3 9-3.7"/>',
  scene:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9" r="1.4"/><path d="m3 17 5-4 4 3 4-6 5 6"/>',
  prop:'<path d="m12 3 8 4.7v8.6L12 21l-8-4.7V7.7z"/><path d="m4.5 8 7.5 4.5L19.5 8M12 12.5V21m-4-15.7 8 4.5"/>',
  pose:'<circle cx="14" cy="4" r="2"/><path d="m5 9 4 2 4-3 4 3 3-3m-7 0-2 7 4 2 1 4m-5-6-4 6"/>',
  'chevron-right':'<path d="m9 6 6 6-6 6"/>','chevron-down':'<path d="m6 9 6 6 6-6"/>',
  switch:'<path d="M3 8h15l-3-3m6 11H6l3 3"/>',
  upload:'<path d="M12 15V3m-4 4 4-4 4 4M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/>',
  stack:'<rect x="3" y="7" width="13" height="13" rx="2"/><path d="M8 4h11a2 2 0 0 1 2 2v10"/>',
  sparkles:'<path d="m10 4 2.2 5.8L18 12l-5.8 2.2L10 20l-2.2-5.8L2 12l5.8-2.2zM18.5 2.5l.85 2.15 2.15.85-2.15.85-.85 2.15-.85-2.15-2.15-.85 2.15-.85z"/>',
  bookmark:'<path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z"/>',
  undo:'<path d="m8 5-5 5 5 5M4 10h10a6 6 0 0 1 0 12" transform="translate(0 -2)"/>',
  redo:'<path d="m16 5 5 5-5 5m4-5H10a6 6 0 0 0 0 12" transform="translate(0 -2)"/>',
  frame:'<path d="M8 3H4v4m12-4h4v4M4 17v4h4m8 0h4v-4"/><circle cx="12" cy="9" r="2"/><path d="M8.5 16c1.2-3.2 5.8-3.2 7 0"/>',
  expand:'<path d="M8 4H4v4m0-4 5 5m7-5h4v4m0-4-5 5M4 16v4h4m-4 0 5-5m11 1v4h-4m4 0-5-5"/>',
  collapse:'<path d="m3 3 6 6M5 9h4V5m12-2-6 6m0-4v4h4M3 21l6-6m-4 0h4v4m12 2-6-6m4 0h-4v4"/>',
  eye:'<path d="M2 12s3.7-6.5 10-6.5 10 6.5 10 6.5-3.7 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>',
  download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  check:'<path d="m4 12 5 5L20 6" stroke-width="2.8"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>'
};
export function icon(name) {
  const wrap = document.createElement('i');
  wrap.innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + (shapes[name] || '') + '</svg>';
  return wrap.firstElementChild;
}
export function decorateIcons(root = document) {
  root.querySelectorAll('i[data-icon]').forEach(node => node.replaceChildren(icon(node.dataset.icon)));
}
