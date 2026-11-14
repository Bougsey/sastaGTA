/**
 * Pure mission/objective logic: no three.js or DOM, so it can be unit tested.
 * `MissionManager` feeds it a per-step snapshot plus game events.
 */

/** What the player is riding (null = on foot). Police cars count as 'police', not 'car'. */
export type Ride = 'car' | 'bike' | 'boat' | 'heli' | 'police' | null;
/** A specific kind of ride an objective asks for. */
export type NeedRide = 'boat' | 'heli' | 'police';

export type Objective =
  | { kind: 'goTo'; x: number; z: number; radius: number; label: string; needVehicle?: boolean; need?: NeedRide; minY?: number }
  | { kind: 'enterVehicle'; label: string; need?: NeedRide }
  | { kind: 'destroyVehicle'; count: number; label: string }
  | { kind: 'kill'; count: number; label: string }
  | { kind: 'getWanted'; stars: number; label: string }
  | { kind: 'loseWanted'; label: string }
  /** bank a single drift worth at least `points` */
  | { kind: 'drift'; points: number; label: string }
  /** spend `seconds` (in total) at `stars` or more */
  | { kind: 'survive'; stars: number; seconds: number; label: string };

/** Story arcs: jobs unlock one after another inside an arc; the finale needs every arc. */
export type ArcId = 'street' | 'harbor' | 'loud' | 'finale' | 'odd';
export interface Arc {
  id: ArcId;
  name: string;
  blurb: string;
  /** paid once when the last job of the arc is first completed */
  bonusMoney: number;
  bonusXp: number;
}
export const ARCS: Arc[] = [
  { id: 'street', name: 'Street Cred', blurb: 'Make a name for yourself behind the wheel.', bonusMoney: 1000, bonusXp: 300 },
  { id: 'harbor', name: 'Harbor Business', blurb: 'Packages, boats and nosy coast guards.', bonusMoney: 1200, bonusXp: 300 },
  { id: 'loud', name: 'Loud Money', blurb: 'Some clients pay for chaos.', bonusMoney: 1500, bonusXp: 350 },
  { id: 'odd', name: 'Odd Jobs', blurb: 'Word gets around. People with problems find you.', bonusMoney: 800, bonusXp: 250 },
  { id: 'finale', name: 'The Big Score', blurb: 'Everyone you worked for wants in on one last job.', bonusMoney: 0, bonusXp: 0 },
];

export interface MissionDef {
  id: string;
  title: string;
  /** one-line briefing shown when the mission starts */
  brief: string;
  giver: { x: number; z: number };
  reward: number;
  arc: ArcId;
  /** jobs that must be completed before this one shows up */
  requires: string[];
  /** seconds for the whole mission; 0 = untimed */
  timeLimit: number;
  objectives: Objective[];
}

export type MissionStatus = 'active' | 'passed' | 'failed';

export interface MissionRun {
  def: MissionDef;
  index: number;
  /** progress for counted objectives */
  count: number;
  timeLeft: number;
  elapsed: number;
  status: MissionStatus;
  failReason: string;
}

export interface MissionSnapshot {
  x: number;
  z: number;
  inVehicle: boolean;
  stars: number;
  dead: boolean;
  /** height (m), for rooftop objectives */
  y?: number;
  ride?: Ride;
}

export type MissionEvent = 'vehicleDestroyed' | 'pedKilled' | 'drift';

/** Is the job open to start (not locked behind another)? */
export function missionAvailable(def: MissionDef, completed: ReadonlySet<string>): boolean {
  return def.requires.every((r) => completed.has(r));
}

/** Jobs of an arc in unlock order, with how many are done. */
export function arcProgress(defs: readonly MissionDef[], completed: ReadonlySet<string>, arc: ArcId): { jobs: MissionDef[]; done: number } {
  const jobs = defs.filter((d) => d.arc === arc);
  return { jobs, done: jobs.filter((d) => completed.has(d.id)).length };
}

