"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  createPublicOrder,
  formatStorePrice,
  getPublicCatalog,
  getPublicCheckoutInfo,
  getPublicOrderStatus,
} from "@/src/lib/public-store-api";
import { formatAttributesSummary, CARD_FEE_RATE } from "@/src/lib/category-attributes";
import { getProductImages } from "@/src/lib/product-images";
import { calcCardFee, getForzaQuote, GUATEMALA_DEPARTMENTS } from "@/src/lib/shipping";

function cartKey(branchSlug) {
  return `pos-public-cart-${branchSlug || "tienda"}`;
}

function lastOrderKey(branchSlug) {
  return `pos-public-last-order-${branchSlug || "tienda"}`;
}

const STATUS_LABELS = {
  pendiente: "Pendiente",
  confirmado: "En armado",
  entregado: "Entregado",
  cancelado: "Cancelado",
};

const STATUS_HINTS = {
  pendiente: "Estamos revisando tu pedido.",
  confirmado: "Tu pedido se está armando. Aquí ves la foto o la guía.",
  entregado: "Tu pedido ya fue entregado.",
  cancelado: "Este pedido fue cancelado.",
};

function readLastOrder(branchSlug) {
  if (typeof window === "undefined") return { orderId: "", phone: "" };
  try {
    return JSON.parse(localStorage.getItem(lastOrderKey(branchSlug)) || "{}");
  } catch {
    return { orderId: "", phone: "" };
  }
}

function readCart(branchSlug) {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(cartKey(branchSlug)) || "[]");
  } catch {
    return [];
  }
}

function productInitial(name) {
  return (name || "?").charAt(0).toUpperCase();
}

