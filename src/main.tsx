import { createRoot } from "react-dom/client";
import App from "@/App";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { applyStoredTheme } from "@/state/store";
import "@/styles/global.css";
import "@/styles/editor-extra.css";

// Apply the saved theme before the first paint so light mode never flashes dark.
applyStoredTheme();

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element #root is missing from index.html");
}

createRoot(container).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
