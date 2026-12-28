/**
 * The rider's cape: one simulated sheet, 7 x 9 nodes, drawn as a smooth surface.
 * The nodes arrive as a uniform array (character/cape.js writes it once a frame)
 * and every stage places its vertices through `capeSurface`, so the shadow, the
 * prepass and the picture are the same cloth.
 */
import { PREPASS_VS_VARYINGS, PREPASS_EMIT } from "./prepass.glsl.js";

export const CAPE_COLS = 7;
export const CAPE_ROWS = 9;

const SURFACE = /* glsl */`
uniform vec4 uCape[${CAPE_COLS * CAPE_ROWS}];

vec3 capeNode(int i, int j) {
    // past an edge the sheet carries straight on, so the border does not curl in
    int ic = clamp(i, 0, ${CAPE_COLS - 1});
    int jc = clamp(j, 0, ${CAPE_ROWS - 1});
    vec3 p = uCape[jc * ${CAPE_COLS} + ic].xyz;
    if (ic != i) { p += p - uCape[jc * ${CAPE_COLS} + (i < 0 ? 1 : ${CAPE_COLS - 2})].xyz; }
    if (jc != j) { p += p - uCape[(j < 0 ? 1 : ${CAPE_ROWS - 2}) * ${CAPE_COLS} + ic].xyz; }
    return p;
}
vec4 capeW(float t) {
    float t2 = t * t, t3 = t2 * t;
    return 0.5 * vec4(-t3 + 2.0 * t2 - t, 3.0 * t3 - 5.0 * t2 + 2.0, -3.0 * t3 + 4.0 * t2 + t, t3 - t2);
}
vec4 capeD(float t) {
    float t2 = t * t;
    return 0.5 * vec4(-3.0 * t2 + 4.0 * t - 1.0, 9.0 * t2 - 10.0 * t, -9.0 * t2 + 8.0 * t + 1.0, 3.0 * t2 - 2.0 * t);
}
vec3 capeSurface(vec2 uv, out vec3 nrm) {
    float gu = uv.x * ${(CAPE_COLS - 1).toFixed(1)}, gv = uv.y * ${(CAPE_ROWS - 1).toFixed(1)};
    float fu = min(floor(gu), ${(CAPE_COLS - 2).toFixed(1)}), fv = min(floor(gv), ${(CAPE_ROWS - 2).toFixed(1)});
    vec4 wu = capeW(gu - fu), du = capeD(gu - fu), wv = capeW(gv - fv), dv = capeD(gv - fv);
    int i0 = int(fu) - 1, j0 = int(fv) - 1;
    vec3 p = vec3(0.0), tu = vec3(0.0), tv = vec3(0.0);
    for (int j = 0; j < 4; j++) {
        vec3 a = capeNode(i0, j0 + j), b = capeNode(i0 + 1, j0 + j);
        vec3 c = capeNode(i0 + 2, j0 + j), d = capeNode(i0 + 3, j0 + j);
        vec3 row = a * wu.x + b * wu.y + c * wu.z + d * wu.w;
        p += row * wv[j];
        tv += row * dv[j];
        tu += (a * du.x + b * du.y + c * du.z + d * du.w) * wv[j];
    }
    nrm = normalize(cross(tu, tv) + vec3(0.0, 1e-6, 0.0));
    return p;
}
`;

/** Beauty. `position` is (u, v, unused). Outputs what meshChar.glsl.js reads. */
export const CAPE_VERTEX = /* glsl */`
in vec3 position;
uniform mat4 uViewProj;
uniform vec3 uCameraPos;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUV;
out float vViewDist;
${SURFACE}
void main() {
    vec3 n;
    vec3 world = capeSurface(position.xy, n);
    vWorld = world;
    vNormal = n;
    vUV = position.xy;
    vViewDist = distance(world, uCameraPos);
    gl_Position = uViewProj * vec4(world, 1.0);
}
`;

export const CAPE_DEPTH_VERTEX = /* glsl */`
in vec3 position;
uniform mat4 lightViewProjection;
${SURFACE}
void main() {
    vec3 n;
    gl_Position = lightViewProjection * vec4(capeSurface(position.xy, n), 1.0);
}
`;

export const CAPE_PREPASS_VERTEX = /* glsl */`
in vec3 position;
uniform mat4 viewProjection;
${PREPASS_VS_VARYINGS}
${PREPASS_EMIT}
${SURFACE}
void main() {
    vec3 n;
    prepassEmit(viewProjection * vec4(capeSurface(position.xy, n), 1.0), 0.0);
}
`;
