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
  FileText
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { TimestampPhoto, GeocodedAddress, LocationCoords } from "./types";
import { reverseGeocode, DEFAULT_LAT, DEFAULT_LNG, DEFAULT_ADDRESS, formatAddressLines } from "./utils/geo";
import { stampPhoto, drawCompass } from "./utils/canvasRenderer";
import { savePhoto, getAllPhotos, deletePhoto, clearAllPhotos } from "./utils/db";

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

export default function App() {
  // Navigation & UI States
  const [activeTab, setActiveTab] = useState<"camera" | "gallery" | "settings" | "docs">("camera");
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
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  
  // Manual Coordinate Overrides
  const [manualLat, setManualLat] = useState<string>(DEFAULT_LAT.toString());
  const [manualLng, setManualLng] = useState<string>(DEFAULT_LNG.toString());
  const [isManualLocation, setIsManualLocation] = useState(false);

  // App Settings / Config
  const [selectedSceneIndex, setSelectedSceneIndex] = useState(0);
  const [cameraResolution, setCameraResolution] = useState<"high" | "low">("high");

  // Gallery state
  const [savedPhotos, setSavedPhotos] = useState<TimestampPhoto[]>([]);
  const [selectedPhoto, setSelectedPhoto] = useState<TimestampPhoto | null>(null);

  // Compass state
  const [isCompassAvailable, setIsCompassAvailable] = useState(false);

  // Initialize sensors, timers, and load saved photos
  useEffect(() => {
    // 1. Clock timer
    const interval = setInterval(() => {
      setLiveTime(Date.now());
    }, 1000);

    // 2. Load Gallery from DB
    refreshGallery();

    // 3. Set up Geolocation Tracker
    let geoWatchId: number | null = null;
    if ("geolocation" in navigator) {
      geoWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (!isManualLocation) {
            setLatitude(pos.coords.latitude);
            setLongitude(pos.coords.longitude);
            setGpsAccuracy(pos.coords.accuracy);
            setManualLat(pos.coords.latitude.toFixed(6));
            setManualLng(pos.coords.longitude.toFixed(6));
          }
        },
        (err) => {
          console.warn("Geolocation watch error:", err);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    }

    // 4. Set up Real Device Compass Heading (deviceorientation)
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
      clearInterval(interval);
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
  }, [latitude, longitude]);

  // Start Camera Stream
  useEffect(() => {
    if (activeTab === "camera") {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [activeTab, facingMode, cameraResolution]);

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
    setManualLat(scene.lat.toFixed(6));
    setManualLng(scene.lng.toFixed(6));
    setCustomBackdropUrl(null); // Clear custom uploads when choosing default presets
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

      // Stamp overlays onto photograph
      const timestampNow = Date.now();
      const stampedImage = await stampPhoto(sourceElement, {
        latitude,
        longitude,
        heading,
        address,
        customNote,
        timestamp: timestampNow,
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

  // Trigger download of physical file
  function downloadPhotoFile(photo: TimestampPhoto) {
    const link = document.createElement("a");
    link.href = photo.stampedImageUri;
    
    // Format descriptive filename
    const dateStr = new Date(photo.timestamp).toISOString().replace(/[:.]/g, "-");
    link.download = `timestamp_${dateStr}_${photo.latitude.toFixed(4)}_${photo.longitude.toFixed(4)}.jpg`;
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  // Delete specific photo
  async function handleDeletePhoto(id: string) {
    if (confirm("Are you sure you want to delete this photo from your gallery?")) {
      await deletePhoto(id);
      setSelectedPhoto(null);
      refreshGallery();
    }
  }

  // Handle native share
  async function sharePhotoFile(photo: TimestampPhoto) {
    try {
      const res = await fetch(photo.stampedImageUri);
      const blob = await res.blob();
      const file = new File([blob], `timestamp_${photo.timestamp}.jpg`, { type: "image/jpeg" });
      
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
      // Fallback
      await navigator.clipboard.writeText(photo.stampedImageUri);
      alert("Image data URL copied to clipboard!");
    }
  }

  // Manual Coordinates Override Submit
  function applyManualCoords() {
    const latNum = parseFloat(manualLat);
    const lngNum = parseFloat(manualLng);
    if (!isNaN(latNum) && !isNaN(lngNum) && latNum >= -90 && latNum <= 90 && lngNum >= -180 && lngNum <= 180) {
      setLatitude(latNum);
      setLongitude(lngNum);
      setIsManualLocation(true);
    } else {
      alert("Please enter valid latitude (-90 to 90) and longitude (-180 to 180)");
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
            <span className="text-zinc-200">{new Date(liveTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          </div>
          <div className="px-2.5 py-0.5 rounded bg-white text-black font-bold text-[9px] uppercase tracking-tighter">
            {activeTab === "camera" && "4K • LIVE"}
            {activeTab === "gallery" && "GALLERY"}
            {activeTab === "settings" && "CONTROLS"}
            {activeTab === "docs" && "APK GUIDE"}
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
                {hasCameraAccess ? (
                  <video 
                    ref={videoRef}
                    autoPlay 
                    playsInline 
                    muted
                    className="w-full h-full object-cover"
                  />
                ) : (
                  // BEAUTIFUL SIMULATED VIEWPORT BACKDROP
                  <div className="absolute inset-0 w-full h-full bg-cover bg-center transition-all duration-500 overflow-hidden"
                    style={{ backgroundImage: `url(${customBackdropUrl || SIMULATED_SCENES[selectedSceneIndex].url})` }}
                  >
                    <div className="absolute inset-0 bg-black/10"></div>
                    <div className="absolute top-4 right-4 bg-black/75 backdrop-blur-md text-zinc-300 border border-zinc-800 px-2.5 py-1 rounded text-[10px] font-mono flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500"></span>
                      <span>{customBackdropUrl ? "UPLOADED SOURCE" : `SCENE: ${SIMULATED_SCENES[selectedSceneIndex].name}`}</span>
                    </div>
                  </div>
                )}

                {/* 1. Compass Overlay (Top-Left) */}
                <div className="absolute top-4 left-4 z-20">
                  <div className="w-[110px] h-[110px] relative">
                    <canvas 
                      id="live-compass-canvas"
                      width="150"
                      height="150"
                      className="w-full h-full drop-shadow-lg"
                      ref={(canvas) => {
                        if (canvas) {
                          const ctx = canvas.getContext("2d");
                          if (ctx) {
                            ctx.clearRect(0, 0, 150, 150);
                            drawCompass(ctx, 75, 75, 68, heading);
                          }
                        }
                      }}
                    />
                  </div>
                </div>

                {/* 2. Mini Map Overlay (Bottom-Right) */}
                <div className="absolute bottom-4 right-4 z-20 overflow-hidden w-[140px] h-[140px] border border-white/20 rounded shadow-lg bg-zinc-900 flex flex-col items-center justify-center">
                  <div className="relative w-full h-full">
                    {/* Leaflet-Like Static OSM Map image inside Viewfinder for perfect real-time feedback */}
                    <img 
                      src={`https://basemaps.cartocdn.com/light_all/15/${Math.floor(((longitude + 180) / 360) * Math.pow(2, 15))}/${Math.floor(((1 - Math.log(Math.tan((latitude * Math.PI) / 180) + 1 / Math.cos((latitude * Math.PI) / 180)) / Math.PI) / 2) * Math.pow(2, 15))}.png`}
                      alt="Mini Live Map"
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        // If coordinates are invalid or fetch fails, fallback to simple placeholder
                        (e.target as HTMLImageElement).src = "https://images.unsplash.com/photo-1524661135-423995f22d0b?auto=format&fit=crop&q=80&w=200";
                      }}
                    />
                    
                    {/* Red Pin placed precisely in the center */}
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center">
                      <div className="w-2.5 h-2.5 bg-red-500 border border-white rounded-full shadow-lg"></div>
                      <div className="w-1 h-2.5 bg-red-500 border-x border-white rounded-b"></div>
                    </div>

                    {/* Google Watermark mockup in map */}
                    <div className="absolute bottom-1.5 left-1.5 px-1 bg-white/70 backdrop-blur-[1px] border border-black/5 rounded-[1px] flex gap-[0.5px] items-center text-[8px] font-black tracking-tighter shadow-sm select-none">
                      <span className="text-[#4285F4]">G</span>
                      <span className="text-[#EA4335]">o</span>
                      <span className="text-[#FBBC05]">o</span>
                      <span className="text-[#4285F4]">g</span>
                      <span className="text-[#34A853]">l</span>
                      <span className="text-[#EA4335]">e</span>
                    </div>
                  </div>
                </div>

                {/* 3. Text Overlay Stack (Bottom-Left) */}
                <div className="absolute bottom-4 left-4 z-20 text-left max-w-[60%] font-sans select-none pointer-events-none drop-shadow-xl">
                  {/* Subtle black backing to ensure total legibility on pure white photos */}
                  <div className="space-y-0.5 text-white font-medium text-[9px] leading-snug drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]">
                    
                    {/* Date details */}
                    <div className="flex items-center gap-1">
                      <span>
                        {new Date(liveTime).toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                      </span>
                      <span>
                        {new Date(liveTime).toLocaleTimeString("en-US", { hour12: false })}
                      </span>
                      <span className="text-zinc-300 font-bold text-[8px] tracking-wider">
                        {(() => {
                           const min = -new Date().getTimezoneOffset();
                           return `GMT${min >= 0 ? "+" : "-"}${Math.floor(Math.abs(min)/60).toString().padStart(2, "0")}:${(Math.abs(min)%60).toString().padStart(2, "0")}`;
                        })()}
                      </span>
                    </div>

                    {/* Coords */}
                    <div className="text-zinc-300 font-mono tracking-wide flex items-center gap-1.5">
                      <MapPin className="w-2.5 h-2.5 text-red-500 shrink-0" />
                      <span>{latitude.toFixed(6)} {longitude.toFixed(6)}</span>
                    </div>

                    {/* Geocoded Address elements */}
                    {addressLoading ? (
                      <div className="text-zinc-400 text-[8px] tracking-widest animate-pulse uppercase">Locating...</div>
                    ) : (
                      <div className="text-zinc-200 capitalize">
                        {formatAddressLines(address).map((line, idx) => (
                          <div key={idx} className="truncate">{line}</div>
                        ))}
                      </div>
                    )}

                    {/* Custom user attendance tag */}
                    <div className="pt-0.5 text-white font-semibold tracking-wider uppercase text-[10px] flex items-center gap-1">
                      <Tag className="w-3 h-3 text-red-500" />
                      <span>{customNote}</span>
                    </div>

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
                
                {/* Note inline editing & Heading controller (for simulation) */}
                <div className="flex gap-3 items-center">
                  <div className="flex-1 flex bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 items-center gap-2">
                    <Tag className="w-3.5 h-3.5 text-zinc-400" />
                    <input 
                      type="text" 
                      value={customNote}
                      onChange={(e) => setCustomNote(e.target.value)}
                      placeholder="Attendance Tag (e.g., Abesensi)"
                      className="flex-1 bg-transparent border-0 outline-none p-0 text-xs text-slate-200 placeholder-zinc-500 font-medium"
                    />
                  </div>

                  {/* Manual Compass rotation adjuster if device orientation isn't supported */}
                  <div className="flex bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 items-center gap-2 max-w-[140px]">
                    <CompassIcon className="w-3.5 h-3.5 text-zinc-400" />
                    <div className="flex flex-col text-left">
                      <span className="text-[8px] text-zinc-500 font-bold uppercase tracking-wider">Compass Dir</span>
                      <input 
                        type="range" 
                        min="0" 
                        max="359" 
                        value={heading}
                        onChange={(e) => setHeading(parseInt(e.target.value))}
                        className="w-16 h-1 bg-zinc-800 accent-white rounded-lg cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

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

                {/* Simulated testing mode info line */}
                {!hasCameraAccess && (
                  <div className="px-3 py-2.5 bg-zinc-900 border border-zinc-800 rounded-xl flex items-start gap-2.5 text-left">
                    <Info className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h4 className="text-[10px] text-zinc-200 font-bold uppercase tracking-wider">Simulated Viewport Active</h4>
                      <p className="text-[10px] text-zinc-400 leading-normal">
                        Using coordinates to overlay location details. You can import any custom background image below or switch scenes in the **Controls** tab!
                      </p>
                      
                      {/* Upload user image for background testing */}
                      <div className="pt-1.5 flex gap-2">
                        <button 
                          onClick={() => backdropInputRef.current?.click()}
                          className="px-2.5 py-1 rounded bg-white hover:bg-zinc-200 text-[9px] text-black font-bold flex items-center gap-1 transition-colors uppercase tracking-tight"
                        >
                          <Upload className="w-3 h-3" />
                          Upload Custom Backdrop
                        </button>
                        <input 
                          type="file" 
                          ref={backdropInputRef}
                          onChange={handleBackdropUpload}
                          accept="image/*"
                          className="hidden" 
                        />
                        {customBackdropUrl && (
                          <button 
                            onClick={() => {
                              setCustomBackdropUrl(null);
                              setHasCameraAccess(true);
                              startCamera();
                            }}
                            className="px-2.5 py-1 rounded bg-red-950/40 hover:bg-red-900/40 border border-red-900/30 text-[9px] text-red-400 font-semibold flex items-center gap-1 transition-colors uppercase"
                          >
                            <X className="w-3 h-3" />
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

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
                {savedPhotos.length > 0 && (
                  <button 
                    onClick={async () => {
                      if (confirm("Are you sure you want to permanently empty your timestamp gallery?")) {
                        await clearAllPhotos();
                        refreshGallery();
                      }
                    }}
                    className="text-[10px] text-zinc-400 hover:text-white font-semibold flex items-center gap-1 transition-colors px-2 py-1 rounded hover:bg-zinc-900 border border-zinc-800"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear All
                  </button>
                )}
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
                          <p className="text-white text-[10px] font-bold tracking-wide flex items-center gap-1">
                            <Tag className="w-2.5 h-2.5 text-red-500" />
                            <span className="truncate">{photo.customNote}</span>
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
                <div className="flex items-center gap-2">
                  <MapIcon className="w-4 h-4 text-white" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">Custom Coordinates Override</h3>
                </div>
                <p className="text-[10px] text-zinc-500 leading-normal">
                  Input custom GPS coordinates to test the automated geocoding engine. Address lines will automatically translate based on OpenStreetMap's geocoding API!
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[9px] text-zinc-500 font-bold uppercase tracking-wider">Latitude</label>
                    <input 
                      type="text" 
                      value={manualLat}
                      onChange={(e) => setManualLat(e.target.value)}
                      placeholder="-4.018496"
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-zinc-400 text-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[9px] text-zinc-500 font-bold uppercase tracking-wider">Longitude</label>
                    <input 
                      type="text" 
                      value={manualLng}
                      onChange={(e) => setManualLng(e.target.value)}
                      placeholder="122.500320"
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-zinc-400 text-white"
                    />
                  </div>
                </div>
                <button 
                  onClick={applyManualCoords}
                  className="w-full py-2 bg-white hover:bg-zinc-200 text-xs font-bold text-black rounded-xl flex items-center justify-center gap-1.5 transition-all uppercase tracking-wider"
                >
                  <Check className="w-4 h-4" />
                  Apply Custom Location
                </button>
                {isManualLocation && (
                  <button 
                    onClick={() => {
                      setIsManualLocation(false);
                      // Set back to default
                      setLatitude(DEFAULT_LAT);
                      setLongitude(DEFAULT_LNG);
                      setManualLat(DEFAULT_LAT.toString());
                      setManualLng(DEFAULT_LNG.toString());
                    }}
                    className="w-full py-1 text-red-500 hover:text-red-400 text-[10px] font-semibold text-center transition-all uppercase tracking-wider"
                  >
                    Reset to Default (GPS Live tracking)
                  </button>
                )}
              </div>

              {/* Hardware / Resolution Setting */}
              <div className="space-y-3 border-t border-zinc-900 pt-5">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-white" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">Camera Resolution Profile</h3>
                </div>
                <div className="flex gap-2">
                  <button 
                    onClick={() => setCameraResolution("high")}
                    className={`flex-1 p-3 rounded-2xl border text-center transition-all ${cameraResolution === "high" ? "bg-zinc-900 border-zinc-400 text-white" : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700"}`}
                  >
                    <div className="text-xs font-bold">1080p Portrait</div>
                    <div className="text-[8px] text-zinc-500 font-mono mt-0.5">High Detail Stamping</div>
                  </button>
                  <button 
                    onClick={() => setCameraResolution("low")}
                    className={`flex-1 p-3 rounded-2xl border text-center transition-all ${cameraResolution === "low" ? "bg-zinc-900 border-zinc-400 text-white" : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700"}`}
                  >
                    <div className="text-xs font-bold">720p Mobile</div>
                    <div className="text-[8px] text-zinc-500 font-mono mt-0.5">Fast Processing</div>
                  </button>
                </div>
              </div>

            </div>
          )}

          {/* DOCUMENTATION / PWA GUIDE TAB */}
          {activeTab === "docs" && (
            <div className="flex-1 overflow-y-auto bg-zinc-950 text-left p-5 space-y-6 pb-12">
              
              {/* PWA Direct Installation Card */}
              <div className="p-4 rounded-3xl bg-zinc-900 border border-zinc-800 space-y-3">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-white" />
                  <h3 className="text-sm font-bold tracking-tight text-white">Install Directly as Mobile App</h3>
                </div>
                <p className="text-[11px] text-zinc-300 leading-relaxed">
                  This application is a Progressive Web App (PWA). You can install it on any iOS or Android device directly from the browser — it will create a high-contrast camera icon on your home screen and run in an immersive standalone mobile frame!
                </p>
                <div className="space-y-2 pt-1">
                  <h4 className="text-[10px] text-zinc-200 font-bold uppercase tracking-wider">Installation Steps:</h4>
                  <ul className="text-[10px] text-zinc-400 space-y-1.5 list-disc pl-4 leading-normal">
                    <li>
                      <strong className="text-zinc-200">On Android (Chrome/Edge):</strong> Tap the three dots menu in the browser bar and select <span className="text-white font-semibold">"Install App"</span> or <span className="text-white font-semibold">"Add to Home Screen"</span>.
                    </li>
                    <li>
                      <strong className="text-zinc-200">On iOS (Safari):</strong> Tap the <span className="text-white font-semibold">"Share"</span> button (box with an arrow pointing up) and select <span className="text-white font-semibold">"Add to Home Screen"</span>.
                    </li>
                  </ul>
                </div>
              </div>

              {/* APK Compilation Instructions */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-white" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">Compile directly to a Native APK</h3>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  To packaging this web app into a physical `.apk` file for easy direct installation on any smartphone, the industry standard is to use **Capacitor**.
                </p>
                
                <div className="space-y-3 pt-1">
                  <div className="space-y-1">
                    <h4 className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider">1. Initialize Capacitor in this project</h4>
                    <pre className="bg-zinc-900 border border-zinc-800 p-2.5 rounded-xl text-[9px] font-mono text-zinc-300 overflow-x-auto">
                      {`# Install core tools
npm install @capacitor/core @capacitor/cli

# Initialize your app name and ID
npx cap init "Camera Timestamp" "com.cameratimestamp.app" --web-dir=dist`}
                    </pre>
                  </div>

                  <div className="space-y-1">
                    <h4 className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider">2. Add the Android Platform</h4>
                    <pre className="bg-zinc-900 border border-zinc-800 p-2.5 rounded-xl text-[9px] font-mono text-zinc-300 overflow-x-auto">
                      {`# Install android package
npm install @capacitor/android

# Create native Android project
npx cap add android`}
                    </pre>
                  </div>

                  <div className="space-y-1">
                    <h4 className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider">3. Sync changes & Compile APK</h4>
                    <pre className="bg-zinc-900 border border-zinc-800 p-2.5 rounded-xl text-[9px] font-mono text-zinc-300 overflow-x-auto">
                      {`# Build files
npm run build

# Sync assets to Android studio project
npx cap sync

# Open Android Studio to build & download your APK
npx cap open android`}
                    </pre>
                  </div>

                  <p className="text-[9px] text-zinc-500 leading-normal">
                    *Tip: You can also use online wrappers like LlamaCoder or Bubblewrap CLI to quickly build signed `.apk` binaries directly from the command line without opening Android Studio!*
                  </p>
                </div>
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

          <button 
            onClick={() => setActiveTab("docs")}
            className={`flex flex-col items-center gap-1 py-1.5 px-3.5 rounded-xl transition-all ${activeTab === "docs" ? "text-white bg-zinc-900 border border-zinc-800 scale-105" : "text-zinc-500 hover:text-zinc-350"}`}
          >
            <Info className="w-4 h-4" />
            <span className="text-[8px] font-bold uppercase tracking-wider">APK Guide</span>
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

            {/* Modal Main Img Display */}
            <div className="flex-1 flex items-center justify-center p-2 max-h-[70vh]">
              <div className="relative shadow-2xl rounded-2xl overflow-hidden border border-zinc-800 max-h-full">
                <img 
                  src={selectedPhoto.stampedImageUri} 
                  alt="Full Stamped Capture" 
                  className="max-h-[60vh] md:max-h-[55vh] object-contain rounded-2xl"
                />
              </div>
            </div>

            {/* Modal Actions Footer */}
            <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-3xl space-y-4 mb-4">
              <div className="text-left space-y-1">
                <div className="flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-red-500" />
                  <span className="text-xs font-bold text-white uppercase tracking-wider">{selectedPhoto.customNote}</span>
                </div>
                <p className="text-[10px] text-zinc-400 leading-relaxed font-mono">
                  Coordinates: {selectedPhoto.latitude.toFixed(6)}, {selectedPhoto.longitude.toFixed(6)}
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
                  onClick={() => sharePhotoFile(selectedPhoto)}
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

    </div>
  );
}
