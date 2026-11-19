import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  LatheGeometry,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  PCFShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  Quaternion,
  SRGBColorSpace,
  Scene,
  Shape,
  SphereGeometry,
  SpotLight,
  Sprite,
  SpriteMaterial,
  Texture,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { layout, type Glyph } from '../SpiritBoard';
import {
  BOARD_D,
  BOARD_W,
  clamp,
  expDamp,
  fitFov,
  flicker,
  mulberry32,
  noise1,
  resolveTarget,
  smoothDamp,
  boardToWorld,
  yawForVelocity,
} from './math';
import {
  GLOW_SPAN,
  boardFontFamily,
  drawBoardColor,
  drawBoardSurface,
  drawCloth,
  drawContactShadow,
  drawFlame,
  drawGlyphGlow,
  drawSoftDot,
  glowCanvas,
} from './textures';

export interface SeanceInput {
  current: string | null;
  keyDown: boolean;
}

export interface SeanceOptions {
  /** Read every frame, so the lens keys on the scheduler's own clock. */
  input: () => SeanceInput;
  /** Still mode: snap, no drift, no flicker, render on demand only. */
  still: () => boolean;
  onLost: () => void;
}

interface Disposable {
  dispose(): void;
}

const BOARD_BEVEL = 0.028;
const BOARD_DEPTH = 0.11;
/** World height of the board's top face. */
const BOARD_TOP = BOARD_DEPTH + BOARD_BEVEL * 2;
const HOVER = 0.05;
const DUST = 300;
const BASE_FOV = 29;
const BASE_ASPECT = 4 / 3;
const LOOK = new Vector3(0, 0.35, 0.05);
const CAM_DIST = 12.4;
const CAM_ELEV = (54 * Math.PI) / 180;
const DEG = Math.PI / 180;

interface CandleRig {
  flame: Sprite;
  halo: Sprite;
  wax: MeshPhysicalMaterial;
  light: PointLight | SpotLight;
  base: number;
  seed: number;
  tip: Vector3;
  flameH: number;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export class SeanceScene {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(BASE_FOV, BASE_ASPECT, 0.1, 80);
  private readonly trash: Disposable[] = [];
  private readonly glyphs: Map<string, Glyph> = layout();
  private readonly opts: SeanceOptions;
  private envTarget: WebGLRenderTarget | null = null;

  private boardTop!: MeshPhysicalMaterial;
  private planchette = new Group();
  private lensMat!: MeshPhysicalMaterial;
  private spectral!: PointLight;
  private contact!: Mesh;
  private contactMat!: MeshBasicMaterial;
  private glow!: Mesh;
  private glowMat!: MeshBasicMaterial;
  private glowTex!: CanvasTexture;
  private readonly glowCanvas = glowCanvas();
  private candles: CandleRig[] = [];
  private dust!: Points;
  private dustVel = new Float32Array(DUST * 3);
  private family = 'Georgia, serif';

  // Animated state.
  private px = { value: 0, velocity: 0 };
  private pz = { value: 0, velocity: 0 };
  private yaw = { value: 0, velocity: 0 };
  private pitch = 0;
  private roll = 0;
  private targetX = 0;
  private targetZ = 0;
  private label: string | null | undefined = undefined;
  private glowKey: string | null = null;
  private glowLevel = 0;
  private keyLevel = 0;
  private pointer = new Vector2();
  private pointerAim = new Vector2();
  private readonly finePointer: boolean;

  private raf = 0;
  private running = false;
  private last = 0;
  private time = 0;
  private disposed = false;
  private ready = false;
  private pendingStill = false;
  private width = 1;
  private height = 1;

  constructor(container: HTMLElement, opts: SeanceOptions) {
    this.opts = opts;
    // A fresh canvas per instance: a canvas whose context was force-lost
    // (StrictMode remount) can never give us a working context again.
    this.canvas = document.createElement('canvas');
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      // Transparent, so the page's night sky shows around the table.
      alpha: true,
      premultipliedAlpha: true,
      stencil: false,
      powerPreference: 'high-performance',
    });
    container.appendChild(this.canvas);
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    r.outputColorSpace = SRGBColorSpace;
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;
    r.setClearColor(0x000000, 0);
    r.shadowMap.enabled = true;
    // three r18x folded PCFSoftShadowMap into PCFShadowMap (soft via shadow.radius).
    r.shadowMap.type = PCFShadowMap;

