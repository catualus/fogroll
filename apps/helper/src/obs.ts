import { mount } from "svelte";
import "./app.css";
import Obs from "./Obs.svelte";

export default mount(Obs, { target: document.getElementById("app")! });
