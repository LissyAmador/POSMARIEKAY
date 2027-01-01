-- Confirmación de pedidos públicos con foto de armado o número de guía

ALTER TABLE public.public_orders
  ADD COLUMN IF NOT EXISTS tracking_number TEXT,
  ADD COLUMN IF NOT EXISTS packing_photo TEXT;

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

GRANT EXECUTE ON FUNCTION public.update_public_order_status(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_order_status(UUID, TEXT) TO anon, authenticated;
