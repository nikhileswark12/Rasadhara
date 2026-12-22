import React, { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Clock,
  Loader2,
  MapPin,
  Moon,
  QrCode,
  ShoppingBag,
  Sparkles,
  Sun,
} from "lucide-react";
import {
  isBackendWaking,
  isDemoModeActive,
  subscribeBackendWaking,
  subscribeDemoMode,
} from "../api/client";
import type { CampusPod } from "../api/types";
import { useTheme } from "../hooks/useTheme";
import { SwiggyMcpBadge } from "./SwiggyMcpBadge";

interface TopShellProps {
  pods: CampusPod[];
  selectedPodCode: string;
  onSelectPod: (code: string) => void;
  activeBatchId: number | null;
}

export const TopShell: React.FC<TopShellProps> = ({
  pods,
  selectedPodCode,
  onSelectPod,
  activeBatchId,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const isOpsMode = location.pathname.startsWith("/ops");
  const [demoActive, setDemoActive] = useState<boolean>(() => isDemoModeActive());
  const [backendWaking, setBackendWaking] = useState<boolean>(() => isBackendWaking());
  const { isDark, toggleThemeWithWipe } = useTheme();

  useEffect(() => {
    setDemoActive(isDemoModeActive());
    return subscribeDemoMode(setDemoActive);
  }, []);

  useEffect(() => {
    setBackendWaking(isBackendWaking());
    return subscribeBackendWaking(setBackendWaking);
  }, []);

  const studentNav = [
    { to: "/", label: "City-Runs", icon: Clock },
    { to: "/ai-coordinator", label: "AI Coordinator", icon: Sparkles },
    { to: "/pod-cart", label: "Pod Cart & UPI", icon: ShoppingBag },
    { to: "/pickup", label: "Pickup QR", icon: QrCode },
  ];

  const handleModeToggle = (ops: boolean) => {
    if (ops) {
      navigate("/ops");
    } else {
      navigate("/");
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white shadow-sm dark:border-[#2A2F3D] dark:bg-[#1A1D24]">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          {/* Brand Logo (transparent, box-free emblem) */}
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="Rasadhara"
              className="h-11 w-11 shrink-0 object-contain transition-transform duration-300 hover:scale-105 dark:drop-shadow-[0_2px_10px_rgba(252,128,25,0.28)]"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-extrabold tracking-tight text-[#282C3F] dark:text-gray-100">
                  Rasadhara
                </span>
                <span className="text-xs font-bold text-slate-400 dark:text-gray-500">×</span>
                <span className="rounded-md bg-[#FFF3E8] px-2 py-0.5 text-xs font-extrabold text-[#FC8019] dark:bg-[#FC8019]/15">
                  Swiggy
                </span>
                <span className="hidden rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#1BA672] dark:bg-[#1BA672]/15 dark:text-[#22C58B] sm:inline-block">
                  Food for Thought 2.0
                </span>
                {demoActive && (
                  <span
                    title="Running interactive in-browser Parul University demo state (configure VITE_API_URL to connect a live FastAPI server)"
                    className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
                  >
                    Demo Mode
                  </span>
                )}
              </div>
              <p className="text-[11px] font-medium italic text-slate-500 dark:text-gray-400">
                &ldquo;har boond me ek kahani&rdquo; • Parul University Pilot (Limda, Waghodia)
              </p>
            </div>
          </div>

          {/* Right controls: Campus Pod Switcher + Dark Mode Wipe Toggle + Student/Ops Toggle */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-[#F2F3F7] px-2.5 py-1.5 dark:border-[#2A2F3D] dark:bg-[#222631]">
              <MapPin className="h-3.5 w-3.5 text-[#FC8019]" />
              <label htmlFor="pod-switcher" className="sr-only">
                Campus Pod
              </label>
              <select
                id="pod-switcher"
                value={selectedPodCode}
                onChange={(e) => onSelectPod(e.target.value)}
                className="bg-transparent text-xs font-bold text-[#282C3F] focus:outline-none dark:bg-[#222631] dark:text-gray-100"
              >
                {pods.map((pod) => (
                  <option key={pod.code} value={pod.code} className="dark:bg-[#1A1D24] dark:text-gray-100">
                    {pod.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={(e) => toggleThemeWithWipe(e)}
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              title={isDark ? "Switch to Light Mode" : "Switch to Swiggy Dark Mode"}
              className="relative z-20 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-[#F2F3F7] text-[#282C3F] shadow-sm transition hover:border-[#FC8019]/50 hover:text-[#FC8019] dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-amber-300 dark:hover:border-[#FC8019]/60"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="inline-flex rounded-xl bg-[#282C3F] p-1 text-xs font-bold dark:border dark:border-[#2A2F3D] dark:bg-[#222631]">
              <button
                type="button"
                onClick={() => handleModeToggle(false)}
                className={`rounded-lg px-3 py-1.5 transition ${
                  !isOpsMode
                    ? "bg-[#FC8019] text-white shadow-sm"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                Student App
              </button>
              <button
                type="button"
                onClick={() => handleModeToggle(true)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  isOpsMode
                    ? "bg-[#FC8019] text-white shadow-sm"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Swiggy Ops Mode
              </button>
            </div>
          </div>
        </div>

        {/* Sub-Navigation Bar */}
        <div className="flex items-center justify-between border-t border-slate-100 py-2 dark:border-[#2A2F3D]">
          {!isOpsMode ? (
            <nav className="flex items-center gap-1 overflow-x-auto">
              {studentNav.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/"}
                    className={({ isActive }) =>
                      `inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                        isActive
                          ? "bg-[#FFF3E8] text-[#FC8019] ring-1 ring-[#FC8019]/30 dark:bg-[#FC8019]/15"
                          : "text-slate-600 hover:bg-slate-100 hover:text-[#282C3F] dark:text-gray-400 dark:hover:bg-[#222631] dark:hover:text-gray-100"
                      }`
                    }
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </NavLink>
                );
              })}
            </nav>
          ) : (
            <div className="flex items-center gap-2 text-xs font-bold text-[#282C3F] dark:text-gray-100">
              <span className="inline-block h-2 w-2 rounded-full bg-[#1BA672]" />
              Swiggy Food for Thought 2.0 • Vadodara–Waghodia Corridor Ops Console
            </div>
          )}

          <div className="hidden items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-gray-400 md:flex">
            <SwiggyMcpBadge variant="light" compact />
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[#282C3F] dark:bg-[#222631] dark:text-gray-200">
              Active Batch #{activeBatchId ?? 1}
            </span>
            <span>Solo ₹85 → Pooled ₹20 → 20+ Tier ₹15</span>
          </div>
        </div>
      </div>

      {backendWaking && !demoActive && (
        <div className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-bold text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
          <span className="inline-flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FC8019]" />
            Waking up backend server… (free-tier cold start may take a few seconds)
          </span>
        </div>
      )}
    </header>
  );
};
