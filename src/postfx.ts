import {
  COURT_HEIGHT,
  COURT_WIDTH,
  ZONE_COLS,
  ZONE_ROWS,
  zoneBounds,
  type GameState,
} from '../shared/simulation';

/**
 * WebGL post-processing pass for the court canvas.
 *
 * Preset carried over from shader-demo.html at Intensity 0.20:
 * dot-grid background (30%, background pixels only), chromatic aberration,
 * barrel distortion, CRT scanlines + vignette, stepped pixelate on a lost
 * point (back by the serve), "Start!" noise-band text at match start, and
 * FAST ZONE / SLOW ZONE words stretched over speed zones (brightness flows in the
 * direction fixed at zone spawn). Ball trail stays in the Canvas 2D renderer.
 * If WebGL is
 * unavailable, creation returns null and the plain Canvas 2D court is shown.
 */

export interface PostFx {
  resize(width: number, height: number): void;
  frame(state: GameState, nowMs: number): void;
  resetTracking(): void;
}

// Intensity of the carried-over preset (demo slider at 0.20x).
const FX_INTENSITY = 0.2;
// Accelerated stepped pixelate after a lost point: up 0.25s, hold 0.20s, down 0.25s.
const PIXEL_TOTAL_S = 0.7;
const PIXEL_UP_S = 0.25;
const PIXEL_HOLD_END_S = 0.45;

