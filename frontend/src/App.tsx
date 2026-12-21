import React, { useCallback, useEffect, useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Sparkles, X } from "lucide-react";
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api } from "./api/client";
import type { LocalCartItem } from "./api/types";
import { DemoControlsPill } from "./components/DemoControlsPill";
import { FlavourWipeOverlay } from "./components/FlavourWipeOverlay";
import { FloatingCartStrip } from "./components/FloatingCartStrip";
import { TopShell } from "./components/TopShell";
import { useTheme } from "./hooks/useTheme";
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

interface ToastState {
  id: number;
  title: string;
  subtitle: string;
  tone: "emerald" | "orange";
}

const AppShell: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { wipeDirection } = useTheme();
  const [selectedPodCode, setSelectedPodCode] = useState("TAGORE_SHASTRI");
  const [activeBatchId, setActiveBatchId] = useState<number | null>(1);
  const [studentRewardsEnabled, setStudentRewardsEnabled] = useState(false);
  const [cartItems, setCartItems] = useState<LocalCartItem[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pendingAiQuery, setPendingAiQuery] = useState<string | null>(null);

  const { data: pods = [] } = useQuery({
    queryKey: ["pods"],
    queryFn: () => api.getPods(),
  });

  const { data: activeBatchDetail } = useQuery({
    queryKey: ["batch-detail", activeBatchId ?? 1],
    queryFn: () => api.getBatchDetail(activeBatchId ?? 1),
  });

  useEffect(() => {
    const primaryOrder = activeBatchDetail?.orders?.[0];
    if (primaryOrder && typeof primaryOrder.student_rewards_applied === "boolean") {
      setStudentRewardsEnabled(primaryOrder.student_rewards_applied);
    }
  }, [activeBatchDetail]);

  const triggerToast = useCallback(
    (title: string, subtitle: string, tone: "emerald" | "orange" = "emerald") => {
      setToast({ id: Date.now(), title, subtitle, tone });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const addToCart = useCallback((item: Omit<LocalCartItem, "quantity">) => {
    setCartItems((prev) => {
      const existing = prev.find(
        (c) => c.mcp_item_id === item.mcp_item_id && c.batch_id === item.batch_id
      );
      if (existing) {
        return prev.map((c) =>
          c.mcp_item_id === item.mcp_item_id && c.batch_id === item.batch_id
            ? { ...c, quantity: c.quantity + 1 }
            : c
        );
      }
      return [...prev, { ...item, quantity: 1 }];
    });
  }, []);

  const updateCartQty = useCallback((mcpItemId: string, batchId: number, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((c) =>
          c.mcp_item_id === mcpItemId && c.batch_id === batchId
            ? { ...c, quantity: c.quantity + delta }
            : c
        )
        .filter((c) => c.quantity > 0)
    );
  }, []);

  const clearCart = useCallback(() => {
    setCartItems([]);
  }, []);

  const showFloatingCartOnRoute =
    (location.pathname === "/" || location.pathname === "/ai-coordinator") &&
    cartItems.length > 0;

  return (
    <div className="min-h-screen bg-[#F2F3F7] text-[#282C3F] transition-colors dark:bg-[#0F1117] dark:text-gray-100">
      <TopShell
        pods={pods}
        selectedPodCode={selectedPodCode}
        onSelectPod={(code) => {
          setSelectedPodCode(code);
          setActiveBatchId(null);
        }}
        activeBatchId={activeBatchId}
      />

      {/* Top-Right Neighbor & Fee-Unlock Toast */}
      <div className="pointer-events-none fixed right-4 top-20 z-50 w-full max-w-sm">
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, x: 40, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, scale: 0.96 }}
              transition={{ duration: 0.22 }}
              className={`pointer-events-auto flex items-start gap-3 rounded-2xl border p-3.5 shadow-xl ${
                toast.tone === "emerald"
                  ? "border-emerald-200 bg-white text-[#282C3F] dark:border-[#1BA672]/40 dark:bg-[#1A1D24] dark:text-gray-100"
                  : "border-[#FC8019]/30 bg-white text-[#282C3F] dark:border-[#FC8019]/40 dark:bg-[#1A1D24] dark:text-gray-100"
              }`}
            >
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                  toast.tone === "emerald"
                    ? "bg-[#1BA672] text-white"
                    : "bg-[#FC8019] text-white"
                }`}
              >
                {toast.tone === "emerald" ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
              </div>
              <div className="flex-1 text-xs">
                <div className="font-extrabold text-[#282C3F] dark:text-gray-100">{toast.title}</div>
                <div className="mt-0.5 font-medium text-slate-500 dark:text-gray-400">{toast.subtitle}</div>
              </div>
              <button
                type="button"
                aria-label="Close notification"
                onClick={() => setToast(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#222631] dark:hover:text-gray-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <main className="mx-auto max-w-7xl px-4 py-6 pb-24 sm:px-6">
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
                cartItems={cartItems}
                onAddToCart={addToCart}
                onUpdateCartQty={updateCartQty}
                onTriggerToast={triggerToast}
                onSearchSwiggy={(query) => {
                  setPendingAiQuery(query);
                  navigate("/ai-coordinator");
                }}
              />
            }
          />
          <Route
            path="/ai-coordinator"
            element={
              <AICoordinatorScreen
                selectedPodCode={selectedPodCode}
                onSelectBatch={setActiveBatchId}
                cartItems={cartItems}
                onAddToCart={addToCart}
                onUpdateCartQty={updateCartQty}
                initialSearchQuery={pendingAiQuery}
                onConsumeInitialSearch={() => setPendingAiQuery(null)}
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
                cartItems={cartItems}
                onUpdateCartQty={updateCartQty}
                onClearCart={clearCart}
                onTriggerToast={triggerToast}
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

      {showFloatingCartOnRoute && (
        <FloatingCartStrip
          items={cartItems}
          studentRewardsEnabled={studentRewardsEnabled}
        />
      )}

      <DemoControlsPill
        activeBatchId={activeBatchId}
        hasFloatingCartBar={showFloatingCartOnRoute}
        onTriggerToast={triggerToast}
        onClearCart={clearCart}
        onSelectBatch={setActiveBatchId}
      />

      {wipeDirection && <FlavourWipeOverlay direction={wipeDirection} />}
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
