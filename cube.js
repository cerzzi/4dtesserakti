import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'; 

// UUDET VAKIOT OLETUSMUSAALLE
const DEFAULT_AUDIO_URL = 'bpmtesti.m4a'; 
const DEFAULT_AUDIO_NAME = 'teostovapaa fr';

let scene, camera, renderer, composer;
let tesseractGroup, particleSystem, axisLines, stars;
let ritualRing, midCage, trebleDust, theEye;
let theGrid; // Hypersurface Grid
let solidTesseract;
let caPass;

let vertices4D = [], edges = [];
const params = { size: 2.8, rotSpeed: 0.007, bloomStrength: 2.5, projectionDist: 6.5, initialFOV: 60 };
let angles = { xw: 0, yw: 0, zw: 0 };
let shearVector = new THREE.Vector4(0,0,0,0);

let audio = null, analyser = null, dataArray = null, audioContext = null;
let bass = 0, mid = 0, treble = 0, volume = 0;
let lastPeakTime = 0, currentVolume = 0.8, isPlaying = false;
const peakCooldown = 130;
const bassThreshold = 100;

// FPS SEURANTA
let stats = {
    frameCount: 0,
    prevTime: performance.now(),
    fpsElement: null,
    update: function() {
        this.frameCount++;
        const time = performance.now();
        const delta = time - this.prevTime;
        if (delta >= 1000) {
            const fps = (this.frameCount * 1000) / delta;
            if (this.fpsElement) this.fpsElement.textContent = `FPS: ${Math.round(fps)}`;
            this.frameCount = 0;
            this.prevTime = time;
        }
    }
};

// BPM ja Global Hue
let lastBeat = 0;
let beatTimes = [];
let bpm = 0;
let masterHue = 0.0; // Globaali väriarvo (HSL 0-1)

let spectrumCanvas, ctx;

// --- APUFUNKTIOT & VISUAALIT (ei muutoksia) ---
function noiseOffset(v4, time, mid) {
    const noiseX = Math.sin(v4.x * 0.5 + time) * 0.5 + Math.cos(v4.w * 0.3 + time * 1.5) * 0.5;
    const noiseY = Math.sin(v4.y * 0.5 + time * 0.8) * 0.5 + Math.cos(v4.z * 0.4 + time * 1.2) * 0.5;
    const strength = mid * 0.5;
    return new THREE.Vector4(noiseX, noiseY, noiseX * 0.7, noiseY * 0.3).multiplyScalar(strength);
}

