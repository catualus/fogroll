/// <reference lib="dom" />
/**
 * Draws the night scene into a canvas with WebGL 2:
 * 1. Fog, rendered at a fraction of the size, since it's soft anyway.
 * 2. The picture at full size: sky, the far woods greyed by distance, the far fog banks, the
 *    near woods, the ground mist, and firelight caught in all of it.
 * 3. Embers rising from the fire.
 * The woods are vector paths painted into a mask at the canvas's own pixel size, so they're
 * sharp at any scale. Without WebGL 2 the woods and light are painted once in 2D instead.
 *
 * It costs nothing while it can't be seen: it stops when it scrolls off screen, when its tab is
 * hidden, and on `still`, after drawing one frame.
 */
import { growWoods, type Polygon, type Woods } from "./woods.ts";

export interface Light {
  /** Where it sits, as fractions of the scene's width and height from the top left. */
  x: number;
  y: number;
  /** Its colour, each channel 0 to 1. */
  color: [number, number, number];
  /** How far its glow carries, as a fraction of the scene's height. */
  reach: number;
  /** A flame flickers and throws embers, a pulse beats like a heart, steady holds still. */
  kind?: "flame" | "pulse" | "steady";
  /** How bright, 1 by default. */
  strength?: number;
}

export interface SceneOptions {
  /** Which woods grow. The same seed always grows the same ones. */
  seed?: number;
  /** Where the far tree line stands, as a fraction of the height from the top. */
  horizon?: number;
  /** The big trees framing the scene. */
  near?: "both" | "left" | "right" | "none";
  lights?: Light[];
  /** How many embers rise from the first flame. */
  embers?: number;
  /** How thick the fog is, 1 by default. */
  fog?: number;
  /** Brighter or darker overall, 1 by default. */
  exposure?: number;
  /** Draw one frame and stop: for reduced motion, or while a game needs the GPU. */
  still?: boolean;
  /** The most frames a second, 60 by default. */
  fps?: number;
  /** The most device pixels per CSS pixel, 2 by default. */
  maxScale?: number;
}

export interface Scene {
  update(options: SceneOptions): void;
  destroy(): void;
}

const DEFAULTS = {
  seed: 7,
  horizon: 0.55,
  near: "both",
  lights: [],
  embers: 0,
  fog: 1,
  exposure: 1,
  still: false,
  fps: 60,
  maxScale: 2,
} satisfies Required<SceneOptions>;

type Settings = Required<SceneOptions>;

/** The moment a still scene shows: the fog lies well there. */
const STILL_TIME = 41;
/** The fog's size against the picture's. */
const FOG_SCALE = 0.4;
const MAX_LIGHTS = 4;

const NOISE = /* glsl */ `
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = TURN * p * 2.03 + vec2(17.1, 3.7);
    a *= 0.5;
  }
  return v;
}
float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = TURN * p * 2.03 + vec2(17.1, 3.7);
    a *= 0.5;
  }
  return v;
}`;

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

