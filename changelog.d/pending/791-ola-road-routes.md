### Added

- **Road routes can use Ola Maps behind the `VITE_OLA_ROUTES` switch.** When `VITE_OLA_ROUTES=on`, the `/api/ola-routes` proxy fetches Ola Maps routes for verified accounts. It reserves quota under `ola_routes`. It splits `overview_polyline` per leg and returns only km, minutes, and coordinates.
- **Every map that draws an Ola Maps line shows Ola Maps and Open Database License credit.** The credit stays visible on desktop and phone maps in light and dark themes.

### Changed

- **The routing layer now uses Ola Maps instead of Google Routes.** Dead Google route client code is removed. Remote AI companion requests no longer receive road-derived `legCorrections`.
- **The privacy policy table now lists Ola Maps.** The row states that stop coordinates go through our server proxy for road routes.
