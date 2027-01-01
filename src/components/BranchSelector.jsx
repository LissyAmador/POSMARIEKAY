"use client";

import { useState } from "react";
import { useBranch } from "@/src/hooks/useBranchContext";
import { useUserProfile } from "@/src/hooks/useUserProfile";
import { createBranch, updateBranchLogo } from "@/src/lib/pos-api";
import { getPublicStorePath, getPublicStoreUrl } from "@/src/lib/public-store-api";
import { readProductImageAsDataUrl } from "@/src/lib/image-utils";

const BRANCH_STYLES = [
  {
    gradient: "from-indigo-500 to-violet-600",
    ring: "ring-indigo-400",
    icon: "🏪",
  },
  {
    gradient: "from-emerald-500 to-teal-600",
    ring: "ring-emerald-400",
    icon: "📱",
  },
  {
    gradient: "from-amber-500 to-orange-600",
    ring: "ring-amber-400",
    icon: "🔧",
  },
  {
    gradient: "from-rose-500 to-pink-600",
    ring: "ring-rose-400",
    icon: "⭐",
  },
];

export default function BranchSelector() {
  const { profile } = useUserProfile();
  const { activeBranch, branches, setActiveBranch, canSwitchBranch, reloadBranches } =
    useBranch();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [createdLink, setCreatedLink] = useState("");
  const [copied, setCopied] = useState("");

  const visibleBranches = canSwitchBranch
    ? branches
    : branches.filter((branch) => branch.id === (activeBranch?.id || profile?.branch_id));

  async function handleLogoFile(file, onReady) {
    if (!file) return;
    try {
      const imageUrl = await readProductImageAsDataUrl(file);
      onReady(imageUrl);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleExistingLogo(branch, file) {
    await handleLogoFile(file, async (imageUrl) => {
      setSaving(true);
      const { error } = await updateBranchLogo(branch.id, imageUrl);
      setSaving(false);
      if (error) {
        setMessage(error.message);
        return;
      }
      await reloadBranches();
    });
  }

  async function copyLink(branch) {
    const url = getPublicStoreUrl(branch);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(branch.id);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setMessage(url);
    }
  }

  async function handleCreate(event) {
    event.preventDefault();
    if (!profile?.tenant_id) return;
    setSaving(true);
    setMessage("");
    const { data, error } = await createBranch({
      tenantId: profile.tenant_id,
      name,
      address,
      logoUrl,
    });
    setSaving(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    const nextBranches = await reloadBranches();
    const created = nextBranches.find((branch) => branch.id === data.id) || data;
    setCreatedLink(getPublicStoreUrl(created));
    setName("");
    setAddress("");
    setLogoUrl("");
    setShowForm(false);
    if (created) setActiveBranch(created);
  }

  if (!visibleBranches.length && !canSwitchBranch) {
    return null;
  }

  return (
    <section className="mb-8">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            {canSwitchBranch ? "Selecciona sucursal" : "Tu sucursal"}
          </h2>
          <p className="text-sm text-slate-500">
            Cada sucursal tiene su propia tienda pública, stock y pedidos.
          </p>
        </div>
        {canSwitchBranch && (
          <button
            type="button"
            onClick={() => setShowForm((current) => !current)}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
          >
            + Nueva sucursal
          </button>
        )}
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="mb-4 grid gap-3 rounded-xl bg-white p-4 ring-1 ring-slate-200 sm:grid-cols-2"
        >
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nombre de la sucursal"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Dirección"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <label className="flex items-center gap-3 rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoUrl} alt="Logo" className="h-12 w-12 rounded-lg object-cover" />
            ) : (
              <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-indigo-50 text-xs font-semibold text-indigo-700">
                Logo
              </span>
            )}
            <input
              type="file"
              accept="image/*"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                handleLogoFile(file, setLogoUrl);
              }}
            />
          </label>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 sm:col-span-2"
          >
            {saving ? "Creando..." : "Crear sucursal y generar enlace"}
          </button>
        </form>
      )}

      {createdLink && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Sucursal creada. Enlace público:{" "}
          <a href={createdLink} className="font-semibold underline" target="_blank" rel="noreferrer">
            {createdLink}
          </a>
        </div>
      )}

      {message && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{message}</div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {visibleBranches.map((branch, index) => {
          const style = BRANCH_STYLES[index % BRANCH_STYLES.length];
          const isActive = activeBranch?.id === branch.id;
          const path = getPublicStorePath(branch);

          return (
            <div
              key={branch.id}
              className={`overflow-hidden rounded-2xl p-1 ${
                isActive
                  ? `ring-4 ${style.ring} shadow-lg`
                  : "ring-1 ring-slate-200"
              }`}
            >
              <button
                type="button"
                onClick={() => canSwitchBranch && setActiveBranch(branch)}
                className={`w-full rounded-xl bg-gradient-to-br ${style.gradient} p-5 text-left text-white`}
              >
                <div className="flex items-start justify-between">
                  {branch.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={branch.logo_url}
                      alt={branch.name}
                      className="h-14 w-14 rounded-xl object-cover ring-2 ring-white/40"
                    />
                  ) : (
                    <span className="text-4xl">{style.icon}</span>
                  )}
                  {isActive && (
                    <span className="rounded-full bg-white/25 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide">
                      Activa
                    </span>
                  )}
                </div>
                <h3 className="mt-4 text-xl font-bold">{branch.name}</h3>
                {branch.address && (
                  <p className="mt-1 text-sm text-white/85">{branch.address}</p>
                )}
                <p className="mt-4 text-xs font-medium uppercase tracking-wider text-white/70">
                  {isActive ? "Trabajando aquí" : "Clic para seleccionar"}
                </p>
              </button>
              <div className="flex flex-wrap items-center gap-2 bg-white px-3 py-3">
                <a
                  href={path}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-indigo-700 hover:underline"
                >
                  {path}
                </a>
                {canSwitchBranch && (
                  <label className="cursor-pointer rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600">
                    Logo
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={saving}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        handleExistingLogo(branch, file);
                      }}
                    />
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => copyLink(branch)}
                  className="ml-auto rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600"
                >
                  {copied === branch.id ? "Copiado" : "Copiar enlace"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
