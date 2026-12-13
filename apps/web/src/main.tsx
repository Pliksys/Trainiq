import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { tokenStore } from "./api";
import { Layout } from "./components/Layout";
import { ActivitiesPage } from "./pages/Activities";
import { ActivitySessionPage, WorkoutSessionPage } from "./pages/Session";
import { CalendarPage } from "./pages/Calendar";
import { CoachPage } from "./pages/Coach";
import { FormaPage } from "./pages/Forma";
import { SemanaPage } from "./pages/Semana";
import { DashboardPage } from "./pages/Dashboard";
import { ExercisesPage } from "./pages/Exercises";
import { PerformancePage } from "./pages/Performance";
import { TrainPage } from "./pages/Train";
import { LoginPage } from "./pages/Login";
import { OAuthAuthorizePage } from "./pages/OAuthAuthorize";
import { SettingsPage } from "./pages/Settings";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
});

function RequireAuth({ children }: { children: React.ReactNode }) {
  const loc = useLocation();
  if (tokenStore.get()) return children;
  // Volver adonde iba tras entrar (p. ej. la pantalla de autorizar a Claude).
  const next = loc.pathname + loc.search;
  return <Navigate to={next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`} replace />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/oauth/authorize" element={<RequireAuth><OAuthAuthorizePage /></RequireAuth>} />
          <Route
            element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="forma" element={<FormaPage />} />
            <Route path="semana" element={<SemanaPage />} />
            <Route path="calendario" element={<CalendarPage />} />
            <Route path="actividades" element={<ActivitiesPage />} />
            <Route path="actividades/:id" element={<ActivitySessionPage />} />
            <Route path="entrenos/:id" element={<WorkoutSessionPage />} />
            <Route path="entrenos/:id/entrenar" element={<TrainPage />} />
            <Route path="rendimiento" element={<PerformancePage />} />
            <Route path="coach" element={<CoachPage />} />
            <Route path="ejercicios" element={<ExercisesPage />} />
            <Route path="ajustes" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
