import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getWebSocketUrl, isDemoModeActive, subscribeDemoMode } from "../api/client";

const HEARTBEAT_INTERVAL_MS = 25_000;
const INITIAL_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 15_000;

export function useBatchWebSocket(batchId: number | null) {
  const queryClient = useQueryClient();
  const [lastEventMessage, setLastEventMessage] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [demoVersion, setDemoVersion] = useState(0);

  useEffect(() => {
    return subscribeDemoMode(() => setDemoVersion((v) => v + 1));
  }, []);

  useEffect(() => {
    if (!batchId || isDemoModeActive()) {
      setConnected(false);
      return;
    }

    let disposed = false;
    let ws: WebSocket | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let backoffMs = INITIAL_RECONNECT_MS;

    const clearTimers = () => {
      if (pingTimer !== null) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const connectSocket = () => {
      if (disposed || isDemoModeActive()) return;
      const wsUrl = getWebSocketUrl(batchId);
      if (!wsUrl) {
        setConnected(false);
        return;
      }

      try {
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          if (disposed) {
            ws?.close();
            return;
          }
          setConnected(true);
          backoffMs = INITIAL_RECONNECT_MS;
          if (pingTimer !== null) clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              try {
                ws.send("ping");
              } catch {
                // ignore send error; onclose handles reconnect
              }
            }
          }, HEARTBEAT_INTERVAL_MS);
        };

        ws.onclose = () => {
          if (pingTimer !== null) {
            clearInterval(pingTimer);
            pingTimer = null;
          }
          setConnected(false);
          if (!disposed && !isDemoModeActive()) {
            const delay = backoffMs;
            backoffMs = Math.min(MAX_RECONNECT_MS, backoffMs * 2);
            reconnectTimer = setTimeout(connectSocket, delay);
          }
        };

        ws.onerror = () => {
          // Allow onclose to drive exponential-backoff reconnect cleanly
          setConnected(false);
        };

        ws.onmessage = (evt) => {
          try {
            const data = JSON.parse(evt.data);
            const evtType = String(data.event || "");
            if (evtType === "PONG" || evtType === "KEEPALIVE" || evtType === "CONNECTED") {
              return;
            }
            if (data.message) {
              setLastEventMessage(data.message);
            }
            queryClient.invalidateQueries({ queryKey: ["batches"] });
            queryClient.invalidateQueries({ queryKey: ["batch-detail", batchId] });
            queryClient.invalidateQueries({ queryKey: ["pickup", batchId] });
            queryClient.invalidateQueries({ queryKey: ["batch-crates"] });
            queryClient.invalidateQueries({ queryKey: ["ops-overview"] });
          } catch {
            // ignore malformed messages
          }
        };
      } catch {
        setConnected(false);
        if (!disposed && !isDemoModeActive()) {
          const delay = backoffMs;
          backoffMs = Math.min(MAX_RECONNECT_MS, backoffMs * 2);
          reconnectTimer = setTimeout(connectSocket, delay);
        }
      }
    };

    connectSocket();

    return () => {
      disposed = true;
      clearTimers();
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, [batchId, queryClient, demoVersion]);

  return { connected, lastEventMessage };
}
