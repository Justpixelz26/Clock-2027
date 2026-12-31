import { Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/schibsted-grotesk";
import "./styles.css";
import App from "./App";
const pages = { "/admin": lazy(() => import("./ui/Admin")), "/stream": lazy(() => import("./ui/Stream")) };
const Page = pages[location.pathname.replace(/\/$/, "") as keyof typeof pages];
createRoot(document.getElementById("root")!).render(Page ? <Suspense><Page /></Suspense> : <App />);
