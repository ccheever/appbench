import React, { useEffect, useRef, useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";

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

const DEFAULT_N = 250;

export default function App() {
  const [count, setCount] = useState(DEFAULT_N);
  const sizeRef = useRef({ w: 390, h: 740 });
  const [balls, setBalls] = useState<Ball[]>(() => initBalls(DEFAULT_N, 390, 740));
  const ballsRef = useRef<Ball[]>(balls);

  const rebuild = (n: number, w: number, h: number) => {
    const arr = initBalls(n, w, h);
    ballsRef.current = arr;
    setBalls(arr);
  };

  useEffect(() => {
    rebuild(count, sizeRef.current.w, sizeRef.current.h);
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
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>{`Expo · ${count}`}</Text>
        {[100, 250, 500, 1000, 2000].map((n) => (
          <Pressable key={n} onPress={() => setCount(n)} style={styles.btn}>
            <Text style={styles.btnText}>{String(n)}</Text>
          </Pressable>
        ))}
      </View>
      <View
        testID="arena"
        style={styles.arena}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width > 10 && height > 10 && (Math.abs(width - sizeRef.current.w) > 2 || Math.abs(height - sizeRef.current.h) > 2)) {
            sizeRef.current = { w: width, h: height };
            rebuild(count, width, height);
          }
        }}
      >
        {balls.map((b) => (
          <View
            key={b.id}
            testID={b.id === 0 ? "ball-0" : undefined}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: b.d,
              height: b.d,
              borderRadius: b.d * 0.5,
              backgroundColor: b.color,
              transform: [{ translateX: b.x }, { translateY: b.y }],
            }}
          />
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F7F7FA" },
  header: {
    height: 48,
    paddingHorizontal: 12,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  title: { fontSize: 14, fontWeight: "700", color: "#111827", width: 105 },
  btn: {
    flex: 1,
    height: 32,
    backgroundColor: "#ECEEF2",
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: { fontSize: 12, fontWeight: "600", color: "#111827" },
  arena: { flex: 1, overflow: "hidden", position: "relative", backgroundColor: "#F7F7FA" },
});
