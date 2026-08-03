import React from "react";
import ReactDOM from "react-dom/client";
import ClientManager from "./ClientManager.jsx";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ClientManager />
  </React.StrictMode>
);

// Register the service worker so the app can be installed to the home screen
// and opened offline. Only registered here (the client manager), never on the
// public landing page.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
