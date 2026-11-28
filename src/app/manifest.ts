import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Senim — безопасные сделки",
    short_name: "Senim",
    description: "Безопасные сделки с проверенными мебельными цехами",
    start_url: "/ru/dashboard",
    display: "standalone",
    background_color: "#f6f8f2",
    theme_color: "#237049",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
