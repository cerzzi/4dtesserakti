import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

let scene, camera, renderer, composer, tesseractGroup, particleSystem, axisLines;
let vertices4D = [], edges = [];
const params = {
  size: 2.5,
  rotSpeed: 0.008,
  bloomStrength: 1.6,
  projectionDist: 6,
  translateW: 0,
  autoRotate: true
};

let angles = { xw: 0, yw: 0, zw: 0 };

function project4DTo3D(v4) {
  const factor = params.projectionDist / (params.projectionDist - v4.w - params.translateW);
  return new THREE.Vector3(v4.x * factor, v4.y * factor, v4.z * factor);
}

function rotate4D(v, angle, plane) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const p = v.clone();
  switch (plane) {
    case 'xy': p.x = c * v.x - s * v.y; p.y = s * v.x + c * v.y; break;
    case 'xz': p.x = c * v.x - s * v.z; p.z = s * v.x + c * v.z; break;
    case 'xw': p.x = c * v.x - s * v.w; p.w = s * v.x + c * v.w; break;
    case 'yz': p.y = c * v.y - s * v.z; p.z = s * v.y + c * v.z; break;
    case 'yw': p.y = c * v.y - s * v.w; p.w = s * v.y + c * v.w; break;
    case 'zw': p.z = c * v.z - s * v.w; p.w = s * v.z + c * v.w; break;
  }
  return p;
}

function createTesseract() {
  vertices4D = []; edges = [];
  const s = params.size / 2;
  for (let x = -1; x <= 1; x += 2)
    for (let y = -1; y <= 1; y += 2)
      for (let z = -1; z <= 1; z += 2)
        for (let w = -1; w <= 1; w += 2)
          vertices4D.push(new THREE.Vector4(x * s, y * s, z * s, w * s));

  for (let i = 0; i < 16; i++)
    for (let j = i + 1; j < 16; j++) {
      let diff = 0;
      for (let k = 0; k < 4; k++)
        if (vertices4D[i].toArray()[k] !== vertices4D[j].toArray()[k]) diff++;
      if (diff === 1) edges.push([i, j]);
    }
}

function createAxes() {
  if (axisLines) tesseractGroup.remove(axisLines);
  axisLines = new THREE.Group();
  const colors = [0xff0066, 0x00ff00, 0x0088ff, 0xffff00];
  colors.forEach(color => {
    const mat = new THREE.LineBasicMaterial({ color, linewidth: 5 });
    const geo = new THREE.BufferGeometry();
    axisLines.add(new THREE.Line(geo, mat));
  });
  tesseractGroup.add(axisLines);
}

function init() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000011);

  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(5, 6, 8);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(window.devicePixelRatio);
  document.body.appendChild(renderer.domElement);

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(undefined, params.bloomStrength, 0.5, 0.3);
  composer.addPass(bloom);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  // === GUI VASEMPAAN ALAKULMAAN ===
  const gui = new dat.GUI();

  gui.domElement.style.position = 'fixed';
  gui.domElement.style.bottom = '20px';
  gui.domElement.style.left = '20px';
  gui.domElement.style.zIndex = '1000';

  // Kaunis pieni hehkuva tyyli
  const guiContainer = gui.domElement.parentElement;
  if (guiContainer) {
    guiContainer.style.opacity = '0.92';
    guiContainer.style.borderRadius = '12px';
    guiContainer.style.boxShadow = '0 0 30px rgba(0, 255, 255, 0.5)';
  }

  gui.add(params, 'size', 1, 6, 0.1).name('Koko').onChange(rebuild);
  gui.add(params, 'rotSpeed', 0, 0.03, 0.001).name('Rotaationopeus');
  gui.add(params, 'translateW', -4, 4, 0.05).name('Translaatio W');
  gui.add(params, 'projectionDist', 3, 12, 0.1).name('Projektioetäisyys');
  gui.add(params, 'autoRotate').name('Automaattirotaatio');
  gui.add(params, 'bloomStrength', 0, 3, 0.1).name('Hehku').onChange(v => bloom.strength = v);

  function rebuild() {
    if (tesseractGroup) scene.remove(tesseractGroup);
    tesseractGroup = new THREE.Group();
    scene.add(tesseractGroup);
    createTesseract();

    edges.forEach(() => {
      const geo = new THREE.BufferGeometry();
      const mat = new THREE.LineBasicMaterial({ vertexColors: true });
      tesseractGroup.add(new THREE.Line(geo, mat));
    });

    createAxes();

    const pGeo = new THREE.BufferGeometry();
    const pos = new Float32Array(16 * 3);
    const col = new Float32Array(16 * 3);
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const pMat = new THREE.PointsMaterial({
      size: 0.25, vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending
    });
    particleSystem = new THREE.Points(pGeo, pMat);
    tesseractGroup.add(particleSystem);
  }

  rebuild();
  animate();
}

