import { render } from "solid-js/web";
import { Application } from "./application/Application";
import "./styles.css";
import "./application/application.css";
import "./status/status.css";

const root = document.getElementById("root");
if (!root) throw new Error("Application root is missing.");
render(() => <Application bridge={window.vapiCore} />, root);
