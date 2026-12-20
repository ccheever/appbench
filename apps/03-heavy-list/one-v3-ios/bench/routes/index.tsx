import { useCallback, useMemo, useState } from "react";
import * as UI from "one/ui";
import feedData from "../assets/messages.json";
import { IMAGES } from "../assets/images";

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

export default function HeavyListOne() {
  const [bumps, setBumps] = useState<Record<string, number>>({});

  const onReact = useCallback((mid: string, emoji: string) => {
    const key = `${mid}:${emoji}`;
    setBumps((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
  }, []);

  const itemKey = useCallback((m: Message) => m.id, []);

  const prefetchItem = useCallback((m: Message) => {
    const imgs: string[] = [];
    if (IMAGES[m.avatar]) imgs.push(IMAGES[m.avatar]);
    if (m.photos) {
      if (IMAGES[m.photos.a]) imgs.push(IMAGES[m.photos.a]);
      if (m.photos.n > 1 && IMAGES[m.photos.b]) imgs.push(IMAGES[m.photos.b]);
    }
    if (m.link && IMAGES[m.link.thumb]) imgs.push(IMAGES[m.link.thumb]);
    return { images: imgs };
  }, []);

  const renderItem = useCallback(
    (m: Message) => {
      const avatarSrc = IMAGES[m.avatar] ?? "";
      return (
        <div
          data-testid={`row-${m.id}`}
          style={{
            width: "100%",
            backgroundColor: "#ffffff",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div
            style={{
              width: "100%",
              boxSizing: "border-box",
              paddingTop: 12,
              paddingBottom: 12,
              paddingLeft: 16,
              paddingRight: 16,
              display: "flex",
              flexDirection: "row",
              gap: 12,
              alignItems: "flex-start",
            }}
          >
            <img
              src={avatarSrc}
              alt=""
              style={{
                width: 40,
                height: 40,
                flexShrink: 0,
                borderRadius: 20,
                objectFit: "cover",
                backgroundColor: "#E5E5EA",
              }}
            />
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
              }}
            >
              <div
                style={{
                  width: "100%",
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "baseline",
                  gap: 6,
                }}
              >
                <span
                  style={{
                    minWidth: 0,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    fontSize: 15,
                    fontWeight: 600,
                    color: "#000000",
                  }}
                >
                  {m.author}
                </span>
                <span
                  style={{
                    flexShrink: 0,
                    whiteSpace: "nowrap",
                    fontSize: 13,
                    color: "#8E8E93",
                  }}
                >
                  {ago(m.minutesAgo)}
                </span>
              </div>

              {m.quote ? (
                <div
                  style={{
                    marginTop: 6,
                    width: "100%",
                    boxSizing: "border-box",
                    padding: 8,
                    borderLeftStyle: "solid",
                    borderLeftWidth: 3,
                    borderLeftColor: "#C7C7CC",
                    borderRadius: 8,
                    backgroundColor: "#F2F2F7",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600, color: "#3C3C43" }}>
                    {m.quote.author}
                  </span>
                  <span
                    style={{
                      fontSize: 13,
                      color: "#3C3C43",
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {m.quote.excerpt}
                  </span>
                </div>
              ) : null}

              <span
                style={{
                  marginTop: 6,
                  fontSize: 16,
                  color: "#000000",
                }}
              >
                {m.body}
              </span>

              {m.photos ? (
                <div
                  style={{
                    marginTop: 8,
                    width: "100%",
                    borderRadius: 12,
                    overflow: "hidden",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  {m.photos.n === 1 ? (
                    <img
                      src={IMAGES[m.photos.a] ?? ""}
                      alt=""
                      style={{
                        width: "100%",
                        height: 200,
                        objectFit: "cover",
                        backgroundColor: "#E5E5EA",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: "100%",
                        display: "flex",
                        flexDirection: "row",
                        gap: 4,
                      }}
                    >
                      <img
                        src={IMAGES[m.photos.a] ?? ""}
                        alt=""
                        style={{
                          flex: 1,
                          minWidth: 0,
                          height: 160,
                          objectFit: "cover",
                          backgroundColor: "#E5E5EA",
                        }}
                      />
                      <img
                        src={IMAGES[m.photos.b] ?? ""}
                        alt=""
                        style={{
                          flex: 1,
                          minWidth: 0,
                          height: 160,
                          objectFit: "cover",
                          backgroundColor: "#E5E5EA",
                        }}
                      />
                    </div>
                  )}
                </div>
              ) : null}

              {m.link ? (
                <div
                  style={{
                    marginTop: 8,
                    width: "100%",
                    boxSizing: "border-box",
                    borderStyle: "solid",
                    borderWidth: 0.5,
                    borderColor: "#D1D1D6",
                    borderRadius: 12,
                    overflow: "hidden",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <img
                    src={IMAGES[m.link.thumb] ?? ""}
                    alt=""
                    style={{
                      width: "100%",
                      height: 140,
                      objectFit: "cover",
                      backgroundColor: "#E5E5EA",
                    }}
                  />
                  <div
                    style={{
                      padding: 10,
                      display: "flex",
                      flexDirection: "column",
                    }}
                  >
                    <span style={{ fontSize: 12, color: "#8E8E93" }}>{m.link.site}</span>
                    <span
                      style={{
                        fontSize: 15,
                        fontWeight: 600,
                        color: "#000000",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {m.link.title}
                    </span>
                    <span
                      style={{
                        fontSize: 13,
                        color: "#3C3C43",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {m.link.description}
                    </span>
                  </div>
                </div>
              ) : null}

              {m.reactions.length > 0 ? (
                <div
                  style={{
                    marginTop: 8,
                    display: "flex",
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: 6,
                  }}
                >
                  {m.reactions.map((r) => {
                    const count = r.count + (bumps[`${m.id}:${r.emoji}`] ?? 0);
                    return (
                      <button
                        key={r.emoji}
                        type="button"
                        onClick={() => onReact(m.id, r.emoji)}
                        style={{
                          display: "flex",
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 4,
                          height: 28,
                          boxSizing: "border-box",
                          paddingTop: 0,
                          paddingBottom: 0,
                          paddingLeft: 10,
                          paddingRight: 10,
                          borderWidth: 0,
                          borderRadius: 14,
                          backgroundColor: "#F2F2F7",
                        }}
                      >
                        <span style={{ fontSize: 14 }}>{r.emoji}</span>
                        <span style={{ fontSize: 13, fontWeight: 600, color: "#3C3C43" }}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
          <div style={{ height: 0.5, marginLeft: 68, backgroundColor: "#E5E5EA" }} />
        </div>
      );
    },
    [bumps, onReact],
  );

  const countLabel = useMemo(() => `${ROWS.length} messages`, []);

  return (
    <main
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        backgroundColor: "#ffffff",
      }}
    >
      <header
        style={{
          height: 48,
          flexShrink: 0,
          paddingLeft: 16,
          paddingRight: 16,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          borderBottomStyle: "solid",
          borderBottomWidth: 0.5,
          borderBottomColor: "#E5E5EA",
          backgroundColor: "#ffffff",
        }}
      >
        <span style={{ flex: 1, fontSize: 17, fontWeight: 600, color: "#000000" }}>
          Heavy list (One)
        </span>
        <span style={{ fontSize: 13, color: "#8E8E93" }}>{countLabel}</span>
      </header>
      <UI.VirtualList
        items={ROWS}
        itemKey={itemKey}
        estimatedRowHeight={220}
        overscan={6}
        prefetchItem={prefetchItem}
        renderItem={renderItem}
        style={{ flex: 1, minHeight: 0, width: "100%", backgroundColor: "#ffffff" }}
      />
    </main>
  );
}