/** The fog: far banks lying along the tree line in red, ground mist rolling the other way in green. */
const FOG = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uTime;
uniform float uHorizon;
uniform float uDensity;
out vec4 outColor;
${NOISE}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) / uSize.y;
  float t = uTime;

  vec2 q = vec2(p.x * 1.1, p.y * 3.2);
  vec2 warp = vec2(fbm3(q * 0.7 + vec2(t * 0.011, 0.0)), fbm3(q * 0.7 + vec2(5.2, 1.3) - vec2(t * 0.007, 0.0)));
  float far = fbm(q + warp * 1.4 + vec2(t * 0.018, 0.0));
  float band = exp(-pow((p.y - uHorizon) / 0.17, 2.0));
  float farD = smoothstep(0.38, 0.85, far) * (0.3 + 0.7 * band) + band * 0.22;

  vec2 n = vec2(p.x * 0.85, p.y * 2.3);
  vec2 warp2 = vec2(fbm3(n * 0.8 - vec2(t * 0.021, 0.0)), fbm3(n * 0.8 + vec2(3.1, 7.7)));
  float near = fbm(n + warp2 * 1.3 - vec2(t * 0.034, 0.0));
  float rise = smoothstep(uHorizon - 0.02, 1.08, p.y);
  float nearD = smoothstep(0.36, 0.86, near) * rise * 1.1;

  outColor = vec4(clamp(farD * uDensity, 0.0, 1.0), clamp(nearD * uDensity, 0.0, 1.0), 0.0, 1.0);
}`;

/** The picture, layer on layer from the sky forward, lit by the fire. */
const PICTURE = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uWoods;
uniform sampler2D uFog;
uniform vec2 uSize;
uniform float uTime;
uniform float uHorizon;
uniform float uExposure;
uniform int uLights;
uniform vec4 uLightPos[${MAX_LIGHTS}];
uniform vec4 uLightColor[${MAX_LIGHTS}];
out vec4 outColor;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Each light's glow: a wide haze, wider than tall as light is in low fog. A fire also has a
// small white-hot heart, which goes in hot.
vec3 lightAt(vec2 px, out vec3 hot) {
  vec3 sum = vec3(0.0);
  hot = vec3(0.0);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLights) break;
    vec4 l = uLightPos[i];
    vec4 c = uLightColor[i];
    float d = length((px - l.xy) * vec2(0.8, 1.15)) / l.z;
    sum += c.rgb * (exp(-d * d * 1.3) * 0.8 + 0.35 / (1.0 + d * d * 30.0)) * l.w;
    hot += mix(c.rgb, vec3(1.0, 0.93, 0.78), 0.6) * c.a * l.w / (1.0 + d * d * 900.0);
  }
  return sum;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec2 uv = px / uSize;
  float y = uv.y;
  vec2 woods = texture(uWoods, uv).rg;
  vec2 fog = texture(uFog, vec2(uv.x, 1.0 - uv.y)).rg;
  vec3 hot;
  vec3 light = lightAt(px, hot);

  // The night: darkest overhead, paling toward the tree line where the fog gathers.
  vec3 high = vec3(0.016, 0.022, 0.027);
  vec3 low = vec3(0.07, 0.088, 0.097);
  float sky = smoothstep(0.0, uHorizon + 0.05, y);
  vec3 col = mix(high, low, sky * sky) + light * 0.2;

  vec3 lit = vec3(0.29, 0.335, 0.355) + light * 1.1;
  // The fire's heart shows between the far trees, behind the mist.
  col += hot * (1.0 - woods.r);
  vec3 farWood = vec3(0.04, 0.05, 0.056) + light * 0.07;
  col = mix(col, farWood, woods.r);
  col = mix(col, lit * 0.62, fog.r * 0.58);
  vec3 nearWood = vec3(0.01, 0.013, 0.016) + light * 0.02;
  col = mix(col, nearWood, woods.g);
  col = mix(col, lit * 0.55, fog.g * 0.5);

  vec2 v = (uv - 0.5) * vec2(0.95, 1.15);
  col *= 1.0 - dot(v, v) * 0.85;
  col *= uExposure;
  // Grain, which also keeps the dark gradients from banding.
  col += (hash(px + fract(uTime * 7.31) * 911.0) - 0.5) * 0.02;
  outColor = vec4(col, 1.0);
}`;

/** Embers: each one's whole life worked out from its seed and the time, so nothing is stored. */
const EMBER_VERTEX = /* glsl */ `#version 300 es
in vec2 aSeed;
uniform vec2 uSize;
uniform float uTime;
uniform vec4 uSource;
uniform float uScale;
out float vAlpha;
void main() {
  float life = 3.2 + aSeed.x * 3.8;
  float age = fract(uTime / life + aSeed.y);
  float x = uSource.x + (aSeed.x - 0.5) * 2.0 * uSource.z
    + sin(age * 6.0 + aSeed.y * 31.0) * 12.0 * uScale
    + age * age * 70.0 * uScale;
  float y = uSource.y - age * uSource.w * (0.6 + aSeed.y * 0.5);
  gl_Position = vec4(x / uSize.x * 2.0 - 1.0, 1.0 - y / uSize.y * 2.0, 0.0, 1.0);
  gl_PointSize = (1.4 + aSeed.y * 2.4) * uScale * (1.0 - age * 0.55);
  float twinkle = 0.65 + 0.35 * sin(uTime * (4.0 + aSeed.x * 6.0) + aSeed.y * 40.0);
  vAlpha = smoothstep(0.0, 0.07, age) * (1.0 - age) * twinkle;
}`;

const EMBER = /* glsl */ `#version 300 es
precision mediump float;
in float vAlpha;
out vec4 outColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.05, d) * vAlpha;
  outColor = vec4(vec3(1.0, 0.6, 0.24) * a, a);
}`;

