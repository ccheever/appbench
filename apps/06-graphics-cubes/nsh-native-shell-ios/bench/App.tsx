import { mount, signal, View, Text, Canvas } from "nsh";

const PALETTE: [number, number, number][] = [
  [0xEF, 0x47, 0x6F], [0xF7, 0x8C, 0x6B], [0xFF, 0xD1, 0x66], [0x06, 0xD6, 0xA0],
  [0x11, 0x8A, 0xB2], [0x83, 0x38, 0xEC], [0xFF, 0x5C, 0xA8], [0x3A, 0x86, 0xFF],
];

type Cube = { ox: number; oy: number; oz: number; wx: number; wy: number; ci: number };

const VERTS: [number, number, number][] = [
  [-0.5,-0.5, 0.5], [ 0.5,-0.5, 0.5], [ 0.5, 0.5, 0.5], [-0.5, 0.5, 0.5],
  [-0.5,-0.5,-0.5], [ 0.5,-0.5,-0.5], [ 0.5, 0.5,-0.5], [-0.5, 0.5,-0.5],
];
const FACES: [number, number, number, number, [number, number, number]][] = [
  [0,1,2,3, [0,0,1]], [5,4,7,6, [0,0,-1]],
  [1,5,6,2, [1,0,0]], [4,0,3,7, [-1,0,0]],
  [3,2,6,7, [0,1,0]], [4,5,1,0, [0,-1,0]],
];

function makeCubes(n: number): Cube[] {
  const side = Math.max(1, Math.ceil(Math.cbrt(n)));
  const half = (side - 1) * 0.5;
  const out: Cube[] = [];
  for (let i = 0; i < n; i++) {
    const gx = i % side;
    const gy = Math.floor(i / side) % side;
    const gz = Math.floor(i / (side * side));
    out.push({
      ox: (gx - half) * 2.4,
      oy: (gy - half) * 2.4,
      oz: (gz - half) * 2.4,
      wx: 0.6 + (i % 7) * 0.17,
      wy: 0.8 + (i % 5) * 0.21,
      ci: i & 7,
    });
  }
  return out;
}

const count = signal(1000);
const timeSig = signal(0);
let cubes = makeCubes(1000);
let startTs = 0;

function tick(ts: number) {
  if (!startTs) startTs = ts;
  timeSig.set((ts - startTs) / 1000);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

function App() {
  return (
    <View style={{ width: "100%", height: "100%", backgroundColor: "#0D121C", flexDirection: "column" }}>
      <View style={{ width: "100%", height: 48, paddingLeft: 12, paddingRight: 12, backgroundColor: "#141418", flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text style={{ fontSize: 13, fontWeight: "700", color: "#FFFFFF", width: 155 }}>
          {() => `NSH Canvas · ${count()}`}
        </Text>
        {[250, 1000, 2500, 5000].map((n) => (
          <View
            key={n}
            onPress={() => { cubes = makeCubes(n); count.set(n); }}
            style={{ flex: 1, height: 32, backgroundColor: "#383842", borderRadius: 6, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 12, fontWeight: "600", color: "#FFFFFF" }}>{String(n)}</Text>
          </View>
        ))}
      </View>
      <Canvas
        testID="cubes-canvas"
        style={{ flex: 1, width: "100%" }}
        draw={(cx, size) => {
          const t = timeSig();
          const n = count();
          const w = size.width;
          const h = size.height;
          cx.fillStyle = "#0D121C";
          cx.fillRect(0, 0, w, h);

          const side = Math.max(1, Math.ceil(Math.cbrt(n)));
          const camDist = side * 2.4 * 1.45 + 6.0;
          const focal = h / (2 * Math.tan((50 * Math.PI) / 360));
          const cCam = Math.cos(t * 0.25), sCam = Math.sin(t * 0.25);

          // Project and painter-sort visible faces
          const quads: { z: number; x0: number; y0: number; x1: number; y1: number; x2: number; y2: number; x3: number; y3: number; col: string }[] = [];
          const px = new Float32Array(8), py = new Float32Array(8), pz = new Float32Array(8);

          for (let i = 0; i < cubes.length; i++) {
            const c = cubes[i];
            const ax = t * c.wx, ay = t * c.wy;
            const cxr = Math.cos(ax), sxr = Math.sin(ax);
            const cyr = Math.cos(ay), syr = Math.sin(ay);
            const [br, bg, bb] = PALETTE[c.ci];

            for (let v = 0; v < 8; v++) {
              const [vx, vy, vz] = VERTS[v];
              const y1 = vy * cxr - vz * sxr;
              const z1 = vy * sxr + vz * cxr;
              const x2 = vx * cyr + z1 * syr + c.ox;
              const z2 = -vx * syr + z1 * cyr + c.oz;
              const y2 = y1 + c.oy;
              const rx = x2 * cCam + z2 * sCam;
              const rz = -x2 * sCam + z2 * cCam + camDist;
              const inv = focal / Math.max(0.5, rz);
              px[v] = w * 0.5 + rx * inv;
              py[v] = h * 0.5 - y2 * inv;
              pz[v] = rz;
            }
            for (let f = 0; f < 6; f++) {
              const [i0, i1, i2, i3, nm] = FACES[f];
              const ny1 = nm[1] * cxr - nm[2] * sxr;
              const nz1 = nm[1] * sxr + nm[2] * cxr;
              const nx2 = nm[0] * cyr + nz1 * syr;
              const nz2 = -nm[0] * syr + nz1 * cyr;
              const rnx = nx2 * cCam + nz2 * sCam;
              const rnz = -nx2 * sCam + nz2 * cCam;
              if (rnz >= 0) continue;
              const ndl = Math.max(0, rnx * 0.447 + ny1 * 0.715 - rnz * 0.537);
              const shade = 0.25 + 0.75 * ndl;
              const z = (pz[i0] + pz[i1] + pz[i2] + pz[i3]) * 0.25;
              quads.push({
                z,
                x0: px[i0], y0: py[i0], x1: px[i1], y1: py[i1],
                x2: px[i2], y2: py[i2], x3: px[i3], y3: py[i3],
                col: `rgb(${Math.round(br * shade)},${Math.round(bg * shade)},${Math.round(bb * shade)})`,
              });
            }
          }
          quads.sort((a, b) => b.z - a.z);
          for (let q = 0; q < quads.length; q++) {
            const d = quads[q];
            cx.fillStyle = d.col;
            cx.beginPath();
            cx.moveTo(d.x0, d.y0);
            cx.lineTo(d.x1, d.y1);
            cx.lineTo(d.x2, d.y2);
            cx.lineTo(d.x3, d.y3);
            cx.closePath();
            cx.fill();
          }
        }}
      />
    </View>
  );
}

mount(App);
