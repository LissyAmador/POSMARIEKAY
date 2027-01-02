-- Crecimiento de tiendas: fotos, envíos Forza, pagos, avisos y usuarios por sucursal

CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS image_urls JSONB NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.products
SET image_urls = jsonb_build_array(image_url)
WHERE image_url IS NOT NULL
  AND image_url <> ''
  AND (image_urls IS NULL OR image_urls = '[]'::jsonb);

ALTER TABLE public.public_orders
  ADD COLUMN IF NOT EXISTS payment_method TEXT,
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS municipality TEXT,
  ADD COLUMN IF NOT EXISTS shipping_cost DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS shipping_carrier TEXT,
  ADD COLUMN IF NOT EXISTS deposit_reference TEXT,
  ADD COLUMN IF NOT EXISTS card_fee DECIMAL(12, 2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.store_settings (
  tenant_id UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  bank_name TEXT,
  bank_account TEXT,
  bank_holder TEXT,
  notify_email TEXT,
  notify_whatsapp TEXT,
  notify_telegram_chat TEXT,
  telegram_bot_token TEXT,
  whatsapp_api_key TEXT,
  notify_rpc_secret TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS notify_rpc_secret TEXT;

ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "store_settings_admin" ON public.store_settings;
CREATE POLICY "store_settings_admin" ON public.store_settings
  FOR ALL TO authenticated
  USING (
    tenant_id = public.get_my_tenant_id()
    AND public.get_my_role() = 'admin_org'
  )
  WITH CHECK (
    tenant_id = public.get_my_tenant_id()
    AND public.get_my_role() = 'admin_org'
  );

INSERT INTO public.categories (tenant_id, name)
SELECT 'a0000000-0000-4000-8000-000000000004', name
FROM (VALUES ('ZAPATOS'), ('CAMISOLAS'), ('PELOTAS')) AS v(name)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.categories c
  WHERE c.tenant_id = 'a0000000-0000-4000-8000-000000000004'
    AND upper(c.name) = v.name
);

INSERT INTO public.store_settings (tenant_id)
VALUES ('a0000000-0000-4000-8000-000000000004')
ON CONFLICT (tenant_id) DO NOTHING;

UPDATE public.roles
SET permissions = '["pos.vender","inventario.gestionar","caja.gestionar","creditos.gestionar","recibos.gestionar","reportes.ver","intercambios.gestionar"]'::jsonb
WHERE slug = 'vendedor'
  AND tenant_id = 'a0000000-0000-4000-8000-000000000004';

CREATE OR REPLACE FUNCTION public.get_public_checkout_info(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.store_settings%ROWTYPE;
BEGIN
  SELECT * INTO v_settings
  FROM public.store_settings
  WHERE tenant_id = p_tenant_id;

  RETURN jsonb_build_object(
    'bank_name', COALESCE(v_settings.bank_name, ''),
    'bank_account', COALESCE(v_settings.bank_account, ''),
    'bank_holder', COALESCE(v_settings.bank_holder, ''),
    'card_fee_rate', 0.05
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_public_catalog(
  p_tenant_id UUID,
  p_branch_id UUID DEFAULT NULL,
  p_branch_slug TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant JSONB;
  v_branch JSONB;
  v_branch_id UUID;
  v_categories JSONB;
  v_products JSONB;
BEGIN
  SELECT jsonb_build_object('id', t.id, 'name', t.name)
  INTO v_tenant
  FROM public.tenants t
  WHERE t.id = p_tenant_id;

  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Tienda no encontrada';
  END IF;

  IF p_branch_id IS NOT NULL THEN
    v_branch_id := p_branch_id;
  ELSIF p_branch_slug IS NOT NULL THEN
    SELECT b.id INTO v_branch_id
    FROM public.branches b
    WHERE b.tenant_id = p_tenant_id
      AND b.public_slug = lower(trim(p_branch_slug));
  END IF;

  IF v_branch_id IS NULL THEN
    RAISE EXCEPTION 'Selecciona una sucursal';
  END IF;

  SELECT jsonb_build_object(
    'id', b.id,
    'name', b.name,
    'address', b.address,
    'public_slug', b.public_slug,
    'logo_url', b.logo_url
  )
  INTO v_branch
  FROM public.branches b
  WHERE b.id = v_branch_id
    AND b.tenant_id = p_tenant_id;

  IF v_branch IS NULL THEN
    RAISE EXCEPTION 'Sucursal no encontrada';
  END IF;

  SELECT COALESCE(jsonb_agg(item ORDER BY item->>'category_name', item->>'name'), '[]'::jsonb)
  INTO v_products
  FROM (
    SELECT jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'sku', p.sku,
      'price', p.price,
      'image_url', p.image_url,
      'image_urls', COALESCE(p.image_urls, '[]'::jsonb),
      'category_id', p.category_id,
      'category_name', COALESCE(c.name, 'Sin categoría'),
      'presentation_name', pr.name,
      'attributes', COALESCE(p.attributes, '{}'::jsonb),
      'stock', COALESCE(i.stock, 0)
    ) AS item
    FROM public.products p
    JOIN public.inventory i
      ON i.product_id = p.id
     AND i.branch_id = v_branch_id
    LEFT JOIN public.categories c ON c.id = p.category_id
    LEFT JOIN public.presentations pr ON pr.id = p.presentation_id
    WHERE p.tenant_id = p_tenant_id
  ) catalog;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) ORDER BY c.name), '[]'::jsonb)
  INTO v_categories
  FROM public.categories c
  WHERE c.tenant_id = p_tenant_id
    AND EXISTS (
      SELECT 1
      FROM public.products p
      JOIN public.inventory i ON i.product_id = p.id
      WHERE p.category_id = c.id
        AND p.tenant_id = p_tenant_id
        AND i.branch_id = v_branch_id
    );

  RETURN jsonb_build_object(
    'tenant', v_tenant,
    'branch', v_branch,
    'categories', v_categories,
    'products', v_products
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forza_shipping_cost(p_department TEXT)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  RETURN CASE trim(COALESCE(p_department, ''))
    WHEN 'Guatemala' THEN 35
    WHEN 'Sacatepéquez' THEN 35
    WHEN 'Escuintla' THEN 35
    WHEN 'Chimaltenango' THEN 35
    WHEN 'Santa Rosa' THEN 40
    WHEN 'El Progreso' THEN 40
    WHEN 'Jalapa' THEN 40
    WHEN 'Jutiapa' THEN 40
    WHEN 'Chiquimula' THEN 40
    WHEN 'Zacapa' THEN 40
    WHEN 'Izabal' THEN 40
    WHEN 'Quetzaltenango' THEN 40
    WHEN 'Retalhuleu' THEN 40
    WHEN 'Suchitepéquez' THEN 40
    WHEN 'Sololá' THEN 40
    WHEN 'Totonicapán' THEN 40
    WHEN 'San Marcos' THEN 45
    WHEN 'Quiché' THEN 45
    WHEN 'Huehuetenango' THEN 45
    WHEN 'Alta Verapaz' THEN 45
    WHEN 'Baja Verapaz' THEN 45
    WHEN 'Petén' THEN 50
    ELSE NULL
  END;
END;
$$;

DROP FUNCTION IF EXISTS public.create_public_order(UUID, TEXT, TEXT, TEXT, TEXT, JSONB);
DROP FUNCTION IF EXISTS public.create_public_order(UUID, TEXT, TEXT, TEXT, TEXT, JSONB, UUID);

CREATE OR REPLACE FUNCTION public.create_public_order(
  p_tenant_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_customer_address TEXT,
  p_notes TEXT,
  p_items JSONB,
  p_branch_id UUID,
  p_payment_method TEXT DEFAULT 'deposito',
  p_department TEXT DEFAULT NULL,
  p_municipality TEXT DEFAULT NULL,
  p_shipping_cost NUMERIC DEFAULT 0,
  p_deposit_reference TEXT DEFAULT NULL,
  p_card_fee NUMERIC DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id UUID;
  v_item JSONB;
  v_product public.products%ROWTYPE;
  v_qty INTEGER;
  v_stock INTEGER;
  v_total NUMERIC(12, 2) := 0;
  v_line NUMERIC(12, 2);
  v_inv_id UUID;
  v_payment TEXT;
  v_shipping NUMERIC(12, 2);
  v_card_fee NUMERIC(12, 2);
  v_department TEXT;
BEGIN
  IF p_customer_name IS NULL OR length(trim(p_customer_name)) < 2 THEN
    RAISE EXCEPTION 'Ingresa tu nombre';
  END IF;

  IF p_customer_phone IS NULL OR length(regexp_replace(p_customer_phone, '\D', '', 'g')) < 8 THEN
    RAISE EXCEPTION 'Ingresa un teléfono válido';
  END IF;

  IF p_customer_address IS NULL OR length(trim(p_customer_address)) < 6 THEN
    RAISE EXCEPTION 'Ingresa la dirección de entrega';
  END IF;

  v_department := trim(COALESCE(p_department, ''));
  IF v_department = '' THEN
    RAISE EXCEPTION 'Selecciona el departamento de envío';
  END IF;

  v_shipping := public.forza_shipping_cost(v_department);
  IF v_shipping IS NULL THEN
    RAISE EXCEPTION 'Departamento de envío no válido';
  END IF;

  v_payment := lower(trim(COALESCE(p_payment_method, '')));
  IF v_payment NOT IN ('tarjeta', 'deposito') THEN
    RAISE EXCEPTION 'Elige pago con tarjeta o depósito';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'El carrito está vacío';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = p_tenant_id) THEN
    RAISE EXCEPTION 'Tienda no encontrada';
  END IF;

  IF p_branch_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.branches WHERE id = p_branch_id AND tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'Sucursal no encontrada';
  END IF;

  v_card_fee := 0;

  INSERT INTO public.public_orders (
    tenant_id, branch_id, customer_name, customer_phone, customer_address, notes,
    status, total, payment_method, department, municipality, shipping_cost,
    shipping_carrier, deposit_reference, card_fee
  ) VALUES (
    p_tenant_id,
    p_branch_id,
    trim(p_customer_name),
    trim(p_customer_phone),
    trim(p_customer_address),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    'pendiente',
    0,
    v_payment,
    v_department,
    NULLIF(trim(COALESCE(p_municipality, '')), ''),
    v_shipping,
    'Forza Delivery Express',
    NULLIF(trim(COALESCE(p_deposit_reference, '')), ''),
    v_card_fee
  )
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'quantity')::INTEGER, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Cantidad inválida';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = (v_item->>'product_id')::UUID
      AND tenant_id = p_tenant_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Producto no disponible';
    END IF;

    SELECT i.id, i.stock
    INTO v_inv_id, v_stock
    FROM public.inventory i
    WHERE i.product_id = v_product.id
      AND i.branch_id = p_branch_id
    FOR UPDATE;

    IF v_inv_id IS NULL OR COALESCE(v_stock, 0) < v_qty THEN
      RAISE EXCEPTION 'Stock insuficiente para %', v_product.name;
    END IF;

    UPDATE public.inventory
    SET stock = stock - v_qty
    WHERE id = v_inv_id;

    v_line := ROUND(COALESCE(v_product.price, 0) * v_qty, 2);
    v_total := v_total + v_line;

    INSERT INTO public.public_order_items (
      order_id, product_id, product_name, quantity, unit_price, line_total, allocations
    ) VALUES (
      v_order_id,
      v_product.id,
      v_product.name,
      v_qty,
      COALESCE(v_product.price, 0),
      v_line,
      jsonb_build_array(jsonb_build_object('branch_id', p_branch_id, 'quantity', v_qty))
    );
  END LOOP;

  IF v_payment = 'tarjeta' THEN
    v_card_fee := ROUND(v_total * 0.05, 2);
  END IF;

  v_total := v_total + v_shipping + v_card_fee;

  UPDATE public.public_orders
  SET total = v_total,
      shipping_cost = v_shipping,
      card_fee = v_card_fee,
      updated_at = NOW()
  WHERE id = v_order_id;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'total', v_total,
    'status', 'pendiente',
    'shipping_cost', v_shipping,
    'payment_method', v_payment
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_public_order_status(
  p_order_id UUID,
  p_customer_phone TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.public_orders%ROWTYPE;
  v_items JSONB;
  v_phone TEXT;
BEGIN
  v_phone := regexp_replace(COALESCE(p_customer_phone, ''), '\D', '', 'g');
  IF p_order_id IS NULL OR length(v_phone) < 8 THEN
    RAISE EXCEPTION 'Ingresa el folio y el teléfono del pedido';
  END IF;

  SELECT * INTO v_order
  FROM public.public_orders
  WHERE id = p_order_id
    AND regexp_replace(customer_phone, '\D', '', 'g') = v_phone;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No encontramos un pedido con esos datos';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'product_name', i.product_name,
    'quantity', i.quantity,
    'unit_price', i.unit_price,
    'line_total', i.line_total
  ) ORDER BY i.product_name), '[]'::jsonb)
  INTO v_items
  FROM public.public_order_items i
  WHERE i.order_id = v_order.id;

  RETURN jsonb_build_object(
    'id', v_order.id,
    'status', v_order.status,
    'customer_name', v_order.customer_name,
    'customer_phone', v_order.customer_phone,
    'customer_address', v_order.customer_address,
    'total', v_order.total,
    'payment_method', v_order.payment_method,
    'department', v_order.department,
    'municipality', v_order.municipality,
    'shipping_cost', v_order.shipping_cost,
    'shipping_carrier', v_order.shipping_carrier,
    'deposit_reference', v_order.deposit_reference,
    'card_fee', v_order.card_fee,
    'tracking_number', v_order.tracking_number,
    'packing_photo', v_order.packing_photo,
    'created_at', v_order.created_at,
    'updated_at', v_order.updated_at,
    'items', v_items
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_create_store_user(
  p_name TEXT,
  p_email TEXT,
  p_password TEXT,
  p_branch_id UUID,
  p_role_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_user_id UUID := gen_random_uuid();
  v_email TEXT := lower(trim(p_email));
  v_role public.roles%ROWTYPE;
  v_branch public.branches%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.get_my_role() <> 'admin_org' THEN
    RAISE EXCEPTION 'Solo administración puede crear usuarios';
  END IF;

  IF length(trim(COALESCE(p_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Ingresa el nombre del usuario';
  END IF;
  IF v_email IS NULL OR v_email !~ '^[^@]+@[^@]+\.[^@]+$' THEN
    RAISE EXCEPTION 'Ingresa un correo válido';
  END IF;
  IF length(COALESCE(p_password, '')) < 6 THEN
    RAISE EXCEPTION 'La contraseña debe tener al menos 6 caracteres';
  END IF;

  SELECT * INTO v_branch
  FROM public.branches
  WHERE id = p_branch_id
    AND tenant_id = public.get_my_tenant_id();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sucursal no encontrada';
  END IF;

  SELECT * INTO v_role
  FROM public.roles
  WHERE id = p_role_id
    AND (tenant_id = public.get_my_tenant_id() OR tenant_id IS NULL);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rol no encontrado';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users WHERE email = v_email) THEN
    RAISE EXCEPTION 'El correo ya está registrado';
  END IF;

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, confirmation_token, recovery_token,
    email_change_token_new, email_change, phone_change, phone_change_token,
    email_change_token_current, reauthentication_token,
    raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, is_sso_user, is_anonymous
  ) VALUES (
    '00000000-0000-0000-0000-000000000000',
    v_user_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
    NOW(), '', '', '', '', '', '', '', '',
    '{"provider":"email","providers":["email"]}',
    jsonb_build_object('display_name', trim(p_name)),
    NOW(), NOW(), false, false
  );

  INSERT INTO auth.identities (
    provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) VALUES (
    v_user_id::text, v_user_id,
    jsonb_build_object('sub', v_user_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
    'email', NOW(), NOW(), NOW()
  );

  INSERT INTO public.users_profiles (
    user_id, tenant_id, branch_id, role, role_id, display_name, active
  ) VALUES (
    v_user_id, public.get_my_tenant_id(), v_branch.id, v_role.slug::public.user_role, v_role.id, trim(p_name), true
  );

  RETURN jsonb_build_object(
    'user_id', v_user_id,
    'email', v_email,
    'branch_id', v_branch.id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_order_notify_bundle(
  p_order_id UUID,
  p_customer_phone TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.public_orders%ROWTYPE;
  v_settings public.store_settings%ROWTYPE;
  v_branch TEXT;
  v_phone TEXT;
BEGIN
  v_phone := regexp_replace(COALESCE(p_customer_phone, ''), '\D', '', 'g');
  SELECT * INTO v_order
  FROM public.public_orders
  WHERE id = p_order_id
    AND regexp_replace(customer_phone, '\D', '', 'g') = v_phone;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado';
  END IF;

  SELECT * INTO v_settings FROM public.store_settings WHERE tenant_id = v_order.tenant_id;
  SELECT name INTO v_branch FROM public.branches WHERE id = v_order.branch_id;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'customer_name', v_order.customer_name,
    'customer_phone', v_order.customer_phone,
    'customer_address', v_order.customer_address,
    'department', v_order.department,
    'municipality', v_order.municipality,
    'payment_method', v_order.payment_method,
    'shipping_cost', v_order.shipping_cost,
    'total', v_order.total,
    'branch_name', v_branch,
    'notify_email', v_settings.notify_email,
    'notify_whatsapp', v_settings.notify_whatsapp,
    'notify_telegram_chat', v_settings.notify_telegram_chat
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_order_notify_secrets(
  p_order_id UUID,
  p_customer_phone TEXT,
  p_secret TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.public_orders%ROWTYPE;
  v_settings public.store_settings%ROWTYPE;
  v_phone TEXT;
BEGIN
  v_phone := regexp_replace(COALESCE(p_customer_phone, ''), '\D', '', 'g');
  SELECT * INTO v_order
  FROM public.public_orders
  WHERE id = p_order_id
    AND regexp_replace(customer_phone, '\D', '', 'g') = v_phone;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado';
  END IF;

  SELECT * INTO v_settings FROM public.store_settings WHERE tenant_id = v_order.tenant_id;

  IF v_settings.notify_rpc_secret IS NULL
     OR length(trim(v_settings.notify_rpc_secret)) < 16
     OR v_settings.notify_rpc_secret <> COALESCE(p_secret, '') THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  RETURN jsonb_build_object(
    'telegram_bot_token', v_settings.telegram_bot_token,
    'whatsapp_api_key', v_settings.whatsapp_api_key
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_store_users()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.get_my_role() <> 'admin_org' THEN
    RAISE EXCEPTION 'Solo administración puede ver usuarios';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'user_id', p.user_id,
      'email', u.email,
      'display_name', p.display_name,
      'tenant_id', p.tenant_id,
      'branch_id', p.branch_id,
      'role_id', p.role_id,
      'role', p.role,
      'active', p.active,
      'roles', to_jsonb(r),
      'branches', to_jsonb(b),
      'tenants', to_jsonb(t)
    ) ORDER BY p.display_name)
    FROM public.users_profiles p
    JOIN auth.users u ON u.id = p.user_id
    LEFT JOIN public.roles r ON r.id = p.role_id
    LEFT JOIN public.branches b ON b.id = p.branch_id
    LEFT JOIN public.tenants t ON t.id = p.tenant_id
    WHERE p.tenant_id = public.get_my_tenant_id()
  ), '[]'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_checkout_info(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_catalog(UUID, UUID, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_order(UUID, TEXT, TEXT, TEXT, TEXT, JSONB, UUID, TEXT, TEXT, TEXT, NUMERIC, TEXT, NUMERIC) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_order_status(UUID, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_store_user(TEXT, TEXT, TEXT, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_store_users() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_order_notify_bundle(UUID, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_order_notify_secrets(UUID, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forza_shipping_cost(TEXT) TO anon, authenticated;
