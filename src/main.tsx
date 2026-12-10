/* @refresh reload */
import { render } from "solid-js/web";
import { App } from "./App";
import { registerOffline } from "./offline";
import "./lion-setup";
import "./styles/lion-theme.css";
import "./themes/kde/theme.css";

render(() => <App />, document.getElementById("root")!);
registerOffline();
