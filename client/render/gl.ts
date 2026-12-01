/**
 * 專用 WebGL2 卡通渲染器（D-002）。
 * - 相機相對座標：模型矩陣的平移在 CPU 以 float64 算好（世界座標 − 相機位置）再上傳
 * - 節點矩陣放在 uniform buffer：整台車、每個角色各一次 draw call
 * - 三段色階卡通光照、邊緣光、描邊（反向外殼）、距離霧
 * - 天空：漸層 + 太陽 + 程序產生的遠山剪影（零幾何）
 */
import type { MeshData } from './mesh.ts';
import { m4f, m4mul, m4perspective, m4invertRigid, m4invert } from './mat4.ts';

export const MAX_NODES = 64;

export interface GpuMesh {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  count: number;
  center: [number, number, number];
  radius: number;
}

export interface TexMesh {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  count: number;
}

export interface NodeBlock {
  ubo: WebGLBuffer;
  data: Float32Array;
  count: number;
}

export interface Camera {
  /** 世界座標（float64） */
  x: number; y: number; z: number;
  /** 相機 → 世界 的旋轉矩陣（只用前 3×3） */
  rot: Float64Array;
  fovY: number;
  near: number;
  far: number;
}

export interface Lighting {
  sunDir: [number, number, number];
  sunColor: [number, number, number];
  ambient: number;
  sky: [number, number, number];
  ground: [number, number, number];
  fog: [number, number, number];
  fogStart: number;
  fogEnd: number;
  exposure: number;
  zenith: [number, number, number];
  horizon: [number, number, number];
  sunTint: [number, number, number];
  mountainNear: [number, number, number];
  mountainFar: [number, number, number];
}

export interface DrawOptions {
  tint?: [number, number, number, number];
  outline?: boolean;
  outlineColor?: [number, number, number];
}

const TOON_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in float aNode;
layout(location=3) in vec4 aColor;
layout(location=4) in vec3 aSmooth;
layout(std140) uniform Nodes { mat4 uNodes[${MAX_NODES}]; };
uniform mat4 uViewProj;
uniform mat4 uModel;
uniform float uOutline;
out vec3 vNormal;
out vec4 vColor;
out vec3 vRel;
void main() {
  mat4 m = uModel * uNodes[int(aNode + 0.5)];
  vec4 wp = m * vec4(aPos, 1.0);
  vNormal = mat3(m) * aNormal;
  if (uOutline > 0.0) {
    vec3 sn = normalize(mat3(m) * aSmooth);
    float d = length(wp.xyz);
    wp.xyz += sn * clamp(uOutline * d, 0.0035, 0.06);
  }
  vColor = aColor;
  vRel = wp.xyz;
  gl_Position = uViewProj * wp;
}`;

const FRAME_BLOCK = `layout(std140) uniform Frame {
  vec4 uSunDir;
  vec4 uSunColor;
  vec4 uSkyColor;
  vec4 uGroundColor;
  vec4 uFogColor;
  vec4 uFogParams;
};`;

const TOON_FS = `#version 300 es
precision mediump float;
in vec3 vNormal;
in vec4 vColor;
in vec3 vRel;
${FRAME_BLOCK}
uniform vec4 uTint;
uniform highp float uOutline;
uniform vec3 uOutlineColor;
out vec4 frag;
void main() {
  float dist = length(vRel);
  float fog = smoothstep(uFogParams.x, uFogParams.y, dist);
  if (uOutline > 0.0) {
    frag = vec4(mix(uOutlineColor, uFogColor.rgb, fog), 1.0);
    return;
  }
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  float ndl = dot(n, uSunDir.xyz);
  float lit = smoothstep(-0.02, 0.06, ndl) * 0.6 + smoothstep(0.48, 0.56, ndl) * 0.2;
  float hemi = n.y * 0.5 + 0.5;
  vec3 amb = mix(uGroundColor.rgb, uSkyColor.rgb, hemi) * uSunColor.w;
  vec3 base = vColor.rgb * uTint.rgb;
  vec3 col = base * (amb + uSunColor.rgb * lit);
  vec3 v = normalize(-vRel);
  float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0);
  col += rim * 0.2 * uSkyColor.rgb * (0.35 + lit);
  col = mix(col, base * 1.15, vColor.a);
  col *= uFogParams.w;
  col = mix(col, uFogColor.rgb, fog);
  frag = vec4(col, uTint.a);
}`;

const TEX_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUv;
uniform mat4 uViewProj;
uniform mat4 uModel;
out vec2 vUv;
out vec3 vRel;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vRel = wp.xyz;
  vUv = aUv;
  gl_Position = uViewProj * wp;
}`;

