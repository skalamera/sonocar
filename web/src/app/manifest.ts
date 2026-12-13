import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SonoCar — Acoustic + Vision Car Diagnostics",
    short_name: "SonoCar",
    description:
      "Record or upload a car noise video to pinpoint mechanical issues using on-device FFT audio analysis and Gemini multimodal vision.",
    start_url: "/",
    display: "standalone",
    background_color: "#030A10",
    theme_color: "#030A10",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
