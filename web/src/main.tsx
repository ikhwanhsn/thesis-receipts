import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import ThesesAssetPage from "@/pages/ThesesAssetPage";
import ThesesLivePage from "@/pages/ThesesLivePage";
import ThesesVerdictsPage from "@/pages/ThesesVerdictsPage";
import ThesisDetailPage from "@/pages/ThesisDetailPage";
import "./index.css";

const queryClient = new QueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/theses" element={<ThesesLivePage />} />
          <Route path="/theses/verdicts" element={<ThesesVerdictsPage />} />
          <Route path="/theses/asset/:symbol" element={<ThesesAssetPage />} />
          <Route path="/theses/t/:id" element={<ThesisDetailPage />} />
          <Route path="*" element={<Navigate to="/theses" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
