import { mount, signal, View, Text, Image, List } from "nsh";
import feedData from "./assets/messages.json";
import { IMAGES } from "./assets/images";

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

const ROWS: Message[] = (feedData as any).rows;
const bumpKey = signal("");
const bumpCount = signal(0);

function ago(minutes: number): string {
  if (minutes < 60) return `${Math.floor(minutes)}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

function react(mid: string, emoji: string) {
  const k = `${mid}:${emoji}`;
  if (bumpKey() === k) {
    bumpCount.set(bumpCount() + 1);
  } else {
    bumpKey.set(k);
    bumpCount.set(1);
  }
}

function RowView(props: { message: () => Message }) {
  const m = props.message;
  return (
    <View style={{ width: "100%", backgroundColor: "#ffffff", flexDirection: "column" }}>
      <View
        style={{
          width: "100%",
          paddingTop: 12,
          paddingBottom: 12,
          paddingLeft: 16,
          paddingRight: 16,
          flexDirection: "row",
          gap: 12,
          alignItems: "flex-start",
        }}
      >
        <Image
          src={() => IMAGES[m().avatar]}
          objectFit="cover"
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: "#E5E5EA",
            flexShrink: 0,
          }}
        />
        <View style={{ flex: 1, minWidth: 0, flexDirection: "column" }}>
          <View style={{ width: "100%", flexDirection: "row", alignItems: "baseline", gap: 6 }}>
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                fontSize: 15,
                fontWeight: "600",
                color: "#000000",
              }}
            >
              {() => m().author}
            </Text>
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 0,
                fontSize: 13,
                color: "#8E8E93",
              }}
            >
              {() => ago(m().minutesAgo)}
            </Text>
          </View>

          {() => {
            const q = m().quote;
            if (!q) return null;
            return (
              <View
                style={{
                  marginTop: 6,
                  width: "100%",
                  padding: 8,
                  borderLeftWidth: 3,
                  borderLeftColor: "#C7C7CC",
                  borderRadius: 8,
                  backgroundColor: "#F2F2F7",
                  flexDirection: "column",
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: "600", color: "#3C3C43" }}>
                  {q.author}
                </Text>
                <Text numberOfLines={2} style={{ fontSize: 13, color: "#3C3C43" }}>
                  {q.excerpt}
                </Text>
              </View>
            );
          }}

          <Text style={{ marginTop: 6, fontSize: 16, color: "#000000" }}>{() => m().body}</Text>

          {() => {
            const ph = m().photos;
            if (!ph) return null;
            return (
              <View
                style={{
                  marginTop: 8,
                  width: "100%",
                  borderRadius: 12,
                  overflow: "hidden",
                  flexDirection: "column",
                }}
              >
                {ph.n === 1 ? (
                  <Image
                    src={IMAGES[ph.a]}
                    objectFit="cover"
                    style={{ width: "100%", height: 200, backgroundColor: "#E5E5EA" }}
                  />
                ) : (
                  <View style={{ width: "100%", flexDirection: "row", gap: 4 }}>
                    <Image
                      src={IMAGES[ph.a]}
                      objectFit="cover"
                      style={{ flex: 1, height: 160, backgroundColor: "#E5E5EA" }}
                    />
                    <Image
                      src={IMAGES[ph.b]}
                      objectFit="cover"
                      style={{ flex: 1, height: 160, backgroundColor: "#E5E5EA" }}
                    />
                  </View>
                )}
              </View>
            );
          }}

          {() => {
            const l = m().link;
            if (!l) return null;
            return (
              <View
                style={{
                  marginTop: 8,
                  width: "100%",
                  borderWidth: 0.5,
                  borderColor: "#D1D1D6",
                  borderRadius: 12,
                  overflow: "hidden",
                  flexDirection: "column",
                }}
              >
                <Image
                  src={IMAGES[l.thumb]}
                  objectFit="cover"
                  style={{ width: "100%", height: 140, backgroundColor: "#E5E5EA" }}
                />
                <View style={{ padding: 10, flexDirection: "column" }}>
                  <Text style={{ fontSize: 12, color: "#8E8E93" }}>{l.site}</Text>
                  <Text numberOfLines={2} style={{ fontSize: 15, fontWeight: "600", color: "#000000" }}>
                    {l.title}
                  </Text>
                  <Text numberOfLines={2} style={{ fontSize: 13, color: "#3C3C43" }}>
                    {l.description}
                  </Text>
                </View>
              </View>
            );
          }}

          {() => {
            const rx = m().reactions;
            if (!rx || rx.length === 0) return null;
            const id = m().id;
            return (
              <View
                style={{
                  marginTop: 8,
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 6,
                }}
              >
                {rx.map((r) => (
                  <View
                    onPress={() => react(id, r.emoji)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 4,
                      height: 28,
                      paddingLeft: 10,
                      paddingRight: 10,
                      borderRadius: 14,
                      backgroundColor: "#F2F2F7",
                    }}
                  >
                    <Text style={{ fontSize: 14 }}>{r.emoji}</Text>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: "#3C3C43" }}>
                      {() =>
                        String(r.count + (bumpKey() === `${id}:${r.emoji}` ? bumpCount() : 0))
                      }
                    </Text>
                  </View>
                ))}
              </View>
            );
          }}
        </View>
      </View>
      <View style={{ height: 0.5, marginLeft: 68, backgroundColor: "#E5E5EA" }} />
    </View>
  );
}

function App() {
  return (
    <View style={{ width: "100%", height: "100%", flexDirection: "column", backgroundColor: "#ffffff" }}>
      <View
        style={{
          height: 48,
          paddingLeft: 16,
          paddingRight: 16,
          flexDirection: "row",
          alignItems: "center",
          borderBottomWidth: 0.5,
          borderBottomColor: "#E5E5EA",
          backgroundColor: "#ffffff",
        }}
      >
        <Text style={{ flex: 1, fontSize: 17, fontWeight: "600", color: "#000000" }}>
          Heavy list (NSH)
        </Text>
        <Text style={{ fontSize: 13, color: "#8E8E93" }}>{`${ROWS.length} messages`}</Text>
      </View>
      <List
        each={ROWS}
        keyExtractor={(m: Message) => m.id}
        estimatedItemSize={220}
        style={{ flex: 1, width: "100%", backgroundColor: "#ffffff" }}
      >
        {(item: () => Message) => <RowView message={item} />}
      </List>
    </View>
  );
}

mount(App);
