import { mount } from "svelte";
import "./app.css";
import Setup from "./Setup.svelte";

export default mount(Setup, { target: document.getElementById("app")! });
