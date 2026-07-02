export interface GeocodedAddress {
  road?: string;
  suburb?: string;
  quarter?: string;
  neighbourhood?: string;
  cityDistrict?: string;
  village?: string;
  municipality?: string;
  city?: string;
  regency?: string;
  stateDistrict?: string;
  state?: string;
  postcode?: string;
  country?: string;
  displayName?: string;
}

export interface TimestampPhoto {
  id: string;
  timestamp: number;
  latitude: number;
  longitude: number;
  heading: number;
  address: GeocodedAddress;
  customNote: string;
  // Full high-resolution stamped image data URI
  stampedImageUri: string;
  // Raw base image data URI (without overlays)
  baseImageUri?: string;
}

export interface LocationCoords {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}