/** Smooth noise over time, for the flicker: -1 to 1. */
function wobble(t: number, seed: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const h = (n: number) => {
    const s = Math.sin((n + seed * 57.3) * 127.1) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

/** How bright a light is at this moment. */
export function brightness(light: Light, t: number, index: number): number {
  const base = light.strength ?? 1;
  switch (light.kind ?? "steady") {
    case "flame":
      return base * (0.84 + 0.11 * wobble(t * 6.5, index) + 0.05 * wobble(t * 19, index + 3));
    case "pulse": {
      const beat = (t * 0.9) % 1;
      const thump =
        Math.exp(-(((beat - 0.04) / 0.05) ** 2)) + 0.6 * Math.exp(-(((beat - 0.22) / 0.06) ** 2));
      return base * (0.62 + 0.38 * thump);
    }
    default:
      return base;
  }
}

function toPath(polys: Polygon[]): Path2D {
  const path = new Path2D();
  for (const poly of polys) {
    const [first, ...rest] = poly;
    if (!first) continue;
    path.moveTo(first[0], first[1]);
    for (const [x, y] of rest) path.lineTo(x, y);
    path.closePath();
  }
  return path;
}

function woodsFor(s: Settings, width: number, height: number): Woods {
  return growWoods({
    seed: s.seed,
    width,
    height,
    horizon: s.horizon,
    near: s.near,
    clearings: clearings(s),
  });
}

/** The tree line opens where a light burns on the ground, not under one in the sky. */
function clearings(s: Settings): number[] {
  return s.lights.filter((l) => l.y > s.horizon - 0.15).map((l) => l.x);
}

/** Compiles and links a program, its one attribute at location 0. */
function compile(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  attribute: string,
): WebGLProgram {
  const program = gl.createProgram();
  gl.bindAttribLocation(program, 0, attribute);
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`Scene shader: ${gl.getShaderInfoLog(shader) ?? "did not compile"}`);
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Scene shader: ${gl.getProgramInfoLog(program) ?? "did not link"}`);
  }
  return program;
}

function uniforms(gl: WebGL2RenderingContext, program: WebGLProgram, names: string[]) {
  return Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(program, n)]));
}

/** Everything the GPU holds, made again if the context is lost and restored. */
function gpu(gl: WebGL2RenderingContext) {
  const fog = compile(gl, VERTEX, FOG, "aPos");
  const picture = compile(gl, VERTEX, PICTURE, "aPos");
  const ember = compile(gl, EMBER_VERTEX, EMBER, "aSeed");

  // One triangle covering the screen, for the fog and the picture.
  const triangle = gl.createBuffer();
  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // Two random numbers per ember.
  const seeds = gl.createBuffer();
  const sparks = gl.createVertexArray();
  gl.bindVertexArray(sparks);
  gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const texture = (filter: number) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const woods = texture(gl.LINEAR);
  const mist = texture(gl.LINEAR);
  const mistBuffer = gl.createFramebuffer();

  return {
    fog,
    picture,
    ember,
    quad,
    sparks,
    seeds,
    woods,
    mist,
    mistBuffer,
    fogU: uniforms(gl, fog, ["uSize", "uTime", "uHorizon", "uDensity"]),
    pictureU: uniforms(gl, picture, [
      "uWoods",
      "uFog",
      "uSize",
      "uTime",
      "uHorizon",
      "uExposure",
      "uLights",
      "uLightPos",
      "uLightColor",
    ]),
    emberU: uniforms(gl, ember, ["uSize", "uTime", "uSource", "uScale"]),
    mistSize: [0, 0] as [number, number],
    emberCount: 0,
  };
}

export function createScene(canvas: HTMLCanvasElement, options: SceneOptions = {}): Scene {
  let s: Settings = { ...DEFAULTS, ...options };
  let width = 0;
  let height = 0;
  let scale = 1;
  let visible = true;
  let frame = 0;
  let last = 0;
  let woodsTimer: ReturnType<typeof setTimeout> | undefined;
  const start = performance.now();

  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  let g: ReturnType<typeof gpu> | undefined;
  if (gl) {
    try {
      g = gpu(gl);
    } catch (error) {
      console.error(error);
    }
  }
  const flat = g ? null : canvas.getContext("2d");
  let flatWoods: Woods | undefined;

  /** Paints the woods into the mask the picture reads: far in red, near in green. */
  function paintWoods(): void {
    if (!width || !height) return;
    const woods = woodsFor(s, width, height);
    if (gl && g) {
      const paint = (ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D) => {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = "#f00";
        ctx.fill(toPath(woods.far));
        ctx.fillStyle = "#0f0";
        ctx.fill(toPath(woods.near));
      };
      let mask: OffscreenCanvas | HTMLCanvasElement;
      if (typeof OffscreenCanvas === "function") {
        const offscreen = new OffscreenCanvas(width, height);
        const ctx = offscreen.getContext("2d");
        if (!ctx) return;
        paint(ctx);
        mask = offscreen;
      } else {
        const element = Object.assign(document.createElement("canvas"), { width, height });
        const ctx = element.getContext("2d");
        if (!ctx) return;
        paint(ctx);
        mask = element;
      }
      gl.bindTexture(gl.TEXTURE_2D, g.woods);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
    } else {
      flatWoods = woods;
    }
    draw(now());
  }

  /** Without WebGL 2: the sky, the glow and the woods, painted once. */
  function drawFlat(): void {
    if (!flat || !flatWoods) return;
    const sky = flat.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, "#040607");
    sky.addColorStop(s.horizon, "#121719");
    sky.addColorStop(1, "#0b0f11");
    flat.fillStyle = sky;
    flat.fillRect(0, 0, width, height);
    for (const l of s.lights) {
      const [r, gr, b] = l.color.map((c) => Math.round(c * 255));
      const glow = flat.createRadialGradient(
        l.x * width,
        l.y * height,
        0,
        l.x * width,
        l.y * height,
        l.reach * height,
      );
      glow.addColorStop(0, `rgba(${r},${gr},${b},${0.45 * (l.strength ?? 1)})`);
      glow.addColorStop(1, `rgba(${r},${gr},${b},0)`);
      flat.fillStyle = glow;
      flat.fillRect(0, 0, width, height);
    }
    flat.fillStyle = "#0b0f11";
    flat.fill(toPath(flatWoods.far));
    flat.fillStyle = "#030405";
    flat.fill(toPath(flatWoods.near));
  }

  function seedEmbers(): void {
    if (!gl || !g) return;
    const count = s.lights.some((l) => l.kind === "flame") ? s.embers : 0;
    let n = s.seed * 977 + 1;
    const rand = () => {
      n = (n * 16807) % 2147483647;
      return n / 2147483647;
    };
    const data = new Float32Array(count * 2).map(() => rand());
    gl.bindBuffer(gl.ARRAY_BUFFER, g.seeds);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    g.emberCount = count;
  }

  function now(): number {
    return s.still ? STILL_TIME : ((performance.now() - start) / 1000 + 13) % 20000;
  }

  function draw(t: number): void {
    if (!width || !height) return;
    if (!gl || !g) {
      drawFlat();
      return;
    }
    // The fog, small.
    const mw = Math.max(1, Math.round(width * FOG_SCALE));
    const mh = Math.max(1, Math.round(height * FOG_SCALE));
    gl.bindTexture(gl.TEXTURE_2D, g.mist);
    if (g.mistSize[0] !== mw || g.mistSize[1] !== mh) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, mw, mh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, g.mistBuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, g.mist, 0);
      g.mistSize = [mw, mh];
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.mistBuffer);
    gl.viewport(0, 0, mw, mh);
    gl.disable(gl.BLEND);
    gl.useProgram(g.fog);
    gl.uniform2f(g.fogU.uSize!, mw, mh);
    gl.uniform1f(g.fogU.uTime!, t);
    gl.uniform1f(g.fogU.uHorizon!, s.horizon);
    gl.uniform1f(g.fogU.uDensity!, s.fog);
    gl.bindVertexArray(g.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // The picture, full size.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(g.picture);
    const lights = s.lights.slice(0, MAX_LIGHTS);
    const pos = new Float32Array(MAX_LIGHTS * 4);
    const color = new Float32Array(MAX_LIGHTS * 4);
    lights.forEach((l, i) => {
      pos.set([l.x * width, l.y * height, l.reach * height, brightness(l, t, i)], i * 4);
      color.set([...l.color, (l.kind ?? "steady") === "steady" ? 0 : 1], i * 4);
    });
    gl.uniform1i(g.pictureU.uLights!, lights.length);
    gl.uniform4fv(g.pictureU.uLightPos!, pos);
    gl.uniform4fv(g.pictureU.uLightColor!, color);
    gl.uniform2f(g.pictureU.uSize!, width, height);
    gl.uniform1f(g.pictureU.uTime!, t);
    gl.uniform1f(g.pictureU.uHorizon!, s.horizon);
    gl.uniform1f(g.pictureU.uExposure!, s.exposure);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, g.woods);
    gl.uniform1i(g.pictureU.uWoods!, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, g.mist);
    gl.uniform1i(g.pictureU.uFog!, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);

    // Embers, added on top.
    const flame = lights.find((l) => l.kind === "flame");
    if (flame && g.emberCount) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(g.ember);
      gl.uniform2f(g.emberU.uSize!, width, height);
      gl.uniform1f(g.emberU.uTime!, t);
      gl.uniform4f(
        g.emberU.uSource!,
        flame.x * width,
        flame.y * height,
        flame.reach * height * 0.1,
        height * 0.5,
      );
      gl.uniform1f(g.emberU.uScale!, scale);
      gl.bindVertexArray(g.sparks);
      gl.drawArrays(gl.POINTS, 0, g.emberCount);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }

  function loop(stamp: number): void {
    frame = requestAnimationFrame(loop);
    if (stamp - last < 1000 / s.fps - 2) return;
    last = stamp;
    draw(now());
  }

  /** Runs the loop while the scene can be seen and is meant to move; otherwise draws once. */
  function run(): void {
    cancelAnimationFrame(frame);
    frame = 0;
    if (s.still || !visible || document.hidden) {
      draw(now());
      return;
    }
    frame = requestAnimationFrame(loop);
  }

  function resize(
    cssWidth: number,
    cssHeight: number,
    deviceWidth?: number,
    deviceHeight?: number,
  ): void {
    scale = Math.min(window.devicePixelRatio || 1, s.maxScale);
    const limit = gl ? Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : 4096;
    let w =
      deviceWidth && scale === window.devicePixelRatio ? deviceWidth : Math.round(cssWidth * scale);
    let h =
      deviceHeight && scale === window.devicePixelRatio
        ? deviceHeight
        : Math.round(cssHeight * scale);
    const shrink = Math.min(1, limit / Math.max(w, h, 1));
    w = Math.max(1, Math.floor(w * shrink));
    h = Math.max(1, Math.floor(h * shrink));
    if (w === width && h === height) return;
    const first = !width;
    width = canvas.width = w;
    height = canvas.height = h;
    // Growing the woods takes a moment, so it waits for a resize to settle; meanwhile the old
    // mask stretches to fit.
    clearTimeout(woodsTimer);
    if (first) paintWoods();
    else woodsTimer = setTimeout(paintWoods, 150);
    draw(now());
  }

  const sizes = new ResizeObserver(([entry]) => {
    if (!entry) return;
    const box = entry.contentBoxSize[0];
    const device = entry.devicePixelContentBoxSize?.[0];
    resize(
      box?.inlineSize ?? canvas.clientWidth,
      box?.blockSize ?? canvas.clientHeight,
      device?.inlineSize,
      device?.blockSize,
    );
  });
  try {
    sizes.observe(canvas, { box: "device-pixel-content-box" });
  } catch {
    sizes.observe(canvas);
  }

  const seen = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? true;
    run();
  });
  seen.observe(canvas);
  const onVisibility = () => run();
  document.addEventListener("visibilitychange", onVisibility);

  const onLost = (event: Event) => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    g = undefined;
  };
  const onRestored = () => {
    if (!gl) return;
    try {
      g = gpu(gl);
      seedEmbers();
      paintWoods();
      run();
    } catch (error) {
      console.error(error);
    }
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  seedEmbers();
  run();

  return {
    update(next) {
      const before = s;
      s = { ...DEFAULTS, ...next };
      const woodsChanged =
        before.seed !== s.seed ||
        before.horizon !== s.horizon ||
        before.near !== s.near ||
        clearings(before).join() !== clearings(s).join();
      if (before.embers !== s.embers || before.seed !== s.seed || woodsChanged) seedEmbers();
      if (before.maxScale !== s.maxScale) resize(canvas.clientWidth, canvas.clientHeight);
      if (woodsChanged) paintWoods();
      run();
    },
    destroy() {
      cancelAnimationFrame(frame);
      clearTimeout(woodsTimer);
      sizes.disconnect();
      seen.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      if (gl && g) {
        for (const p of [g.fog, g.picture, g.ember]) gl.deleteProgram(p);
        for (const t of [g.woods, g.mist]) gl.deleteTexture(t);
        gl.deleteFramebuffer(g.mistBuffer);
        gl.deleteBuffer(g.seeds);
      }
    },
  };
}
