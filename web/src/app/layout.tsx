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
    icon: "/icon.svg",
    apple: "/icon.svg",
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
