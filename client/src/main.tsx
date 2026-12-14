import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import CreateEvent from "./pages/CreateEvent";
import EventPage from "./pages/EventPage";
import Home from "./pages/Home";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/admin" element={<Home admin />} />
          <Route path="/admin/new" element={<CreateEvent />} />
          <Route path="/e/:id" element={<EventPage />} />
        </Routes>
      </main>
    </BrowserRouter>
  </StrictMode>,
);
