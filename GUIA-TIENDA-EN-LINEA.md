# Cómo hacer una tienda en línea desde cero

Esta guía está pensada para alguien que quiere **aprender a desarrollar**. Explica qué es una tienda en línea, qué piezas necesita y en qué orden construirla. Los ejemplos salen de este proyecto: un punto de venta con catálogo público, carrito, pedidos y varias sucursales.

Al terminar vas a entender:

- Qué ve el cliente y qué ve el personal
- Cómo se guardan productos, stock y pedidos
- Por qué el navegador no debe escribir directo en las tablas
- Cómo armar el catálogo, el carrito y el checkout
- Cómo separar tiendas por sucursal
- Cómo publicar el sitio

---

## 1. Qué es esta tienda

Una tienda en línea no es solo una página bonita. Es un sistema con dos lados:

1. **Lado público.** Cualquier persona entra, ve productos, arma un carrito y deja su pedido.
2. **Lado interno.** El personal inicia sesión, ve los pedidos, confirma el armado y controla el inventario.

En este proyecto el cliente entra por:

- `/` o `/tienda`: elige la sucursal
- `/tienda/maria`, `/tienda/laura`, `/tienda/akita-market`: catálogo de esa sucursal

El personal entra por `/login` y trabaja en `/dashboard`. Los pedidos web aparecen en `/dashboard/pedidos`.

La idea central es esta:

> El inventario del punto de venta y el de la tienda pública son el mismo. Si alguien pide 2 unidades en la web, esas 2 unidades se descuentan del stock de esa sucursal.

Si no haces eso, vendes en el mostrador algo que ya se pidió por internet.

---

## 2. Piezas que necesitas

Para una tienda como esta hacen falta cinco piezas.

| Pieza | Para qué sirve | En este proyecto |
|---|---|---|
| Interfaz | Páginas, botones, carrito | Next.js + React |
| Base de datos | Productos, stock, pedidos | Supabase (PostgreSQL) |
| Reglas de seguridad | Quién puede leer o cambiar datos | RLS y funciones SQL |
| Lógica de negocio | Precios, stock, estados del pedido | Funciones en la base y `src/lib` |
| Publicación | Que otras personas abran el sitio | Vercel u otro hosting |

No empieces por el diseño. Primero define los datos. Si no sabes qué es un producto, un pedido o una sucursal, la pantalla no tiene de dónde sacar información.

---

## 3. Vocabulario mínimo

Antes de programar, aprende estas palabras:

- **Tenant u organización:** el negocio dueño de todo. Aquí es Sandy / el POS.
- **Sucursal:** un local con su propio stock. María, Laura y Akita Market no deben mezclar inventario.
- **Producto:** nombre, precio, foto, categoría.
- **Inventario:** cuántas unidades hay de un producto en una sucursal.
- **Catálogo:** la lista pública de productos que sí pertenecen a esa sucursal.
- **Carrito:** lo que el cliente quiere comprar, todavía no es un pedido.
- **Pedido:** el carrito ya enviado, con nombre, teléfono y dirección.
- **Estado del pedido:** pendiente, confirmado, entregado o cancelado.
- **Slug:** el texto de la URL. `akita-market` es el slug de Akita Market.
- **RLS:** reglas de PostgreSQL que impiden que un visitante lea o cambie lo que no debe.
- **RPC:** una función en la base de datos que el sitio puede llamar, por ejemplo `create_public_order`.

---

## 4. Arquitectura, vista simple

```text
Cliente en el navegador
        |
        |  abre /tienda/akita-market
        v
Página pública (Next.js + React)
        |
        |  llama funciones públicas de Supabase
        v
Base de datos
  - branches
  - products
  - inventory
  - public_orders
  - public_order_items
        ^
        |
Personal autenticado en /dashboard/pedidos
```

El visitante **no** inicia sesión. Por eso no le das permiso para leer todas las tablas. Le das permiso solo para ejecutar funciones concretas:

- `get_public_storefronts`: lista las sucursales
- `get_public_catalog`: trae el catálogo de una sucursal
- `create_public_order`: crea el pedido y descuenta stock
- `get_public_order_status`: consulta un pedido con folio y teléfono

El personal sí inicia sesión. Entonces puede ver `public_orders` y cambiar el estado con `update_public_order_status`.

Esa separación es una de las lecciones más importantes de una tienda real.

---

## 5. Qué hay que hacer, en orden

