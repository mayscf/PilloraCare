import * as THREE from 'three';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export interface TextureBundle {
  brickRed: THREE.CanvasTexture;
  brickDark: THREE.CanvasTexture;
  brickBump: THREE.CanvasTexture;
  asphalt: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  alleyPaver: THREE.CanvasTexture;
  concrete: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  crate: THREE.CanvasTexture;
  metalCrate: THREE.CanvasTexture;
  dumpsterMetal: THREE.CanvasTexture;
  fabricBump: THREE.CanvasTexture;
  windowFacade: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): TextureBundle {
  const created: THREE.Texture[] = [];
  const register = (tex: THREE.CanvasTexture, isColor: boolean, repeatX = 1, repeatY = 1) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = maxAnisotropy;
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    created.push(tex);
    return tex;
  };

  // 1. Aged Chicago Red-Brown Terracotta Brick + Deep Mortar Bump Map
  const [bCanvas, bCtx] = makeCanvas(512, 512);
  const [bumpCanvas, bumpCtx] = makeCanvas(512, 512);
  bCtx.fillStyle = '#473c38';
  bCtx.fillRect(0, 0, 512, 512);
  bumpCtx.fillStyle = '#383838';
  bumpCtx.fillRect(0, 0, 512, 512);

  const rows = 16;
  const cols = 8;
  const rowH = 512 / rows;
  const colW = 512 / cols;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset;
      const y = r * rowH;
      const seed = Math.sin(r * 19.3 + c * 7.7) * 43758.5453;
      const frac = seed - Math.floor(seed);
      const red = Math.floor(104 + frac * 48);
      const green = Math.floor(48 + frac * 24);
      const blue = Math.floor(38 + frac * 18);
      bCtx.fillStyle = `rgb(${red},${green},${blue})`;
      bCtx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);

      bCtx.fillStyle = `rgba(18, 12, 10, ${0.08 + frac * 0.14})`;
      bCtx.fillRect(x + 2, y + rowH * 0.52, colW - 4, rowH * 0.44);

      // Highlight top lip of weathered brick
      bCtx.fillStyle = `rgba(255, 190, 145, ${0.04 + frac * 0.05})`;
      bCtx.fillRect(x + 2, y + 2, colW - 4, 3);

      const bVal = Math.floor(180 + frac * 65);
      bumpCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bumpCtx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
    }
  }
  for (let i = 0; i < 22; i++) {
    const gx = (i * 37) % 512;
    const grad = bCtx.createLinearGradient(gx, 0, gx, 512);
    grad.addColorStop(0, 'rgba(15,12,12,0.28)');
    grad.addColorStop(0.45, 'rgba(15,12,12,0.04)');
    grad.addColorStop(1, 'rgba(15,12,12,0.3)');
    bCtx.fillStyle = grad;
    bCtx.fillRect(gx, 0, 16, 512);
  }
  const brickRed = register(new THREE.CanvasTexture(bCanvas), true, 2, 2);
  const brickBump = register(new THREE.CanvasTexture(bumpCanvas), false, 2, 2);

  // 2. Dark Industrial Charcoal Brick
  const [bdCanvas, bdCtx] = makeCanvas(512, 512);
  bdCtx.fillStyle = '#24252a';
  bdCtx.fillRect(0, 0, 512, 512);
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset;
      const y = r * rowH;
      const frac = Math.abs(Math.sin(r * 11.1 + c * 23.7));
      const v = Math.floor(44 + frac * 26);
      bdCtx.fillStyle = `rgb(${v + 6},${v + 2},${v - 2})`;
      bdCtx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
    }
  }
  const brickDark = register(new THREE.CanvasTexture(bdCanvas), true, 2, 2);

  // 3. Damp Chicago Asphalt Street + Roughness Puddle Sheen Map
  const [aCanvas, aCtx] = makeCanvas(512, 512);
  const [arCanvas, arCtx] = makeCanvas(512, 512);
  aCtx.fillStyle = '#202126';
  aCtx.fillRect(0, 0, 512, 512);
  arCtx.fillStyle = '#c8c8c8'; // rough dry asphalt base
  arCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 8500; i++) {
    const x = (i * 97) % 512;
    const y = (i * 53 + Math.floor(i / 512) * 19) % 512;
    const s = 24 + ((i * 13) % 28);
    aCtx.fillStyle = `rgb(${s},${s},${s + 4})`;
    aCtx.fillRect(x, y, 2, 2);
  }
  // Subtle damp tire-track & puddle patches reflecting sunset light
  for (let p = 0; p < 7; p++) {
    const px = ((p * 113) % 420) + 45;
    const py = ((p * 179) % 420) + 45;
    const pr = 46 + (p % 3) * 24;
    const g = arCtx.createRadialGradient(px, py, 6, px, py, pr);
    g.addColorStop(0, 'rgba(38, 38, 38, 0.92)'); // slick low roughness
    g.addColorStop(1, 'rgba(200, 200, 200, 0)');
    arCtx.fillStyle = g;
    arCtx.beginPath();
    arCtx.arc(px, py, pr, 0, Math.PI * 2);
    arCtx.fill();

    aCtx.fillStyle = 'rgba(12, 13, 18, 0.24)';
    aCtx.beginPath();
    aCtx.arc(px, py, pr * 0.85, 0, Math.PI * 2);
    aCtx.fill();
  }
  const asphalt = register(new THREE.CanvasTexture(aCanvas), true, 8, 8);
  const asphaltRoughness = register(new THREE.CanvasTexture(arCanvas), false, 8, 8);

  // 4. Alley Concrete & Courtyard Slabs
  const [pCanvas, pCtx] = makeCanvas(512, 512);
  pCtx.fillStyle = '#33312f';
  pCtx.fillRect(0, 0, 512, 512);
  const grid = 4;
  const cell = 512 / grid;
  for (let gx = 0; gx < grid; gx++) {
    for (let gy = 0; gy < grid; gy++) {
      const shade = 52 + ((gx * 7 + gy * 13) % 16);
      pCtx.fillStyle = `rgb(${shade + 3},${shade + 1},${shade - 2})`;
      pCtx.fillRect(gx * cell + 3, gy * cell + 3, cell - 6, cell - 6);
    }
  }
  for (let i = 0; i < 3200; i++) {
    const x = (i * 71) % 512;
    const y = (i * 113) % 512;
    pCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
    pCtx.fillRect(x, y, 2, 2);
  }
  const alleyPaver = register(new THREE.CanvasTexture(pCanvas), true, 12, 12);

  // 5. Poured Architectural Concrete & Bump Map (Sidewalks / Jersey Barriers)
  const [coCanvas, coCtx] = makeCanvas(512, 512);
  const [cobCanvas, cobCtx] = makeCanvas(512, 512);
  coCtx.fillStyle = '#5a5753';
  coCtx.fillRect(0, 0, 512, 512);
  cobCtx.fillStyle = '#888888';
  cobCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4500; i++) {
    const x = (i * 61) % 512;
    const y = (i * 89) % 512;
    const v = 74 + ((i * 17) % 34);
    coCtx.fillStyle = `rgb(${v + 2},${v},${v - 3})`;
    coCtx.fillRect(x, y, 2, 2);
    const bv = 110 + ((i * 23) % 55);
    cobCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    cobCtx.fillRect(x, y, 2, 2);
  }
  // Expansion joints
  coCtx.fillStyle = '#33312e';
  cobCtx.fillStyle = '#222222';
  for (let j = 0; j < 4; j++) {
    coCtx.fillRect(j * 128, 0, 4, 512);
    cobCtx.fillRect(j * 128, 0, 4, 512);
    coCtx.fillRect(0, j * 128, 512, 4);
    cobCtx.fillRect(0, j * 128, 512, 4);
  }
  const concrete = register(new THREE.CanvasTexture(coCanvas), true, 6, 2);
  const concreteBump = register(new THREE.CanvasTexture(cobCanvas), false, 6, 2);

  // 6. Tactical Timber Cargo Crate
  const [cCanvas, cCtx] = makeCanvas(256, 256);
  cCtx.fillStyle = '#5c4a38';
  cCtx.fillRect(0, 0, 256, 256);
  cCtx.strokeStyle = '#36291e';
  cCtx.lineWidth = 14;
  cCtx.strokeRect(7, 7, 242, 242);
  cCtx.lineWidth = 8;
  cCtx.beginPath();
  cCtx.moveTo(12, 12);
  cCtx.lineTo(244, 244);
  cCtx.stroke();
  for (let i = 0; i < 8; i++) {
    cCtx.fillStyle = 'rgba(0,0,0,0.14)';
    cCtx.fillRect(16, 24 + i * 28, 224, 3);
  }
  cCtx.fillStyle = '#d49a45';
  cCtx.font = 'bold 20px monospace';
  cCtx.fillText('CHI-LOG 04', 64, 134);
  const crate = register(new THREE.CanvasTexture(cCanvas), true, 1, 1);

  // 7. Brushed Corrugated Metal Crate / Container
  const [mcCanvas, mcCtx] = makeCanvas(256, 256);
  mcCtx.fillStyle = '#363c46';
  mcCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    mcCtx.fillStyle = 'rgba(255,255,255,0.06)';
    mcCtx.fillRect(x, 0, 6, 256);
    mcCtx.fillStyle = 'rgba(0,0,0,0.22)';
    mcCtx.fillRect(x + 8, 0, 6, 256);
  }
  mcCtx.strokeStyle = '#20242c';
  mcCtx.lineWidth = 12;
  mcCtx.strokeRect(6, 6, 244, 244);
  mcCtx.fillStyle = '#9aa3af';
  for (let r = 18; r < 245; r += 36) {
    mcCtx.fillRect(r, 10, 4, 4);
    mcCtx.fillRect(r, 242, 4, 4);
  }
  const metalCrate = register(new THREE.CanvasTexture(mcCanvas), true, 1, 1);

  // 8. Industrial Dumpster Painted Steel
  const [dmCanvas, dmCtx] = makeCanvas(256, 256);
  dmCtx.fillStyle = '#1d382f';
  dmCtx.fillRect(0, 0, 256, 256);
  for (let x = 16; x < 256; x += 32) {
    dmCtx.fillStyle = 'rgba(0,0,0,0.24)';
    dmCtx.fillRect(x, 20, 10, 216);
    dmCtx.fillStyle = 'rgba(255,255,255,0.05)';
    dmCtx.fillRect(x + 10, 20, 4, 216);
  }
  dmCtx.strokeStyle = '#12221c';
  dmCtx.lineWidth = 10;
  dmCtx.strokeRect(5, 5, 246, 246);
  const dumpsterMetal = register(new THREE.CanvasTexture(dmCanvas), true, 1, 1);

  // 9. Micro-Weave Fabric Bump Map (Tailored Coat / Trousers)
  const [fbCanvas, fbCtx] = makeCanvas(128, 128);
  fbCtx.fillStyle = '#808080';
  fbCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const v = (x + y) % 4 === 0 ? 155 : 105;
      fbCtx.fillStyle = `rgb(${v},${v},${v})`;
      fbCtx.fillRect(x, y, 2, 2);
    }
  }
  const fabricBump = register(new THREE.CanvasTexture(fbCanvas), false, 4, 4);

  // 10. Chicago Sunset Window Facade (Dark + Warm Amber Lit Windows)
  const [wCanvas, wCtx] = makeCanvas(512, 512);
  wCtx.fillStyle = '#3b241d';
  wCtx.fillRect(0, 0, 512, 512);
  const wCols = 4;
  const wRows = 4;
  const padX = 22;
  const padY = 20;
  const cellW = 512 / wCols;
  const cellH = 512 / wRows;
  for (let r = 0; r < wRows; r++) {
    for (let c = 0; c < wCols; c++) {
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;
      const lit = (r * 3 + c * 5) % 4 === 0;
      wCtx.fillStyle = '#1b1d22';
      wCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      if (lit) {
        const g = wCtx.createLinearGradient(wx, wy, wx, wy + wh);
        g.addColorStop(0, '#ffd48a');
        g.addColorStop(1, '#d97a2b');
        wCtx.fillStyle = g;
      } else {
        const g = wCtx.createLinearGradient(wx, wy, wx, wy + wh);
        g.addColorStop(0, '#3a4659');
        g.addColorStop(1, '#1d222c');
        wCtx.fillStyle = g;
      }
      wCtx.fillRect(wx, wy, ww, wh);
      wCtx.fillStyle = '#18191e';
      wCtx.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      wCtx.fillRect(wx, wy + wh / 2 - 2, ww, 4);
    }
  }
  const windowFacade = register(new THREE.CanvasTexture(wCanvas), true, 1, 2);

  // 11. Soft Radial Contact Shadow
  const [sCanvas, sCtx] = makeCanvas(128, 128);
  const sGrad = sCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
  sGrad.addColorStop(0, 'rgba(0,0,0,0.72)');
  sGrad.addColorStop(0.6, 'rgba(0,0,0,0.28)');
  sGrad.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(sCanvas);
  created.push(contactShadow);

  return {
    brickRed,
    brickDark,
    brickBump,
    asphalt,
    asphaltRoughness,
    alleyPaver,
    concrete,
    concreteBump,
    crate,
    metalCrate,
    dumpsterMetal,
    fabricBump,
    windowFacade,
    contactShadow,
    dispose: () => {
      created.forEach((t) => t.dispose());
    },
  };
}
