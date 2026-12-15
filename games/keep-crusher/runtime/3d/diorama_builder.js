/**
 * Keep Crusher — Museum-Grade 3D Pedestal War-Table Diorama Builder
 * Features:
 * - Custom GPU GLSL Water Moat Shader (wave normals, Fresnel sky reflection, sun glint & shoreline cliff foam!)
 * - Custom GPU GLSL Molten Caldera Lava Shader (Voronoi basalt crust plates + HDR glowing magma fissures!)
 * - Stratified sculpted cliff faces, multi-tier swaying trees, campfire siege camp & realistic drooping wind pennant!
 */

import * as THREE from 'three';

function createMoatShaderMaterial(biome, palette) {
  const isLava = biome === 'ironcrown';
  return new THREE.ShaderMaterial({
    transparent: !isLava,
    uniforms: {
      uTime: { value: 0 },
      uIsLava: { value: isLava ? 1.0 : 0.0 },
      uShallowColor: { value: new THREE.Color(palette.waterShallow) },
      uDeepColor: { value: new THREE.Color(palette.waterDeep) },
      uSkyColor: { value: new THREE.Color(palette.skyBottom) },
      uSunDir: { value: new THREE.Vector3(-0.35, 0.78, 0.48).normalize() }
    },
    vertexShader: `
      uniform float uTime;
      uniform float uIsLava;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float waveA = sin(wp.x * 0.42 + uTime * 1.85) * 0.08;
        float waveB = cos(wp.z * 0.52 - uTime * 1.45) * 0.06;
        wp.y += (uIsLava > 0.5 ? 0.45 : 1.0) * (waveA + waveB);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIsLava;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uSkyColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      // Signed distance to axis-aligned box in XZ for shoreline foam!
      float sdBox2D(vec2 p, vec2 center, vec2 halfSize) {
        vec2 d = abs(p - center) - halfSize;
        return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
      }

      // Cellular Voronoi distance for cooled basalt crust over molten magma
      vec2 voronoi(vec2 x) {
        vec2 n = floor(x);
        vec2 f = fract(x);
        float d1 = 8.0;
        float d2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = vec2(hash21(n + g), hash21(n + g + 17.3));
            o = 0.5 + 0.42 * sin(uTime * 0.55 + 6.2831 * o);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < d1) {
              d2 = d1;
              d1 = d;
            } else if (d < d2) {
              d2 = d;
            }
          }
        }
        return vec2(sqrt(d1), sqrt(d2));
      }

      void main() {
        vec2 xz = vWorldPos.xz;
        float dCamp = sdBox2D(xz, vec2(-26.0, 0.0), vec2(12.0, 16.0));
        float dFort = sdBox2D(xz, vec2(19.0, 0.0), vec2(15.5, 16.5));
        float shoreDist = max(0.0, min(dCamp, dFort));

        if (uIsLava > 0.5) {
          vec2 flow = xz * 0.28 + vec2(uTime * 0.08, sin(xz.x * 0.15 + uTime * 0.25) * 0.2);
          vec2 v = voronoi(flow);
          float crack = 1.0 - smoothstep(0.03, 0.19, v.y - v.x);
          float shoreHeat = 1.0 - smoothstep(0.0, 2.4, shoreDist);
          float glow = clamp(crack * 1.15 + shoreHeat * 0.65, 0.0, 1.0);

          vec3 crustCol = vec3(0.11, 0.08, 0.08);
          // HDR emissive magma > 1.25 bloom threshold so fissures glow lushly!
          vec3 magmaCol = mix(vec3(1.15, 0.26, 0.03), vec3(2.35, 0.95, 0.18), pow(glow, 1.5));
          vec3 col = mix(crustCol, magmaCol, glow);
          gl_FragColor = vec4(col, 1.0);
          return;
        }

        // Analytic dual-ripple water normal
        float nx = cos(xz.x * 0.85 + uTime * 2.3) * 0.12 + cos((xz.x + xz.y) * 0.6 - uTime * 1.7) * 0.08;
        float nz = sin(xz.y * 0.95 - uTime * 2.0) * 0.12 + sin((xz.x - xz.y) * 0.55 + uTime * 1.9) * 0.08;
        vec3 N = normalize(vec3(-nx, 1.0, -nz));
        vec3 V = normalize(cameraPosition - vWorldPos);

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        float shallowMix = 1.0 - smoothstep(0.0, 6.5, shoreDist);
        vec3 waterCol = mix(uDeepColor, uShallowColor, shallowMix * 0.82);
        waterCol = mix(waterCol, uSkyColor * 0.9, fresnel * 0.52);

        // Sun specular sparkle
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 96.0) * 1.35;
        waterCol += vec3(1.0, 0.97, 0.88) * spec;

        // Animated shoreline lapping foam!
        float foamWave = sin(shoreDist * 4.8 - uTime * 3.2) * 0.5 + 0.5;
        float foamMask = (1.0 - smoothstep(0.0, 1.45, shoreDist)) * smoothstep(0.32, 0.78, foamWave + (1.0 - shoreDist));
        waterCol = mix(waterCol, vec3(0.94, 0.98, 1.0), clamp(foamMask * 0.88, 0.0, 1.0));

        gl_FragColor = vec4(waterCol, 0.92);
      }
    `
  });
}

