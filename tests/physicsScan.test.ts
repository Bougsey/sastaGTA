import R from '@dimforge/rapier3d-compat';
import { beforeAll, expect, it } from 'vitest';
import { skipSoftBodyScan } from '../src/core/Physics';

beforeAll(() => R.init());

/** the same busy little world, with and without the scan */
function play(skip: boolean): unknown[] {
  const world = new R.World({ x: 0, y: -9.81, z: 0 }), log: unknown[] = [];
  if (skip) skipSoftBodyScan(world);
  world.createCollider(R.ColliderDesc.cuboid(50, 0.5, 50));
  const bodies: R.RigidBody[] = [];
  for (let i = 0; i < 12; i++) {
    const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation((i % 4) * 0.8, 2 + i, 0));
    world.createCollider(R.ColliderDesc.ball(0.5), b);
    world.createCollider(R.ColliderDesc.cuboid(0.2, 0.2, 0.2), b); // two shapes on one body, like the cars
    bodies.push(b);
  }
  const loose = world.createCollider(R.ColliderDesc.ball(1).setTranslation(9, 1, 0));
  for (let t = 0; t < 180; t++) {
    if (t === 60) { world.removeRigidBody(bodies[3]); world.removeRigidBody(bodies[7]); }
    if (t === 90) world.removeCollider(loose, true);
    if (t === 100) world.createCollider(R.ColliderDesc.ball(0.3), world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(1, 9, 0)));
    world.step();
    if (t % 30 === 0) {
      let seen = 0;
      world.forEachCollider((c) => { seen += c.isValid() ? 1 : 100; });
      const hit = world.castRay(new R.Ray({ x: 0, y: 40, z: 0 }, { x: 0, y: -1, z: 0 }), 100, true);
      log.push(world.colliders.len(), world.bodies.len(), seen, hit?.timeOfImpact, hit?.collider.parent()?.handle);
    }
  }
  bodies.forEach((b, i) => { if (i !== 3 && i !== 7) log.push(b.translation().x, b.translation().y); });
  world.free();
  return log;
}

it('leaving out the soft-body scan changes nothing: same motion, same lists, same ray hits', () => {
  expect(play(true)).toEqual(play(false));
});
