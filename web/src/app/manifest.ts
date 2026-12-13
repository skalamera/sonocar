import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SonoCar — Acoustic + Vision Car Diagnostics",
    short_name: "SonoCar",
    description:
      "Record or upload a car noise video to pinpoint mechanical issues using on-device FFT audio analysis and Gemini multimodal vision.",
    start_url: "/",
    display: "standalone",
    background_color: "#06090F",
    theme_color: "#06090F",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