const VERT = `
  attribute vec2 a_pos;
  void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

const FRAG = `
  precision highp float;
  uniform sampler2D u_tex;
  uniform sampler2D u_textTex;
  uniform sampler2D u_fastTex;
  uniform sampler2D u_slowTex;
  uniform vec2 u_res;
  uniform float u_time;
  uniform float u_intensity;
  uniform float u_pixelAmt;
  uniform float u_startElapsed;
  uniform vec4 u_zoneRect;
  uniform float u_zoneBoost;
  uniform float u_arrowSign;
  uniform vec2 u_mouse;

  const vec2 COURT = vec2(1200.0, 675.0);
  const float PI = 3.14159265;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  float segDist(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }

  vec2 rot(vec2 v, float a) {
    return mat2(cos(a), -sin(a), sin(a), cos(a)) * v;
  }

  float bounceOut(float x) {
    float n1 = 7.5625;
    float d1 = 2.75;
    if (x < 1.0 / d1) {
      return n1 * x * x;
    } else if (x < 2.0 / d1) {
      x -= 1.5 / d1;
      return n1 * x * x + 0.75;
    } else if (x < 2.5 / d1) {
      x -= 2.25 / d1;
      return n1 * x * x + 0.9375;
    } else {
      x -= 2.625 / d1;
      return n1 * x * x + 0.984375;
    }
  }

  // psrdnoise2.glsl by Stefan Gustavson and Ian McEwan (2021, MIT licence),
  // from https://github.com/stegu/psrdnoise (local hash renamed to pHash).
  float psrdnoise(vec2 x, vec2 period, float alpha, out vec2 gradient) {
    vec2 uv = vec2(x.x + x.y * 0.5, x.y);
    vec2 i0 = floor(uv);
    vec2 f0 = fract(uv);
    float cmp = step(f0.y, f0.x);
    vec2 o1 = vec2(cmp, 1.0 - cmp);
    vec2 i1 = i0 + o1;
    vec2 i2 = i0 + vec2(1.0, 1.0);
    vec2 v0 = vec2(i0.x - i0.y * 0.5, i0.y);
    vec2 v1 = vec2(v0.x + o1.x - o1.y * 0.5, v0.y + o1.y);
    vec2 v2 = vec2(v0.x + 0.5, v0.y + 1.0);
    vec2 x0 = x - v0;
    vec2 x1 = x - v1;
    vec2 x2 = x - v2;
    vec3 iu;
    vec3 iv;
    if (any(greaterThan(period, vec2(0.0)))) {
      vec3 xw = vec3(v0.x, v1.x, v2.x);
      vec3 yw = vec3(v0.y, v1.y, v2.y);
      if (period.x > 0.0) xw = mod(vec3(v0.x, v1.x, v2.x), period.x);
      if (period.y > 0.0) yw = mod(vec3(v0.y, v1.y, v2.y), period.y);
      iu = floor(xw + 0.5 * yw + 0.5);
      iv = floor(yw + 0.5);
    } else {
      iu = vec3(i0.x, i1.x, i2.x);
      iv = vec3(i0.y, i1.y, i2.y);
    }
    vec3 pHash = mod(iu, 289.0);
    pHash = mod((pHash * 51.0 + 2.0) * pHash + iv, 289.0);
    pHash = mod((pHash * 34.0 + 10.0) * pHash, 289.0);
    vec3 psi = pHash * 0.07482 + alpha;
    vec3 gx = cos(psi);
    vec3 gy = sin(psi);
    vec2 g0 = vec2(gx.x, gy.x);
    vec2 g1 = vec2(gx.y, gy.y);
    vec2 g2 = vec2(gx.z, gy.z);
    vec3 w = 0.8 - vec3(dot(x0, x0), dot(x1, x1), dot(x2, x2));
    w = max(w, 0.0);
    vec3 w2 = w * w;
    vec3 w4 = w2 * w2;
    vec3 gdotx = vec3(dot(g0, x0), dot(g1, x1), dot(g2, x2));
    float n = dot(w4, gdotx);
    vec3 w3 = w2 * w;
    vec3 dw = -8.0 * w3 * gdotx;
    vec2 dn0 = w4.x * g0 + dw.x * x0;
    vec2 dn1 = w4.y * g1 + dw.y * x1;
    vec2 dn2 = w4.z * g2 + dw.z * x2;
    gradient = 10.9 * (dn0 + dn1 + dn2);
    return 10.9 * n;
  }

  vec3 noiseBandColor(vec2 p) {
    vec2 uv = p / COURT;
    vec2 st = rot(vec2(uv.x * (COURT.x / COURT.y), 1.0 - uv.y), -PI / 4.0);
    vec2 gradient;
    float n = psrdnoise(vec2(1.5) * st, vec2(0.0), 1.2 * u_time + u_mouse.y * PI, gradient);
    float lines = cos((st.x + n * 0.12 + u_mouse.x + 0.2) * PI);
    return mix(vec3(0.071), vec3(0.561, 0.380, 0.682), bounceOut(lines * 0.5 + 0.5));
  }

  float textAlphaAt(float lt) {
    if (lt > 1.45) return 0.0;
    return smoothstep(0.0, 0.10, lt) * (1.0 - smoothstep(1.15, 1.45, lt));
  }

  float textScaleAt(float lt) {
    float s = mix(0.35, 1.15, bounceOut(clamp(lt / 0.55, 0.0, 1.0)));
    return s * mix(1.0, 0.82, smoothstep(1.15, 1.45, lt));
  }

  vec4 zoneWord(vec2 uv) {
    return mix(texture2D(u_slowTex, uv), texture2D(u_fastTex, uv), u_zoneBoost);
  }

  void main() {
    vec2 uv0 = gl_FragCoord.xy / u_res;
    float t = u_time;

    // Barrel distortion (preset intensity), then court coordinates (y from top).
    vec2 c = uv0 - 0.5;
    vec2 duv = uv0 + c * dot(c, c) * 0.55 * u_intensity;
    vec2 p = vec2(duv.x * COURT.x, (1.0 - duv.y) * COURT.y);

    // Stepped pixelate: quantize every layer's coordinates, as in the demo scene.
    float pxAmt = u_pixelAmt;
    if (pxAmt > 0.001) {
      float block = max(2.0, mix(2.0, 30.0 * u_intensity, pxAmt));
      p = (floor(p / block) + 0.5) * block;
    }

    vec2 suv = vec2(p.x / COURT.x, 1.0 - p.y / COURT.y);
    float du = (1.5 + 5.0 * u_intensity) / COURT.x;
    vec3 col;
    col.r = texture2D(u_tex, suv + vec2(du, 0.0)).r;
    col.g = texture2D(u_tex, suv).g;
    col.b = texture2D(u_tex, suv - vec2(du, 0.0)).b;

    // Dot-grid background at 30%, only where the sampled pixel is court background.
    vec3 bgColor = vec3(0.043, 0.071, 0.125);
    float bgMask = 1.0 - smoothstep(0.015, 0.045, length(col - bgColor));
    if (bgMask > 0.001) {
      vec2 cell = floor(p / 54.0);
      vec2 cc = (cell + 0.5) * 54.0;
      float h = hash(cell);
      float tw = 0.5 + 0.5 * sin(t * 2.0 + h * 6.2831);
      float d = 1.0 - smoothstep(2.0, 5.0, length(p - cc));
      vec3 dotCol = mix(vec3(0.15, 0.70, 0.90), vec3(0.55, 0.35, 0.95), fract(h * 7.0));
      col = mix(col, dotCol, d * tw * bgMask * 0.30);
    }

    // Speed-zone word: FAST ZONE (boost, sky blue) or SLOW ZONE (slow, green),
    // two lines stretched to fill the whole zone cell, with a glow derived from
    // offset silhouette samples. A brightness wave flows along the direction
    // fixed at zone spawn (u_arrowSign). Word layer alpha 0.80, glow 0.35.
    if (u_zoneRect.z > 0.0) {
      vec2 zmin = u_zoneRect.xy;
      vec2 zsize = u_zoneRect.zw;
      vec2 rel = p - zmin;
      if (rel.x >= 0.0 && rel.x <= zsize.x && rel.y >= 0.0 && rel.y <= zsize.y) {
        float boost = u_zoneBoost;
        vec2 cellUV = rel / zsize;
        vec2 flowUV = u_arrowSign < 0.0 ? vec2(1.0 - cellUV.x, cellUV.y) : cellUV;
        float marchSpeed = boost > 0.5 ? 3.0 : 1.5;
        float flow = 0.55 + 0.45 * sin((flowUV.x * 6.0 - t * marchSpeed) * 1.4);
        vec2 wordUV = vec2(cellUV.x, 1.0 - cellUV.y); // court y is top-origin; texture was flipY-uploaded
        vec3 zoneColor = boost > 0.5 ? vec3(0.23, 0.51, 0.96) : vec3(0.13, 0.77, 0.37);
        float glowA = 0.0;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.7853981;
          vec2 off = vec2(cos(a) * 0.018, sin(a) * 0.032);
          glowA = max(glowA, zoneWord(wordUV + off).a);
        }
        glowA = smoothstep(0.03, 0.40, glowA);
        vec3 glowColor = mix(zoneColor, vec3(1.0), 0.65) * (0.85 + 0.30 * flow);
        col = mix(col, glowColor, glowA * 0.35);
        vec4 tx = zoneWord(wordUV);
        vec3 wordColor = mix(zoneColor, vec3(1.0), 0.45) * (0.75 + 0.45 * flow);
        // No outline: the whole glyph silhouette takes the word colour.
        col = mix(col, wordColor, smoothstep(0.03, 0.40, tx.a) * 0.80);
      }
    }

    // "Start!" overlay at match start: noise-band fill brightened by a white
    // layer (halo + fill lightened toward white), near-black stroke outline.
    float tAlpha = textAlphaAt(u_startElapsed);
    if (tAlpha > 0.001) {
      vec2 center = vec2(COURT.x * 0.5, COURT.y * 0.44);
      vec2 quad = vec2(1060.0, 265.0) * textScaleAt(u_startElapsed);
      vec2 local = rot(p - center, 0.07);
      vec2 tuv = vec2(local.x, -local.y) / quad + 0.5;
      if (tuv.x > 0.0 && tuv.x < 1.0 && tuv.y > 0.0 && tuv.y < 1.0) {
        vec2 localS = rot(p - center - vec2(10.0, 12.0), 0.07);
        vec2 tuvShadow = vec2(localS.x, -localS.y) / quad + 0.5;
        float shadow = 0.0;
        if (tuvShadow.x > 0.0 && tuvShadow.x < 1.0 && tuvShadow.y > 0.0 && tuvShadow.y < 1.0) {
          shadow = smoothstep(0.03, 0.40, texture2D(u_textTex, tuvShadow).a);
        }
        col = mix(col, vec3(0.0), shadow * tAlpha * 0.35);
        // Tight white halo only: with mipmaps, the expanded glow silhouette
        // used to bleed together into a rectangular plate behind the word.
        float glow = smoothstep(0.03, 0.40, texture2D(u_textTex, (tuv - 0.5) * 0.96 + 0.5).a);
        col = mix(col, vec3(1.0), glow * tAlpha * 0.30);
        vec4 tx = texture2D(u_textTex, tuv);
        float fill = step(0.35, dot(tx.rgb, vec3(0.3333333)));
        vec3 fillCol = mix(noiseBandColor(p), vec3(1.0), 0.28);
        vec3 textCol = mix(vec3(0.03, 0.02, 0.08), fillCol, fill);
        col = mix(col, textCol, smoothstep(0.03, 0.40, tx.a) * tAlpha);
      }
    }

    // Posterize while pixelating.
    if (pxAmt > 0.001) {
      vec3 poster = floor(col * 7.0 + 0.5) / 7.0;
      col = mix(col, poster, pxAmt * 0.7);
    }

    // CRT: gentle scanlines and flicker, plus a slight exposure lift and a much
    // weaker vignette (the demo values crushed the edges to ~28% brightness,
    // which hid paddles and labels near the sidelines).
    col *= 1.08;
    float scan = 0.90 + 0.10 * sin(gl_FragCoord.y * 3.14159);
    float flicker = 0.985 + 0.015 * sin(t * 47.0);
    col *= scan * flicker;
    float vig = 1.0 - smoothstep(0.55, 1.45, length(c * vec2(1.4, 1.0) * 2.0));
    col *= mix(1.0, vig, 0.30);

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

