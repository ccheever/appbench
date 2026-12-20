export function getAppBenchEnv(): { fixtureBaseUrl: string; runNonce: string } {
  if (typeof window !== "undefined") {
    const sp = new URLSearchParams(window.location.search);
    return {
      fixtureBaseUrl: sp.get("fixtureBaseUrl") ?? "http://127.0.0.1:4747",
      runNonce: sp.get("runNonce") ?? "dev-local",
    };
  }
  return {
    fixtureBaseUrl: "http://127.0.0.1:4747",
    runNonce: "dev-local",
  };
}

export default function App() {
  return (
    <main data-testid="app-root">
      <p>AppBench One Starter</p>
    </main>
  );
}
