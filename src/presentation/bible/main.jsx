import React from "react";
import { createRoot } from "react-dom/client";
import "../../styles/presentationFonts.css";
import PresentationWindowApp from "../PresentationWindowApp";

document.documentElement.style.margin = "0";
document.documentElement.style.width = "100%";
document.documentElement.style.height = "100%";
document.body.style.margin = "0";
document.body.style.width = "100%";
document.body.style.height = "100%";
document.body.style.overflow = "hidden";
document.body.style.background = "#000000";

createRoot(document.getElementById("root")).render(
  <PresentationWindowApp enableVideoCommands={false} verticalArrowKeys={false} />
);
