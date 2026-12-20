import { mount, signal, View, Text } from "nsh";

const PALETTE = [
  "#EF476F", "#F78C6B", "#FFD166", "#06D6A0",
  "#118AB2", "#8338EC", "#FF5CA8", "#3A86FF",
];

type Ball = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  d: number;
  color: string;
};

function makeLCG(seed = 49975) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const DEFAULT_N = 250;
const count = signal(DEFAULT_N);
const tickSig = signal(0);
let arenaW = 390;
let arenaH = 740;
let ballList: Ball[] = [];

function rebuild(n: number) {
  count.set(n);
  const next = makeLCG(49975);
  const arr: Ball[] = [];
  for (let i = 0; i < n; i++) {
    const d = 28 + Math.floor(next() * 24);
    const x = next() * Math.max(1, arenaW - d);
    const y = next() * Math.max(1, arenaH - d);
    const spd = 90 + next() * 170;
    const ang = next() * Math.PI * 2;
    arr.push({
      id: i,
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      d,
      color: PALETTE[i & 7],
    });
  }
  ballList = arr;
  tickSig.set(tickSig() + 1);
}

rebuild(DEFAULT_N);

let lastTs = 0;
function step(ts: number) {
  if (lastTs > 0) {
    const dt = Math.min((ts - lastTs) / 1000, 0.033);
    for (let i = 0; i < ballList.length; i++) {
      const b = ballList[i];
      let nx = b.x + b.vx * dt;
      let ny = b.y + b.vy * dt;
      const maxX = Math.max(1, arenaW - b.d);
      const maxY = Math.max(1, arenaH - b.d);
      if (nx < 0) { nx = 0; b.vx = Math.abs(b.vx); }
      else if (nx > maxX) { nx = maxX; b.vx = -Math.abs(b.vx); }
      if (ny < 0) { ny = 0; b.vy = Math.abs(b.vy); }
      else if (ny > maxY) { ny = maxY; b.vy = -Math.abs(b.vy); }
      b.x = nx;
      b.y = ny;
    }
    tickSig.set(tickSig() + 1);
  }
  lastTs = ts;
}
setInterval(() => step(Date.now()), 8);

function App() {
  return (
    <View style={{ width: "100%", height: "100%", backgroundColor: "#F7F7FA", flexDirection: "column" }}>
      <View
        style={{
          width: "100%",
          height: 48,
          paddingLeft: 12,
          paddingRight: 12,
          backgroundColor: "#FFFFFF",
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        }}
      >
        <Text style={{ fontSize: 14, fontWeight: "700", color: "#111827", width: 110 }}>
          {() => `NSH · ${count()}`}
        </Text>
        {[100, 250, 500, 1000, 2000].map((n) => (
          <View
            key={n}
            onPress={() => rebuild(n)}
            style={{
              flex: 1,
              height: 32,
              backgroundColor: "#ECEEF2",
              borderRadius: 6,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: "600", color: "#111827" }}>{String(n)}</Text>
          </View>
        ))}
      </View>
      <View
        testID="arena"
        style={{ flex: 1, width: "100%", position: "relative", overflow: "hidden", backgroundColor: "#F7F7FA" }}
      >
        {() => {
          tickSig();
          return ballList.map((b) => (
            <View
              key={b.id}
              style={{
                position: "absolute",
                left: b.x,
                top: b.y,
                width: b.d,
                height: b.d,
                borderRadius: b.d * 0.5,
                backgroundColor: b.color,
              }}
            />
          ));
        }}
      </View>
    </View>
  );
}

mount(App);
