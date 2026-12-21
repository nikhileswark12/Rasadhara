import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, LogOut, MapPin, Radio } from "lucide-react";
import {
  api,
  canConnectLiveMcp,
  getMcpAuthStartUrl,
  isDemoModeActive,
  subscribeDemoMode,
} from "../api/client";

interface SwiggyMcpBadgeProps {
  variant?: "light" | "dark";
  compact?: boolean;
}

export const SwiggyMcpBadge: React.FC<SwiggyMcpBadgeProps> = ({
  variant = "light",
  compact = false,
}) => {
  const queryClient = useQueryClient();
  const [demoActive, setDemoActive] = useState(() => isDemoModeActive());

  useEffect(() => {
    setDemoActive(isDemoModeActive());
    return subscribeDemoMode(setDemoActive);
  }, []);

  const { data: status } = useQuery({
    queryKey: ["mcp-status"],
    queryFn: () => api.getMcpStatus(),
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

  const disconnectMutation = useMutation({
    mutationFn: () => api.disconnectMcp(),
    onSuccess: (next) => {
      queryClient.setQueryData(["mcp-status"], next);
    },
  });

  const showConnect = !demoActive && canConnectLiveMcp();
  const isConnected = Boolean(status?.connected && status?.mode === "LIVE_MCP");

  if (isConnected && status) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold text-[#1BA672] dark:border-[#1BA672]/40 dark:bg-[#1BA672]/20 dark:text-[#22C58B]">
          <Radio className="h-3 w-3 animate-pulse" />
          SWIGGY MCP • LIVE
          {status.tools_discovered > 0 && ` (${status.tools_discovered} tools)`}
        </span>
        {!compact && (status.cooldown_seconds_remaining ?? 0) > 0 && (
          <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[10px] font-extrabold text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300">
            Cooldown ({status.cooldown_seconds_remaining}s)
          </span>
        )}
        {!compact && status.active_address && (
          <span
            title={status.active_address}
            className={`inline-flex max-w-[220px] items-center gap-1 truncate rounded-full px-2.5 py-1 text-[10px] font-bold ${
              variant === "dark"
                ? "bg-white/10 text-slate-200"
                : "bg-slate-100 text-slate-600 dark:bg-[#222631] dark:text-gray-300"
            }`}
          >
            <MapPin className="h-3 w-3 shrink-0 text-[#FC8019]" />
            <span className="truncate">{status.active_address}</span>
          </span>
        )}
        {!compact && (
          <button
            type="button"
            disabled={disconnectMutation.isPending}
            onClick={() => disconnectMutation.mutate()}
            title="Disconnect live Swiggy MCP OAuth session"
            className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold transition ${
              variant === "dark"
                ? "bg-white/10 text-slate-300 hover:bg-white/20 hover:text-white"
                : "border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-300"
            }`}
          >
            <LogOut className="h-2.5 w-2.5" />
            Disconnect
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-extrabold ${
          variant === "dark"
            ? "bg-white/10 text-amber-300"
            : "border border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300"
        }`}
      >
        SEED FALLBACK
      </span>
      {showConnect && (
        <a
          href={getMcpAuthStartUrl()}
          className="inline-flex items-center gap-1 rounded-full bg-[#FC8019] px-2.5 py-1 text-[10px] font-extrabold text-white shadow-sm transition hover:bg-[#E56D0A]"
        >
          <Link2 className="h-3 w-3" />
          Connect Swiggy MCP
        </a>
      )}
    </div>
  );
};