Sigue este orden. Si saltas pasos, después vas a rehacer trabajo.

1. Crear el proyecto web
2. Crear la base de datos
3. Modelar sucursales, productos e inventario
4. Cargar productos con precio, stock y foto
5. Crear las páginas públicas
6. Mostrar el catálogo
7. Hacer el carrito
8. Hacer el checkout y guardar el pedido
9. Descontar stock al pedir
10. Crear el panel de pedidos
11. Avisar al personal cuando llega un pedido
12. Dejar que el cliente consulte su pedido
13. Separar tiendas por sucursal
14. Publicar y probar de punta a punta

---

## 6. Paso 1. Crear el proyecto

Necesitas Node.js instalado. Luego:

```bash
npx create-next-app@latest mi-tienda
cd mi-tienda
npm install @supabase/supabase-js
npm run dev
```

Este proyecto ya existe. Para estudiarlo:

```bash
npm install
npm run dev
```

Next.js usa la carpeta `app/` para las rutas:

- `app/page.jsx` → página de inicio
- `app/tienda/page.jsx` → listado de sucursales
- `app/tienda/[slug]/page.jsx` → tienda de una sucursal
- `app/dashboard/pedidos/page.jsx` → pedidos del personal

`[slug]` significa “un valor variable en la URL”. Si abres `/tienda/laura`, el slug es `laura`.

Archivos para leer:

- `app/page.jsx`
- `app/tienda/page.jsx`
- `app/tienda/[slug]/page.jsx`

---

## 7. Paso 2. Crear la base de datos