// Chromatic Aberration Shader (Yksinkertainen versio)
const ChromaticAberrationShader = {
    uniforms: {
        'tDiffuse': { value: null },
        'amount': { value: 0.0 }
    },
    vertexShader: `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        }
    `,
    fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float amount;
        varying vec2 vUv;
        void main() {
            vec2 offset = amount * vec2(0.01, 0.01);
            vec4 colorR = texture2D(tDiffuse, vUv + offset);
            vec4 colorG = texture2D(tDiffuse, vUv);
            vec4 colorB = texture2D(tDiffuse, vUv - offset);
            
            gl_FragColor = vec4(colorR.r, colorG.g, colorB.b, 1.0);
        }
    `
};

// ... (4D LOGIIKKA, VISUALS, REBUILD - Osa tähän) ...
function project4DTo3D(v4) {
  const f = params.projectionDist / (params.projectionDist - v4.w);
  return new THREE.Vector3(v4.x * f, v4.y * f, v4.z * f);
}

function rotate4D(v, angle, plane) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const p = v.clone();
  switch (plane) {
    case 'xy': p.x = c*v.x - s*v.y; p.y = s*v.x + c*v.y; break;
    case 'xz': p.x = c*v.x - s*v.z; p.z = s*v.y + c*v.z; break;
    case 'xw': p.x = c*v.x - s*v.w; p.w = s*v.x + c*v.w; break;
    case 'yz': p.y = c*v.y - s*v.z; p.z = s*v.y + c*v.z; break;
    case 'yw': p.y = c*v.y - s*v.w; p.w = s*v.y + c*v.w; break;
    case 'zw': p.z = c*v.z - s*v.w; p.w = s*v.z + c*v.w; break;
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
          vertices4D.push(new THREE.Vector4(x*s, y*s, z*s, w*s));

  for (let i = 0; i < 16; i++)
    for (let j = i+1; j < 16; j++) {
      let diff = 0;
      for (let k = 0; k < 4; k++)
        if (vertices4D[i].toArray()[k] !== vertices4D[j].toArray()[k]) diff++;
      if (diff === 1) edges.push([i, j]);
    }
}

function createSolidTesseract() {
    const geo = new THREE.IcosahedronGeometry(params.size * 0.8, 1);
    const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.0,
        wireframe: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide
    });
    solidTesseract = new THREE.Mesh(geo, mat);
    tesseractGroup.add(solidTesseract);
}

function createAxes() {
  if (axisLines) tesseractGroup.remove(axisLines);
  axisLines = new THREE.Group();
  const colors = [0xaa4400, 0xffaa00, 0xff0000, 0xffffff];
  colors.forEach(c => {
    const mat = new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.15 });
    const geo = new THREE.BufferGeometry();
    axisLines.add(new THREE.Line(geo, mat));
  });
  tesseractGroup.add(axisLines);
}

function createTheEye() {
  const geo = new THREE.SphereGeometry(0.8, 32, 32);
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  theEye = new THREE.Mesh(geo, mat);

  const pupilGeo = new THREE.SphereGeometry(0.35, 32, 32);
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0xff3300 });
  const pupil = new THREE.Mesh(pupilGeo, pupilMat);
  pupil.position.z = 0.6;
  theEye.add(pupil);

  const map = new THREE.TextureLoader().load( 'https://threejs.org/examples/textures/sprites/glow.png' );
  const material = new THREE.SpriteMaterial( { map: map, color: 0xffaa00, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending } );
  const sprite = new THREE.Sprite( material );
  sprite.scale.set(3, 3, 1);
  theEye.add(sprite);

  theEye.userData = { pupil, sprite };
  scene.add(theEye);
}

function createGalaxy() {
  const starGeo = new THREE.BufferGeometry();
  const count = 4000;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 50 + Math.random() * 100;
    const theta = i * 0.05;
    const spread = (Math.random() - 0.5) * 20;
    pos[i*3]   = r * Math.cos(theta);
    pos[i*3+1] = spread;
    pos[i*3+2] = r * Math.sin(theta);
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xaa5500, size: 0.6, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending
  });
  stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);
  scene.fog = new THREE.FogExp2(0x020100, 0.0025);
}

function createRitualCircle() {
  const geo = new THREE.BufferGeometry();
  const count = 1200;
  const pos = new Float32Array(count * 3);
  const sizes = new Float32Array(count);

  for(let i=0; i<count; i++) {
    const ring = i % 3;
    let r, theta;
    if (ring === 0) r = 10 + Math.random() * 0.5;
    else if (ring === 1) r = 18 + Math.random() * 1.0;
    else r = 28 + Math.random() * 2.0;
    theta = Math.random() * Math.PI * 2;
    pos[i*3] = r * Math.cos(theta);
    pos[i*3+1] = -6;
    pos[i*3+2] = r * Math.sin(theta);
    sizes[i] = 1.0 + Math.random();
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(0xffaa33) }, time: { value: 0 } },
    vertexShader: `
      attribute float size; varying float vAlpha; uniform float time;
      void main() {
        vAlpha = 0.5 + 0.5 * sin(time * 2.0 + position.x);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * (150.0 / -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying float vAlpha; uniform vec3 color;
      void main() {
        if (length(gl_PointCoord - vec2(0.5)) > 0.5) discard;
        gl_FragColor = vec4(color, vAlpha * 0.6);
      }
    `,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
  });
  ritualRing = new THREE.Points(geo, mat);
  scene.add(ritualRing);
}

function createMidCage() {
  const geo = new THREE.IcosahedronGeometry(5, 1);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x880000, wireframe: true, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending
  });
  midCage = new THREE.Mesh(geo, mat);
  scene.add(midCage);
}

function createTrebleDust() {
  const geo = new THREE.BufferGeometry();
  const count = 1000;
  const pos = new Float32Array(count * 3);
  for(let i=0; i<count; i++) {
    const r = 3 + Math.random() * 10;
    const theta = Math.random() * Math.PI * 2;
    const y = (Math.random() - 0.5) * 12;
    pos[i*3] = Math.cos(theta) * r;
    pos[i*3+1] = y;
    pos[i*3+2] = Math.sin(theta) * r;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xffffff, size: 0.2, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending
  });
  trebleDust = new THREE.Points(geo, mat);
  scene.add(trebleDust);
}

function createTheGrid() {
  const geo = new THREE.PlaneGeometry(120, 120, 60, 60); 

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0.0 },
      audioIntensity: { value: 0.0 }, 
      baseColor: { value: new THREE.Color(0x00aaff) },
      masterHue: { value: 0.0 } 
    },
    vertexShader: `
      uniform float time;
      uniform float audioIntensity;
      varying vec3 vColor;
      uniform float masterHue;

      vec3 hsv2rgb(vec3 c) {
          vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
          vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
          return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
      }

      void main() {
        float distortion = sin(position.x * 0.4 + time * 1.5) * 0.5;
        distortion += sin(position.y * 0.4 + time * 1.5) * 0.5;
        
        vec3 displacedPosition = position;
        displacedPosition.z += distortion * audioIntensity * 5.0; 
        displacedPosition.z += audioIntensity * 1.5; 
        
        vec4 mvPosition = modelViewMatrix * vec4(displacedPosition, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        float brightness = 0.05 + audioIntensity * 0.2;
        vColor = hsv2rgb(vec3(masterHue, 1.0, brightness));
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor, 0.8);
      }
    `,
    wireframe: true, 
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  theGrid = new THREE.Mesh(geo, mat);
  theGrid.rotation.x = Math.PI / 2;
  theGrid.position.y = -7;
  scene.add(theGrid);
}


function rebuild() {
  if (tesseractGroup) scene.remove(tesseractGroup);
  tesseractGroup = new THREE.Group();
  scene.add(tesseractGroup);
  createTesseract();
  createSolidTesseract();
  createAxes();
  edges.forEach(() => {
    const geo = new THREE.BufferGeometry();
    const mat = new THREE.LineBasicMaterial({ vertexColors: true });
    tesseractGroup.add(new THREE.Line(geo, mat));
  });
  const pGeo = new THREE.BufferGeometry();
  const pos = new Float32Array(48);
  const col = new Float32Array(48);
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pMat = new THREE.PointsMaterial({
    size: 0.5, vertexColors: true, transparent: true, opacity: 1.0, blending: THREE.AdditiveBlending
  });
  particleSystem = new THREE.Points(pGeo, pMat);
  tesseractGroup.add(particleSystem);
}
// ... (4D LOGIIKKA, VISUALS, REBUILD - Osa tähän asti) ...

// --- AUDIO & SPECTRUM ---
function initSpectrumCanvas() {
  spectrumCanvas = document.getElementById('spectrumCanvas');
  if (spectrumCanvas) {
    spectrumCanvas.style.display = 'block';
    ctx = spectrumCanvas.getContext('2d');
    const resize = () => { spectrumCanvas.width = window.innerWidth; spectrumCanvas.height = 50; }; 
    resize(); window.addEventListener('resize', resize);
  }
}

function drawSpectrum() {
  if (!ctx || !dataArray || !isPlaying) { ctx.clearRect(0,0, spectrumCanvas.width, spectrumCanvas.height); return; }
  const w = spectrumCanvas.width, h = spectrumCanvas.height;
  ctx.clearRect(0, 0, w, h);
  const barWidth = w / 100;
  
  const color = new THREE.Color().setHSL(masterHue, 1.0, 0.7);
  const color2 = new THREE.Color().setHSL((masterHue + 0.1) % 1, 1.0, 0.4);

  for (let i = 0; i < 100; i++) {
    const val = dataArray[i * 4] || 0;
    const height = (val / 255) * h;
    
    const gradient = ctx.createLinearGradient(0, h - height, 0, h);
    gradient.addColorStop(0, `#${color.getHexString()}`);
    gradient.addColorStop(0.6, `#${color2.getHexString()}`);
    gradient.addColorStop(1, '#000000');
    ctx.fillStyle = gradient;
    ctx.fillRect(i * barWidth, h - height, barWidth - 3, height);
  }
}

function calculateBPM(now) {
  if (lastBeat > 0) {
    const diff = now - lastBeat;
    if (diff > 300 && diff < 1500) {
      beatTimes.push(diff);
      if (beatTimes.length > 10) beatTimes.shift();

      const avgDiff = beatTimes.reduce((a, b) => a + b, 0) / beatTimes.length;
      const rawBpm = 60000 / avgDiff;

      if (bpm === 0) bpm = rawBpm;
      else bpm = THREE.MathUtils.lerp(bpm, rawBpm, 0.1);

      const bpmElement = document.getElementById('bpmValue');
      if (bpmElement) bpmElement.textContent = Math.round(bpm);
    }
  }
  lastBeat = now;
}

function updateAudio() {
  if (!analyser || !isPlaying) return false;
  analyser.getByteFrequencyData(dataArray);
  const now = performance.now();
  const freqPerBin = audioContext.sampleRate / analyser.fftSize;

  const bassStart = Math.floor(20 / freqPerBin);
  const bassEnd   = Math.floor(180 / freqPerBin);
  let bassEnergy = 0;
  for (let i = bassStart; i < bassEnd; i++) bassEnergy += dataArray[i];
  bassEnergy /= (bassEnd - bassStart);
  bass = THREE.MathUtils.lerp(bass, bassEnergy / 255, 0.3);

  const midStart = Math.floor(250 / freqPerBin), midEnd = Math.floor(2500 / freqPerBin);
  let midEnergy = 0; for (let i = midStart; i < midEnd; i++) midEnergy += dataArray[i];
  mid = (midEnergy / (midEnd - midStart)) / 255;

  const trebStart = Math.floor(3000 / freqPerBin), trebEnd = Math.min(Math.floor(12000 / freqPerBin), dataArray.length);
  let trebEnergy = 0; for (let i = trebStart; i < trebEnd; i++) trebEnergy += dataArray[i];
  treble = (trebEnergy / (trebEnd - trebStart)) / 255;

  const kick = bassEnergy > bassThreshold && (now - lastPeakTime) > peakCooldown;
  if (kick) {
    calculateBPM(now);
    lastPeakTime = now;
  }

  let total = 0; for (let i = 0; i < 300; i++) total += dataArray[i] || 0;
  volume = total / 300 / 255;

  document.getElementById('bassBar').style.width = (bass * 100) + '%';
  document.getElementById('midBar').style.width = (mid * 100) + '%';
  document.getElementById('trebleBar').style.width = (treble * 100) + '%';
  document.getElementById('volumeBar').style.width = (volume * 100) + '%';
  document.getElementById('bassLevel').textContent = Math.round(bass * 100) + '%';
  document.getElementById('midLevel').textContent = Math.round(mid * 100) + '%';
  document.getElementById('trebleLevel').textContent = Math.round(treble * 100) + '%';
  document.getElementById('volumeLevel').textContent = Math.round(volume * 100) + '%';

  drawSpectrum();
  return kick;
}

function fadeAudio(oldAudio, durationMs, callback) {
    if (!oldAudio) return callback();
    const startVolume = oldAudio.volume;
    const startTime = performance.now();

    function fadeOut() {
        const timeElapsed = performance.now() - startTime;
        const remainingVolume = 1 - (timeElapsed / durationMs);
        
        if (remainingVolume <= 0) {
            oldAudio.volume = 0;
            oldAudio.pause();
            if (callback) callback();
        } else {
            oldAudio.volume = Math.max(0, startVolume * remainingVolume);
            requestAnimationFrame(fadeOut);
        }
    }
    fadeOut();
}

// UUSI FUNKTIO: Yleinen audion alustus
function setupAudio(url, name, isBlobUrl) { // LISÄTTY: isBlobUrl parametri
    if (audio) { audio.src = ""; audio = null; } 

    // Vapautetaan edellinen blob-URL, jos sellainen oli käytössä
    if (isBlobUrl && audio && audio.src.startsWith('blob:')) {
        URL.revokeObjectURL(audio.src);
    }
    
    audio = new Audio(url); 
    audio.loop = true; 
    audio.volume = currentVolume;
    
    if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
    
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.85;
    const source = audioContext.createMediaElementSource(audio);
    source.connect(analyser); analyser.connect(audioContext.destination);
    dataArray = new Uint8Array(analyser.frequencyBinCount);
    
    document.getElementById('trackName').textContent = name;
    isPlaying = false; 
    updatePlayPauseButtons();
    beatTimes = []; bpm = 0; lastBeat = 0;
    const bpmElement = document.getElementById('bpmValue');
    if (bpmElement) bpmElement.textContent = "---";
    
    // Yritä käynnistää toisto
    audioContext.resume().then(() => { 
        audio.play().catch(e => console.log("Audio play failed, waiting for user gesture:", e));
        isPlaying = true;
        updatePlayPauseButtons();
    });
}

function loadDefaultAudio() {
    // isBlobUrl on false, koska kyseessä on suora tiedostonimi
    setupAudio(DEFAULT_AUDIO_URL, DEFAULT_AUDIO_NAME, false); 
}

// MUUTETTU: loadNewAudio lähettää nyt tiedon siitä, että kyseessä on blob-URL
function loadNewAudio(file) {
  const url = URL.createObjectURL(file);
  // Kutsu fadeAudio, ja lataa uusi audio vasta kun vanha on fadettu
  fadeAudio(audio, 1000, () => {
    // isBlobUrl on true, koska kyseessä on juuri luotu blob-URL
    setupAudio(url, file.name, true); 
  });
}


document.getElementById('audioFile').addEventListener('change', e => { if (e.target.files[0]) loadNewAudio(e.target.files[0]); });
document.getElementById('loadDefaultBtn').addEventListener('click', loadDefaultAudio);
document.getElementById('volumeSlider').addEventListener('input', e => { currentVolume = e.target.value; if (audio) audio.volume = currentVolume; });
document.getElementById('playBtn').addEventListener('click', () => { if (!audio || isPlaying) return; audioContext.resume().then(() => { audio.play(); isPlaying = true; updatePlayPauseButtons(); }); });
document.getElementById('pauseBtn').addEventListener('click', () => { if (audio && isPlaying) { audio.pause(); isPlaying = false; updatePlayPauseButtons(); } });
function updatePlayPauseButtons() {
  document.getElementById('playBtn').style.opacity = isPlaying ? '0.5' : '1';
  document.getElementById('pauseBtn').style.opacity = isPlaying ? '1' : '0.5';
}

// --- UI HELPERS & INIT & ANIMATE (Ei muutoksia) ---
function updateMatrixUI(xw, yw, zw) {
  const format = (n) => (n < 0 ? "" : " ") + n.toFixed(3);
  const cx = Math.cos(xw), sx = Math.sin(xw);
  const cy = Math.cos(yw), sy = Math.sin(yw);
  const cz = Math.cos(zw), sz = Math.sin(zw);

  const matrixStr = `
[ ${format(cx)}  ${format(-sx)}  ${format(0.0)}  ${format(0.0)} ]
[ ${format(sx*cy)}  ${format(cx*cy)}  ${format(-sy)}  ${format(0.0)} ]
[ ${format(sy*cz)}  ${format(sy*sz)}  ${format(cy)}  ${format(0.0)} ]
[ ${format(0.0)}  ${format(0.0)}  ${format(0.0)}  ${format(1.0)} ]
  `;
  const matrixContent = document.getElementById('matrixContent');
  if (matrixContent) matrixContent.textContent = matrixStr;

  const bpmColor = new THREE.Color().setHSL(masterHue, 1.0, 0.7 + bass * 0.3);
  const bpmElement = document.getElementById('bpmValue');
  if (bpmElement) {
    bpmElement.style.color = `#${bpmColor.getHexString()}`;
    bpmElement.style.textShadow = `0 0 10px #${bpmColor.getHexString()}, 0 0 20px rgba(${Math.round(bpmColor.r*255)}, ${Math.round(bpmColor.g*255)}, ${Math.round(bpmColor.b*255)}, 0.4)`;
  }
}

// --- INIT & ANIMATE ---

function init() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020100);

  camera = new THREE.PerspectiveCamera(params.initialFOV, window.innerWidth/window.innerHeight, 0.1, 1000);
  camera.position.set(5, 6, 8);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(window.devicePixelRatio);
  document.body.appendChild(renderer.domElement);

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), params.bloomStrength, 0.4, 0.9);
  composer.addPass(bloom);
  
  caPass = new ShaderPass(ChromaticAberrationShader);
  caPass.renderToScreen = true;
  composer.addPass(caPass);

  new OrbitControls(camera, renderer.domElement);

  createGalaxy();
  createRitualCircle();
  createMidCage();
  createTrebleDust();
  createTheEye(); 
  createTheGrid();
  initSpectrumCanvas(); 
  rebuild();

  stats.fpsElement = document.getElementById('fpsDisplay');

  animate();
}

