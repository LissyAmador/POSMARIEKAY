-- Tienda pública por sucursal: slug, catálogo y pedidos sin mezclar stock

ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS public_slug TEXT;

UPDATE public.branches
SET public_slug = 'maria'
WHERE id = 'b0000000-0000-4000-8000-000000000010'
  AND (public_slug IS NULL OR public_slug = '');

UPDATE public.branches
SET public_slug = 'laura'
WHERE id = 'b0000000-0000-4000-8000-000000000011'
  AND (public_slug IS NULL OR public_slug = '');

UPDATE public.branches
SET public_slug = trim(both '-' FROM lower(regexp_replace(
  regexp_replace(name, 'sandy\s*[—-]\s*', '', 'i'),
  '[^a-zA-Z0-9]+',
  '-',
  'g'
)))
WHERE public_slug IS NULL OR public_slug = '';

UPDATE public.branches
SET public_slug = 'sucursal-' || substr(id::text, 1, 8)
WHERE public_slug IS NULL OR public_slug = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_branches_tenant_public_slug
  ON public.branches (tenant_id, public_slug);

CREATE OR REPLACE FUNCTION public.slugify_branch_name(p_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_slug TEXT;
BEGIN
  v_slug := trim(both '-' FROM lower(regexp_replace(
    regexp_replace(COALESCE(p_name, ''), 'sandy\s*[—-]\s*', '', 'i'),
    '[^a-zA-Z0-9]+',
    '-',
    'g'
  )));
  IF v_slug IS NULL OR v_slug = '' THEN
    v_slug := 'sucursal';
  END IF;
  RETURN v_slug;
END;
$$;

CREATE OR REPLACE FUNCTION public.ensure_branch_public_slug()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_base TEXT;
  v_slug TEXT;
  v_n INTEGER := 1;
BEGIN
  IF NEW.public_slug IS NULL OR trim(NEW.public_slug) = '' THEN
    v_base := public.slugify_branch_name(NEW.name);
  ELSE
    v_base := public.slugify_branch_name(NEW.public_slug);
  END IF;

  v_slug := v_base;
  WHILE EXISTS (
    SELECT 1
    FROM public.branches b
    WHERE b.tenant_id = NEW.tenant_id
      AND b.public_slug = v_slug
      AND b.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  LOOP
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  END LOOP;

  NEW.public_slug := v_slug;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_branches_public_slug ON public.branches;
CREATE TRIGGER trg_branches_public_slug
BEFORE INSERT OR UPDATE OF name, public_slug, tenant_id
ON public.branches
FOR EACH ROW
EXECUTE FUNCTION public.ensure_branch_public_slug();

CREATE OR REPLACE FUNCTION public.get_public_storefronts(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant JSONB;
  v_branches JSONB;
BEGIN
  SELECT jsonb_build_object('id', t.id, 'name', t.name)
  INTO v_tenant
  FROM public.tenants t
  WHERE t.id = p_tenant_id;

  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Tienda no encontrada';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', b.id,
    'name', b.name,
    'address', b.address,
    'public_slug', b.public_slug
  ) ORDER BY b.name), '[]'::jsonb)
  INTO v_branches
  FROM public.branches b
  WHERE b.tenant_id = p_tenant_id;

  RETURN jsonb_build_object(
    'tenant', v_tenant,
    'branches', v_branches
  );
END;
$$;

DROP FUNCTION IF EXISTS public.get_public_catalog(UUID);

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
    'public_slug', b.public_slug
  )
  INTO v_branch
  FROM public.branches b
  WHERE b.id = v_branch_id
    AND b.tenant_id = p_tenant_id;

  IF v_branch IS NULL THEN
    RAISE EXCEPTION 'Sucursal no encontrada';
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
      'stock', COALESCE(i.stock, 0)
    ) AS item
    FROM public.products p
    LEFT JOIN public.categories c ON c.id = p.category_id
    LEFT JOIN public.presentations pr ON pr.id = p.presentation_id
    LEFT JOIN public.inventory i
      ON i.product_id = p.id
     AND i.branch_id = v_branch_id
    WHERE p.tenant_id = p_tenant_id
  ) catalog;

  RETURN jsonb_build_object(
    'tenant', v_tenant,
    'branch', v_branch,
    'categories', v_categories,
    'products', v_products
  );
END;
$$;

DROP FUNCTION IF EXISTS public.create_public_order(UUID, TEXT, TEXT, TEXT, TEXT, JSONB);

CREATE OR REPLACE FUNCTION public.create_public_order(
  p_tenant_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_customer_address TEXT,
  p_notes TEXT,
  p_items JSONB,
  p_branch_id UUID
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

  IF p_branch_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.branches WHERE id = p_branch_id AND tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'Sucursal no encontrada';
  END IF;

  INSERT INTO public.public_orders (
    tenant_id, branch_id, customer_name, customer_phone, customer_address, notes, status, total
  ) VALUES (
    p_tenant_id,
    p_branch_id,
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

  UPDATE public.public_orders
  SET total = v_total,
      updated_at = NOW()
  WHERE id = v_order_id;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'total', v_total,
    'status', 'pendiente',
    'branch_id', p_branch_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_storefronts(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_catalog(UUID, UUID, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_order(UUID, TEXT, TEXT, TEXT, TEXT, JSONB, UUID) TO anon, authenticated;
