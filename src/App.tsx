import React, { useEffect, useRef, useState } from "react";
import { 
  Camera, 
  RotateCw, 
  Settings, 
  Image as ImageIcon, 
  MapPin, 
  Compass as CompassIcon, 
  Download, 
  Trash2, 
  Share2, 
  ChevronLeft, 
  Info, 
  Check, 
  Map as MapIcon, 
  Clock, 
  Tag, 
  X, 
  Sliders, 
  Upload, 
  Smartphone,
  Eye,
  FileText,
  Search
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { TimestampPhoto, GeocodedAddress, LocationCoords } from "./types";
import { reverseGeocode, DEFAULT_LAT, DEFAULT_LNG, DEFAULT_ADDRESS, formatAddressLines } from "./utils/geo";
import { stampPhoto, drawCompass } from "./utils/canvasRenderer";
import { MiniMap } from "./components/MiniMap";
import { savePhoto, getAllPhotos, deletePhoto, clearAllPhotos } from "./utils/db";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { Media } from "@capacitor-community/media";

// Simulated scene options for desktop testing or camera blockages
const SIMULATED_SCENES = [
  {
    name: "Kendari Underpass Bridge",
    url: "https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&q=80&w=1200", // Busy street/bus photo
    lat: DEFAULT_LAT,
    lng: DEFAULT_LNG,
    address: DEFAULT_ADDRESS,
    note: "Abesensi"
  },
  {
    name: "Tokyo Shibuya Crossing",
    url: "https://images.unsplash.com/photo-1503899036084-c55cdd92da26?auto=format&fit=crop&q=80&w=1200",
    lat: 35.6595,
    lng: 139.7004,
    address: {
      road: "2 Chome-2-1 Dogenzaka",
      suburb: "Shibuya",
      cityDistrict: "Shibuya City",
      city: "Tokyo",
      state: "Tokyo Prefecture",
      country: "Japan"
    },
    note: "Check-in Tokyo Office"
  },
  {
    name: "New York Times Square",
    url: "https://images.unsplash.com/photo-1485871981521-5b1fd3805eee?auto=format&fit=crop&q=80&w=1200",
    lat: 40.7580,
    lng: -73.9855,
    address: {
      road: "Broadway & 45th St",
      suburb: "Midtown Manhattan",
      cityDistrict: "Manhattan",
      city: "New York City",
      state: "New York",
      country: "United States"
    },
    note: "Site Inspection NY"
  }
];

// Helper to get date & time input strings from a timestamp and offset
function getLocalDateTimeStrings(timestamp: number, offsetMinutes: number) {
  const shiftedMs = timestamp + (offsetMinutes * 60000);
  const d = new Date(shiftedMs);
  const pad = (n: number) => n.toString().padStart(2, "0");
  const dateStr = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const timeStr = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  return { dateStr, timeStr };
}

// Helper to convert date, time input strings and timezone offset back to absolute epoch milliseconds
function parseCustomDateTimeToEpoch(dateStr: string, timeStr: string, offsetMinutes: number) {
  if (!dateStr) return Date.now();
  const [year, month, day] = dateStr.split("-").map(Number);
  
  let hours = 0;
  let minutes = 0;
  let seconds = 0;
  if (timeStr) {
    const parts = timeStr.split(":");
    hours = Number(parts[0] || 0);
    minutes = Number(parts[1] || 0);
    seconds = Number(parts[2] || 0);
  }
  
  const utcEpoch = Date.UTC(year, month - 1, day, hours, minutes, seconds);
  return utcEpoch - (offsetMinutes * 60000);
}

const POPULAR_TIMEZONES = [
  { name: "GMT+07:00 (WIB / Western Indonesia)", offset: 420 },
  { name: "GMT+08:00 (WITA / Central Indonesia)", offset: 480 },
  { name: "GMT+09:00 (WIT / Tokyo / Eastern Indonesia)", offset: 540 },
  { name: "GMT+00:00 (UTC / Western Europe)", offset: 0 },
  { name: "GMT+01:00 (CET / Central Europe)", offset: 60 },
  { name: "GMT+05:30 (IST / India)", offset: 330 },
  { name: "GMT-05:00 (EST / Eastern Time US)", offset: -300 },
  { name: "GMT-08:00 (PST / Pacific Time US)", offset: -480 }
];

export default function App() {
  // Navigation & UI States
  const [activeTab, setActiveTab] = useState<"camera" | "gallery" | "settings">("camera");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  
  // Camera variables
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [hasCameraAccess, setHasCameraAccess] = useState<boolean | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [stream, setStream] = useState<MediaStream | null>(null);
  
  // Custom uploaded backdrop (for mock testing on any file)
  const [customBackdropUrl, setCustomBackdropUrl] = useState<string | null>(null);
  const backdropInputRef = useRef<HTMLInputElement | null>(null);

  // Sensor data state
  const [latitude, setLatitude] = useState<number>(DEFAULT_LAT);
  const [longitude, setLongitude] = useState<number>(DEFAULT_LNG);
  const [heading, setHeading] = useState<number>(145); // simulated default rotation (degrees)
  const [address, setAddress] = useState<GeocodedAddress>(DEFAULT_ADDRESS);
  const [addressLoading, setAddressLoading] = useState(false);
  const [customNote, setCustomNote] = useState<string>("Abesensi");
  const [liveTime, setLiveTime] = useState<number>(Date.now());
  const [isCustomDateTime, setIsCustomDateTime] = useState<boolean>(false);
  const [customTimezoneOffset, setCustomTimezoneOffset] = useState<number>(-new Date().getTimezoneOffset());
  const [customDateInput, setCustomDateInput] = useState<string>("");
  const [customTimeInput, setCustomTimeInput] = useState<string>("");
  const [customTimeDifference, setCustomTimeDifference] = useState<number>(0);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  
  // Manual Coordinate Overrides
  const [manualLocationInput, setManualLocationInput] = useState<string>(`${DEFAULT_LAT.toString()}, ${DEFAULT_LNG.toString()}`);
  const [searchLoading, setSearchLoading] = useState(false);
  const [isManualLocation, setIsManualLocation] = useState(false);

  // App Settings / Config
  const [selectedSceneIndex, setSelectedSceneIndex] = useState(0);
  const [cameraResolution, setCameraResolution] = useState<"high" | "low">("high");

  // Gallery state
  const [savedPhotos, setSavedPhotos] = useState<TimestampPhoto[]>([]);
  const [selectedPhoto, setSelectedPhoto] = useState<TimestampPhoto | null>(null);
  const [photoToDeleteId, setPhotoToDeleteId] = useState<string | null>(null);
  const [sharingPhoto, setSharingPhoto] = useState<TimestampPhoto | null>(null);
  const [clipboardCopyStatus, setClipboardCopyStatus] = useState<"idle" | "copying" | "success" | "error">("idle");

  // Compass state
  const [isCompassAvailable, setIsCompassAvailable] = useState(false);

  // Initialize custom date/time inputs once on mount
  useEffect(() => {
    const { dateStr, timeStr } = getLocalDateTimeStrings(Date.now(), customTimezoneOffset);
    setCustomDateInput(dateStr);
    setCustomTimeInput(timeStr);
  }, []);

  // Dedicated ticking clock timer that adapts to custom date-time selections
  useEffect(() => {
    const interval = setInterval(() => {
      if (isCustomDateTime) {
        setLiveTime(Date.now() + customTimeDifference);
      } else {
        setLiveTime(Date.now());
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [isCustomDateTime, customTimeDifference]);

  // Initialize sensors and load saved photos
  useEffect(() => {
    // 1. Load Gallery from DB
    refreshGallery();

    // 2. Set up Geolocation Tracker
    let geoWatchId: number | null = null;
    if ("geolocation" in navigator) {
      // Fetch initial position immediately for faster startup live address load
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!isManualLocation) {
            setLatitude(pos.coords.latitude);
            setLongitude(pos.coords.longitude);
            setGpsAccuracy(pos.coords.accuracy);
            setManualLocationInput(`${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`);
          }
        },
        (err) => {
          console.warn("Initial quick geolocation fetch error:", err);
        },
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
      );

      // Watch for any continuous GPS coordinates updates
      geoWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (!isManualLocation) {
            setLatitude(pos.coords.latitude);
            setLongitude(pos.coords.longitude);
            setGpsAccuracy(pos.coords.accuracy);
            setManualLocationInput(`${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`);
          }
        },
        (err) => {
          console.warn("Geolocation watch error:", err);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    }

    // 3. Set up Real Device Compass Heading (deviceorientation)
    const handleOrientation = (e: DeviceOrientationEvent) => {
      // webkitCompassHeading is iOS specific, standard alpha is 0 to 360 CCW
      const headingVal = (e as any).webkitCompassHeading || (e.alpha !== null ? 360 - e.alpha : null);
      if (headingVal !== null && headingVal !== undefined) {
        setHeading(Math.round(headingVal));
        setIsCompassAvailable(true);
      }
    };

    window.addEventListener("deviceorientation", handleOrientation);

    return () => {
      if (geoWatchId !== null) {
        navigator.geolocation.clearWatch(geoWatchId);
      }
      window.removeEventListener("deviceorientation", handleOrientation);
    };
  }, [isManualLocation]);

  // Load address whenever coordinates change
  useEffect(() => {
    let active = true;
    async function fetchAddr() {
      setAddressLoading(true);
      try {
        const addrData = await reverseGeocode(latitude, longitude);
        if (active) {
          setAddress(addrData);
          if (isManualLocation && addrData.displayName) {
            setManualLocationInput(addrData.displayName);
          }
        }
      } catch (e) {
        console.error(e);
      } finally {
        if (active) {
          setAddressLoading(false);
        }
      }
    }
    fetchAddr();
    return () => {
      active = false;
    };
  }, [latitude, longitude, isManualLocation]);

  // Start Camera Stream
  useEffect(() => {
    if (activeTab === "camera") {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [activeTab, facingMode, cameraResolution]);

  // Bulletproof binding of stream to video element
  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch((e) => console.log("Video auto-play blocked or interrupted:", e));
    }
  }, [stream]);

  async function startCamera() {
    stopCamera();
    
    // Constraints
    const width = cameraResolution === "high" ? { ideal: 1920 } : { ideal: 1280 };
    const height = cameraResolution === "high" ? { ideal: 1080 } : { ideal: 720 };
    
    const constraints = {
      video: {
        facingMode: facingMode,
        width,
        height,
        aspectRatio: { ideal: 1.3333333333 } // Prefer 3:4 portrait style
      },
      audio: false
    };

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
      setStream(mediaStream);
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
        videoRef.current.play().catch((e) => console.log("Initial video play interrupted:", e));
      }
      setHasCameraAccess(true);
    } catch (err) {
      console.warn("Camera streaming error (falling back to mock backdrop):", err);
      setHasCameraAccess(false);
    }
  }

  function stopCamera() {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      setStream(null);
    }
  }

  async function refreshGallery() {
    try {
      const photos = await getAllPhotos();
      setSavedPhotos(photos);
    } catch (e) {
      console.error("Failed to load gallery items", e);
    }
  }

  // Handle Simulated Scene selection change
  function handleSceneChange(idx: number) {
    setSelectedSceneIndex(idx);
    const scene = SIMULATED_SCENES[idx];
    setLatitude(scene.lat);
    setLongitude(scene.lng);
    setCustomNote(scene.note);
    setManualLocationInput(`${scene.lat.toFixed(6)}, ${scene.lng.toFixed(6)}`);
    setCustomBackdropUrl(null); // Clear custom uploads when choosing default presets
    setIsManualLocation(true); // Enable manual coordinates override to prevent GPS watch overwriting
  }

  // Handle file select for testing overlays on any photo
  function handleBackdropUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      setCustomBackdropUrl(url);
      setHasCameraAccess(false); // Force simulation viewport to render the custom uploaded image
    }
  }

  // Sound generator
  function playShutterSound() {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = "triangle";
      // Mechanical shutter click sound simulation
      osc.frequency.setValueAtTime(400, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(10, ctx.currentTime + 0.12);
      
      gain.gain.setValueAtTime(0.4, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.14);
    } catch (e) {
      console.log("Audio play blocked");
    }
  }

  // Capture Photo Action
  async function handleCapture() {
    if (isCapturing) return;
    setIsCapturing(true);
    setShutterFlash(true);
    playShutterSound();

    setTimeout(() => {
      setShutterFlash(false);
    }, 200);

    try {
      // Resolve the source frame
      let sourceElement: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement | null = null;
      let offscreenCanvas: HTMLCanvasElement | null = null;

      if (hasCameraAccess && videoRef.current) {
        sourceElement = videoRef.current;
      } else {
        // Build simulated snapshot using canvas
        offscreenCanvas = document.createElement("canvas");
        offscreenCanvas.width = 1080;
        offscreenCanvas.height = 1440;
        const offCtx = offscreenCanvas.getContext("2d");
        
        if (offCtx) {
          // Draw simulated background image
          const bgImg = new Image();
          bgImg.crossOrigin = "anonymous";
          bgImg.src = customBackdropUrl || SIMULATED_SCENES[selectedSceneIndex].url;
          
          await new Promise((resolve) => {
            bgImg.onload = () => {
              // Draw centered cover
              const imgRatio = bgImg.width / bgImg.height;
              const canvasRatio = 1080 / 1440;
              let sWidth = bgImg.width;
              let sHeight = bgImg.height;
              let sx = 0;
              let sy = 0;

              if (imgRatio > canvasRatio) {
                sWidth = bgImg.height * canvasRatio;
                sx = (bgImg.width - sWidth) / 2;
              } else {
                sHeight = bgImg.width / canvasRatio;
                sy = (bgImg.height - sHeight) / 2;
              }

              offCtx.drawImage(bgImg, sx, sy, sWidth, sHeight, 0, 0, 1080, 1440);
              resolve(true);
            };
            bgImg.onerror = () => {
              // Fallback block color if load fails
              offCtx.fillStyle = "#1e293b";
              offCtx.fillRect(0, 0, 1080, 1440);
              resolve(false);
            };
          });
          sourceElement = offscreenCanvas;
        }
      }

      if (!sourceElement) {
        throw new Error("No source captured");
      }

      // Capture raw base image data URL (without overlays) for UI display matching camera viewport
      let baseImageUri = "";
      if (sourceElement instanceof HTMLVideoElement) {
        const tempCanvas = document.createElement("canvas");
        tempCanvas.width = sourceElement.videoWidth || 1080;
        tempCanvas.height = sourceElement.videoHeight || 1440;
        const tempCtx = tempCanvas.getContext("2d");
        if (tempCtx) {
          tempCtx.drawImage(sourceElement, 0, 0, tempCanvas.width, tempCanvas.height);
          baseImageUri = tempCanvas.toDataURL("image/jpeg", 0.9);
        }
      } else if (sourceElement instanceof HTMLCanvasElement) {
        baseImageUri = sourceElement.toDataURL("image/jpeg", 0.9);
      }

      // Stamp overlays onto photograph
      const timestampNow = liveTime;
      const stampedImage = await stampPhoto(sourceElement, {
        latitude,
        longitude,
        heading,
        address,
        customNote,
        timestamp: timestampNow,
        timezoneOffset: customTimezoneOffset,
      });

      // Assemble photo model
      const newPhoto: TimestampPhoto = {
        id: `photo_${timestampNow}_${Math.random().toString(36).substring(2, 7)}`,
        timestamp: timestampNow,
        latitude,
        longitude,
        heading,
        address,
        customNote,
        stampedImageUri: stampedImage,
        baseImageUri,
      };

      // Save to DB
      await savePhoto(newPhoto);
      await refreshGallery();
      
      // Auto open detailed review modal
      setSelectedPhoto(newPhoto);

    } catch (err) {
      console.error("Photo stamping process failed:", err);
      alert("Failed to capture and stamp photo. Please check permissions.");
    } finally {
      setIsCapturing(false);
    }
  }

  // Trigger download/save of physical file
  async function downloadPhotoFile(photo: TimestampPhoto) {
    const dateStr = new Date(photo.timestamp).toISOString().replace(/[:.]/g, "-");
    const fileName = `timestamp_${dateStr}_${photo.latitude.toFixed(4)}_${photo.longitude.toFixed(4)}.jpg`;

    if (Capacitor.isNativePlatform()) {
      try {
        const base64Data = photo.stampedImageUri.split(",")[1];

        // 1. Write file to Cache directory
        const cacheFile = await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Cache,
        });

        // 2. Resolve or create Album Identifier for Android
        let albumIdentifier: string | undefined = undefined;
        try {
          const { albums } = await Media.getAlbums();
          const targetAlbum = albums.find(a => a.name === "Timestamp Camera");
          if (targetAlbum) {
            albumIdentifier = targetAlbum.identifier;
          } else {
            await Media.createAlbum({ name: "Timestamp Camera" });
            const updated = await Media.getAlbums();
            const createdAlbum = updated.albums.find(a => a.name === "Timestamp Camera");
            if (createdAlbum) {
              albumIdentifier = createdAlbum.identifier;
            }
          }
        } catch (albumErr) {
          console.warn("Could not find or create Timestamp Camera album, saving to default:", albumErr);
        }

        // 3. Save file directly to device's native gallery using @capacitor-community/media
        await Media.savePhoto({
          path: cacheFile.uri,
          albumIdentifier,
        });

        alert("Success! Photo saved directly to your Gallery Album 'Timestamp Camera'.");
      } catch (mediaErr: any) {
        console.warn("Failed to save to gallery using Media plugin, trying direct Filesystem write to Documents:", mediaErr);
        
        // Fallback 1: Direct write to Documents folder
        try {
          const base64Data = photo.stampedImageUri.split(",")[1];
          // Ensure storage permissions
          try {
            const perm = await Filesystem.checkPermissions();
            if (perm.publicStorage !== "granted") {
              await Filesystem.requestPermissions();
            }
          } catch (permError) {
            console.error("Storage permission check failed:", permError);
          }

          const writeResult = await Filesystem.writeFile({
            path: fileName,
            data: base64Data,
            directory: Directory.Documents,
          });

          alert(`Photo saved to Documents successfully!\nFilename: ${fileName}`);
        } catch (fileErr: any) {
          console.error("Failed to write to Documents, trying native Share dialog fallback:", fileErr);
          
          // Fallback 2: Share sheet (which has a "Save Image" native action built-in)
          try {
            const base64Data = photo.stampedImageUri.split(",")[1];
            const cacheFile = await Filesystem.writeFile({
              path: fileName,
              data: base64Data,
              directory: Directory.Cache,
            });

            await Share.share({
              title: "Save Timestamp Photo",
              text: `Camera Timestamp photo: ${photo.customNote || ""}`,
              url: cacheFile.uri,
              dialogTitle: "Save / Share Stamped Photo"
            });
          } catch (shareErr: any) {
            console.error("All save fallbacks failed:", shareErr);
            alert(`Failed to save photo: ${mediaErr?.message || mediaErr}`);
          }
        }
      }
    } else {
      // Standard web browser download fallback
      const link = document.createElement("a");
      link.href = photo.stampedImageUri;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  }

  // Delete specific photo (triggers iframe-safe confirmation modal)
  async function handleDeletePhoto(id: string) {
    setPhotoToDeleteId(id);
  }

  async function confirmDeletePhoto() {
    if (photoToDeleteId) {
      await deletePhoto(photoToDeleteId);
      if (selectedPhoto?.id === photoToDeleteId) {
        setSelectedPhoto(null);
      }
      setPhotoToDeleteId(null);
      refreshGallery();
    }
  }

  // Handle native share
  async function sharePhotoFile(photo: TimestampPhoto) {
    const dateStr = new Date(photo.timestamp).toISOString().replace(/[:.]/g, "-");
    const fileName = `timestamp_${dateStr}.jpg`;

    if (Capacitor.isNativePlatform()) {
      try {
        const base64Data = photo.stampedImageUri.split(",")[1];
        const cacheFile = await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Cache,
        });

        await Share.share({
          title: "Camera Timestamp Photo",
          text: `Stamped Check-in: ${photo.customNote || ""} at ${photo.address.displayName}`,
          url: cacheFile.uri,
          dialogTitle: "Share Timestamped Photo"
        });
      } catch (err: any) {
        console.error("Native share failed:", err);
        alert(`Could not share photo: ${err?.message || err}`);
      }
    } else {
      // Web browser sharing fallback
      try {
        const res = await fetch(photo.stampedImageUri);
        const blob = await res.blob();
        const file = new File([blob], fileName, { type: "image/jpeg" });
        
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: "Camera Timestamp Photo",
            text: `Stamped Check-in: ${photo.customNote} at ${photo.address.displayName}`
          });
        } else {
          // Fallback to copying data URI to clipboard
          await navigator.clipboard.writeText(photo.stampedImageUri);
          alert("Full image Base64 data copied to clipboard! You can paste it into any web messenger.");
        }
      } catch (err) {
        console.warn("Share failed:", err);
        await navigator.clipboard.writeText(photo.stampedImageUri);
        alert("Image data URL copied to clipboard!");
      }
    }
  }

  // Copy stamped JPEG image to clipboard as PNG for easy pasting into WhatsApp / Instagram
  async function copyImageToClipboard(imageUri: string): Promise<boolean> {
    setClipboardCopyStatus("copying");
    try {
      const response = await fetch(imageUri);
      const blob = await response.blob();
      
      // Convert to PNG on a canvas (clipboard API has best support for PNG format)
      const img = new Image();
      img.src = imageUri;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Failed to load image for clipboard conversion"));
      });
      
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context is unavailable");
      
      ctx.drawImage(img, 0, 0);
      const pngDataUrl = canvas.toDataURL("image/png");
      const pngRes = await fetch(pngDataUrl);
      const pngBlob = await pngRes.blob();
      
      await navigator.clipboard.write([
        new ClipboardItem({
          "image/png": pngBlob
        })
      ]);
      setClipboardCopyStatus("success");
      setTimeout(() => setClipboardCopyStatus("idle"), 3000);
      return true;
    } catch (err) {
      console.error("Image clipboard copy failed:", err);
      // Fallback to text copy
      try {
        await navigator.clipboard.writeText(imageUri);
        setClipboardCopyStatus("success");
        setTimeout(() => setClipboardCopyStatus("idle"), 3000);
        return true;
      } catch (innerErr) {
        setClipboardCopyStatus("error");
        setTimeout(() => setClipboardCopyStatus("idle"), 3000);
        return false;
      }
    }
  }

  // Helper to parse coordinates from text or Google Maps URLs
  function parseLocationInput(inputStr: string): { lat: number; lng: number } | null {
    const s = inputStr.trim();
    if (!s) return null;

    // 1. Google Maps @lat,lng format
    const googleMapsRegex = /@(-?\d+\.\d+),(-?\d+\.\d+)/;
    const matchGeo = s.match(googleMapsRegex);
    if (matchGeo) {
      const lat = parseFloat(matchGeo[1]);
      const lng = parseFloat(matchGeo[2]);
      if (!isNaN(lat) && !isNaN(lng)) {
        return { lat, lng };
      }
    }

    // 2. Query parameters q=lat,lng or ll=lat,lng or query=lat,lng
    const qRegex = /[?&](?:q|ll|query)=(-?\d+\.\d+),(-?\d+\.\d+)/;
    const matchQ = s.match(qRegex);
    if (matchQ) {
      const lat = parseFloat(matchQ[1]);
      const lng = parseFloat(matchQ[2]);
      if (!isNaN(lat) && !isNaN(lng)) {
        return { lat, lng };
      }
    }

    // 3. Simple comma or space separated coords (e.g. "-5.462742, 122.610534")
    const simpleCoordsRegex = /^\s*(-?\d+\.\d+)\s*[\s,]\s*(-?\d+\.\d+)\s*$/;
    const matchSimple = s.match(simpleCoordsRegex);
    if (matchSimple) {
      const lat = parseFloat(matchSimple[1]);
      const lng = parseFloat(matchSimple[2]);
      if (!isNaN(lat) && !isNaN(lng)) {
        return { lat, lng };
      }
    }

    return null;
  }

  // OpenStreetMap Nominatim Live geocoding place search
  async function handleSearchLocation(query: string) {
    const q = query.trim();
    if (!q) {
      alert("Please enter a location or address to search.");
      return;
    }

    // If query looks like coordinates or google maps URL, parse it instead of searching
    const parsed = parseLocationInput(q);
    if (parsed) {
      setLatitude(parsed.lat);
      setLongitude(parsed.lng);
      setIsManualLocation(true);
      alert(`Custom coordinates applied successfully!\nLatitude: ${parsed.lat}\nLongitude: ${parsed.lng}`);
      return;
    }

    setSearchLoading(true);
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=1&addressdetails=1`, {
        headers: {
          "Accept-Language": "id,en"
        }
      });
      const data = await res.json();
      if (data && data.length > 0) {
        const first = data[0];
        const latVal = parseFloat(first.lat);
        const lngVal = parseFloat(first.lon);
        
        setLatitude(latVal);
        setLongitude(lngVal);
        setIsManualLocation(true);

        // Populate display address directly with returned address components
        const addr = first.address || {};
        setAddress({
          displayName: first.display_name,
          road: addr.road || addr.pedestrian || addr.suburb || "",
          suburb: addr.suburb || addr.neighbourhood || addr.village || "",
          city: addr.city || addr.town || addr.municipality || addr.county || "",
          state: addr.state || "",
          country: addr.country || ""
        });
        
        // Update input field to show formatted display name or coordinates
        setManualLocationInput(first.display_name);
        alert(`Location found!\nApplied: ${first.display_name}`);
      } else {
        alert("Could not find any location matching that name. Try a more specific place, city, or coordinates.");
      }
    } catch (err) {
      console.error("Geocoding search failed:", err);
      alert("Geocoding search failed. Please check your network connection.");
    } finally {
      setSearchLoading(false);
    }
  }

  // Manual Coordinates Override Submit
  function applyManualCoords() {
    const input = manualLocationInput.trim();
    if (!input) {
      alert("Please enter coordinates or a Google Maps link.");
      return;
    }

    const parsed = parseLocationInput(input);
    if (parsed) {
      setLatitude(parsed.lat);
      setLongitude(parsed.lng);
      setIsManualLocation(true);
      alert(`Applied custom coordinates:\nLatitude: ${parsed.lat}\nLongitude: ${parsed.lng}`);
    } else {
      // If it doesn't parse directly, let's treat it as a location query and search it
      handleSearchLocation(input);
    }
  }

  return (
    <div id="camera_app_root" className="flex flex-col h-screen w-full items-center justify-center bg-zinc-950 text-slate-100 font-sans antialiased overflow-hidden select-none">
      
      {/* 1. Shell Simulation Layout (Phone container frame on large screens, raw full screen on real mobile) */}
      <div className={`relative flex flex-col bg-zinc-900 border-zinc-800 border-0 ${isFullscreen ? "w-full h-full" : "md:w-[415px] md:h-[860px] md:rounded-[48px] md:border-[12px] md:shadow-2xl overflow-hidden md:my-4"} w-full h-full flex-grow-0 shrink-0 transition-all duration-300`}>
        
        {/* Device simulated notch and speaker (Only shown in mock mode on Desktop) */}
        {!isFullscreen && (
          <div className="hidden md:flex absolute top-0 left-1/2 -translate-x-1/2 h-[34px] w-[148px] bg-zinc-950 rounded-b-2xl z-50 justify-center items-center">
            <div className="w-12 h-1 bg-zinc-800 rounded-full mb-1"></div>
            <div className="w-2.5 h-2.5 bg-zinc-900 rounded-full border border-zinc-800 absolute right-6 top-3"></div>
          </div>
        )}

        {/* Dynamic header / Simulated Mobile Status Bar */}
        <div className="flex justify-between items-center px-6 pt-3.5 pb-2 text-[11px] font-medium tracking-tight bg-zinc-950 text-zinc-400 select-none z-40 border-b border-zinc-900">
          <div className="flex items-center gap-1.5 font-mono">
            <Clock className="w-3.5 h-3.5 text-zinc-400" />
            <span className="text-zinc-200">{new Date(liveTime + (customTimezoneOffset * 60000)).toLocaleTimeString([], { timeZone: "UTC", hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          </div>
          <div className="px-2.5 py-0.5 rounded bg-white text-black font-bold text-[9px] uppercase tracking-tighter">
            {activeTab === "gallery" && "GALLERY"}
            {activeTab === "settings" && "CONTROLS"}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono font-medium text-zinc-500 uppercase tracking-wider">● ONLINE</span>
            <button 
              onClick={() => setIsFullscreen(!isFullscreen)} 
              className="text-[9px] text-zinc-400 hover:text-white px-2 py-0.5 rounded border border-zinc-800 bg-zinc-950 hover:bg-zinc-900 font-mono transition-colors tracking-wider"
            >
              {isFullscreen ? "MOCKUP" : "FULLSCREEN"}
            </button>
          </div>
        </div>

        {/* Main interactive application screens */}
        <div className="flex-1 overflow-hidden relative flex flex-col bg-zinc-950">
          
          {/* CAMERA TAB */}
          {activeTab === "camera" && (
            <div className="flex-1 flex flex-col relative h-full overflow-hidden">
              
              {/* SHUTTER SPEED FLASH OVERLAY */}
              <AnimatePresence>
                {shutterFlash && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="absolute inset-0 bg-white z-50 pointer-events-none"
                  />
                )}
              </AnimatePresence>

              {/* LIVE VIEWFINDER SCREEN */}
              <div className="flex-1 relative bg-black flex items-center justify-center overflow-hidden">
                {/* Render the video tag if access is not explicitly denied */}
                {hasCameraAccess !== false && (
                  <video 
                    ref={videoRef}
                    autoPlay 
                    playsInline 
                    muted
                    className={`w-full h-full object-cover transition-opacity duration-300 ${hasCameraAccess === null ? "opacity-0 absolute pointer-events-none" : "opacity-100"}`}
                  />
                )}

                {/* Render the placeholder/backdrop when access is denied or still checking */}
                {(hasCameraAccess === false || hasCameraAccess === null) && (
                  <div className="absolute inset-0 w-full h-full bg-cover bg-center transition-all duration-500 overflow-hidden"
                    style={{ backgroundImage: `url(${customBackdropUrl || SIMULATED_SCENES[selectedSceneIndex].url})` }}
                  >
                    <div className="absolute inset-0 bg-black/40 backdrop-blur-sm flex flex-col items-center justify-center gap-3">
                      {hasCameraAccess === null ? (
                        <>
                          <div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin"></div>
                          <span className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider">Starting Camera Stream...</span>
                        </>
                      ) : (
                        <>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* 2. Mini Map Overlay (Bottom-Right) - Live Leaflet Map centering precisely at coordinates */}
                <div className="absolute bottom-4 right-4 z-20 overflow-hidden w-[110px] h-[110px] border border-white/20 rounded shadow-lg bg-zinc-900">
                  <MiniMap latitude={latitude} longitude={longitude} />
                </div>

                {/* 3. Text Overlay Stack (Bottom-Left) */}
                <div className="absolute bottom-4 left-4 z-20 text-left max-w-[60%] font-sans select-none pointer-events-none drop-shadow-xl">
                  {/* Subtle black backing to ensure total legibility on pure white photos */}
                  <div className="space-y-0.5 text-white font-medium text-[9px] leading-snug drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]">
                    
                    {/* Date details */}
                    <div className="flex items-center gap-1">
                      <span>
                        {new Date(liveTime + (customTimezoneOffset * 60000)).toLocaleDateString("id-ID", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                      </span>
                      <span>
                        {new Date(liveTime + (customTimezoneOffset * 60000)).toLocaleTimeString("id-ID", { timeZone: "UTC", hour12: false })}
                      </span>
                      <span className="text-zinc-300 font-bold text-[8px] tracking-wider">
                        {(() => {
                           const sign = customTimezoneOffset >= 0 ? "+" : "-";
                           const hours = Math.floor(Math.abs(customTimezoneOffset) / 60);
                           const mins = Math.abs(customTimezoneOffset) % 60;
                           return `GMT${sign}${hours.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}`;
                        })()}
                      </span>
                    </div>

                    {/* Coords */}
                    <div className="text-zinc-300 font-mono tracking-wide flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      
                      {/* Geocoded Address elements */}
                    {addressLoading ? (
                      <div className="text-zinc-400 text-[8px] tracking-widest animate-pulse uppercase">Locating...</div>
                    ) : (
                      <div className="text-zinc-200 flex flex-col gap-0.5">
                        <div className="font-bold text-white text-[10px] uppercase">             
                          {address.displayName ? address.displayName.split(',')[0] : (address.road || "Custom Location")}
                        </div>
                        <div className="text-[8px] text-zinc-300 leading-normal normal-case">
                          {address.displayName || formatAddressLines(address).join(', ')}
                        </div>
                      </div>
                    )}
                      <span className="font-bold">{latitude.toFixed(6)}</span>
                      <span className="font-bold">{longitude.toFixed(6)}</span>
                    </div>

                    {/* No custom user attendance tag (Compass/Tag features removed) */}

                  </div>
                </div>

                {/* Camera preview quick-capture loader */}
                {isCapturing && (
                  <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex flex-col justify-center items-center z-40">
                    <div className="relative w-16 h-16 flex items-center justify-center">
                      <div className="absolute inset-0 border-4 border-white/10 rounded-full"></div>
                      <div className="absolute inset-0 border-4 border-white border-t-transparent rounded-full animate-spin"></div>
                      <Camera className="w-6 h-6 text-white animate-pulse" />
                    </div>
                    <p className="mt-4 text-white text-xs font-semibold uppercase tracking-widest animate-pulse">
                      Processing Capture...
                    </p>
                  </div>
                )}

              </div>

              {/* SHUTTER BAR / TRIGGER AREA */}
              <div className="bg-zinc-950 p-6 flex flex-col gap-4 border-t border-zinc-900">
                


                {/* Shutter primary controls layout */}
                <div className="flex justify-between items-center px-4">
                  
                  {/* Gallery Shortcut Button */}
                  <button 
                    onClick={() => setActiveTab("gallery")}
                    className="relative w-12 h-12 rounded-xl border border-zinc-800 bg-zinc-900 flex items-center justify-center hover:bg-zinc-800 hover:border-zinc-700 transition-all active:scale-95 text-zinc-400 hover:text-white"
                  >
                    {savedPhotos.length > 0 ? (
                      <div className="w-10 h-10 rounded-lg overflow-hidden border border-zinc-700 bg-zinc-950 relative">
                        <img 
                          src={savedPhotos[0].stampedImageUri} 
                          alt="latest captured" 
                          className="w-full h-full object-cover" 
                        />
                        <span className="absolute -top-1 -right-1 bg-white text-black font-extrabold text-[8px] w-4 h-4 rounded-full flex items-center justify-center shadow-md border border-zinc-900">
                          {savedPhotos.length}
                        </span>
                      </div>
                    ) : (
                      <ImageIcon className="w-5 h-5" />
                    )}
                  </button>

                  {/* Large Capture Trigger */}
                  <button 
                    onClick={handleCapture}
                    disabled={isCapturing}
                    className="relative group w-20 h-20 rounded-full border-4 border-white flex items-center justify-center cursor-pointer transition-all active:scale-90"
                  >
                    <div className="absolute -inset-2 rounded-full bg-white/10 scale-100 group-active:scale-110 transition-transform"></div>
                    <div className="w-16 h-16 rounded-full bg-white group-active:bg-zinc-300 transition-colors flex items-center justify-center">
                      <Camera className="w-6 h-6 text-black stroke-[2.5]" />
                    </div>
                  </button>

                  {/* Switch Front/Back Camera */}
                  <button 
                    onClick={() => {
                      setFacingMode(facingMode === "environment" ? "user" : "environment");
                    }}
                    className="w-12 h-12 rounded-xl border border-zinc-800 bg-zinc-900 flex items-center justify-center hover:bg-zinc-800 hover:border-zinc-700 transition-all active:scale-95 text-zinc-400 hover:text-white"
                    title="Toggle front/rear camera"
                  >
                    <RotateCw className="w-5 h-5" />
                  </button>

                </div>

              </div>

            </div>
          )}

          {/* GALLERY TAB */}
          {activeTab === "gallery" && (
            <div className="flex-1 flex flex-col bg-zinc-950 overflow-hidden">
              <div className="p-4 border-b border-zinc-900 flex justify-between items-center bg-zinc-950">
                <div className="flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-white" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">Saved Gallery Store</h3>
                </div>
              </div>

              {/* Photos Grid */}
              <div className="flex-1 overflow-y-auto p-4">
                {savedPhotos.length === 0 ? (
                  <div className="h-full flex flex-col justify-center items-center text-center p-6 text-zinc-500">
                    <ImageIcon className="w-12 h-12 text-zinc-800 stroke-1 mb-3" />
                    <p className="text-sm font-semibold text-zinc-400">Your gallery is empty</p>
                    <p className="text-xs text-zinc-600 max-w-[200px] mt-1 leading-normal">
                      Take stamped photos with the camera to populate this space.
                    </p>
                    <button 
                      onClick={() => setActiveTab("camera")}
                      className="mt-4 px-5 py-2 bg-white text-black text-[10px] font-bold rounded uppercase tracking-widest hover:bg-zinc-200 transition-all shadow-md"
                    >
                      Open Camera
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 pb-8">
                    {savedPhotos.map((photo) => (
                      <motion.div 
                        key={photo.id}
                        layoutId={`card_${photo.id}`}
                        onClick={() => setSelectedPhoto(photo)}
                        className="group relative aspect-[3/4] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 cursor-pointer hover:border-zinc-700 hover:shadow-lg transition-all"
                      >
                        <img 
                          src={photo.stampedImageUri} 
                          alt="Stamped result" 
                          className="w-full h-full object-cover transition-transform group-hover:scale-105 duration-300"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent p-3 flex flex-col justify-end text-left">
                          <p className="text-white text-[10px] font-bold tracking-wide">
                            <span>Check-in Entry</span>
                          </p>
                          <p className="text-[8px] text-zinc-400 mt-0.5">
                            {new Date(photo.timestamp).toLocaleDateString()}
                          </p>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SETTINGS / CONTROLS TAB */}
          {activeTab === "settings" && (
            <div className="flex-1 overflow-y-auto bg-zinc-950 text-left p-5 space-y-6">
              
              {/* Scene simulation options */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-white" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">Simulation Viewport Background</h3>
                </div>
                <p className="text-[10px] text-zinc-500 leading-normal">
                  If the browser blocks camera access, the app loads realistic backgrounds. Select a preset below to see the address and coordinates geocode live:
                </p>
                <div className="grid grid-cols-1 gap-2">
                  {SIMULATED_SCENES.map((scene, idx) => (
                    <button 
                      key={idx}
                      onClick={() => handleSceneChange(idx)}
                      className={`p-3 rounded-2xl border text-left flex justify-between items-center transition-all ${selectedSceneIndex === idx && !customBackdropUrl ? "bg-zinc-900 border-zinc-400 text-white" : "bg-zinc-900 border-zinc-850 text-zinc-400 hover:border-zinc-700"}`}
                    >
                      <div className="space-y-1">
                        <div className="text-xs font-bold flex items-center gap-1.5">
                          <span>{scene.name}</span>
                          {selectedSceneIndex === idx && !customBackdropUrl && <Check className="w-3.5 h-3.5 text-white" />}
                        </div>
                        <div className="text-[9px] font-mono text-zinc-500 truncate max-w-[280px]">
                          Lat: {scene.lat.toFixed(5)} | Lng: {scene.lng.toFixed(5)}
                        </div>
                      </div>
                      <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-zinc-800">
                        <img src={scene.url} alt="Scene preview" className="w-full h-full object-cover" />
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Coordinates Editor */}
              <div className="space-y-3 border-t border-zinc-900 pt-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MapIcon className="w-4 h-4 text-white" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">Custom Location / Coordinates</h3>
                  </div>
                  {isManualLocation && (
                    <span className="px-2 py-0.5 rounded-full text-[8px] font-bold bg-white text-black uppercase tracking-wider animate-pulse">OVERRIDDEN</span>
                  )}
                </div>
                <p className="text-[10px] text-zinc-500 leading-normal">
                  Type any place name or address to search, paste raw coordinates (e.g. <span className="font-mono text-zinc-400">-5.46274, 122.61053</span>), or paste a full Google Maps URL.
                </p>
                <div className="space-y-2">
                  <div className="relative">
                    <input 
                      type="text" 
                      value={manualLocationInput}
                      onChange={(e) => setManualLocationInput(e.target.value)}
                      placeholder="e.g. Jakarta, or -5.46274, 122.61053"
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-3 pr-10 py-2.5 text-xs font-mono outline-none focus:border-zinc-400 text-white placeholder-zinc-600"
                    />
                    {manualLocationInput && (
                      <button 
                        onClick={() => setManualLocationInput("")}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  
                  <div className="flex gap-2">
                    <button 
                      onClick={() => handleSearchLocation(manualLocationInput)}
                      disabled={searchLoading || !manualLocationInput.trim()}
                      className="flex-1 py-2 bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 hover:border-zinc-750 disabled:opacity-50 text-xs font-bold text-slate-200 rounded-xl flex items-center justify-center gap-1.5 transition-all uppercase tracking-wider"
                    >
                      {searchLoading ? (
                        <>
                          <div className="w-3.5 h-3.5 border-2 border-slate-300 border-t-transparent rounded-full animate-spin"></div>
                          <span>Searching...</span>
                        </>
                      ) : (
                        <>
                          <Search className="w-3.5 h-3.5 text-zinc-400" />
                          <span>Search Place</span>
                        </>
                      )}
                    </button>
                    <button 
                      onClick={applyManualCoords}
                      disabled={!manualLocationInput.trim()}
                      className="flex-1 py-2 bg-white hover:bg-zinc-200 disabled:opacity-50 text-xs font-bold text-black rounded-xl flex items-center justify-center gap-1.5 transition-all uppercase tracking-wider"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Apply Coords</span>
                    </button>
                  </div>
                </div>

                <div className="text-[10px] space-y-1.5 font-mono text-zinc-500 bg-zinc-950/50 p-2.5 rounded-xl border border-zinc-900/50 mt-1">
                  <div className="flex justify-between items-center text-zinc-400 border-b border-zinc-900 pb-1 text-[8px] uppercase tracking-wider">
                    <span>Saved Location Data (Backend)</span>
                    <span className="text-emerald-500 font-bold uppercase">{isManualLocation ? "Custom" : "Live GPS"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>LATITUDE:</span>
                    <span className="text-zinc-300 font-bold">{latitude.toFixed(6)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>LONGITUDE:</span>
                    <span className="text-zinc-300 font-bold">{longitude.toFixed(6)}</span>
                  </div>
                </div>

                {isManualLocation && (
                  <button 
                    onClick={() => {
                      setIsManualLocation(false);
                      // Set back to default
                      setLatitude(DEFAULT_LAT);
                      setLongitude(DEFAULT_LNG);
                      setManualLocationInput("");
                    }}
                    className="w-full py-2 border border-dashed border-red-950 hover:bg-red-950/20 text-red-400 hover:text-red-300 text-[9px] font-bold text-center transition-all uppercase tracking-wider rounded-xl"
                  >
                    Reset to Live GPS Tracker
                  </button>
                )}
              </div>

              {/* Custom Date & Time Overrides */}
              <div className="space-y-3 border-t border-zinc-900 pt-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-white" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">Custom Date, Time & Timezone</h3>
                  </div>
                  {isCustomDateTime && (
                    <span className="px-2 py-0.5 rounded-full text-[8px] font-bold bg-white text-black uppercase tracking-wider animate-pulse">CUSTOM TIME</span>
                  )}
                </div>
                <p className="text-[10px] text-zinc-500 leading-normal">
                  Override the real system time to stamp a custom date, time, and timezone offset on your photos.
                </p>

                <div className="flex items-center justify-between p-3.5 bg-zinc-900 border border-zinc-850 rounded-2xl">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-white">Enable Custom Timestamp</div>
                    <div className="text-[9px] text-zinc-500">Override the real live system clock</div>
                  </div>
                  <button 
                    onClick={() => {
                      const nextState = !isCustomDateTime;
                      setIsCustomDateTime(nextState);
                      if (nextState) {
                        // Initialize with current local time shifted to current timezone offset
                        const { dateStr, timeStr } = getLocalDateTimeStrings(Date.now(), customTimezoneOffset);
                        setCustomDateInput(dateStr);
                        setCustomTimeInput(timeStr);
                        const epoch = parseCustomDateTimeToEpoch(dateStr, timeStr, customTimezoneOffset);
                        setCustomTimeDifference(epoch - Date.now());
                        setLiveTime(epoch);
                      } else {
                        setCustomTimeDifference(0);
                        setLiveTime(Date.now());
                      }
                    }}
                    className={`relative w-10 h-6 rounded-full transition-colors duration-200 outline-none ${isCustomDateTime ? "bg-white" : "bg-zinc-800"}`}
                  >
                    <span className={`absolute top-1 left-1 w-4 h-4 rounded-full transition-transform duration-200 ${isCustomDateTime ? "translate-x-4 bg-black" : "bg-zinc-500"}`} />
                  </button>
                </div>

                {isCustomDateTime && (
                  <div className="space-y-3 p-3.5 bg-zinc-900 border border-zinc-800 rounded-2xl animate-fadeIn">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">Custom Date</label>
                        <input 
                          type="date" 
                          value={customDateInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCustomDateInput(val);
                            const epoch = parseCustomDateTimeToEpoch(val, customTimeInput, customTimezoneOffset);
                            setCustomTimeDifference(epoch - Date.now());
                            setLiveTime(epoch);
                          }}
                          className="w-full bg-zinc-950 border border-zinc-850 rounded-xl px-2.5 py-2 text-xs font-mono text-white outline-none focus:border-zinc-500"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">Custom Time</label>
                        <input 
                          type="time" 
                          step="1"
                          value={customTimeInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCustomTimeInput(val);
                            const epoch = parseCustomDateTimeToEpoch(customDateInput, val, customTimezoneOffset);
                            setCustomTimeDifference(epoch - Date.now());
                            setLiveTime(epoch);
                          }}
                          className="w-full bg-zinc-950 border border-zinc-850 rounded-xl px-2.5 py-2 text-xs font-mono text-white outline-none focus:border-zinc-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">Timezone (GMT Offset)</label>
                      <select 
                        value={customTimezoneOffset}
                        onChange={(e) => {
                          const offset = Number(e.target.value);
                          setCustomTimezoneOffset(offset);
                          const epoch = parseCustomDateTimeToEpoch(customDateInput, customTimeInput, offset);
                          setCustomTimeDifference(epoch - Date.now());
                          setLiveTime(epoch);
                        }}
                        className="w-full bg-zinc-950 border border-zinc-850 rounded-xl px-2.5 py-2 text-xs font-sans text-white outline-none focus:border-zinc-500"
                      >
                        {POPULAR_TIMEZONES.map((tz) => (
                          <option key={tz.offset} value={tz.offset}>{tz.name}</option>
                        ))}
                        {!POPULAR_TIMEZONES.some(t => t.offset === customTimezoneOffset) && (
                          <option value={customTimezoneOffset}>
                            Custom Offset ({customTimezoneOffset >= 0 ? "+" : ""}{Math.floor(customTimezoneOffset/60)}h {Math.abs(customTimezoneOffset)%60}m)
                          </option>
                        )}
                      </select>
                    </div>
                    
                    <div className="flex justify-between items-center text-[9px] text-zinc-500 pt-1 font-mono">
                      <span>Simulated Offset: {customTimezoneOffset >= 0 ? "+" : ""}{customTimezoneOffset} minutes</span>
                      <button 
                        onClick={() => {
                          const sysOffset = -new Date().getTimezoneOffset();
                          setCustomTimezoneOffset(sysOffset);
                          const { dateStr, timeStr } = getLocalDateTimeStrings(Date.now(), sysOffset);
                          setCustomDateInput(dateStr);
                          setCustomTimeInput(timeStr);
                          const epoch = parseCustomDateTimeToEpoch(dateStr, timeStr, sysOffset);
                          setCustomTimeDifference(epoch - Date.now());
                          setLiveTime(epoch);
                        }}
                        className="text-white hover:underline uppercase text-[8px] tracking-wider font-bold"
                      >
                        Reset to System Time
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}



        </div>

        {/* PERSISTENT TAB BAR / CONTROLS (Aligned to typical Mobile tab layouts) */}
        <div className="bg-zinc-950 border-t border-zinc-900 px-3 py-2.5 flex justify-around items-center select-none z-30">
          <button 
            onClick={() => setActiveTab("camera")}
            className={`flex flex-col items-center gap-1 py-1.5 px-3.5 rounded-xl transition-all ${activeTab === "camera" ? "text-white bg-zinc-900 border border-zinc-800 scale-105" : "text-zinc-500 hover:text-zinc-350"}`}
          >
            <Camera className="w-4 h-4" />
            <span className="text-[8px] font-bold uppercase tracking-wider">Camera</span>
          </button>
          
          <button 
            onClick={() => setActiveTab("gallery")}
            className={`flex flex-col items-center gap-1 py-1.5 px-3.5 rounded-xl transition-all relative ${activeTab === "gallery" ? "text-white bg-zinc-900 border border-zinc-800 scale-105" : "text-zinc-500 hover:text-zinc-350"}`}
          >
            <ImageIcon className="w-4 h-4" />
            <span className="text-[8px] font-bold uppercase tracking-wider">Gallery</span>
            {savedPhotos.length > 0 && (
              <span className="absolute top-1 right-2 bg-white text-zinc-950 font-extrabold text-[8px] w-3.5 h-3.5 rounded-full flex items-center justify-center border border-zinc-950">
                {savedPhotos.length}
              </span>
            )}
          </button>

          <button 
            onClick={() => setActiveTab("settings")}
            className={`flex flex-col items-center gap-1 py-1.5 px-3.5 rounded-xl transition-all ${activeTab === "settings" ? "text-white bg-zinc-900 border border-zinc-800 scale-105" : "text-zinc-500 hover:text-zinc-350"}`}
          >
            <Settings className="w-4 h-4" />
            <span className="text-[8px] font-bold uppercase tracking-wider">Controls</span>
          </button>
        </div>

      </div>

      {/* DETAILED PHOTO MODAL REVIEW (Fills full mobile simulator display) */}
      <AnimatePresence>
        {selectedPhoto && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/95 flex flex-col justify-between z-50 p-4 select-none"
          >
            
            {/* Modal Header */}
            <div className="flex justify-between items-center bg-transparent pt-3">
              <button 
                onClick={() => setSelectedPhoto(null)}
                className="p-2.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white transition-colors flex items-center gap-1.5 text-xs font-bold uppercase"
              >
                <ChevronLeft className="w-4 h-4" />
                Back
              </button>
              
              <div className="text-center">
                <h4 className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Stamped Output</h4>
                <p className="text-[9px] font-mono text-zinc-400 mt-0.5">
                  {new Date(selectedPhoto.timestamp).toLocaleTimeString()}
                </p>
              </div>

              <button 
                onClick={() => handleDeletePhoto(selectedPhoto.id)}
                className="p-2.5 rounded-full bg-red-950/40 border border-red-900/30 text-red-400 hover:text-red-300 transition-colors"
                title="Delete from Gallery"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Main Img Display - Same size and same content layout as in camera viewfinder */}
            <div className="flex-1 relative bg-black flex items-center justify-center overflow-hidden w-full my-3 rounded-2xl border border-zinc-800">
              {/* Background: Captured raw base image (or stamped image as fallback) */}
              <img 
                src={selectedPhoto.baseImageUri || selectedPhoto.stampedImageUri} 
                alt="Full Stamped Capture" 
                className="w-full h-full object-cover"
              />

              {/* Mini Map Overlay (Bottom-Right) - Live Leaflet Map centering precisely at coordinates */}
              <div className="absolute bottom-4 right-4 z-20 overflow-hidden w-[110px] h-[110px] border border-white/20 rounded shadow-lg bg-zinc-900">
                <MiniMap latitude={selectedPhoto.latitude} longitude={selectedPhoto.longitude} />
              </div>

              {/* Text Overlay Stack (Bottom-Left) */}
              <div className="absolute bottom-4 left-4 z-20 text-left max-w-[60%] font-sans select-none pointer-events-none drop-shadow-xl">
                {/* Subtle black backing to ensure total legibility on pure white photos */}
                <div className="space-y-0.5 text-white font-medium text-[9px] leading-snug drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]">
                  
                  {/* Date details */}
                  <div className="flex items-center gap-1">
                    <span>
                      {new Date(selectedPhoto.timestamp + (customTimezoneOffset * 60000)).toLocaleDateString("id-ID", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                    </span>
                    <span>
                      {new Date(selectedPhoto.timestamp + (customTimezoneOffset * 60000)).toLocaleTimeString("id-ID", { timeZone: "UTC", hour12: false })}
                    </span>
                    <span className="text-zinc-300 font-bold text-[8px] tracking-wider">
                      {(() => {
                         const sign = customTimezoneOffset >= 0 ? "+" : "-";
                         const hours = Math.floor(Math.abs(customTimezoneOffset) / 60);
                         const mins = Math.abs(customTimezoneOffset) % 60;
                         return `GMT${sign}${hours.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}`;
                      })()}
                    </span>
                  </div>

                  {/* Coords */}
                  <div className="text-zinc-300 font-mono tracking-wide flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    {/* Geocoded Address elements */}
                    <div className="text-zinc-200 flex flex-col gap-0.5">
                      <div className="font-bold text-white text-[10px] uppercase">             
                        {selectedPhoto.address.displayName ? selectedPhoto.address.displayName.split(',')[0] : (selectedPhoto.address.road || "Custom Location")}
                      </div>
                      <div className="text-[8px] text-zinc-300 leading-normal normal-case">
                        {selectedPhoto.address.displayName || formatAddressLines(selectedPhoto.address).join(', ')}
                      </div>
                    </div>
                    <span className="font-bold">{selectedPhoto.latitude.toFixed(6)}</span>
                    <span className="font-bold">{selectedPhoto.longitude.toFixed(6)}</span>
                  </div>

                </div>
              </div>
            </div>

            {/* Modal Actions Footer */}
            <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-3xl space-y-4 mb-4">
              <div className="text-left space-y-1">
                <p className="text-[10px] text-zinc-400 leading-relaxed font-mono">
                  Coordinates: {selectedPhoto.address.displayName ? selectedPhoto.address.displayName.split(',')[0] : (selectedPhoto.address.road || "Custom Location")}
                </p>
                <p className="text-[10px] text-zinc-500 leading-normal truncate">
                  {selectedPhoto.address.displayName}
                </p>
              </div>

              <div className="flex gap-3">
                {/* Download Button */}
                <button 
                  onClick={() => downloadPhotoFile(selectedPhoto)}
                  className="flex-1 py-3 bg-white hover:bg-zinc-200 text-black text-xs font-bold uppercase tracking-widest rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg"
                >
                  <Download className="w-4 h-4" />
                  Save to Gallery
                </button>

                {/* Share Button */}
                <button 
                  onClick={() => setSharingPhoto(selectedPhoto)}
                  className="py-3 px-5 bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 active:scale-95 text-zinc-300 hover:text-white rounded-xl flex items-center justify-center gap-1.5 transition-all"
                  title="Share Photo"
                >
                  <Share2 className="w-4 h-4" />
                  Share
                </button>
              </div>
            </div>

          </motion.div>
        )}
      </AnimatePresence>

      {/* CUSTOM SAFE DELETE CONFIRMATION DIALOG */}
      <AnimatePresence>
        {photoToDeleteId && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-zinc-950 border border-zinc-800 p-6 rounded-3xl max-w-sm w-full text-center space-y-5 shadow-2xl"
            >
              <div className="w-12 h-12 rounded-full bg-red-950/40 border border-red-900/30 flex items-center justify-center mx-auto text-red-400">
                <Trash2 className="w-5 h-5 animate-pulse" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">Delete Photo?</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Are you sure you want to permanently delete this photo from your gallery? This cannot be undone.
                </p>
              </div>
              <div className="flex gap-3">
                <button 
                  onClick={() => setPhotoToDeleteId(null)}
                  className="flex-1 py-2.5 bg-zinc-900 border border-zinc-800 text-xs font-bold uppercase text-zinc-300 rounded-xl hover:bg-zinc-850 hover:text-white transition-all"
                >
                  Cancel
                </button>
                <button 
                  onClick={confirmDeletePhoto}
                  className="flex-1 py-2.5 bg-red-600 text-xs font-bold uppercase text-white rounded-xl hover:bg-red-500 transition-all shadow-lg shadow-red-900/20"
                >
                  Delete
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CUSTOM DIRECT SHARE FOR WHATSAPP & INSTAGRAM */}
      <AnimatePresence>
        {sharingPhoto && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/90 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-zinc-950 border border-zinc-800 p-6 rounded-3xl max-w-sm w-full space-y-5 shadow-2xl"
            >
              <div className="text-center space-y-1">
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">Direct Share</h3>
                <p className="text-xs text-zinc-400">Choose your preferred sharing channel</p>
              </div>

              <div className="space-y-4">
                {/* WhatsApp Section */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#25D366] uppercase tracking-wider">
                    <span className="w-2 h-2 rounded-full bg-[#25D366]"></span>
                    WhatsApp Share
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    <button 
                      onClick={() => {
                        const text = `Check-in Stamp Captured! 📸\n📅 Date: ${new Date(sharingPhoto.timestamp + (customTimezoneOffset * 60000)).toLocaleDateString("id-ID", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" })}\n⏰ Time: ${new Date(sharingPhoto.timestamp + (customTimezoneOffset * 60000)).toLocaleTimeString("id-ID", { timeZone: "UTC", hour12: false })}\n📍 Location: ${sharingPhoto.latitude.toFixed(6)}, ${sharingPhoto.longitude.toFixed(6)}\n🏠 Address: ${sharingPhoto.address.displayName || "Custom Location"}\n📝 Note: ${sharingPhoto.customNote || "None"}`;
                        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, "_blank");
                      }}
                      className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-[#25D366]/10 border border-[#25D366]/20 hover:bg-[#25D366]/20 text-[#25D366] text-xs font-bold rounded-xl transition-all"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      Send Details to WhatsApp
                    </button>
                    <button 
                      onClick={() => copyImageToClipboard(sharingPhoto.stampedImageUri)}
                      className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-zinc-900 border border-zinc-800 hover:bg-zinc-850 text-zinc-300 text-xs font-bold rounded-xl transition-all"
                    >
                      {clipboardCopyStatus === "copying" ? (
                        <span className="animate-pulse">Copying Image...</span>
                      ) : clipboardCopyStatus === "success" ? (
                        <span className="text-[#25D366] flex items-center gap-1">✓ Stamped Image Copied!</span>
                      ) : (
                        <>
                          <ImageIcon className="w-3.5 h-3.5" />
                          Copy Image to Clipboard
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Instagram Section */}
                <div className="space-y-2 pt-2 border-t border-zinc-900">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#E1306C] uppercase tracking-wider">
                    <span className="w-2 h-2 rounded-full bg-[#E1306C]"></span>
                    Instagram Stories / Feed
                  </div>
                  <button 
                    onClick={async () => {
                      const copied = await copyImageToClipboard(sharingPhoto.stampedImageUri);
                      if (copied) {
                        alert("Stamped photo copied to clipboard! Opening Instagram so you can paste it directly into your Stories/Feed.");
                        window.open("https://instagram.com", "_blank");
                      }
                    }}
                    className="w-full flex items-center justify-center gap-2 py-3 px-3 bg-gradient-to-r from-[#833AB4] via-[#F56040] to-[#FCAF45] text-white text-xs font-bold rounded-xl hover:opacity-90 transition-all shadow-md"
                  >
                    {clipboardCopyStatus === "copying" ? (
                      <span className="animate-pulse">Copying Image...</span>
                    ) : (
                      <>
                        <Camera className="w-3.5 h-3.5" />
                        Copy Image & Open Instagram
                      </>
                    )}
                  </button>
                  <p className="text-[10px] text-zinc-500 text-center leading-normal mt-1">
                    Once Instagram opens, tap to create a Story or Post, and select "Paste" to insert your stamped photo!
                  </p>
                </div>
              </div>

              <button 
                onClick={() => setSharingPhoto(null)}
                className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 text-zinc-400 hover:text-white text-xs font-bold uppercase rounded-xl transition-all"
              >
                Close
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}
