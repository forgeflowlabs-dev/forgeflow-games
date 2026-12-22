/**
 * FFG runtime - 3d/lc_ao_pass.js  (ES module)
 *
 * W10 GFX CONTACT SHADING (owner 2026-12-21: desktop HIGH and ULTRA only). Screen-space ambient occlusion: feet, furniture, props and
 * wall corners darken what they touch, so they sit on the ground instead of floating over it.
 *
 * WHERE it runs: in the MIDDLE of the scene pass. An empty object that sorts before every other transparent one (renderOrder) carries an
 * onBeforeRender hook; when three reaches it, the composer's buffer holds every opaque surface and nothing else, and its depth texture
 * their depth. The hook shades that picture and hands the buffer back, and three goes on to draw the transparent list - water, glass,
 * smoke, storm wall, loot glows, bolts - OVER the shaded surfaces. Nothing see-through is ever darkened, no smoke shows the contact lines of the
 * wall behind it, and the scene is not drawn a second time. Bloom, the grade and the tone mapping come later, in the composer.
 *
 * THE PASSES (all but the last at half resolution):
 *   1 depth     the composer's depth texture -> view depth in metres (R32F), every 2nd pixel
 *   2 occlusion the surface normal from the depth's own slopes (the nearer neighbour on each axis, so an edge takes its own side), then N taps
 *               on two spirals, up to RADIUS and up to NEAR metres (on screen at most `cap` pixels): how much of the space over the surface
 *               other surfaces take.
 *               A tap further than RADIUS from the point counts nothing, so a character never throws a halo on the hill or sky behind him.
 *               Less on what is already bright (sunlit: the sun reaches it, only the sky's share is blocked), none through the fog, none far off.
 *   3 + 4 blur  5 taps along x, then y, that follow the surface's own slope and stop at depth steps; exactly one period of the 4 x 4 tap
 *               pattern, so none of the pattern is left to crawl when the camera turns
 *   5 composite full resolution, multiplied into the picture; the 4 nearest half-res values weighted by how well their depth fits the pixel's
 * The composite reads the depth texture, which is attached to the buffer it draws into (a feedback loop WebGL forbids), so it draws through
 * a second framebuffer that holds the same colour texture and no depth.
 *
 * The programs are linked when the pass is made (royale: at boot or at the tier switch); until all are ready the hook does nothing.
 */
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

// taps per pixel and the longest reach on screen (half-res pixels at 1080 lines)
export const AO_QUALITY = { high: { taps: 10, cap: 56 }, ultra: { taps: 16, cap: 84 } };
const RADIUS = 1.2;                    // metres: the wide spiral (corners, under furniture, under cars)
const NEAR = 0.36;                     // metres: the tight one (a boot, a table leg: too thin to fill any of the wide one)
const FAR = 90;                        // metres: nothing is shaded past it (fades from FAR * 0.55)
const STRENGTH = 1.5, STRENGTH_NEAR = 1.3;
const FLOOR = 0.42;                    // the darkest a contact gets

