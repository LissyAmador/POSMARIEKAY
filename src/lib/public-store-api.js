import { isDemoMode } from "./demo-mode";
import { supabase } from "@/src/utils/supabase/client";
import { getDemoStore, updateDemoStore, uuid } from "./demo/store";
import { SANDY_TENANT_ID } from "./demo/sandy-seed";

export const STORE_TENANT_ID =
  process.env.NEXT_PUBLIC_STORE_TENANT_ID || SANDY_TENANT_ID;

const DEMO_ORDERS_KEY = "pos-public-orders";

export function slugifyBranchName(name) {
  const slug = String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/sandy\s*[—-]\s*/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || "sucursal";
}

export function getPublicStorePath(branch) {
  const slug = branch?.public_slug || slugifyBranchName(branch?.name);
  return `/tienda/${slug}`;
}

export function getPublicStoreUrl(branch, origin) {
  const path = getPublicStorePath(branch);
  if (origin) return `${origin}${path}`;
  if (typeof window !== "undefined") return `${window.location.origin}${path}`;
  return path;
}

function readDemoOrders() {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(DEMO_ORDERS_KEY) || "[]");
  } catch {
    return [];
  }
}

function writeDemoOrders(orders) {
  localStorage.setItem(DEMO_ORDERS_KEY, JSON.stringify(orders));
}

function demoBranches() {
  const store = getDemoStore();
  return (store.branches || [])
    .filter((branch) => branch.tenant_id === STORE_TENANT_ID)
    .map((branch) => ({
      id: branch.id,
      name: branch.name,
      address: branch.address,
      public_slug: branch.public_slug || slugifyBranchName(branch.name),
      logo_url: branch.logo_url || null,
    }));
}

function demoCatalog(branchSlug) {
  const store = getDemoStore();
  const tenant =
    store.tenants.find((t) => t.id === STORE_TENANT_ID) || store.tenants[0];
  const branch = demoBranches().find((item) => item.public_slug === branchSlug);
  if (!branch) {
    return { error: { message: "Sucursal no encontrada" } };
  }
  const categories = (store.categories || [])
    .filter((c) => c.tenant_id === tenant.id)
    .map((c) => ({ id: c.id, name: c.name }));

  const products = (store.products || [])
    .filter(
      (p) =>
        p.tenant_id === tenant.id &&
        (store.inventory || []).some(
          (row) => row.product_id === p.id && row.branch_id === branch.id
        )
    )
    .map((p) => {
      const category = categories.find((c) => c.id === p.category_id);
      const stock = (store.inventory || [])
        .filter((i) => i.product_id === p.id && i.branch_id === branch.id)
        .reduce((sum, i) => sum + Number(i.stock || 0), 0);
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        price: Number(p.price) || 0,
        image_url: p.image_url,
        category_id: p.category_id,
        category_name: category?.name || "Sin categoría",
        attributes: p.attributes || {},
        stock,
      };
    });

  const usedCategoryIds = new Set(products.map((product) => product.category_id));

  return {
    tenant: { id: tenant.id, name: tenant.name },
    branch,
    categories: categories.filter((category) => usedCategoryIds.has(category.id)),
    products,
  };
}

export async function getPublicStorefronts() {
  if (isDemoMode()) {
    const store = getDemoStore();
    const tenant =
      store.tenants.find((t) => t.id === STORE_TENANT_ID) || store.tenants[0];
    return {
      data: {
        tenant: { id: tenant.id, name: tenant.name },
        branches: demoBranches(),
      },
      error: null,
    };
  }

  const { data, error } = await supabase.rpc("get_public_storefronts", {
    p_tenant_id: STORE_TENANT_ID,
  });
  return { data, error };
}

export async function getPublicCatalog(branchSlug) {
  if (isDemoMode()) {
    const catalog = demoCatalog(branchSlug);
    if (catalog.error) return { data: null, error: catalog.error };
    return { data: catalog, error: null };
  }

  const { data, error } = await supabase.rpc("get_public_catalog", {
    p_tenant_id: STORE_TENANT_ID,
    p_branch_slug: branchSlug,
  });
  return { data, error };
}