    this.finePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
    if (this.finePointer) window.addEventListener('pointermove', this.onPointer, { passive: true });

    try {
      this.scene.background = null;
      this.scene.fog = new FogExp2('#0b0714', 0.052);
      this.buildEnvironment();
      this.buildLights();
      this.buildCloth();
      this.buildBoard();
      this.buildPlanchette();
      this.buildCandles();
      this.buildDust();
      this.placeCamera(0, 0, 0);
    } catch (err) {
      this.dispose();
      throw err;
    }
    const park = resolveTarget(null, this.glyphs).point;
    const w = boardToWorld(park);
    this.px.value = w.x;
    this.pz.value = w.z;
  }

  /** Draw the board once the board font is in, then become renderable. */
  async load(): Promise<void> {
    this.family = await boardFontFamily();
    if (this.disposed) return;
    const color = new CanvasTexture(drawBoardColor(this.glyphs, this.family));
    color.colorSpace = SRGBColorSpace;
    color.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const surface = new CanvasTexture(drawBoardSurface(this.glyphs, this.family));
    surface.colorSpace = NoColorSpace;
    surface.anisotropy = color.anisotropy;
    this.trash.push(color, surface);
    this.boardTop.map = color;
    this.boardTop.roughnessMap = surface;
    this.boardTop.bumpMap = surface;
    this.boardTop.color.set('#ffffff');
    this.boardTop.needsUpdate = true;
    // Upload everything now so the first visible frame does not hitch.
    this.renderer.compile(this.scene, this.camera);
    this.ready = true;
    if (this.pendingStill || this.opts.still()) this.renderStill();
  }

  resize(width: number, height: number): void {
    if (this.disposed || width < 2 || height < 2) return;
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.fov = fitFov(BASE_FOV, BASE_ASPECT, aspect);
    this.camera.updateProjectionMatrix();
    if (this.opts.still()) this.renderStill();
  }

  /** Run or pause the animated loop. */
  setRunning(on: boolean): void {
    if (this.disposed || on === this.running) return;
    this.running = on;
    if (on) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    } else {
      cancelAnimationFrame(this.raf);
    }
  }

  /** One still frame (reduced motion): planchette snapped, nothing drifting. */
  renderStill(): void {
    if (this.disposed) return;
    if (!this.ready) {
      this.pendingStill = true;
      return;
    }
    this.update(0, true);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('pointermove', this.onPointer);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.scene.traverse((o) => {
      const m = o as Partial<Mesh>;
      if (m.geometry instanceof BufferGeometry) m.geometry.dispose();
      const mat = m.material;
      const mats: Material[] = Array.isArray(mat) ? mat : mat instanceof Material ? [mat] : [];
      for (const each of mats) {
        for (const value of Object.values(each)) if (value instanceof Texture) value.dispose();
        each.dispose();
      }
      if (o instanceof PointLight || o instanceof SpotLight) o.shadow.map?.dispose();
    });
    for (const t of this.trash) t.dispose();
    this.envTarget?.dispose();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  // ---------------------------------------------------------------- build

  private tex(canvas: HTMLCanvasElement, srgb = true): CanvasTexture {
    const t = new CanvasTexture(canvas);
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    this.trash.push(t);
    return t;
  }

  private buildEnvironment(): void {
    // A tiny dark room with warm candle panels and a cold window, baked once
    // into a prefiltered map so brass and lacquer have something to reflect.
    const env = new Scene();
    const room = new Mesh(new SphereGeometry(20, 24, 12), new MeshBasicMaterial({ color: '#07040c', side: BackSide }));
    env.add(room);
    const panel = (color: Color, x: number, y: number, z: number, s: number): void => {
      const m = new Mesh(new PlaneGeometry(s, s), new MeshBasicMaterial({ color, side: DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    panel(new Color('#ff9a3c').multiplyScalar(5), -6, 3, -4, 2.2);
    panel(new Color('#ffb066').multiplyScalar(4), 6, 3.5, -5, 1.8);
    panel(new Color('#ff9a3c').multiplyScalar(3), 6, 2, 5, 1.6);
    panel(new Color('#9fb4ff').multiplyScalar(1.6), 0, 7, -12, 8);
    panel(new Color('#3a2a60').multiplyScalar(1), 0, 14, 0, 14);
    const pmrem = new PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(env, 0.035);
    pmrem.dispose();
    env.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        (o.material as Material).dispose();
      }
    });
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.55;
  }

  private buildLights(): void {
    const hemi = new HemisphereLight('#4b3a7c', '#0c0612', 0.5);
    this.scene.add(hemi);
    const moon = new DirectionalLight('#9fb4ff', 0.9);
    moon.position.set(-3, 6, -10);
    this.scene.add(moon);
  }

  private buildCloth(): void {
    const tex = this.tex(drawCloth());
    tex.anisotropy = 4;
    const mat = new MeshPhysicalMaterial({
      color: '#ffffff',
      map: tex,
      roughness: 0.92,
      sheen: 1,
      sheenColor: new Color('#6a3a9a'),
      sheenRoughness: 0.45,
    });
    const cloth = new Mesh(new PlaneGeometry(34, 34), mat);
    cloth.rotation.x = -Math.PI / 2;
    cloth.receiveShadow = true;
    this.scene.add(cloth);
  }

  private buildBoard(): void {
    // Board outline: the SVG's rect x=8 y=8 584x404 rx=34, in world units.
    const w = 5.84;
    const d = 4.04;
    const r = 0.34;
    const s = new Shape();
    s.moveTo(-w / 2 + r, -d / 2);
    s.lineTo(w / 2 - r, -d / 2);
    s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
    s.lineTo(w / 2, d / 2 - r);
    s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
    s.lineTo(-w / 2 + r, d / 2);
    s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
    s.lineTo(-w / 2, -d / 2 + r);
    s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
    const geo = new ExtrudeGeometry(s, {
      depth: BOARD_DEPTH,
      bevelEnabled: true,
      bevelThickness: BOARD_BEVEL,
      bevelSize: 0.035,
      bevelOffset: -0.035,
      bevelSegments: 4,
      curveSegments: 10,
    });
    // Caps sample the board texture linearly over the 600 x 420 viewBox.
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    for (const group of geo.groups) {
      if (group.materialIndex !== 0) continue;
      for (let i = group.start; i < group.start + group.count; i += 1) {
        uv.setXY(i, pos.getX(i) / BOARD_W + 0.5, pos.getY(i) / BOARD_D + 0.5);
      }
    }
    uv.needsUpdate = true;
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, BOARD_BEVEL, 0);
    this.boardTop = new MeshPhysicalMaterial({
      color: '#2a1a10',
      roughness: 1,
      metalness: 0,
      bumpScale: 1.2,
      clearcoat: 0.35,
      clearcoatRoughness: 0.32,
    });
    const side = new MeshPhysicalMaterial({ color: '#1e120a', roughness: 0.55, clearcoat: 0.4, clearcoatRoughness: 0.3 });
    const board = new Mesh(geo, [this.boardTop, side]);
    board.castShadow = true;
    board.receiveShadow = true;
    this.scene.add(board);

    // Spectral glow overlay: one small canvas, redrawn only when the glyph changes.
    this.glowTex = this.tex(this.glowCanvas);
    this.glowMat = new MeshBasicMaterial({
      map: this.glowTex,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      opacity: 0,
      toneMapped: false,
      fog: false,
    });
    const span = GLOW_SPAN / 100;
    this.glow = new Mesh(new PlaneGeometry(span, span), this.glowMat);
    this.glow.rotation.order = 'YXZ';
    this.glow.rotation.x = -Math.PI / 2;
    this.glow.position.y = BOARD_TOP + 0.003;
    this.glow.renderOrder = 2;
    this.glow.visible = false;
    this.scene.add(this.glow);

    // Soft contact shadow under the planchette.
    this.contactMat = new MeshBasicMaterial({
      map: this.tex(drawContactShadow(), false),
      transparent: true,
      depthWrite: false,
      color: '#000000',
      opacity: 0.8,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.contact = new Mesh(new PlaneGeometry(1.45, 1.6), this.contactMat);
    this.contact.rotation.order = 'YXZ';
    this.contact.rotation.x = -Math.PI / 2;
    this.contact.position.y = BOARD_TOP + 0.002;
    this.contact.renderOrder = 1;
    this.scene.add(this.contact);
  }

  private buildPlanchette(): void {
    // Same teardrop as SpiritBoard.tsx's planchette path, 1 unit = 0.01.
    const k = 0.01;
    const p = (x: number, y: number): [number, number] => [x * k, -(y + 6) * k];
    const s = new Shape();
    s.moveTo(...p(0, -64));
    s.bezierCurveTo(...p(34, -60), ...p(58, -18), ...p(54, 18));
    s.bezierCurveTo(...p(50, 46), ...p(26, 58), ...p(0, 58));
    s.bezierCurveTo(...p(-26, 58), ...p(-50, 46), ...p(-54, 18));
    s.bezierCurveTo(...p(-58, -18), ...p(-34, -60), ...p(0, -64));
    const hole = new Shape();
    hole.absarc(0, 0, 0.215, 0, Math.PI * 2, true);
    s.holes.push(hole);
    const bevel = 0.022;
    const depth = 0.045;
    const geo = new ExtrudeGeometry(s, {
      depth,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: 0.024,
      bevelOffset: -0.024,
      bevelSegments: 5,
      curveSegments: 40,
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, bevel, 0);
    const top = depth + bevel * 2;
    const lacquer = new MeshPhysicalMaterial({
      color: '#1c0f08',
      roughness: 0.42,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      sheen: 0.3,
      sheenColor: new Color('#5a2c14'),
    });
    const brass = new MeshStandardMaterial({ color: '#d0a253', metalness: 1, roughness: 0.3 });
    const body = new Mesh(geo, [lacquer, brass]);
    body.castShadow = true;
    this.planchette.add(body);

    const rim = new Mesh(new TorusGeometry(0.222, 0.024, 14, 72), brass);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = top - 0.006;
    rim.castShadow = true;
    this.planchette.add(rim);

    this.lensMat = new MeshPhysicalMaterial({
      color: '#d8fff0',
      roughness: 0.03,
      metalness: 0,
      transparent: true,
      opacity: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      ior: 1.5,
      specularIntensity: 1,
      emissive: new Color('#5dffae'),
      emissiveIntensity: 0.2,
      depthWrite: false,
    });
    const lens = new Mesh(new CircleGeometry(0.215, 48), this.lensMat);
    lens.rotation.x = -Math.PI / 2;
    lens.position.y = top * 0.7;
    lens.renderOrder = 3;
    this.planchette.add(lens);

    // Three brass feet below, three studs on top, one instanced draw.
    const feet = new InstancedMesh(new SphereGeometry(1, 16, 10), brass, 6);
    const spots: [number, number][] = [
      [-34, 38],
      [34, 38],
      [0, -48],
    ];
    const m = new Matrix4();
    const q = new Quaternion();
    spots.forEach(([x, y], i) => {
      m.compose(new Vector3(x * k, 0, y * k), q, new Vector3(0.034, 0.04, 0.034));
      feet.setMatrixAt(i, m);
      m.compose(new Vector3(x * k, top, y * k), q, new Vector3(0.026, 0.012, 0.026));
      feet.setMatrixAt(i + 3, m);
    });
    feet.castShadow = true;
    this.planchette.add(feet);

    this.spectral = new PointLight('#9dffc8', 0, 3.2, 2);
    this.spectral.position.set(0, 0.35, 0);
    this.planchette.add(this.spectral);

    this.planchette.rotation.order = 'YXZ';
    this.scene.add(this.planchette);
  }

  private candleGeometry(seed: number, height: number, radius: number): LatheGeometry {
    const pts: Vector2[] = [];
    pts.push(new Vector2(0, 0), new Vector2(radius * 1.16, 0), new Vector2(radius * 1.12, 0.01), new Vector2(radius * 1.04, 0.035));
    const rows = 44;
    for (let i = 1; i <= rows; i += 1) {
      const t = i / rows;
      pts.push(new Vector2(radius * (1 - 0.035 * t), 0.035 + t * (height - 0.085)));
    }
    pts.push(
      new Vector2(radius * 0.97, height - 0.03),
      new Vector2(radius * 0.9, height - 0.004),
      new Vector2(radius * 0.8, height - 0.012),
      new Vector2(radius * 0.5, height - 0.05),
      new Vector2(radius * 0.18, height - 0.07),
      new Vector2(0.016, height - 0.072),
      new Vector2(0.011, height - 0.07),
      new Vector2(0.01, height + 0.03),
      new Vector2(0.006, height + 0.06),
      new Vector2(0, height + 0.064),
    );
    const geo = new LatheGeometry(pts, 64);
    const rnd = mulberry32(seed);
    const drips = Array.from({ length: 9 }, () => ({
      a: rnd() * Math.PI * 2,
      w: 0.08 + rnd() * 0.16,
      len: height * (0.08 + rnd() * rnd() * 0.6),
      bulge: 0.012 + rnd() * 0.02,
    }));
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    const colors = new Float32Array(pos.count * 3);
    const wax = new Color('#efe3c8');
    const warm = new Color('#f6d9a8');
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const r = Math.hypot(x, z);
      const isWick = r < 0.02 && y > height - 0.075;
      if (!isWick && r > radius * 0.6 && y > 0.03) {
        const a = Math.atan2(z, x);
        let bump = 0;
        for (const d of drips) {
          let da = Math.abs(a - d.a);
          if (da > Math.PI) da = Math.PI * 2 - da;
          const across = Math.max(0, 1 - da / d.w);
          const end = height - d.len;
          // Rounded bead at the bottom of each run.
          const along = smoothstep(end - 0.02, end + 0.03, y) + 0.6 * Math.exp(-((y - end - 0.01) ** 2) / 0.0006);
          bump = Math.max(bump, Math.sqrt(across) * Math.min(1.3, along) * d.bulge);
        }
        const rimNoise = y > height - 0.035 ? (noise1(a * 3 + seed, seed) - 0.5) * 0.06 : 0;
        const scale = (r + bump) / r;
        pos.setXYZ(i, x * scale, y + rimNoise, z * scale);
      }
      const c = isWick ? new Color('#0d0806') : wax.clone().lerp(warm, smoothstep(height * 0.5, height, y));
      colors.set([c.r, c.g, c.b], i * 3);
      // v doubles as "how close to the flame": samples the emissive ramp.
      uv.setY(i, isWick ? 0 : smoothstep(height - 0.45, height - 0.01, y));
    }
    geo.setAttribute('color', new BufferAttribute(colors, 3));
    uv.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }

  private buildCandles(): void {
    const ramp = document.createElement('canvas');
    ramp.width = 4;
    ramp.height = 128;
    const g = ramp.getContext('2d');
    if (g !== null) {
      const grad = g.createLinearGradient(0, 128, 0, 0);
      grad.addColorStop(0, '#000000');
      grad.addColorStop(0.55, '#2a0e02');
      grad.addColorStop(1, '#ffb070');
      g.fillStyle = grad;
      g.fillRect(0, 0, 4, 128);
    }
    const rampTex = this.tex(ramp);
    const flameTex = this.tex(drawFlame());
    const haloTex = this.tex(drawSoftDot(128, 0.25));
    const specs = [
      { x: -3.05, z: -2.75, h: 1.35, r: 0.24, seed: 3, spot: true },
      { x: 3.2, z: -2.85, h: 1.6, r: 0.22, seed: 11, spot: false },
      { x: 3.4, z: 1.75, h: 0.75, r: 0.27, seed: 23, spot: false },
    ];
    for (const sp of specs) {
      const wax = new MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.48,
        clearcoat: 0.25,
        clearcoatRoughness: 0.5,
        emissive: new Color('#ff9a4a'),
        emissiveMap: rampTex,
        emissiveIntensity: 0.9,
        sheen: 0.4,
        sheenColor: new Color('#ffd9a0'),
      });
      const candle = new Mesh(this.candleGeometry(sp.seed, sp.h, sp.r), wax);
      candle.position.set(sp.x, 0, sp.z);
      candle.castShadow = !sp.spot;
      candle.receiveShadow = false;
      this.scene.add(candle);

      const tip = new Vector3(sp.x, sp.h + 0.15, sp.z);
      const flame = new Sprite(
        new SpriteMaterial({ map: flameTex, blending: AdditiveBlending, depthWrite: false, toneMapped: false, color: '#ffe2b8', fog: false }),
      );
      flame.center.set(0.5, 0.16);
      flame.position.set(sp.x, sp.h - 0.02, sp.z);
      const flameH = 0.46;
      flame.scale.set(flameH * 0.5, flameH, 1);
      flame.renderOrder = 5;
      this.scene.add(flame);
      const halo = new Sprite(
        new SpriteMaterial({ map: haloTex, blending: AdditiveBlending, depthWrite: false, color: '#ff9a3c', opacity: 0.22, fog: false }),
      );
      halo.position.copy(tip);
      halo.scale.set(2.2, 2.2, 1);
      halo.renderOrder = 4;
      this.scene.add(halo);

      let light: PointLight | SpotLight;
      let base: number;
      if (sp.spot) {
        // The shadow caster: one 1024 map, soft PCF, aimed across the board.
        const spot = new SpotLight('#ff9a3c', 70, 0, 1.15, 1, 2);
        spot.position.copy(tip);
        spot.target.position.set(0.6, 0, 0.4);
        spot.castShadow = true;
        spot.shadow.mapSize.set(1024, 1024);
        spot.shadow.camera.near = 0.3;
        spot.shadow.camera.far = 16;
        spot.shadow.bias = -0.0006;
        spot.shadow.normalBias = 0.02;
        spot.shadow.radius = 6;
        this.scene.add(spot.target);
        light = spot;
        base = 70;
      } else {
        light = new PointLight('#ff9a3c', 26, 0, 2);
        light.position.copy(tip);
        base = 26;
      }
      this.scene.add(light);
      this.candles.push({ flame, halo, wax, light, base, seed: sp.seed, tip, flameH });
    }
  }

  private buildDust(): void {
    const pos = new Float32Array(DUST * 3);
    const col = new Float32Array(DUST * 3);
    const rnd = mulberry32(42);
    const violet = new Color('#b9a6ff');
    const ecto = new Color('#a8ffd0');
    const ember = new Color('#ffc890');
    for (let i = 0; i < DUST; i += 1) {
      pos.set([(rnd() - 0.5) * 10, 0.15 + rnd() * 3.6, (rnd() - 0.5) * 7], i * 3);
      this.dustVel.set([(rnd() - 0.5) * 0.04, 0.01 + rnd() * 0.03, (rnd() - 0.5) * 0.04], i * 3);
      const pick = rnd();
      const c = (pick < 0.55 ? violet : pick < 0.85 ? ecto : ember).clone().multiplyScalar(0.5 + rnd() * 0.5);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('color', new BufferAttribute(col, 3));
    const mat = new PointsMaterial({
      size: 0.04,
      map: this.tex(drawSoftDot(32, 0.35)),
      vertexColors: true,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      blending: AdditiveBlending,
      sizeAttenuation: true,
    });
    this.dust = new Points(geo, mat);
    this.dust.renderOrder = 6;
    this.scene.add(this.dust);
  }

  // ---------------------------------------------------------------- frame

  private readonly tick = (now: number): void => {
    if (!this.running || this.disposed) return;
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.ready) {
      this.update(dt, false);
      this.renderer.render(this.scene, this.camera);
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  private setGlyph(key: string | null): void {
    if (key === this.glowKey) return;
    this.glowKey = key;
    const g = key === null ? null : (this.glyphs.get(key) ?? null);
    drawGlyphGlow(this.glowCanvas, g, this.family);
    this.glowTex.needsUpdate = true;
    if (g !== null) {
      const w = boardToWorld(g);
      this.glow.position.x = w.x;
      this.glow.position.z = w.z;
      this.glow.rotation.y = (-g.rotate * Math.PI) / 180;
      this.glowLevel = Math.min(this.glowLevel, 0.35);
    }
  }

  private update(dt: number, still: boolean): void {
    this.time += dt;
    const t = this.time;
    const input = this.opts.input();

    if (input.current !== this.label) {
      this.label = input.current;
      const { point, key } = resolveTarget(input.current, this.glyphs);
      const w = boardToWorld(point);
      this.targetX = w.x;
      this.targetZ = w.z;
      if (key !== null) this.setGlyph(key);
    }
    const active = this.label !== null && this.label !== undefined && this.glyphs.has(this.label.toUpperCase());

    // Planchette: critically damped glide, yaw into travel, a little tilt.
    if (still) {
      this.px = { value: this.targetX, velocity: 0 };
      this.pz = { value: this.targetZ, velocity: 0 };
      this.yaw = { value: 0, velocity: 0 };
      this.pitch = 0;
      this.roll = 0;
    } else {
      this.px = smoothDamp(this.px.value, this.targetX, this.px.velocity, 0.2, dt, 16);
      this.pz = smoothDamp(this.pz.value, this.targetZ, this.pz.velocity, 0.2, dt, 16);
      const aimYaw = yawForVelocity(this.px.velocity, this.pz.velocity, 0.3);
      this.yaw = smoothDamp(this.yaw.value, aimYaw, this.yaw.velocity, 0.18, dt);
      this.pitch = expDamp(this.pitch, clamp(this.pz.velocity * 0.012, -0.05, 0.05), 10, dt);
      this.roll = expDamp(this.roll, clamp(-this.px.velocity * 0.012, -0.05, 0.05), 10, dt);
    }
    const bob = still ? 0 : Math.sin(t * 1.6) * 0.006 + Math.sin(t * 2.7 + 1) * 0.003;
    this.planchette.position.set(this.px.value, BOARD_TOP + HOVER + bob, this.pz.value);
    this.planchette.rotation.set(this.pitch, this.yaw.value, this.roll);
    this.contact.position.x = this.px.value;
    this.contact.position.z = this.pz.value + 0.04;
    this.contact.rotation.y = this.yaw.value;
    this.contactMat.opacity = 0.78 - bob * 12;

    // Key and glyph glow: key down is instant, release fades in ~50 ms.
    this.keyLevel = input.keyDown ? 1 : still ? 0 : expDamp(this.keyLevel, 0, 20, dt);
    this.glowLevel = still ? (active ? 1 : 0) : expDamp(this.glowLevel, active ? 1 : 0, active ? 9 : 4, dt);
    this.glow.visible = this.glowLevel > 0.005;
    this.glowMat.opacity = this.glowLevel * (0.7 + 0.3 * this.keyLevel);
    this.lensMat.emissiveIntensity = 0.15 + 0.35 * this.glowLevel + 2.6 * this.keyLevel;
    this.lensMat.opacity = 0.2 + 0.25 * this.keyLevel;
    this.spectral.intensity = 0.25 * this.glowLevel + 5 * this.keyLevel;

    // Candles.
    for (const c of this.candles) {
      const f = still ? 0.95 : flicker(t, c.seed);
      c.light.intensity = c.base * f;
      const sway = still ? 0 : (noise1(t * 2.1, c.seed + 5) - 0.5) * 0.02;
      c.flame.position.x = c.tip.x + sway;
      c.flame.scale.set(c.flameH * (0.46 + 0.06 * f), c.flameH * (0.78 + 0.28 * f), 1);
      c.light.position.set(c.tip.x + sway * 2, c.tip.y, c.tip.z);
      (c.halo.material as SpriteMaterial).opacity = 0.2 + 0.1 * f;
      c.wax.emissiveIntensity = 0.7 + 0.35 * f;
    }

    if (!still) this.stepDust(dt, t);
    const aim = this.pointerAim;
    if (!still && this.finePointer) {
      aim.x = expDamp(aim.x, this.pointer.x, 2.5, dt);
      aim.y = expDamp(aim.y, this.pointer.y, 2.5, dt);
    }
    const breathAz = still ? 0 : Math.sin(t * 0.13) * 0.5 * DEG;
    const breathEl = still ? 0 : Math.sin(t * 0.09 + 1) * 0.35 * DEG;
    const breathD = still ? 0 : Math.sin(t * 0.11) * 0.06;
    this.placeCamera((still ? 0 : aim.x * 3 * DEG) + breathAz, (still ? 0 : -aim.y * 2 * DEG) + breathEl, breathD);
  }

  private stepDust(dt: number, t: number): void {
    const attr = this.dust.geometry.getAttribute('position') as BufferAttribute;
    const a = attr.array as Float32Array;
    for (let i = 0; i < DUST; i += 1) {
      const j = i * 3;
      const swirl = Math.sin(t * 0.3 + i) * 0.015;
      a[j] = (a[j] ?? 0) + ((this.dustVel[j] ?? 0) + swirl) * dt;
      a[j + 1] = (a[j + 1] ?? 0) + (this.dustVel[j + 1] ?? 0) * dt;
      a[j + 2] = (a[j + 2] ?? 0) + ((this.dustVel[j + 2] ?? 0) + Math.cos(t * 0.27 + i) * 0.015) * dt;
      if ((a[j + 1] ?? 0) > 3.9) a[j + 1] = 0.15;
      if ((a[j] ?? 0) > 5) a[j] = -5;
      else if ((a[j] ?? 0) < -5) a[j] = 5;
      if ((a[j + 2] ?? 0) > 3.5) a[j + 2] = -3.5;
      else if ((a[j + 2] ?? 0) < -3.5) a[j + 2] = 3.5;
    }
    attr.needsUpdate = true;
  }

  private placeCamera(az: number, el: number, dd: number): void {
    const d = CAM_DIST + dd;
    const e = CAM_ELEV + el;
    this.camera.position.set(
      LOOK.x + Math.sin(az) * Math.cos(e) * d,
      LOOK.y + Math.sin(e) * d,
      LOOK.z + Math.cos(az) * Math.cos(e) * d,
    );
    this.camera.lookAt(LOOK);
  }

  private readonly onPointer = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0) return;
    this.pointer.set(
      clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1),
      clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1),
    );
  };

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.setRunning(false);
    this.opts.onLost();
  };

  /** For tests and diagnostics. */
  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }
}