function stepped(x: number, steps: number): number {
  const clamped = Math.min(1, Math.max(0, x));
  return Math.floor(clamped * steps) / steps;
}

/** Stepped pixelate amount from the detected point time (0 outside the burst). */
function pixelAmountAt(elapsedS: number): number {
  if (elapsedS < 0 || elapsedS >= PIXEL_TOTAL_S) return 0;
  if (elapsedS < PIXEL_UP_S) return stepped(elapsedS / PIXEL_UP_S, 6);
  if (elapsedS < PIXEL_HOLD_END_S) return 1;
  return 1 - stepped((elapsedS - PIXEL_HOLD_END_S) / (PIXEL_TOTAL_S - PIXEL_HOLD_END_S), 6);
}

export function createPostFx(output: HTMLCanvasElement, source: HTMLCanvasElement): PostFx | null {
  const gl = output.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
  });
  if (!gl) return null;

  const compile = (type: number, src: string): WebGLShader | null => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('postfx shader:', gl.getShaderInfoLog(shader));
      return null;
    }
    return shader;
  };

  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error('postfx link:', gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  for (const name of [
    'u_tex', 'u_textTex', 'u_fastTex', 'u_slowTex', 'u_res', 'u_time', 'u_intensity', 'u_pixelAmt',
    'u_startElapsed', 'u_zoneRect', 'u_zoneBoost', 'u_arrowSign', 'u_mouse',
  ]) {
    uniforms[name] = gl.getUniformLocation(program, name);
  }

  // Court texture (unit 0), re-uploaded from the Canvas 2D court every frame.
  const courtTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, courtTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.uniform1i(uniforms.u_tex, 0);

  // "START!" mask texture (unit 1) in the display font: thick black stroke,
  // then white fill. Redrawn once the web font arrives (monospace until then).
  const textTex = gl.createTexture();
  const drawTextTexture = (tex: WebGLTexture): void => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const x = c.getContext('2d');
    if (!x) return;
    x.font = '136px "Press Start 2P", monospace';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.lineJoin = 'round';
    x.strokeStyle = '#000';
    x.lineWidth = 26;
    x.strokeText('START!', 512, 140);
    x.fillStyle = '#fff';
    x.fillText('START!', 512, 140);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // No mipmaps for the text texture: at small bounce-in scales they bleed
    // glyph alpha into a rectangular halo/plate around the word.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.activeTexture(gl.TEXTURE0);
  };
  if (textTex) {
    drawTextTexture(textTex);
    if (document.fonts) {
      void document.fonts.load('136px "Press Start 2P"')
        .then(() => drawTextTexture(textTex))
        .catch(() => undefined);
    }
  }
  gl.uniform1i(uniforms.u_textTex, 1);

  // Zone word textures (units 2/3): FAST ZONE and SLOW ZONE in two lines, each
  // line stretched to fill its band of the canvas (the shader then stretches
  // the texture over the whole zone cell), white fill only, no black outline.
  const drawWordTexture = (tex: WebGLTexture, unit: number, lines: string[]): void => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const x = c.getContext('2d');
    if (!x) return;
    const fontSize = 220;
    x.font = `${fontSize}px "Press Start 2P", monospace`;
    x.textAlign = 'left';
    x.textBaseline = 'alphabetic';
    x.fillStyle = '#fff';
    lines.forEach((line, i) => {
      const top = 11 + i * 256;
      const bandH = 234;
      const m = x.measureText(line);
      const left = m.actualBoundingBoxLeft ?? 0;
      const right = m.actualBoundingBoxRight ?? m.width;
      const ascent = m.actualBoundingBoxAscent ?? fontSize * 0.75;
      const descent = m.actualBoundingBoxDescent ?? fontSize * 0.25;
      const sx = 1000 / Math.max(1, left + right);
      const sy = bandH / Math.max(1, ascent + descent);
      x.setTransform(sx, 0, 0, sy, 12 + left * sx, top + ascent * sy);
      x.fillText(line, 0, 0);
    });
    gl.activeTexture(unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.activeTexture(gl.TEXTURE0);
  };
  const fastTex = gl.createTexture();
  const slowTex = gl.createTexture();
  if (fastTex && slowTex) {
    drawWordTexture(fastTex, gl.TEXTURE2, ['FAST', 'ZONE']);
    drawWordTexture(slowTex, gl.TEXTURE3, ['SLOW', 'ZONE']);
    if (document.fonts) {
      void document.fonts.load('220px "Press Start 2P"')
        .then(() => {
          drawWordTexture(fastTex, gl.TEXTURE2, ['FAST', 'ZONE']);
          drawWordTexture(slowTex, gl.TEXTURE3, ['SLOW', 'ZONE']);
        })
        .catch(() => undefined);
    }
  }
  gl.uniform1i(uniforms.u_fastTex, 2);
  gl.uniform1i(uniforms.u_slowTex, 3);
  gl.uniform1f(uniforms.u_intensity, FX_INTENSITY);

  // Pointer position over the court (bottom-origin), for the noise-band warp.
  const mouse: [number, number] = [0.5, 0.5];
  source.addEventListener('pointermove', (event) => {
    const rect = source.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      mouse[0] = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      mouse[1] = Math.min(1, Math.max(0, 1 - (event.clientY - rect.top) / rect.height));
    }
  });

  // Point/serve tracking from the snapshot stream handed to frame().
  let prevTotal: number | null = null;
  let pointAtMs = Number.NEGATIVE_INFINITY;
  let startAtMs = Number.NEGATIVE_INFINITY;

  return {
    resize(width, height) {
      if (output.width !== width || output.height !== height) {
        output.width = width;
        output.height = height;
      }
      gl.viewport(0, 0, width, height);
    },

    resetTracking() {
      prevTotal = null;
      pointAtMs = Number.NEGATIVE_INFINITY;
      startAtMs = Number.NEGATIVE_INFINITY;
    },

    frame(state, nowMs) {
      const total = state.points.left + state.points.right + state.sets.left + state.sets.right;
      if (prevTotal !== null && total > prevTotal) pointAtMs = nowMs;
      if (state.phase === 'playing' && total === 0 && !Number.isFinite(startAtMs)) startAtMs = nowMs;
      prevTotal = total;

      // Upload the just-drawn Canvas 2D court.
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, courtTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

      gl.uniform2f(uniforms.u_res, output.width, output.height);
      gl.uniform1f(uniforms.u_time, nowMs / 1000);
      gl.uniform1f(uniforms.u_pixelAmt, pixelAmountAt((nowMs - pointAtMs) / 1000));
      gl.uniform1f(uniforms.u_startElapsed, (nowMs - startAtMs) / 1000);
      gl.uniform2f(uniforms.u_mouse, mouse[0], mouse[1]);

      if (state.zone) {
        const bounds = zoneBounds(state);
        const cellW = (bounds.right - bounds.left) / ZONE_COLS;
        const cellH = COURT_HEIGHT / ZONE_ROWS;
        const boost = state.zone.kind === 'boost';
        const bdir = state.ball.vx > 0 ? 1 : state.ball.vx < 0 ? -1 : state.serveDir;
        // Fixed at zone spawn in the shared simulation; the fallback only covers
        // zones without a captured direction.
        const arrowSign = state.zone.arrowDir ?? (boost ? bdir : -bdir);
        gl.uniform4f(
          uniforms.u_zoneRect,
          bounds.left + state.zone.col * cellW,
          state.zone.row * cellH,
          cellW,
          cellH,
        );
        gl.uniform1f(uniforms.u_zoneBoost, boost ? 1 : 0);
        gl.uniform1f(uniforms.u_arrowSign, arrowSign);
      } else {
        gl.uniform4f(uniforms.u_zoneRect, 0, 0, 0, 0);
      }

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
