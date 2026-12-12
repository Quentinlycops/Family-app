// Service worker minimal : rend l'app installable comme une application.
// Aucun cache : les données viennent toujours du réseau (Firebase), donc
// l'app reste à jour à chaque ouverture.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
