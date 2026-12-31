### Added

- **Verified travellers can preview roads with Ola Maps when `VITE_OLA_ROUTES=on`.** Maps credit Ola Maps and the Open Database License. Dashed lines mark estimated sections, including on the Board and a selected day. With the switch off, the app uses estimates.
- **The route proxy checks each request and reserves quota before it calls Ola Maps.** It accepts up to 12 points and 60,000 bytes. If it cannot reserve quota or split the road into valid legs, the app uses estimates.

### Changed

- **Road measurements stay in the live app.** Saved stops, arrival times, fares, shared plans and downloads use manual values or estimates. Place searches use trip coordinates. The app keeps Ola Maps results out of AI requests and no longer draws Google routes.
- **The 31 December privacy notice covers road routes and product update emails.** People who accepted an earlier version see the updated notice.
- **The stop editor previews the leg from the stop before the chosen position.** It updates estimated fares and arrival times as soon as you pick a place. It keeps manual entries.

### Fixed

- **Breaks preserve the stop order, even on a return visit.** The planner uses the same distances to check a break, show its position and add it before the destination.
- **Train stops follow the order of the trip pins.** Train trips use no road quota. The app groups valid legs on each side of a missing pin into requests of up to 12 points.
- **The map keeps measured roads at repeated pins.** Clocks mark estimated legs. Airport transfers use dashed lines in the whole trip view.
