import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AppProvider } from "@/contexts/AppContext";
import { ActivityProvider } from "@/contexts/ActivityContext";
import { SharedDataProvider } from "@/contexts/SharedDataContext";
import { ToastProvider } from "@/hooks/useToast.tsx";
import { HistoryProvider } from "@/contexts/HistoryContext";
import { LicenseProvider } from "@/contexts/LicenseContext";
import { OfflineProvider } from "@/contexts/OfflineContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { LicenseGate } from "@/components/LicenseGate";
import { OnboardingGate } from "@/components/OnboardingGate";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { PwaUpdateToast } from "@/components/PwaUpdateToast";
import { PwaUpdateBanner } from "@/components/PwaUpdateBanner";

import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import ResetPassword from "./pages/ResetPassword";
import RequestAccess from "./pages/RequestAccess";
import OAuthConsent from "./pages/OAuthConsent";


const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <ErrorBoundary>
        <ThemeProvider>
        <LicenseProvider>
          <OfflineProvider>
          <AppProvider>
            <ActivityProvider>
              <SharedDataProvider>
                <ToastProvider>
                  <Toaster />
                  <Sonner />
                  <PwaUpdateToast />
                  <PwaUpdateBanner />

                  <BrowserRouter>
                    <HistoryProvider>
                      <Routes>
                        {/* Public route: password reset link target */}
                        <Route path="/reset-password" element={<ResetPassword />} />
                        {/* Public route: request-access flow with email OTP */}
                        <Route path="/request-access" element={<RequestAccess />} />
                        {/* OAuth 2.1 consent for MCP clients: sign-in required, tenant not */}
                        <Route path="/.lovable/oauth/consent" element={<LicenseGate><OAuthConsent /></LicenseGate>} />
                        {/* Everything else requires sign-in + tenant/role assignment */}

                        <Route path="/" element={<LicenseGate><OnboardingGate><Index /></OnboardingGate></LicenseGate>} />
                        <Route path="*" element={<LicenseGate><OnboardingGate><NotFound /></OnboardingGate></LicenseGate>} />
                      </Routes>
                    </HistoryProvider>
                  </BrowserRouter>
                </ToastProvider>
              </SharedDataProvider>
            </ActivityProvider>
          </AppProvider>
          </OfflineProvider>
        </LicenseProvider>

        </ThemeProvider>
      </ErrorBoundary>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
