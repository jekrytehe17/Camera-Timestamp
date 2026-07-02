import { GeocodedAddress } from "../types";
import { formatAddressLines } from "./geo";
import { renderMiniMapToCanvas } from "./mapRenderer";

/**
 * Draws a beautiful compass rose on the canvas at the specified location
 */
export function drawCompass(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  heading: number
) {
  ctx.save();

  // Draw compass shadow/outer ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
  ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
  ctx.fill();
  
  // Outer circle border
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.lineWidth = Math.max(2, radius * 0.05);
  ctx.stroke();

  // Tick marks
  ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
  ctx.lineWidth = 1.5;
  for (let angle = 0; angle < 360; angle += 30) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.beginPath();
    ctx.moveTo(0, -radius + (angle % 90 === 0 ? radius * 0.15 : radius * 0.08));
    ctx.lineTo(0, -radius);
    ctx.stroke();
    ctx.restore();
  }

  // Draw Cardinal Letters (N, S, E, W)
  ctx.font = `bold ${Math.max(10, radius * 0.28)}px "Inter", sans-serif`;
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.8)";
  ctx.shadowBlur = 3;

  // North (N)
  ctx.fillText("N", cx, cy - radius + radius * 0.22);
  // South (S)
  ctx.fillText("S", cx, cy + radius - radius * 0.22);
  // East (E)
  ctx.fillText("E", cx + radius - radius * 0.22, cy);
  // West (W)
  ctx.fillText("W", cx - radius + radius * 0.22, cy);

  // Draw Rotating Pointer
  ctx.translate(cx, cy);
  // Convert heading to radians and negate to rotate needle in opposite direction of heading
  ctx.rotate((-heading * Math.PI) / 180);

  // North needle point (Vibrant minimalist red arrow)
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.75);
  ctx.lineTo(radius * 0.18, 0);
  ctx.lineTo(-radius * 0.18, 0);
  ctx.closePath();
  const northGrad = ctx.createLinearGradient(0, -radius * 0.75, 0, 0);
  northGrad.addColorStop(0, "#ef4444"); // vibrant red
  northGrad.addColorStop(1, "#b91c1c"); // deep red
  ctx.fillStyle = northGrad;
  ctx.fill();

  // South needle point (Light grey / white gradient arrow)
  ctx.beginPath();
  ctx.moveTo(0, radius * 0.75);
  ctx.lineTo(radius * 0.18, 0);
  ctx.lineTo(-radius * 0.18, 0);
  ctx.closePath();
  const southGrad = ctx.createLinearGradient(0, radius * 0.75, 0, 0);
  southGrad.addColorStop(0, "#f1f5f9"); // white/slate
  southGrad.addColorStop(1, "#94a3b8"); // slate
  ctx.fillStyle = southGrad;
  ctx.fill();

  // Compass center hub
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.1, 0, 2 * Math.PI);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "rgba(0, 0, 0, 0.4)";
  ctx.stroke();

  ctx.restore();
}

interface StampOptions {
  latitude: number;
  longitude: number;
  heading: number;
  address: GeocodedAddress;
  customNote: string;
  timestamp: number;
  timezoneOffset?: number; // offset in minutes, e.g., +420 for GMT+7
}

/**
 * Merges a source image/video frame with full visual overlays:
 * - Real-time rotating compass
 * - Stitched mini map with red pin
 * - Multi-line timestamp and geocoded address texts
 * Returns a high-resolution stamped image data URI.
 */
