import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { setupServiceWorker } from "@/lib/pwa/register";

createRoot(document.getElementById("root")!).render(<App />);

// Offline app shell — only ever registers in the real published app.
void setupServiceWorker();
