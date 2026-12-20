import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createSpaceVistaMaterial } from './shaders/spaceVistaShader';
import { createVolumetricConeMaterial } from './shaders/chamberAtmosphereShader';
import {
  createCarbonOrganismMaterial,
  createSilicaCrystalMaterial,
  createLightFormMaterial,
  createSynthesisCrucibleMaterial,
} from './shaders/organismShaders';

export type ViewTarget = 'overview' | 'synthesis' | 'cell-0' | 'cell-1' | 'cell-2' | 'cell-3';

interface HoldingCell {
  index: number;
  group: THREE.Group;
  position: THREE.Vector3;
  light: THREE.PointLight;
  coneMat: THREE.ShaderMaterial;
  particles: THREE.Points;
  specimenUpdate: (time: number, uv: number, flux: number, rad: number) => void;
  env: { uv: number; flux: number; rad: number };
}

export class FacilityEngine {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;

  private spaceMat: THREE.ShaderMaterial;
  private crucibleMat: THREE.ShaderMaterial;
  private crucibleGroup: THREE.Group;
  private crucibleRings: THREE.Mesh[] = [];
  private spliceFlash = 0;

  private holdingCells: HoldingCell[] = [];
  private activeTarget: ViewTarget = 'overview';

  private camPosCurrent = new THREE.Vector3(0, 1.3, 14.5);
  private camLookCurrent = new THREE.Vector3(0, 0.2, 0);
  private mouseNDC = new THREE.Vector2(0, 0);
  private clock = new THREE.Clock();
  private onFpsUpdate?: (fps: number) => void;
  private frameCount = 0;
  private fpsAccum = 0;

