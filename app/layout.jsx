import "./globals.css";

export const metadata = {
  title: "Sandy — Tienda y punto de venta",
  description: "Catálogo público y sistema de punto de venta",
};

export default function RootLayout({ children }) {
  return (
    <html lang="es">
      <body className="antialiased">{children}</body>
    </html>
  );
}