export async function getPublicCheckoutInfo() {
  if (isDemoMode()) {
    return {
      data: { bank_name: "", bank_account: "", bank_holder: "", card_fee_rate: 0.05 },
      error: null,
    };
  }

  const { data, error } = await supabase.rpc("get_public_checkout_info", {
    p_tenant_id: STORE_TENANT_ID,
  });
  return { data, error };
}

export async function createPublicOrder({
  branchId,
  customerName,
  customerPhone,
  customerAddress,
  notes,
  items,
  paymentMethod,
  department,
  municipality,
  shippingCost,
  depositReference,
  cardFee,
}) {
  if (isDemoMode()) {
    const branch = demoBranches().find((item) => item.id === branchId);
    if (!branch) return { error: { message: "Sucursal no encontrada" } };
    const catalog = demoCatalog(branch.public_slug);
    if (catalog.error) return { error: catalog.error };
    const orderItems = [];
    let total = 0;

    for (const item of items) {
      const product = catalog.products.find((p) => p.id === item.product_id);
      if (!product) return { error: { message: "Producto no disponible" } };
      if (product.stock < item.quantity) {
        return { error: { message: `Stock insuficiente para ${product.name}` } };
      }
      const line = Number(product.price) * item.quantity;
      total += line;
      orderItems.push({
        product_id: product.id,
        product_name: product.name,
        quantity: item.quantity,
        unit_price: Number(product.price) || 0,
        line_total: line,
      });
    }

    updateDemoStore((store) => {
      for (const item of items) {
        const row = store.inventory.find(
          (i) => i.product_id === item.product_id && i.branch_id === branchId
        );
        if (row) row.stock -= item.quantity;
      }
      return store;
    });

    const shipping = Number(shippingCost) || 0;
    const fee = paymentMethod === "tarjeta" ? Number(cardFee) || 0 : 0;
    const order = {
      id: uuid(),
      tenant_id: STORE_TENANT_ID,
      branch_id: branchId,
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim(),
      customer_address: customerAddress?.trim() || "",
      notes: notes?.trim() || "",
      tracking_number: "",
      packing_photo: "",
      payment_method: paymentMethod || "deposito",
      department: department || "",
      municipality: municipality || "",
      shipping_cost: shipping,
      shipping_carrier: "Forza Delivery Express",
      deposit_reference: depositReference || "",
      card_fee: fee,
      status: "pendiente",
      total: total + shipping + fee,
      created_at: new Date().toISOString(),
      items: orderItems,
    };
    writeDemoOrders([order, ...readDemoOrders()]);
    return { data: { order_id: order.id, total: order.total, status: "pendiente" }, error: null };
  }

  const { data, error } = await supabase.rpc("create_public_order", {
    p_tenant_id: STORE_TENANT_ID,
    p_customer_name: customerName,
    p_customer_phone: customerPhone,
    p_customer_address: customerAddress || "",
    p_notes: notes || "",
    p_items: items,
    p_branch_id: branchId,
    p_payment_method: paymentMethod || "deposito",
    p_department: department || "",
    p_municipality: municipality || "",
    p_shipping_cost: Number(shippingCost) || 0,
    p_deposit_reference: depositReference || "",
    p_card_fee: Number(cardFee) || 0,
  });

  if (!error && data?.order_id) {
    try {
      await fetch("/api/notify-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: data.order_id,
          phone: customerPhone,
        }),
      });
    } catch {
      // El pedido ya quedó guardado aunque falle el aviso externo.
    }
  }

  return { data, error };
}

export async function getPendingPublicOrders(tenantId, branchId) {
  if (isDemoMode()) {
    return {
      data: readDemoOrders().filter(
        (order) =>
          order.tenant_id === tenantId &&
          order.status === "pendiente" &&
          (!branchId || order.branch_id === branchId)
      ),
      error: null,
    };
  }

  let query = supabase
    .from("public_orders")
    .select("id, customer_name, customer_phone, total, status, created_at, branch_id")
    .eq("tenant_id", tenantId)
    .eq("status", "pendiente")
    .order("created_at", { ascending: false });

  if (branchId) query = query.eq("branch_id", branchId);

  const { data, error } = await query;
  return { data: data || [], error };
}