En [Supabase](https://supabase.com) creas un proyecto. Te da:

- una URL, por ejemplo `https://xxxx.supabase.co`
- una clave pública `anon` o `publishable`

Esa clave pública puede ir en el frontend. Está hecha para eso. Lo que **no** va en el navegador es la contraseña de Postgres ni la clave `service_role`.

En Next.js las variables públicas empiezan con `NEXT_PUBLIC_`:

```env
NEXT_PUBLIC_DEMO_MODE=false
NEXT_PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=tu-clave-publica
```

El cliente se crea en `src/utils/supabase/client.js`. A partir de ahí, cualquier pantalla puede hablar con Supabase.

Lección: el frontend nunca debe tener la llave maestra de la base. Si la pones ahí, cualquiera puede copiarla.

---

## 8. Paso 3. Modelar los datos

Una tienda mínima necesita estas tablas.

### Negocio y sucursales

```sql
CREATE TABLE tenants (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE branches (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  public_slug TEXT,
  logo_url TEXT
);
```

`public_slug` es lo que aparece en `/tienda/akita-market`. Debe ser único dentro del mismo negocio.

### Productos e inventario

```sql
CREATE TABLE products (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  image_url TEXT,
  category_id UUID
);

CREATE TABLE inventory (
  id UUID PRIMARY KEY,
  branch_id UUID NOT NULL REFERENCES branches(id),
  product_id UUID NOT NULL REFERENCES products(id),
  stock INTEGER NOT NULL DEFAULT 0,
  UNIQUE (branch_id, product_id)
);
```

Fíjate en esto: el producto es del negocio, pero el **stock es de la sucursal**. El mismo labial puede existir en el catálogo general y tener 10 unidades en María y 0 en Akita.

Por eso un producto solo debe salir en la tienda de una sucursal si tiene fila en `inventory` de esa sucursal.

### Pedidos

```sql
CREATE TABLE public_orders (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL,
  branch_id UUID NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_address TEXT,
  notes TEXT,
  tracking_number TEXT,
  packing_photo TEXT,
  status TEXT NOT NULL DEFAULT 'pendiente',
  total NUMERIC(12, 2) NOT NULL DEFAULT 0
);

CREATE TABLE public_order_items (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES public_orders(id),
  product_id UUID,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price NUMERIC(12, 2) NOT NULL,
  line_total NUMERIC(12, 2) NOT NULL
);
```

Guarda `product_name` y `unit_price` en el detalle del pedido. Si mañana cambias el precio del producto, el pedido viejo debe conservar el precio con el que se vendió.

Archivos reales:

- `supabase/schema.sql`
- `supabase/public-store.sql`
- `supabase/public-store-branches.sql`
- `supabase/branch-logo-and-catalog.sql`
- `supabase/public-store-tracking.sql`

---

## 9. Paso 4. Seguridad: no abras las tablas al público

Si un visitante pudiera hacer `SELECT * FROM products`, también podría intentar leer costos, datos internos o pedidos de otras personas.

La forma correcta es:

1. Activar RLS en las tablas
2. No dar permiso de lectura pública a `products`, `inventory` ni `public_orders`
3. Crear funciones `SECURITY DEFINER` que devuelvan solo lo necesario
4. Dar `GRANT EXECUTE` de esas funciones a `anon`

Ejemplo mental de `get_public_catalog`:

- Recibe el negocio y el slug de la sucursal
- Busca la sucursal
- Devuelve solo productos que tienen inventario en esa sucursal
- Incluye nombre, precio, foto y stock
- No incluye costo ni datos del personal

Ejemplo mental de `create_public_order`:

- Valida nombre y teléfono
- Revisa que el producto exista
- Bloquea la fila de inventario con `FOR UPDATE`
- Si no hay stock, rechaza el pedido
- Si hay stock, lo descuenta
- Guarda el pedido como `pendiente`

`FOR UPDATE` importa. Si dos clientes compran la última unidad al mismo tiempo, uno de los dos debe fallar. Si no bloqueas la fila, puedes vender 1 unidad dos veces.

Archivo para estudiar: `supabase/public-store-branches.sql`, función `create_public_order`.

---

## 10. Paso 5. Cargar productos

Una tienda vacía no sirve. Cada producto necesita:

- nombre
- precio
- foto
- categoría
- stock en la sucursal correcta

En este sistema el personal carga eso en **Inventario**. Al crear un producto nuevo, el stock se guarda solo en la sucursal activa. Así una sucursal nueva no hereda el catálogo de otra.

La foto se comprime en el navegador antes de guardarse:

- se redimensiona a 800 px
- se convierte a JPEG
- queda como texto `data:image/jpeg;base64,...` en `products.image_url`

Eso está en `src/lib/image-utils.js`, función `readProductImageAsDataUrl`.

Para que un producto se vea en la tienda pública tienen que cumplirse las dos cosas:

1. Existe el producto
2. Existe inventario de ese producto en esa sucursal

Si falta el inventario, el catálogo público no lo muestra. Eso es correcto: no ofrezcas lo que esa sucursal no tiene.

---

## 11. Paso 6. Página para elegir sucursal

Si hay varias sucursales, no mezcles todo en un solo catálogo. Primero muestra un directorio.

Flujo:

1. La página carga
2. Llama `getPublicStorefronts()`
3. Pinta una tarjeta por sucursal
4. Cada tarjeta lleva a `/tienda/{slug}`

Archivos:

- `src/components/StoreDirectory.jsx`
- `src/lib/public-store-api.js` → `getPublicStorefronts`

En React, esa carga se hace con `useEffect`: cuando el componente aparece, pide los datos y luego los guarda en estado.

```jsx
useEffect(() => {
  async function load() {
    const { data, error } = await getPublicStorefronts();
    // guardar data.branches o mostrar error
  }
  load();
}, []);
```

---

## 12. Paso 7. Catálogo de una sucursal

La página `/tienda/[slug]` recibe el slug y se lo pasa a `PublicStore`.

`PublicStore` hace esto:

1. Lee el slug, por ejemplo `akita-market`
2. Llama `getPublicCatalog("akita-market")`
3. Recibe sucursal, categorías y productos
4. Deja buscar y filtrar por categoría
5. Muestra foto, nombre, precio y existencias

Archivo principal: `src/components/PublicStore.jsx`.

Detalles que debes copiar en cualquier tienda:

- Si `stock` es 0, el producto se ve como agotado y no se puede agregar
- Si el precio es 0, muestra “Consultar precio” en vez de un monto falso
- El carrito se guarda en `localStorage` con una clave distinta por sucursal, para no mezclar el carrito de María con el de Akita

```js
function cartKey(branchSlug) {
  return `pos-public-cart-${branchSlug || "tienda"}`;
}
```

---

## 13. Paso 8. Carrito

El carrito es estado de la pantalla, no un pedido todavía.

Operaciones mínimas:

- agregar producto
- subir o bajar cantidad
- no pasar del stock disponible
- calcular total
- vaciar o quitar un ítem

Regla importante: el total del carrito es solo una vista previa. El total verdadero lo calcula la base de datos al crear el pedido, usando el precio actual del producto. Nunca confíes solo en el precio que mandó el navegador.

---

## 14. Paso 9. Checkout y creación del pedido

Cuando el cliente confirma, pide:

- nombre
- teléfono
- dirección
- notas opcionales

Luego llama:

```js
await createPublicOrder({
  branchId,
  customerName,
  customerPhone,
  customerAddress,
  notes,
  items: cart.map((item) => ({
    product_id: item.id,
    quantity: item.quantity,
  })),
});
```

La función SQL:

1. Crea el pedido `pendiente`
2. Recorre los productos
3. Descuenta stock de esa sucursal
4. Guarda cada línea
5. Calcula el total
6. Devuelve el folio (`order_id`)

Después, la pantalla:

- muestra el folio al cliente
- guarda folio y teléfono en `localStorage`
- vacía el carrito
- vuelve a cargar el catálogo para refrescar el stock

Archivos:

- `src/components/PublicStore.jsx`
- `src/lib/public-store-api.js` → `createPublicOrder`
- `supabase/public-store-branches.sql` → `create_public_order`

---

## 15. Paso 10. Panel de pedidos para el personal

El cliente ya pidió. Ahora alguien tiene que atenderlo.

En `/dashboard/pedidos` el personal ve solo los pedidos de la sucursal activa. Cada pedido tiene un estado:

| Estado | Significado para el cliente |
|---|---|
| `pendiente` | Lo estamos revisando |
| `confirmado` | Se está armando |
| `entregado` | Ya se entregó |
| `cancelado` | Se canceló y el stock volvió |

Al confirmar, este proyecto pide una foto del armado **o** un número de guía. Así el cliente puede ver avance, no solo un texto.

Si el pedido se cancela, hay que devolver el stock. Eso lo hace `update_public_order_status`.

Esa función exige sesión iniciada. Un visitante no puede confirmar ni cancelar pedidos.

Archivos:

- `app/dashboard/pedidos/page.jsx`
- `supabase/public-store-tracking.sql`

---

## 16. Paso 11. Avisar que llegó un pedido

Si el personal no se entera, el pedido se queda olvidado. Aquí el dashboard consulta cada 12 segundos los pedidos `pendiente` de la sucursal activa.

Cuando aparece uno nuevo:

- se muestra un aviso
- el menú marca **Pedidos web**
- el dashboard enseña la cantidad pendiente

Archivos:

- `src/hooks/usePendingWebOrders.js`
- `src/components/PendingOrdersBanner.jsx`
- `src/components/Sidebar.jsx`

Para aprender: polling cada pocos segundos es simple y suficiente para un negocio pequeño. Más adelante podrías usar tiempo real, pero no hace falta para la primera versión.

---

## 17. Paso 12. Consulta del pedido por el cliente

El cliente no tiene usuario. Para consultar su pedido usa:

- folio
- teléfono

La función `get_public_order_status` busca un pedido que coincida con ambos datos. Si el teléfono no coincide, no revela nada.

Así el cliente puede ver:

- estado
- productos
- total
- foto de armado o número de guía

Archivo: `getPublicOrderStatus` en `src/lib/public-store-api.js`.

---

## 18. Paso 13. Varias sucursales sin mezclar nada

Este fue un requisito real del proyecto: si hay varias sucursales, cada una necesita su propia tienda.

Hay que separar cuatro cosas:

1. **URL.** Cada sucursal tiene `/tienda/{slug}`
2. **Catálogo.** Solo productos con inventario en esa sucursal
3. **Stock.** Un pedido descuenta solo el inventario de esa sucursal
4. **Pedidos.** El personal ve solo los de su sucursal activa

Cuando se crea una sucursal nueva:

- se genera su slug
- se puede subir un logo
- el sistema muestra el enlace público
- no se copian automáticamente los productos de las otras sucursales

Archivos:

- `src/components/BranchSelector.jsx`
- `src/lib/pos-api.js` → `createBranch`
- `supabase/public-store-branches.sql`
- `supabase/branch-logo-and-catalog.sql`

---

## 19. Paso 14. Publicar y probar

Cuando el código funciona en tu computadora, todavía no está terminado. Hay que publicarlo.

En este proyecto el sitio publicado es el de Vercel. Al publicar necesitas las mismas variables públicas de Supabase.

Después prueba este recorrido completo:

1. Abre `/tienda`
2. Entra a una sucursal
3. Agrega un producto al carrito
4. Envía un pedido con nombre y teléfono
5. Confirma que el stock bajó
6. Entra al dashboard
7. Revisa que el pedido aparezca en esa sucursal
8. Confírmalo con foto o guía
9. Consulta el pedido desde la tienda con folio y teléfono
10. Entra a otra sucursal y verifica que ese producto o ese stock no se mezcló

Si un paso falla, no sigas al siguiente. Una tienda se prueba como la usaría una persona real.

---

## 20. Mapa de archivos para estudiar

Lee en este orden:

1. `supabase/schema.sql` → tablas base del POS
2. `supabase/public-store.sql` → pedidos públicos
3. `supabase/public-store-branches.sql` → tienda por sucursal
4. `supabase/branch-logo-and-catalog.sql` → catálogo solo de esa sucursal
5. `supabase/public-store-tracking.sql` → foto o guía
6. `src/utils/supabase/client.js` → conexión
7. `src/lib/public-store-api.js` → funciones que usa el frontend
8. `src/components/StoreDirectory.jsx` → elegir sucursal
9. `src/components/PublicStore.jsx` → catálogo, carrito, checkout y consulta
10. `app/dashboard/pedidos/page.jsx` → trabajo del personal
11. `src/hooks/usePendingWebOrders.js` → avisos
12. `app/dashboard/inventario/page.jsx` → carga de productos y fotos

No intentes leer todo el POS el primer día. Primero entiende el camino de un pedido: catálogo → carrito → pedido → stock → confirmación.

---

## 21. Errores típicos al hacer una tienda

**Mostrar productos sin stock de esa sucursal.**  
El cliente pide algo que ese local no tiene.

**Descontar stock solo en el navegador.**  
Otra persona puede saltarse esa resta. El descuento tiene que ocurrir en la base de datos.

**Dejar que el público lea `public_orders`.**  
Ahí hay nombres, teléfonos y direcciones.

**Guardar el precio solo en el carrito.**  
Alguien puede cambiar el total antes de enviar. El precio bueno es el de la base.

**Usar un solo catálogo para todas las sucursales.**  
Se mezclan inventarios y pedidos.

**Olvidar devolver stock al cancelar.**  
El producto queda “vendido” aunque el pedido ya no exista.

**Pedir login al cliente para comprar.**  
Para esta tienda el checkout es público. El login es solo para el personal.

**Subir fotos enormes.**  
La tienda se pone lenta. Comprime antes de guardar.

---

## 22. Cómo construir tu propia versión, más pequeña

Si quieres practicar sin copiar todo el POS, haz esta versión mínima:

1. Una sola tienda, sin sucursales
2. Tabla `products` con nombre, precio, foto y stock
3. Página que liste productos
4. Carrito en React
5. Formulario de pedido
6. Función SQL que cree el pedido y baje el stock
7. Una página interna, con login, para ver pedidos

Cuando eso funcione, agrega en este orden:

1. Categorías y buscador
2. Consulta del pedido
3. Estados del pedido
4. Varias sucursales
5. Avisos al personal
6. Foto o guía al confirmar

Ese es el mismo camino que siguió este proyecto, solo que aquí ya existía el punto de venta y la tienda se montó encima.

---

## 23. Qué debes poder explicar al terminar

Si puedes responder esto con tus palabras, ya entendiste la tienda:

1. ¿Por qué el stock vive en `inventory` y no solo en `products`?
2. ¿Por qué el visitante llama funciones y no lee las tablas directo?
3. ¿Qué pasa con el stock cuando se crea un pedido?
4. ¿Qué pasa con el stock cuando se cancela?
5. ¿Cómo sabe `/tienda/akita-market` qué productos mostrar?
6. ¿Por qué el carrito se guarda con el slug de la sucursal?
7. ¿Qué dato necesita el cliente para consultar su pedido?
8. ¿Por qué confirmar un pedido pide foto o guía?

Si alguna respuesta no te sale, vuelve al archivo de esa parte y síguelo con un pedido de prueba.

---

## 24. Resumen

Para hacer la tienda en línea desde cero:

1. Define productos, stock, sucursales y pedidos
2. Protege la base de datos
3. Publica un catálogo por sucursal
4. Deja armar un carrito
5. Guarda el pedido y descuenta stock en el servidor
6. Dale al personal una pantalla para atenderlo
7. Deja que el cliente consulte el avance
8. Prueba el recorrido completo antes de darlo por terminado

La tienda no es solo el catálogo. Es el catálogo, el inventario, el pedido y el trabajo posterior del personal, todo conectado.
