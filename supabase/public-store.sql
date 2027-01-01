-- =============================================================================
-- Tienda pública: catálogo, pedidos y control de stock
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.public_orders (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_address TEXT,
  notes TEXT,
  tracking_number TEXT,
  packing_photo TEXT,
  status TEXT NOT NULL DEFAULT 'pendiente'
    CHECK (status IN ('pendiente', 'confirmado', 'entregado', 'cancelado')),
  total DECIMAL(12, 2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.public_order_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  order_id UUID NOT NULL REFERENCES public.public_orders(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price DECIMAL(12, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  line_total DECIMAL(12, 2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  allocations JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_public_orders_tenant_created
  ON public.public_orders (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_public_order_items_order
  ON public.public_order_items (order_id);

ALTER TABLE public.public_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_orders_select_tenant" ON public.public_orders;
CREATE POLICY "public_orders_select_tenant" ON public.public_orders
  FOR SELECT TO authenticated
  USING (tenant_id = public.get_my_tenant_id());

DROP POLICY IF EXISTS "public_order_items_select_tenant" ON public.public_order_items;
CREATE POLICY "public_order_items_select_tenant" ON public.public_order_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.public_orders o
      WHERE o.id = order_id
        AND o.tenant_id = public.get_my_tenant_id()
    )
  );

CREATE OR REPLACE FUNCTION public.get_public_catalog(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant JSONB;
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

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) ORDER BY c.name), '[]'::jsonb)
  INTO v_categories
  FROM public.categories c
  WHERE c.tenant_id = p_tenant_id;

  SELECT COALESCE(jsonb_agg(item ORDER BY item->>'category_name', item->>'name'), '[]'::jsonb)
  INTO v_products
  FROM (
    SELECT jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'sku', p.sku,
      'price', p.price,
      'image_url', p.image_url,
      'category_id', p.category_id,
      'category_name', COALESCE(c.name, 'Sin categoría'),
      'presentation_name', pr.name,
      'attributes', COALESCE(p.attributes, '{}'::jsonb),
      'stock', COALESCE(SUM(i.stock), 0)
    ) AS item
    FROM public.products p
    LEFT JOIN public.categories c ON c.id = p.category_id
    LEFT JOIN public.presentations pr ON pr.id = p.presentation_id
    LEFT JOIN public.inventory i ON i.product_id = p.id
    WHERE p.tenant_id = p_tenant_id
    GROUP BY p.id, c.name, pr.name
  ) catalog;

  RETURN jsonb_build_object(
    'tenant', v_tenant,
    'categories', v_categories,
    'products', v_products
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_public_order(
  p_tenant_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_customer_address TEXT,
  p_notes TEXT,
  p_items JSONB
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
  v_remaining INTEGER;
  v_take INTEGER;
  v_stock INTEGER;
  v_total NUMERIC(12, 2) := 0;
  v_line NUMERIC(12, 2);
  v_branch_id UUID;
  v_allocations JSONB;
  v_inv RECORD;
BEGIN
  IF p_customer_name IS NULL OR length(trim(p_customer_name)) < 2 THEN
    RAISE EXCEPTION 'Ingresa tu nombre';
  END IF;

  IF p_customer_phone IS NULL OR length(regexp_replace(p_customer_phone, '\D', '', 'g')) < 8 THEN
    RAISE EXCEPTION 'Ingresa un teléfono válido';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'El carrito está vacío';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = p_tenant_id) THEN
    RAISE EXCEPTION 'Tienda no encontrada';
  END IF;

  INSERT INTO public.public_orders (
    tenant_id, customer_name, customer_phone, customer_address, notes, status, total
  ) VALUES (
    p_tenant_id,
    trim(p_customer_name),
    trim(p_customer_phone),
    NULLIF(trim(COALESCE(p_customer_address, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    'pendiente',
    0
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

    SELECT COALESCE(SUM(stock), 0) INTO v_stock
    FROM public.inventory
    WHERE product_id = v_product.id;

    IF v_stock < v_qty THEN
      RAISE EXCEPTION 'Stock insuficiente para %', v_product.name;
    END IF;

    v_remaining := v_qty;
    v_allocations := '[]'::jsonb;

    FOR v_inv IN
      SELECT i.id, i.branch_id, i.stock
      FROM public.inventory i
      JOIN public.branches b ON b.id = i.branch_id
      WHERE i.product_id = v_product.id
        AND b.tenant_id = p_tenant_id
        AND i.stock > 0
      ORDER BY i.stock DESC
      FOR UPDATE OF i
    LOOP
      EXIT WHEN v_remaining <= 0;
      v_take := LEAST(v_inv.stock, v_remaining);

      UPDATE public.inventory
      SET stock = stock - v_take
      WHERE id = v_inv.id;

      v_allocations := v_allocations || jsonb_build_array(
        jsonb_build_object('branch_id', v_inv.branch_id, 'quantity', v_take)
      );

      IF v_branch_id IS NULL THEN
        v_branch_id := v_inv.branch_id;
      END IF;

      v_remaining := v_remaining - v_take;
    END LOOP;

    IF v_remaining > 0 THEN
      RAISE EXCEPTION 'Stock insuficiente para %', v_product.name;
    END IF;

    v_line := ROUND(COALESCE(v_product.price, 0) * v_qty, 2);
    v_total := v_total + v_line;

    INSERT INTO public.public_order_items (
      order_id, product_id, product_name, quantity, unit_price, line_total, allocations
    ) VALUES (
      v_order_id, v_product.id, v_product.name, v_qty, COALESCE(v_product.price, 0), v_line, v_allocations
    );
  END LOOP;

  UPDATE public.public_orders
  SET total = v_total,
      branch_id = v_branch_id,
      updated_at = NOW()
  WHERE id = v_order_id;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'total', v_total,
    'status', 'pendiente'
  );
END;
$$;

DROP FUNCTION IF EXISTS public.update_public_order_status(UUID, TEXT);

CREATE OR REPLACE FUNCTION public.update_public_order_status(
  p_order_id UUID,
  p_status TEXT,
  p_tracking_number TEXT DEFAULT NULL,
  p_packing_photo TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.public_orders%ROWTYPE;
  v_item public.public_order_items%ROWTYPE;
  v_alloc JSONB;
  v_branch UUID;
  v_qty INTEGER;
  v_tracking TEXT;
  v_photo TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión';
  END IF;

  IF p_status NOT IN ('pendiente', 'confirmado', 'entregado', 'cancelado') THEN
    RAISE EXCEPTION 'Estado inválido';
  END IF;

  SELECT * INTO v_order
  FROM public.public_orders
  WHERE id = p_order_id
    AND tenant_id = public.get_my_tenant_id()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado';
  END IF;

  IF v_order.status = 'cancelado' THEN
    RAISE EXCEPTION 'El pedido ya está cancelado';
  END IF;

  v_tracking := NULLIF(trim(COALESCE(p_tracking_number, v_order.tracking_number, '')), '');
  v_photo := NULLIF(trim(COALESCE(p_packing_photo, v_order.packing_photo, '')), '');

  IF p_status = 'confirmado' AND v_tracking IS NULL AND v_photo IS NULL THEN
    RAISE EXCEPTION 'Agrega una fotografía o un número de guía para confirmar el pedido';
  END IF;

  IF p_status = 'cancelado' AND v_order.status <> 'cancelado' THEN
    FOR v_item IN
      SELECT * FROM public.public_order_items WHERE order_id = v_order.id
    LOOP
      FOR v_alloc IN SELECT * FROM jsonb_array_elements(v_item.allocations)
      LOOP
        v_branch := (v_alloc->>'branch_id')::UUID;
        v_qty := COALESCE((v_alloc->>'quantity')::INTEGER, 0);
        IF v_qty > 0 AND v_item.product_id IS NOT NULL THEN
          UPDATE public.inventory
          SET stock = stock + v_qty
          WHERE branch_id = v_branch
            AND product_id = v_item.product_id;
        END IF;
      END LOOP;
    END LOOP;
  END IF;

  UPDATE public.public_orders
  SET status = p_status,
      tracking_number = COALESCE(v_tracking, tracking_number),
      packing_photo = COALESCE(v_photo, packing_photo),
      updated_at = NOW()
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'status', p_status,
    'tracking_number', COALESCE(v_tracking, v_order.tracking_number),
    'has_photo', COALESCE(v_photo, v_order.packing_photo) IS NOT NULL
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
    'total', v_order.total,
    'tracking_number', v_order.tracking_number,
    'packing_photo', v_order.packing_photo,
    'created_at', v_order.created_at,
    'updated_at', v_order.updated_at,
    'items', v_items
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_catalog(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_order(UUID, TEXT, TEXT, TEXT, TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_public_order_status(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_order_status(UUID, TEXT) TO anon, authenticated;
GRANT SELECT ON public.public_orders TO authenticated;
GRANT SELECT ON public.public_order_items TO authenticated;
