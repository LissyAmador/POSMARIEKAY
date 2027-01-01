function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("No se pudo leer la imagen."));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("No se pudo procesar la imagen."));
    image.src = src;
  });
}

export function readImageAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve("");
      return;
    }

    if (!file.type.startsWith("image/")) {
      reject(new Error("Seleccione un archivo de imagen válido."));
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      reject(new Error("La imagen no debe superar 2 MB."));
      return;
    }

    readFileAsDataUrl(file).then(resolve).catch(reject);
  });
}

export async function readProductImageAsDataUrl(file) {
  if (!file) return "";

  if (!file.type.startsWith("image/")) {
    throw new Error("Seleccione un archivo de imagen válido.");
  }

  if (file.size > 8 * 1024 * 1024) {
    throw new Error("La imagen no debe superar 8 MB.");
  }

  const original = await readFileAsDataUrl(file);
  const image = await loadImage(original);
  const maxSide = 800;
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);

  return canvas.toDataURL("image/jpeg", 0.74);
}