export async function stampPhoto(
  sourceImage: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  options: StampOptions
): Promise<string> {
  const canvas = document.createElement("canvas");
  
  // Set canvas size based on source resolution (ensure 3:4 portrait or high quality)
  let srcWidth = 1080;
  let srcHeight = 1440;

  if (sourceImage instanceof HTMLVideoElement) {
    srcWidth = sourceImage.videoWidth || 1080;
    srcHeight = sourceImage.videoHeight || 1440;
  } else if (sourceImage instanceof HTMLCanvasElement || sourceImage instanceof HTMLImageElement) {
    srcWidth = sourceImage.width || 1080;
    srcHeight = sourceImage.height || 1440;
  }

  canvas.width = srcWidth;
  canvas.height = srcHeight;
  
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not get 2D rendering context");
  }

  // Draw base photograph
  ctx.drawImage(sourceImage, 0, 0, srcWidth, srcHeight);

  // Calculate dynamic scale factor based on width to support any camera resolution
  const scale = srcWidth / 1080;

  // Add clean ambient gradient overlay at the bottom to guarantee text legibility on white/light photos
  const gradHeight = 350 * scale;
  const bottomGrad = ctx.createLinearGradient(0, srcHeight - gradHeight, 0, srcHeight);
  bottomGrad.addColorStop(0, "rgba(0, 0, 0, 0)");
  bottomGrad.addColorStop(0.3, "rgba(0, 0, 0, 0.2)");
  bottomGrad.addColorStop(1, "rgba(0, 0, 0, 0.6)");
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, srcHeight - gradHeight, srcWidth, gradHeight);

  // Mini Map is drawn in bottom-right (no compass top-left)
  const mapSize = 210 * scale;
  const mapX = srcWidth - mapSize - 40 * scale;
  const mapY = srcHeight - mapSize - 40 * scale;
  
  try {
    await renderMiniMapToCanvas(
      ctx,
      mapX,
      mapY,
      mapSize,
      options.latitude,
      options.longitude,
      15 // Zoom Level
    );
  } catch (err) {
    console.error("Failed to render mini map, drawing decorative placeholder:", err);
    // Draw highly stylized fallback map if loading fails
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
    ctx.fillRect(mapX, mapY, mapSize, mapSize);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.3)";
    ctx.lineWidth = 1;
    ctx.strokeRect(mapX, mapY, mapSize, mapSize);
    
    // Draw radar sweeps
    ctx.beginPath();
    ctx.arc(mapX + mapSize/2, mapY + mapSize/2, mapSize/3, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.restore();
  }

  // Draw Timestamp, Location, Address Texts in bottom-left
  ctx.save();
  
  // Set Font styles
  const fontSize = 23 * scale;
  const lineHeight = 33 * scale;
  
  // High contrast white text with dark outline shadows
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
  ctx.lineWidth = 3.5 * scale;
  ctx.lineJoin = "round";
  ctx.font = `500 ${fontSize}px "Inter", "Segoe UI", sans-serif`;
  ctx.textAlign = "left";

  const textLines: string[] = [];

  // Line 1: Day, Date, Time, GMT Timezone Offset
  const offsetMin = options.timezoneOffset !== undefined ? options.timezoneOffset : -new Date().getTimezoneOffset();
  const dateObj = new Date(options.timestamp + (offsetMin * 60000));
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  
  const dayName = days[dateObj.getUTCDay()];
  const dateNum = dateObj.getUTCDate();
  const monthName = months[dateObj.getUTCMonth()];
  const year = dateObj.getUTCFullYear();
  
  // 24h Time formatting: HH:MM:SS
  const pad = (n: number) => n.toString().padStart(2, "0");
  const timeStr = `${pad(dateObj.getUTCHours())}:${pad(dateObj.getUTCMinutes())}:${pad(dateObj.getUTCSeconds())}`;
  
  // Timezone Offset formatting: e.g., GMT+07:00 or GMT-05:30
  const offsetSign = offsetMin >= 0 ? "+" : "-";
  const offsetHours = Math.floor(Math.abs(offsetMin) / 60);
  const offsetMins = Math.abs(offsetMin) % 60;
  const tzStr = `GMT${offsetSign}${pad(offsetHours)}:${pad(offsetMins)}`;
  
  textLines.push(`${dayName}, ${dateNum} ${monthName} ${year} ${timeStr} ${tzStr}`);

  // Address Name
  const addressName = options.address.displayName ? options.address.displayName.split(',')[0] : (options.address.road || "Custom Location");
  textLines.push(addressName);

  // Address Detail Word Wrap
  const addressDetail = options.address.displayName || formatAddressLines(options.address).join(', ');
  const maxLineLength = 55;
  const words = addressDetail.split(' ');
  let currentLine = '';
  for (const word of words) {
    if ((currentLine + ' ' + word).length > maxLineLength) {
      textLines.push(currentLine.trim());
      currentLine = word;
    } else {
      currentLine = currentLine ? currentLine + ' ' + word : word;
    }
  }
  if (currentLine.trim()) {
    textLines.push(currentLine);
  }

  // GPS Coordinates
  textLines.push(`${options.latitude.toFixed(6)}   ${options.longitude.toFixed(6)}`);

  // Draw the text lines from the bottom up, or normally from the starting coordinate
  // The bottom of the text block should line up near the bottom of the map for design rhythm
  const mapBottomY = mapY + mapSize;
  const textBlockHeight = textLines.length * lineHeight;
  
  // Starting Y coordinate so the text block aligns beautifully with the mini-map
  let currentY = mapBottomY - textBlockHeight + fontSize;
  const startX = 40 * scale;

  for (const line of textLines) {
    // Draw the outline for high contrast
    ctx.strokeText(line, startX, currentY);
    // Draw the actual white text on top
    ctx.fillText(line, startX, currentY);
    currentY += lineHeight;
  }

  ctx.restore();

  // Export full image to standard data URI
  return canvas.toDataURL("image/jpeg", 0.9);
}
