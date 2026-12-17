import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Order Dashboard",
  description: "Shopify, Razorpay, Shiprocket and ad spend in one place",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
