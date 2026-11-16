import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import App from "./App.jsx";
import CoachApp from "./coach/CoachApp.jsx";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        {/* Public marketing site + AI coach (unchanged) */}
        <Route path="/" element={<App />} />
        {/* Private client manager (installable PWA) */}
        <Route path="/coach" element={<CoachApp />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);
