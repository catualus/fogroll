import { mount } from "svelte";
import "./app.css";
import Main from "./Main.svelte";

export default mount(Main, { target: document.getElementById("app")! });
