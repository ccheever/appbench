import { useEffect, useMemo, useState } from "react";
import { GPU, Math3D, Scene, World } from "one/game";

const PALETTE = [
  "#EF476F", "#F78C6B", "#FFD166", "#06D6A0",
  "#118AB2", "#8338EC", "#FF5CA8", "#3A86FF",
];

const Spin = World.component({ wx: GPU.f32, wy: GPU.f32, ax: GPU.f32, ay: GPU.f32 });
const boxMesh = Scene.mesh(Scene.geometry.box({ size: [1, 1, 1] }));

const envN = Number((globalThis as any).process?.env?.BENCH_CUBES ?? 1000);
const DEFAULT_N = Number.isFinite(envN) && envN > 0 ? Math.floor(envN) : 1000;

function makeWorld(n: number) {
  const world = World.create();
  world.use(Scene.defaults());

  const side = Math.max(1, Math.ceil(Math.cbrt(n)));
  const half = (side - 1) * 0.5;
  const spacing = 2.4;
  const camDist = side * spacing * 1.45 + 6.0;

  const camera = world.spawn(
    Scene.Transform(Scene.lookAt([0, 0, camDist], [0, 0, 0])),
    Scene.PerspectiveCamera({ fov: 50, near: 0.1, far: 500 }),
  );
  world.spawn(
    Scene.Transform({ rotation: Scene.aim([-0.5, -0.8, 0.6]) }),
    Scene.DirectionalLight({ illuminance: 60_000 }),
  );
  world.spawn(Scene.Volume(), Scene.Ambient({ illuminance: 12_000 }), Scene.Tonemap());

  for (let i = 0; i < n; i++) {
    const gx = i % side;
    const gy = Math.floor(i / side) % side;
    const gz = Math.floor(i / (side * side));
    const px = (gx - half) * spacing;
    const py = (gy - half) * spacing;
    const pz = (gz - half) * spacing;
    const wx = 0.6 + (i % 7) * 0.17;
    const wy = 0.8 + (i % 5) * 0.21;
    world.spawn(
      Scene.Transform({ position: [px, py, pz] }),
      Scene.Model({ mesh: boxMesh, material: Scene.standard, color: Scene.color(PALETTE[i & 7]) }),
      Spin({ wx, wy, ax: 0, ay: 0 }),
    );
  }

  let camT = 0;
  world.systems(
    World.system((w, dt) => {
      camT += dt;
      for (const row of w.query(Scene.Transform, Spin)) {
        const t = row.get(Scene.Transform);
        const s = row.get(Spin);
        s.ax += s.wx * dt;
        s.ay += s.wy * dt;
        const q = Math3D.Quat.fromEuler(s.ax, s.ay, 0);
        t.rotation.x = q[0];
        t.rotation.y = q[1];
        t.rotation.z = q[2];
        t.rotation.w = q[3];
      }
      const cEnt = w.entity(camera);
      const ct = cEnt.get(Scene.Transform);
      const ang = camT * 0.25;
      ct.position.x = Math.sin(ang) * camDist;
      ct.position.z = Math.cos(ang) * camDist;
      const look = Scene.lookAt([ct.position.x, 0, ct.position.z], [0, 0, 0]);
      if (look.rotation) {
        ct.rotation.x = look.rotation[0];
        ct.rotation.y = look.rotation[1];
        ct.rotation.z = look.rotation[2];
        ct.rotation.w = look.rotation[3];
      }
    }),
  );

  return { world, camera };
}

export default function CubesOne() {
  const [count, setCount] = useState(DEFAULT_N);
  const { world, camera } = useMemo(() => makeWorld(count), [count]);

  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", backgroundColor: "#0D121C" }}>
      <div
        style={{
          width: "100%",
          height: 48,
          paddingLeft: 12,
          paddingRight: 12,
          backgroundColor: "#141418",
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        }}
      >
        <span style={{ fontSize: 13, fontWeight: "700", color: "#FFFFFF", width: 155 }}>
          {`One 3D · ${count}`}
        </span>
        {[250, 1000, 2500, 5000].map((n) => (
          <button
            key={n}
            onClick={() => setCount(n)}
            style={{
              flex: 1,
              height: 32,
              backgroundColor: "#383842",
              borderRadius: 6,
              fontSize: 12,
              fontWeight: "600",
              color: "#FFFFFF",
            }}
          >
            {String(n)}
          </button>
        ))}
      </div>
      <div data-testid="cubes-canvas" style={{ flex: 1, width: "100%", position: "relative" }}>
        <Scene.View
          world={world}
          cameras={camera}
          quality={Scene.quality.medium}
          style={{ position: "absolute", inset: 0 }}
        />
      </div>
    </div>
  );
}
