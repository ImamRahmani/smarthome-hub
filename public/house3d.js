/**
 * NexHome — Architectural 3D Smart Home Digital Twin (house3d.js)
 * Rendering PBR (PMREM Studio Environment, Bump/Roughness Maps, MeshPhysicalMaterial)
 * Tanpa wiring/breadboard • Komponen lengkap: 3 Lampu PWM, Kipas DC, Smart Thermostat/DHT22,
 * Pintu Lab, RFID Reader, Bel Pintu, dan ESP32-CAM.
 */

(function (global) {
  'use strict';

  class NexHome3DVisualizer {
    constructor(options) {
      this.hostEl = document.getElementById(options.hostId);
      this.canvasMountEl = document.getElementById(options.canvasMountId);
      this.overlayEl = document.getElementById(options.overlayId);
      this.onAction = options.onAction || (() => {});

      if (!this.hostEl || !this.canvasMountEl || !this.overlayEl || typeof THREE === 'undefined') {
        console.warn('NexHome3DVisualizer: Elemen DOM atau Three.js tidak ditemukan.');
        return;
      }

      this.labelsVisible = true;
      this.roofVisible = true;
      this.doorTargetAngle = 0;
      this.doorCurrentAngle = 0;
      this.fanTargetSpeed = 0;
      this.fanCurrentSpeed = 0;
      this.bellActive = false;
      this.cameraActive = false;
      this.clock = new THREE.Clock();
      this.camLerp = null;

      this.clickables = [];
      this.pins = [];
      this.lampObjects = {};
      this.lastThermoSignature = '';

      this.initScene();
      this.setupStudioEnvironment();
      this.buildArchitecturalHouse();
      this.createDynamicPins();
      this.bindInteractions();
      this.observeResize();
      this.animate();
    }

    // --- 1. Scene, Camera, Renderer, Shadow Setup ---
    initScene() {
      this.scene = new THREE.Scene();

      const w = this.hostEl.clientWidth || 640;
      const h = this.hostEl.clientHeight || 390;

      this.camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 60);
      this.camera.position.set(-4.35, 3.05, 5.15);

      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance'
      });
      this.renderer.setSize(w, h);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.outputEncoding = THREE.sRGBEncoding;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.05;

      this.canvasMountEl.innerHTML = '';
      this.canvasMountEl.appendChild(this.renderer.domElement);

      this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.065;
      this.controls.target.set(0.0, 1.28, 0.0);
      this.controls.minDistance = 2.4;
      this.controls.maxDistance = 11.5;
      this.controls.maxPolarAngle = Math.PI / 2 - 0.03;

      this.controls.addEventListener('start', () => {
        this.camLerp = null;
      });

      // Pencahayaan Arsitektural (Key + Fill + Rim)
      const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.48);
      hemi.position.set(0, 10, 0);
      this.scene.add(hemi);

      const sunKey = new THREE.DirectionalLight(0xfff5e8, 1.05);
      sunKey.position.set(-5.5, 8.2, 6.0);
      sunKey.castShadow = true;
      sunKey.shadow.mapSize.width = 2048;
      sunKey.shadow.mapSize.height = 2048;
      sunKey.shadow.camera.near = 1;
      sunKey.shadow.camera.far = 24;
      sunKey.shadow.camera.left = -4.5;
      sunKey.shadow.camera.right = 4.5;
      sunKey.shadow.camera.top = 4.5;
      sunKey.shadow.camera.bottom = -4.5;
      sunKey.shadow.bias = -0.0005;
      sunKey.shadow.normalBias = 0.025;
      this.scene.add(sunKey);

      const coolRim = new THREE.DirectionalLight(0x7dd3fc, 0.35);
      coolRim.position.set(5.5, 4.0, -5.0);
      this.scene.add(coolRim);
    }

    // --- 2. Procedural Studio IBL (Kunci agar material tidak terlihat kartun) ---
    setupStudioEnvironment() {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x0f172a);

      // Softbox studio virtual untuk pantulan realistis di kaca & logam
      const makeLightPanel = (w, h, color, intensity, pos, rot) => {
        const mat = new THREE.MeshBasicMaterial({ color });
        mat.color.multiplyScalar(intensity);
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
        mesh.position.set(pos[0], pos[1], pos[2]);
        mesh.rotation.set(rot[0], rot[1], rot[2]);
        envScene.add(mesh);
      };

      makeLightPanel(10, 10, 0xffffff, 2.2, [0, 7, 0], [Math.PI / 2, 0, 0]);
      makeLightPanel(8, 5, 0xfff1dc, 1.8, [-7, 3, 4], [0, Math.PI / 2.6, 0]);
      makeLightPanel(8, 5, 0x93c5fd, 1.4, [7, 2.5, -3], [0, -Math.PI / 2.2, 0]);
      makeLightPanel(6, 4, 0xfde68a, 1.0, [0, 2, 8], [0, Math.PI, 0]);

      const envRT = pmrem.fromScene(envScene, 0.04);
      this.scene.environment = envRT.texture;
      pmrem.dispose();
    }

    // --- 3. Generator Tekstur PBR Prosedural (Plester, Kayu Parket, Beton, Atap) ---
    createPlasterMaterial(baseColor = '#e6e2da', repeat = 2) {
      const size = 256;
      const cAlbedo = document.createElement('canvas');
      const cBump = document.createElement('canvas');
      cAlbedo.width = cBump.width = size;
      cAlbedo.height = cBump.height = size;
      const ctxA = cAlbedo.getContext('2d');
      const ctxB = cBump.getContext('2d');

      ctxA.fillStyle = baseColor;
      ctxA.fillRect(0, 0, size, size);
      ctxB.fillStyle = '#808080';
      ctxB.fillRect(0, 0, size, size);

      for (let i = 0; i < 4500; i++) {
        const x = Math.random() * size;
        const y = Math.random() * size;
        const r = Math.random() * 1.8 + 0.4;
        const v = Math.random() > 0.5 ? 255 : 0;
        ctxA.fillStyle = `rgba(${v},${v},${v},${Math.random() * 0.032})`;
        ctxA.fillRect(x, y, r, r);

        const bv = Math.floor(110 + Math.random() * 36);
        ctxB.fillStyle = `rgb(${bv},${bv},${bv})`;
        ctxB.fillRect(x, y, r, r);
      }

      const map = new THREE.CanvasTexture(cAlbedo);
      const bumpMap = new THREE.CanvasTexture(cBump);
      [map, bumpMap].forEach(t => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(repeat, repeat);
      });
      map.encoding = THREE.sRGBEncoding;

      return new THREE.MeshStandardMaterial({
        map,
        bumpMap,
        bumpScale: 0.012,
        roughness: 0.86,
        metalness: 0.03
      });
    }

    createWoodFloorMaterial() {
      const w = 512, h = 512;
      const cAlbedo = document.createElement('canvas');
      const cBump = document.createElement('canvas');
      cAlbedo.width = cBump.width = w;
      cAlbedo.height = cBump.height = h;
      const ctxA = cAlbedo.getContext('2d');
      const ctxB = cBump.getContext('2d');

      const plankH = 64;
      const tones = ['#8b6240', '#7e5636', '#966b47', '#845b3a', '#754e30'];

      ctxB.fillStyle = '#909090';
      ctxB.fillRect(0, 0, w, h);

      for (let row = 0; row < h / plankH; row++) {
        const y = row * plankH;
        const offset = (row % 2) * 128;
        for (let col = -1; col < 3; col++) {
          const x = col * 256 + offset;
          ctxA.fillStyle = tones[(row * 3 + col + 5) % tones.length];
          ctxA.fillRect(x, y, 256, plankH);

          // Serat kayu halus
          for (let g = 0; g < 26; g++) {
            const gy = y + Math.random() * plankH;
            ctxA.fillStyle = Math.random() > 0.5 ? 'rgba(35,18,6,0.12)' : 'rgba(255,220,180,0.06)';
            ctxA.fillRect(x, gy, 256, 1.5);
          }

          // Nat antar papan parket
          ctxA.strokeStyle = 'rgba(24,14,6,0.55)';
          ctxA.lineWidth = 2;
          ctxA.strokeRect(x, y, 256, plankH);

          ctxB.strokeStyle = '#252525';
          ctxB.lineWidth = 3;
          ctxB.strokeRect(x, y, 256, plankH);
        }
      }

      const map = new THREE.CanvasTexture(cAlbedo);
      const bumpMap = new THREE.CanvasTexture(cBump);
      [map, bumpMap].forEach(t => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(2.4, 2.0);
      });
      map.encoding = THREE.sRGBEncoding;

      return new THREE.MeshStandardMaterial({
        map,
        bumpMap,
        bumpScale: 0.018,
        roughness: 0.42,
        metalness: 0.06
      });
    }

    createRoofMetalMaterial() {
      const size = 256;
      const cA = document.createElement('canvas');
      const cB = document.createElement('canvas');
      cA.width = cB.width = size;
      cA.height = cB.height = size;
      const ctxA = cA.getContext('2d');
      const ctxB = cB.getContext('2d');

      ctxA.fillStyle = '#262d38';
      ctxA.fillRect(0, 0, size, size);
      ctxB.fillStyle = '#777777';
      ctxB.fillRect(0, 0, size, size);

      // Garis standing-seam atap modern
      for (let x = 0; x < size; x += 32) {
        ctxA.fillStyle = '#1b212a';
        ctxA.fillRect(x, 0, 5, size);
        ctxA.fillStyle = '#36404f';
        ctxA.fillRect(x + 5, 0, 2, size);

        ctxB.fillStyle = '#ffffff';
        ctxB.fillRect(x, 0, 5, size);
      }

      const map = new THREE.CanvasTexture(cA);
      const bumpMap = new THREE.CanvasTexture(cB);
      [map, bumpMap].forEach(t => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(3.5, 1.5);
      });
      map.encoding = THREE.sRGBEncoding;

      return new THREE.MeshStandardMaterial({
        map,
        bumpMap,
        bumpScale: 0.03,
        roughness: 0.38,
        metalness: 0.55
      });
    }

    createConcreteBaseMaterial() {
      return this.createPlasterMaterial('#333c48', 3);
    }

    // --- Tekstur Layar Digital Thermostat (Update Real-Time dari MySQL) ---
    // 1. Ganti initThermostatScreenTexture() & redrawThermostatScreen()
    initThermostatScreenTexture() {
      this.thermoCanvas = document.createElement('canvas');
      this.thermoCanvas.width = 256;
      this.thermoCanvas.height = 192;
      this.thermoCtx = this.thermoCanvas.getContext('2d');
      this.thermoScreenTex = new THREE.CanvasTexture(this.thermoCanvas);
      this.thermoScreenTex.encoding = THREE.sRGBEncoding;
      this.redrawThermostatScreen(null, null, '-', false);
    }

    redrawThermostatScreen(temp, hum, mode, isFanOn) {
      const hasData = temp !== null && temp !== undefined && !Number.isNaN(Number(temp));
      const tText = hasData ? `${Number(temp).toFixed(1)}°` : '--.-°';
      const hText = hum !== null && hum !== undefined && !Number.isNaN(Number(hum))
        ? `RH ${Math.round(Number(hum))}%`
        : 'RH --%';
      const modeText = mode || '-';
      const sig = `${tText}|${hText}|${modeText}|${isFanOn}`;
      if (sig === this.lastThermoSignature) return;
      this.lastThermoSignature = sig;

      const ctx = this.thermoCtx;
      ctx.fillStyle = '#070e18';
      ctx.fillRect(0, 0, 256, 192);

      ctx.strokeStyle = !hasData ? '#475569' : (isFanOn ? '#38bdf8' : '#f97316');
      ctx.lineWidth = 6;
      ctx.strokeRect(8, 8, 240, 176);

      ctx.fillStyle = !hasData ? '#94a3b8' : (modeText === 'AUTO' ? '#4ade80' : '#fbbf24');
      ctx.font = 'bold 20px monospace';
      ctx.fillText(hasData ? `MODE: ${modeText}` : 'WAITING DB...', 22, 40);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 64px sans-serif';
      ctx.fillText(tText, 22, 118);

      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 22px monospace';
      ctx.fillText(hText, 22, 162);

      ctx.fillStyle = isFanOn ? '#38bdf8' : '#64748b';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(hasData ? (isFanOn ? 'FAN ON' : 'FAN OFF') : 'OFFLINE', 140, 162);

      this.thermoScreenTex.needsUpdate = true;
    }

    // --- 4. Membangun Rumah Arsitektural 2 Lantai + Komponen IoT ---
    buildArchitecturalHouse() {
      this.houseGroup = new THREE.Group();
      this.scene.add(this.houseGroup);

      const t = 0.11; // Ketebalan dinding realistis
      const wallMat = this.createPlasterMaterial('#e8e4dc', 2);
      const interiorAccentMat = this.createPlasterMaterial('#d8d3c9', 2);
      const woodFloorMat = this.createWoodFloorMaterial();
      const roofMat = this.createRoofMetalMaterial();
      const concreteMat = this.createConcreteBaseMaterial();
      const darkAlumMat = new THREE.MeshStandardMaterial({ color: 0x1e242e, roughness: 0.32, metalness: 0.72 });
      const brushedSteelMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.25, metalness: 0.88 });
      const walnutWoodMat = new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.45, metalness: 0.08 });
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xdbeafe,
        transparent: true,
        opacity: 0.28,
        roughness: 0.06,
        metalness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        side: THREE.DoubleSide
      });

      // A. PLINTH / FONDASI BETON ARSITEKTURAL (Rapi tanpa breadboard/kabel)
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(4.35, 0.16, 3.55), concreteMat);
      plinth.position.set(0, -0.08, 0.04);
      plinth.receiveShadow = true;
      this.houseGroup.add(plinth);

      const plinthTrim = new THREE.Mesh(new THREE.BoxGeometry(4.40, 0.025, 3.60), darkAlumMat);
      plinthTrim.position.set(0, -0.15, 0.04);
      this.houseGroup.add(plinthTrim);

      // Teras depan pintu (sisi kiri)
      const porchStep = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 1.35), concreteMat);
      porchStep.position.set(-1.86, 0.03, 0.18);
      porchStep.receiveShadow = true;
      this.houseGroup.add(porchStep);

      // Lantai 1 (Parket Kayu)
      const floor1 = new THREE.Mesh(new THREE.BoxGeometry(3.22, 0.04, 2.62), woodFloorMat);
      floor1.position.set(0, 0.02, 0);
      floor1.receiveShadow = true;
      this.houseGroup.add(floor1);

      // Karpet minimalis di ruang bawah agar terasa hidup & realistis
      const rug = new THREE.Mesh(
        new THREE.BoxGeometry(1.55, 0.012, 1.20),
        this.createPlasterMaterial('#364152', 4)
      );
      rug.position.set(-0.25, 0.046, 0.15);
      rug.receiveShadow = true;
      this.houseGroup.add(rug);

      // B. DINDING BELAKANG (z = -1.3)
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(3.30, 2.48, t), wallMat);
      backWall.position.set(0, 1.24, -1.3 + t / 2);
      backWall.castShadow = true;
      backWall.receiveShadow = true;
      this.houseGroup.add(backWall);

      // Panel kayu aksen dinding belakang lantai 1
      for (let i = 0; i < 8; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.12, 0.025), walnutWoodMat);
        slat.position.set(-0.95 + i * 0.12, 0.60, -1.18);
        slat.castShadow = true;
        slat.receiveShadow = true;
        this.houseGroup.add(slat);
      }

      // Bentuk Pelana Kiri & Kanan
      const makeGableShape = () => {
        const s = new THREE.Shape();
        s.moveTo(-1.3, 0);
        s.lineTo(1.3, 0);
        s.lineTo(1.3, 2.42);
        s.lineTo(-0.18, 3.24);
        s.lineTo(-1.3, 2.48);
        s.closePath();
        return s;
      };

      // C. DINDING PELANA KIRI (x = -1.65) — Pintu Lab + Jendela Kaca Kisi 3x3
      const leftShape = makeGableShape();

      // Bukaan Jendela Lantai 2
      const winHole = new THREE.Path();
      winHole.moveTo(-0.26, 1.54);
      winHole.lineTo(0.46, 1.54);
      winHole.lineTo(0.46, 2.18);
      winHole.lineTo(-0.26, 2.18);
      winHole.closePath();
      leftShape.holes.push(winHole);

      // Bukaan Pintu Lab Lantai 1
      const doorHole = new THREE.Path();
      doorHole.moveTo(-0.16, 0.04);
      doorHole.lineTo(0.44, 0.04);
      doorHole.lineTo(0.44, 1.04);
      doorHole.lineTo(-0.16, 1.04);
      doorHole.closePath();
      leftShape.holes.push(doorHole);

      const leftWallGeo = new THREE.ExtrudeGeometry(leftShape, { depth: t, bevelEnabled: false });
      const leftWall = new THREE.Mesh(leftWallGeo, wallMat);
      leftWall.rotation.y = -Math.PI / 2;
      leftWall.position.set(-1.65 + t, 0, 0);
      leftWall.castShadow = true;
      leftWall.receiveShadow = true;
      this.houseGroup.add(leftWall);

      // Kaca & Kusen Aluminium Jendela 3x3
      const winGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.62, 0.70), glassMat);
      winGlass.position.set(-1.65 + t / 2, 1.86, 0.10);
      this.houseGroup.add(winGlass);

      // Frame luar & kisi aluminium
      [
        [0.10, 1.54, 0.75, 0.035],
        [0.10, 2.18, 0.75, 0.035],
        [0.10, 1.75, 0.70, 0.018],
        [0.10, 1.97, 0.70, 0.018]
      ].forEach(([cz, cy, len, hBar]) => {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(t + 0.03, hBar, len), darkAlumMat);
        bar.position.set(-1.65 + t / 2, cy, cz);
        this.houseGroup.add(bar);
      });
      [
        [-0.26, 1.86, 0.035, 0.66],
        [0.46, 1.86, 0.035, 0.66],
        [-0.02, 1.86, 0.018, 0.62],
        [0.22, 1.86, 0.018, 0.62]
      ].forEach(([cz, cy, wBar, len]) => {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(t + 0.03, len, wBar), darkAlumMat);
        bar.position.set(-1.65 + t / 2, cy, cz);
        this.houseGroup.add(bar);
      });

      // Kusen Pintu Aluminium + Daun Pintu Kayu Walnut
      const doorFrameTop = new THREE.Mesh(new THREE.BoxGeometry(t + 0.03, 0.04, 0.66), darkAlumMat);
      doorFrameTop.position.set(-1.65 + t / 2, 1.05, 0.14);
      this.houseGroup.add(doorFrameTop);
      [-0.17, 0.45].forEach(zPos => {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(t + 0.03, 1.03, 0.04), darkAlumMat);
        jamb.position.set(-1.65 + t / 2, 0.54, zPos);
        this.houseGroup.add(jamb);
      });

      this.doorPivot = new THREE.Group();
      this.doorPivot.position.set(-1.64, 0.04, -0.15);

      const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.98, 0.58), walnutWoodMat);
      doorPanel.position.set(0, 0.49, 0.29);
      doorPanel.castShadow = true;
      doorPanel.receiveShadow = true;
      doorPanel.userData = { action: 'toggleDoor', label: 'Pintu Lab' };
      this.clickables.push(doorPanel);
      this.doorPivot.add(doorPanel);

      // Inset dekoratif pintu + handle stainless
      const doorInset = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.64, 0.32), darkAlumMat);
      doorInset.position.set(0, 0.56, 0.29);
      this.doorPivot.add(doorInset);

      const doorGlassStrip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.56, 0.10), glassMat);
      doorGlassStrip.position.set(0, 0.56, 0.29);
      this.doorPivot.add(doorGlassStrip);

      const handleBase = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.035), brushedSteelMat);
      handleBase.position.set(-0.02, 0.48, 0.50);
      this.doorPivot.add(handleBase);

      const handleLever = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.10), brushedSteelMat);
      handleLever.position.set(-0.055, 0.48, 0.46);
      this.doorPivot.add(handleLever);

      this.houseGroup.add(this.doorPivot);

      // Lampu indikator status kunci di atas kusen pintu
      this.doorStatusLed = new THREE.Mesh(
        new THREE.BoxGeometry(0.025, 0.028, 0.36),
        new THREE.MeshStandardMaterial({ color: 0xa78bfa, emissive: 0xa78bfa, emissiveIntensity: 1.8 })
      );
      this.doorStatusLed.position.set(-1.67, 1.11, 0.14);
      this.houseGroup.add(this.doorStatusLed);

      // PANEL SMART RFID READER (Sisi kiri pintu — Desain Modern, tanpa kabel luar)
      const rfidGroup = new THREE.Group();
      rfidGroup.position.set(-1.67, 0.62, -0.44);
      const rfidBody = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.28, 0.16), darkAlumMat);
      rfidBody.castShadow = true;
      rfidBody.userData = { action: 'toggleDoor', label: 'RFID Access' };
      this.clickables.push(rfidBody);
      rfidGroup.add(rfidBody);

      const rfidFace = new THREE.Mesh(
        new THREE.BoxGeometry(0.01, 0.22, 0.12),
        new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.3, clearcoat: 1 })
      );
      rfidFace.position.x = -0.023;
      rfidGroup.add(rfidFace);

      this.rfidLedStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.014, 0.018, 0.085),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 2.0 })
      );
      this.rfidLedStrip.position.set(-0.025, 0.075, 0);
      rfidGroup.add(this.rfidLedStrip);
      this.houseGroup.add(rfidGroup);

      // SMART DOORBELL (Sisi kanan pintu)
      const bellHousing = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.15, 0.08), darkAlumMat);
      bellHousing.position.set(-1.67, 0.68, 0.60);
      bellHousing.userData = { action: 'toggleBell', label: 'Bel Pintu' };
      this.clickables.push(bellHousing);
      this.houseGroup.add(bellHousing);

      this.bellButton = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, 0.02, 16),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, emissive: 0x38bdf8, emissiveIntensity: 0.4, metalness: 0.6, roughness: 0.2 })
      );
      this.bellButton.rotation.z = Math.PI / 2;
      this.bellButton.position.set(-1.69, 0.66, 0.60);
      this.bellButton.userData = { action: 'toggleBell', label: 'Bel Pintu' };
      this.clickables.push(this.bellButton);
      this.houseGroup.add(this.bellButton);

      this.bellPulseRing = new THREE.Mesh(
        new THREE.RingGeometry(0.045, 0.075, 24),
        new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0 })
      );
      this.bellPulseRing.rotation.y = Math.PI / 2;
      this.bellPulseRing.position.set(-1.71, 0.66, 0.60);
      this.houseGroup.add(this.bellPulseRing);

      // SMART SECURITY CAMERA / ESP32-CAM (Sisi kanan pintu, atas)
      const camGroup = new THREE.Group();
      camGroup.position.set(-1.68, 0.96, 0.78);

      const camMount = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 16), darkAlumMat);
      camMount.rotation.z = Math.PI / 2;
      camGroup.add(camMount);

      const camBody = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.12), darkAlumMat);
      camBody.position.set(-0.08, 0, 0);
      camBody.castShadow = true;
      camBody.userData = { action: 'toggleCamera', label: 'ESP32-CAM' };
      camGroup.add(camBody);

      const camLensHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.05, 20), brushedSteelMat);
      camLensHousing.rotation.z = Math.PI / 2;
      camLensHousing.position.set(-0.16, 0, 0);
      camGroup.add(camLensHousing);

      const camLensGlass = new THREE.Mesh(
        new THREE.SphereGeometry(0.032, 16, 16),
        new THREE.MeshPhysicalMaterial({ color: 0x09152b, roughness: 0.05, metalness: 0.2, clearcoat: 1 })
      );
      camLensGlass.position.set(-0.18, 0, 0);
      camGroup.add(camLensGlass);

      this.camStatusLed = new THREE.Mesh(
        new THREE.SphereGeometry(0.015, 10, 10),
        new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000 })
      );
      this.camStatusLed.position.set(-0.155, 0.042, 0.038);
      camGroup.add(this.camStatusLed);

      // Cone FOV halus saat kamera aktif
      const fovGeo = new THREE.ConeGeometry(0.68, 1.45, 20, 1, true);
      fovGeo.rotateZ(-Math.PI / 2);
      this.camFovCone = new THREE.Mesh(
        fovGeo,
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.0,
          side: THREE.DoubleSide,
          depthWrite: false
        })
      );
      this.camFovCone.position.set(-0.90, 0, 0);
      camGroup.add(this.camFovCone);
      this.houseGroup.add(camGroup);

      // D. DINDING PELANA KANAN (x = +1.65) — Bersih tanpa lubang kabel, terpasang Kipas DC & Thermostat
      const rightShape = makeGableShape();
      const rightWallGeo = new THREE.ExtrudeGeometry(rightShape, { depth: t, bevelEnabled: false });
      const rightWall = new THREE.Mesh(rightWallGeo, wallMat);
      rightWall.rotation.y = -Math.PI / 2;
      rightWall.position.set(1.65, 0, 0);
      rightWall.castShadow = true;
      rightWall.receiveShadow = true;
      this.houseGroup.add(rightWall);

      // KIPAS DC / EXHAUST VENTILATION UNIT (Dinding dalam kanan, Lantai 2)
      this.buildSmartFan(new THREE.Vector3(1.52, 2.08, -0.16), darkAlumMat, brushedSteelMat);

      // SMART THERMOSTAT + SENSOR DHT22 (Dinding dalam kanan, sebelah kiri Kipas DC)
      this.buildSmartThermostat(new THREE.Vector3(1.52, 1.98, -0.86), darkAlumMat, brushedSteelMat);

      // E. SISI DEPAN CUTAWAY ARSITEKTURAL (Dinding rendah + Kaca Pembatas + Dinding Parsial Kanan)
      const frontRim = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.28, t), wallMat);
      frontRim.position.set(-0.48, 0.14, 1.3 - t / 2);
      frontRim.castShadow = true;
      frontRim.receiveShadow = true;
      this.houseGroup.add(frontRim);

      // List aluminium potongan cutaway
      const frontRimCap = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.025, t + 0.015), darkAlumMat);
      frontRimCap.position.set(-0.48, 0.29, 1.3 - t / 2);
      this.houseGroup.add(frontRimCap);

      const frontRightWall = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.66, t), wallMat);
      frontRightWall.position.set(1.17, 0.83, 1.3 - t / 2);
      frontRightWall.castShadow = true;
      frontRightWall.receiveShadow = true;
      this.houseGroup.add(frontRightWall);

      const frontRightCap = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.025, t + 0.015), darkAlumMat);
      frontRightCap.position.set(1.17, 1.67, 1.3 - t / 2);
      this.houseGroup.add(frontRightCap);

      // F. LANTAI 2 (Bentuk L Mezzanine dengan Parket Kayu & Railing Kaca)
      const f2Back = new THREE.Mesh(new THREE.BoxGeometry(3.12, 0.08, 1.72), woodFloorMat);
      f2Back.position.set(0, 1.20, -0.40);
      f2Back.castShadow = true;
      f2Back.receiveShadow = true;
      this.houseGroup.add(f2Back);

      const f2FrontLeft = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.08, 0.72), woodFloorMat);
      f2FrontLeft.position.set(-0.74, 1.20, 0.80);
      f2FrontLeft.castShadow = true;
      f2FrontLeft.receiveShadow = true;
      this.houseGroup.add(f2FrontLeft);

      // Railing kaca pengaman di tepi lantai 2
      const railGlass = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.34, 0.02), glassMat);
      railGlass.position.set(0.82, 1.41, 0.45);
      this.houseGroup.add(railGlass);

      const railTopBar = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.025, 0.04), darkAlumMat);
      railTopBar.position.set(0.82, 1.59, 0.45);
      this.houseGroup.add(railTopBar);

      // Dinding sekat tengah Lantai 2 (Rapi dengan capping kayu walnut)
      const partition = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.96, 1.38), interiorAccentMat);
      partition.position.set(-0.14, 1.72, -0.56);
      partition.castShadow = true;
      partition.receiveShadow = true;
      this.houseGroup.add(partition);

      const partitionCap = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.03, 1.40), walnutWoodMat);
      partitionCap.position.set(-0.14, 2.21, -0.56);
      this.houseGroup.add(partitionCap);

      // G. ATAP PELANA STANDING-SEAM CUTAWAY (Bisa disembunyikan)
      this.roofGroup = new THREE.Group();
      const backRoof = new THREE.Mesh(new THREE.BoxGeometry(3.72, 0.09, 1.72), roofMat);
      backRoof.position.set(0, 2.78, -0.84);
      backRoof.rotation.x = -0.59;
      backRoof.castShadow = true;
      backRoof.receiveShadow = true;
      this.roofGroup.add(backRoof);

      const frontRoof = new THREE.Mesh(new THREE.BoxGeometry(3.72, 0.09, 1.02), roofMat);
      frontRoof.position.set(0, 2.98, 0.24);
      frontRoof.rotation.x = 0.525;
      frontRoof.castShadow = true;
      frontRoof.receiveShadow = true;
      this.roofGroup.add(frontRoof);

      // Plafon kayu di bagian bawah atap
      const roofRidge = new THREE.Mesh(new THREE.BoxGeometry(3.74, 0.06, 0.14), darkAlumMat);
      roofRidge.position.set(0, 3.24, -0.18);
      this.roofGroup.add(roofRidge);

      this.houseGroup.add(this.roofGroup);

    }

    buildSmartFan(pos, darkAlumMat, brushedSteelMat) {
      const fanGroup = new THREE.Group();
      fanGroup.position.copy(pos);

      // Frame kotak ventilasi elegan
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.54, 0.54), darkAlumMat);
      housing.castShadow = true;
      housing.userData = { action: 'toggleFan', label: 'Kipas DC' };
      this.clickables.push(housing);
      fanGroup.add(housing);

      // Ring shroud aluminium
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.026, 14, 32), brushedSteelMat);
      ring.rotation.y = Math.PI / 2;
      ring.position.x = -0.052;
      fanGroup.add(ring);

      // Kisi-kisi pengaman konsentris tipis
      [0.09, 0.155].forEach(r => {
        const grille = new THREE.Mesh(new THREE.TorusGeometry(r, 0.006, 8, 28), darkAlumMat);
        grille.rotation.y = Math.PI / 2;
        grille.position.x = -0.078;
        fanGroup.add(grille);
      });

      // Rotor & 7 bilah melengkung
      this.fanRotor = new THREE.Group();
      this.fanRotor.position.set(-0.048, 0, 0);

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.045, 20), brushedSteelMat);
      hub.rotation.z = Math.PI / 2;
      this.fanRotor.add(hub);

      const bladeMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.28, metalness: 0.55 });
      for (let i = 0; i < 7; i++) {
        const angle = (i / 7) * Math.PI * 2;
        const wrap = new THREE.Group();
        wrap.rotation.x = angle;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.145, 0.058), bladeMat);
        blade.position.y = 0.115;
        blade.rotation.y = 0.42;
        blade.userData = { action: 'toggleFan', label: 'Kipas DC' };
        this.clickables.push(blade);
        wrap.add(blade);
        this.fanRotor.add(wrap);
      }
      fanGroup.add(this.fanRotor);

      // LED status kipas
      this.fanStatusLed = new THREE.Mesh(
        new THREE.SphereGeometry(0.016, 10, 10),
        new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000 })
      );
      this.fanStatusLed.position.set(-0.055, 0.22, 0.22);
      fanGroup.add(this.fanStatusLed);

      // Cincin efek angin saat berputar
      this.fanWindRings = [];
      for (let i = 0; i < 2; i++) {
        const wr = new THREE.Mesh(
          new THREE.RingGeometry(0.13, 0.19, 28),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
        );
        wr.rotation.y = Math.PI / 2;
        wr.position.x = -0.14 - i * 0.18;
        fanGroup.add(wr);
        this.fanWindRings.push(wr);
      }

      this.houseGroup.add(fanGroup);
    }

    buildSmartThermostat(pos, darkAlumMat, brushedSteelMat) {
      this.initThermostatScreenTexture();

      const tGroup = new THREE.Group();
      tGroup.position.copy(pos);

      // Bodi Smart Thermostat sleek
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.34, 0.40), darkAlumMat);
      body.castShadow = true;
      body.userData = { action: 'focusThermostat', label: 'Smart Thermostat & DHT22' };
      this.clickables.push(body);
      tGroup.add(body);

      // Bezel metal tipis
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.30, 0.36), brushedSteelMat);
      bezel.position.x = -0.028;
      tGroup.add(bezel);

      // Layar digital real-time (menghadap ke dalam ruangan / -X)
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.32, 0.24),
        new THREE.MeshBasicMaterial({ map: this.thermoScreenTex })
      );
      screen.rotation.y = -Math.PI / 2;
      screen.position.x = -0.036;
      tGroup.add(screen);

      // Grill sensor DHT22 terintegrasi di bawah thermostat
      const dhtModule = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.11, 0.16),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.1 })
      );
      dhtModule.position.set(0.0, -0.24, 0);
      tGroup.add(dhtModule);

      this.houseGroup.add(tGroup);
    }

    createArchitecturalLamp(id, pos, colorHex, style, label) {
      const lampGroup = new THREE.Group();
      lampGroup.position.copy(pos);

      const fixtureMat = new THREE.MeshStandardMaterial({ color: 0x1e242e, roughness: 0.3, metalness: 0.78 });

      if (style === 'pendant') {
        // Kabel gantung tipis elegan + kap lampu modern
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 8), fixtureMat);
        cord.position.y = 0.11;
        lampGroup.add(cord);

        const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 0.12, 24, 1, true), fixtureMat);
        shade.material.side = THREE.DoubleSide;
        lampGroup.add(shade);
      } else if (style === 'sconce') {
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.08), fixtureMat);
        bracket.position.x = 0.06;
        lampGroup.add(bracket);
      } else {
        // Recessed ceiling panel
        const trim = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 24), fixtureMat);
        lampGroup.add(trim);
      }

      // Diffuser kaca buram yang menyala halus
      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xfff8eb,
        emissive: colorHex,
        emissiveIntensity: 0.05,
        roughness: 0.22,
        metalness: 0.05
      });
      const bulbGeo = style === 'recessed'
        ? new THREE.CylinderGeometry(0.14, 0.14, 0.025, 24)
        : new THREE.SphereGeometry(0.075, 18, 18);
      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.position.y = style === 'recessed' ? -0.015 : -0.05;
      bulb.userData = { action: 'toggleLamp', lampId: id, label };
      this.clickables.push(bulb);
      lampGroup.add(bulb);

      // Kerucut cahaya halus (volumetric effect)
      const coneGeo = new THREE.ConeGeometry(0.58, 1.05, 24, 1, true);
      const coneMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.y = -0.58;
      lampGroup.add(cone);

      // PointLight PBR menerangi lantai parket & dinding plester
      const pointLight = new THREE.PointLight(colorHex, 0, 5.2, 1.7);
      pointLight.position.set(0, -0.14, 0);
      lampGroup.add(pointLight);

      this.houseGroup.add(lampGroup);
      this.lampObjects[id] = { group: lampGroup, bulbMat, coneMat, pointLight };
    }

    // --- 5. Pin Overlay 3D -> 2D Dinamis ---
    createDynamicPins() {
      this.overlayEl.innerHTML = '';

      const pinSpecs = [
        {
          id: 'door',
          pos: new THREE.Vector3(-1.74, 0.72, 0.14),
          tooltip: 'Pintu Lab: LOCKED (Klik untuk Buka/Kunci)',
          accent: 'purple',
          icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>`,
          action: () => this.onAction({ type: 'toggleDoor' })
        },
        {
          id: 'bell',
          pos: new THREE.Vector3(-1.74, 0.66, 0.62),
          tooltip: 'Bel Pintu: Standby (Klik untuk Bunyikan/Matikan)',
          accent: 'danger',
          icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>`,
          action: () => this.onAction({ type: 'toggleBell' })
        },
        {
          id: 'fan',
          pos: new THREE.Vector3(1.42, 2.25, -0.16),
          tooltip: 'Kipas DC: Standby (Klik untuk ON/OFF)',
          accent: 'cyan',
          icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M14.31 8l5.74 9.94"></path><path d="M9.69 8h11.48"></path><path d="M7.38 12l5.74-9.94"></path><path d="M9.69 16L3.95 6.06"></path></svg>`,
          action: () => this.onAction({ type: 'toggleFan' })
        },
        {
          id: 'dht',
          pos: new THREE.Vector3(1.42, 2.02, -0.88),
          tooltip: 'Thermostat & DHT22 (Klik untuk fokus)',
          accent: 'orange',
          icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"></path></svg>`,
          action: () => this.setCameraPreset('hardware')
        }
      ];

      this.pins = pinSpecs.map(spec => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `iot-3d-icon-pin pin-${spec.accent}`;
        btn.dataset.pinId = spec.id;
        btn.title = spec.tooltip;
        btn.setAttribute('aria-label', spec.tooltip);
        btn.innerHTML = spec.icon;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          spec.action();
        });
        this.overlayEl.appendChild(btn);

        return { ...spec, el: btn };
      });
    }

    updatePinProjections() {
      if (!this.labelsVisible) {
        this.overlayEl.style.opacity = '0';
        this.overlayEl.style.pointerEvents = 'none';
        return;
      }
      this.overlayEl.style.opacity = '1';

      const w = this.hostEl.clientWidth;
      const h = this.hostEl.clientHeight;
      const proj = new THREE.Vector3();

      this.pins.forEach(pin => {
        proj.copy(pin.pos).project(this.camera);
        const inFront = proj.z >= -1 && proj.z <= 1;
        const x = (proj.x * 0.5 + 0.5) * w;
        const y = (-proj.y * 0.5 + 0.5) * h;

        if (inFront && x > 14 && x < w - 14 && y > 14 && y < h - 14) {
          pin.el.style.display = 'flex';
          pin.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
        } else {
          pin.el.style.display = 'none';
        }
      });
    }

    // --- 6. Raycaster (Klik Langsung Objek 3D) ---
    bindInteractions() {
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      let downX = 0, downY = 0;
      const dom = this.renderer.domElement;

      dom.addEventListener('pointerdown', (e) => {
        downX = e.clientX;
        downY = e.clientY;
      });

      dom.addEventListener('pointermove', (e) => {
        const rect = dom.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, this.camera);
        const hits = raycaster.intersectObjects(this.clickables, false);
        dom.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
      });

      dom.addEventListener('pointerup', (e) => {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
        const rect = dom.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, this.camera);
        const hits = raycaster.intersectObjects(this.clickables, false);
        if (hits.length > 0) {
          const { action, lampId } = hits[0].object.userData || {};
          if (action === 'focusThermostat') {
            this.setCameraPreset('hardware');
          } else if (action) {
            this.onAction({ type: action, lampId });
          }
        }
      });
    }

    // --- 7. Sinkronisasi Real-Time dengan systemState ---
    syncState(state) {
      if (!state) return;

      // 3 Lampu PWM (Visual cahaya 3D tetap mengikuti state MySQL)
      const lamps = Array.isArray(state.lamps) ? state.lamps : [];
      lamps.forEach(l => {
        const isOn = l.status === 'ON';
        const pct = isOn ? Number(l.intensity ?? 100) : 0;
        this.applyLampVisual(l.id, isOn, pct);
      });

      // Pintu Lab & RFID
      const door = (state.doors && state.doors[0]) || { lock_status: 'LOCKED' };
      const isLocked = door.lock_status === 'LOCKED';
      this.doorTargetAngle = isLocked ? 0 : -1.25;
      const doorCol = isLocked ? 0xa78bfa : 0x4ade80;
      if (this.doorStatusLed) {
        this.doorStatusLed.material.color.setHex(doorCol);
        this.doorStatusLed.material.emissive.setHex(doorCol);
      }
      if (this.rfidLedStrip) {
        this.rfidLedStrip.material.color.setHex(isLocked ? 0x38bdf8 : 0x4ade80);
        this.rfidLedStrip.material.emissive.setHex(isLocked ? 0x38bdf8 : 0x4ade80);
      }
      const doorPin = this.pins.find(p => p.id === 'door');
      if (doorPin) {
        doorPin.el.classList.toggle('is-active', !isLocked);
        doorPin.el.title = `Pintu Lab: ${isLocked ? 'LOCKED' : 'TERBUKA'} (Klik untuk ubah)`;
      }

      // Bel Pintu
      this.bellActive = Boolean(state.doorbell && state.doorbell.bell_pressed);
      if (this.bellButton) {
        this.bellButton.material.emissive.setHex(this.bellActive ? 0xef4444 : 0x38bdf8);
        this.bellButton.material.emissiveIntensity = this.bellActive ? 2.4 : 0.4;
      }
      const bellPin = this.pins.find(p => p.id === 'bell');
      if (bellPin) {
        bellPin.el.classList.toggle('is-active', this.bellActive);
        bellPin.el.title = this.bellActive
          ? 'Bel Pintu: BERBUNYI (Klik untuk matikan)'
          : 'Bel Pintu: Standby (Klik untuk bunyikan)';
      }

      // Kipas DC & Smart Thermostat
      const thermo = state.thermostat;
      const hasThermo = Boolean(thermo && thermo.updated_at && thermo.updated_at !== '-');
      const tempVal = thermo && thermo.temperature !== undefined && thermo.temperature !== null
        ? Number(thermo.temperature)
        : null;
      const humVal = thermo && thermo.humidity !== undefined && thermo.humidity !== null
        ? Number(thermo.humidity)
        : null;
      const mode = thermo?.mode || '-';
      const isFanOn = thermo?.fan_status === 'ON';

      this.fanTargetSpeed = isFanOn ? 0.36 : 0;
      if (this.fanStatusLed) {
        this.fanStatusLed.material.color.setHex(isFanOn ? 0x38bdf8 : 0x334155);
        this.fanStatusLed.material.emissive.setHex(isFanOn ? 0x38bdf8 : 0x000000);
        this.fanStatusLed.material.emissiveIntensity = isFanOn ? 2.2 : 0;
      }

      const validRead = hasThermo || (tempVal !== null && tempVal !== 0) || (humVal !== null && humVal !== 0);
      this.redrawThermostatScreen(validRead ? tempVal : null, validRead ? humVal : null, mode, isFanOn);

      const fanPin = this.pins.find(p => p.id === 'fan');
      if (fanPin) {
        fanPin.el.classList.toggle('is-active', isFanOn);
        fanPin.el.title = `Kipas DC: ${isFanOn ? 'ON' : 'Standby'} (Klik untuk ON/OFF)`;
      }

      const dhtPin = this.pins.find(p => p.id === 'dht');
      if (dhtPin) {
        if (validRead && tempVal !== null && humVal !== null) {
          dhtPin.el.title = `Thermostat: ${tempVal.toFixed(1)}°C • ${Math.round(humVal)}% RH`;
          dhtPin.el.classList.toggle('is-active', tempVal > Number(thermo.auto_on ?? 32));
        } else {
          dhtPin.el.title = 'Thermostat: Menunggu data DHT22';
          dhtPin.el.classList.remove('is-active');
        }
      }

      // Indikator LED ESP32-CAM di fisik 3D tetap menyala saat kamera aktif dari Card ESP32-CAM
      const cam = state.camera || { active: false };
      this.cameraActive = Boolean(cam.active);
      if (this.camStatusLed) {
        this.camStatusLed.material.color.setHex(this.cameraActive ? 0xef4444 : 0x334155);
        this.camStatusLed.material.emissive.setHex(this.cameraActive ? 0xef4444 : 0x000000);
        this.camStatusLed.material.emissiveIntensity = this.cameraActive ? 2.4 : 0;
      }
    }

    setPreviewLampIntensity(lampId, pct) {
      const val = Math.max(0, Math.min(100, Number(pct) || 0));
      const isOn = val > 0;
      this.applyLampVisual(lampId, isOn, val);
      const pin = this.pins.find(p => p.id === `lamp${lampId}`);
      if (pin) {
        pin.el.classList.toggle('is-active', isOn);
        pin.subEl.textContent = isOn ? `ON • ${val}%` : 'OFF • 0%';
      }
    }

    applyLampVisual(id, isOn, pct) {
      const obj = this.lampObjects[id];
      if (!obj) return;
      const ratio = isOn ? Math.max(0.12, pct / 100) : 0;
      obj.pointLight.intensity = ratio * 2.6;
      obj.bulbMat.emissiveIntensity = isOn ? 0.8 + ratio * 3.0 : 0.05;
      obj.coneMat.opacity = ratio * 0.14;
    }

    // --- 8. Preset Kamera & Utilitas ---
    setCameraPreset(presetName) {
      const presets = {
        iso:      { pos: new THREE.Vector3(-4.35, 3.05, 5.15), target: new THREE.Vector3(0.0, 1.28, 0.0) },
        interior: { pos: new THREE.Vector3(0.05, 1.85, 5.10),  target: new THREE.Vector3(0.0, 1.32, -0.15) },
        door:     { pos: new THREE.Vector3(-4.75, 1.38, 0.95), target: new THREE.Vector3(-1.62, 0.72, 0.18) },
        hardware: { pos: new THREE.Vector3(-1.65, 2.15, 2.35), target: new THREE.Vector3(1.50, 2.02, -0.45) },
        top:      { pos: new THREE.Vector3(0.0, 6.60, 1.85),   target: new THREE.Vector3(0.0, 0.90, 0.0) }
      };
      const p = presets[presetName] || presets.iso;
      this.camLerp = { endPos: p.pos.clone(), endTarget: p.target.clone() };
    }

    setLabelsVisible(visible) {
      this.labelsVisible = Boolean(visible);
    }

    toggleRoof() {
      this.roofVisible = !this.roofVisible;
      if (this.roofGroup) this.roofGroup.visible = this.roofVisible;
      return this.roofVisible;
    }

    mountInto(targetContainerEl) {
      if (!targetContainerEl || !this.hostEl) return;
      targetContainerEl.appendChild(this.hostEl);
      this.handleResize();
    }

    handleResize() {
      if (!this.hostEl || !this.renderer || !this.camera) return;
      const w = this.hostEl.clientWidth;
      const h = this.hostEl.clientHeight;
      if (w < 10 || h < 10) return;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    }

    observeResize() {
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.hostEl);
      }
      window.addEventListener('resize', () => this.handleResize());
    }

    // --- 9. Render Loop ---
    animate() {
      requestAnimationFrame(() => this.animate());
      const elapsed = this.clock.getElapsedTime();

      // Animasi pintu
      this.doorCurrentAngle += (this.doorTargetAngle - this.doorCurrentAngle) * 0.12;
      if (this.doorPivot) this.doorPivot.rotation.y = this.doorCurrentAngle;

      // Animasi kipas DC & aliran udara
      this.fanCurrentSpeed += (this.fanTargetSpeed - this.fanCurrentSpeed) * 0.08;
      if (this.fanRotor && this.fanCurrentSpeed > 0.001) {
        this.fanRotor.rotation.x += this.fanCurrentSpeed;
      }
      if (this.fanWindRings) {
        const active = this.fanCurrentSpeed > 0.08;
        this.fanWindRings.forEach((ring, idx) => {
          if (!active) {
            ring.material.opacity = 0;
            return;
          }
          const phase = (elapsed * 1.5 + idx * 0.5) % 1;
          ring.position.x = -0.10 - phase * 0.65;
          ring.scale.setScalar(0.85 + phase * 0.55);
          ring.material.opacity = (1 - phase) * 0.30;
        });
      }

      // Animasi FOV kamera
      if (this.camFovCone) {
        const targetOp = this.cameraActive ? 0.12 + Math.sin(elapsed * 3) * 0.03 : 0;
        this.camFovCone.material.opacity += (targetOp - this.camFovCone.material.opacity) * 0.1;
      }

      // Animasi denyut bel pintu
      if (this.bellPulseRing) {
        if (this.bellActive) {
          const cycle = (elapsed * 2.2) % 1;
          this.bellPulseRing.scale.setScalar(1 + cycle * 2.6);
          this.bellPulseRing.material.opacity = 1 - cycle;
        } else {
          this.bellPulseRing.material.opacity = 0;
        }
      }

      // Transisi preset kamera
      if (this.camLerp) {
        this.camera.position.lerp(this.camLerp.endPos, 0.08);
        this.controls.target.lerp(this.camLerp.endTarget, 0.08);
        if (this.camera.position.distanceTo(this.camLerp.endPos) < 0.03) {
          this.camLerp = null;
        }
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.updatePinProjections();
    }
  }

  global.NexHome3DVisualizer = NexHome3DVisualizer;
})(window);