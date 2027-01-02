import { createClient } from "@supabase/supabase-js";
import {
  DEFAULT_SUPABASE_ANON_KEY,
  DEFAULT_SUPABASE_URL,
} from "@/src/lib/supabase-config";

function money(value) {
  return `Q${Number(value || 0).toFixed(2)}`;
}

function buildMessage(bundle) {
  return [
    `Nuevo pedido web en ${bundle.branch_name || "la tienda"}`,
    `Cliente: ${bundle.customer_name}`,
    `Teléfono: ${bundle.customer_phone}`,
    `Dirección: ${bundle.customer_address || "Sin dirección"}`,
    `Departamento: ${bundle.department || "Sin departamento"}`,
    bundle.municipality ? `Municipio: ${bundle.municipality}` : null,
    `Pago: ${bundle.payment_method === "tarjeta" ? "Tarjeta" : "Depósito"}`,
    `Envío Forza: ${money(bundle.shipping_cost)}`,
    `Total: ${money(bundle.total)}`,
    `Folio: ${bundle.order_id}`,
  ]
    .filter(Boolean)
    .join("\n");
}

async function sendTelegram(token, chatId, text) {
  if (!token || !chatId) return { skipped: true };
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  return { ok: response.ok };
}

async function sendWhatsApp(phone, apiKey, text) {
  if (!phone || !apiKey) return { skipped: true };
  const url = new URL("https://api.callmebot.com/whatsapp.php");
  url.searchParams.set("phone", phone);
  url.searchParams.set("text", text);
  url.searchParams.set("apikey", apiKey);
  const response = await fetch(url);
  return { ok: response.ok };
}

async function sendEmail(to, text) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFY_FROM_EMAIL || "pedidos@posmariekay.local";
  if (!to || !apiKey) return { skipped: true };
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "Nuevo pedido web",
      text,
    }),
  });
  return { ok: response.ok };
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const orderId = String(body.orderId || "").trim();
  const phone = String(body.phone || "").trim();
  if (!orderId || !phone) {
    return Response.json({ error: "Faltan datos del pedido" }, { status: 400 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY
  );

  const { data, error } = await supabase.rpc("get_order_notify_bundle", {
    p_order_id: orderId,
    p_customer_phone: phone,
  });

  if (error || !data) {
    return Response.json({ error: error?.message || "No se pudo leer el pedido" }, { status: 400 });
  }

  let secrets = {};
  if (process.env.NOTIFY_RPC_SECRET) {
    const secretRes = await supabase.rpc("get_order_notify_secrets", {
      p_order_id: orderId,
      p_customer_phone: phone,
      p_secret: process.env.NOTIFY_RPC_SECRET,
    });
    if (!secretRes.error && secretRes.data) secrets = secretRes.data;
  }

  const text = buildMessage(data);
  const results = {
    telegram: await sendTelegram(
      secrets.telegram_bot_token || process.env.TELEGRAM_BOT_TOKEN,
      data.notify_telegram_chat || process.env.TELEGRAM_CHAT_ID,
      text
    ),
    whatsapp: await sendWhatsApp(
      data.notify_whatsapp || process.env.NOTIFY_WHATSAPP,
      secrets.whatsapp_api_key || process.env.WHATSAPP_API_KEY,
      text
    ),
    email: await sendEmail(data.notify_email || process.env.NOTIFY_EMAIL, text),
  };

  return Response.json({ ok: true, results });
}