function createSculptedCliffBox(w, h, d, mat, seedOffset = 0) {
  const geo = new THREE.BoxGeometry(w, h, d, 12, 4, 12);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Keep very top edge clean so the turf overhang lip seals flush!
    if (y < h * 0.42) {
      const strata = Math.sin(y * 2.4 + seedOffset) * 0.22;
      const crag = Math.sin(x * 0.65 + z * 0.55 + seedOffset) * 0.34;
      const nx = Math.abs(x) > w * 0.46 ? Math.sign(x) * (strata + crag) : 0;
      const nz = Math.abs(z) > d * 0.46 ? Math.sign(z) * (strata + crag) : 0;
      pos.setXYZ(i, x + nx, y, z + nz);
    }
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makePaintedSkyTexture(biome, palette) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);

  if (biome === 'ironcrown') {
    grad.addColorStop(0.0, '#100712');
    grad.addColorStop(0.32, '#3b1318');
    grad.addColorStop(0.49, '#c2410c');
    grad.addColorStop(0.55, '#fb923c');
    grad.addColorStop(0.72, '#281113');
    grad.addColorStop(1.0, '#090508');
  } else if (biome === 'frostpeak') {
    grad.addColorStop(0.0, '#0c2754');
    grad.addColorStop(0.34, '#2563eb');
    grad.addColorStop(0.49, '#bae6fd');
    grad.addColorStop(0.55, '#f0f9ff');
    grad.addColorStop(0.74, '#475569');
    grad.addColorStop(1.0, '#0f172a');
  } else if (biome === 'stormcoast') {
    grad.addColorStop(0.0, '#10243d');
    grad.addColorStop(0.35, '#2b547e');
    grad.addColorStop(0.5, '#9fb6cd');
    grad.addColorStop(0.56, '#dbeafe');
    grad.addColorStop(0.75, '#334155');
    grad.addColorStop(1.0, '#0f172a');
  } else {
    grad.addColorStop(0.0, '#14427a');
    grad.addColorStop(0.34, '#3478bd');
    grad.addColorStop(0.49, '#c7e3fc');
    grad.addColorStop(0.55, '#fef3c7');
    grad.addColorStop(0.74, '#4b5563');
    grad.addColorStop(1.0, '#111827');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 512);

  // Layered painted cloud banks across upper hemisphere
  let s = 0x13579bdf;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 46; i++) {
    const cx = rnd() * 1024;
    const cy = 62 + rnd() * 172;
    const rw = 80 + rnd() * 170;
    const rh = 10 + rnd() * 24;
    const cg = g.createRadialGradient(cx, cy, 2, cx, cy, rw);
    cg.addColorStop(
      0,
      biome === 'ironcrown' ? 'rgba(255,165,105,0.28)' : 'rgba(255,252,246,0.38)'
    );
    cg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = cg;
    g.save();
    g.translate(cx, cy);
    g.scale(1, rh / rw);
    g.beginPath();
    g.arc(0, 0, rw, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // Blazing golden sun / volcanic corona disc
  const sun = g.createRadialGradient(310, 178, 5, 310, 178, 155);
  sun.addColorStop(0, 'rgba(255,255,245,0.98)');
  sun.addColorStop(
    0.22,
    biome === 'frostpeak' ? 'rgba(224,242,254,0.62)' : 'rgba(255,214,130,0.58)'
  );
  sun.addColorStop(1, 'rgba(255,160,80,0)');
  g.fillStyle = sun;
  g.fillRect(140, 20, 340, 340);

  // Subtle distant mountain range silhouette along the horizon band (y ~ 260)
  g.fillStyle =
    biome === 'ironcrown'
      ? 'rgba(32, 12, 14, 0.45)'
      : biome === 'frostpeak'
      ? 'rgba(148, 184, 218, 0.36)'
      : 'rgba(52, 78, 108, 0.28)';
  g.beginPath();
  g.moveTo(0, 272);
  for (let x = 0; x <= 1024; x += 32) {
    const peak =
      Math.sin(x * 0.018) * 16 + Math.cos(x * 0.043) * 11 + Math.sin(x * 0.09) * 5;
    g.lineTo(x, 256 - Math.abs(peak));
  }
  g.lineTo(1024, 282);
  g.lineTo(0, 282);
  g.closePath();
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildDioramaEnvironment(biome = 'greenwood', materialLib) {
  const group = new THREE.Group();
  const { palette, topMat, cliffMat, pedestalMat } = materialLib.createBiomeTerrainMaterials(biome);

  // 1. Rich Painted Atmospheric Sky Dome with Sun Corona & Distant Horizon Peaks
  const skyGeo = new THREE.SphereGeometry(210, 32, 22);
  const skyMat = new THREE.MeshBasicMaterial({
    map: makePaintedSkyTexture(biome, palette),
    side: THREE.BackSide,
    depthWrite: false,
    fog: false
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyMesh);

  // 2. Museum War-Table Carved Pedestal Plinth Base + Brass Corner Medallions
  const plinthOuter = new THREE.Mesh(new THREE.BoxGeometry(88, 3.8, 48), pedestalMat);
  plinthOuter.position.set(-3.5, -5.6, 0);
  plinthOuter.receiveShadow = true;
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc8963e, roughness: 0.35, metalness: 0.78 });
  const rimTrim = new THREE.Mesh(new THREE.BoxGeometry(89.2, 0.42, 49.2), brassMat);
  rimTrim.position.set(-3.5, -3.72, 0);
  group.add(plinthOuter, rimTrim);

  for (const cx of [-47.6, 40.6]) {
    for (const cz of [-24.1, 24.1]) {
      const cornerPlate = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 1.8), brassMat);
      cornerPlate.position.set(cx, -4.2, cz);
      group.add(cornerPlate);
    }
  }

  // 3. GPU Custom GLSL Water / Molten Lava Moat Surface
  const moatGeo = new THREE.PlaneGeometry(84, 44, 48, 28);
  moatGeo.rotateX(-Math.PI * 0.5);
  const moatMat = createMoatShaderMaterial(biome, palette);
  const moatMesh = new THREE.Mesh(moatGeo, moatMat);
  moatMesh.position.set(-3.5, -1.52, 0);
  group.add(moatMesh);

  const basinFloor = new THREE.Mesh(new THREE.BoxGeometry(84, 1.2, 44), cliffMat);
  basinFloor.position.set(-3.5, -3.2, 0);
  group.add(basinFloor);

  // 4. Western Siege Camp Sculpted Plateau (x: [-38..-14], top y = 0)
  const campCliff = createSculptedCliffBox(24, 3.8, 32, cliffMat, 1.3);
  campCliff.position.set(-26, -1.98, 0);
  const campTurf = new THREE.Mesh(new THREE.BoxGeometry(24.4, 0.28, 32.4), topMat);
  campTurf.position.set(-26, -0.11, 0);
  campTurf.receiveShadow = true;
  group.add(campCliff, campTurf);

  // 5. Eastern Fortress Island Sculpted Plateau (x: [3.5..34.5], top y = 0)
  const fortCliff = createSculptedCliffBox(31, 3.8, 33, cliffMat, 4.7);
  fortCliff.position.set(19.0, -1.98, 0);
  const fortTurf = new THREE.Mesh(new THREE.BoxGeometry(31.5, 0.28, 33.5), topMat);
  fortTurf.position.set(19.0, -0.11, 0);
  fortTurf.receiveShadow = true;
  group.add(fortCliff, fortTurf);

  // Sculpted Sea-Stack / Caldera Crag Clusters in the Moat
  const rockGeo = new THREE.DodecahedronGeometry(2.0, 1);
  const rockPositions = [
    [-14.2, -1.5, -9.8, 1.3, 0.9, 1.1],
    [-14.0, -1.6, 10.2, 1.1, 1.1, 1.3],
    [3.6, -1.45, -10.8, 1.4, 1.0, 1.2],
    [3.6, -1.4, 10.8, 1.2, 1.2, 1.1],
    [34.0, -1.6, -8.5, 1.3, 0.95, 1.2],
    [34.0, -1.6, 8.5, 1.2, 1.05, 1.1],
    [-6.2, -1.35, -12.4, 1.5, 1.3, 1.2],
    [-4.0, -1.45, 11.8, 1.4, 1.1, 1.4]
  ];
  for (const [rx, ry, rz, sx, sy, sz] of rockPositions) {
    const rock = new THREE.Mesh(rockGeo, cliffMat);
    rock.position.set(rx, ry, rz);
    rock.scale.set(sx, sy, sz);
    rock.rotation.set(rx * 0.3, rz * 0.4, 0.2);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  }

  // 6. Rich Siege Camp Props (Royal Pavilion Tent, Campfire Tripod, Munition Pile & Wind Pennant!)
  const tentRoofMat = new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.68 });
  const tentStripeMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.55 });
  const tentWallMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.82 });
  const tentBody = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.55, 2.15, 8), tentWallMat);
  tentBody.position.set(-32.5, 1.07, -8.5);
  tentBody.castShadow = true;
  const tentCone = new THREE.Mesh(new THREE.ConeGeometry(2.85, 2.0, 8), tentRoofMat);
  tentCone.position.set(-32.5, 3.05, -8.5);
  tentCone.castShadow = true;
  const tentFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), tentStripeMat);
  tentFinial.position.set(-32.5, 4.2, -8.5);
  group.add(tentBody, tentCone, tentFinial);

  // Stacked Siege Munition Pyramid &Glowing Campfire beside tent
  const munitionMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.72 });
  for (const [bx, by, bz] of [
    [-29.2, 0.38, -5.8],
    [-28.4, 0.38, -5.8],
    [-28.8, 0.38, -5.1],
    [-28.8, 0.96, -5.55]
  ]) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 10), munitionMat);
    ball.position.set(bx, by, bz);
    ball.castShadow = true;
    group.add(ball);
  }

  const fireEmber = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.45, 0),
    new THREE.MeshStandardMaterial({ color: 0x3b1d0e, emissive: 0xff6a00, emissiveIntensity: 1.8 })
  );
  fireEmber.position.set(-29.5, 0.22, -9.2);
  group.add(fireEmber);

  // Wooden Siege Palisade Mantra Stakes along front of Siege Camp
  const stakeMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.82 });
  for (const sz of [-10.5, -8.8, 7.8, 9.5, 11.2]) {
    const stake = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.65, 6), stakeMat);
    stake.position.set(-15.5, 0.7, sz);
    stake.rotation.z = -0.38;
    stake.castShadow = true;
    group.add(stake);
  }

  // Wind Indicator Pennant Pole right beside the Siege Engine (-22.2, 0, -6.2)
  const windPoleGroup = new THREE.Group();
  windPoleGroup.position.set(-22.2, 0, -6.2);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.4, 8), stakeMat);
  pole.position.y = 2.7;
  pole.castShadow = true;
  const poleTop = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), brassMat);
  poleTop.position.y = 5.45;
  windPoleGroup.add(pole, poleTop);

  const pennantPivot = new THREE.Group();
  pennantPivot.position.set(0, 5.15, 0);
  const pennantGeo = new THREE.PlaneGeometry(2.4, 0.65, 10, 2);
  pennantGeo.translate(1.2, 0, 0);
  const pennantMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0x78350f,
    emissiveIntensity: 0.28,
    side: THREE.DoubleSide,
    roughness: 0.65
  });
  const pennantMesh = new THREE.Mesh(pennantGeo, pennantMat);
  pennantPivot.add(pennantMesh);
  windPoleGroup.add(pennantPivot);
  group.add(windPoleGroup);

  // 7. Varied Multi-Tier Trees / Glacier Crystals / Volcanic Spires with Wind Sway
  const swayProps = [];
  const perimeterSpots = [
    [-34.2, 0, 9.5, 1.18],
    [-30.2, 0, 12.8, 0.92],
    [-21.2, 0, 12.6, 1.08],
    [-20.5, 0, -12.6, 0.88],
    [7.8, 0, -13.8, 1.12],
    [8.2, 0, 13.8, 0.96],
    [29.8, 0, -13.0, 1.24],
    [29.8, 0, 13.0, 1.05],
    [31.8, 0, 0.4, 1.15]
  ];
  perimeterSpots.forEach(([px, py, pz, sc], idx) => {
    const propGroup = new THREE.Group();
    propGroup.position.set(px, py, pz);
    propGroup.scale.setScalar(sc);
    propGroup.rotation.y = idx * 1.17;

    if (biome === 'greenwood' || biome === 'stormcoast') {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 1.6, 7), stakeMat);
      trunk.position.y = 0.8;
      trunk.castShadow = true;
      propGroup.add(trunk);

      const hues =
        biome === 'greenwood' ? [0x2d6a2e, 0x387d36, 0x458b3b] : [0x355c4d, 0x3f6b5a, 0x4c7a67];
      for (let t = 0; t < 3; t++) {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(1.45 - t * 0.32, 1.85 - t * 0.2, 7),
          new THREE.MeshStandardMaterial({ color: hues[t], roughness: 0.82 })
        );
        cone.position.set((t % 2 === 0 ? 0.06 : -0.06), 1.95 + t * 1.05, 0);
        cone.rotation.z = (t - 1) * 0.04;
        cone.castShadow = true;
        propGroup.add(cone);
      }
      swayProps.push(propGroup);
    } else if (biome === 'frostpeak') {
      for (let k = 0; k < 2; k++) {
        const crystal = new THREE.Mesh(
          new THREE.ConeGeometry(0.85 - k * 0.25, 3.4 - k * 0.9, 6),
          new THREE.MeshStandardMaterial({
            color: 0xbae6fd,
            emissive: 0x0284c7,
            emissiveIntensity: 0.32,
            roughness: 0.12,
            metalness: 0.2
          })
        );
        crystal.position.set(k * 0.65, 1.5 - k * 0.4, k * 0.3);
        crystal.rotation.z = k === 0 ? 0.1 : -0.22;
        crystal.castShadow = true;
        propGroup.add(crystal);
      }
    } else {
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(1.25, 3.9, 6),
        new THREE.MeshStandardMaterial({
          color: 0x221d1e,
          emissive: 0xc2410c,
          emissiveIntensity: 0.42,
          roughness: 0.78
        })
      );
      spire.position.y = 1.85;
      spire.castShadow = true;
      propGroup.add(spire);
    }
    group.add(propGroup);
  });

  // 8. Bright Subsurface-Lit Atmospheric Clouds
  const clouds = [];
  const cloudMat = new THREE.MeshStandardMaterial({
    color: biome === 'ironcrown' ? 0x78716c : 0xffffff,
    emissive: biome === 'ironcrown' ? 0x431407 : 0xdbeafe,
    emissiveIntensity: 0.42,
    roughness: 0.92,
    transparent: true,
    opacity: 0.78
  });
  for (let i = 0; i < 8; i++) {
    const cg = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(2.8 - k * 0.35, 12, 10), cloudMat);
      puff.position.set(k * 2.1 - 3.1, (k % 2) * 0.45, (k % 3 - 1) * 0.6);
      puff.scale.set(1.55, 0.55, 1.15);
      cg.add(puff);
    }
    cg.position.set(-55 + i * 16, 27 + (i % 3) * 4, -32 + (i % 2) * 64);
    clouds.push(cg);
    group.add(cg);
  }

  // 9. Atmospheric Floating 3D Biome Motes (Golden Sun-Dust, Sea Mist, Falling Snowflakes, or Rising Volcanic Embers!)
  const moteCount = 140;
  const motePositions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePositions[i * 3] = -38 + Math.random() * 76;
    motePositions[i * 3 + 1] = 0.6 + Math.random() * 19;
    motePositions[i * 3 + 2] = -18 + Math.random() * 36;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const moteColor =
    biome === 'ironcrown'
      ? 0xff7b1a
      : biome === 'frostpeak'
      ? 0xf0f9ff
      : biome === 'stormcoast'
      ? 0xbae6fd
      : 0xfef08a;
  const moteMat = new THREE.PointsMaterial({
    color: moteColor,
    size: biome === 'ironcrown' ? 0.34 : biome === 'frostpeak' ? 0.3 : 0.22,
    transparent: true,
    opacity: biome === 'ironcrown' ? 0.88 : 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const motePoints = new THREE.Points(moteGeo, moteMat);
  group.add(motePoints);

  // 10. Ruined Medieval Stone Bridge Piers Flanking the Moat & Camp Firing-Line Brass Sight Rail
  const pierMat = cliffMat;
  for (const [px, pz] of [
    [-13.4, -4.2],
    [-13.4, 4.2],
    [3.1, -4.2],
    [3.1, 4.2]
  ]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.6, 1.3), pierMat);
    pier.position.set(px, -0.55, pz);
    pier.castShadow = true;
    pier.receiveShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.28, 1.55), brassMat);
    cap.position.set(px, 0.78, pz);
    group.add(pier, cap);
  }

  const pennantBasePositions = Float32Array.from(pennantGeo.attributes.position.array);

  return {
    group,
    skyMesh,
    palette,
    // Nodes the update() loop animates; mesh batching must merge around them, never through them.
    animatedNodes: [...swayProps, ...clouds, pennantPivot, skyMesh].filter(Boolean),
    update(time, wind = [0, 0, 0]) {
      moatMat.uniforms.uTime.value = time;

      // Orient & droop/wave wind pennant realistically!
      const wx = wind[0] || 0;
      const wz = wind[2] || 0;
      const windSpeed = Math.hypot(wx, wz);
      if (windSpeed > 0.08) {
        pennantPivot.rotation.y = -Math.atan2(wz, wx);
      }

      const droopFactor = 1.0 - Math.min(1.0, windSpeed / 1.8);
      const pAttr = pennantGeo.attributes.position;
      const amp = 0.03 + windSpeed * 0.085;
      const freq = 3.2 + windSpeed * 2.6;
      for (let i = 0; i < pAttr.count; i++) {
        const bx = pennantBasePositions[i * 3];
        const by = pennantBasePositions[i * 3 + 1];
        const frac = bx / 2.4;
        // When wind is Calm, cloth droops naturally downward along the pole!
        pAttr.array[i * 3] = bx * (1.0 - droopFactor * 0.52);
        pAttr.array[i * 3 + 1] = by - frac * droopFactor * 1.15;
        pAttr.array[i * 3 + 2] = Math.sin(bx * 2.6 - time * freq) * amp * frac;
      }
      pAttr.needsUpdate = true;
      pennantGeo.computeVertexNormals();

      // Gentle tree foliage sway
      const swayAmp = 0.015 + windSpeed * 0.014;
      swayProps.forEach((tr, idx) => {
        tr.rotation.z = Math.sin(time * 2.1 + idx) * swayAmp;
      });

      // Drift clouds smoothly
      for (const c of clouds) {
        c.position.x += 0.012 + (wx || 0.35) * 0.008;
        if (c.position.x > 75) c.position.x = -75;
        if (c.position.x < -75) c.position.x = 75;
      }

      // Animate floating 3D biome motes (rising embers in Ironcrown, falling snow in Frostpeak, drifting sun-motes!)
      const mArr = moteGeo.attributes.position.array;
      const vyMote = biome === 'ironcrown' ? 0.032 : biome === 'frostpeak' ? -0.028 : 0.006;
      for (let i = 0; i < moteCount; i++) {
        mArr[i * 3] += (wx * 0.012) + Math.sin(time * 1.3 + i) * 0.008;
        mArr[i * 3 + 1] += vyMote + Math.cos(time * 1.7 + i * 0.5) * 0.004;
        mArr[i * 3 + 2] += (wz * 0.012);
        if (mArr[i * 3 + 1] > 20) mArr[i * 3 + 1] = 0.5;
        if (mArr[i * 3 + 1] < 0.2) mArr[i * 3 + 1] = 19.5;
        if (mArr[i * 3] > 38) mArr[i * 3] = -38;
        if (mArr[i * 3] < -38) mArr[i * 3] = 38;
        if (mArr[i * 3 + 2] > 18) mArr[i * 3 + 2] = -18;
        if (mArr[i * 3 + 2] < -18) mArr[i * 3 + 2] = 18;
      }
      moteGeo.attributes.position.needsUpdate = true;
    }
  };
}
