import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SonoCar — Acoustic + Vision Car Diagnostics",
  description:
    "Diagnose any car noise by analyzing both audio frequency spectrums and video frames.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "SonoCar",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#06090F",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased selection:bg-[#00E5FF]/25 selection:text-[#F8FAFC]">
        {children}
      </body>
    </html>
  );
}
