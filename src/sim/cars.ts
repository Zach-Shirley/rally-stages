// Five invented cars. Each has its own weight, drive and temper.
export type CarId = 'pip' | 'harrow' | 'kestrel' | 'marlin' | 'bruin';
export type Drive = 'fwd' | 'rwd' | 'awd';
export interface CarSpec {
  id: CarId;
  name: string;
  blurb: string;
  drive: Drive;
  mass: number;
  /** Peak torque in Nm, and engine speeds (rpm) where torque peaks and where it is cut. */
  torque: number;
  peak: number;
  redline: number;
  /** Turbo lag in seconds; 0 means none. */
  lag: number;
  gears: number[];
  final: number;
  /** Wheelbase, track, centre of gravity height, and how far the front axle is ahead of the centre of gravity. */
  base: number;
  track: number;
  cg: number;
  front: number;
  /** Spring rate N/m, damper N s/m, wheel travel m, anti-roll N/m front and rear. */
  spring: number;
  damp: number;
  travel: number;
  rollF: number;
  rollR: number;
  wheel: number;
  lock: number;
  /** Share of braking and of drive at the front. */
  brakeF: number;
  driveF: number;
  brake: number;
  /** How strongly the differentials tie wheels together, 0 to 1: front, centre, rear. */
  diff: [number, number, number];
  /** Rear tyre grip compared with the front. */ rear: number;
  drag: number;
  down: number;
  size: [number, number, number];
  /** Stars needed before you can drive it. */
  unlock: number;
}
export const CARS: Record<CarId, CarSpec> = {
  pip: {
    id: 'pip',
    name: 'Pip 1.6',
    blurb: 'A light front-drive hatch. Easy to trust. Lift off the throttle to tuck the nose in.',
    drive: 'fwd',
    mass: 1010,
    torque: 178,
    peak: 5600,
    redline: 7800,
    lag: 0,
    gears: [3.0, 2.05, 1.56, 1.24, 1.02],
    final: 4.5,
    base: 2.46,
    track: 1.46,
    cg: 0.5,
    front: 0.98,
    spring: 27000,
    damp: 2900,
    travel: 0.22,
    rollF: 5000,
    rollR: 13000,
    wheel: 0.31,
    lock: 0.62,
    brakeF: 0.66,
    driveF: 1,
    brake: 3300,
    diff: [0.45, 0, 0],
    rear: 1.03,
    drag: 0.68,
    down: 0.25,
    size: [1.68, 1.42, 3.85],
    unlock: 0,
  },
  harrow: {
    id: 'harrow',
    name: 'Harrow 2000',
    blurb: 'An old rear-drive coupe. It steers with the throttle, and it will bite if you snatch at it.',
    drive: 'rwd',
    mass: 1080,
    torque: 232,
    peak: 5200,
    redline: 7600,
    lag: 0,
    gears: [2.9, 2.02, 1.52, 1.22, 1.0],
    final: 4.4,
    base: 2.42,
    track: 1.44,
    cg: 0.5,
    front: 1.2,
    spring: 27000,
    damp: 3000,
    travel: 0.23,
    rollF: 14000,
    rollR: 4500,
    wheel: 0.31,
    lock: 0.72,
    brakeF: 0.58,
    driveF: 0,
    brake: 3300,
    diff: [0, 0, 0.55],
    rear: 1.12,
    drag: 0.72,
    down: 0.12,
    size: [1.66, 1.36, 4.1],
    unlock: 4,
  },
  kestrel: {
    id: 'kestrel',
    name: 'Kestrel R',
    blurb: 'Modern four-wheel drive. Strong brakes, strong grip and quick to change direction.',
    drive: 'awd',
    mass: 1230,
    torque: 425,
    peak: 4200,
    redline: 7400,
    lag: 0.16,
    gears: [2.75, 2.0, 1.5, 1.18, 0.97, 0.82],
    final: 4.1,
    base: 2.55,
    track: 1.62,
    cg: 0.46,
    front: 1.16,
    spring: 33000,
    damp: 3800,
    travel: 0.27,
    rollF: 9000,
    rollR: 9500,
    wheel: 0.325,
    lock: 0.66,
    brakeF: 0.58,
    driveF: 0.48,
    brake: 4300,
    diff: [0.5, 0.6, 0.55],
    rear: 1.05,
    drag: 0.82,
    down: 1.15,
    size: [1.82, 1.4, 4.1],
    unlock: 10,
  },
  marlin: {
    id: 'marlin',
    name: 'Marlin Group T',
    blurb: 'Mid-engined, turbocharged and slightly mad. Nothing happens, then everything does.',
    drive: 'awd',
    mass: 1040,
    torque: 520,
    peak: 5300,
    redline: 8200,
    lag: 0.55,
    gears: [2.8, 1.95, 1.48, 1.18, 0.96],
    final: 4.2,
    base: 2.36,
    track: 1.6,
    cg: 0.45,
    front: 1.3,
    spring: 31000,
    damp: 3500,
    travel: 0.25,
    rollF: 11000,
    rollR: 8000,
    wheel: 0.32,
    lock: 0.64,
    brakeF: 0.52,
    driveF: 0.34,
    brake: 4200,
    diff: [0.35, 0.45, 0.6],
    rear: 1.12,
    drag: 0.86,
    down: 1.3,
    size: [1.86, 1.28, 3.95],
    unlock: 18,
  },
  bruin: {
    id: 'bruin',
    name: 'Bruin 4x4',
    blurb: 'A heavy pickup on long soft springs. Slow to turn, but rough ground hardly troubles it.',
    drive: 'awd',
    mass: 1720,
    torque: 560,
    peak: 3400,
    redline: 6000,
    lag: 0.1,
    gears: [2.9, 2.0, 1.45, 1.12, 0.9],
    final: 3.9,
    base: 2.95,
    track: 1.74,
    cg: 0.66,
    front: 1.35,
    spring: 38000,
    damp: 5000,
    travel: 0.4,
    rollF: 15000,
    rollR: 15000,
    wheel: 0.41,
    lock: 0.6,
    brakeF: 0.6,
    driveF: 0.4,
    brake: 6200,
    diff: [0.35, 0.7, 0.6],
    rear: 1.05,
    drag: 1.35,
    down: 0.1,
    size: [2.0, 1.82, 4.75],
    unlock: 7,
  },
};
export const CAR_IDS = Object.keys(CARS) as CarId[];
