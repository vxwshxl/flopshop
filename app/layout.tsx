import type { Metadata } from "next";
import { Figtree } from "next/font/google";
import { Toaster } from "react-hot-toast";
import "./globals.css";

// One family for everything: Figtree is warm and very readable at small sizes,
// and its tabular figures keep amounts aligned without a monospace font.
const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://flopshop.okhrang.com"),
  title: {
    default: "FlopShop — Your Hostel Snack Shop",
    template: "%s · FlopShop",
  },
  description: "Order snacks, drinks and noodles for pickup or delivery to your hostel room.",
  applicationName: "FlopShop",
  manifest: "/manifest.json",
  openGraph: {
    title: "FlopShop — Your Hostel Snack Shop",
    description: "Midnight cravings, delivered to your hostel room.",
    images: ["/FlopShop.webp"],
    type: "website",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`dark ${figtree.variable} h-full antialiased`}>
      <body className="min-h-full bg-black font-sans text-white">
        {children}
        <Toaster
          position="bottom-center"
          toastOptions={{
            duration: 3000,
            style: { fontSize: "14px", background: "#111", color: "#fff", border: "1px solid #262626" },
          }}
        />
      </body>
    </html>
  );
}
