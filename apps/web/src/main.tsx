import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { tokenStore } from "./api";
import { Layout } from "./components/Layout";
import { ActivitiesPage } from "./pages/Activities";
import { ActivityDetailPage } from "./pages/ActivityDetail";
import { CalendarPage } from "./pages/Calendar";
import { DashboardPage } from "./pages/Dashboard";
import { ExercisesPage } from "./pages/Exercises";
import { LoginPage } from "./pages/Login";
import { SettingsPage } from "./pages/Settings";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
});

function RequireAuth({ children }: { children: React.ReactNode }) {
  return tokenStore.get() ? children : <Navigate to="/login" replace />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="calendario" element={<CalendarPage />} />
            <Route path="actividades" element={<ActivitiesPage />} />
            <Route path="actividades/:id" element={<ActivityDetailPage />} />
            <Route path="ejercicios" element={<ExercisesPage />} />
            <Route path="ajustes" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
