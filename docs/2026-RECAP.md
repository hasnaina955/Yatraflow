# 2026 travel recap

The public page at `/2026recap` has its own HTML file. Vercel and Vite serve it
from `public/2026recap`. Keep the page out of the service worker app shell.
The trip planner does not load its assets. The page needs no account or API key.

## Default demo

Press Play before you enter any places. The map opens on South Asia, zooms
into Hyderabad and pauses there before the first road trip at 3.85 seconds.
The demo shows nine round trips, starting with five in India. The map then zooms out
for Colombo, Kathmandu, Dubai and Bangkok. The earlier routes stay on the map.

For the same view, enter two or more trips with the same start and end
point on every row. Use Return to start in the trip editor to add a return.
The app does not add stops or returns on its own.

## Place entry

Enter one place per line for a single trip. Use the following format for a list of trips.

```text
Jan | Coast | Mumbai > Goa | train
Jun | Summer | Mumbai > Dubai (AE) > Paris (France) | fly
Oct | Hill ride | Kochi > Munnar | bike
```

The device checks the travel list first. It then checks a local index of world cities.
A stop also searches Open-Meteo for towns and Wikipedia for sights, as the app's own
search box does. It needs no key. Mappls stays out, because the map is not a Mappls map.
A typed or pasted name that the lists do not have is searched when the trip is saved.
One exact result is used. Other results need a choice.
For duplicate names, choose the intended region. Use `Beach @15.49:73.83` for a
custom location. Enter latitude first, then longitude. The latitude range is −85 to 85.
The Shirdi and Hampi roads from Hyderabad use saved driving routes and
distance estimates from [OSRM](https://routing.openstreetmap.de/).
The data comes from [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
The return uses the same route in reverse. The other roads are illustrations.
Other distances use the great-circle distance between stops.

## Video and style

Use `car`, `train`, `fly` or `bike` for each trip. Bike shows a motorcycle.
Flights follow arcs. A train stops at the station before the return trip.
Its front points in the direction of travel on both legs.
Cars and bikes use smaller icons and take more time to follow road bends.
The camera projects
the stops. Terrain height between stops does not change the vehicle heading.
The cover can show the vehicle from the longest leg.

Choose one of nine styles or use Shuffle. Each shuffle selects a different
style until all nine have appeared. Use the back arrow to undo a style
change. The trips, photo, titles, speed and playback position stay the same.
The video, cover and quiz include a fixed “Made with YatraFlow” credit.

The page keeps input in memory. It does not send trips or photos to a server.
The text of a searched place goes to Open-Meteo and Wikipedia.
Do not send text to the Google proxy from this page. This map uses open terrain.
Keep the city data and the export separate from the signed-in planner.

## Data and assets

- `places.bin` contains gzip data from GeoNames via cities.json 1.1.67. The first
  line is a JSON array of country code, country name and region tuples. Each line
  after that has a city name, region index, latitude and longitude, with a pipe
  between fields. Divide each coordinate by 10,000. Serve the file as bytes.
- `atlas.webp` and `earth.webp` show relief from Mapzen Terrain Tiles. The first
  map uses zoom 7, columns 85 to 101 and rows 47 to 64. The world map uses zoom 4.
  `alt.bin` holds height values for the regional mesh of 544 by 576 vertices.
- `credits.html` lists the data sources and the licences for the fonts, Lucide
  icons and mp4-muxer 5.2.2. Keep the credits with the page.

## Checks

Run the route test, then open the signed-out page. Import the example above.
Check the map across the date line with Tokyo and San Francisco. Try an unknown
stop. Confirm that it does not replace the current trips. Check that the
vehicle follows the route through a turn. Shuffle the style and undo the
change. Verify the credit on the photo and the final map. Export a short reel
and check the video and the two images. The MP4 path uses WebCodecs.
A browser can use MediaRecorder when it lacks an H.264 encoder. In that case
keep the tab visible and check the file type before sharing.

Before public promotion, check the download on iOS and Android in Instagram.
Confirm the production redirect, public assets and social link preview. The
page does not check a follow, send DMs, or collect leads.
