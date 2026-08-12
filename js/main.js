import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

import { parseSTL, computeStats } from './stl-parser.js';
import { buildDemoSTL } from './demo-model.js';

const $ = (id) => document.getElementById(id);

const stage = $('stage');
const canvas = $('canvas');

/* ------------------------------------------------------------------ cena */

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f1319);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 10000);
camera.position.set(120, 90, 140);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.autoRotateSpeed = 1.6;

const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.bias = -0.0005;
scene.add(keyLight, keyLight.target);

const fillLight = new THREE.DirectionalLight(0xbcd4ff, 0.7);
scene.add(fillLight);

scene.add(new THREE.HemisphereLight(0xdfe9ff, 0x1a1f27, 0.5));

/** Grade unitária: o tamanho real vem de `grid.scale`, então nunca é recriada. */
const GRID_DIVISIONS = 20;
const grid = new THREE.GridHelper(1, GRID_DIVISIONS, 0x5b6a80, 0x2b3340);
grid.material.transparent = true;
grid.material.opacity = 0.75;
scene.add(grid);

const axes = new THREE.AxesHelper(1);
axes.visible = false;
scene.add(axes);

const shadowCatcher = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.ShadowMaterial({ opacity: 0.3 })
);
shadowCatcher.rotation.x = -Math.PI / 2;
shadowCatcher.receiveShadow = true;
scene.add(shadowCatcher);

/**
 * pivot   -> transformado pelo usuário (mover / girar)
 *   orient -> converte Z-up (convenção CAD) para o Y-up do three.js
 *     mesh -> geometria centrada na própria origem
 */
const pivot = new THREE.Group();
const orient = new THREE.Group();
pivot.add(orient);
scene.add(pivot);

const boxHelper = new THREE.Box3Helper(new THREE.Box3(), 0x60a5fa);
boxHelper.visible = false;
scene.add(boxHelper);

/* ----------------------------------------------------------------- estado */

const state = {
  mesh: null,
  flatGeometry: null,
  smoothGeometry: null,
  material: null,
  radius: 100,
  mode: 'orbit',
};

const worldBox = new THREE.Box3();

/* -------------------------------------------------------- carregar modelo */

function setModel(parsed, fileName) {
  disposeModel();

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(parsed.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(parsed.normals, 3));
  if (parsed.colors) {
    geometry.setAttribute('color', new THREE.BufferAttribute(parsed.colors, 3));
  }

  // Alguns exportadores gravam normais zeradas; recalcula quando for o caso.
  if (!hasUsableNormals(parsed.normals)) geometry.computeVertexNormals();

  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  const center = geometry.boundingBox.getCenter(new THREE.Vector3());
  geometry.translate(-center.x, -center.y, -center.z);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  state.flatGeometry = geometry;

  const hasFileColors = Boolean(parsed.colors);
  $('vertex-colors-row').hidden = !hasFileColors;
  $('vertex-colors').checked = hasFileColors;

  state.material = new THREE.MeshStandardMaterial({
    color: new THREE.Color($('color').value),
    metalness: 0.12,
    roughness: 0.42,
    vertexColors: hasFileColors,
    wireframe: $('wireframe').checked,
    side: THREE.DoubleSide,
  });

  state.mesh = new THREE.Mesh(geometry, state.material);
  state.mesh.castShadow = true;
  state.mesh.receiveShadow = true;
  orient.add(state.mesh);

  $('smooth').checked = false;

  pivot.position.set(0, 0, 0);
  pivot.quaternion.identity();
  applyUpAxis();

  updateScale();
  frameCamera();
  updateStats(parsed, size, computeStats(parsed.positions), fileName);
}

function hasUsableNormals(normals) {
  for (let i = 0; i < normals.length; i += 3) {
    if (normals[i] || normals[i + 1] || normals[i + 2]) return true;
  }
  return false;
}

function disposeModel() {
  if (state.mesh) orient.remove(state.mesh);
  state.flatGeometry?.dispose();
  state.smoothGeometry?.dispose();
  state.material?.dispose();
  state.mesh = state.flatGeometry = state.smoothGeometry = state.material = null;
}

