import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  Image,
  List,
  createListDataSource,
  TapGestureRecognizer,
  useSafeAreaInsets,
} from "nitro-ui-renderer";
import { ImageLoader } from "nitro-ui-renderer/hybrids";
import feedData from "./data/messages.json";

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

// Shared ImageLoader cache per bundled resourceName so NitroUI caches decoded representations natively.
const loaderCache = new Map<string, ImageLoader>();
function getAssetLoader(resourceName: string): ImageLoader {
  let loader = loaderCache.get(resourceName);
  if (!loader) {
    loader = new ImageLoader(async () => ({ resourceName }), {
      allowCaching: true,
      decodeOnLoad: true,
    });
    loaderCache.set(resourceName, loader);
  }
  return loader;
}

function ago(minutes: number): string {
  if (minutes < 60) return `${Math.floor(minutes)}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

function ReactionChip({
  emoji,
  count,
  onPress,
}: {
  emoji: string;
  count: number;
  onPress: () => void;
}) {
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const recognizers = useMemo(() => {
    const tap = new TapGestureRecognizer();
    tap.onTap = () => onPressRef.current();
    return [tap];
  }, []);
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        height: 28,
        paddingHorizontal: 10,
      }}
      style={{ background: "#F2F2F7", cornerRadius: 14 }}
    >
      <Text fontSize={14}>{emoji}</Text>
      <Text fontSize={13} fontWeight="semibold" color="#3C3C43">
        {String(count)}
      </Text>
    </View>
  );
}

const MessageRow = React.memo(function MessageRow({
  m,
  bumps,
  onReact,
}: {
  m: Message;
  bumps: Record<string, number>;
  onReact: (mid: string, emoji: string) => void;
}) {
  return (
    <View layout={{ flexDirection: "column", width: "100%" }} style={{ background: "#ffffff" }}>
      <View
        layout={{
          flexDirection: "row",
          paddingVertical: 12,
          paddingHorizontal: 16,
          gap: 12,
          alignItems: "flex-start",
          width: "100%",
        }}
      >
        <Image
          image={getAssetLoader(m.avatar)}
          recyclingKey={m.avatar}
          resizeMode="cover"
          layout={{ width: 40, height: 40, flexShrink: 0 }}
          style={{ cornerRadius: 20, background: "#E5E5EA" }}
        />
        <View layout={{ flex: 1, minWidth: 0, flexDirection: "column" }}>
          <View layout={{ flexDirection: "row", alignItems: "baseline", gap: 6, width: "100%" }}>
            <Text
              fontSize={15}
              fontWeight="semibold"
              color="#000000"
              numberOfLines={1}
              ellipsizeMode="tail"
              layout={{ flexShrink: 1, minWidth: 0 }}
            >
              {m.author}
            </Text>
            <Text fontSize={13} color="#8E8E93" numberOfLines={1} layout={{ flexShrink: 0 }}>
              {ago(m.minutesAgo)}
            </Text>
          </View>

          {m.quote ? (
            <View
              layout={{
                marginTop: 6,
                width: "100%",
                padding: 8,
                flexDirection: "row",
                gap: 8,
              }}
              style={{ background: "#F2F2F7", cornerRadius: 8 }}
            >
              <View
                layout={{ width: 3, alignSelf: "stretch" }}
                style={{ background: "#C7C7CC", cornerRadius: 1.5 }}
              />
              <View layout={{ flex: 1, minWidth: 0, flexDirection: "column" }}>
                <Text fontSize={13} fontWeight="semibold" color="#3C3C43">
                  {m.quote.author}
                </Text>
                <Text fontSize={13} color="#3C3C43" numberOfLines={2} ellipsizeMode="tail">
                  {m.quote.excerpt}
                </Text>
              </View>
            </View>
          ) : null}

          <Text fontSize={16} color="#000000" layout={{ marginTop: 6 }}>
            {m.body}
          </Text>

          {m.photos ? (
            <View
              layout={{ marginTop: 8, width: "100%", flexDirection: "column", overflow: "hidden" }}
              style={{ cornerRadius: 12 }}
            >
              {m.photos.n === 1 ? (
                <Image
                  image={getAssetLoader(m.photos.a)}
                  recyclingKey={m.photos.a}
                  resizeMode="cover"
                  layout={{ width: "100%", height: 200 }}
                  style={{ background: "#E5E5EA", cornerRadius: 12 }}
                />
              ) : (
                <View layout={{ flexDirection: "row", gap: 4, width: "100%" }}>
                  <Image
                    image={getAssetLoader(m.photos.a)}
                    recyclingKey={m.photos.a}
                    resizeMode="cover"
                    layout={{ flex: 1, height: 160 }}
                    style={{ background: "#E5E5EA", cornerRadius: 8 }}
                  />
                  <Image
                    image={getAssetLoader(m.photos.b)}
                    recyclingKey={m.photos.b}
                    resizeMode="cover"
                    layout={{ flex: 1, height: 160 }}
                    style={{ background: "#E5E5EA", cornerRadius: 8 }}
                  />
                </View>
              )}
            </View>
          ) : null}

          {m.link ? (
            <View
              layout={{
                marginTop: 8,
                width: "100%",
                flexDirection: "column",
                overflow: "hidden",
                borderWidth: 0.5,
              }}
              style={{
                borderColor: "#D1D1D6",
                cornerRadius: 12,
              }}
            >
              <Image
                image={getAssetLoader(m.link.thumb)}
                recyclingKey={m.link.thumb}
                resizeMode="cover"
                layout={{ width: "100%", height: 140 }}
                style={{ background: "#E5E5EA" }}
              />
              <View layout={{ padding: 10, flexDirection: "column" }}>
                <Text fontSize={12} color="#8E8E93">
                  {m.link.site}
                </Text>
                <Text
                  fontSize={15}
                  fontWeight="semibold"
                  color="#000000"
                  numberOfLines={2}
                  ellipsizeMode="tail"
                >
                  {m.link.title}
                </Text>
                <Text fontSize={13} color="#3C3C43" numberOfLines={2} ellipsizeMode="tail">
                  {m.link.description}
                </Text>
              </View>
            </View>
          ) : null}

          {m.reactions.length > 0 ? (
            <View layout={{ marginTop: 8, flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {m.reactions.map((r) => (
                <ReactionChip
                  key={r.emoji}
                  emoji={r.emoji}
                  count={r.count + (bumps[`${m.id}:${r.emoji}`] ?? 0)}
                  onPress={() => onReact(m.id, r.emoji)}
                />
              ))}
            </View>
          ) : null}
        </View>
      </View>
      <View
        layout={{ height: 0.5, marginLeft: 68, alignSelf: "stretch" }}
        style={{ background: "#E5E5EA" }}
      />
    </View>
  );
});

type RowTypes = { msg: Message };

export function App() {
  const insets = useSafeAreaInsets();
  const [bumps, setBumps] = useState<Record<string, number>>({});

  const onReact = useCallback((mid: string, emoji: string) => {
    const key = `${mid}:${emoji}`;
    setBumps((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
  }, []);

  const dataSource = useMemo(() => {
    const ds = createListDataSource<RowTypes>();
    ds.replaceData(
      ROWS.map((m) => ({ key: m.id, type: "msg" as const, data: m })),
      false,
    );
    return ds;
  }, []);

  const renderers = useMemo(
    () => ({
      msg: ({ item }: { item: { data: Message } }) => (
        <MessageRow m={item.data} bumps={bumps} onReact={onReact} />
      ),
    }),
    [bumps, onReact],
  );

  return (
    <View
      layout={{ flex: 1, flexDirection: "column", paddingTop: insets.top }}
      style={{ background: "#ffffff" }}
    >
      <View
        layout={{
          height: 48,
          paddingHorizontal: 16,
          flexDirection: "row",
          alignItems: "center",
        }}
        style={{ background: "#ffffff" }}
      >
        <Text fontSize={17} fontWeight="semibold" color="#000000" layout={{ flex: 1 }}>
          Heavy list (NitroUI)
        </Text>
        <Text fontSize={13} color="#8E8E93">
          {`${ROWS.length} messages`}
        </Text>
      </View>
      <View layout={{ height: 0.5, width: "100%" }} style={{ background: "#E5E5EA" }} />
      <List
        dataSource={dataSource}
        renderers={renderers}
        estimatedItemSize={220}
        layout={{ flex: 1, width: "100%" }}
        style={{ background: "#ffffff" }}
      />
    </View>
  );
}
export default App;
