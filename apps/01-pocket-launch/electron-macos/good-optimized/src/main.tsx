import { createRoot } from "react-dom/client";
import App from "./App";

try {
  document.documentElement.dataset.theme = localStorage.getItem("pl.theme") === "dark" ? "dark" : "light";
} catch { /* ignore */ }

createRoot(document.getElementById("root")!).render(<App />);
