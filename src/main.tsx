import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./themes/kde/theme.css";

createRoot(document.getElementById("root")!).render(<App />);
