import React, { useMemo, useRef, useState } from "react";
import { View, Text, TapGestureRecognizer, useSafeAreaInsets } from "nitro-ui-renderer";
import { CubesMetalView } from "app-cubesmetal";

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
      style={{ background: "#383842", cornerRadius: 6 }}
    >
      <Text style={{ fontSize: 12, fontWeight: "semibold", color: "#FFFFFF" }}>{label}</Text>
    </View>
  );
}

export function App() {
  const insets = useSafeAreaInsets();
  const [count, setCount] = useState(1000);

  return (
    <View
      layout={{ flex: 1, paddingTop: insets.top, flexDirection: "column" }}
      style={{ background: "#0D121C" }}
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
        style={{ background: "#141418" }}
      >
        <Text
          layout={{ width: 155 }}
          style={{ fontSize: 13, fontWeight: "bold", color: "#FFFFFF" }}
        >
          {`NitroUI Metal · ${count}`}
        </Text>
        {[250, 1000, 2500, 5000].map((n) => (
          <PresetButton key={n} label={String(n)} onPress={() => setCount(n)} />
        ))}
      </View>
      <CubesMetalView
        cubeCount={count}
        layout={{ flex: 1 }}
      />
    </View>
  );
}
