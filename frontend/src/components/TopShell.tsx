import React, { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Clock,
  MapPin,
  QrCode,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { isDemoModeActive, subscribeDemoMode } from "../api/client";
import type { CampusPod } from "../api/types";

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

  useEffect(() => {
    setDemoActive(isDemoModeActive());
    return subscribeDemoMode(setDemoActive);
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
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white shadow-sm">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          {/* Brand Logo */}
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center rounded-xl border border-gray-100 bg-white p-1 shadow-sm">
              <img src="/logo.png" alt="Rasadhara" className="h-9 w-9 object-contain" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-extrabold tracking-tight text-[#282C3F]">
                  Rasadhara
                </span>
                <span className="text-xs font-bold text-slate-400">×</span>
                <span className="rounded-md bg-[#FFF3E8] px-2 py-0.5 text-xs font-extrabold text-[#FC8019]">
                  Swiggy
                </span>
                <span className="hidden rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#1BA672] sm:inline-block">
                  Food for Thought 2.0
                </span>
                {demoActive && (
                  <span
                    title="Running interactive in-browser Parul University demo state (configure VITE_API_URL to connect a live FastAPI server)"
                    className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800"
                  >
                    Demo Mode
                  </span>
                )}
              </div>
              <p className="text-[11px] font-medium italic text-slate-500">
                &ldquo;har boond me ek kahani&rdquo; • Parul University Pilot (Limda, Waghodia)
              </p>
            </div>
          </div>

          {/* Right controls: Campus Pod Switcher + Student/Ops Toggle */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-[#F2F3F7] px-2.5 py-1.5">
              <MapPin className="h-3.5 w-3.5 text-[#FC8019]" />
              <label htmlFor="pod-switcher" className="sr-only">
                Campus Pod
              </label>
              <select
                id="pod-switcher"
                value={selectedPodCode}
                onChange={(e) => onSelectPod(e.target.value)}
                className="bg-transparent text-xs font-bold text-[#282C3F] focus:outline-none"
              >
                {pods.map((pod) => (
                  <option key={pod.code} value={pod.code}>
                    {pod.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="inline-flex rounded-xl bg-[#282C3F] p-1 text-xs font-bold">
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
        <div className="flex items-center justify-between border-t border-slate-100 py-2">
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
                          ? "bg-[#FFF3E8] text-[#FC8019] ring-1 ring-[#FC8019]/30"
                          : "text-slate-600 hover:bg-slate-100 hover:text-[#282C3F]"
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
            <div className="flex items-center gap-2 text-xs font-bold text-[#282C3F]">
              <span className="inline-block h-2 w-2 rounded-full bg-[#1BA672]" />
              Swiggy Food for Thought 2.0 • Vadodara–Waghodia Corridor Ops Console
            </div>
          )}

          <div className="hidden items-center gap-2 text-[11px] font-semibold text-slate-500 md:flex">
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[#282C3F]">
              Active Batch #{activeBatchId ?? 1}
            </span>
            <span>Solo ₹85 → Pooled ₹20 → 20+ Tier ₹15</span>
          </div>
        </div>
      </div>
    </header>
  );
};
