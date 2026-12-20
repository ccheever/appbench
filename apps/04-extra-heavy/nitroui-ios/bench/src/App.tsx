import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, Image, List, createListDataSource, useSafeAreaInsets } from "nitro-ui-renderer";
import { ImageLoader } from "nitro-ui-renderer/hybrids";
import feedData from "./data/xheavy.json";

type XRow = {
  id: string; index: number; kind: string; badge: string;
  author: string; handle: string; avatar: string; minutesAgo: number;
  title: string; body: string; sub: string;
  img1: string; img2: string; img3: string; img4: string; ratio: number;
};

const ROWS = (feedData as { rows: XRow[] }).rows;
const loaderCache = new Map<string, ImageLoader>();
function getAssetLoader(resourceName: string): ImageLoader {
  let loader = loaderCache.get(resourceName);
  if (!loader) {
    loader = new ImageLoader(async () => ({ resourceName }), { allowCaching: true, decodeOnLoad: true });
    loaderCache.set(resourceName, loader);
  }
  return loader;
}

function ago(m: number) {
  return m < 60 ? `${Math.floor(m)}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

export function App() {
  const insets = useSafeAreaInsets();
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const dataSource = useMemo(() => {
    const ds = createListDataSource<{ xrow: XRow }>();
    ds.replaceData(ROWS.map((r) => ({ key: r.id, type: "xrow" as const, data: r })), false);
    return ds;
  }, []);

  const renderers = useMemo(() => ({
    xrow: (it: XRow) => (
    <View
      layout={{ paddingTop: 14, paddingBottom: 14, paddingLeft: 16, paddingRight: 16, flexDirection: "column", gap: 10 }}
      style={{ background: "#FFFFFF" }}
    >
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Image
          source={getAssetLoader(it.avatar)}
          resizeMode="cover"
          layout={{ width: 36, height: 36 }}
          style={{ cornerRadius: 18, background: "#F2F2F7" }}
        />
        <View layout={{ flex: 1, flexDirection: "column", gap: 2 }}>
          <Text style={{ fontSize: 15, fontWeight: "semibold", color: "#000000" }} numberOfLines={1}>{it.author}</Text>
          <Text style={{ fontSize: 13, color: "#8E8E93" }} numberOfLines={1}>{`${it.handle} · ${ago(it.minutesAgo)}`}</Text>
        </View>
        <Text style={{ fontSize: 11, fontWeight: "semibold", color: "#8E8E93" }}>{it.badge}</Text>
      </View>

      {it.title ? <Text style={{ fontSize: 15, fontWeight: "semibold", color: "#000000" }}>{it.title}</Text> : null}

      {(it.kind === "photo" || it.kind === "shader" || it.kind === "glass" || it.kind === "video" || it.kind === "map" || it.kind === "canvas") && it.img1 ? (
        <View layout={{ position: "relative", overflow: "hidden" }} style={{ cornerRadius: 12, background: "#F2F2F7" }}>
          <Image source={getAssetLoader(it.img1)} resizeMode="cover" layout={{ width: "100%", height: 260 }} />
          {(it.kind === "glass" || it.kind === "shader" || it.kind === "video") ? (
            <View
              layout={{ position: "absolute", left: 10, right: 10, bottom: 10, paddingTop: 8, paddingBottom: 8, paddingLeft: 12, paddingRight: 12 }}
              style={{ cornerRadius: 10, background: "#111827B8" }}
            >
              <Text style={{ fontSize: 13, fontWeight: "semibold", color: "#FFFFFF" }} numberOfLines={1}>{it.sub || it.title}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {(it.kind === "thumbs" || it.kind === "carousel" || it.kind === "filmstrip" || it.kind === "motion") ? (
        <View layout={{ flexDirection: "row", gap: 6 }}>
          {[it.img1, it.img2, it.img3, it.img4].filter(Boolean).map((im, idx) => (
            <Image key={idx} source={getAssetLoader(im)} resizeMode="cover" layout={{ flex: 1, height: 110 }} style={{ cornerRadius: 8, background: "#F2F2F7" }} />
          ))}
        </View>
      ) : null}

      {it.kind === "code" ? (
        <View layout={{ padding: 12 }} style={{ cornerRadius: 10, background: "#111827" }}>
          <Text style={{ fontSize: 12, color: "#E5E7EB" }}>{it.body}</Text>
        </View>
      ) : null}

      {it.kind === "typeface" ? (
        <View layout={{ padding: 16, flexDirection: "column", gap: 6 }} style={{ cornerRadius: 12, background: "#F2F2F7" }}>
          <Text style={{ fontSize: 20, fontWeight: "bold", color: "#000000" }}>{it.body}</Text>
          <Text style={{ fontSize: 12, color: "#636366" }}>{it.sub}</Text>
        </View>
      ) : null}

      {it.kind === "live" ? (
        <View layout={{ padding: 12, flexDirection: "column", gap: 4 }} style={{ cornerRadius: 12, background: "#EFF6FF" }}>
          <Text style={{ fontSize: 14, fontWeight: "semibold", color: "#1D4ED8" }}>{it.body}</Text>
          <Text style={{ fontSize: 12, color: "#3B82F6" }}>{it.sub}</Text>
        </View>
      ) : null}

      {it.kind === "inbox" ? (
        <View layout={{ padding: 12, flexDirection: "column", gap: 6 }} style={{ cornerRadius: 12, background: "#F2F2F7" }}>
          <Text style={{ fontSize: 12, fontWeight: "semibold", color: "#636366" }}>{it.sub}</Text>
          <Text style={{ fontSize: 13, color: "#1C1C1E" }}>{it.body}</Text>
        </View>
      ) : null}

      {it.kind !== "code" && it.kind !== "typeface" && it.kind !== "live" && it.kind !== "inbox" && it.body ? (
        <Text style={{ fontSize: 14, color: "#3C3C43" }}>{it.body}</Text>
      ) : null}

      <View layout={{ height: 1, marginTop: 4 }} style={{ background: "#E5E5EA" }} />
    </View>
  ),
  }), []);

  return (
    <View layout={{ flex: 1, paddingTop: insets.top, flexDirection: "column" }} style={{ background: "#FFFFFF" }}>
      <View
        layout={{ height: 44, paddingLeft: 16, paddingRight: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
        style={{ background: "#FFFFFF" }}
      >
        <Text style={{ fontSize: 17, fontWeight: "semibold", color: "#000000" }}>Extra Heavy</Text>
        <Text style={{ fontSize: 13, color: "#8E8E93" }}>{`Live: on · ${secs}s`}</Text>
      </View>
      <List
        dataSource={dataSource}
        renderers={renderers}
        estimatedItemSize={260}
        layout={{ flex: 1, width: "100%" }}
        style={{ background: "#FFFFFF" }}
      />
    </View>
  );
}