const VS = /* glsl */`
in vec3 position;
void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;
const HEAD = /* glsl */`
precision highp float;
precision highp sampler2D;
precision highp int;
`;
const FS_DEPTH = HEAD + /* glsl */`
uniform sampler2D tDepth;
uniform vec2 uNF;       // camera near, far
layout(location = 0) out vec4 o;
void main() {
  ivec2 p = min( ivec2( gl_FragCoord.xy ) * 2, textureSize( tDepth, 0 ) - 1 );
  float d = texelFetch( tDepth, p, 0 ).r;
  o = vec4( d >= 1.0 ? 1e5 : uNF.x * uNF.y / ( uNF.y - d * ( uNF.y - uNF.x ) ), 0.0, 0.0, 1.0 );
}`;
// the shaded value travels with its depth: r = light left, gb = depth over FAR in 16 bits
const PACK = /* glsl */`
vec4 pack( float ao, float z ) { float v = clamp( z / FAR, 0.0, 1.0 ) * 255.0, h = floor( v ); return vec4( ao, h / 255.0, v - h, 1.0 ); }
float unz( vec4 t ) { return ( floor( t.g * 255.0 + 0.5 ) + t.b ) / 255.0 * FAR; }
`;
const FS_AO = HEAD + PACK + /* glsl */`
uniform sampler2D tZ, tColor;
uniform vec4 uProj;     // view x, y per unit depth at the picture's edge; its size (half-res pixels)
uniform vec4 uK;        // half-res pixels per metre at 1 m, the reach cap, fog density, strength
layout(location = 0) out vec4 o;
float zAt( ivec2 q ) { return texelFetch( tZ, clamp( q, ivec2( 0 ), ivec2( uProj.zw ) - 1 ), 0 ).r; }
vec3 posAt( vec2 q, float z ) { return vec3( ( ( q + 0.25 ) / uProj.zw * 2.0 - 1.0 ) * uProj.xy * z, -z ); }     // + 0.25: the depth is that of the pixel's lower left quarter
void main() {
  ivec2 p = ivec2( gl_FragCoord.xy );
  float z = zAt( p );
  if ( z >= FAR ) { o = pack( 1.0, FAR ); return; }
  vec3 P = posAt( vec2( p ), z );
  float zl = zAt( p - ivec2( 1, 0 ) ), zr = zAt( p + ivec2( 1, 0 ) ), zd = zAt( p - ivec2( 0, 1 ) ), zu = zAt( p + ivec2( 0, 1 ) );
  vec3 dx = abs( zr - z ) < abs( z - zl ) ? posAt( vec2( p ) + vec2( 1.0, 0.0 ), zr ) - P : P - posAt( vec2( p ) - vec2( 1.0, 0.0 ), zl );
  vec3 dy = abs( zu - z ) < abs( z - zd ) ? posAt( vec2( p ) + vec2( 0.0, 1.0 ), zu ) - P : P - posAt( vec2( p ) - vec2( 0.0, 1.0 ), zd );
  // a speck of background seen between a body's arm and side has that body on both sides: it has no slope to go by and stays unshaded
  float cut = 0.3 + 1.2 * z * z / uK.x, sure = max( abs( dx.z ), abs( dy.z ) ) < cut ? 1.0 : 0.0;
  vec3 n = normalize( cross( dx, dy ) );
  // 16 turns of the spirals over each 4 x 4 block of pixels (the blur averages exactly one block)
  int cell = ( p.x & 3 ) * 4 + ( ( p.x + p.y * 3 ) & 3 );
  float turn = float( cell ) * 0.392699, start = float( ( cell * 7 ) & 15 ) / 16.0, bias = 0.012 + 0.0022 * z;
  vec2 reach = min( uK.x * vec2( RADIUS, NEAR ) / z, uK.y ), R = reach * z / uK.x, sum = vec2( 0.0 );      // x the wide spiral, y the tight one
  for ( int i = 0; i < TAPS; i++ ) {
    int k = i & 1;
    float a = ( float( i >> 1 ) + start + 0.05 ) / float( TAPS / 2 ), w = turn + float( i ) * 2.399963;
    vec2 q = vec2( p ) + 0.5 + vec2( cos( w ), sin( w ) ) * max( a * reach[ k ], 1.0 );
    if ( q.x < 0.0 || q.y < 0.0 || q.x >= uProj.z || q.y >= uProj.w ) continue;
    ivec2 iq = ivec2( q );
    vec3 v = posAt( vec2( iq ), texelFetch( tZ, iq, 0 ).r ) - P;
    float vv = dot( v, v );
    sum[ k ] += max( 1.0 - vv / ( R[ k ] * R[ k ] ), 0.0 ) * max( dot( v, n ) - bias, 0.0 ) / sqrt( vv + 1e-4 );    // the cosine over the surface, past a bias that keeps flat ground clean
  }
  vec2 part = clamp( sum * vec2( uK.w, STRENGTH_NEAR ) * 4.0 / float( TAPS ), 0.0, 1.0 );
  part.y *= smoothstep( 1.5, 4.0, reach.y );
  float occ = min( 1.0 - ( 1.0 - part.x ) * ( 1.0 - part.y ), 1.0 - FLOOR );
  float lum = dot( texelFetch( tColor, min( p * 2, textureSize( tColor, 0 ) - 1 ), 0 ).rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  occ *= 1.0 - 0.5 * smoothstep( 0.2, 0.7, lum );
  float fog = uK.z * z;
  occ *= sure * exp( - fog * fog ) * ( 1.0 - smoothstep( FAR * 0.55, FAR, z ) ) * smoothstep( 1.5, 5.0, reach.x );
  o = pack( 1.0 - occ, z );
}`;
const FS_BLUR = HEAD + PACK + /* glsl */`
uniform sampler2D tAO;
uniform ivec2 uDir;
uniform vec4 uK;
layout(location = 0) out vec4 o;
void main() {
  ivec2 p = ivec2( gl_FragCoord.xy ), m = textureSize( tAO, 0 ) - 1;
  vec4 c = texelFetch( tAO, p, 0 );
  float z = unz( c );
  if ( z >= FAR * 0.999 ) { o = c; return; }
  vec4 a1 = texelFetch( tAO, max( p - uDir, ivec2( 0 ) ), 0 ), b1 = texelFetch( tAO, min( p + uDir, m ), 0 );
  vec4 a2 = texelFetch( tAO, max( p - uDir * 2, ivec2( 0 ) ), 0 ), b2 = texelFetch( tAO, min( p + uDir * 2, m ), 0 );
  float za = unz( a1 ), zb = unz( b1 );
  float s = abs( zb - z ) < abs( z - za ) ? zb - z : z - za;             // the surface's own slope along the blur
  if ( abs( s ) > 0.3 + 1.2 * z * z / uK.x ) s = 0.0;                    // (another surface on both sides: no slope, and nothing of theirs)
  float tol = 1.0 / ( 0.03 + 0.006 * z + 0.5 * abs( s ) );
  vec4 w = max( 1.0 - abs( vec4( za, zb, unz( a2 ), unz( b2 ) ) - z - s * vec4( -1.0, 1.0, -2.0, 2.0 ) ) * tol, 0.0 ) * vec4( 1.0, 1.0, 0.5, 0.5 );
  o = vec4( ( c.r + dot( w, vec4( a1.r, b1.r, a2.r, b2.r ) ) ) / ( 1.0 + w.x + w.y + w.z + w.w ), c.gba );
}`;
const FS_MIX = HEAD + PACK + /* glsl */`
uniform sampler2D tDepth, tAO;
uniform vec2 uNF;
layout(location = 0) out vec4 o;
void main() {
  ivec2 p = ivec2( gl_FragCoord.xy );
  float d = texelFetch( tDepth, p, 0 ).r, z = uNF.x * uNF.y / ( uNF.y - d * ( uNF.y - uNF.x ) );
  if ( z >= FAR ) discard;
  ivec2 i = p >> 1, j = min( i + ( p & 1 ), textureSize( tAO, 0 ) - 1 );         // value i is that of pixel 2i: an even pixel has its own, an odd one lies between two
  vec4 a = texelFetch( tAO, i, 0 ), b = texelFetch( tAO, ivec2( j.x, i.y ), 0 ), c = texelFetch( tAO, ivec2( i.x, j.y ), 0 ), e = texelFetch( tAO, j, 0 );
  vec4 w = 1.0 / ( 0.004 * z + abs( vec4( unz( a ), unz( b ), unz( c ), unz( e ) ) - z ) );
  o = vec4( vec3( dot( w, vec4( a.r, b.r, c.r, e.r ) ) / ( w.x + w.y + w.z + w.w ) ), 1.0 );
}`;

const fx = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

export class LCContactShade {

  constructor(kernel) {
    this.kernel = kernel;
    this.tier = null;
    this.on = false;
    this.frames = 0;                    // frames shaded (read by the gates)
    this.ready = false;
    const def = { FAR: fx(FAR), RADIUS: fx(RADIUS), FLOOR: fx(FLOOR), NEAR: fx(NEAR), STRENGTH_NEAR: fx(STRENGTH_NEAR) };
    const mat = (name, fs, uniforms, defines) => new THREE.RawShaderMaterial({
      name: "lc-ao-" + name, glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms, defines: Object.assign({}, def, defines),
      depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    const nf = { value: new THREE.Vector2(0.1, 1000) }, proj = { value: new THREE.Vector4() }, k = { value: new THREE.Vector4() };
    this.u = { nf, proj, k };
    this.mDepth = mat("depth", FS_DEPTH, { tDepth: { value: null }, uNF: nf });
    this.mAO = {};
    for (const t in AO_QUALITY) this.mAO[t] = mat("taps-" + t, FS_AO, { tZ: { value: null }, tColor: { value: null }, uProj: proj, uK: k }, { TAPS: AO_QUALITY[t].taps });
    this.mBlur = mat("blur", FS_BLUR, { tAO: { value: null }, uDir: { value: new THREE.Vector2(1, 0) }, uK: k });
    this.mMix = mat("mix", FS_MIX, { tDepth: { value: null }, tAO: { value: null }, uNF: nf });
    this.mMix.blending = THREE.CustomBlending;                 // picture * light left (the alpha stays)
    this.mMix.transparent = true;
    this.mMix.blendSrc = THREE.ZeroFactor; this.mMix.blendDst = THREE.SrcColorFactor;
    this.mMix.blendSrcAlpha = THREE.ZeroFactor; this.mMix.blendDstAlpha = THREE.OneFactor;
    this.quad = new FullScreenQuad(this.mDepth);
    const rt = (type, format) => new THREE.WebGLRenderTarget(1, 1, { type, format, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
    this.rtZ = rt(THREE.FloatType, THREE.RedFormat);
    this.rtA = rt(THREE.UnsignedByteType, THREE.RGBAFormat);
    this.rtB = rt(THREE.UnsignedByteType, THREE.RGBAFormat);
    this.rtOut = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });       // never allocated: stands for the framebuffer below
    this._fb = null; this._fbTex = null; this._size = [0, 0];
    // the hook: nothing to draw itself (no vertices), first of the transparent list
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
    g.setDrawRange(0, 0);
    const hm = new THREE.RawShaderMaterial({ name: "lc-ao-hook", glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: HEAD + "layout(location = 0) out vec4 o; void main() { o = vec4( 0.0 ); }",
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    this.hook = new THREE.Mesh(g, hm);
    this.hook.name = "lc-contact-shade"; this.hook.renderOrder = -1e6; this.hook.frustumCulled = false; this.hook.castShadow = this.hook.receiveShadow = false;
    this.hook.raycast = () => {};
    this.hook.onBeforeRender = (r, scene, camera) => this.shade(r, scene, camera);
  }

  /** Put the pass in force for `tier` ("high" | "ultra"), or out of it (null). `active` false keeps everything in place but draws nothing (the
   *  quality ladder's step). */
  apply(tier, active) {
    const k = this.kernel, c = k.composer;
    this.tier = tier && this.mAO[tier] ? tier : null;
    this.on = !!this.tier && active !== false;
    this.hook.visible = this.on;
    const own = !!this.tier && !!c && !c.isDirectPost;
    for (const t of c && c.renderTarget1 ? [c.renderTarget1, c.renderTarget2] : []) {
      if (own === !!t.depthTexture) continue;
      const was = t.depthTexture;
      t.dispose();                                              // re-made at its next use, with / without the texture
      if (was) was.dispose();
      t.depthTexture = own ? new THREE.DepthTexture(t.width, t.height) : null;
    }
    if (own) { if (this.hook.parent !== k.scene) k.scene.add(this.hook); this.link(); }
    else { if (this.hook.parent) this.hook.parent.remove(this.hook); this.release(); }
    return this.on;
  }

  /** start linking this tier's programs; resolves when they are ready (bounded) */
  link() {
    const r = this.kernel.renderer, t = this.tier, mats = [this.mDepth, this.mAO[t], this.mBlur, this.mMix, this.hook.material];
    if (this._linked === t) return this._linkP;
    this._linked = t; this.ready = false;
    const grp = new THREE.Group(), prev = r.getRenderTarget();
    for (const m of mats) grp.add(new THREE.Mesh(this.hook.geometry, m));
    try { r.setRenderTarget(this.rtA); r.compile(grp, this.kernel.camera); } finally { r.setRenderTarget(prev); }
    const ok = () => mats.every((m) => { const p = r.properties.has(m) ? r.properties.get(m).currentProgram : null; return !!p && (typeof p.isReady !== "function" || p.isReady()); });
    return (this._linkP = (async () => {
      for (const t0 = performance.now(); this._linked === t && performance.now() - t0 < 20000;) {
        if (ok()) { this.ready = true; return true; }
        await new Promise((q) => setTimeout(q, 10));
      }
      if (this._linked === t) this.ready = true;                // no answer from the driver: use them anyway
      return false;
    })());
  }

  _draw(r, m, target) { this.quad.material = m; r.setRenderTarget(target); this.quad.render(r); }

  /** the hook: the opaque scene is in the render target r is drawing into */
  shade(r, scene, camera) {
    const rt = r.getRenderTarget();
    if (!this.on || !this.ready || !rt || !rt.depthTexture || camera !== this.kernel.camera || !camera.isPerspectiveCamera) return;
    const gl = r.getContext(), w = rt.width, h = rt.height, hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    if (this._size[0] !== hw || this._size[1] !== hh) { for (const t of [this.rtZ, this.rtA, this.rtB]) t.setSize(hw, hh); this._size = [hw, hh]; }
    if (this.rtOut.width !== w || this.rtOut.height !== h) this.rtOut.setSize(w, h);
    const tex = r.properties.get(rt.texture).__webglTexture;
    if (!this._fb) this._fb = gl.createFramebuffer();
    if (this._fbTex !== tex) {
      r.state.bindFramebuffer(gl.FRAMEBUFFER, this._fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      r.setRenderTargetFramebuffer(this.rtOut, this._fb);
      this._fbTex = tex;
    }
    const q = AO_QUALITY[this.tier], e = camera.projectionMatrix.elements, fog = scene.fog, ao = this.mAO[this.tier];
    this.u.nf.value.set(camera.near, camera.far);
    // (w / 2, h / 2: an odd size ends half a pixel inside the last half-res one)
    this.u.proj.value.set(1 / e[0], 1 / e[5], w / 2, h / 2);
    this.u.k.value.set(e[5] * h / 4, q.cap * Math.max(0.5, h / 1080), fog && fog.isFogExp2 ? fog.density : 0, STRENGTH);
    const auto = r.autoClear, xr = r.xr.enabled;
    r.autoClear = false; r.xr.enabled = false;
    try {
      this.mDepth.uniforms.tDepth.value = rt.depthTexture;
      this._draw(r, this.mDepth, this.rtZ);
      ao.uniforms.tZ.value = this.rtZ.texture; ao.uniforms.tColor.value = rt.texture;
      this._draw(r, ao, this.rtA);
      const b = this.mBlur.uniforms;
      b.tAO.value = this.rtA.texture; b.uDir.value.set(1, 0);
      this._draw(r, this.mBlur, this.rtB);
      b.tAO.value = this.rtB.texture; b.uDir.value.set(0, 1);
      this._draw(r, this.mBlur, this.rtA);
      this.mMix.uniforms.tDepth.value = rt.depthTexture; this.mMix.uniforms.tAO.value = this.rtA.texture;
      this._draw(r, this.mMix, this.rtOut);
      this.frames++;
    } finally {
      r.autoClear = auto; r.xr.enabled = xr;
      r.setRenderTarget(rt);
    }
  }

  /** GPU memory of the targets back (the programs stay linked for a switch back) */
  release() {
    for (const t of [this.rtZ, this.rtA, this.rtB]) t.dispose();
    if (this._fb) { this.kernel.renderer.getContext().deleteFramebuffer(this._fb); this._fb = null; this._fbTex = null; }
  }

}

export default LCContactShade;
