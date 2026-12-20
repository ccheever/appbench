import { useCallback, useEffect, useState } from "react";
import * as UI from "one/ui";
import feedData from "../assets/xheavy.json";
import { IMAGES } from "../assets/images";

type XRow = {
  id: string; index: number; kind: string; badge: string;
  author: string; handle: string; avatar: string; minutesAgo: number;
  title: string; body: string; sub: string;
  img1: string; img2: string; img3: string; img4: string; ratio: number;
};

const ROWS = (feedData as { rows: XRow[] }).rows;

function ago(m: number) {
  return m < 60 ? `${Math.floor(m)}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

export default function XHeavyOne() {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const itemKey = useCallback((r: XRow) => r.id, []);
  const prefetchItem = useCallback((r: XRow) => {
    const imgs: string[] = [];
    for (const k of [r.avatar, r.img1, r.img2, r.img3, r.img4]) {
      if (k && IMAGES[k]) imgs.push(IMAGES[k]);
    }
    return { images: imgs };
  }, []);

  const renderItem = useCallback((it: XRow) => (
    <div style={{ width: "100%", paddingTop: 14, paddingBottom: 14, paddingLeft: 16, paddingRight: 16, backgroundColor: "#FFFFFF", borderBottom: "1px solid #E5E5EA", display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 10 }}>
        <img src={IMAGES[it.avatar] ?? ""} style={{ width: 36, height: 36, borderRadius: 18, objectFit: "cover", backgroundColor: "#F2F2F7" }} />
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontSize: 15, fontWeight: "600", color: "#000000" }}>{it.author}</span>
          <span style={{ fontSize: 13, color: "#8E8E93" }}>{`${it.handle} · ${ago(it.minutesAgo)}`}</span>
        </div>
        <span style={{ fontSize: 11, fontWeight: "600", color: "#8E8E93" }}>{it.badge}</span>
      </div>

      {it.title ? <span style={{ fontSize: 15, fontWeight: "600", color: "#000000" }}>{it.title}</span> : null}

      {(it.kind === "photo" || it.kind === "shader" || it.kind === "glass" || it.kind === "video" || it.kind === "map" || it.kind === "canvas") ? (
        <div style={{ position: "relative", borderRadius: 12, overflow: "hidden", backgroundColor: "#F2F2F7" }}>
          <img src={IMAGES[it.img1] ?? ""} style={{ width: "100%", height: 260, objectFit: "cover" }} />
          {(it.kind === "glass" || it.kind === "shader" || it.kind === "video") ? (
            <div style={{ position: "absolute", left: 10, right: 10, bottom: 10, padding: "8px 12px", borderRadius: 10, backgroundColor: "#111827B8" }}>
              <span style={{ fontSize: 13, fontWeight: "600", color: "#FFFFFF" }}>{it.sub || it.title}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {(it.kind === "thumbs" || it.kind === "carousel" || it.kind === "filmstrip" || it.kind === "motion") ? (
        <div style={{ display: "flex", flexDirection: "row", gap: 6 }}>
          {[it.img1, it.img2, it.img3, it.img4].filter(Boolean).map((im, idx) => (
            <img key={idx} src={IMAGES[im] ?? ""} style={{ flex: 1, height: 110, borderRadius: 8, objectFit: "cover", backgroundColor: "#F2F2F7" }} />
          ))}
        </div>
      ) : null}

      {it.kind === "code" ? (
        <div style={{ padding: 12, borderRadius: 10, backgroundColor: "#111827" }}>
          <span style={{ fontSize: 12, color: "#E5E7EB", fontFamily: "monospace" }}>{it.body}</span>
        </div>
      ) : null}

      {it.kind === "typeface" ? (
        <div style={{ padding: 16, borderRadius: 12, backgroundColor: "#F2F2F7", display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 20, fontWeight: "700", color: "#000000" }}>{it.body}</span>
          <span style={{ fontSize: 12, color: "#636366" }}>{it.sub}</span>
        </div>
      ) : null}

      {it.kind === "live" ? (
        <div style={{ padding: 12, borderRadius: 12, backgroundColor: "#EFF6FF", display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 14, fontWeight: "600", color: "#1D4ED8" }}>{it.body}</span>
          <span style={{ fontSize: 12, color: "#3B82F6" }}>{it.sub}</span>
        </div>
      ) : null}

      {it.kind === "inbox" ? (
        <div style={{ padding: 12, borderRadius: 12, backgroundColor: "#F2F2F7", display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: "600", color: "#636366" }}>{it.sub}</span>
          <span style={{ fontSize: 13, color: "#1C1C1E" }}>{it.body}</span>
        </div>
      ) : null}

      {it.kind !== "code" && it.kind !== "typeface" && it.kind !== "live" && it.kind !== "inbox" && it.body ? (
        <span style={{ fontSize: 14, color: "#3C3C43" }}>{it.body}</span>
      ) : null}
    </div>
  ), []);

  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", backgroundColor: "#FFFFFF" }}>
      <div style={{ height: 44, paddingLeft: 16, paddingRight: 16, display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid #E5E5EA" }}>
        <span style={{ fontSize: 17, fontWeight: "600", color: "#000000" }}>Extra Heavy</span>
        <span style={{ fontSize: 13, color: "#8E8E93" }}>{`Live: on · ${secs}s`}</span>
      </div>
      <UI.VirtualList
        items={ROWS}
        itemKey={itemKey}
        estimatedRowHeight={260}
        overscan={6}
        prefetchItem={prefetchItem}
        renderItem={renderItem}
        style={{ flex: 1, minHeight: 0, width: "100%", backgroundColor: "#FFFFFF" }}
      />
    </div>
  );
}