/**
 * Call when `id` was just completed for the first time (it's already in `completed`):
 * returns the arc it finished, if that was the arc's last outstanding job.
 */
export function arcFinishedBy(defs: readonly MissionDef[], completed: ReadonlySet<string>, id: string): Arc | null {
  const def = defs.find((d) => d.id === id);
  if (!def) return null;
  const { jobs, done } = arcProgress(defs, completed, def.arc);
  return done === jobs.length ? ARCS.find((a) => a.id === def.arc) ?? null : null;
}

const rideOk = (need: NeedRide | undefined, ride: Ride | undefined) => !need || ride === need;

export function startMission(def: MissionDef): MissionRun {
  return { def, index: 0, count: 0, timeLeft: def.timeLimit, elapsed: 0, status: 'active', failReason: '' };
}

export function currentObjective(run: MissionRun): Objective | null {
  return run.status === 'active' ? run.def.objectives[run.index] ?? null : null;
}

/** Advances to the next objective; passes the mission after the last one. Returns true if the mission passed. */
export function completeObjective(run: MissionRun): boolean {
  if (run.status !== 'active') return false;
  run.index++;
  run.count = 0;
  if (run.index >= run.def.objectives.length) {
    run.status = 'passed';
    return true;
  }
  return false;
}

export function failMission(run: MissionRun, reason: string): void {
  if (run.status !== 'active') return;
  run.status = 'failed';
  run.failReason = reason;
}

/**
 * Fixed-step tick. Returns 'advanced' when an objective completed this step,
 * 'passed'/'failed' on a status change, otherwise null.
 */
export function tickMission(run: MissionRun, dt: number, s: MissionSnapshot): 'advanced' | 'passed' | 'failed' | null {
  if (run.status !== 'active') return null;
  run.elapsed += dt;
  if (s.dead) {
    failMission(run, 'You were knocked out');
    return 'failed';
  }
  if (run.def.timeLimit > 0) {
    run.timeLeft -= dt;
    if (run.timeLeft <= 0) {
      run.timeLeft = 0;
      failMission(run, 'Out of time');
      return 'failed';
    }
  }
  const o = currentObjective(run);
  if (!o) return null;
  let done = false;
  switch (o.kind) {
    case 'goTo':
      done = (s.x - o.x) ** 2 + (s.z - o.z) ** 2 <= o.radius * o.radius && (!o.needVehicle || s.inVehicle) && rideOk(o.need, s.ride)
        && (o.minY === undefined || (s.y ?? 0) >= o.minY);
      break;
    case 'enterVehicle':
      done = s.inVehicle && rideOk(o.need, s.ride);
      break;
    case 'survive':
      if (s.stars >= o.stars) run.count += dt;
      done = run.count >= o.seconds;
      break;
    case 'drift':
      done = run.count >= 1;
      break;
    case 'getWanted':
      done = s.stars >= o.stars;
      break;
    case 'loseWanted':
      done = s.stars === 0;
      break;
    case 'destroyVehicle':
    case 'kill':
      done = run.count >= o.count;
      break;
  }
  if (!done) return null;
  return completeObjective(run) ? 'passed' : 'advanced';
}

/** Feeds a game event into counted objectives. */
export function missionEvent(run: MissionRun, ev: MissionEvent, value = 0): void {
  const o = currentObjective(run);
  if (!o) return;
  if ((ev === 'vehicleDestroyed' && o.kind === 'destroyVehicle') || (ev === 'pedKilled' && o.kind === 'kill')) run.count++;
  if (ev === 'drift' && o.kind === 'drift' && value >= o.points) run.count = 1;
}

/** Objective text for the HUD, including counters. */
export function objectiveText(run: MissionRun): string {
  const o = currentObjective(run);
  if (!o) return '';
  if (o.kind === 'destroyVehicle' || o.kind === 'kill') return `${o.label} (${run.count}/${o.count})`;
  if (o.kind === 'survive') return `${o.label} (${Math.floor(run.count)}/${o.seconds} s)`;
  return o.label;
}

