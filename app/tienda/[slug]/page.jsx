import PublicStore from "@/src/components/PublicStore";

export default async function TiendaSucursalPage({ params }) {
  const { slug } = await params;
  return <PublicStore branchSlug={slug} />;
}
