/* Configuración de la app. Es lo único que hace falta tocar al desplegar. */
window.CONFIG = {
  // Distancias al abrir la página: 'recta' (Haversine, igual que Sage y la memoria) o 'calles'.
  DISTANCIA_INICIAL: 'recta',

  // Servidores de rutas por calles (OSRM), en orden de preferencia. La app usa el primero
  // que responda. Por defecto, el público de demostración (como mucho 1 petición por segundo).
  OSRM_URLS: ['https://router.project-osrm.org'],
  OSRM_PERFIL: 'driving',   // furgoneta → coche

};
