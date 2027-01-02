"use client";

import { useEffect, useState } from "react";
import { useUserProfile } from "@/src/hooks/useUserProfile";
import { useBranch } from "@/src/hooks/useBranchContext";
import { useCurrency } from "@/src/hooks/useCurrency";
import { readImageAsDataUrl } from "@/src/lib/image-utils";
import ProductImage from "@/src/components/ProductImage";
import {
  getPublicOrders,
  updatePublicOrderStatus,
} from "@/src/lib/public-store-api";

const STATUS_LABELS = {
  pendiente: "Pendiente",
  confirmado: "Confirmado",
  entregado: "Entregado",
  cancelado: "Cancelado",
};

const STATUS_STYLES = {
  pendiente: "bg-amber-100 text-amber-800",
  confirmado: "bg-indigo-100 text-indigo-800",
  entregado: "bg-emerald-100 text-emerald-800",
  cancelado: "bg-slate-200 text-slate-600",
};

export default function PedidosPage() {
  const { profile } = useUserProfile();
  const { activeBranch } = useBranch();
  const { formatMoney } = useCurrency();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [confirmModal, setConfirmModal] = useState(null);
  const [trackingNumber, setTrackingNumber] = useState("");
  const [packingPhoto, setPackingPhoto] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [saving, setSaving] = useState(false);

  async function loadOrders() {
    if (!profile?.tenant_id) return;
    const { data, error } = await getPublicOrders(profile.tenant_id, activeBranch?.id);
    if (error) setMessage(error.message);
    setOrders(data || []);
    setLoading(false);
  }

  useEffect(() => {
    loadOrders();
    if (!profile?.tenant_id) return undefined;
    const timer = setInterval(loadOrders, 12000);
    return () => clearInterval(timer);
  }, [profile?.tenant_id, activeBranch?.id]);

  function openConfirmModal(order) {
    setMessage("");
    setPhotoError("");
    setConfirmModal(order);
    setTrackingNumber(order.tracking_number || "");
    setPackingPhoto(order.packing_photo || "");
  }

  function closeConfirmModal() {
    setConfirmModal(null);
    setTrackingNumber("");
    setPackingPhoto("");
    setPhotoError("");
    setSaving(false);
  }

  async function handlePhotoChange(event) {
    const file = event.target.files?.[0];
    setPhotoError("");
    if (!file) return;
    try {
      const dataUrl = await readImageAsDataUrl(file);
      setPackingPhoto(dataUrl);
    } catch (error) {
      setPhotoError(error.message);
    }
  }

  async function changeStatus(orderId, status, extras) {
    setMessage("");
    const { error } = await updatePublicOrderStatus(orderId, status, extras);
    if (error) {
      setMessage(error.message);
      return false;
    }
    await loadOrders();
    return true;
  }

  async function submitConfirmation(event) {
    event.preventDefault();
    if (!confirmModal) return;
    if (!trackingNumber.trim() && !packingPhoto) {
      setPhotoError("Agrega una fotografía o un número de guía.");
      return;
    }
    setSaving(true);
    const ok = await changeStatus(confirmModal.id, "confirmado", {
      trackingNumber,
      packingPhoto,
    });
    setSaving(false);
    if (ok) closeConfirmModal();
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Pedidos de la tienda</h1>
        <p className="mt-1 text-sm text-slate-500">
          Pedidos de {activeBranch?.name || "esta sucursal"}. Al confirmar, agrega una
          foto del armado o el número de guía para que el cliente vea el avance.
        </p>
        {orders.some((order) => order.status === "pendiente") && (
          <p className="mt-2 text-sm font-semibold text-amber-700">
            {orders.filter((order) => order.status === "pendiente").length} pedido(s)
            pendiente(s) por revisar.
          </p>
        )}
      </div>

      {message && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{message}</div>
      )}

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-xl bg-white p-8 text-center text-slate-500 shadow-sm">
          Todavía no hay pedidos públicos.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const items = order.public_order_items || order.items || [];
            return (
              <article
                key={order.id}
                className={`rounded-xl bg-white p-5 shadow-sm ring-1 ${
                  order.status === "pendiente"
                    ? "ring-amber-300"
                    : "ring-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">{order.customer_name}</p>
                    <p className="text-sm text-slate-500">{order.customer_phone}</p>
                    {order.customer_address && (
                      <p className="text-sm text-slate-500">{order.customer_address}</p>
                    )}
                    {(order.department || order.payment_method) && (
                      <p className="text-sm text-slate-500">
                        {order.department ? `${order.department}` : ""}
                        {order.municipality ? ` · ${order.municipality}` : ""}
                        {order.payment_method
                          ? ` · ${order.payment_method === "tarjeta" ? "Tarjeta" : "Depósito"}`
                          : ""}
                        {order.shipping_cost
                          ? ` · Forza Q${Number(order.shipping_cost).toFixed(2)}`
                          : ""}
                      </p>
                    )}
                    {order.deposit_reference && (
                      <p className="text-xs text-slate-400">Boleta: {order.deposit_reference}</p>
                    )}
                    <p className="mt-1 text-xs text-slate-400">
                      Folio: {order.id}
                    </p>
                    <p className="text-xs text-slate-400">
                      {new Date(order.created_at).toLocaleString("es-GT")}
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${
                        STATUS_STYLES[order.status] || STATUS_STYLES.pendiente
                      }`}
                    >
                      {STATUS_LABELS[order.status] || order.status}
                    </span>
                    <p className="mt-2 text-lg font-bold text-indigo-700">
                      {Number(order.total) > 0 ? formatMoney(order.total) : "Por confirmar"}
                    </p>
                  </div>
                </div>

                <ul className="mt-4 space-y-2 text-sm text-slate-600">
                  {items.map((item) => (
                    <li
                      key={item.id || `${item.product_id}-${item.product_name}`}
                      className="flex items-center gap-2"
                    >
                      <ProductImage
                        src={item.products?.image_url || item.image_url}
                        name={item.product_name}
                        size="sm"
                      />
                      <span>
                        {item.quantity} × {item.product_name}
                      </span>
                    </li>
                  ))}
                </ul>

                {order.notes && (
                  <p className="mt-3 text-sm text-slate-500">Nota: {order.notes}</p>
                )}

                {(order.tracking_number || order.packing_photo) && (
                  <div className="mt-4 rounded-xl bg-slate-50 p-3">
                    {order.tracking_number && (
                      <p className="text-sm text-slate-700">
                        Guía: <span className="font-semibold">{order.tracking_number}</span>
                      </p>
                    )}
                    {order.packing_photo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={order.packing_photo}
                        alt={`Armado del pedido de ${order.customer_name}`}
                        className="mt-2 max-h-48 rounded-lg object-cover"
                      />
                    )}
                  </div>
                )}

                {order.status !== "cancelado" && order.status !== "entregado" && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {order.status === "pendiente" && (
                      <button
                        type="button"
                        onClick={() => openConfirmModal(order)}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Confirmar
                      </button>
                    )}
                    {order.status === "confirmado" && (
                      <button
                        type="button"
                        onClick={() => openConfirmModal(order)}
                        className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-700"
                      >
                        Actualizar foto o guía
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => changeStatus(order.id, "entregado")}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Marcar entregado
                    </button>
                    <button
                      type="button"
                      onClick={() => changeStatus(order.id, "cancelado")}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 sm:items-center">
          <form
            onSubmit={submitConfirmation}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2 className="text-xl font-bold text-slate-900">
              {confirmModal.status === "confirmado"
                ? "Actualizar armado"
                : "Confirmar pedido"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Sube una foto de lo que se está armando o escribe el número de guía.
              El cliente podrá verlo con su folio y teléfono.
            </p>
            <p className="mt-3 text-sm font-semibold text-slate-800">
              {confirmModal.customer_name}
            </p>

            <label className="mt-4 block text-sm font-medium text-slate-700">
              Número de guía
              <input
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="Ej. GUIA-123456"
                className="mt-1 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
            </label>

            <label className="mt-4 block text-sm font-medium text-slate-700">
              Fotografía del pedido
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-indigo-700"
              />
            </label>

            {packingPhoto && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={packingPhoto}
                alt="Vista previa del armado"
                className="mt-3 max-h-48 rounded-lg object-cover"
              />
            )}

            {photoError && <p className="mt-3 text-sm text-red-600">{photoError}</p>}

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={closeConfirmModal}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold disabled:opacity-60"
              >
                Volver
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {saving
                  ? "Guardando..."
                  : confirmModal.status === "confirmado"
                    ? "Guardar"
                    : "Confirmar pedido"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
