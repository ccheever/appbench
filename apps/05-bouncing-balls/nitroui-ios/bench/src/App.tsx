import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TapGestureRecognizer, useSafeAreaInsets } from "nitro-ui-renderer";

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

function PresetButton({ label, onPress }: { label: string; onPress: () => void }) {
  const cbRef = useRef(onPress);
  cbRef.current = onPress;
  const gestures = useMemo(() => {
    const tap = new TapGestureRecognizer();
    tap.onTap = () => cbRef.current();
    return [tap];
  }, []);
  return (
    <View
      gestureRecognizers={gestures}
      layout={{ flex: 1, height: 32, alignItems: "center", justifyContent: "center" }}
      style={{ background: "#ECEEF2", cornerRadius: 6 }}
    >
      <Text style={{ fontSize: 12, fontWeight: "semibold", color: "#111827" }}>{label}</Text>
    </View>
  );
}

const DEFAULT_N = 250;

export function App() {
  const insets = useSafeAreaInsets();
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
    <View
      layout={{ flex: 1, paddingTop: insets.top, flexDirection: "column" }}
      style={{ background: "#F7F7FA" }}
    >
      <View
        layout={{
          height: 48,
          paddingLeft: 12,
          paddingRight: 12,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        }}
        style={{ background: "#FFFFFF" }}
      >
        <Text
          layout={{ width: 115 }}
          style={{ fontSize: 14, fontWeight: "bold", color: "#111827" }}
        >
          {`NitroUI · ${count}`}
        </Text>
        {[100, 250, 500, 1000, 2000].map((n) => (
          <PresetButton key={n} label={String(n)} onPress={() => setCount(n)} />
        ))}
      </View>
      <View
        layout={{ flex: 1, position: "relative", overflow: "hidden" }}
        style={{ background: "#F7F7FA" }}
      >
        {balls.map((b) => (
          <View
            key={b.id}
            layout={{ position: "absolute", left: 0, top: 0, width: b.d, height: b.d }}
            style={{
              cornerRadius: b.d * 0.5,
              background: b.color,
              translateX: b.x,
              translateY: b.y,
            }}
          />
        ))}
      </View>
    </View>
  );
}
