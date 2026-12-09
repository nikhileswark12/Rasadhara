import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

export function useBatchWebSocket(batchId: number | null) {
  const queryClient = useQueryClient();
  const [lastEventMessage, setLastEventMessage] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!batchId) return;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws/batches/${batchId}`;
    let ws: WebSocket | null = null;
    let closedByUser = false;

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
      closedByUser = true;
      if (ws && !closedByUser) ws.close();
      ws?.close();
    };
  }, [batchId, queryClient]);

  return { connected, lastEventMessage };
}