export default function PublicStore({ branchSlug }) {
  const [catalog, setCatalog] = useState({ tenant: null, branch: null, categories: [], products: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [form, setForm] = useState({
    name: "",
    phone: "",
    address: "",
    notes: "",
    department: "",
    municipality: "",
    paymentMethod: "deposito",
    depositReference: "",
  });
  const [checkoutInfo, setCheckoutInfo] = useState({
    bank_name: "",
    bank_account: "",
    bank_holder: "",
    card_fee_rate: CARD_FEE_RATE,
  });
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [activeImage, setActiveImage] = useState(0);
  const [trackingOpen, setTrackingOpen] = useState(false);
  const [trackingForm, setTrackingForm] = useState({ orderId: "", phone: "" });
  const [trackingResult, setTrackingResult] = useState(null);
  const [trackingError, setTrackingError] = useState("");
  const [trackingLoading, setTrackingLoading] = useState(false);

  useEffect(() => {
    setCart(readCart(branchSlug));
    const lastOrder = readLastOrder(branchSlug);
    if (lastOrder.orderId || lastOrder.phone) {
      setTrackingForm({
        orderId: lastOrder.orderId || "",
        phone: lastOrder.phone || "",
      });
    }
    async function load() {
      setLoading(true);
      const { data, error: loadError } = await getPublicCatalog(branchSlug);
      if (loadError) {
        setError(loadError.message || "No se pudo cargar el catálogo.");
      } else {
        setCatalog({
          tenant: data?.tenant || { name: "Sandy" },
          branch: data?.branch || null,
          categories: data?.categories || [],
          products: data?.products || [],
        });
      }
      setLoading(false);
    }
    load();
  }, [branchSlug]);

  useEffect(() => {
    localStorage.setItem(cartKey(branchSlug), JSON.stringify(cart));
  }, [cart, branchSlug]);

  const products = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (catalog.products || []).filter((product) => {
      const matchesCategory = category === "all" || product.category_id === category;
      const haystack = `${product.name} ${product.sku || ""} ${product.category_name || ""}`.toLowerCase();
      return matchesCategory && (!term || haystack.includes(term));
    });
  }, [catalog.products, category, search]);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = cart.reduce(
    (sum, item) => sum + Number(item.price || 0) * item.quantity,
    0
  );
  const shippingQuote = getForzaQuote(form.department);
  const cardFee = form.paymentMethod === "tarjeta" ? calcCardFee(cartTotal, checkoutInfo.card_fee_rate) : 0;
  const orderTotal = cartTotal + (shippingQuote.cost || 0) + cardFee;
  const hasUnpriced = cart.some((item) => Number(item.price) <= 0);

  function addToCart(product) {
    if (product.stock <= 0) return;
    setCart((current) => {
      const existing = current.find((item) => item.id === product.id);
      if (existing) {
        if (existing.quantity >= product.stock) return current;
        return current.map((item) =>
          item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [
        ...current,
        {
          id: product.id,
          name: product.name,
          price: Number(product.price) || 0,
          stock: product.stock,
          image_url: product.image_url,
          quantity: 1,
        },
      ];
    });
    setCartOpen(true);
  }

  function changeQty(productId, delta) {
    setCart((current) =>
      current
        .map((item) => {
          if (item.id !== productId) return item;
          const next = Math.max(0, Math.min(item.stock, item.quantity + delta));
          return { ...item, quantity: next };
        })
        .filter((item) => item.quantity > 0)
    );
  }

  async function submitOrder(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    const quote = getForzaQuote(form.department);
    const fee = form.paymentMethod === "tarjeta" ? calcCardFee(cartTotal, checkoutInfo.card_fee_rate) : 0;
    const { data, error: orderError } = await createPublicOrder({
      branchId: catalog.branch?.id,
      customerName: form.name,
      customerPhone: form.phone,
      customerAddress: form.address,
      notes: form.notes,
      items: cart.map((item) => ({ product_id: item.id, quantity: item.quantity })),
      paymentMethod: form.paymentMethod,
      department: form.department,
      municipality: form.municipality,
      shippingCost: quote.cost,
      depositReference: form.depositReference,
      cardFee: fee,
    });
    setSubmitting(false);
    if (orderError) {
      setError(orderError.message || "No se pudo registrar el pedido.");
      return;
    }
    const lastOrder = { orderId: data.order_id, phone: form.phone.trim() };
    localStorage.setItem(lastOrderKey(branchSlug), JSON.stringify(lastOrder));
    setTrackingForm(lastOrder);
    setConfirmation({
      orderId: data.order_id,
      total: data.total,
      name: form.name,
      phone: form.phone.trim(),
    });
    setCart([]);
    setCheckoutOpen(false);
    setCartOpen(false);
    const refreshed = await getPublicCatalog(branchSlug);
    if (refreshed.data) {
      setCatalog({
        tenant: refreshed.data.tenant,
        branch: refreshed.data.branch || null,
        categories: refreshed.data.categories || [],
        products: refreshed.data.products || [],
      });
    }
  }

  function openTracking(prefill) {
    setTrackingError("");
    setTrackingResult(null);
    if (prefill) {
      setTrackingForm({
        orderId: prefill.orderId || "",
        phone: prefill.phone || "",
      });
    }
    setTrackingOpen(true);
  }

  async function lookupOrder(event) {
    event.preventDefault();
    setTrackingLoading(true);
    setTrackingError("");
    setTrackingResult(null);
    const { data, error: lookupError } = await getPublicOrderStatus(
      trackingForm.orderId,
      trackingForm.phone
    );
    setTrackingLoading(false);
    if (lookupError) {
      setTrackingError(lookupError.message || "No se pudo consultar el pedido.");
      return;
    }
    setTrackingResult(data);
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-40 border-b border-indigo-900 bg-indigo-950 text-white shadow-lg">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3">
          <Link href="/" className="flex items-center gap-3">
            {catalog.branch?.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={catalog.branch.logo_url}
                alt={catalog.branch.name || "Sucursal"}
                className="h-10 w-10 rounded-xl object-cover"
              />
            ) : (
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-lg font-bold">
                {(catalog.branch?.name || catalog.tenant?.name || "S").charAt(0).toUpperCase()}
              </span>
            )}
            <span>
              <span className="block text-sm font-bold tracking-tight">
                {catalog.branch?.name || catalog.tenant?.name || "Sandy"}
              </span>
              <span className="block text-[11px] text-indigo-300">
                {catalog.branch?.address || "Tienda en línea"}
              </span>
            </span>
          </Link>

          <div className="ml-auto hidden flex-1 max-w-md md:block">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar productos..."
              className="w-full rounded-full border border-indigo-800 bg-indigo-900 px-4 py-2 text-sm text-white outline-none placeholder:text-indigo-300 focus:border-indigo-400"
            />
          </div>

          <button
            type="button"
            onClick={() => openTracking()}
            className="rounded-full border border-indigo-700 px-3 py-2 text-xs font-semibold text-indigo-100 hover:bg-indigo-900"
          >
            Consultar pedido
          </button>
          <Link
            href="/login"
            className="rounded-full border border-indigo-700 px-3 py-2 text-xs font-semibold text-indigo-100 hover:bg-indigo-900"
          >
            Personal
          </Link>
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="relative rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold hover:bg-indigo-500"
          >
            Carrito
            {cartCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1 text-[11px] font-bold text-indigo-700">
                {cartCount}
              </span>
            )}
          </button>
        </div>
        <div className="border-t border-indigo-900 px-4 py-2 md:hidden">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar productos..."
            className="w-full rounded-full border border-indigo-800 bg-indigo-900 px-4 py-2 text-sm text-white outline-none placeholder:text-indigo-300"
          />
        </div>
      </header>

      <section className="bg-gradient-to-r from-indigo-950 via-indigo-900 to-slate-900 text-white">
        <div className="mx-auto max-w-7xl px-4 py-10">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">
            Catálogo público
          </p>
          <h1 className="mt-2 max-w-2xl text-3xl font-extrabold tracking-tight sm:text-4xl">
            Elige tus productos y arma tu pedido
          </h1>
          <p className="mt-3 max-w-xl text-sm text-indigo-100">
            {catalog.branch?.name
              ? `Catálogo de ${catalog.branch.name}. El stock y los pedidos son solo de esta sucursal.`
              : "Mary Kay, ropa de niños y carteras. Agrega al carrito y envía tus datos para confirmar la compra."}
          </p>
        </div>
      </section>

      <main className="mx-auto max-w-7xl px-4 py-6 pb-28">
        <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategory("all")}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${
              category === "all"
                ? "bg-indigo-600 text-white"
                : "bg-white text-slate-600 ring-1 ring-slate-200"
            }`}
          >
            Todos
          </button>
          {catalog.categories.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setCategory(item.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${
                category === item.id
                  ? "bg-indigo-600 text-white"
                  : "bg-white text-slate-600 ring-1 ring-slate-200"
              }`}
            >
              {item.name}
            </button>
          ))}
        </div>

        {loading && (
          <div className="flex justify-center py-20">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
          </div>
        )}

        {error && !checkoutOpen && (
          <div className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        )}

        {!loading && products.length === 0 && (
          <div className="rounded-2xl bg-white p-10 text-center text-slate-500 shadow-sm">
            No hay productos con ese filtro.
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {products.map((product) => {
            const inCart = cart.find((item) => item.id === product.id)?.quantity || 0;
            const soldOut = product.stock <= 0;
            return (
              <article
                key={product.id}
                className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200"
              >
                <div className="relative flex aspect-square items-center justify-center bg-indigo-50">
                  {getProductImages(product)[0] ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProduct(product);
                        setActiveImage(0);
                      }}
                      className="h-full w-full"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={getProductImages(product)[0]}
                        alt={product.name}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ) : (
                    <span className="text-4xl font-bold text-indigo-400">
                      {productInitial(product.name)}
                    </span>
                  )}
                  <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                    {product.category_name}
                  </span>
                </div>
                <div className="flex flex-1 flex-col p-3">
                  <h2 className="line-clamp-2 text-sm font-semibold text-slate-800">
                    {product.name}
                  </h2>
                  <p className="mt-1 line-clamp-1 text-[11px] text-slate-400">
                    {formatAttributesSummary(product.category_name, product.attributes) ||
                      product.sku ||
                      "Disponible"}
                  </p>
                  <p className="mt-2 text-base font-bold text-indigo-700">
                    {formatStorePrice(product.price)}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {soldOut ? "Agotado" : `${product.stock} disponibles`}
                  </p>
                  <button
                    type="button"
                    disabled={soldOut || inCart >= product.stock}
                    onClick={() => addToCart(product)}
                    className="mt-3 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {soldOut ? "Sin stock" : inCart ? `Agregar otro (${inCart})` : "Agregar"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </main>

      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 p-3 backdrop-blur md:hidden">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex w-full items-center justify-between rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white"
          >
            <span>{cartCount} productos</span>
            <span>{hasUnpriced ? "Ver pedido" : formatStorePrice(cartTotal)}</span>
          </button>
        </div>
      )}

      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50">
          <button
            type="button"
            className="h-full flex-1"
            aria-label="Cerrar carrito"
            onClick={() => setCartOpen(false)}
          />
          <aside className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-lg font-bold">Tu pedido</h2>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
              >
                Cerrar
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {cart.length === 0 && (
                <p className="text-sm text-slate-500">Aún no agregaste productos.</p>
              )}
              {cart.map((item) => (
                <div key={item.id} className="flex gap-3 rounded-xl bg-slate-50 p-3">
                  {item.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.image_url}
                      alt={item.name}
                      className="h-14 w-14 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-indigo-100 font-bold text-indigo-600">
                      {productInitial(item.name)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{item.name}</p>
                    <p className="text-xs text-indigo-700">{formatStorePrice(item.price)}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => changeQty(item.id, -1)}
                        className="h-7 w-7 rounded-lg bg-white ring-1 ring-slate-200"
                      >
                        -
                      </button>
                      <span className="w-6 text-center text-sm font-semibold">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => changeQty(item.id, 1)}
                        className="h-7 w-7 rounded-lg bg-white ring-1 ring-slate-200"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="border-t border-slate-200 p-5">
              <div className="mb-3 flex items-center justify-between text-sm">
                <span className="text-slate-500">Total</span>
                <span className="text-lg font-bold text-indigo-700">
                  {hasUnpriced ? "Por confirmar" : formatStorePrice(cartTotal)}
                </span>
              </div>
              {hasUnpriced && (
                <p className="mb-3 text-xs text-slate-500">
                  Algunos productos aún no tienen precio. El pedido queda pendiente de confirmación.
                </p>
              )}
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={async () => {
                  setCartOpen(false);
                  setCheckoutOpen(true);
                  const { data } = await getPublicCheckoutInfo();
                  if (data) setCheckoutInfo((current) => ({ ...current, ...data }));
                }}
                className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-300"
              >
                Continuar compra
              </button>
            </div>
          </aside>
        </div>
      )}

      {selectedProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                  {selectedProduct.category_name}
                </p>
                <h2 className="text-xl font-bold text-slate-900">{selectedProduct.name}</h2>
              </div>
              <button type="button" onClick={() => setSelectedProduct(null)} className="text-sm text-slate-500">
                Cerrar
              </button>
            </div>
            <div className="mt-4 overflow-hidden rounded-2xl bg-indigo-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={getProductImages(selectedProduct)[activeImage]}
                alt={selectedProduct.name}
                className="h-72 w-full object-contain"
              />
            </div>
            <div className="mt-3 flex gap-2 overflow-x-auto">
              {getProductImages(selectedProduct).map((src, index) => (
                <button
                  key={`${selectedProduct.id}-${index}`}
                  type="button"
                  onClick={() => setActiveImage(index)}
                  className={`h-16 w-16 overflow-hidden rounded-xl ring-2 ${
                    activeImage === index ? "ring-indigo-600" : "ring-transparent"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
            <p className="mt-3 text-sm text-slate-500">
              {formatAttributesSummary(selectedProduct.category_name, selectedProduct.attributes)}
            </p>
            <p className="mt-2 text-lg font-bold text-indigo-700">
              {formatStorePrice(selectedProduct.price)}
            </p>
            <button
              type="button"
              disabled={selectedProduct.stock <= 0}
              onClick={() => {
                addToCart(selectedProduct);
                setSelectedProduct(null);
              }}
              className="mt-4 w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white disabled:bg-slate-300"
            >
              Agregar al carrito
            </button>
          </div>
        </div>
      )}

      {checkoutOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 sm:items-center">
          <form
            onSubmit={submitOrder}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2 className="text-xl font-bold">Confirmar compra</h2>
            <p className="mt-1 text-sm text-slate-500">
              Elige departamento, pago y datos de entrega. El envío va por Forza.
            </p>
            <div className="mt-4 space-y-3">
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Nombre completo"
                className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
              <input
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="Teléfono"
                className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
              <select
                required
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500"
              >
                <option value="">Departamento de envío</option>
                {GUATEMALA_DEPARTMENTS.map((department) => (
                  <option key={department} value={department}>
                    {department}
                  </option>
                ))}
              </select>
              <input
                value={form.municipality}
                onChange={(e) => setForm({ ...form, municipality: e.target.value })}
                placeholder="Municipio"
                className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
              <input
                required
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="Dirección exacta de entrega"
                className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, paymentMethod: "deposito" })}
                  className={`rounded-xl border px-3 py-2 text-sm font-semibold ${
                    form.paymentMethod === "deposito"
                      ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                      : "border-slate-200"
                  }`}
                >
                  Depósito
                </button>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, paymentMethod: "tarjeta" })}
                  className={`rounded-xl border px-3 py-2 text-sm font-semibold ${
                    form.paymentMethod === "tarjeta"
                      ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                      : "border-slate-200"
                  }`}
                >
                  Tarjeta
                </button>
              </div>
              {form.paymentMethod === "deposito" && (
                <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                  <p className="font-semibold text-slate-800">Datos para depósito</p>
                  <p>{checkoutInfo.bank_name || "Configura el banco en Administración"}</p>
                  <p>{checkoutInfo.bank_account || "Cuenta pendiente de configurar"}</p>
                  <p>{checkoutInfo.bank_holder || ""}</p>
                  <input
                    value={form.depositReference}
                    onChange={(e) => setForm({ ...form, depositReference: e.target.value })}
                    placeholder="Número de boleta o referencia"
                    className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              )}
              {form.department && (
                <p className="text-xs text-slate-500">
                  Forza {shippingQuote.zone}: {formatStorePrice(shippingQuote.cost)} · {shippingQuote.eta}
                </p>
              )}
              <p className="text-sm font-semibold text-indigo-700">
                Total con envío: {formatStorePrice(orderTotal)}
                {cardFee > 0 ? ` (incluye recargo de tarjeta ${formatStorePrice(cardFee)})` : ""}
              </p>
              <textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Notas del pedido"
                rows={3}
                className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
            </div>
            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold"
              >
                Volver
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {submitting ? "Enviando..." : "Enviar pedido"}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-xl text-emerald-700">
              ✓
            </div>
            <h2 className="text-xl font-bold">Pedido recibido</h2>
            <p className="mt-2 text-sm text-slate-500">
              Gracias, {confirmation.name}. Tu pedido quedó registrado y te contactaremos
              para confirmarlo.
            </p>
            <p className="mt-3 break-all text-xs text-slate-400">Folio: {confirmation.orderId}</p>
            <p className="mt-2 text-xs text-slate-500">
              Guarda el folio y tu teléfono para consultar la foto o la guía cuando
              empecemos a armar tu pedido.
            </p>
            <button
              type="button"
              onClick={() => {
                setConfirmation(null);
                openTracking({
                  orderId: confirmation.orderId,
                  phone: confirmation.phone,
                });
              }}
              className="mt-5 w-full rounded-xl border border-indigo-200 py-2.5 text-sm font-semibold text-indigo-700"
            >
              Consultar este pedido
            </button>
            <button
              type="button"
              onClick={() => setConfirmation(null)}
              className="mt-2 w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white"
            >
              Seguir viendo productos
            </button>
          </div>
        </div>
      )}

      {trackingOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 sm:items-center">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="text-xl font-bold">Consultar pedido</h2>
            <p className="mt-1 text-sm text-slate-500">
              Ingresa el folio y el teléfono con el que hiciste la compra.
            </p>
            <form onSubmit={lookupOrder} className="mt-4 space-y-3">
              <input
                required
                value={trackingForm.orderId}
                onChange={(e) =>
                  setTrackingForm({ ...trackingForm, orderId: e.target.value })
                }
                placeholder="Folio del pedido"
                className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
              <input
                required
                value={trackingForm.phone}
                onChange={(e) =>
                  setTrackingForm({ ...trackingForm, phone: e.target.value })
                }
                placeholder="Teléfono"
                className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
              {trackingError && <p className="text-sm text-red-600">{trackingError}</p>}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTrackingOpen(false)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold"
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={trackingLoading}
                  className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {trackingLoading ? "Consultando..." : "Consultar"}
                </button>
              </div>
            </form>

            {trackingResult && (
              <div className="mt-5 rounded-xl bg-slate-50 p-4">
                <p className="text-sm font-semibold text-indigo-700">
                  {STATUS_LABELS[trackingResult.status] || trackingResult.status}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {STATUS_HINTS[trackingResult.status] || ""}
                </p>
                <ul className="mt-3 space-y-1 text-sm text-slate-600">
                  {(trackingResult.items || []).map((item) => (
                    <li key={`${item.product_name}-${item.quantity}`}>
                      {item.quantity} × {item.product_name}
                    </li>
                  ))}
                </ul>
                {trackingResult.tracking_number && (
                  <p className="mt-3 text-sm text-slate-800">
                    Guía:{" "}
                    <span className="font-semibold">{trackingResult.tracking_number}</span>
                  </p>
                )}
                {trackingResult.packing_photo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={trackingResult.packing_photo}
                    alt="Foto del pedido en armado"
                    className="mt-3 max-h-64 w-full rounded-lg object-cover"
                  />
                )}
                {trackingResult.status === "pendiente" &&
                  !trackingResult.tracking_number &&
                  !trackingResult.packing_photo && (
                    <p className="mt-3 text-xs text-slate-500">
                      Cuando confirmemos el pedido verás aquí la foto o el número de guía.
                    </p>
                  )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