function animate() {
  requestAnimationFrame(animate);
  const kick = updateAudio();
  const time = performance.now() * 0.001;

  // UUSI: GLOBAALIN VÄRIN PÄIVITYS JA CSS-MUUTTUJIEN ASETUS
  masterHue = (masterHue + (0.00005 + mid * 0.0008)) % 1;
  const masterColor = new THREE.Color().setHSL(masterHue, 1.0, 0.6);
  const root = document.documentElement;
  root.style.setProperty('--master-color-hex', `#${masterColor.getHexString()}`);
  root.style.setProperty('--master-color-rgb', `${Math.round(masterColor.r*255)}, ${Math.round(masterColor.g*255)}, ${Math.round(masterColor.b*255)}`);

  const backgroundColor = new THREE.Color().setHSL(masterHue, 0.8, 0.02);
  scene.background.set(backgroundColor);
  scene.fog.color.set(backgroundColor);

  // KAMERAN PULSSI
  const baseFOV = params.initialFOV;
  const targetFOV = baseFOV - (kick ? 5 : 0) - bass * 3;
  camera.fov = THREE.MathUtils.lerp(camera.fov, targetFOV, 0.1);
  camera.updateProjectionMatrix();

  // TESSERAKTIN ROTATOINTI JA SHEAR
  const speed = params.rotSpeed + bass * 0.06;
  angles.xw += speed; angles.yw += speed * 0.77; angles.zw += speed * 0.55;
  shearVector.set(Math.sin(time*0.5), Math.cos(time*0.3), Math.sin(time*0.7), Math.cos(time*0.9)).normalize();


  // 4D LASKENTA ja GEOMETRIAN VÄÄRISTYMÄ (Noise)
  let transformedVertices = vertices4D.map(v => {
    const noise = noiseOffset(v, time, mid);
    const v_distorted = v.clone().add(noise);

    let p = rotate4D(rotate4D(rotate4D(v_distorted, angles.xw, 'xw'), angles.yw, 'yw'), angles.zw, 'zw');
    const dot = p.x * shearVector.x + p.y * shearVector.y + p.z * shearVector.z + p.w * shearVector.w;
    p.addScaledVector(shearVector, dot * (bass * 1.5));
    return p;
  });

  let pulse = 1 + bass * 0.8;
  if (kick) pulse += 0.3;
  tesseractGroup.scale.setScalar(pulse);

  // SOLID LAYER PÄIVITYS
  if (solidTesseract) {
    const targetOpacity = THREE.MathUtils.lerp(0.01, 0.25, volume);
    solidTesseract.material.opacity = THREE.MathUtils.lerp(solidTesseract.material.opacity, targetOpacity, 0.1);
    const solidHue = (masterHue + 0.5) % 1;
    solidTesseract.material.color.setHSL(solidHue, 0.8, 0.5 + bass * 0.5);
    solidTesseract.rotation.y += speed * 0.5;
    solidTesseract.rotation.x -= speed * 0.2;
  }

  // CHROMATIC ABERRATION PÄIVITYS
  if (caPass) {
    const caTarget = THREE.MathUtils.lerp(0.001, 0.02, treble);
    const caFinal = kick ? 0.05 : caTarget;
    caPass.uniforms.amount.value = THREE.MathUtils.lerp(caPass.uniforms.amount.value, caFinal, 0.15);
  }

  // RUUDUKON PÄIVITYS
  if (theGrid) {
    const intensity = THREE.MathUtils.lerp(mid, mid + volume * 0.5, 0.5);
    theGrid.material.uniforms.time.value = time;
    theGrid.material.uniforms.audioIntensity.value = intensity;
    theGrid.material.uniforms.masterHue.value = masterHue;
  }

  // --- MUUT PÄIVITYKSET --- (Eye, Ring, Cage, Dust, Bloom jne.)
  if (theEye) {
    theEye.lookAt(camera.position);
    const eyeScale = 1.0 + (bass * 0.5) + (mid * 0.2);
    theEye.scale.setScalar(THREE.MathUtils.lerp(theEye.scale.x, eyeScale, 0.15));

    const pupilScale = 0.5 + bass * 0.8;
    theEye.userData.pupil.scale.setScalar(pupilScale);
    const spriteScale = 2.5 + bass * 1.5;
    theEye.userData.sprite.scale.set(spriteScale, spriteScale, 1);
    theEye.userData.sprite.material.opacity = 0.5 + bass * 0.5;
    theEye.userData.pupil.material.color.setHSL((masterHue + 0.05) % 1, 1.0, 0.5);
    theEye.userData.sprite.material.color.setHSL(masterHue, 1.0, 0.8);
  }

  if (ritualRing) {
    ritualRing.rotation.y = time * 0.1;
    ritualRing.material.uniforms.time.value = time;
    const ringColor = new THREE.Color().setHSL((masterHue + 0.1) % 1, 1.0, 0.5 + bass * 0.2);
    ritualRing.material.uniforms.color.value = ringColor;
  }
  if (midCage) {
    midCage.scale.setScalar(1.0 + mid * 1.2);
    midCage.rotation.y += 0.002 + mid * 0.04;
    const hue = masterHue;
    midCage.material.color.setHSL(hue, 1.0, 0.2 + mid * 0.8);
    midCage.material.opacity = 0.05 + mid * 0.5;
  }
  if (trebleDust) {
    trebleDust.rotation.y -= 0.005 + treble * 0.2;
    trebleDust.scale.setScalar(1 + treble);
    trebleDust.material.opacity = 0.2 + treble * 0.8;
    trebleDust.material.color.setHSL((masterHue + 0.2) % 1, 1.0, 0.5 + treble * 0.5);
  }

  let targetBloom = params.bloomStrength + bass * 2.0;
  if (kick) targetBloom += 1.5;
  composer.passes[1].strength = THREE.MathUtils.lerp(composer.passes[1].strength || 1.5, targetBloom, 0.15);

  const baseHue = masterHue;
  tesseractGroup.children.forEach((child, i) => {
    // Tesseraktin linjat
    if (child instanceof THREE.Line && i < edges.length) {
      const [a,b] = edges[i];
      const p1 = project4DTo3D(transformedVertices[a]);
      const p2 = project4DTo3D(transformedVertices[b]);
      child.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([p1.x,p1.y,p1.z,p2.x,p2.y,p2.z]), 3));

      const light = 0.3 + volume * 0.5 + treble * 0.2;
      const c = new THREE.Color().setHSL(baseHue, 1.0, light);
      const colors = new Float32Array(6);
      for (let j=0; j<6; j++) colors[j] = [c.r,c.g,c.b][j%3];
      child.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      child.geometry.attributes.position.needsUpdate = true;
      child.geometry.attributes.color.needsUpdate = true;
    }
  });

  // Tesseraktin pisteet
  if (particleSystem) {
    const pos = particleSystem.geometry.attributes.position.array;
    const col = particleSystem.geometry.attributes.color.array;
    transformedVertices.forEach((v,i) => {
      const p = project4DTo3D(v);
      pos[i*3]=p.x; pos[i*3+1]=p.y; pos[i*3+2]=p.z;
      const hue = (baseHue + i*0.08 + mid*2) % 1;
      const brightness = THREE.MathUtils.lerp(0.5, 0.85, treble * 0.8 + bass * 0.2);
      const c = new THREE.Color().setHSL(hue, 1, brightness);
      col[i*3]=c.r; col[i*3+1]=c.g; col[i*3+2]=c.b;
    });
    particleSystem.geometry.attributes.position.needsUpdate = true;
    particleSystem.geometry.attributes.color.needsUpdate = true;
  }
  if (stars) stars.rotation.y += 0.00005;

  // Akselien pituuksien laskenta ja UI-päivitys
  const axes = [new THREE.Vector4(params.size/2,0,0,0), new THREE.Vector4(0,params.size/2,0,0), new THREE.Vector4(0,0,params.size/2,0), new THREE.Vector4(0,0,0,params.size/2)].map(a => rotate4D(rotate4D(rotate4D(a, angles.xw, 'xw'), angles.yw, 'yw'), angles.zw, 'zw')).map(project4DTo3D);
  ['lenX','lenY','lenZ','lenW'].forEach((id,i) => {
    const el = document.getElementById(id);
    if (el) el.textContent = axes[i].length().toFixed(3);
  });

  // UI PÄIVITYS
  updateMatrixUI(angles.xw, angles.yw, angles.zw);
  
  // UUSI: FPS päivitys
  stats.update();

  composer.render();
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);

  if (spectrumCanvas) {
    spectrumCanvas.width = window.innerWidth;
  }
});

window.onload = init;