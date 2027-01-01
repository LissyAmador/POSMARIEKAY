"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getPublicStorefronts, getPublicStorePath } from "@/src/lib/public-store-api";

function BranchLogo({ branch }) {
  if (branch.logo_url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={branch.logo_url}
        alt={branch.name}
        className="h-16 w-16 rounded-2xl object-cover ring-1 ring-slate-200"
      />
    );
  }

  return (
    <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-100 text-2xl font-bold text-indigo-700">
      {(branch.name || "?").charAt(0).toUpperCase()}
    </div>
  );
}

export default function StoreDirectory() {
  const [tenant, setTenant] = useState({ name: "Sandy" });
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      const { data, error: loadError } = await getPublicStorefronts();
      if (loadError) {
        setError(loadError.message || "No se pudieron cargar las tiendas.");
      } else {
        setTenant(data?.tenant || { name: "Sandy" });
        setBranches(data?.branches || []);
      }
      setLoading(false);
    }
    load();
  }, []);

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-indigo-900 bg-indigo-950 text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
          <div>
            <p className="text-lg font-bold">{tenant.name}</p>
            <p className="text-xs text-indigo-300">Elige la sucursal de tu tienda</p>
          </div>
          <Link
            href="/login"
            className="rounded-full border border-indigo-700 px-3 py-2 text-xs font-semibold text-indigo-100"
          >
            Personal
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10">
        <h1 className="text-3xl font-extrabold tracking-tight">Tiendas públicas</h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">
          Cada sucursal tiene su propio catálogo, stock y pedidos. Entra a la tienda
          que te corresponde.
        </p>

        {loading && (
          <div className="flex justify-center py-16">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
          </div>
        )}

        {error && (
          <div className="mt-6 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        )}

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {branches.map((branch) => (
            <Link
              key={branch.id}
              href={getPublicStorePath(branch)}
              className="flex gap-4 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 transition hover:ring-indigo-300"
            >
              <BranchLogo branch={branch} />
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                  Sucursal
                </p>
                <h2 className="mt-2 text-xl font-bold text-slate-900">{branch.name}</h2>
                {branch.address && (
                  <p className="mt-1 text-sm text-slate-500">{branch.address}</p>
                )}
                <p className="mt-4 text-sm font-semibold text-indigo-700">Entrar a la tienda</p>
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
