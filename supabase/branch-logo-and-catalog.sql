-- Logo de sucursal y catálogo público solo con productos de esa sucursal

ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS logo_url TEXT;

-- Las sucursales nuevas no deben heredar el inventario de otras.
-- Si una sucursal quedó con copias en stock 0, se limpian esas filas vacías
-- cuando no es una de las sucursales originales de Sandy.
DELETE FROM public.inventory i
USING public.branches b
WHERE i.branch_id = b.id
  AND b.tenant_id = 'a0000000-0000-4000-8000-000000000004'
  AND b.id NOT IN (
    'b0000000-0000-4000-8000-000000000010',
    'b0000000-0000-4000-8000-000000000011'
  )
  AND i.stock = 0
  AND NOT EXISTS (
    SELECT 1
    FROM public.inventory other
    WHERE other.branch_id = b.id
      AND other.stock > 0
  );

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
    'public_slug', b.public_slug,
    'logo_url', b.logo_url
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

GRANT EXECUTE ON FUNCTION public.get_public_storefronts(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_catalog(UUID, UUID, TEXT) TO anon, authenticated;
