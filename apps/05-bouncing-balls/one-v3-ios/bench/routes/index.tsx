import { useEffect, useRef, useState } from "react";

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

function initBalls(n: number, w: number, h: number): Ball[] {
  const next = makeLCG(49975);
  const out: Ball[] = [];
  for (let i = 0; i < n; i++) {
    const d = 28 + Math.floor(next() * 24);
    const x = next() * Math.max(1, w - d);
    const y = next() * Math.max(1, h - d);
    const spd = 90 + next() * 170;
    const ang = next() * Math.PI * 2;
    out.push({
      id: i,
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      d,
      color: PALETTE[i & 7],
    });
  }
  return out;
}

const envN = Number((globalThis as any).process?.env?.BENCH_BALLS ?? 250);
const DEFAULT_N = Number.isFinite(envN) && envN > 0 ? Math.floor(envN) : 250;

export default function BallsOne() {
  const [count, setCount] = useState(DEFAULT_N);
  const sizeRef = useRef({ w: 390, h: 740 });
  const [balls, setBalls] = useState<Ball[]>(() => initBalls(DEFAULT_N, 390, 740));
  const ballsRef = useRef<Ball[]>(balls);

  useEffect(() => {
    const arr = initBalls(count, sizeRef.current.w, sizeRef.current.h);
    ballsRef.current = arr;
    setBalls(arr);
  }, [count]);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const step = (ts: number) => {
      if (last > 0) {
        const dt = Math.min((ts - last) / 1000, 0.033);
        const { w, h } = sizeRef.current;
        const next = ballsRef.current.map((b) => {
          let nx = b.x + b.vx * dt;
          let ny = b.y + b.vy * dt;
          let vx = b.vx;
          let vy = b.vy;
          const maxX = Math.max(1, w - b.d);
          const maxY = Math.max(1, h - b.d);
          if (nx < 0) { nx = 0; vx = Math.abs(vx); }
          else if (nx > maxX) { nx = maxX; vx = -Math.abs(vx); }
          if (ny < 0) { ny = 0; vy = Math.abs(vy); }
          else if (ny > maxY) { ny = maxY; vy = -Math.abs(vy); }
          return { ...b, x: nx, y: ny, vx, vy };
        });
        ballsRef.current = next;
        setBalls(next);
      }
      last = ts;
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", backgroundColor: "#F7F7FA" }}>
      <div
        style={{
          width: "100%",
          height: 48,
          paddingLeft: 12,
          paddingRight: 12,
          backgroundColor: "#FFFFFF",
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        }}
      >
        <span style={{ fontSize: 14, fontWeight: "700", color: "#111827", width: 110 }}>
          {`One · ${count}`}
        </span>
        {[100, 250, 500, 1000, 2000].map((n) => (
          <button
            key={n}
            onClick={() => setCount(n)}
            style={{
              flex: 1,
              height: 32,
              backgroundColor: "#ECEEF2",
              borderRadius: 6,
              fontSize: 12,
              fontWeight: "600",
              color: "#111827",
            }}
          >
            {String(n)}
          </button>
        ))}
      </div>
      <div
        data-testid="arena"
        style={{ flex: 1, width: "100%", position: "relative", overflow: "hidden", backgroundColor: "#F7F7FA" }}
      >
        {balls.map((b) => (
          <div
            key={b.id}
            data-testid={b.id === 0 ? "ball-0" : undefined}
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
        ))}
      </div>
    </div>
  );
}