export async function getPublicOrders(tenantId, branchId) {
  if (isDemoMode()) {
    return {
      data: readDemoOrders().filter(
        (order) => order.tenant_id === tenantId && (!branchId || order.branch_id === branchId)
      ),
      error: null,
    };
  }

  let query = supabase
    .from("public_orders")
    .select("*, public_order_items(*, products(image_url))")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false });

  if (branchId) query = query.eq("branch_id", branchId);

  const { data, error } = await query;
  return { data, error };
}

function digitsOnly(value) {
  return String(value || "").replace(/\D/g, "");
}

export async function updatePublicOrderStatus(orderId, status, extras = {}) {
  const trackingNumber = extras.trackingNumber?.trim() || "";
  const packingPhoto = extras.packingPhoto || "";

  if (isDemoMode()) {
    const orders = readDemoOrders();
    const order = orders.find((o) => o.id === orderId);
    if (!order) return { error: { message: "Pedido no encontrado" } };
    if (order.status === "cancelado") {
      return { error: { message: "El pedido ya está cancelado" } };
    }
    const nextTracking = trackingNumber || order.tracking_number || "";
    const nextPhoto = packingPhoto || order.packing_photo || "";
    if (status === "confirmado" && !nextTracking && !nextPhoto) {
      return {
        error: {
          message: "Agrega una fotografía o un número de guía para confirmar el pedido",
        },
      };
    }
    if (status === "cancelado") {
      updateDemoStore((store) => {
        for (const item of order.items || []) {
          const row = store.inventory.find(
            (i) =>
              i.product_id === item.product_id &&
              (!order.branch_id || i.branch_id === order.branch_id)
          );
          if (row) row.stock += item.quantity;
        }
        return store;
      });
    }
    order.status = status;
    if (nextTracking) order.tracking_number = nextTracking;
    if (nextPhoto) order.packing_photo = nextPhoto;
    order.updated_at = new Date().toISOString();
    writeDemoOrders(orders);
    return {
      data: {
        order_id: orderId,
        status,
        tracking_number: order.tracking_number || null,
        has_photo: Boolean(order.packing_photo),
      },
      error: null,
    };
  }

  const { data, error } = await supabase.rpc("update_public_order_status", {
    p_order_id: orderId,
    p_status: status,
    p_tracking_number: trackingNumber || null,
    p_packing_photo: packingPhoto || null,
  });
  return { data, error };
}

export async function getPublicOrderStatus(orderId, customerPhone) {
  const folio = String(orderId || "").trim();
  const phone = String(customerPhone || "").trim();
  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (!uuidPattern.test(folio)) {
    return { error: { message: "Revisa el folio del pedido" } };
  }

  if (isDemoMode()) {
    const order = readDemoOrders().find(
      (item) =>
        item.id === folio && digitsOnly(item.customer_phone) === digitsOnly(phone)
    );
    if (!order) {
      return { error: { message: "No encontramos un pedido con esos datos" } };
    }
    return {
      data: {
        id: order.id,
        status: order.status,
        customer_name: order.customer_name,
        total: order.total,
        tracking_number: order.tracking_number || null,
        packing_photo: order.packing_photo || null,
        created_at: order.created_at,
        updated_at: order.updated_at,
        items: (order.items || []).map((item) => ({
          product_name: item.product_name,
          quantity: item.quantity,
          unit_price: item.unit_price,
          line_total: item.line_total,
        })),
      },
      error: null,
    };
  }

  const { data, error } = await supabase.rpc("get_public_order_status", {
    p_order_id: folio,
    p_customer_phone: phone,
  });
  return { data, error };
}

export function formatStorePrice(amount) {
  const value = Number(amount) || 0;
  if (value <= 0) return "Consultar precio";
  return new Intl.NumberFormat("es-GT", {
    style: "currency",
    currency: "GTQ",
  }).format(value);
}
