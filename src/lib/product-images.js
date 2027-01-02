export const MAX_PRODUCT_IMAGES = 5;

export function normalizeImageList(imageUrl, imageUrls) {
  const extra = Array.isArray(imageUrls)
    ? imageUrls
    : typeof imageUrls === "string"
      ? safeParse(imageUrls)
      : [];
  const list = [imageUrl, ...extra]
    .map((item) => String(item || "").trim())
    .filter(Boolean);
  return [...new Set(list)].slice(0, MAX_PRODUCT_IMAGES);
}

export function getProductImages(product) {
  return normalizeImageList(product?.image_url, product?.image_urls);
}

function safeParse(value) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
