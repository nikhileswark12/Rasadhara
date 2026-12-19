import React, { useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { api } from "./api/client";
import { TopShell } from "./components/TopShell";
import { AICoordinatorScreen } from "./features/ai-coordinator/AICoordinatorScreen";
import { CityRunsScreen } from "./features/city-runs/CityRunsScreen";
import { OpsDashboardScreen } from "./features/ops-dashboard/OpsDashboardScreen";
import { PickupQRScreen } from "./features/pickup-qr/PickupQRScreen";
import { PodCartScreen } from "./features/pod-cart/PodCartScreen";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 4000,
      retry: 1,
    },
  },
});

const AppShell: React.FC = () => {
  const [selectedPodCode, setSelectedPodCode] = useState("TAGORE_SHASTRI");
  const [activeBatchId, setActiveBatchId] = useState<number | null>(1);
  const [studentRewardsEnabled, setStudentRewardsEnabled] = useState(true);

  const { data: pods = [] } = useQuery({
    queryKey: ["pods"],
    queryFn: () => api.getPods(),
  });

  return (
    <div className="min-h-screen bg-[#F2F3F7] text-[#282C3F]">
      <TopShell
        pods={pods}
        selectedPodCode={selectedPodCode}
        onSelectPod={(code) => {
          setSelectedPodCode(code);
          setActiveBatchId(null);
        }}
        activeBatchId={activeBatchId}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <Routes>
          <Route
            path="/"
            element={
              <CityRunsScreen
                pods={pods}
                selectedPodCode={selectedPodCode}
                onSelectPod={(code) => {
                  setSelectedPodCode(code);
                  setActiveBatchId(null);
                }}
                activeBatchId={activeBatchId}
                onSelectBatch={setActiveBatchId}
              />
            }
          />
          <Route
            path="/ai-coordinator"
            element={
              <AICoordinatorScreen
                selectedPodCode={selectedPodCode}
                onSelectBatch={setActiveBatchId}
              />
            }
          />
          <Route
            path="/pod-cart"
            element={
              <PodCartScreen
                selectedPodCode={selectedPodCode}
                activeBatchId={activeBatchId}
                onSelectBatch={setActiveBatchId}
                studentRewardsEnabled={studentRewardsEnabled}
                onToggleStudentRewards={setStudentRewardsEnabled}
              />
            }
          />
          <Route
            path="/pickup"
            element={<PickupQRScreen activeBatchId={activeBatchId} />}
          />
          <Route path="/ops" element={<OpsDashboardScreen />} />
        </Routes>
      </main>
    </div>
  );
};

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