const TEX_FS = `#version 300 es
precision mediump float;
in vec2 vUv;
in vec3 vRel;
${FRAME_BLOCK}
uniform sampler2D uTex;
uniform vec4 uTint;
uniform float uMode;
out vec4 frag;
void main() {
  float fog = smoothstep(uFogParams.x, uFogParams.y, length(vRel));
  if (uMode > 0.5) {
    float r = length(vUv * 2.0 - 1.0);
    float a = (1.0 - smoothstep(0.3, 1.0, r)) * uTint.a * (1.0 - fog);
    frag = vec4(uTint.rgb, a);
    return;
  }
  vec4 t = texture(uTex, vUv);
  vec3 col = mix(t.rgb * uTint.rgb * uFogParams.w, uFogColor.rgb, fog);
  frag = vec4(col, t.a * uTint.a);
}`;

const SKY_VS = `#version 300 es
out vec2 vNdc;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  vNdc = p;
  gl_Position = vec4(p, 1.0, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
${FRAME_BLOCK}
uniform mat4 uInvViewProj;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunTint;
uniform vec3 uMountainNear;
uniform vec3 uMountainFar;
out vec4 frag;
float ridge(float az, float a, float b, float c, float off) {
  return a * (0.5 + 0.5 * sin(az * 2.0 + off)) + b * (0.5 + 0.5 * sin(az * 5.0 + off * 1.7)) + c * sin(az * 13.0 + off * 0.3);
}
void main() {
  vec4 p = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(p.xyz / p.w);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.5));
  float sd = max(dot(d, uSunDir.xyz), 0.0);
  col += uSunTint * (smoothstep(0.9985, 0.9992, sd) * 1.6 + pow(sd, 14.0) * 0.45 + pow(sd, 3.0) * 0.08);
  float az = atan(d.z, d.x);
  float far = 0.025 + ridge(az, 0.05, 0.025, 0.006, 1.3);
  float near = 0.005 + ridge(az, 0.035, 0.02, 0.008, 4.1);
  if (h < far) col = mix(col, uMountainFar, smoothstep(far, far - 0.004, h) * 0.85);
  if (h < near) col = mix(col, uMountainNear, smoothstep(near, near - 0.004, h));
  if (h < -0.01) col = mix(col, uFogColor.rgb, clamp(-h * 6.0, 0.0, 1.0));
  frag = vec4(col, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh);
    throw new Error('shader compile failed: ' + info);
  }
  return sh;
}

function program(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('program link failed: ' + gl.getProgramInfoLog(p));
  return p;
}

interface ToonProgram {
  p: WebGLProgram;
  uViewProj: WebGLUniformLocation | null;
  uModel: WebGLUniformLocation | null;
  uOutline: WebGLUniformLocation | null;
  uTint: WebGLUniformLocation | null;
  uOutlineColor: WebGLUniformLocation | null;
}

export interface RenderStats {
  drawCalls: number;
  triangles: number;
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly canvas: HTMLCanvasElement;
  readonly antialias: boolean;
  stats: RenderStats = { drawCalls: 0, triangles: 0 };
  /** 內部解析度比例（動態解析度） */
  scale = 1;
  maxDpr = 2;
  width = 1;
  height = 1;
  outlinesEnabled = true;

  private toon: ToonProgram;
  private tex: { p: WebGLProgram; uViewProj: WebGLUniformLocation | null; uModel: WebGLUniformLocation | null; uTint: WebGLUniformLocation | null; uMode: WebGLUniformLocation | null; uTex: WebGLUniformLocation | null };
  private sky: { p: WebGLProgram; uInv: WebGLUniformLocation | null; uZenith: WebGLUniformLocation | null; uHorizon: WebGLUniformLocation | null; uSunTint: WebGLUniformLocation | null; uMN: WebGLUniformLocation | null; uMF: WebGLUniformLocation | null };
  private frameUbo: WebGLBuffer;
  private frameData = new Float32Array(24);
  private identityNodes: NodeBlock;
  private skyVao: WebGLVertexArrayObject;
  private viewRot = new Float64Array(16);
  private proj = new Float64Array(16);
  private viewProj = new Float64Array(16);
  private viewProj32 = new Float32Array(16);
  private invViewProj = new Float64Array(16);
  private inv32 = new Float32Array(16);
  private model32 = new Float32Array(16);
  private planes = new Float64Array(24);
  private whiteTex: WebGLTexture;
  lighting: Lighting | null = null;

  constructor(canvas: HTMLCanvasElement, opts: { antialias: boolean }) {
    this.canvas = canvas;
    this.antialias = opts.antialias;
    const gl = canvas.getContext('webgl2', {
      antialias: opts.antialias,
      alpha: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      desynchronized: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WEBGL2_UNAVAILABLE');
    this.gl = gl;

    const tp = program(gl, TOON_VS, TOON_FS);
    this.toon = {
      p: tp,
      uViewProj: gl.getUniformLocation(tp, 'uViewProj'),
      uModel: gl.getUniformLocation(tp, 'uModel'),
      uOutline: gl.getUniformLocation(tp, 'uOutline'),
      uTint: gl.getUniformLocation(tp, 'uTint'),
      uOutlineColor: gl.getUniformLocation(tp, 'uOutlineColor'),
    };
    gl.uniformBlockBinding(tp, gl.getUniformBlockIndex(tp, 'Frame'), 0);
    gl.uniformBlockBinding(tp, gl.getUniformBlockIndex(tp, 'Nodes'), 1);

    const xp = program(gl, TEX_VS, TEX_FS);
    this.tex = {
      p: xp,
      uViewProj: gl.getUniformLocation(xp, 'uViewProj'),
      uModel: gl.getUniformLocation(xp, 'uModel'),
      uTint: gl.getUniformLocation(xp, 'uTint'),
      uMode: gl.getUniformLocation(xp, 'uMode'),
      uTex: gl.getUniformLocation(xp, 'uTex'),
    };
    gl.uniformBlockBinding(xp, gl.getUniformBlockIndex(xp, 'Frame'), 0);

    const sp = program(gl, SKY_VS, SKY_FS);
    this.sky = {
      p: sp,
      uInv: gl.getUniformLocation(sp, 'uInvViewProj'),
      uZenith: gl.getUniformLocation(sp, 'uZenith'),
      uHorizon: gl.getUniformLocation(sp, 'uHorizon'),
      uSunTint: gl.getUniformLocation(sp, 'uSunTint'),
      uMN: gl.getUniformLocation(sp, 'uMountainNear'),
      uMF: gl.getUniformLocation(sp, 'uMountainFar'),
    };
    gl.uniformBlockBinding(sp, gl.getUniformBlockIndex(sp, 'Frame'), 0);
    this.skyVao = gl.createVertexArray()!;

    this.frameUbo = gl.createBuffer()!;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.frameUbo);
    gl.bufferData(gl.UNIFORM_BUFFER, this.frameData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.frameUbo);

    this.identityNodes = this.createNodeBlock(1);
    this.identityNodes.data.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    this.uploadNodes(this.identityNodes);

    this.whiteTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.whiteTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }

  // ───────────────────────────── 資源 ─────────────────────────────

  createMesh(md: MeshData): GpuMesh {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    const vbo = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, md.data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.BYTE, true, 24, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.UNSIGNED_BYTE, false, 24, 15);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 24, 16);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 3, gl.BYTE, true, 24, 20);
    gl.bindVertexArray(null);
    return { vao, vbo, count: md.count, center: md.center, radius: md.radius };
  }

  deleteMesh(m: GpuMesh): void {
    this.gl.deleteVertexArray(m.vao);
    this.gl.deleteBuffer(m.vbo);
  }

  /** 位置 f32×3 + UV f32×2 */
  createTexMesh(verts: Float32Array): TexMesh {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    const vbo = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);
    return { vao, vbo, count: verts.length / 5 };
  }

  createTexture(source: TexImageSource, mipmaps = true): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (mipmaps) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  createNodeBlock(count: number): NodeBlock {
    const gl = this.gl;
    const ubo = gl.createBuffer()!;
    const data = new Float32Array(MAX_NODES * 16);
    for (let i = 0; i < MAX_NODES; i++) { data[i * 16] = 1; data[i * 16 + 5] = 1; data[i * 16 + 10] = 1; data[i * 16 + 15] = 1; }
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, data);
    return { ubo, data, count };
  }

  uploadNodes(nb: NodeBlock): void {
    const gl = this.gl;
    gl.bindBuffer(gl.UNIFORM_BUFFER, nb.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, nb.data, 0, nb.count * 16);
  }

  // ───────────────────────────── 每幀 ─────────────────────────────

  /** 依 CSS 尺寸、裝置像素比與動態解析度調整畫布；回傳是否改變 */
  resize(): boolean {
    const cw = this.canvas.clientWidth || window.innerWidth;
    const ch = this.canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const w = Math.max(1, Math.round(cw * dpr * this.scale));
    const h = Math.max(1, Math.round(ch * dpr * this.scale));
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.width = w;
      this.height = h;
      return true;
    }
    this.width = w;
    this.height = h;
    return false;
  }

  get aspect(): number {
    return this.width / Math.max(1, this.height);
  }

  setLighting(l: Lighting): void {
    this.lighting = l;
    const f = this.frameData;
    const n = Math.hypot(...l.sunDir) || 1;
    f.set([l.sunDir[0] / n, l.sunDir[1] / n, l.sunDir[2] / n, 0], 0);
    f.set([...l.sunColor, l.ambient], 4);
    f.set([...l.sky, 1], 8);
    f.set([...l.ground, 1], 12);
    f.set([...l.fog, 1], 16);
    f.set([l.fogStart, l.fogEnd, 0, l.exposure], 20);
    const gl = this.gl;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.frameUbo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, f);
  }

  /** 設定相機（旋轉部分），計算 viewProj 與視錐平面 */
  setCamera(cam: Camera, aspect = this.aspect): void {
    m4invertRigid(this.viewRot, cam.rot);
    this.viewRot[12] = this.viewRot[13] = this.viewRot[14] = 0;
    m4perspective(this.proj, cam.fovY, aspect, cam.near, cam.far);
    m4mul(this.viewProj, this.proj, this.viewRot);
    for (let i = 0; i < 16; i++) this.viewProj32[i] = this.viewProj[i];
    this.extractPlanes();
  }

  private extractPlanes(): void {
    const m = this.viewProj, p = this.planes;
    const rows = [
      [m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]],
      [m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]],
      [m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]],
      [m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]],
      [m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]],
      [m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]],
    ];
    for (let i = 0; i < 6; i++) {
      const [a, b, c, d] = rows[i];
      const l = Math.hypot(a, b, c) || 1;
      p[i * 4] = a / l; p[i * 4 + 1] = b / l; p[i * 4 + 2] = c / l; p[i * 4 + 3] = d / l;
    }
  }

  /** 相機相對座標的球體是否在視錐內 */
  sphereVisible(x: number, y: number, z: number, r: number): boolean {
    const p = this.planes;
    for (let i = 0; i < 6; i++) {
      if (p[i * 4] * x + p[i * 4 + 1] * y + p[i * 4 + 2] * z + p[i * 4 + 3] < -r) return false;
    }
    return true;
  }

  begin(clear: [number, number, number]): void {
    const gl = this.gl;
    this.stats.drawCalls = 0;
    this.stats.triangles = 0;
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(clear[0], clear[1], clear[2], 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(this.toon.p);
    gl.uniformMatrix4fv(this.toon.uViewProj, false, this.viewProj32);
  }

  /** model：相機相對的模型矩陣（float64） */
  draw(mesh: GpuMesh, model: Float64Array, nodes: NodeBlock | null, opts: DrawOptions = {}): void {
    if (mesh.count === 0) return;
    const gl = this.gl;
    const t = this.toon;
    for (let i = 0; i < 16; i++) this.model32[i] = model[i];
    gl.useProgram(t.p);
    gl.uniformMatrix4fv(t.uViewProj, false, this.viewProj32);
    gl.uniformMatrix4fv(t.uModel, false, this.model32);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 1, (nodes ?? this.identityNodes).ubo);
    const tint = opts.tint ?? [1, 1, 1, 1];
    gl.uniform4f(t.uTint, tint[0], tint[1], tint[2], tint[3]);
    gl.bindVertexArray(mesh.vao);
    gl.uniform1f(t.uOutline, 0);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    this.stats.drawCalls++;
    this.stats.triangles += mesh.count / 3;
    if (opts.outline && this.outlinesEnabled) {
      const oc = opts.outlineColor ?? [0.09, 0.08, 0.1];
      gl.cullFace(gl.FRONT);
      gl.uniform1f(t.uOutline, 0.0016);
      gl.uniform3f(t.uOutlineColor, oc[0], oc[1], oc[2]);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      gl.cullFace(gl.BACK);
      gl.uniform1f(t.uOutline, 0);
      this.stats.drawCalls++;
    }
  }

  /** 半透明（玻璃）。呼叫前應先畫完不透明物件 */
  drawTransparent(mesh: GpuMesh, model: Float64Array, nodes: NodeBlock | null, tint: [number, number, number, number]): void {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    this.draw(mesh, model, nodes, { tint });
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  drawSky(): void {
    const gl = this.gl;
    const l = this.lighting;
    if (!l) return;
    m4invert(this.invViewProj, this.viewProj);
    for (let i = 0; i < 16; i++) this.inv32[i] = this.invViewProj[i];
    gl.useProgram(this.sky.p);
    gl.uniformMatrix4fv(this.sky.uInv, false, this.inv32);
    gl.uniform3f(this.sky.uZenith, ...l.zenith);
    gl.uniform3f(this.sky.uHorizon, ...l.horizon);
    gl.uniform3f(this.sky.uSunTint, ...l.sunTint);
    gl.uniform3f(this.sky.uMN, ...l.mountainNear);
    gl.uniform3f(this.sky.uMF, ...l.mountainFar);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    this.stats.drawCalls++;
  }

  /** 貼圖四邊形（招牌）或放射狀陰影（mode = 1） */
  drawTex(mesh: TexMesh, model: Float64Array, tex: WebGLTexture | null, tint: [number, number, number, number], mode = 0, blend = true): void {
    const gl = this.gl;
    for (let i = 0; i < 16; i++) this.model32[i] = model[i];
    gl.useProgram(this.tex.p);
    gl.uniformMatrix4fv(this.tex.uViewProj, false, this.viewProj32);
    gl.uniformMatrix4fv(this.tex.uModel, false, this.model32);
    gl.uniform4f(this.tex.uTint, tint[0], tint[1], tint[2], tint[3]);
    gl.uniform1f(this.tex.uMode, mode);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex ?? this.whiteTex);
    gl.uniform1i(this.tex.uTex, 0);
    if (blend) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
    }
    if (mode === 1) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-2, -4);
    }
    if (mode === 1) gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(mesh.vao);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    gl.enable(gl.CULL_FACE);
    if (mode === 1) gl.disable(gl.POLYGON_OFFSET_FILL);
    if (blend) { gl.depthMask(true); gl.disable(gl.BLEND); }
    this.stats.drawCalls++;
  }

  /** 第一人稱手部：清除深度並換成較窄的投影，避免穿進牆 */
  beginViewmodel(cam: Camera, fovY: number): void {
    const gl = this.gl;
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const saved = cam.fovY;
    cam.fovY = fovY;
    const near = cam.near;
    cam.near = 0.02;
    this.setCamera(cam);
    cam.fovY = saved;
    cam.near = near;
  }

  end(): void {
    this.gl.bindVertexArray(null);
  }

  /** 從投影矩陣把相機相對座標投影到螢幕（CSS 像素）；在相機後方時回傳 false */
  project(x: number, y: number, z: number, cssW: number, cssH: number, out: { x: number; y: number; depth: number }): boolean {
    const m = this.viewProj;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0.01) return false;
    out.x = (cx / cw * 0.5 + 0.5) * cssW;
    out.y = (1 - (cy / cw * 0.5 + 0.5)) * cssH;
    out.depth = cw;
    return true;
  }
}

/** 建立單位四邊形（XY 平面，-0.5..0.5），供招牌與陰影使用 */
export function quadVerts(w: number, h: number, u0 = 0, v0 = 0, u1 = 1, v1 = 1): Float32Array {
  const x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2;
  return new Float32Array([
    x0, y0, 0, u0, v1, x1, y0, 0, u1, v1, x1, y1, 0, u1, v0,
    x0, y0, 0, u0, v1, x1, y1, 0, u1, v0, x0, y1, 0, u0, v0,
  ]);
}

/**
 * 依幀間隔調整內部解析度，讓實際幀率追上螢幕更新率（D-007）。
 */
export class FrameGovernor {
  /** 偵測到的螢幕更新間隔（ms） */
  displayMs = 1000 / 60;
  displayHz = 60;
  avgMs = 16.7;
  cpuMs = 0;
  fps = 60;
  p95Ms = 16.7;
  minScale = 0.5;
  maxScale = 1;
  private intervals: number[] = [];
  private slowFor = 0;
  private fastFor = 0;
  private cooldown = 0;
  private hzSamples: number[] = [];
  private history = new Float32Array(240);
  private hi = 0;

  /** 回傳新的解析度比例；不需要改變時回傳 null */
  frame(intervalMs: number, cpuMs: number, scale: number, enabled: boolean): number | null {
    if (!(intervalMs > 0) || intervalMs > 250) return null; // 背景分頁或剛恢復
    this.cpuMs += (cpuMs - this.cpuMs) * 0.05;
    this.avgMs += (intervalMs - this.avgMs) * 0.08;
    this.fps = 1000 / this.avgMs;
    this.history[this.hi++ % this.history.length] = intervalMs;
    // 螢幕更新率：取近期間隔的低百分位，吸附到常見數值
    this.hzSamples.push(intervalMs);
    if (this.hzSamples.length >= 90) {
      const sorted = [...this.hzSamples].sort((a, b) => a - b);
      const lowP = sorted[Math.floor(sorted.length * 0.2)];
      const hz = 1000 / lowP;
      const common = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240, 360];
      let best = common[0];
      for (const c of common) if (Math.abs(c - hz) < Math.abs(best - hz)) best = c;
      this.displayHz = best;
      this.displayMs = 1000 / best;
      this.hzSamples.length = 0;
    }
    if (this.hi % 30 === 0) {
      const arr = Array.from(this.history.subarray(0, Math.min(this.hi, this.history.length))).sort((a, b) => a - b);
      this.p95Ms = arr[Math.floor(arr.length * 0.95)] ?? intervalMs;
    }
    if (!enabled) return null;
    const dt = intervalMs / 1000;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.avgMs > this.displayMs * 1.18) { this.slowFor += dt; this.fastFor = 0; }
    else if (this.avgMs < this.displayMs * 1.06) { this.fastFor += dt; this.slowFor = 0; }
    else { this.slowFor = 0; this.fastFor = 0; }
    if (this.cooldown > 0) return null;
    if (this.slowFor > 0.6 && scale > this.minScale) {
      this.cooldown = 0.8;
      this.slowFor = 0;
      return Math.max(this.minScale, Math.round((scale - 0.1) * 100) / 100);
    }
    if (this.fastFor > 3 && scale < this.maxScale) {
      this.cooldown = 2;
      this.fastFor = 0;
      return Math.min(this.maxScale, Math.round((scale + 0.05) * 100) / 100);
    }
    return null;
  }
}

export { m4f };