function updateInfoPanel() {
  const axes4D = [
    new THREE.Vector4(params.size/2, 0, 0, 0),
    new THREE.Vector4(0, params.size/2, 0, 0),
    new THREE.Vector4(0, 0, params.size/2, 0),
    new THREE.Vector4(0, 0, 0, params.size/2)
  ];

  const rotated = axes4D.map(axis =>
    rotate4D(rotate4D(rotate4D(axis, angles.xw, 'xw'), angles.yw, 'yw'), angles.zw, 'zw')
  );

  const projected = rotated.map(project4DTo3D);
  const lengths = projected.map(p => p.length().toFixed(3));

  document.getElementById('lenX').textContent = lengths[0];
  document.getElementById('lenY').textContent = lengths[1];
  document.getElementById('lenZ').textContent = lengths[2];
  document.getElementById('lenW').textContent = lengths[3];

  document.getElementById('angXW').textContent = (angles.xw * 180 / Math.PI % 360).toFixed(0);
  document.getElementById('angYW').textContent = (angles.yw * 180 / Math.PI % 360).toFixed(0);
  document.getElementById('angZW').textContent = (angles.zw * 180 / Math.PI % 360).toFixed(0);
  document.getElementById('transW').textContent = params.translateW.toFixed(2);
}

function animate() {
  requestAnimationFrame(animate);

  if (params.autoRotate) {
    angles.xw += params.rotSpeed;
    angles.yw += params.rotSpeed * 0.77;
    angles.zw += params.rotSpeed * 0.55;
  }

  vertices4D = vertices4D.map(v =>
    rotate4D(rotate4D(rotate4D(v, params.rotSpeed, 'xw'), params.rotSpeed * 0.77, 'yw'), params.rotSpeed * 0.55, 'zw')
  );

  // Reunat
  tesseractGroup.children.forEach((child, i) => {
    if (child instanceof THREE.Line && i < edges.length) {
      const [a, b] = edges[i];
      const p1 = project4DTo3D(vertices4D[a]);
      const p2 = project4DTo3D(vertices4D[b]);

      const positions = new Float32Array([p1.x, p1.y, p1.z, p2.x, p2.y, p2.z]);
      child.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

      const hue = (vertices4D[a].w + params.size/2) / params.size;
      const c = new THREE.Color().setHSL(hue, 1, 0.6);
      const colors = new Float32Array([c.r, c.g, c.b, c.r, c.g, c.b]);
      child.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

      child.geometry.attributes.position.needsUpdate = true;
      child.geometry.attributes.color.needsUpdate = true;
    }
  });

  // Akselit
  if (axisLines) {
    const origin = project4DTo3D(new THREE.Vector4(0,0,0,0));
    axisLines.children.forEach((line, i) => {
      let axis = new THREE.Vector4();
      if (i === 0) axis.x = params.size/2;
      if (i === 1) axis.y = params.size/2;
      if (i === 2) axis.z = params.size/2;
      if (i === 3) axis.w = params.size/2;

      axis = rotate4D(rotate4D(rotate4D(axis, angles.xw, 'xw'), angles.yw, 'yw'), angles.zw, 'zw');
      const end = project4DTo3D(axis);

      line.geometry.setAttribute('position', new THREE.BufferAttribute(
        new Float32Array([origin.x, origin.y, origin.z, end.x, end.y, end.z]), 3));
      line.geometry.attributes.position.needsUpdate = true;
    });
  }

  // Partikkelit
  if (particleSystem) {
    const pos = particleSystem.geometry.attributes.position.array;
    const col = particleSystem.geometry.attributes.color.array;
    vertices4D.forEach((v, i) => {
      const p = project4DTo3D(v);
      pos[i*3]   = p.x; pos[i*3+1] = p.y; pos[i*3+2] = p.z;
      const hue = (v.w + params.size/2) / params.size;
      const c = new THREE.Color().setHSL(hue, 1, 0.7);
      col[i*3]   = c.r; col[i*3+1] = c.g; col[i*3+2] = c.b;
    });
    particleSystem.geometry.attributes.position.needsUpdate = true;
    particleSystem.geometry.attributes.color.needsUpdate = true;
  }

  updateInfoPanel();
  composer.render();
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

init();