  constructor(canvas: HTMLCanvasElement, onFpsUpdate?: (fps: number) => void) {
    this.onFpsUpdate = onFpsUpdate;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio, 2);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 250);
    this.camera.position.copy(this.camPosCurrent);

    // HDR Half-Float + 4x Hardware MSAA RenderTarget for razor-sharp bloom edges
    const renderTarget = new THREE.WebGLRenderTarget(width * dpr, height * dpr, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(this.renderer, renderTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);

    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.72, 0.45, 0.82);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // 1. Live Sci-Fi Space Vista Dome
    this.spaceMat = createSpaceVistaMaterial();
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(120, 48, 32), this.spaceMat);
    this.scene.add(skyDome);

    // 2. Facility Architecture & Global Lighting
    this.buildFacilityLightingAndDeck();

    // 3. Central Synthesis Chamber (Genesis Crucible)
    this.crucibleMat = createSynthesisCrucibleMaterial();
    this.crucibleGroup = this.buildSynthesisChamber();
    this.scene.add(this.crucibleGroup);

    // 4. Four Individual Exotic Holding Cells
    const cellPositions = [
      new THREE.Vector3(-7.4, 0.15, 0.8),
      new THREE.Vector3(-3.9, 0.15, -0.35),
      new THREE.Vector3(3.9, 0.15, -0.35),
      new THREE.Vector3(7.4, 0.15, 0.8),
    ];

    cellPositions.forEach((pos, idx) => {
      const cell = this.buildHoldingCell(idx, pos);
      this.holdingCells.push(cell);
      this.scene.add(cell.group);
    });

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('mousemove', this.handleMouseMove);
    this.animate();
  }

  private buildFacilityLightingAndDeck(): void {
    const hemi = new THREE.HemisphereLight(0x52a8ff, 0x050811, 0.55);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xaad8ff, 1.8);
    keyLight.position.set(6, 12, 8);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x28c8ff, 1.1);
    rimLight.position.set(-8, 4, -10);
    this.scene.add(rimLight);

    // Brushed Dark Titanium Lab Deck Floor
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x0a101b,
      metalness: 0.88,
      roughness: 0.28,
    });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(24, 0.5, 10), deckMat);
    floor.position.set(0, -2.55, 0.2);
    this.scene.add(floor);

    // Overhead Containment Gantry Beam
    const gantry = new THREE.Mesh(new THREE.BoxGeometry(22, 0.45, 2.8), deckMat);
    gantry.position.set(0, 3.0, 0.2);
    this.scene.add(gantry);

    // Subtle Glowing Coolant Conduit Strips
    const stripMat = new THREE.MeshBasicMaterial({ color: 0x1ee6ff });
    const floorStrip = new THREE.Mesh(new THREE.BoxGeometry(20, 0.03, 0.06), stripMat);
    floorStrip.position.set(0, -2.29, 2.6);
    this.scene.add(floorStrip);
  }

  private buildSynthesisChamber(): THREE.Group {
    const group = new THREE.Group();
    group.position.set(0, 0.2, 0.35);

    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x141d2e,
      metalness: 0.92,
      roughness: 0.22,
    });

    // Base & Top Pedestal Rings
    const basePedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.85, 0.42, 48), metalMat);
    basePedestal.position.y = -2.32;
    group.add(basePedestal);

    const topEmitter = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.25, 0.42, 48), metalMat);
    topEmitter.position.y = 2.45;
    group.add(topEmitter);

    // Rotating Magnetic Containment Rings
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x1c2c44,
      metalness: 0.95,
      roughness: 0.16,
      emissive: 0x0a3855,
      emissiveIntensity: 0.65,
    });

    const ringRadii = [1.55, 1.32, 1.12];
    ringRadii.forEach((r, i) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.032, 20, 96), ringMat);
      ring.rotation.x = Math.PI * 0.25 * i;
      group.add(ring);
      this.crucibleRings.push(ring);
    });

    // Central High-Detail Morphing DNA Crucible Core
    const coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.72, 40), this.crucibleMat);
    group.add(coreMesh);

    const coreLight = new THREE.PointLight(0x52e5ff, 3.5, 9);
    group.add(coreLight);

    const coneMat = createVolumetricConeMaterial(0x52e5ff);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.55, 4.4, 32, 1, true), coneMat);
    cone.position.y = 0.1;
    group.add(cone);

    return group;
  }

  private buildHoldingCell(index: number, position: THREE.Vector3): HoldingCell {
    const group = new THREE.Group();
    group.position.copy(position);

    const accentColors = [0x26ffaa, 0x3ac8ff, 0xff8c3a, 0xd452ff];
    const accent = accentColors[index];

    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x121926,
      metalness: 0.9,
      roughness: 0.25,
    });

    // Armored Top & Bottom Caps
    const baseCap = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.28, 0.36, 48), housingMat);
    baseCap.position.y = -2.25;
    group.add(baseCap);

    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.15, 0.32, 48), housingMat);
    topCap.position.y = 2.35;
    group.add(topCap);

    // Physical Containment Glass Cylinder
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xd8f3ff,
      transparent: true,
      opacity: 0.13,
      roughness: 0.06,
      metalness: 0.05,
      ior: 1.52,
      reflectivity: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const glassTank = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.08, 4.3, 48, 1, true), glassMat);
    glassTank.position.y = 0.05;
    group.add(glassTank);

    // Volumetric Overhead Emitter Cone
    const coneMat = createVolumetricConeMaterial(accent);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.98, 4.1, 32, 1, true), coneMat);
    cone.position.y = 0.12;
    group.add(cone);

    // Suspended Microscopic Spores inside the tank
    const sporeCount = 140;
    const sporeGeo = new THREE.BufferGeometry();
    const sporePos = new Float32Array(sporeCount * 3);
    for (let i = 0; i < sporeCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.85;
      sporePos[i * 3] = Math.cos(a) * r;
      sporePos[i * 3 + 1] = (Math.random() - 0.5) * 3.6;
      sporePos[i * 3 + 2] = Math.sin(a) * r;
    }
    sporeGeo.setAttribute('position', new THREE.BufferAttribute(sporePos, 3));
    const sporeMat = new THREE.PointsMaterial({
      color: accent,
      size: 0.032,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particles = new THREE.Points(sporeGeo, sporeMat);
    group.add(particles);

    const cellLight = new THREE.PointLight(accent, 3.0, 7.5);
    cellLight.position.set(0, 1.4, 0.4);
    group.add(cellLight);

    // Build Specimen Based on DNA Domain
    let specimenUpdate: (time: number, uv: number, flux: number, rad: number) => void;

    if (index === 0) {
      // CELL 01: CARBON (Subsurface-Scattered Slime-Coral)
      const mat = createCarbonOrganismMaterial();
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.68, 40), mat);
      mesh.position.y = -0.15;
      group.add(mesh);

      specimenUpdate = (time, uv, flux, rad) => {
        mat.uniforms.uTime.value = time;
        mat.uniforms.uUV.value = uv;
        mat.uniforms.uFlux.value = flux;
        mat.uniforms.uRad.value = rad;
        mesh.rotation.y = time * 0.22;
      };
    } else if (index === 1) {
      // CELL 02: SILICA (Faceted Piezo-Quartz Spire Cluster)
      const mat = createSilicaCrystalMaterial();
      const cluster = new THREE.Group();
      cluster.position.y = -0.35;
      const spires = [
        { s: [0.35, 1.45, 0.35], p: [0, 0.1, 0], r: [0.08, 0.2, 0.05] },
        { s: [0.24, 1.05, 0.24], p: [-0.28, -0.15, 0.18], r: [0.25, 0.5, 0.35] },
        { s: [0.22, 0.95, 0.22], p: [0.28, -0.18, -0.12], r: [-0.22, 0.1, -0.38] },
        { s: [0.18, 0.78, 0.18], p: [0.12, -0.25, 0.28], r: [0.42, -0.3, -0.15] },
      ];
      spires.forEach((sp) => {
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 1), mat);
        crystal.scale.set(sp.s[0], sp.s[1], sp.s[2]);
        crystal.position.set(sp.p[0], sp.p[1], sp.p[2]);
        crystal.rotation.set(sp.r[0], sp.r[1], sp.r[2]);
        cluster.add(crystal);
      });
      group.add(cluster);

      specimenUpdate = (time, uv, flux, rad) => {
        mat.uniforms.uTime.value = time;
        mat.uniforms.uUV.value = uv;
        mat.uniforms.uFlux.value = flux;
        mat.uniforms.uRad.value = rad;
        cluster.rotation.y = time * 0.18;
      };
    } else if (index === 2) {
      // CELL 03: BIO-MECH (Articulated Cybernetic Core & Orbiting Drones)
      const mechGroup = new THREE.Group();
      const darkChrome = new THREE.MeshStandardMaterial({
        color: 0x161c28,
        metalness: 0.96,
        roughness: 0.15,
      });
      const conduitMat = new THREE.MeshStandardMaterial({
        color: 0xff6b2b,
        emissive: 0xff5a1f,
        emissiveIntensity: 2.2,
        roughness: 0.2,
      });
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 2), darkChrome);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.22, 32, 32), conduitMat);
      eye.position.z = 0.28;
      mechGroup.add(core, eye);

      const gyro1 = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.035, 16, 64), darkChrome);
      const gyro2 = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.02, 16, 64), conduitMat);
      mechGroup.add(gyro1, gyro2);
      group.add(mechGroup);

      specimenUpdate = (time, uv, flux, rad) => {
        const speed = 0.6 + flux * 1.4;
        gyro1.rotation.x = time * speed;
        gyro1.rotation.y = time * speed * 0.7;
        gyro2.rotation.y = -time * speed * 1.3;
        gyro2.rotation.z = time * 0.5;
        mechGroup.position.y = Math.sin(time * 1.5) * 0.15;
        conduitMat.emissiveIntensity = 1.2 + uv * 1.4 + rad * 1.2;
      };
    } else {
      // CELL 04: LIGHT-FORM (Photonic Plasma Entity & Phase Halos)
      const mat = createLightFormMaterial();
      const plasmaSphere = new THREE.Mesh(new THREE.SphereGeometry(0.68, 64, 64), mat);
      const innerCore = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 32, 32),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.4, 3.2) })
      );
      group.add(plasmaSphere, innerCore);

      specimenUpdate = (time, uv, flux, rad) => {
        mat.uniforms.uTime.value = time;
        mat.uniforms.uUV.value = uv;
        mat.uniforms.uFlux.value = flux;
        mat.uniforms.uRad.value = rad;
        plasmaSphere.position.y = Math.sin(time * 2.0) * 0.18;
        innerCore.position.y = plasmaSphere.position.y;
        const s = 1.0 + Math.sin(time * 3.5) * 0.08 * flux;
        innerCore.scale.setScalar(s);
      };
    }

    return {
      index,
      group,
      position,
      light: cellLight,
      coneMat,
      particles,
      specimenUpdate,
      env: { uv: 0.75, flux: 0.55, rad: 0.3 },
    };
  }

  public setTarget(target: ViewTarget): void {
    this.activeTarget = target;
  }

  public setCrucibleMix(carbon: number, silica: number, biomech: number, light: number): void {
    const sum = Math.max(0.001, carbon + silica + biomech + light);
    this.crucibleMat.uniforms.uWeights.value.set(carbon / sum, silica / sum, biomech / sum, light / sum);
  }

  public triggerSpliceFlash(): void {
    this.spliceFlash = 1.0;
  }

  public setCellEnvironment(cellIndex: number, uv: number, flux: number, rad: number): void {
    const cell = this.holdingCells[cellIndex];
    if (!cell) return;
    cell.env = { uv, flux, rad };
    cell.coneMat.uniforms.uIntensity.value = uv;
    cell.light.intensity = 1.2 + uv * 3.0;
  }

  private handleMouseMove = (e: MouseEvent): void => {
    this.mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    this.mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
  };

  private handleResize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio, 2);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);
  };

  private getTargetCameraPose(): { pos: THREE.Vector3; look: THREE.Vector3 } {
    const px = this.mouseNDC.x * 0.35;
    const py = this.mouseNDC.y * 0.22;

    if (this.activeTarget === 'overview') {
      return {
        pos: new THREE.Vector3(px, 1.15 + py, 14.2),
        look: new THREE.Vector3(0, 0.1, 0),
      };
    }
    if (this.activeTarget === 'synthesis') {
      return {
        pos: new THREE.Vector3(px * 0.5, 0.35 + py * 0.5, 5.1),
        look: new THREE.Vector3(0, 0.15, 0.35),
      };
    }
    const idx = parseInt(this.activeTarget.split('-')[1], 10);
    const cell = this.holdingCells[idx];
    return {
      pos: new THREE.Vector3(cell.position.x + px * 0.35, 0.25 + py * 0.35, cell.position.z + 4.05),
      look: new THREE.Vector3(cell.position.x, 0.05, cell.position.z),
    };
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    // FPS Counter
    this.frameCount++;
    this.fpsAccum += dt;
    if (this.fpsAccum >= 0.5) {
      this.onFpsUpdate?.(Math.round(this.frameCount / this.fpsAccum));
      this.frameCount = 0;
      this.fpsAccum = 0;
    }

    // Smooth camera damping
    const pose = this.getTargetCameraPose();
    const damp = 1 - Math.exp(-5.5 * dt);
    this.camPosCurrent.lerp(pose.pos, damp);
    this.camLookCurrent.lerp(pose.look, damp);
    this.camera.position.copy(this.camPosCurrent);
    this.camera.lookAt(this.camLookCurrent);

    // Update Orbital Vista Parallax
    this.spaceMat.uniforms.uTime.value = elapsed;
    this.spaceMat.uniforms.uParallax.value.lerp(this.mouseNDC, damp);

    // Update Synthesis Crucible
    this.spliceFlash = Math.max(0, this.spliceFlash - dt * 2.2);
    this.crucibleMat.uniforms.uTime.value = elapsed;
    this.crucibleMat.uniforms.uSpliceFlash.value = this.spliceFlash;
    this.crucibleRings.forEach((ring, i) => {
      ring.rotation.y += dt * (0.45 + i * 0.25 + this.spliceFlash * 3.0);
      ring.rotation.z += dt * (0.2 - i * 0.12);
    });

    // Update Holding Cells
    this.holdingCells.forEach((cell) => {
      cell.coneMat.uniforms.uTime.value = elapsed;
      cell.particles.rotation.y = elapsed * (0.08 + cell.env.flux * 0.12);
      cell.specimenUpdate(elapsed, cell.env.uv, cell.env.flux, cell.env.rad);
    });

    this.composer.render();
  };
}
