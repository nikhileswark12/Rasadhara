import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getWebSocketUrl, subscribeDemoMode } from "../api/client";

export function useBatchWebSocket(batchId: number | null) {
  const queryClient = useQueryClient();
  const [lastEventMessage, setLastEventMessage] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [demoVersion, setDemoVersion] = useState(0);

  useEffect(() => {
    return subscribeDemoMode(() => setDemoVersion((v) => v + 1));
  }, []);

  useEffect(() => {
    if (!batchId) return;
    const wsUrl = getWebSocketUrl(batchId);
    if (!wsUrl) {
      setConnected(false);
      return;
    }

    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => setConnected(true);
      ws.onclose = () => setConnected(false);
      ws.onerror = () => setConnected(false);
      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data);
          if (data.message) {
            setLastEventMessage(data.message);
          }
          queryClient.invalidateQueries({ queryKey: ["batches"] });
          queryClient.invalidateQueries({ queryKey: ["batch-detail", batchId] });
          queryClient.invalidateQueries({ queryKey: ["pickup", batchId] });
          queryClient.invalidateQueries({ queryKey: ["ops-overview"] });
        } catch {
          // ignore malformed messages
        }
      };
    } catch {
      setConnected(false);
    }

    return () => {
      ws?.close();
    };
  }, [batchId, queryClient, demoVersion]);

  return { connected, lastEventMessage };
}
