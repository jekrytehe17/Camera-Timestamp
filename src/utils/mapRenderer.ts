/**
 * Utility to render a custom static mini-map centered at a given lat/lng
 * by stitching OpenStreetMap tiles on a canvas. This is completely free,
 * CORS-compliant, and works without any API keys.
 */

interface TileCoord {
  x: number;
  y: number;
  zoom: number;
}

/**
 * Convert lat/lng to tile coordinates
 */
function getTileCoords(lat: number, lng: number, zoom: number): { tileX: number; tileY: number; pixelX: number; pixelY: number } {
  const n = Math.pow(2, zoom);
  
  // Precise world coordinates in tile units
  const worldX = ((lng + 180) / 360) * n;
  
  const latRad = (lat * Math.PI) / 180;
  const worldY = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  
  return {
    tileX: Math.floor(worldX),
    tileY: Math.floor(worldY),
    pixelX: worldX * 256,
    pixelY: worldY * 256
  };
}

/**
 * Load an image with CORS enabled
 */
function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error(`Failed to load image: ${url}`));
  });
}

/**
 * Renders a mini map centered on lat, lng into a canvas context
 */
export async function renderMiniMapToCanvas(
  ctx: CanvasRenderingContext2D,
  destX: number,
  destY: number,
  size: number,
  lat: number,
  lng: number,
  zoom: number = 15
): Promise<void> {
  const { tileX, tileY, pixelX, pixelY } = getTileCoords(lat, lng, zoom);

  // Set up temporary offscreen canvas to stitch the 3x3 tiles
  const stitchCanvas = document.createElement("canvas");
  stitchCanvas.width = 768; // 3 * 256
  stitchCanvas.height = 768; // 3 * 256
  const stitchCtx = stitchCanvas.getContext("2d");
  
  if (!stitchCtx) {
    throw new Error("Could not create offscreen canvas context");
  }

  // Draw placeholder grid in case tile loading fails or is slow
  stitchCtx.fillStyle = "#e0e3e9";
  stitchCtx.fillRect(0, 0, 768, 768);
  stitchCtx.strokeStyle = "#cbd5e1";
  stitchCtx.lineWidth = 1;
  for (let i = 0; i <= 768; i += 32) {
    stitchCtx.beginPath();
    stitchCtx.moveTo(i, 0);
    stitchCtx.lineTo(i, 768);
    stitchCtx.stroke();
    stitchCtx.beginPath();
    stitchCtx.moveTo(0, i);
    stitchCtx.lineTo(768, i);
    stitchCtx.stroke();
  }

  // Load 3x3 grid of tiles around our target tile
  const tilePromises: Promise<{ img: HTMLImageElement; dx: number; dy: number } | null>[] = [];
  
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const tx = tileX + dx;
      const ty = tileY + dy;
      
      // OpenStreetMap tile URL (using carto light style for a beautiful Google Maps-like clean aesthetic!)
      // CartoDB Positron is very clean, light, elegant, and matches standard developer-ready designs.
      const url = `https://basemaps.cartocdn.com/light_all/${zoom}/${tx}/${ty}.png`;
      
      const p = loadImage(url)
        .then((img) => ({ img, dx, dy }))
        .catch(() => null); // ignore individual tile load failures
      
      tilePromises.push(p);
    }
  }

  const results = await Promise.all(tilePromises);
  
  // Draw loaded tiles on our stitching canvas
  results.forEach((res) => {
    if (res) {
      const px = (res.dx + 1) * 256;
      const py = (res.dy + 1) * 256;
      stitchCtx.drawImage(res.img, px, py);
    }
  });

  // Calculate coordinates of the center point (lat, lng) on our stitched 3x3 canvas
  const startTileX = tileX - 1;
  const startTileY = tileY - 1;
  
  const targetXOnStitch = pixelX - startTileX * 256;
  const targetYOnStitch = pixelY - startTileY * 256;

  // Render rounded corner container on the main context
  ctx.save();
  ctx.beginPath();
  // Draw map outline path
  ctx.rect(destX, destY, size, size);
  ctx.clip();

  // Crop from the stitched canvas and draw to destination
  const sourceX = targetXOnStitch - size / 2;
  const sourceY = targetYOnStitch - size / 2;
  
  ctx.drawImage(
    stitchCanvas,
    sourceX,
    sourceY,
    size,
    size,
    destX,
    destY,
    size,
    size
  );

  // Draw a subtle border around the mini map
  ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(destX, destY, size, size);

  // Draw the red pin at the exact center of the map
  const pinX = destX + size / 2;
  const pinY = destY + size / 2;

  // Drop shadow for the pin
  ctx.beginPath();
  ctx.ellipse(pinX, pinY + 1, 4, 2, 0, 0, 2 * Math.PI);
  ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
  ctx.fill();

  // Pin shape
  ctx.beginPath();
  ctx.moveTo(pinX, pinY);
  ctx.bezierCurveTo(pinX - 5, pinY - 12, pinX - 8, pinY - 15, pinX - 8, pinY - 20);
  ctx.arc(pinX, pinY - 20, 8, Math.PI, 0, false);
  ctx.bezierCurveTo(pinX + 8, pinY - 15, pinX + 5, pinY - 12, pinX, pinY);
  ctx.closePath();
  ctx.fillStyle = "#ef4444"; // Google red
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Pin center circle
  ctx.beginPath();
  ctx.arc(pinX, pinY - 20, 3, 0, 2 * Math.PI);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  // Draw the Google/Map logo in the bottom left of the map (just like the original image!)
  ctx.font = "bold 10px sans-serif";
  ctx.shadowColor = "rgba(255, 255, 255, 0.9)";
  ctx.shadowBlur = 3;
  ctx.fillStyle = "#5f6368";
  
  // Custom styled Google branding letters
  const logoX = destX + 6;
  const logoY = destY + size - 6;
  
  // We can write "Google" with colors for extra high fidelity!
  const text = "Google";
  const colors = ["#4285F4", "#EA4335", "#FBBC05", "#4285F4", "#34A853", "#EA4335"];
  let currentX = logoX;
  
  ctx.shadowColor = "rgba(255, 255, 255, 0.9)";
  ctx.shadowBlur = 4;
  
  // Background white ribbon for brand readability
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  ctx.fillRect(destX + 2, destY + size - 18, 48, 16);
  
  for (let i = 0; i < text.length; i++) {
    ctx.fillStyle = colors[i];
    ctx.fillText(text[i], currentX, logoY);
    currentX += ctx.measureText(text[i]).width + 0.5;
  }

  ctx.restore();
}
