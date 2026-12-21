import { mount } from "svelte";
import "./app.css";
import Overlay from "./Overlay.svelte";
import { followMotion } from "./lib/motion.svelte.ts";

followMotion();

export default mount(Overlay, { target: document.getElementById("app")! });
