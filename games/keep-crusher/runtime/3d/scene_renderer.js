/**
 * Keep Crusher — AAA Three.js WebGL2 Scene Renderer
 * Features:
 * - Procedural PMREMGenerator Biome Environment IBL (rich metallic steel, bronze & gold reflections!)
 * - Calibrated HDR UnrealBloomPass (threshold 1.25 — zero specular whiteout!)
 * - Architectural Castle Meshes, Live Suspension Chains/Ropes, Blueprint Ghost + Snap Grid
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

import { ProceduralMaterialLibrary } from './procedural_textures.js';
import { buildDioramaEnvironment } from './diorama_builder.js';
import { SiegeEngineRig3D, createPayloadMesh } from './siege_engines_3d.js';
import { createBlockVisualMesh, createEntityMesh } from './entities_3d.js';
import { SiegeVfxManager } from './vfx_manager.js';
import { SiegeCameraRig } from './camera_rig.js';
import { SIEGE_ORIGIN } from '../sim/ballistics.js';
import { batchStaticSubmeshes, disposeObjectGeometries } from './mesh_batching.js';

const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
const unitBoxEdges = new THREE.EdgesGeometry(unitBoxGeo);
const chainRodGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 6);
chainRodGeo.userData.shared = true;
const chainIronMat = new THREE.MeshStandardMaterial({ color: 0x525b68, roughness: 0.35, metalness: 0.85 });

export class SiegeSceneRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();
    this.envRenderTarget = null;

    this.scene = new THREE.Scene();
    this.materialLib = new ProceduralMaterialLibrary();
    this.cameraRig = new SiegeCameraRig(window.innerWidth / window.innerHeight);

    this._setupLighting();
    this._setupPostProcessing();

    this.diorama = null;
    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);

    this.siegeRig = new SiegeEngineRig3D(true);
    this.siegeRig.root.position.set(SIEGE_ORIGIN[0], SIEGE_ORIGIN[1], SIEGE_ORIGIN[2]);
    this.scene.add(this.siegeRig.root);

    this.vfx = new SiegeVfxManager(this.scene);

    // Workshop 3D Turntable Stage Group
    this.workshopGroup = new THREE.Group();
    this.workshopGroup.visible = false;
    this._buildWorkshopTurntable();
    this.scene.add(this.workshopGroup);

    // Castle Architect Holographic Blueprint Ghost + Snap Grid
    this.architectGhost = new THREE.Group();
    const ghostFill = new THREE.Mesh(
      unitBoxGeo,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.32,
        depthWrite: false
      })
    );
    const ghostWire = new THREE.LineSegments(
      unitBoxEdges,
      new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.92 })
    );
    this.architectGhost.add(ghostFill, ghostWire);
    this.architectGhost.userData = { ghostFill, ghostWire };
    this.architectGhost.visible = false;
    this.scene.add(this.architectGhost);

    this.architectGrid = new THREE.GridHelper(26, 40, 0xf59e0b, 0x475569);
    this.architectGrid.position.set(18.5, 0.03, 0);
    this.architectGrid.material.transparent = true;
    this.architectGrid.material.opacity = 0.28;
    this.architectGrid.visible = false;
    this.scene.add(this.architectGrid);

    this.blockMeshes = new Map();
    this.entityMeshes = new Map();
    this.projectileMeshes = new Map();
    this.constraintMeshes = new Map();

    this.hoveredDeleteId = null;
    this.hoveredAimId = null;
    this.xrayActive = false;
    this.pipVisible = false;
    this.time = 0;
    this._shockAge = 99.0;
    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    this.loadBiomeEnvironment('greenwood');
  }

  _setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x4b5563, 0.72);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4d6, 1.95);
    this.sunLight.position.set(-16, 40, 24);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 120;
    this.sunLight.shadow.camera.left = -44;
    this.sunLight.shadow.camera.right = 40;
    this.sunLight.shadow.camera.top = 28;
    this.sunLight.shadow.camera.bottom = -28;
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0x93c5fd, 0.58);
    this.rimLight.position.set(28, 18, -26);
    this.scene.add(this.rimLight);
  }

  _buildBiomeIBL(palette, biome) {
    const envScene = new THREE.Scene();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(40, 16, 12),
      new THREE.MeshBasicMaterial({ color: palette.skyTop, side: THREE.BackSide })
    );
    const horizon = new THREE.Mesh(
      new THREE.CylinderGeometry(38, 38, 18, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: palette.skyBottom, side: THREE.BackSide })
    );
    const sunCard = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff7ed, side: THREE.DoubleSide })
    );
    sunCard.position.set(-14, 22, 16);
    sunCard.lookAt(0, 0, 0);

    const bounceColor = biome === 'ironcrown' ? 0xff5500 : 0x64748b;
    const groundCard = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 50),
      new THREE.MeshBasicMaterial({ color: bounceColor, side: THREE.DoubleSide })
    );
    groundCard.rotation.x = -Math.PI * 0.5;
    groundCard.position.y = -12;

    envScene.add(dome, horizon, sunCard, groundCard);

    const rt = this.pmremGenerator.fromScene(envScene, 0.04);
    envScene.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    return rt;
  }

  _setupPostProcessing() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.composer = new EffectComposer(this.renderer);

    // Hardware DepthTextures on both ping-pong FBOs. The SSAO pass runs IMMEDIATELY after the scene
    // RenderPass and samples readBuffer.depthTexture (the buffer the scene was just drawn into).
    // Previously SSAO ran as the very last pass and sampled writeBuffer's depth, which only ever held
    // cleared values (the FXAA/Output full-screen passes clear depth via autoClear), so AO was a
    // verified no-op: 0 of 1,440,000 pixels changed when it was toggled.
    this._dummyDepthTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    this._dummyDepthTex.needsUpdate = true;
    const pr = this.renderer.getPixelRatio();
    this.depthTex1 = new THREE.DepthTexture(Math.round(w * pr), Math.round(h * pr));
    this.depthTex1.type = THREE.UnsignedIntType;
    this.depthTex2 = new THREE.DepthTexture(Math.round(w * pr), Math.round(h * pr));
    this.depthTex2.type = THREE.UnsignedIntType;
    this.composer.renderTarget1.depthTexture = this.depthTex1;
    this.composer.renderTarget2.depthTexture = this.depthTex2;

    this.renderPass = new RenderPass(this.scene, this.cameraRig.camera);

    // --- Pass 2: Screen-space crevice AO (linear HDR, before bloom/tonemap) ---
    const aoPass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: this._dummyDepthTex },
        uTexel: { value: new THREE.Vector2(1 / (w * pr), 1 / (h * pr)) },
        uCamNear: { value: this.cameraRig.camera.near },
        uCamFar: { value: this.cameraRig.camera.far },
        uStrength: { value: 0.7 },
        uRadiusPx: { value: 7.0 }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform vec2 uTexel;
        uniform float uCamNear;
        uniform float uCamFar;
        uniform float uStrength;
        uniform float uRadiusPx;
        varying vec2 vUv;

        float linDepth(vec2 uv) {
          float z = texture2D(tDepth, uv).r;
          float ndc = z * 2.0 - 1.0;
          return (2.0 * uCamNear * uCamFar) / max(0.001, uCamFar + uCamNear - ndc * (uCamFar - uCamNear));
        }

        // Concavity test on an opposing sample pair: on a flat (even steeply tilted) surface the two
        // depth deltas cancel out, so ground and walls are NOT darkened; only true creases where both
        // neighbours sit in front of the centre (wall/ground joints, under eaves, between merlons) are.
        float pairOcc(vec2 off, float dC, float range) {
          float dA = dC - linDepth(vUv + off);
          float dB = dC - linDepth(vUv - off);
          float conc = 0.5 * (dA + dB);
          float valid = 1.0 - smoothstep(range * 0.6, range, max(dA, dB));
          return smoothstep(0.015, 0.22, conc) * valid;
        }

        void main() {
          vec4 src = texture2D(tDiffuse, vUv);
          float dC = linDepth(vUv);
          if (dC > uCamFar * 0.8 || uStrength < 0.01) {
            gl_FragColor = src;
            return;
          }
          float scale = clamp(30.0 / dC, 0.6, 2.2);
          vec2 r = uTexel * uRadiusPx * scale;
          float range = 1.4 + dC * 0.04;
          float occ = 0.0;
          occ += pairOcc(vec2(r.x, 0.0), dC, range);
          occ += pairOcc(vec2(0.0, r.y), dC, range);
          occ += pairOcc(vec2(r.x, r.y) * 0.7, dC, range);
          occ += pairOcc(vec2(r.x, -r.y) * 0.7, dC, range);
          occ += pairOcc(vec2(r.x, 0.0) * 2.2, dC, range) * 0.8;
          occ += pairOcc(vec2(0.0, r.y) * 2.2, dC, range) * 0.8;
          float ao = clamp(1.0 - (occ / 5.6) * uStrength, 0.4, 1.0);
          gl_FragColor = vec4(src.rgb * ao, src.a);
        }
      `
    });
    const renderer = this.renderer;
    const baseAoRender = aoPass.render.bind(aoPass);
    aoPass.render = (r, writeBuffer, readBuffer, deltaTime, maskActive) => {
      aoPass.material.uniforms.tDepth.value = readBuffer.depthTexture || this._dummyDepthTex;
      aoPass.material.uniforms.uCamNear.value = this.cameraRig.camera.near;
      aoPass.material.uniforms.uCamFar.value = this.cameraRig.camera.far;
      baseAoRender(r, writeBuffer, readBuffer, deltaTime, maskActive);
      aoPass.material.uniforms.tDepth.value = this._dummyDepthTex;
    };
    this.aoPass = aoPass;

    // Threshold 1.25 ensures ONLY true HDR emissive flames/lava/gems bloom — zero metal glare!
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.36, 0.48, 1.25);
    this.outputPass = new OutputPass();
    this.fxaaPass = new FXAAPass();
    this.fxaaPass.material.uniforms['resolution'].value.set(1 / (w * pr), 1 / (h * pr));

    // --- Final Cinema Pass (to screen): shockwave refraction + micro-contrast + vignette + flash ---
    this.gradePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uTexel: { value: new THREE.Vector2(1 / (w * pr), 1 / (h * pr)) },
        uShockCenter: { value: new THREE.Vector2(0.5, 0.5) },
        uShockAge: { value: 99.0 },
        uShockAmp: { value: 0.022 },
        uAspect: { value: w / h },
        uSharpen: { value: 0.26 },
        uLetterbox: { value: 0.0 },
        uFlash: { value: 0.0 }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexel;
        uniform vec2 uShockCenter;
        uniform float uShockAge;
        uniform float uShockAmp;
        uniform float uAspect;
        uniform float uSharpen;
        uniform float uLetterbox;
        uniform float uFlash;
        varying vec2 vUv;

        void main() {
          vec2 sampleUv = vUv;
          float ring = 0.0;
          if (uShockAge < 1.0) {
            vec2 delta = sampleUv - uShockCenter;
            vec2 corr = vec2(delta.x * uAspect, delta.y);
            float dist = length(corr);
            float ringR = uShockAge * 0.55;
            ring = exp(-pow((dist - ringR) * 22.0, 2.0)) * (1.0 - uShockAge);
            if (dist > 0.001) {
              sampleUv = clamp(sampleUv + normalize(delta) * ring * uShockAmp, vec2(0.001), vec2(0.999));
            }
          }

          vec3 c = texture2D(tDiffuse, sampleUv).rgb;
          vec3 blur = 0.25 * (
            texture2D(tDiffuse, sampleUv + vec2(uTexel.x, 0.0)).rgb +
            texture2D(tDiffuse, sampleUv - vec2(uTexel.x, 0.0)).rgb +
            texture2D(tDiffuse, sampleUv + vec2(0.0, uTexel.y)).rgb +
            texture2D(tDiffuse, sampleUv - vec2(0.0, uTexel.y)).rgb
          );
          c = clamp(c + (c - blur) * uSharpen, 0.0, 1.0);
          // Faint warm rim on the travelling shock ring so the wave reads, not just the warp.
          c += vec3(1.0, 0.82, 0.55) * ring * 0.05 * step(0.001, uShockAmp);
          c = mix(c, vec3(1.0, 0.93, 0.8), clamp(uFlash, 0.0, 1.0));

          vec2 d = (vUv - 0.5) * vec2(1.12, 1.0);
          float vig = clamp(1.0 - dot(d, d) * 0.26, 0.78, 1.0);
          c *= vig;
          // Cinematic kill-cam letterbox bars
          if (uLetterbox > 0.0 && (vUv.y < uLetterbox || vUv.y > 1.0 - uLetterbox)) c = vec3(0.0);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `
    });

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.aoPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.fxaaPass);
    this.composer.addPass(this.gradePass);

    this.quality = 'high';
    this.reducedFlash = false;
    this._flash = 0;
    this._letterbox = 0;
    this._letterboxTarget = 0;
  }

  /**
   * Graphics quality presets. 'low' targets integrated GPUs / phones.
   */
  setQuality(level = 'high') {
    const q = ['low', 'medium', 'high'].includes(level) ? level : 'high';
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    const pr = q === 'low' ? Math.min(dpr, 1) * 0.85 : q === 'medium' ? Math.min(dpr, 1.25) : Math.min(dpr, 2);
    const shadows = q !== 'low';
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.scene.traverse((o) => {
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) m.needsUpdate = true;
      });
    }
    this.sunLight.castShadow = shadows;
    const mapSize = q === 'high' ? 2048 : 1024;
    if (this.sunLight.shadow.mapSize.x !== mapSize) {
      this.sunLight.shadow.mapSize.set(mapSize, mapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    // Shadow-map type is a shader-program key in three.js: changing it recompiles every lit material
    // (multi-second freeze on weak GPUs). Keep it fixed; medium saves cost via the smaller map instead.
    this.aoPass.enabled = q === 'high';
    this.bloomPass.enabled = q !== 'low';
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    this.onResize();
  }

  setAccessibility({ reducedFlash = false, reducedShake = false } = {}) {
    this.reducedFlash = Boolean(reducedFlash);
    this.gradePass.material.uniforms.uShockAmp.value = this.reducedFlash ? 0.0 : 0.022;
    this.cameraRig.shakeScale = reducedShake ? 0.25 : 1.0;
    this.vfx.reducedFlash = this.reducedFlash;
  }

  /** Brief full-screen white-hot flash (suppressed by Reduced Flash). */
  flashScreen(amount = 0.35) {
    if (this.reducedFlash) return;
    this._flash = Math.max(this._flash, Math.min(0.6, amount));
  }

  setLetterbox(active) {
    this._letterboxTarget = active ? 0.095 : 0;
  }

  triggerScreenShockwave(worldPos) {
    const scr = this.projectToScreen(worldPos);
    if (!scr || !this.gradePass) return;
    const u = Math.max(0.05, Math.min(0.95, scr.x / Math.max(1, window.innerWidth)));
    const v = Math.max(0.05, Math.min(0.95, 1.0 - scr.y / Math.max(1, window.innerHeight)));
    this.gradePass.material.uniforms.uShockCenter.value.set(u, v);
    this._shockAge = 0.0;
  }

  /**
   * Raycasts 3D screen cursor against Castle Blocks, Garrison Defenders, Fortress Island,
   * or Vertical Sky-Lob Plane above the Keep so direct 3D mouse aiming is 100% intuitive!
   */
  resolveBattleAimTarget(clientX, clientY, fallbackPlaneX = 18.5, sim = null) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return { valid: true, point: [18.5, 3.0, 0], planeX: 18.5, targetTag: 'FORTRESS KEEP' };
    }
    this._ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this._raycaster.setFromCamera(this._ndc, this.cameraRig.camera);

    // 1. Check direct raycast hit on Castle Blocks or Defenders!
    const hits = this._raycaster.intersectObjects(this.worldGroup.children, true);
    for (const h of hits) {
      if (h.point.x < 1.5) continue;
      let rootObj = h.object;
      while (rootObj.parent && rootObj.parent !== this.worldGroup) {
        rootObj = rootObj.parent;
      }
      const aimId = rootObj.userData?.simId || null;
      const tag = rootObj.userData?.targetLabel || 'CASTLE STRUCTURE';
      if (aimId && this.projectileMeshes.has(aimId)) continue;
      this.hoveredAimId = aimId;
      return {
        valid: true,
        point: [h.point.x, h.point.y, h.point.z],
        planeX: Math.max(8.5, Math.min(32.5, h.point.x)),
        targetTag: tag
      };
    }

    this.hoveredAimId = null;
    const ray = this._raycaster.ray;

    // 2. Check intersection with y = 0 Fortress Island / Moat Foreground!
    if (ray.direction.y < -0.015) {
      const groundHit = new THREE.Vector3();
      if (ray.intersectPlane(this._groundPlane, groundHit)) {
        if (groundHit.x >= -12.5 && groundHit.x <= 40.0 && Math.abs(groundHit.z) <= 21.5) {
          return {
            valid: true,
            point: [groundHit.x, 0.45, groundHit.z],
            planeX: Math.max(8.5, Math.min(32.5, groundHit.x)),
            targetTag: groundHit.x < 3.2 ? 'MOAT FOREGROUND' : 'COURTYARD GROUND'
          };
        }
        // Clicked on own Siege Camp (behind x = -12.5) or way off the table!
        if (groundHit.x < -12.5 || Math.abs(groundHit.z) > 22.5) {
          return {
            valid: false,
            reason:
              groundHit.x < -12.5
                ? 'Point across the moat at the enemy Keep'
                : 'Outside launcher firing sector'
          };
        }
      }
    }

    // 3. Sky-Lob Plane: intersect vertical plane X = fallbackPlaneX above the Keep!
    const planeX = Math.max(9.0, Math.min(31.5, fallbackPlaneX || 18.5));
    if (Math.abs(ray.direction.x) > 0.04) {
      const t = (planeX - ray.origin.x) / ray.direction.x;
      if (t > 2.0) {
        const skyY = ray.origin.y + ray.direction.y * t;
        const skyZ = ray.origin.z + ray.direction.z * t;
        if (Math.abs(skyZ) <= 23.0 && skyY >= -1.0) {
          return {
            valid: true,
            point: [planeX, Math.min(30.0, Math.max(1.2, skyY)), skyZ],
            planeX,
            targetTag: skyY > 9.0 ? 'HIGH-ARC SKY LOB' : 'KEEP AIRSPACE'
          };
        }
      }
    }

    return {
      valid: false,
      reason: 'Point forward at the enemy stronghold'
    };
  }

  _buildWorkshopTurntable() {
    const platformMat = new THREE.MeshStandardMaterial({
      color: 0x2b211a,
      roughness: 0.46,
      metalness: 0.36
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd99b26,
      roughness: 0.3,
      metalness: 0.84
    });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.6, 0.65, 40), platformMat);
    disc.position.y = -0.33;
    disc.receiveShadow = true;
    const gearRim = new THREE.Mesh(new THREE.TorusGeometry(5.35, 0.14, 10, 44), brassMat);
    gearRim.rotation.x = Math.PI * 0.5;
    gearRim.position.y = -0.05;

    this.turntableSpinGroup = new THREE.Group();
    this.turntableEngineRig = new SiegeEngineRig3D(false);
    this.turntableEngineRig.root.position.set(-0.6, 0, 0);
    this.turntablePayloadPedestal = new THREE.Group();
    this.turntablePayloadPedestal.position.set(2.9, 1.35, 1.6);

    const pedCol = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.92, 1.1, 18), platformMat);
    pedCol.position.set(2.9, 0.55, 1.6);
    pedCol.castShadow = true;
    const pedCap = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.14, 18), brassMat);
    pedCap.position.set(2.9, 1.12, 1.6);

    this.turntableSpinGroup.add(
      disc,
      gearRim,
      pedCol,
      pedCap,
      this.turntableEngineRig.root,
      this.turntablePayloadPedestal
    );

    const keySpot = new THREE.SpotLight(0xffe2a8, 26, 30, Math.PI / 3.4, 0.55, 1.3);
    keySpot.position.set(5.5, 8.2, 6.5);
    keySpot.castShadow = true;
    const rimSpot = new THREE.PointLight(0x60a5fa, 12, 24, 1.4);
    rimSpot.position.set(-6.0, 4.8, -5.0);
    const bounceFill = new THREE.PointLight(0xf59e0b, 6.5, 18, 1.4);
    bounceFill.position.set(0, 1.5, 5.5);

    this.workshopGroup.add(this.turntableSpinGroup, keySpot, keySpot.target, rimSpot, bounceFill);
  }

  setWorkshopMode(enabled, engineId = 'trebuchet', payloadId = 'boulder') {
    this.workshopGroup.visible = enabled;
    this.worldGroup.visible = !enabled;
    this.siegeRig.root.visible = !enabled;
    this.vfx.root.visible = !enabled;
    if (this.diorama) this.diorama.group.visible = !enabled;

    this.sunLight.visible = !enabled;
    this.rimLight.visible = !enabled;

    if (enabled) {
      this.scene.background = new THREE.Color(0x14110f);
      this.scene.fog = new THREE.FogExp2(0x14110f, 0.018);
      this.turntableEngineRig.setChassis(engineId, payloadId);
      while (this.turntablePayloadPedestal.children.length) {
        this.turntablePayloadPedestal.remove(this.turntablePayloadPedestal.children[0]);
      }
      const pMesh = createPayloadMesh(payloadId);
      pMesh.scale.setScalar(1.25);
      this.turntablePayloadPedestal.add(pMesh);
      this.cameraRig.setWorkshopTurntableView();
    } else if (this.diorama) {
      this.scene.background = null;
      this.scene.fog = new THREE.FogExp2(this.diorama.palette.fog, 0.0042);
    }
  }

  loadBiomeEnvironment(biome = 'greenwood') {
    // Diorama + IBL are cached per biome. They used to be rebuilt (and never disposed) on every
    // battle start and every duel turn, leaking ~390 GPU geometries and 5 textures per rebuild.
    if (!this._dioramaCache) this._dioramaCache = new Map();
    if (this.diorama && this.diorama.biome === biome && this.diorama.group.parent === this.scene) {
      this.scene.fog = new THREE.FogExp2(this.diorama.palette.fog, 0.0042);
      return;
    }
    if (this.diorama) {
      this.scene.remove(this.diorama.group);
    }
    let cached = this._dioramaCache.get(biome);
    if (!cached) {
      const d = buildDioramaEnvironment(biome, this.materialLib);
      d.biome = biome;
      const stats = batchStaticSubmeshes(d.group, { keep: d.animatedNodes || [] });
      d.batchStats = stats;
      cached = { diorama: d, env: null };
      this._dioramaCache.set(biome, cached);
    }
    this.diorama = cached.diorama;
    this.diorama.group.visible = !this.workshopGroup?.visible;
    this.scene.add(this.diorama.group);
    this.scene.fog = new THREE.FogExp2(this.diorama.palette.fog, 0.0042);
    if (!cached.env) {
      cached.env = this._buildBiomeIBL(this.diorama.palette, biome);
    }
    this.scene.environment = cached.env.texture;
    this.scene.environmentIntensity = biome === 'ironcrown' ? 1.15 : 0.92;

    if (biome === 'ironcrown') {
      this.sunLight.color.setHex(0xffd2b3);
      this.hemiLight.groundColor.setHex(0x9a3412);
      this.rimLight.color.setHex(0xff6a00);
      this.rimLight.intensity = 0.9;
    } else if (biome === 'frostpeak') {
      this.sunLight.color.setHex(0xf0f9ff);
      this.hemiLight.groundColor.setHex(0x64748b);
      this.rimLight.color.setHex(0xbae6fd);
      this.rimLight.intensity = 0.65;
    } else {
      this.sunLight.color.setHex(0xfff4d6);
      this.hemiLight.groundColor.setHex(0x4b5563);
      this.rimLight.color.setHex(0x93c5fd);
      this.rimLight.intensity = 0.58;
    }
  }

  rebuildWorldFromSim(sim, engineId = 'trebuchet', currentPayloadId = 'boulder', teamVariant = 0) {
    this.clearDynamicMeshes();
    this.vfx.clearAll();
    this.loadBiomeEnvironment(sim.levelDef.biome || 'greenwood');
    this.siegeRig.setChassis(engineId, currentPayloadId);

    for (const blk of sim.blocks.values()) {
      const mesh = createBlockVisualMesh(blk, this.materialLib);
      batchStaticSubmeshes(mesh);
      mesh.userData.simId = blk.id;
      mesh.userData.targetLabel = blk.isKeystone
        ? 'KEYSTONE PILLAR ★'
        : blk.materialId === 'alchemist_barrel'
        ? 'POWDER BARREL 🛢'
        : blk.materialId === 'hanging_brazier'
        ? 'FIRE BRAZIER 🔥'
        : (blk.mat?.name || 'CASTLE WALL').toUpperCase();
      mesh.position.set(blk.body.position.x, blk.body.position.y, blk.body.position.z);
      mesh.quaternion.set(
        blk.body.quaternion.x,
        blk.body.quaternion.y,
        blk.body.quaternion.z,
        blk.body.quaternion.w
      );
      this.worldGroup.add(mesh);
      this.blockMeshes.set(blk.id, mesh);
    }

    for (const ent of sim.entities.values()) {
      const mesh = createEntityMesh(ent.type, teamVariant);
      batchStaticSubmeshes(mesh);
      mesh.userData.simId = ent.id;
      mesh.userData.targetLabel = (ent.typeDef?.name || 'GARRISON TARGET').toUpperCase();
      mesh.position.set(ent.body.position.x, ent.body.position.y, ent.body.position.z);
      mesh.quaternion.set(
        ent.body.quaternion.x,
        ent.body.quaternion.y,
        ent.body.quaternion.z,
        ent.body.quaternion.w
      );
      this.worldGroup.add(mesh);
      this.entityMeshes.set(ent.id, mesh);
    }
  }

  _disposeDynamicMesh(m) {
    this.worldGroup.remove(m);
    m.userData.primaryMaterial?.dispose();
    disposeObjectGeometries(m);
  }

  clearDynamicMeshes() {
    for (const m of this.blockMeshes.values()) {
      this._disposeDynamicMesh(m);
    }
    for (const m of this.entityMeshes.values()) {
      this._disposeDynamicMesh(m);
    }
    for (const m of this.projectileMeshes.values()) {
      this._disposeDynamicMesh(m);
    }
    for (const m of this.constraintMeshes.values()) {
      this.worldGroup.remove(m);
    }
    this.blockMeshes.clear();
    this.entityMeshes.clear();
    this.projectileMeshes.clear();
    this.constraintMeshes.clear();
  }

  syncSim(sim, dt) {
    this.time += dt;

    if (this.diorama && this.diorama.group.visible) {
      this.diorama.update(this.time, sim ? sim.wind : [0, 0, 0]);
    }

    if (this.workshopGroup.visible) {
      this.turntableSpinGroup.rotation.y += dt * 0.45;
      this.turntablePayloadPedestal.rotation.y -= dt * 1.1;
      return;
    }

    if (!sim) return;

    const xrayPulse = this.xrayActive ? 0.55 + 0.45 * Math.sin(this.time * 6.5) : 0;

    // Sync Block Rigid Bodies & Hue-Preserving Damage State
    for (const [id, blk] of sim.blocks.entries()) {
      const mesh = this.blockMeshes.get(id);
      if (!mesh) continue;
      if (blk.destroyed) {
        this._disposeDynamicMesh(mesh);
        this.blockMeshes.delete(id);
        continue;
      }
      mesh.position.set(blk.body.position.x, blk.body.position.y, blk.body.position.z);
      mesh.quaternion.set(
        blk.body.quaternion.x,
        blk.body.quaternion.y,
        blk.body.quaternion.z,
        blk.body.quaternion.w
      );

      const pMat = mesh.userData.primaryMaterial;
      if (pMat) {
        const hpRatio = Math.max(0, blk.hp / blk.maxHp);
        if (this.hoveredDeleteId === id) {
          pMat.emissive.setHex(0xdc2626);
          pMat.emissiveIntensity = 0.95;
        } else if (this.hoveredAimId === id) {
          pMat.emissive.setHex(blk.isKeystone ? 0xfbbf24 : 0xd97706);
          pMat.emissiveIntensity = 0.42 + 0.16 * Math.sin(this.time * 8.0);
        } else if (blk.burning) {
          pMat.emissive.setHex(0xff4800);
          pMat.emissiveIntensity = 1.35 + Math.sin(this.time * 16) * 0.35;
          if (Math.random() < 0.35) {
            this.vfx.spawnFlameTongue([
              blk.body.position.x,
              blk.body.position.y + blk.size[1] * 0.4,
              blk.body.position.z
            ]);
          }
        } else if (blk.frozen) {
          pMat.emissive.setHex(0x0284c7);
          pMat.emissiveIntensity = 0.75;
          pMat.color.setHex(0xbae6fd);
        } else if (this.xrayActive && (blk.isKeystone || blk.materialId === 'alchemist_barrel')) {
          pMat.emissive.setHex(blk.isKeystone ? 0xf59e0b : 0xef4444);
          pMat.emissiveIntensity = xrayPulse * 1.1;
        } else if (blk.materialId !== 'hanging_brazier' && blk.materialId !== 'alchemist_barrel') {
          pMat.emissive.setHex(0x000000);
          pMat.emissiveIntensity = 0;
        }

        if (hpRatio < 0.88 && !blk.burning && !blk.frozen && mesh.userData.baseColor) {
          const darken = 0.54 + 0.46 * hpRatio;
          pMat.color.copy(mesh.userData.baseColor).multiplyScalar(darken);
        }
      }
    }

    // Sync Live Rope-Bridge & Hanging-Brazier Iron Chains / Ropes!
    const upAxis = new THREE.Vector3(0, 1, 0);
    const activeConstraintKeys = new Set();
    sim.activeConstraints.forEach((c, idx) => {
      if (c.broken) return;
      const blkA = sim.blocks.get(c.idA);
      const blkB = sim.blocks.get(c.idB);
      if (!blkA || !blkB || blkA.destroyed || blkB.destroyed) return;

      activeConstraintKeys.add(idx);
      let rod = this.constraintMeshes.get(idx);
      if (!rod) {
        rod = new THREE.Mesh(chainRodGeo, chainIronMat);
        rod.castShadow = true;
        this.worldGroup.add(rod);
        this.constraintMeshes.set(idx, rod);
      }
      const pA = new THREE.Vector3(blkA.body.position.x, blkA.body.position.y, blkA.body.position.z);
      const pB = new THREE.Vector3(blkB.body.position.x, blkB.body.position.y, blkB.body.position.z);
      const diff = pB.clone().sub(pA);
      const len = Math.max(0.1, diff.length());
      rod.position.copy(pA).addScaledVector(diff, 0.5);
      rod.scale.set(1, len, 1);
      rod.quaternion.setFromUnitVectors(upAxis, diff.normalize());
    });
    for (const [k, rod] of this.constraintMeshes.entries()) {
      if (!activeConstraintKeys.has(k)) {
        this.worldGroup.remove(rod);
        this.constraintMeshes.delete(k);
      }
    }

    // Sync Garrison Entities, Idle Breathing, Incoming-Shot Alert Brace & Swaying Banners/Capes!
    const incomingProj = sim.projectiles.find((p) => !p.destroyed && !p.hasImpacted);
    for (const [id, ent] of sim.entities.entries()) {
      const mesh = this.entityMeshes.get(id);
      if (!mesh) continue;
      if (ent.defeated && ent.typeDef.isTreasure) {
        this._disposeDynamicMesh(mesh);
        this.entityMeshes.delete(id);
        continue;
      }
      mesh.position.set(ent.body.position.x, ent.body.position.y, ent.body.position.z);
      mesh.quaternion.set(
        ent.body.quaternion.x,
        ent.body.quaternion.y,
        ent.body.quaternion.z,
        ent.body.quaternion.w
      );
      if (ent.defeated) {
        // Ragdoll: limbs flail loosely for ~1.3 s while the body tumbles, THEN the defender fades.
        const rd = mesh.userData.ragdoll || (mesh.userData.ragdoll = { t: 0, seed: Math.random() * 10 });
        rd.t += dt;
        const rig = mesh.userData.animRig;
        if (rig && rd.t < 1.6) {
          const k = Math.max(0, 1 - rd.t / 1.6);
          const w = rd.t * 17 + rd.seed;
          if (rig.leftArm) rig.leftArm.rotation.set(Math.sin(w) * 1.3 * k, 0, -1.2 - Math.sin(w * 1.3) * 0.9 * k);
          if (rig.rightArm) rig.rightArm.rotation.set(Math.cos(w * 1.1) * 1.3 * k, 0, 1.2 + Math.cos(w * 0.9) * 0.9 * k);
          if (rig.headGroup) rig.headGroup.rotation.set(Math.sin(w * 0.7) * 0.6 * k, Math.cos(w * 0.5) * 0.5 * k, Math.sin(w) * 0.5 * k);
        }
        if (rd.t > 1.3) mesh.scale.multiplyScalar(Math.max(0.86, 1 - dt * 2.2));
        if (mesh.scale.x < 0.15) {
          this._disposeDynamicMesh(mesh);
          this.entityMeshes.delete(id);
        }
      } else {
        const phase = this.time * 3.2 + ent.initialPos[0] * 0.7 + ent.initialPos[2];
        if (mesh.userData.bannerCloth) {
          mesh.userData.bannerCloth.rotation.z = Math.sin(this.time * 4.5 + ent.initialPos[2]) * 0.16;
        }
        if (mesh.userData.capeMesh) {
          mesh.userData.capeMesh.rotation.z = 0.1 + Math.sin(this.time * 4.1 + ent.initialPos[0]) * 0.11;
        }
        if (mesh.userData.spinGem) {
          mesh.userData.spinGem.rotation.y += dt * 2.2;
        }
        // Flinch after a hit: quick squash (wide + short) that springs back, plus a head snap and arm flare below
        let hit = 0;
        if (mesh.userData.hitT > 0) {
          mesh.userData.hitT = Math.max(0, mesh.userData.hitT - dt / 0.28);
          hit = mesh.userData.hitT;
          const hp = mesh.userData.hitPower || 0.5;
          const sq = Math.sin(hit * Math.PI) * hp; // 0 -> peak -> 0
          mesh.scale.set(1 + 0.13 * sq, 1 - 0.17 * sq, 1 + 0.13 * sq);
          if (hit === 0) mesh.scale.set(1, 1, 1);
        }
        // Live character rig animations (idle breathing, shield brace & weapon flourish!)
        if (mesh.userData.animRig) {
          const rig = mesh.userData.animRig;
          let alert = 0;
          if (incomingProj) {
            const d = Math.hypot(
              incomingProj.body.position.x - ent.body.position.x,
              incomingProj.body.position.y - ent.body.position.y,
              incomingProj.body.position.z - ent.body.position.z
            );
            if (d < 18.0) alert = Math.min(1, (18.0 - d) / 10.0);
          }
          if (rig.headGroup) {
            rig.headGroup.rotation.y = Math.sin(phase * 0.55) * 0.16 * (1 - alert);
            rig.headGroup.rotation.z = alert * 0.14 - hit * 0.5; // head snaps back (-x faces the camera)
          }
          if (rig.leftArm) {
            rig.leftArm.rotation.z = -0.12 - alert * 0.55 + Math.sin(phase) * 0.06 - hit * 0.9;
          }
          if (rig.rightArm) {
            rig.rightArm.rotation.z = 0.12 + alert * 0.65 + Math.cos(phase * 1.1) * 0.1 + hit * 1.0;
          }
        }
      }
    }

    // Sync Active Projectiles + Flight Wake Trails
    const activeIds = new Set();
    for (const proj of sim.projectiles) {
      if (proj.destroyed) continue;
      activeIds.add(proj.id);
      let pMesh = this.projectileMeshes.get(proj.id);
      if (!pMesh) {
        pMesh = createPayloadMesh(proj.payloadId, proj.elementalTrait || 'none');
        this.worldGroup.add(pMesh);
        this.projectileMeshes.set(proj.id, pMesh);
      }
      pMesh.position.set(proj.body.position.x, proj.body.position.y, proj.body.position.z);

      if (!proj.hasImpacted && Math.random() < 0.72) {
        const wakeId =
          proj.elementalTrait === 'dragonfire' || proj.elementalTrait === 'hellfire'
            ? 'fireball'
            : proj.elementalTrait === 'lightning'
            ? 'cryo_sphere'
            : proj.payloadId;
        this.vfx.spawnProjectileWake(
          [proj.body.position.x, proj.body.position.y, proj.body.position.z],
          wakeId
        );
      }

      if (proj.payloadId === 'drill' || proj.payloadId === 'fire_arrow') {
        const vx = proj.body.velocity.x;
        const vy = proj.body.velocity.y;
        const vz = proj.body.velocity.z;
        if (vx * vx + vy * vy + vz * vz > 1) {
          pMesh.rotation.y = -Math.atan2(vz, vx);
          pMesh.rotation.z = Math.atan2(vy, Math.hypot(vx, vz));
        }
      } else if (proj.payloadId === 'colossus_anvil_drop') {
        pMesh.rotation.set(0, 0, 0);
      } else {
        pMesh.quaternion.set(
          proj.body.quaternion.x,
          proj.body.quaternion.y,
          proj.body.quaternion.z,
          proj.body.quaternion.w
        );
      }
    }
    for (const [id, pMesh] of this.projectileMeshes.entries()) {
      if (!activeIds.has(id)) {
        this._disposeDynamicMesh(pMesh);
        this.projectileMeshes.delete(id);
      }
    }

    for (const fz of sim.fireZones) {
      if (Math.random() < 0.45) {
        this.vfx.spawnFlameTongue(
          [
            fz.pos[0] + (Math.random() - 0.5) * fz.radius,
            Math.max(0.1, fz.pos[1]),
            fz.pos[2] + (Math.random() - 0.5) * fz.radius
          ],
          true
        );
      }
    }

    this._shockAge = Math.min(99.0, this._shockAge + dt * 2.4);
    this.vfx.syncProjectileRibbons(sim.projectiles);
    this.vfx.syncLightningArcs(sim.lightningArcs);
    this.vfx.syncGrappleChains(sim.grappleTethers, sim.blocks);
    this.vfx.setGhostTrail(sim.previousGhostTrail);
    this.vfx.update(dt * (sim.timeScale || 1.0));
  }

  /** A defender that is hit but still standing: squash-and-recover plus a head snap and arm flare (power 0..1). */
  flinchEntity(entityId, power = 0.5) {
    const mesh = this.entityMeshes.get(entityId);
    if (!mesh || mesh.userData.ragdoll) return;
    mesh.userData.hitT = 1;
    mesh.userData.hitPower = Math.max(0.2, Math.min(1, power));
  }

  startEntityRagdoll(entityId) {
    const mesh = this.entityMeshes.get(entityId);
    if (mesh && !mesh.userData.ragdoll) mesh.userData.ragdoll = { t: 0, seed: Math.random() * 10 };
  }

  projectToScreen(worldPos) {
    const v = new THREE.Vector3(worldPos[0], worldPos[1], worldPos[2]);
    v.project(this.cameraRig.camera);
    if (v.z > 1) return null;
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight
    };
  }

  onResize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.cameraRig.setAspect(w / h);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    const pr = this.renderer.getPixelRatio();
    this.fxaaPass.material.uniforms['resolution'].value.set(1 / (w * pr), 1 / (h * pr));
    if (this.gradePass) {
      this.gradePass.material.uniforms.uTexel.value.set(1 / (w * pr), 1 / (h * pr));
      this.gradePass.material.uniforms.uAspect.value = w / h;
    }
    if (this.aoPass) {
      this.aoPass.material.uniforms.uTexel.value.set(1 / (w * pr), 1 / (h * pr));
    }
  }

  render() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.setScissorTest(false);

    const g = this.gradePass.material.uniforms;
    g.uShockAge.value = this._shockAge;
    // Flash and letterbox ease on wall-clock time so hit-stop / slow-mo never freezes them.
    const nowMs = performance.now();
    const dtReal = Math.min(0.05, (nowMs - (this._lastRenderMs || nowMs)) / 1000);
    this._lastRenderMs = nowMs;
    this._flash = Math.max(0, this._flash - dtReal * 3.2);
    g.uFlash.value = this._flash;
    this._letterbox += (this._letterboxTarget - this._letterbox) * Math.min(1, dtReal * 6);
    g.uLetterbox.value = this._letterbox < 0.002 ? 0 : this._letterbox;

    this.composer.render();

    // Unbind DepthTextures from WebGL texture units so next frame's RenderPass never hits FBO feedback!
    const gl = this.renderer.getContext();
    if (this.renderer.state && this.renderer.state.activeTexture) {
      for (let u = 0; u < 4; u++) {
        this.renderer.state.activeTexture(gl.TEXTURE0 + u);
        this.renderer.state.bindTexture(gl.TEXTURE_2D, null);
      }
      this.renderer.state.activeTexture(gl.TEXTURE0);
    }

    if (this.pipVisible && !this.workshopGroup.visible && w >= 900) {
      const pipW = 280;
      const pipH = 172;
      const marginX = 20;
      const topYFromTop = 78;
      const scissorY = h - topYFromTop - pipH;

      this.pipCameraAspect(pipW / pipH);
      this.renderer.autoClear = false;
      this.renderer.setViewport(w - pipW - marginX, scissorY, pipW, pipH);
      this.renderer.setScissor(w - pipW - marginX, scissorY, pipW, pipH);
      this.renderer.setScissorTest(true);
      this.renderer.clearDepth();
      this.renderer.render(this.scene, this.cameraRig.pipCamera);
      this.renderer.setScissorTest(false);
      this.renderer.autoClear = true;
      this.renderer.setViewport(0, 0, w, h);
    }
  }

  pipCameraAspect(aspect) {
    if (Math.abs(this.cameraRig.pipCamera.aspect - aspect) > 0.01) {
      this.cameraRig.pipCamera.aspect = aspect;
      this.cameraRig.pipCamera.updateProjectionMatrix();
    }
  }
}
