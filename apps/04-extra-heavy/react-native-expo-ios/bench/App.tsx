import React, { useCallback, useEffect, useState } from "react";
import { SafeAreaView, StyleSheet, Text, View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { Image } from "expo-image";
import feedData from "./assets/xheavy.json";
import { IMAGES } from "./images";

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

export default function App() {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const renderItem = useCallback(({ item: it }: { item: XRow }) => (
    <View style={styles.row}>
      <View style={styles.hdr}>
        <Image source={IMAGES[it.avatar]} style={styles.avatar} contentFit="cover" />
        <View style={{ flex: 1 }}>
          <Text style={styles.author} numberOfLines={1}>{it.author}</Text>
          <Text style={styles.meta} numberOfLines={1}>{`${it.handle} · ${ago(it.minutesAgo)}`}</Text>
        </View>
        <Text style={styles.badge}>{it.badge}</Text>
      </View>

      {it.title ? <Text style={styles.title}>{it.title}</Text> : null}

      {(it.kind === "photo" || it.kind === "shader" || it.kind === "glass" || it.kind === "video" || it.kind === "map" || it.kind === "canvas") ? (
        <View style={styles.mediaBox}>
          <Image source={IMAGES[it.img1]} style={styles.photo} contentFit="cover" />
          {(it.kind === "glass" || it.kind === "shader" || it.kind === "video") ? (
            <View style={styles.overlay}>
              <Text style={styles.overlayText} numberOfLines={1}>{it.sub || it.title}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {(it.kind === "thumbs" || it.kind === "carousel" || it.kind === "filmstrip" || it.kind === "motion") ? (
        <View style={styles.strip}>
          {[it.img1, it.img2, it.img3, it.img4].filter(Boolean).map((im, idx) => (
            <Image key={idx} source={IMAGES[im]} style={styles.thumb} contentFit="cover" />
          ))}
        </View>
      ) : null}

      {it.kind === "code" ? (
        <View style={styles.codeBox}><Text style={styles.codeText}>{it.body}</Text></View>
      ) : null}

      {it.kind === "typeface" ? (
        <View style={styles.quoteBox}>
          <Text style={styles.quoteText}>{it.body}</Text>
          <Text style={styles.subText}>{it.sub}</Text>
        </View>
      ) : null}

      {it.kind === "live" ? (
        <View style={styles.liveBox}>
          <Text style={styles.liveTitle}>{it.body}</Text>
          <Text style={styles.liveSub}>{it.sub}</Text>
        </View>
      ) : null}

      {it.kind === "inbox" ? (
        <View style={styles.inboxBox}>
          <Text style={styles.subText}>{it.sub}</Text>
          <Text style={styles.bodyText}>{it.body}</Text>
        </View>
      ) : null}

      {it.kind !== "code" && it.kind !== "typeface" && it.kind !== "live" && it.kind !== "inbox" && it.body ? (
        <Text style={styles.bodyText}>{it.body}</Text>
      ) : null}
    </View>
  ), []);

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.topBar}>
        <Text style={styles.topTitle}>Extra Heavy</Text>
        <Text style={styles.topMeta}>{`Live: on · ${secs}s`}</Text>
      </View>
      <LegendList
        testID="xheavy-feed"
        data={ROWS}
        keyExtractor={(r) => r.id}
        renderItem={renderItem}
        estimatedItemSize={260}
        recycleItems
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF" },
  topBar: { height: 44, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 0.5, borderBottomColor: "#E5E5EA" },
  topTitle: { fontSize: 17, fontWeight: "600", color: "#000000" },
  topMeta: { fontSize: 13, color: "#8E8E93" },
  row: { paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 0.5, borderBottomColor: "#E5E5EA", backgroundColor: "#FFFFFF", gap: 10 },
  hdr: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: "#F2F2F7" },
  author: { fontSize: 15, fontWeight: "600", color: "#000000" },
  meta: { fontSize: 13, color: "#8E8E93" },
  badge: { fontSize: 11, fontWeight: "600", color: "#8E8E93" },
  title: { fontSize: 15, fontWeight: "600", color: "#000000" },
  mediaBox: { position: "relative", borderRadius: 12, overflow: "hidden", backgroundColor: "#F2F2F7" },
  photo: { width: "100%", height: 260 },
  overlay: { position: "absolute", left: 10, right: 10, bottom: 10, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: "#111827B8" },
  overlayText: { fontSize: 13, fontWeight: "600", color: "#FFFFFF" },
  strip: { flexDirection: "row", gap: 6 },
  thumb: { flex: 1, height: 110, borderRadius: 8, backgroundColor: "#F2F2F7" },
  codeBox: { padding: 12, borderRadius: 10, backgroundColor: "#111827" },
  codeText: { fontSize: 12, color: "#E5E7EB", fontFamily: "Menlo" },
  quoteBox: { padding: 16, borderRadius: 12, backgroundColor: "#F2F2F7", gap: 6 },
  quoteText: { fontSize: 20, fontWeight: "700", color: "#000000" },
  liveBox: { padding: 12, borderRadius: 12, backgroundColor: "#EFF6FF", gap: 4 },
  liveTitle: { fontSize: 14, fontWeight: "600", color: "#1D4ED8" },
  liveSub: { fontSize: 12, color: "#3B82F6" },
  inboxBox: { padding: 12, borderRadius: 12, backgroundColor: "#F2F2F7", gap: 6 },
  subText: { fontSize: 12, fontWeight: "600", color: "#636366" },
  bodyText: { fontSize: 14, color: "#3C3C43" },
});