/** Recalcula a caixa envolvente em coordenadas de mundo. */
function updateBounds() {
  pivot.updateMatrixWorld(true);
  worldBox.setFromObject(pivot);
  if (!worldBox.isEmpty()) boxHelper.box.copy(worldBox);
}

/** Reajusta grade, luzes, sombra e planos de corte ao tamanho do modelo. */
function updateScale() {
  updateBounds();
  if (worldBox.isEmpty()) return;

  const size = worldBox.getSize(new THREE.Vector3());
  const center = worldBox.getCenter(new THREE.Vector3());
  state.radius = Math.max(size.length() / 2, 1e-4);

  const step = niceStep((Math.max(size.x, size.z) * 2.5) / GRID_DIVISIONS);
  grid.scale.setScalar(step * GRID_DIVISIONS);
  grid.position.set(center.x, worldBox.min.y, center.z);

  axes.scale.setScalar(state.radius);
  axes.position.set(center.x, worldBox.min.y, center.z);

  shadowCatcher.position.set(center.x, worldBox.min.y - state.radius * 1e-3, center.z);
  shadowCatcher.scale.set(state.radius * 10, state.radius * 10, 1);

  const d = state.radius;
  keyLight.position.set(center.x + d, center.y + d * 2.2, center.z + d * 1.5);
  keyLight.target.position.copy(center);
  keyLight.target.updateMatrixWorld();

  const shadowCam = keyLight.shadow.camera;
  shadowCam.left = -d * 1.8;
  shadowCam.right = d * 1.8;
  shadowCam.top = d * 1.8;
  shadowCam.bottom = -d * 1.8;
  shadowCam.near = 0.01;
  shadowCam.far = d * 12;
  shadowCam.updateProjectionMatrix();

  fillLight.position.set(center.x - d * 2, center.y + d, center.z - d * 1.5);

  camera.near = Math.max(d / 500, 1e-3);
  camera.far = d * 200;
  camera.updateProjectionMatrix();
}

/** Arredonda para 1, 2, 5 ou 10 vezes uma potência de dez. */
function niceStep(raw) {
  const exponent = Math.floor(Math.log10(Math.max(raw, 1e-6)));
  const base = 10 ** exponent;
  const n = raw / base;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * base;
}

function frameCamera() {
  updateBounds();
  if (worldBox.isEmpty()) return;

  const sphere = worldBox.getBoundingSphere(new THREE.Sphere());
  const distance = (sphere.radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.2;

  const direction = new THREE.Vector3(0.75, 0.5, 1).normalize();
  camera.position.copy(sphere.center).addScaledVector(direction, distance);
  controls.target.copy(sphere.center);
  controls.update();
}

/* ------------------------------------------------------------ estatísticas */

function updateStats(parsed, size, stats, fileName) {
  $('stat-file').textContent = fileName;
  $('stat-file').title = fileName;
  $('stat-format').textContent = parsed.format === 'binary' ? 'binário' : 'ASCII';
  $('stat-triangles').textContent = parsed.triangles.toLocaleString('pt-BR');
  $('stat-vertices').textContent = (parsed.triangles * 3).toLocaleString('pt-BR');
  $('stat-size').textContent = `${fmt(size.x)} × ${fmt(size.y)} × ${fmt(size.z)} mm`;
  $('stat-volume').textContent = `${fmt(stats.volume / 1000)} cm³`;
  $('stat-area').textContent = `${fmt(stats.area / 100)} cm²`;
}

const fmt = (n) =>
  Math.abs(n) >= 1000 ? n.toFixed(0) : Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2);

/* ---------------------------------------------------------------- arquivos */

async function loadFile(file) {
  if (!file) return;
  if (!/\.stl$/i.test(file.name)) {
    toast(`"${file.name}" não tem extensão .stl`, true);
    return;
  }
  busy(true, `Lendo ${file.name}…`);
  try {
    setModel(parseSTL(await file.arrayBuffer()), file.name);
    toast(`${file.name} carregado`);
  } catch (error) {
    console.error(error);
    toast(error.message || 'Falha ao ler o arquivo.', true);
  } finally {
    busy(false);
  }
}

