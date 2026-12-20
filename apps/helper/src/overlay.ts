import { mount } from "svelte";
import "./app.css";
import Overlay from "./Overlay.svelte";

export default mount(Overlay, { target: document.getElementById("app")! });
