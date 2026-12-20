import { mount, signal, View, Text, Image, List } from "nsh";
import feedData from "./assets/xheavy.json";
import { IMAGES } from "./assets/images";

type XRow = {
  id: string; index: number; kind: string; badge: string;
  author: string; handle: string; avatar: string; minutesAgo: number;
  title: string; body: string; sub: string;
  img1: string; img2: string; img3: string; img4: string; ratio: number;
};

const ROWS: XRow[] = (feedData as any).rows;
const secs = signal(0);
setInterval(() => secs.set(secs() + 1), 1000);

function ago(m: number) {
  return m < 60 ? `${Math.floor(m)}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

function RowView(props: { row: () => XRow }) {
  const r = props.row;
  return (
    <View style={{ width: "100%", paddingTop: 14, paddingBottom: 14, paddingLeft: 16, paddingRight: 16, backgroundColor: "#FFFFFF", borderBottomWidth: 1, borderBottomColor: "#E5E5EA", flexDirection: "column", gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Image source={() => IMAGES[r().avatar] ?? ""} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: "#F2F2F7" }} />
        <View style={{ flex: 1, flexDirection: "column", gap: 2 }}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: "#000000" }}>{() => r().author}</Text>
          <Text style={{ fontSize: 13, color: "#8E8E93" }}>{() => `${r().handle} · ${ago(r().minutesAgo)}`}</Text>
        </View>
        <Text style={{ fontSize: 11, fontWeight: "600", color: "#8E8E93" }}>{() => r().badge}</Text>
      </View>

      {() => r().title ? <Text style={{ fontSize: 15, fontWeight: "600", color: "#000000" }}>{r().title}</Text> : null}

      {() => {
        const it = r();
        if (it.kind === "photo" || it.kind === "shader" || it.kind === "glass" || it.kind === "video" || it.kind === "map" || it.kind === "canvas") {
          return (
            <View style={{ position: "relative", borderRadius: 12, overflow: "hidden", backgroundColor: "#F2F2F7" }}>
              <Image source={IMAGES[it.img1] ?? ""} style={{ width: "100%", height: 260 }} />
              {(it.kind === "glass" || it.kind === "shader" || it.kind === "video") ? (
                <View style={{ position: "absolute", left: 10, right: 10, bottom: 10, paddingTop: 8, paddingBottom: 8, paddingLeft: 12, paddingRight: 12, borderRadius: 10, backgroundColor: "#111827B8" }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: "#FFFFFF" }}>{it.sub || it.title}</Text>
                </View>
              ) : null}
            </View>
          );
        }
        if (it.kind === "thumbs" || it.kind === "carousel" || it.kind === "filmstrip" || it.kind === "motion") {
          const imgs = [it.img1, it.img2, it.img3, it.img4].filter(Boolean);
          return (
            <View style={{ flexDirection: "row", gap: 6 }}>
              {imgs.map((im, idx) => (
                <Image key={idx} source={IMAGES[im] ?? ""} style={{ flex: 1, height: 110, borderRadius: 8, backgroundColor: "#F2F2F7" }} />
              ))}
            </View>
          );
        }
        if (it.kind === "code") {
          return (
            <View style={{ padding: 12, borderRadius: 10, backgroundColor: "#111827" }}>
              <Text style={{ fontSize: 12, color: "#E5E7EB" }}>{it.body}</Text>
            </View>
          );
        }
        if (it.kind === "typeface") {
          return (
            <View style={{ padding: 16, borderRadius: 12, backgroundColor: "#F2F2F7", gap: 6 }}>
              <Text style={{ fontSize: 20, fontWeight: "700", color: "#000000" }}>{it.body}</Text>
              <Text style={{ fontSize: 12, color: "#636366" }}>{it.sub}</Text>
            </View>
          );
        }
        if (it.kind === "live") {
          return (
            <View style={{ padding: 12, borderRadius: 12, backgroundColor: "#EFF6FF", gap: 4 }}>
              <Text style={{ fontSize: 14, fontWeight: "600", color: "#1D4ED8" }}>{() => `${it.body} · live +${secs()}s`}</Text>
              <Text style={{ fontSize: 12, color: "#3B82F6" }}>{it.sub}</Text>
            </View>
          );
        }
        if (it.kind === "inbox") {
          return (
            <View style={{ padding: 12, borderRadius: 12, backgroundColor: "#F2F2F7", gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: "#636366" }}>{it.sub}</Text>
              <Text style={{ fontSize: 13, color: "#1C1C1E" }}>{it.body}</Text>
            </View>
          );
        }
        return null;
      }}

      {() => {
        const it = r();
        if (it.kind !== "code" && it.kind !== "typeface" && it.kind !== "live" && it.kind !== "inbox" && it.body) {
          return <Text style={{ fontSize: 14, color: "#3C3C43" }}>{it.body}</Text>;
        }
        return null;
      }}
    </View>
  );
}

function App() {
  return (
    <View style={{ width: "100%", height: "100%", backgroundColor: "#FFFFFF", flexDirection: "column" }}>
      <View style={{ height: 44, paddingLeft: 16, paddingRight: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#E5E5EA" }}>
        <Text style={{ fontSize: 17, fontWeight: "600", color: "#000000" }}>Extra Heavy</Text>
        <Text style={{ fontSize: 13, color: "#8E8E93" }}>{() => `Live: on · ${secs()}s`}</Text>
      </View>
      <List
        testID="xheavy-feed"
        each={ROWS}
        key={(item) => item.id}
        estimatedItemSize={260}
        style={{ flex: 1, width: "100%" }}
      >
        {(item) => <RowView row={item} />}
      </List>
    </View>
  );
}

mount(App);
