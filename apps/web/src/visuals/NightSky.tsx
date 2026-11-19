import { useEffect, useRef } from 'react';
import { swellLevel } from '../lib/haunt';
import { useReducedMotion } from '../lib/motion';

/**
 * The Halloween night behind every page: a violet sky, twinkling stars, a
 * full moon behind drifting clouds, and ground fog, drawn by one small WebGL
 * fragment shader at reduced resolution.
 *
 * Rules it keeps:
 * - Decorative only: aria-hidden, behind content, never takes input.
 * - `mode="still"` (screens with a tap pad) and reduced motion draw a single
 *   frame and stop, so nothing moves while the reader is tapping.
 * - Paused on hidden tabs, capped at 30 frames per second, device pixel ratio
 *   capped, and falls back to a CSS gradient when WebGL is missing.
 * - The moon only appears on the landing page and fades as the page scrolls,
 *   so it never sits behind body text.
 */

export type SkyMode = 'moon' | 'night' | 'still';

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform float uSwell;
uniform float uMoon;     // 0..1 visibility of the moon
uniform float uScroll;   // page scroll in viewport heights
uniform float uDim;      // 1 on landing, lower inside the app

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = r * p * 2.03 + 11.7;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float aspect = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * aspect, uv.y);
  float t = uTime;

  // Sky: plum horizon rising into violet-black.
  vec3 horizon = vec3(0.17, 0.07, 0.19);
  vec3 middle = vec3(0.075, 0.04, 0.12);
  vec3 zenith = vec3(0.025, 0.018, 0.05);
  vec3 col = mix(horizon, middle, smoothstep(0.0, 0.5, uv.y));
  col = mix(col, zenith, smoothstep(0.5, 1.0, uv.y));

  // Stars: one per lucky cell, twinkling slowly, fading toward the horizon.
  vec2 g = p * vec2(70.0, 70.0);
  vec2 id = floor(g);
  float h = hash(id);
  if (h > 0.985) {
    vec2 c = fract(g) - 0.5 + (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.6;
    float s = smoothstep(0.09, 0.0, length(c));
    float tw = 0.55 + 0.45 * sin(t * (0.6 + h * 1.4) + h * 60.0);
    col += vec3(1.0, 0.95, 0.85) * s * tw * smoothstep(0.25, 0.85, uv.y) * 0.9;
  }

  // Moon: upper right, rises out of view as the page scrolls.
  // On tall phone screens the moon rises low behind the house, beside the buttons, so it never sits behind text.
  float narrow = step(aspect, 1.0);
  vec2 m = mix(vec2(aspect * 0.74, 0.74), vec2(aspect * 0.82, 0.3), narrow);
  m.y += uScroll * 0.55;
  float d = length(p - m);
  float R = mix(0.1, 0.055, narrow);
  vec2 mp = (p - m) / R;
  float craters = fbm((p - m) * 14.0 + 3.0);
  float maria = smoothstep(0.48, 0.72, fbm(mp * 1.6 + 1.7));
  float pits = smoothstep(0.62, 0.8, fbm(mp * 5.0 + 9.1));
  float limb = sqrt(max(0.0, 1.0 - dot(mp, mp)));
  vec3 moonCol = vec3(0.99, 0.95, 0.86) * (0.9 + 0.1 * craters);
  moonCol *= 1.0 - 0.2 * maria - 0.08 * pits;
  moonCol *= 0.72 + 0.28 * limb;
  float disc = smoothstep(R, R - 0.004, d) * uMoon;
  col += vec3(1.0, 0.72, 0.42) * 0.22 * exp(-d * 5.0) * uMoon;
  col += vec3(1.0, 0.86, 0.66) * 0.18 * exp(-d * 14.0) * uMoon;
  col = mix(col, moonCol, disc);

  // Clouds: a slow band that drifts across the moon and catches its light.
  float cl = fbm(vec2(p.x * 1.4 + t * 0.012, p.y * 3.4 - t * 0.002));
  float cloud = smoothstep(0.52, 0.82, cl) * smoothstep(0.38, 0.72, uv.y) * (1.0 - smoothstep(0.92, 1.0, uv.y));
  vec3 cloudCol = mix(vec3(0.10, 0.06, 0.15), vec3(0.62, 0.52, 0.52), exp(-d * 3.2) * uMoon);
  col = mix(col, cloudCol, cloud * 0.82);

  // Ground fog: domain-warped noise hugging the bottom of the screen.
  vec2 q = vec2(fbm(p * 1.7 + vec2(t * 0.035, 0.0)), fbm(p * 1.7 + vec2(5.2, 1.3) - vec2(t * 0.025, 0.0)));
  float fog = fbm(p * vec2(1.6, 3.0) + q * 1.8 + vec2(t * 0.02, 0.0));
  float fogMask = smoothstep(0.62, 0.0, uv.y);
  col += vec3(0.48, 0.66, 0.58) * smoothstep(0.35, 0.9, fog) * fogMask * 0.34;

  // A knock at the door: one soft pumpkin glow from below.
  col += vec3(1.0, 0.42, 0.08) * uSwell * 0.16 * smoothstep(0.75, 0.0, uv.y);

  // Vignette and overall dimming inside the app.
  float vig = 1.0 - smoothstep(0.35, 1.05, length((uv - 0.5) * vec2(1.15, 1.0)));
  col *= mix(0.55, 1.0, vig) * uDim;
  gl_FragColor = vec4(col, 1.0);
}
`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (sh === null) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    if (import.meta.env.DEV) console.warn('NightSky shader failed', gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export default function NightSky({ mode = 'night' }: { mode?: SkyMode }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null) return;
    let gl: WebGLRenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, powerPreference: 'low-power' });
    } catch {
      gl = null;
    }
    if (gl === null) {
      canvas.dataset.fallback = 'true';
      return;
    }
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram();
    if (vs === null || fs === null || prog === null) {
      canvas.dataset.fallback = 'true';
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      canvas.dataset.fallback = 'true';
      return;
    }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const u = {
      res: gl.getUniformLocation(prog, 'uRes'),
      time: gl.getUniformLocation(prog, 'uTime'),
      swell: gl.getUniformLocation(prog, 'uSwell'),
      moon: gl.getUniformLocation(prog, 'uMoon'),
      scroll: gl.getUniformLocation(prog, 'uScroll'),
      dim: gl.getUniformLocation(prog, 'uDim'),
    };
    canvas.dataset.fallback = 'false';

    const animate = mode !== 'still' && !reduced;
    const scale = 0.5;
    let raf = 0;
    let lastDraw = 0;
    // A fixed start time keeps the still frame identical between visits.
    const t0 = performance.now() - 40_000;

    const draw = (now: number): void => {
      if (gl === null) return;
      const w = Math.max(1, Math.round(canvas.clientWidth * Math.min(1.5, window.devicePixelRatio || 1) * scale));
      const h = Math.max(1, Math.round(canvas.clientHeight * Math.min(1.5, window.devicePixelRatio || 1) * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      const vh = Math.max(1, window.innerHeight);
      gl.uniform2f(u.res, w, h);
      gl.uniform1f(u.time, animate ? (now - t0) / 1000 : 40);
      gl.uniform1f(u.swell, animate ? swellLevel(now) : 0);
      gl.uniform1f(u.moon, mode === 'moon' ? Math.max(0, 1 - window.scrollY / (vh * 1.1)) : 0);
      gl.uniform1f(u.scroll, mode === 'moon' ? window.scrollY / vh : 0);
      gl.uniform1f(u.dim, mode === 'moon' ? 1 : 0.8);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame);
      if (now - lastDraw < 33) return;
      lastDraw = now;
      draw(now);
    };
    const start = (): void => {
      if (!animate || document.hidden || raf !== 0) return;
      raf = requestAnimationFrame(frame);
    };
    const stop = (): void => {
      if (raf !== 0) cancelAnimationFrame(raf);
      raf = 0;
    };
    const redraw = (): void => {
      if (!animate) draw(performance.now());
    };
    const onVisibility = (): void => (document.hidden ? stop() : start());

    draw(performance.now());
    start();
    window.addEventListener('resize', redraw);
    window.addEventListener('scroll', redraw, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      window.removeEventListener('resize', redraw);
      window.removeEventListener('scroll', redraw);
      document.removeEventListener('visibilitychange', onVisibility);
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, [mode, reduced]);

  // A lost context cannot be reused, so a new mode gets a fresh canvas.
  return <canvas key={`${mode}-${String(reduced)}`} ref={ref} className={`night-sky night-sky-${mode}`} aria-hidden="true" data-mode={mode} />;
}
