"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getPendingPublicOrders } from "@/src/lib/public-store-api";
import { usePermissions } from "@/src/hooks/usePermissions";
import { useUserProfile } from "@/src/hooks/useUserProfile";
import { useBranch } from "@/src/hooks/useBranchContext";

const POLL_MS = 12000;
const SEEN_KEY = "pos-pending-web-orders-seen";
const PendingWebOrdersContext = createContext(null);

function readSeenIds() {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(sessionStorage.getItem(SEEN_KEY) || "[]");
  } catch {
    return [];
  }
}

function writeSeenIds(ids) {
  sessionStorage.setItem(SEEN_KEY, JSON.stringify(ids));
}

export function PendingWebOrdersProvider({ children }) {
  const { profile } = useUserProfile();
  const { can } = usePermissions();
  const { activeBranch } = useBranch();
  const enabled = Boolean(profile?.tenant_id && can("pos.vender"));
  const [orders, setOrders] = useState([]);
  const [newOrders, setNewOrders] = useState([]);
  const initialized = useRef(false);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setOrders([]);
      return [];
    }

    const { data } = await getPendingPublicOrders(profile.tenant_id, activeBranch?.id);
    const pending = data || [];
    setOrders(pending);

    const pendingIds = pending.map((order) => order.id);
    if (!initialized.current) {
      writeSeenIds(pendingIds);
      initialized.current = true;
      return pending;
    }

    const seen = new Set(readSeenIds());
    const incoming = pending.filter((order) => !seen.has(order.id));
    if (incoming.length > 0) {
      setNewOrders((current) => {
        const known = new Set(current.map((order) => order.id));
        return [...incoming.filter((order) => !known.has(order.id)), ...current];
      });
      if (typeof window !== "undefined" && "Notification" in window) {
        if (Notification.permission === "granted") {
          const latest = incoming[0];
          new Notification("Nuevo pedido web", {
            body: `${latest.customer_name} hizo un pedido. Revísalo en Pedidos web.`,
          });
        } else if (Notification.permission === "default") {
          Notification.requestPermission().catch(() => {});
        }
      }
    }
    writeSeenIds(pendingIds);
    return pending;
  }, [enabled, profile?.tenant_id, activeBranch?.id]);

  useEffect(() => {
    initialized.current = false;
    refresh();
    if (!enabled) return undefined;
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, refresh]);

  function dismissNewOrders() {
    setNewOrders([]);
  }

  const value = {
    enabled,
    orders,
    count: orders.length,
    newOrders,
    refresh,
    dismissNewOrders,
  };

  return (
    <PendingWebOrdersContext.Provider value={value}>
      {children}
    </PendingWebOrdersContext.Provider>
  );
}

export function usePendingWebOrders() {
  const context = useContext(PendingWebOrdersContext);
  if (!context) {
    return {
      enabled: false,
      orders: [],
      count: 0,
      newOrders: [],
      refresh: async () => [],
      dismissNewOrders: () => {},
    };
  }
  return context;
}
