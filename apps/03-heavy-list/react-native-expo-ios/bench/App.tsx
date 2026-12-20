import React, { memo, useCallback, useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { Image } from "expo-image";
import feedData from "./data/messages.json";
import { IMAGES } from "./images";

type Quote = { author: string; excerpt: string };
type Photos = { n: number; ratio: number; a: string; b: string; c: string; d: string };
type LinkCard = { site: string; title: string; description: string; thumb: string };
type Reaction = { emoji: string; count: number };
type Message = {
  id: string;
  author: string;
  avatar: string;
  minutesAgo: number;
  body: string;
  quote: Quote | null;
  photos: Photos | null;
  link: LinkCard | null;
  reactions: Reaction[];
};

const ROWS = (feedData as { rows: Message[] }).rows;

function ago(minutes: number): string {
  if (minutes < 60) return `${Math.floor(minutes)}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

const MessageRow = memo(function MessageRow({
  m,
  bumps,
  onReact,
}: {
  m: Message;
  bumps: Record<string, number>;
  onReact: (mid: string, emoji: string) => void;
}) {
  return (
    <View style={styles.rowOuter}>
      <View style={styles.rowInner}>
        <Image
          source={IMAGES[m.avatar]}
          recyclingKey={m.avatar}
          contentFit="cover"
          style={styles.avatar}
        />
        <View style={styles.col}>
          <View style={styles.headerLine}>
            <Text numberOfLines={1} style={styles.author}>
              {m.author}
            </Text>
            <Text numberOfLines={1} style={styles.time}>
              {ago(m.minutesAgo)}
            </Text>
          </View>

          {m.quote ? (
            <View style={styles.quote}>
              <Text style={styles.quoteAuthor}>{m.quote.author}</Text>
              <Text numberOfLines={2} style={styles.quoteExcerpt}>
                {m.quote.excerpt}
              </Text>
            </View>
          ) : null}

          <Text style={styles.body}>{m.body}</Text>

          {m.photos ? (
            <View style={styles.photoWrap}>
              {m.photos.n === 1 ? (
                <Image
                  source={IMAGES[m.photos.a]}
                  recyclingKey={m.photos.a}
                  contentFit="cover"
                  style={styles.photoSingle}
                />
              ) : (
                <View style={styles.photoRow}>
                  <Image
                    source={IMAGES[m.photos.a]}
                    recyclingKey={m.photos.a}
                    contentFit="cover"
                    style={styles.photoHalf}
                  />
                  <Image
                    source={IMAGES[m.photos.b]}
                    recyclingKey={m.photos.b}
                    contentFit="cover"
                    style={styles.photoHalf}
                  />
                </View>
              )}
            </View>
          ) : null}

          {m.link ? (
            <View style={styles.linkCard}>
              <Image
                source={IMAGES[m.link.thumb]}
                recyclingKey={m.link.thumb}
                contentFit="cover"
                style={styles.linkThumb}
              />
              <View style={styles.linkBody}>
                <Text style={styles.linkSite}>{m.link.site}</Text>
                <Text numberOfLines={2} style={styles.linkTitle}>
                  {m.link.title}
                </Text>
                <Text numberOfLines={2} style={styles.linkDesc}>
                  {m.link.description}
                </Text>
              </View>
            </View>
          ) : null}

          {m.reactions.length > 0 ? (
            <View style={styles.reactions}>
              {m.reactions.map((r) => (
                <Pressable
                  key={r.emoji}
                  onPress={() => onReact(m.id, r.emoji)}
                  style={styles.chip}
                >
                  <Text style={styles.chipEmoji}>{r.emoji}</Text>
                  <Text style={styles.chipCount}>
                    {r.count + (bumps[`${m.id}:${r.emoji}`] ?? 0)}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </View>
      <View style={styles.sep} />
    </View>
  );
});

export default function App() {
  const [bumps, setBumps] = useState<Record<string, number>>({});

  const onReact = useCallback((mid: string, emoji: string) => {
    const k = `${mid}:${emoji}`;
    setBumps((prev) => ({ ...prev, [k]: (prev[k] ?? 0) + 1 }));
  }, []);

  const keyExtractor = useCallback((m: Message) => m.id, []);

  const renderItem = useCallback(
    ({ item }: { item: Message }) => <MessageRow m={item} bumps={bumps} onReact={onReact} />,
    [bumps, onReact],
  );

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.topBar}>
        <Text style={styles.topTitle}>Heavy list (Expo)</Text>
        <Text style={styles.topCount}>{`${ROWS.length} messages`}</Text>
      </View>
      <LegendList
        data={ROWS}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        estimatedItemSize={220}
        recycleItems
        style={styles.list}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#ffffff" },
  topBar: {
    height: 48,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 0.5,
    borderBottomColor: "#E5E5EA",
    backgroundColor: "#ffffff",
  },
  topTitle: { flex: 1, fontSize: 17, fontWeight: "600", color: "#000000" },
  topCount: { fontSize: 13, color: "#8E8E93" },
  list: { flex: 1, backgroundColor: "#ffffff" },
  rowOuter: { width: "100%", backgroundColor: "#ffffff" },
  rowInner: {
    width: "100%",
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: "row",
    gap: 12,
    alignItems: "flex-start",
  },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#E5E5EA" },
  col: { flex: 1, minWidth: 0 },
  headerLine: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  author: { flexShrink: 1, fontSize: 15, fontWeight: "600", color: "#000000" },
  time: { flexShrink: 0, fontSize: 13, color: "#8E8E93" },
  quote: {
    marginTop: 6,
    padding: 8,
    borderLeftWidth: 3,
    borderLeftColor: "#C7C7CC",
    borderRadius: 8,
    backgroundColor: "#F2F2F7",
  },
  quoteAuthor: { fontSize: 13, fontWeight: "600", color: "#3C3C43" },
  quoteExcerpt: { fontSize: 13, color: "#3C3C43" },
  body: { marginTop: 6, fontSize: 16, color: "#000000" },
  photoWrap: { marginTop: 8, borderRadius: 12, overflow: "hidden" },
  photoSingle: { width: "100%", height: 200, backgroundColor: "#E5E5EA" },
  photoRow: { flexDirection: "row", gap: 4 },
  photoHalf: { flex: 1, height: 160, backgroundColor: "#E5E5EA" },
  linkCard: {
    marginTop: 8,
    borderWidth: 0.5,
    borderColor: "#D1D1D6",
    borderRadius: 12,
    overflow: "hidden",
  },
  linkThumb: { width: "100%", height: 140, backgroundColor: "#E5E5EA" },
  linkBody: { padding: 10 },
  linkSite: { fontSize: 12, color: "#8E8E93" },
  linkTitle: { fontSize: 15, fontWeight: "600", color: "#000000" },
  linkDesc: { fontSize: 13, color: "#3C3C43" },
  reactions: { marginTop: 8, flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: "#F2F2F7",
  },
  chipEmoji: { fontSize: 14 },
  chipCount: { fontSize: 13, fontWeight: "600", color: "#3C3C43" },
  sep: { height: 0.5, marginLeft: 68, backgroundColor: "#E5E5EA" },
});