async function loadURL(url) {
  busy(true, 'Baixando modelo…');
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status} ao buscar o modelo.`);
    setModel(parseSTL(await response.arrayBuffer()), url.split('/').pop() || 'modelo.stl');
    toast('Modelo carregado');
  } catch (error) {
    console.error(error);
    toast(error.message || 'Não foi possível baixar o modelo.', true);
    loadDemo();
  } finally {
    busy(false);
  }
}

function loadDemo() {
  setModel(parseSTL(buildDemoSTL()), 'exemplo.stl (gerado)');
}

/* ---------------------------------------------------- manipular o modelo */

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const dragPlane = new THREE.Plane();
const dragOffset = new THREE.Vector3();
const dragPoint = new THREE.Vector3();
let dragging = null;
let lastPointer = { x: 0, y: 0 };

function toNDC(event) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  return pointer;
}

// Fase de captura: roda antes do OrbitControls, que respeita `controls.enabled`.
// Se o ponteiro não acertar o modelo, deixamos o evento seguir e a câmera orbita.
canvas.addEventListener('pointerdown', (event) => {
  if (state.mode === 'orbit' || !state.mesh || event.button !== 0) return;

  raycaster.setFromCamera(toNDC(event), camera);
  if (raycaster.intersectObject(state.mesh, false).length === 0) return;

  controls.enabled = false;
  dragging = state.mode;
  lastPointer = { x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);

  if (state.mode === 'move') {
    const normal = camera.getWorldDirection(new THREE.Vector3()).negate();
    dragPlane.setFromNormalAndCoplanarPoint(normal, pivot.position);
    dragOffset.set(0, 0, 0);
    if (raycaster.ray.intersectPlane(dragPlane, dragPoint)) {
      dragOffset.subVectors(pivot.position, dragPoint);
    }
  }
}, { capture: true });

canvas.addEventListener('pointermove', (event) => {
  if (!dragging) return;

  if (dragging === 'move') {
    raycaster.setFromCamera(toNDC(event), camera);
    if (raycaster.ray.intersectPlane(dragPlane, dragPoint)) {
      pivot.position.copy(dragPoint).add(dragOffset);
    }
  } else {
    const dx = event.clientX - lastPointer.x;
    const dy = event.clientY - lastPointer.y;
    const speed = 0.008;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();

    pivot.quaternion
      .premultiply(new THREE.Quaternion().setFromAxisAngle(right, dy * speed))
      .premultiply(new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, dx * speed));
  }

  lastPointer = { x: event.clientX, y: event.clientY };
  updateBounds();
});

function endDrag(event) {
  if (!dragging) return;
  dragging = null;
  controls.enabled = true;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

function applyUpAxis() {
  orient.rotation.x = $('zup').checked ? -Math.PI / 2 : 0;
}

function resetTransform() {
  pivot.position.set(0, 0, 0);
  pivot.quaternion.identity();
  updateScale();
  frameCamera();
}

/* ------------------------------------------------------------------- UI */

$('file').addEventListener('change', (event) => {
  loadFile(event.target.files[0]);
  event.target.value = '';
});
$('open').addEventListener('click', () => $('file').click());
$('demo').addEventListener('click', loadDemo);
$('fit').addEventListener('click', frameCamera);
$('reset').addEventListener('click', resetTransform);

// Escopo em #modes: o próprio #stage também carrega data-mode (para o cursor),
// e não deve entrar na seleção dos botões.
const modeButtons = [...$('modes').querySelectorAll('button')];
for (const button of modeButtons) {
  button.addEventListener('click', () => {
    state.mode = button.dataset.mode;
    stage.dataset.mode = state.mode;
    for (const other of modeButtons) {
      const active = other === button;
      other.classList.toggle('is-active', active);
      other.setAttribute('aria-pressed', String(active));
    }
  });
}

$('color').addEventListener('input', (event) => state.material?.color.set(event.target.value));

$('wireframe').addEventListener('change', (event) => {
  if (state.material) state.material.wireframe = event.target.checked;
});

$('smooth').addEventListener('change', (event) => {
  if (!state.mesh) return;
  if (event.target.checked) {
    if (!state.smoothGeometry) {
      busy(true, 'Suavizando malha…');
      const merged = mergeVertices(state.flatGeometry.clone(), 1e-4);
      merged.computeVertexNormals();
      state.smoothGeometry = merged;
      busy(false);
    }
    state.mesh.geometry = state.smoothGeometry;
  } else {
    state.mesh.geometry = state.flatGeometry;
  }
});

$('vertex-colors').addEventListener('change', (event) => {
  if (!state.material) return;
  state.material.vertexColors = event.target.checked;
  state.material.needsUpdate = true;
});

$('grid').addEventListener('change', (event) => { grid.visible = event.target.checked; });
$('axes').addEventListener('change', (event) => { axes.visible = event.target.checked; });
$('bbox').addEventListener('change', (event) => { boxHelper.visible = event.target.checked; });
$('shadow').addEventListener('change', (event) => { shadowCatcher.visible = event.target.checked; });
$('spin').addEventListener('change', (event) => { controls.autoRotate = event.target.checked; });
$('zup').addEventListener('change', () => { applyUpAxis(); updateScale(); frameCamera(); });

$('snapshot').addEventListener('click', () => {
  // Sem preserveDrawingBuffer o buffer é limpo após o compositing:
  // renderiza e captura dentro do mesmo tick.
  renderer.render(scene, camera);
  canvas.toBlob((blob) => {
    if (!blob) {
      toast('Não foi possível gerar a imagem.', true);
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'modelo.png';
    link.click();
    URL.revokeObjectURL(url);
    toast('Imagem salva');
  }, 'image/png');
});

$('fullscreen').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else stage.requestFullscreen?.();
});

$('toggle-panel').addEventListener('click', () => {
  document.body.classList.toggle('panel-collapsed');
});

/* ------------------------------------------------------- arrastar e soltar */

let dragDepth = 0;
window.addEventListener('dragenter', (event) => {
  event.preventDefault();
  if (++dragDepth === 1) $('dropzone').hidden = false;
});
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('dragleave', (event) => {
  event.preventDefault();
  if (--dragDepth <= 0) {
    dragDepth = 0;
    $('dropzone').hidden = true;
  }
});
window.addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  $('dropzone').hidden = true;
  const files = [...(event.dataTransfer?.files ?? [])];
  loadFile(files.find((file) => /\.stl$/i.test(file.name)) ?? files[0]);
});

/* --------------------------------------------------------------- atalhos */

window.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')) return;

  const flip = (id) => {
    const el = $(id);
    el.checked = !el.checked;
    el.dispatchEvent(new Event('change'));
  };

  switch (event.key.toLowerCase()) {
    case 'f': frameCamera(); break;
    case 'r': resetTransform(); break;
    case 'o': $('open').click(); break;
    case 'w': flip('wireframe'); break;
    case 'g': flip('grid'); break;
    case 'b': flip('bbox'); break;
    case '1': case '2': case '3':
      modeButtons[Number(event.key) - 1]?.click();
      break;
    case ' ': event.preventDefault(); flip('spin'); break;
    default: return;
  }
});

/* -------------------------------------------------------------- feedback */

let toastTimer;
function toast(message, isError = false) {
  const el = $('toast');
  el.textContent = message;
  el.classList.toggle('is-error', isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, isError ? 6000 : 2600);
}

function busy(active, message = '') {
  $('busy').hidden = !active;
  $('busy-label').textContent = message;
}

/* ---------------------------------------------------------------- render */

function resize() {
  const { clientWidth: width, clientHeight: height } = stage;
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

new ResizeObserver(resize).observe(stage);
resize();

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

/* -------------------------------------------------------------- arranque */

const requested = new URLSearchParams(location.search).get('model');
if (requested) loadURL(requested);
else loadDemo();
