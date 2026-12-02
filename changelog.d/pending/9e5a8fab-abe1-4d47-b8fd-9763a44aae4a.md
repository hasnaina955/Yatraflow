### Added

- **Signed-out visitors from a calculator see a live trip preview before signup.** The preview reads static town coordinates for Ladakh, Goa, Meghalaya and Rajasthan. Every distance and cost estimate labels its source.
- **Rented motorcycle is now a travel mode.** It uses a 30 km/L mileage default and supports daily bike rent in both trip creation and trip settings.
- **Trip creation supports dateless plans and per-destination drafts.** Travellers can pick dates or choose to decide later, and each destination keeps its own local draft.

### Changed

- **Sign-up uses one compact date of birth input.** The age check keeps the same 18+ rule while replacing the three dropdown menus.
- **Calculator hand-offs keep transport, rental, mileage, fuel price and route stops.** Arrivals keep empty dates and prompt for a starting location inline.
- **Calculator previews and trip creation price the selected local travel.** Rental and cab rates use shared bounds across the calculator, `/new`, and saved trips. Lower daily rents such as ₹150 pass validation and keep their exact amount. Auth links keep the validated estimate, and an unknown calculator cannot select another destination's draft.
