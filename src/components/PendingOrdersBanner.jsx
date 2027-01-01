"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePendingWebOrders } from "@/src/hooks/usePendingWebOrders";

export default function PendingOrdersBanner() {
  const { enabled, orders, count, newOrders, dismissNewOrders } = usePendingWebOrders();

  useEffect(() => {
    if (!enabled || count === 0) return;
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
  }, [enabled, count]);

  if (!enabled || count === 0) return null;

  const latest = newOrders[0] || orders[0];
  const isNew = newOrders.length > 0;

  return (
    <div
      className={`mb-6 rounded-xl px-4 py-3 text-sm shadow-sm ${
        isNew
          ? "border border-amber-300 bg-amber-50 text-amber-950"
          : "border border-indigo-200 bg-indigo-50 text-indigo-950"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">
            {isNew
              ? newOrders.length === 1
                ? "Llegó un pedido web nuevo"
                : `Llegaron ${newOrders.length} pedidos web nuevos`
              : count === 1
                ? "Hay 1 pedido web pendiente"
                : `Hay ${count} pedidos web pendientes`}
          </p>
          {latest && (
            <p className="mt-1">
              Último: {latest.customer_name}
              {latest.customer_phone ? ` · ${latest.customer_phone}` : ""}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {isNew && (
            <button
              type="button"
              onClick={dismissNewOrders}
              className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-semibold"
            >
              Entendido
            </button>
          )}
          <Link
            href="/dashboard/pedidos"
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
          >
            Ver pedidos
          </Link>
        </div>
      </div>
    </div>
  );
}
