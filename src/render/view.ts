// Puts one stage on screen: land, trees, car, dust, light and camera.
import * as THREE from 'three';
import { axes, forwardSpeed, speedOf, type CarState } from '../sim/car.ts';
import { CARS, type CarId } from '../sim/cars.ts';
import { clamp, lerp, noise, smooth, wrap } from '../sim/math.ts';
import type { Stage } from '../sim/stages.ts';
import type { Terrain } from '../sim/terrain.ts';
import { CarView } from './carView.ts';
import { Effects } from './effects.ts';
import { GroundView, makeSea, makeSky } from './ground.ts';
import { PALETTES, U, noiseTexture, setMood, type Mood } from './look.ts';
import { Props } from './props.ts';
import { Grass, TreeView } from './trees.ts';

export type CamMode = 'chase' | 'far' | 'bonnet' | 'tv' | 'free';
export const CAMS: CamMode[] = ['chase', 'far', 'bonnet'];
export interface Quality {
  shadow: number;
  trees: number;
  far: number;
  grass: number;
  scale: number;
  dust: number;
  detail: number;
}
export const QUALITY: Record<'low' | 'medium' | 'high', Quality> = {
  low: { shadow: 1024, trees: 24, far: 450, grass: 0, scale: 0.62, dust: 0.4, detail: 0.6 },
  medium: { shadow: 2048, trees: 80, far: 850, grass: 30, scale: 1, dust: 0.8, detail: 0.85 },
  high: { shadow: 2048, trees: 125, far: 1250, grass: 42, scale: 1.5, dust: 1, detail: 1.2 },
};
/** Half the width of the square around the car that gets shadows. */
const SHADE = 52;
export class View {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, 1, 0.12, 6000);
  car: CarView | null = null;
  ghost: CarView | null = null;
  fx: Effects | null = null;
  T: Terrain | null = null;
  stage: Stage | null = null;
  mode: CamMode = 'chase';
  quality: Quality = QUALITY.high;
  shake = 1;
  /** Free camera for photos: angle, height, distance, zoom. */ photo = { yaw: 2.6, pitch: 0.12, dist: 6.5, fov: 42 };
  /** Slides the picture sideways so a panel does not cover the car. */ shift = 0;
  private sun = new THREE.DirectionalLight('#fff', 3);
  private sky = new THREE.HemisphereLight('#fff', '#888', 1.4);
  private ground: GroundView | null = null;
  private trees: TreeView | null = null;
  private grass: Grass | null = null;
  private props: Props | null = null;
  private sea: THREE.Mesh | null = null;
  private dome = makeSky();
  mood: Mood | null = null;
  private yaw = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private fresh = true;
  private bump = 0;
  private tvAt = -1;
  private tvPos = new THREE.Vector3();
  private camY = 0;
  private dirt = 0;
  private noise: THREE.DataTexture;
  // Everything is drawn into `sheet` and then copied to the screen, so the edge smoothing can suit the graphics chip
  private sheet: THREE.WebGLRenderTarget | null = null;
  private samples = 4;
  private copyCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private copy = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { t: { value: null } },
      vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 u; uniform sampler2D t; void main() { gl_FragColor = vec4(texture2D(t, u).rgb, 1.0); }',
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  /** Automatic graphics: `pace` changes the number of pixels drawn to hold the frame rate. */ private auto = false;
  private px = 1e9;
  private roof = 1e9;
  private lap: number[] = [];
  private skip = 60;
  private good = 0;
  private small = false;
  constructor(canvas: HTMLCanvasElement) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    const gl = r.getContext(),
      e = gl.getExtension('WEBGL_debug_renderer_info'),
      chip = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    this.small =
      !/nvidia|geforce|rtx|radeon rx|\barc\b/i.test(chip) &&
      /intel|uhd|iris|radeon(\(tm\))? (vega \d+ )?graphics|mali|adreno|swiftshader|llvmpipe|basic render/i.test(chip);
    r.toneMapping = THREE.NeutralToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;
    this.scene.fog = new THREE.Fog('#fff', 1, 2);
    this.noise = noiseTexture();
    U.uNoise.value = this.noise;
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.05;
    const c = this.sun.shadow.camera;
    c.near = 1;
    c.far = 420;
    this.scene.add(this.sun, this.sun.target, this.sky, this.dome);
    this.setQuality(QUALITY.high);
  }
  setQuality(q: Quality, auto = false) {
    if (q !== this.quality || auto !== this.auto || !this.sheet) {
      // A change of detail while playing keeps the picture size that worked, so it does not stutter again
      if (!auto) this.px = 1e9;
      else if (!this.auto || !this.sheet) this.px = this.small ? 1.25e6 : 2.6e6;
      this.roof = 1e9;
      this.good = this.lap.length = 0;
      this.skip = 60;
    }
    this.auto = auto;
    this.quality = q;
    this.samples = this.small || q === QUALITY.low ? 2 : 4;
    this.resize();
    const map = auto && this.small ? Math.min(q.shadow, 1536) : q.shadow;
    if (this.sun.shadow.mapSize.x !== map) {
      this.sun.shadow.mapSize.set(map, map);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.tune();
  }
  private tune() {
    const q = this.quality,
      less = this.auto && this.small; // built-in graphics on Auto: detail closer in, so the picture need not shrink as much
    if (this.trees) {
      this.trees.near = q.trees * (less ? 0.58 : 1);
      this.trees.simple = less ? 170 : 230;
      this.trees.far = q.far * (less ? 0.76 : 1);
    }
    if (this.grass) {
      this.grass.radius = q.grass ? 42 : 0;
      this.grass.mesh.visible = q.grass > 0;
    }
    if (this.ground) this.ground.detail = q.detail * (less ? 0.75 : 1);
    if (this.fx) this.fx.amount = q.dust;
  }
  resize() {
    const w = window.innerWidth,
      h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.scale, Math.sqrt(this.px / (w * h))));
    this.renderer.setSize(w, h, false);
    const c = this.renderer.domElement;
    if (this.sheet && this.sheet.samples !== this.samples) {
      this.sheet.dispose();
      this.sheet = null;
    }
    if (this.sheet) this.sheet.setSize(c.width, c.height);
    else {
      this.sheet = new THREE.WebGLRenderTarget(c.width, c.height, {
        samples: this.samples,
        colorSpace: THREE.SRGBColorSpace,
        internalFormat: 'RGBA8',
        resolveDepthBuffer: false,
      });
      // three.js then finishes colours in each material, exactly as when drawing straight to the screen. Check this again after updating three.js.
      (this.sheet as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
      this.copy.material.uniforms.t.value = this.sheet.texture;
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  /** Forgets the last frame times, after a load or anything else that stutters once. A new stage may also grow the picture again. */
  calm(fresh = false) {
    if (fresh) this.roof = 1e9;
    this.lap.length = 0;
    this.skip = 60;
  }
  /**
   * Called with the real time of every frame. Holds the frame rate by changing the picture size a little at a time, and never goes back to a size that was too slow.
   * Returns -1 when even the smallest picture is too slow for this level of detail, 1 when there is plenty to spare at the largest, otherwise 0.
   */
  pace(ms: number): number {
    if (!this.auto || ms > 250) return 0;
    if (this.skip > 0) {
      this.skip--;
      return 0;
    }
    const L = this.lap;
    L.push(ms);
    if (L.length < 48) return 0;
    L.sort((a, b) => a - b);
    let m = 0;
    for (let i = 0; i < 43; i++) m += L[i] / 43; // the slowest few are hitches, not the pace
    L.length = 0;
    const full = innerWidth * innerHeight * Math.min(window.devicePixelRatio || 1, this.quality.scale) ** 2,
      top = Math.min(2.6e6, full),
      now = Math.min(this.px, full),
      low = Math.min(top, Math.max(4e5, Math.min(full, 2.1e6) * 0.36)),
      set = (px: number) => {
        this.px = px;
        this.skip = 12;
        this.good = 0;
        this.resize();
      };
    if (m > 22) {
      if (now <= low * 1.02) return m > 24 ? -1 : 0;
      this.roof = now * 0.97;
      set(Math.max(low, now * Math.max(0.74, 20.5 / m)));
    } else if (m < 17.6) {
      if (++this.good <= 7) return 0;
      if (now >= Math.min(top, this.roof) * 0.98) return now >= top * 0.98 ? 1 : 0;
      set(Math.min(now * 1.15, top, this.roof));
    } else this.good = 0;
    return 0;
  }
  /** Builds the scenery for a stage. */
  load(S: Stage, T: Terrain) {
    this.unload();
    this.stage = S;
    this.T = T;
    const t = T.track,
      mid = t.sample(t.y, t.n / 2);
    this.mood = setMood(S.region, S.weather, mid);
    const P = PALETTES[S.region],
      M = this.mood;
    U.uWind.value.set(0.8 + S.weather.rain * 2 + S.weather.snow, 0.35 + S.weather.rain);
    this.sun.color.copy(U.uSunCol.value);
    this.sun.intensity = M.sun;
    this.sky.color.copy(U.uZenith.value).lerp(U.uHorizon.value, 0.4).lerp(M.shade, 0.42);
    this.sky.groundColor.set(P.ground[0]).multiplyScalar(0.55).lerp(M.shade, 0.25);
    this.sky.intensity = M.sky;
    this.renderer.toneMappingExposure = M.exposure;
    this.ground = new GroundView(T);
    this.trees = new TreeView(T);
    this.grass = new Grass(T, this.ground.uniforms);
    this.props = new Props(T, S.name, S.seed);
    this.fx = new Effects(T, S.weather);
    this.scene.add(this.ground.group, this.trees.group, this.grass.mesh, this.props.group, this.fx.group);
    if (T.region.sea !== undefined)
      this.scene.add((this.sea = makeSea(T.region.sea, (t.minX + t.maxX) / 2, (t.minZ + t.maxZ) / 2)));
    this.tune();
    const p = t.point(t.start);
    this.ground.update(new THREE.Vector3(p.x, p.y, p.z), false);
    this.cut();
  }
  unload() {
    for (const q of [this.ground, this.trees, this.grass, this.props, this.fx, this.car, this.ghost]) q?.dispose();
    if (this.ground) this.scene.remove(this.ground.group, this.trees!.group, this.grass!.mesh, this.props!.group, this.fx!.group);
    if (this.sea) {
      this.scene.remove(this.sea);
      this.sea.geometry.dispose();
      (this.sea.material as THREE.Material).dispose();
      this.sea = null;
    }
    if (this.car) this.scene.remove(this.car.group);
    if (this.ghost) this.scene.remove(this.ghost.group);
    this.car = this.ghost = null;
    this.ground = null;
    this.trees = null;
    this.grass = null;
    this.props = null;
    this.fx = null;
  }
  setCar(id: CarId, livery: number) {
    if (this.car) {
      this.scene.remove(this.car.group);
      this.car.dispose();
    }
    const S = this.stage!,
      d = { forest: '#a58c6a', snow: '#e8eef6', coast: '#9a9080', desert: '#d39a66', moor: '#4e3b2c' }[S.region];
    this.car = new CarView(id, livery, { night: this.mood!.night > 0.4 || S.weather.fog > 0.5, dirt: d });
    this.scene.add(this.car.group);
    this.dirt = 0;
    this.cut();
  }
  setGhost(id: CarId | null, livery = 1) {
    if (this.ghost) {
      this.scene.remove(this.ghost.group);
      this.ghost.dispose();
      this.ghost = null;
    }
    if (id) {
      this.ghost = new CarView(id, livery, { ghost: true });
      this.scene.add(this.ghost.group);
    }
  }
  /** Jump the camera to its place instead of gliding. */
  cut() {
    this.fresh = true;
    this.tvAt = -1;
  }
  /** Draws one frame. `dt` is 0 when paused. */
  frame(c: CarState, dt: number, real = dt) {
    U.uTime.value += dt;
    if (!this.car || !this.T) return;
    const S = this.stage!,
      id = c.wheels[2].surface.id;
    this.dirt = Math.min(
      0.95,
      this.dirt + dt * speedOf(c) * (id === 'tarmac' ? 0.00006 : id === 'mud' ? 0.0011 : 0.0004) * (1 + S.weather.wet),
    );
    this.car.update(c, this.dirt);
    U.uCar.value.set(c.px, c.py, c.pz, 1);
    if (dt > 0) this.fx!.update(c, dt, S.weather.wet);
    this.moveCamera(c, real);
    const p = this.camera.position;
    this.car.group.visible = this.mode !== 'bonnet' || true;
    this.ground!.update(p);
    const f = this.camera.getWorldDirection(new THREE.Vector3()),
      yaw = Math.atan2(f.x, -f.z),
      half = Math.atan(Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect);
    this.trees!.update(p, yaw, half, U.uSun.value, SHADE);
    this.grass!.update(p, yaw, half);
    this.light(c);
    this.renderer.info.reset();
    this.renderer.setRenderTarget(this.sheet);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.copy, this.copyCam);
    this.fx!.after();
  }
  /** Runs dust and marks without drawing, so a picture can start mid-stage. */
  warp(c: CarState, dt: number) {
    U.uTime.value += dt;
    this.fx!.update(c, dt, this.stage!.weather.wet);
    this.dirt = Math.min(0.95, this.dirt + dt * 0.03);
  }
  private light(c: CarState) {
    const R = SHADE,
      sm = this.sun.shadow.camera,
      d = U.uSun.value,
      a = new THREE.Vector3(c.px, c.py, c.pz).lerp(this.camera.position, 0.25),
      f = new THREE.Vector3();
    this.camera.getWorldDirection(f);
    a.addScaledVector(f, 24);
    const tx = (2 * R) / this.sun.shadow.mapSize.x,
      right = new THREE.Vector3(0, 1, 0).cross(d).normalize(),
      up = d.clone().cross(right),
      u = Math.round(a.dot(right) / tx) * tx,
      v = Math.round(a.dot(up) / tx) * tx,
      w = a.dot(d);
    a.set(0, 0, 0).addScaledVector(right, u).addScaledVector(up, v).addScaledVector(d, w);
    this.sun.target.position.copy(a);
    this.sun.position.copy(a).addScaledVector(d, 200);
    if (sm.right !== R) {
      sm.left = sm.bottom = -R;
      sm.right = sm.top = R;
      sm.updateProjectionMatrix();
    }
  }
  private moveCamera(c: CarState, dt: number) {
    const cam = this.camera,
      S = CARS[c.spec],
      R = axes(c),
      v = speedOf(c),
      T = this.T!,
      head = Math.atan2(-R.bx, R.bz),
      travel = v > 4 && forwardSpeed(c) > 0 ? Math.atan2(c.vx, -c.vz) : head,
      m = this.mode;
    let fov = 60,
      roll = 0;
    this.bump = Math.max(this.bump * Math.exp(-dt * 6), c.hit * 0.8);
    if (m === 'bonnet') {
      const f = new THREE.Vector3(-R.bx, -R.by, -R.bz),
        u = new THREE.Vector3(R.ux, R.uy, R.uz),
        h = S.size[1] - S.cg + 0.02,
        b = S.id === 'bruin' ? 0.1 : 0.32;
      cam.position
        .set(c.px, c.py, c.pz)
        .addScaledVector(u, h - 0.12)
        .addScaledVector(f, S.size[2] * 0.5 - (S.size[2] * b + 0.75));
      this.look.copy(cam.position).addScaledVector(f, 20).addScaledVector(u, -0.9);
      cam.up
        .copy(u)
        .lerp(new THREE.Vector3(0, 1, 0), 0.35)
        .normalize();
      fov = 66 + v * 0.16;
    } else if (m === 'tv') {
      this.tv(c);
      cam.position.copy(this.tvPos);
      this.look.set(c.px, c.py + 0.2, c.pz);
      cam.up.set(0, 1, 0);
      fov = clamp((Math.atan(4.4 / Math.max(5, cam.position.distanceTo(this.look))) * 2 * 180) / Math.PI, 9, 62);
    } else if (m === 'free') {
      const p = this.photo,
        w = this.dodge(c, head),
        k = this.fresh ? 1 : 1 - Math.exp(-dt * 9);
      this.seen.pitch += (w.pitch - this.seen.pitch) * k;
      this.seen.dist += (w.dist - this.seen.dist) * k;
      this.place(c, head + p.yaw, this.seen.pitch, this.seen.dist, cam.position);
      if (this.inside(cam.position, 0.3))
        this.place(c, head + p.yaw, (this.seen.pitch = w.pitch), (this.seen.dist = w.dist), cam.position);
      this.look.set(c.px, c.py + 0.1, c.pz);
      cam.up.set(0, 1, 0);
      fov = p.fov;
    } else {
      const far = m === 'far',
        dist = (far ? 7.6 : 5.5) + S.size[2] * 0.12 + v * 0.018,
        high = (far ? 2.75 : 1.75) + (S.size[1] - 1.4) * 0.8;
      const aim = head + clamp(wrap(travel - head), -0.7, 0.7) * 0.55 * smooth(4, 12, v);
      if (this.fresh) {
        this.yaw = aim;
        this.camY = c.py;
      }
      this.yaw += wrap(aim - this.yaw) * (1 - Math.exp(-dt * lerp(3.2, 6, smooth(3, 20, v))));
      this.camY += (c.py - this.camY) * (1 - Math.exp(-dt * 11));
      this.aside(c, this.yaw, dist, high, dt);
      const s = Math.sin(this.yaw + this.swing),
        k = Math.cos(this.yaw + this.swing);
      this.pos.set(c.px - s * dist, this.camY + high, c.pz + k * dist);
      const g = Math.max(T.height(this.pos.x, this.pos.z), T.height(c.px - s * dist * 0.5, c.pz + k * dist * 0.5) - 0.2) + 0.85;
      this.pos.y = Math.max(this.pos.y, g);
      cam.position.copy(this.pos);
      this.look.set(c.px + s * 7, this.camY + 0.55, c.pz - k * 7);
      cam.up.set(0, 1, 0);
      roll = clamp(c.wy * 0.018, -0.03, 0.03) * smooth(5, 20, v);
      fov = 57 + 13 * smooth(6, 52, v);
    }
    if (m !== 'free' && m !== 'tv') {
      const t = U.uTime.value * 17,
        a =
          (0.004 + (c.wheels[0].onGround ? c.wheels[0].surface.rough * 0.28 : 0)) * smooth(10, 45, v) * this.shake +
          this.bump * 0.12 * this.shake;
      cam.position.x += noise(t, 1, 1) * a;
      cam.position.y += noise(t, 5, 2) * a * 1.3;
    }
    cam.lookAt(this.look);
    cam.rotateZ(roll);
    {
      const W = window.innerWidth,
        H = window.innerHeight,
        x = W > 900 ? -this.shift * W * 0.8 : 0;
      if (x) cam.setViewOffset(W, H, x, 0, W, H);
      else if (cam.view) cam.clearViewOffset();
    }
    const tall = cam.aspect < 1 ? 1.35 : 1;
    if (Math.abs(cam.fov - fov * tall) > 0.02) {
      cam.fov =
        this.fresh || m === 'tv' || m === 'free' ? fov * tall : cam.fov + (fov * tall - cam.fov) * (1 - Math.exp(-dt * 5));
      cam.updateProjectionMatrix();
    }
    this.fresh = false;
    this.dome.position.copy(cam.position);
  }
  // --- Photo camera: it looks for a clear view of the car and stays out of the scenery
  private seen = { pitch: 0, dist: 6 };
  private swing = 0;
  /** Off the road among trees, the driving camera swings round to the open side instead of sitting in the leaves. */
  private aside(c: CarState, yaw: number, dist: number, high: number, dt: number) {
    let to = 0;
    if (Math.abs(c.lat) > this.T!.track.sample(this.T!.track.half, c.s) + 2) {
      let least = 1e9;
      for (const a of [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9]) {
        let n = Math.abs(a) * 0.3 + Math.abs(a - this.swing) * 0.2;
        for (const k of [1, 0.8, 0.6, 0.4]) {
          const x = c.px - Math.sin(yaw + a) * dist * k,
            z = c.pz + Math.cos(yaw + a) * dist * k,
            y = Math.max(c.py + high * k, this.T!.height(x, z) + 0.85);
          if (this.trees!.hit(x, y, z, k === 1 ? 0.35 : 0)) n += k === 1 ? 3 : 1;
        }
        if (n < least) {
          least = n;
          to = a;
        }
      }
    }
    this.swing = this.fresh ? to : this.swing + (to - this.swing) * (1 - Math.exp(-dt * 3));
  }
  private place(c: CarState, y: number, pitch: number, dist: number, o: THREE.Vector3) {
    o.set(
      c.px + Math.sin(y) * Math.cos(pitch) * dist,
      c.py + 0.1 + Math.sin(pitch) * dist,
      c.pz - Math.cos(y) * Math.cos(pitch) * dist,
    );
    o.y = Math.max(o.y, this.T!.height(o.x, o.z) + 0.25);
    return o;
  }
  private inside(p: THREE.Vector3, pad: number) {
    return this.props!.solids.hit(p.x, p.y, p.z, pad) || this.trees!.hit(p.x, p.y, p.z, pad);
  }
  /** How many of seven points on the car are hidden from a place. */
  hidden(c: CarState, from: THREE.Vector3, enough = 7) {
    if (this.inside(from, 0.35)) return 7;
    const S = CARS[c.spec],
      R = axes(c),
      w = S.size[0] * 0.45,
      l = S.size[2] * 0.36,
      q = new THREE.Vector3();
    let n = 0;
    for (const [a, u, b] of [
      [0, 0.25, 0],
      [w, -0.25, l],
      [-w, -0.25, l],
      [w, -0.25, -l],
      [-w, -0.25, -l],
      [0, 0, l * 1.3],
      [0, 0, -l * 1.3],
    ]) {
      const x = c.px + R.rx * a + R.ux * u + R.bx * b,
        y = c.py + R.ry * a + R.uy * u + R.by * b,
        z = c.pz + R.rz * a + R.uz * u + R.bz * b,
        steps = Math.min(90, Math.ceil(Math.hypot(from.x - x, from.y - y, from.z - z) / 0.16));
      for (let i = 1; i < steps; i++) {
        const k = i / steps;
        q.set(lerp(x, from.x, k), lerp(y, from.y, k), lerp(z, from.z, k));
        if (this.T!.height(q.x, q.z) > q.y || this.inside(q, 0.04)) {
          if (++n >= enough) return n;
          break;
        }
      }
    }
    return n;
  }
  /** Lifts the camera, then moves it in, until the car can be seen from the chosen side. */
  private dodge(c: CarState, head: number) {
    const p = this.photo,
      o = new THREE.Vector3();
    let best = { pitch: p.pitch, dist: p.dist },
      least = 99;
    for (const near of [1, 0.75, 0.55])
      for (const lift of [0, 0.1, 0.2, 0.32, 0.46, 0.62]) {
        const pitch = Math.min(1.35, p.pitch + lift),
          dist = Math.max(Math.min(p.dist, 3.4), p.dist * near),
          n = this.hidden(c, this.place(c, head + p.yaw, pitch, dist, o), Math.min(7, least));
        if (n < least) {
          least = n;
          best = { pitch, dist };
        }
        if (!n) return best;
      }
    return best;
  }
  /** Points the photo camera at the car from the clearest good angle. */
  frameCar(c: CarState, want: View['photo']) {
    const R = axes(c),
      head = Math.atan2(-R.bx, R.bz),
      o = new THREE.Vector3();
    let least = 1e9;
    [0, 0.35, -0.35, 0.7, -0.7, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3, 3.1].forEach((turn, a) => {
      for (const lift of [0, 0.1, 0.24, 0.42])
        for (const near of [1, 0.8]) {
          const q = { yaw: want.yaw + turn, pitch: want.pitch + lift, dist: want.dist * near, fov: want.fov },
            taste = a * 0.12 + lift * 4 + (near < 1 ? 0.5 : 0);
          if (taste >= least) continue;
          const cost =
            taste +
            this.hidden(c, this.place(c, head + q.yaw, q.pitch, q.dist, o), Math.min(7, Math.ceil((least - taste) / 2))) * 2;
          if (cost < least) {
            least = cost;
            this.photo = q;
          }
        }
    });
    this.cut();
  }
  /** Trackside cameras for replays: each covers a stretch, then the next takes over. */
  private tv(c: CarState) {
    const t = this.T!.track,
      gap = 95,
      n = Math.floor(c.s / gap);
    if (n === this.tvAt) return;
    this.tvAt = n;
    const s = Math.min(t.n - 2, (n + 0.62) * gap),
      kind = (n * 7 + 3) % 4;
    let bend = 0;
    for (let i = -30; i <= 30; i += 5) bend += t.sample(t.k, clamp(s + i, 0, t.n - 2));
    const side = bend > 0.02 ? -1 : bend < -0.02 ? 1 : n % 2 ? 1 : -1,
      T = this.T!,
      tall = [0.45, 2.2, 1.1, 4.5][kind];
    let lat = 0,
      p = t.point(s),
      clear = -1; // take the spot with the fewest trees between it and the road
    for (const off of [[1.7, 5, 3, 7][kind], 1.5, 2.6, 4.2])
      for (const q of [side, -side]) {
        const l = q * (t.sample(t.half, s) + off),
          a = t.point(s, l);
        let room = 9;
        for (const u of [-40, -20, 0, 20]) {
          const b = t.point(s + u);
          for (const k of [0, 0.12, 0.3, 0.55, 0.8]) {
            const x = lerp(a.x, b.x, k),
              z = lerp(a.z, b.z, k);
            T.forTrees(x, z, (w) => {
              room = Math.min(room, Math.hypot(w.x - x, w.z - z) - (k < 0.2 ? 0.5 : 0));
            });
          }
        }
        room = Math.min(room, 3.4);
        if (room > clear + 0.3) {
          clear = room;
          lat = l;
          p = a;
        }
      }
    let y = T.height(p.x, p.z);
    for (let q = 1; q < 6; q++) {
      const a = t.point(s, lat * (1 - q / 6));
      y = Math.max(y, T.height(a.x, a.z) - 0.2);
    }
    const q = Math.sign(lat),
      behind = T.walls.some((w) => Math.sign(w.lat) === q && w.from < s + 45 && w.to > s - 45);
    this.tvPos.set(p.x, y + (behind ? Math.max(tall, 2.4) : tall), p.z); // look over a rail, not through it
  }
  /** Turntable for menus: circles the parked car. */
  get stats() {
    const i = this.renderer.info.render;
    return { calls: i.calls, tris: i.triangles };
  }
}