/** Reward scaled by speed: up to +50% if finished in under half the time limit. */
export function missionPayout(run: MissionRun): number {
  const base = run.def.reward;
  if (run.status !== 'passed') return 0;
  if (run.def.timeLimit <= 0) return base;
  const frac = Math.max(0, Math.min(1, run.timeLeft / run.def.timeLimit));
  return Math.round(base * (1 + Math.max(0, frac - 0.5)));
}

// ------------------------------------------------------------------ starter jobs

interface LayoutLike {
  roadWidth: number;
  half?: number;
  spawn: { x: number; z: number };
  nodes: { x: number; z: number }[];
  blocks: { minX: number; maxX: number; minZ: number; maxZ: number; district: string }[];
}

/** Places outside the road grid that some jobs use (harbor, the tallest tower's roof). */
export interface MissionPlaces {
  piers: { x: number; z0: number; z1: number }[];
  island: { x: number; z: number; r: number };
  tower: { x: number; z: number; w: number; d: number; h: number } | null;
}

/** District display names used in briefings (default: Sasta City's). */
export interface DistrictLabels { industrial: string; waterfront: string }

/** Builds the jobs from a city layout (deterministic for a given layout). */
export function buildMissions(L: LayoutLike, places?: MissionPlaces, names: DistrictLabels = { industrial: 'Ironworks', waterfront: 'Harborside' }): MissionDef[] {
  const rw = L.roadWidth;
  const nodes = L.nodes;
  const near = (x: number, z: number) => {
    let best = nodes[0], bd = Infinity;
    for (const n of nodes) {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  };
  const farthest = (x: number, z: number) => {
    let best = nodes[0], bd = -1;
    for (const n of nodes) {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d > bd) { bd = d; best = n; }
    }
    return best;
  };
  const blockOf = (d: string) => L.blocks.find((b) => b.district === d) ?? L.blocks[0];
  // a sidewalk spot beside a road node (givers stand on the corner, not in traffic)
  const corner = (n: { x: number; z: number }, sx = 1, sz = 1) => ({ x: n.x + sx * (rw / 2 + 2), z: n.z + sz * (rw / 2 + 2) });

  const sp = near(L.spawn.x, L.spawn.z);
  const ind = blockOf('industrial');
  const wf = blockOf('waterfront');
  const sub = blockOf('suburbs');
  const indNode = near((ind.minX + ind.maxX) / 2, (ind.minZ + ind.maxZ) / 2);
  const wfNode = near((wf.minX + wf.maxX) / 2, (wf.minZ + wf.maxZ) / 2);
  const subNode = near((sub.minX + sub.maxX) / 2, (sub.minZ + sub.maxZ) / 2);

  // race: a loop of checkpoints around the city, starting at the spawn corner
  const far = farthest(sp.x, sp.z);
  const race: Objective[] = [
    { kind: 'enterVehicle', label: 'Get a car' },
    ...[near(sp.x, far.z), far, near(far.x, sp.z), sp].map((n, i, a) => ({
      kind: 'goTo' as const, x: n.x, z: n.z, radius: rw * 0.75, needVehicle: true,
      label: i === a.length - 1 ? 'Back to the start line' : `Checkpoint ${i + 1}/${a.length - 1}`,
    })),
  ];

  // time limit scales with the loop length (bigger cities = longer loops): ~20 m/s average + slack
  let loop = 0;
  for (let i = 1; i < race.length; i++) {
    const a = race[i - 1], b = race[i];
    if ('x' in a && 'x' in b) loop += Math.hypot(b.x - a.x, b.z - a.z);
  }
  const raceTime = Math.max(150, Math.round(loop / 20 + 40));

  const out: MissionDef[] = [
    {
      id: 'race', title: 'Midnight Loop', brief: 'Grab any car and hit every checkpoint before the clock runs out.',
      giver: corner(sp, 1, -1), reward: 400, timeLimit: raceTime, objectives: race, arc: 'street', requires: [],
    },
    {
      id: 'delivery', title: 'Hot Delivery', brief: `A package in ${names.industrial} needs to reach ${names.waterfront}. Fast.`,
      giver: corner(indNode, -1, -1), reward: 650, timeLimit: 110, arc: 'harbor', requires: [],
      objectives: [
        { kind: 'enterVehicle', label: 'Get a vehicle' },
        { kind: 'goTo', x: indNode.x, z: indNode.z, radius: rw * 0.75, needVehicle: true, label: 'Pick up the package' },
        { kind: 'goTo', x: wfNode.x, z: wfNode.z, radius: rw * 0.75, needVehicle: true, label: `Deliver to ${names.waterfront}` },
      ],
    },
    {
      id: 'scrap', title: 'Insurance Job', brief: 'A client wants two cars written off. Then disappear.',
      giver: corner(subNode, 1, 1), reward: 800, timeLimit: 0, arc: 'loud', requires: [],
      objectives: [
        { kind: 'destroyVehicle', count: 2, label: 'Destroy vehicles' },
        { kind: 'loseWanted', label: 'Lose the cops' },
      ],
    },
    {
      id: 'heat', title: 'Turn Up the Heat', brief: 'Prove you can shake a real chase.',
      giver: corner(wfNode, -1, 1), reward: 1000, timeLimit: 0, arc: 'loud', requires: ['scrap'],
      objectives: [
        { kind: 'getWanted', stars: 3, label: 'Reach a 3★ wanted level' },
        { kind: 'loseWanted', label: 'Lose the cops' },
      ],
    },
  ];

  // ---- the later jobs of each arc ----
  const half = L.half ?? Math.max(...nodes.map((n) => Math.abs(n.x)));
  const dtNode = near(half * 0.45, -half * 0.45);
  const lot = near(-half * 0.6, -half * 0.2);
  out.push(
    {
      id: 'sideways', title: 'Sideways Saturday', brief: 'The crew wants proof you can drift. Then park it at the meet.',
      giver: corner(sp, -1, 1), reward: 500, timeLimit: 150, arc: 'street', requires: ['race'],
      objectives: [
        { kind: 'enterVehicle', label: 'Get a car' },
        { kind: 'drift', points: 1500, label: 'Bank a 1,500-point drift' },
        { kind: 'goTo', x: lot.x, z: lot.z, radius: rw * 0.75, needVehicle: true, label: 'Show up at the meet' },
      ],
    },
  );
  if (places) {
    const p0 = places.piers[0], p1 = places.piers[places.piers.length - 1];
    const is = places.island;
    const quay0 = { x: p0.x, z: p0.z0 - 8 };
    out.push(
      {
        id: 'badge', title: 'Hot Property', brief: 'A buyer at the docks wants a real police cruiser. Bring one.',
        giver: corner(indNode, 1, 1), reward: 900, timeLimit: 0, arc: 'street', requires: ['sideways'],
        objectives: [
          { kind: 'enterVehicle', need: 'police', label: 'Steal a police cruiser (stopped ones are easy)' },
          { kind: 'goTo', x: quay0.x, z: quay0.z, radius: 9, needVehicle: true, need: 'police', label: 'Deliver it to the west pier' },
          { kind: 'loseWanted', label: 'Lose the cops' },
        ],
      },
      {
        id: 'islandrun', title: 'Island Run', brief: 'A crate washed up by the lighthouse. Fetch it by boat, quietly.',
        giver: { x: p0.x + 7, z: p0.z0 - 6 }, reward: 700, timeLimit: 180, arc: 'harbor', requires: ['delivery'],
        objectives: [
          { kind: 'enterVehicle', need: 'boat', label: 'Take a boat from the pier' },
          { kind: 'goTo', x: is.x, z: is.z, radius: is.r + 9, need: 'boat', label: 'Pick up the crate at the lighthouse' },
          { kind: 'goTo', x: p1.x, z: p1.z1 + 6, radius: 10, need: 'boat', label: 'Drop it at the end of the east pier' },
        ],
      },
      {
        id: 'coastguard', title: 'Coast Guard Blues', brief: 'Draw the heat, then lose it on the water.',
        giver: { x: p1.x - 7, z: p1.z0 - 6 }, reward: 1100, timeLimit: 0, arc: 'harbor', requires: ['islandrun'],
        objectives: [
          { kind: 'getWanted', stars: 2, label: 'Get a 2★ wanted level' },
          { kind: 'enterVehicle', need: 'boat', label: 'Get to a boat' },
          { kind: 'goTo', x: is.x + is.r + 40, z: is.z, radius: 22, need: 'boat', label: 'Run for open water past the island' },
          { kind: 'loseWanted', label: 'Lose the cops' },
        ],
      },
      {
        id: 'laststand', title: 'Last Stand', brief: 'Hold out against everything they have. Then vanish.',
        giver: corner(dtNode, 1, -1), reward: 1500, timeLimit: 0, arc: 'loud', requires: ['heat'],
        objectives: [
          { kind: 'getWanted', stars: 4, label: 'Reach a 4★ wanted level' },
          { kind: 'survive', stars: 4, seconds: 45, label: 'Survive at 4★' },
          { kind: 'loseWanted', label: 'Lose the cops' },
        ],
      },
    );
    // ---- extra jobs (not needed for the finale) ----
    const bank = near(half * 0.15, half * 0.2);
    const hide = near(-half * 0.55, half * 0.55);
    out.push(
      {
        id: 'wheelman', title: 'Wheelman', brief: 'A crew is hitting a bank downtown. They need someone who can drive.',
        giver: corner(bank, -1, 1), reward: 1300, timeLimit: 0, arc: 'odd', requires: ['badge'],
        objectives: [
          { kind: 'enterVehicle', label: 'Get a fast car' },
          { kind: 'goTo', x: bank.x, z: bank.z, radius: rw * 0.75, needVehicle: true, label: 'Pick up the crew outside the bank' },
          { kind: 'getWanted', stars: 2, label: 'The alarm trips (2★)' },
          { kind: 'loseWanted', label: 'Lose the cops' },
          { kind: 'goTo', x: hide.x, z: hide.z, radius: rw * 0.75, needVehicle: true, label: 'Drop the crew at the hideout' },
        ],
      },
      {
        id: 'wrecking', title: 'Wrecking Crew', brief: 'A scrapyard owner pays by the wreck. Five, quickly.',
        giver: corner(indNode, -1, 1), reward: 1100, timeLimit: 150, arc: 'odd', requires: ['laststand'],
        objectives: [
          { kind: 'destroyVehicle', count: 5, label: 'Wreck cars' },
          { kind: 'loseWanted', label: 'Lose the cops' },
        ],
      },
    );
    const t = places.tower;
    const finale: Objective[] = [
      { kind: 'enterVehicle', need: 'heli', label: 'Get a helicopter (cyan helipads)' },
    ];
    if (t) finale.push({ kind: 'goTo', x: t.x, z: t.z, radius: Math.max(6, Math.min(t.w, t.d) / 2), minY: t.h - 2, label: 'Pick up the crew on the tallest tower roof' });
    finale.push(
      { kind: 'getWanted', stars: 3, label: 'Hit the armored truck (get 3★)' },
      { kind: 'goTo', x: is.x, z: is.z, radius: is.r, need: 'heli', label: 'Fly the score out to the lighthouse island' },
      { kind: 'loseWanted', label: 'Lose the cops' },
    );
    out.push({
      id: 'bigscore', title: 'The Big Score', brief: 'One last job. Everyone you ever worked for is in.',
      giver: corner(sp, -1, -1), reward: 5000, timeLimit: 0, arc: 'finale', requires: ['badge', 'coastguard', 'laststand'], objectives: finale,
    });
  }
  return out;
}
