import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation, type Location } from "react-router";
import { tokenStore } from "./api";
import { Layout } from "./components/Layout";
import { ActivitiesPage } from "./pages/Activities";
import { ActivitySessionPage, SessionModal, WorkoutSessionPage } from "./pages/Session";
import { CalendarPage } from "./pages/Calendar";
import { CoachPage } from "./pages/Coach";
import { FormaPage } from "./pages/Forma";
import { SemanaPage } from "./pages/Semana";
import { DashboardPage } from "./pages/Dashboard";
import { ExercisesPage } from "./pages/Exercises";
import { PerformancePage } from "./pages/Performance";
import { NutritionPage } from "./pages/Nutrition";
import { PesoPage } from "./pages/Peso";
import { LoginPage } from "./pages/Login";
import { AdminPage } from "./pages/Admin";
import { InvitationPage, ResetPasswordPage } from "./pages/AuthLink";
import { OAuthAuthorizePage } from "./pages/OAuthAuthorize";
import { OpenMapRidePage } from "./pages/OpenMapRide";
import { SettingsModal } from "./pages/Settings";
import { MetricsModal, MetricsPage } from "./components/MetricsDay";
import "./styles.css";
import "./home.css";
import "./sheet.css";
import "./strength.css";
import "./pages.css";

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
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);

/**
 * Rutas. Si se llega a un entreno o actividad desde el calendario (`state.background`), el
 * calendario sigue debajo y la sesión se abre en una ventana flotante. Configuración se abre
 * siempre así, sobre la página de la que vienes (o sobre Inicio si se entra por su URL).
 */
function AppRoutes() {
  const location = useLocation();
  const background =
    (location.state as { background?: Location } | null)?.background ??
    (location.pathname === "/ajustes" ? { ...location, pathname: "/", search: "", hash: "", state: null } : undefined);
  return (
    <>
        <Routes location={background ?? location}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/mapride/:id" element={<OpenMapRidePage />} />
          <Route path="/invitacion/:token" element={<InvitationPage />} />
          <Route path="/contrasena/:token" element={<ResetPasswordPage />} />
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
            <Route path="metricas/:date" element={<MetricsPage />} />
            <Route path="rendimiento" element={<PerformancePage />} />
            <Route path="nutricion" element={<NutritionPage />} />
            <Route path="peso" element={<PesoPage />} />
            <Route path="coach" element={<CoachPage />} />
            <Route path="ejercicios" element={<ExercisesPage />} />
            <Route path="admin" element={<AdminPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      {background && (
        <Routes>
          <Route path="/entrenos/:id" element={<RequireAuth><SessionModal kind="workout" /></RequireAuth>} />
          <Route path="/actividades/:id" element={<RequireAuth><SessionModal kind="activity" /></RequireAuth>} />
          <Route path="/metricas/:date" element={<RequireAuth><MetricsModal /></RequireAuth>} />
          <Route path="/ajustes" element={<RequireAuth><SettingsModal /></RequireAuth>} />
        </Routes>
      )}
    </>
  );
}
