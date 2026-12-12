import type { MetadataRoute } from "next";

// Manifeste PWA : permet d'« installer » l'app sur l'écran d'accueil du téléphone.
// - display "standalone" : s'ouvre en plein écran, sans barre d'adresse.
// - launch_handler : un clic sur l'icône réutilise la fenêtre déjà ouverte
//   (et la recharge sur l'accueil) au lieu d'ouvrir un nouvel onglet.
// - icônes PNG 192/512 : exigées par Chrome Android pour une vraie installation.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Famille",
    short_name: "Famille",
    description: "Agenda, courses, repas, to-do, sorties et voyages de la famille",
    start_url: "/accueil",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#faf7f2",
    theme_color: "#6248e0",
    lang: "fr",
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  } as MetadataRoute.Manifest;
}
