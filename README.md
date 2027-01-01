# Starpin

Live at **https://starpin-app.vercel.app** · 2-minute video guide: the **?** button in the app, or `guide/tutorial.mp4`.

Starpin is a free, browser-based photo planner: Sun, Moon and Milky Way positions on a map for any place and time. Version 0.1 covers the core of the PhotoPills Planner.

## What works in v0.1

- **Map** with Streets (OpenStreetMap), Satellite (Esri) and Terrain (OpenTopoMap) base maps.
- **Red Pin** (camera): drag it, tap the map, search a place, paste coordinates (decimal or DMS), or use GPS.
- **Black Pin** (subject): distance, azimuth, the altitude angle to the subject's top (with Earth curvature and refraction), and how wide the Sun/Moon looks at that distance.
- **Terrain**: ground elevation for both pins is read automatically from AWS Terrain Tiles. The camera→subject card shows an elevation profile and whether terrain blocks the view (and how much of the subject is hidden). (A terrain skyline was tried and switched off: free 30 m elevation data, which includes trees and buildings, is too coarse to trust. Views use a level horizon.)
- **Map lines** from the Red Pin: sunrise, sunset, current Sun; moonrise, moonset, current Moon; Milky Way core (dashed, when up); camera→subject.
- **3D**: “Tilt” tilts the map over real terrain (1:1 scale) with OpenStreetMap building blocks. “3D” opens a free sky view from the camera pin, through your lens: level horizon, satellite ground, day/night lighting, the real Sun, Moon and stars, and the Milky Way band for the chosen time.
- **Sky paths**: Sun, Moon and Milky Way core paths drawn around the Red Pin (polar view: nearer the pin = higher in the sky) with hour dots and labels.
- **Shadow layer** and a **3D button** that tilts the map over real terrain.
- **Weather**: Open-Meteo forecast (past day + 16 days) for the chosen hour: total/low/mid/high cloud, temperature, dew point with a dew warning, humidity, wind, visibility, rain chance. Cloud cover is also drawn as a strip on top of the time chart.
- **Meteor showers**: 13 major showers (IMO values) with activity window, peak date, radiant position, estimated rate now and best time tonight; radiant direction drawn on the map.
- **Planets**: altitude, direction, magnitude and constellation for Mercury–Neptune; bright planets also appear in the viewfinder.
- **Light pollution**: NASA VIIRS Black Marble night-lights overlay, plus a button that opens lightpollutionmap.app at the Red Pin for modelled SQM/Bortle.
- **Eclipses**: next solar eclipses seen from the camera pin (contact times, % of the Sun covered, Sun altitude), next lunar eclipses with phase times and Moon altitude, and the next total/annular eclipses worldwide with a button to move the camera to the point of greatest eclipse. Every time is a button that sets the time bar.
- **Deep sky**: 689 targets (all Messier objects plus NGC/IC objects brighter than mag 10.5, from OpenNGC). Tonight's darkness window, ranked list (hours above your minimum altitude, brightness, Moon distance), search and filters, altitude chart with the Moon, and “Point camera here” to frame the target at true size in the viewfinder.
- **AR view**: point your phone to see the Sun and Moon paths (with hours), the Milky Way core, the horizon, the terrain skyline and compass directions over the camera image; slider to move through the day.
- **Calendar**: month view with Moon phase, hours of dark moonless sky, Milky Way core nights, meteor peaks and eclipses; tap a day to open it.
- **Export**: add a plan to your calendar (.ics with a 1-hour reminder) or open it in Google Earth (.kml).
- **Installable and offline**: add it to your home screen; app files and the map/terrain tiles you've viewed are cached for use without signal.
- **Time bar**: drag through the day over a Sun/Moon altitude graph coloured by light (night, twilights, blue, golden, day). Date/time inputs, ±1 day, Now, and one-tap jumps to sunrise, golden hour, sunset, moonrise and more.
- **Panels**: Sun & Moon now (with phase), rise/set with azimuths, twilights + golden/blue hour, Milky Way core visibility tonight (with Moon interference), camera→subject, shadow length, next Moon phases.
- **Camera and lens**: about 65 camera bodies and 95 lenses (plus your own), focal-length slider, aperture, landscape/portrait, and presets. It shows field of view, equivalent focal length, frame width at the subject, how much of the frame the Moon fills, the NPF and 500-rule exposure limits for sharp stars, and hyperfocal distance.
- **Field of view on the map**: a red wedge from the Red Pin showing what the lens sees, pointed at the subject, the Moon, the Sun, or a direction you set.
- **Viewfinder preview**: a simulated frame with sky colour, horizon, the subject's silhouette, the Sun and Moon at true size and phase, and the Milky Way band at night. Tap it to enlarge.
- **Map key**: a legend explaining every pin and line.
- **Find**: reverse search for when the Sun or Moon will be at an azimuth (and altitude) ± tolerance over 1–60 months, filtered by light. "Use subject" aims at the Black Pin.
- **Plans**: save/load in the browser; **Share** copies a link containing the whole plan.
- Times are shown in the location's own time zone, worked out offline from the coordinates.

## Run it locally

No build step. Serve the folder with any static web server:

```bash
cd starpin
python3 -m http.server 8080
# open http://localhost:8080
```

(Opening `index.html` directly from disk won't work, because browsers block ES modules on `file://`.)

## Deploy (free)

**Cloudflare Pages:** create a project, upload this folder (or connect a GitHub repo), no build command, output directory `/`.

**Home laptop:** run any static server (nginx, Caddy, or `python3 -m http.server`) and publish it with Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:8080`) or Tailscale Funnel (`tailscale funnel 8080`). Expose only this app, never your file shares.

## Files

```
index.html          page layout and dialogs
css/app.css         styles (dark theme, phone + desktop layouts)
js/app.js           map, pins, panels, time bar, search, Find, plans
js/astro.js         astronomy (Sun/Moon/Milky Way, rise/set, twilights, Find search)
js/camera.js        camera/lens picker, presets, FoV wedge, viewfinder
js/gear.js          camera and lens database, FoV/NPF/hyperfocal formulas
js/geo.js           distance, bearing, lines, elevation angle, coordinate parsing
vendor/             bundled libraries (no CDN needed)
```

## Libraries and data

| What | License |
| --- | --- |
| MapLibre GL JS 4.7.1 | BSD-3-Clause |
| Astronomy Engine 2.1.19 (Don Cross) | MIT |
| Luxon 3.7.2 | MIT |
| tz-lookup 6.1.25 | CC0 |

Base map tiles come from public servers with usage policies: OpenStreetMap's tile server is for light use only, and Esri/OpenTopoMap have their own terms. Before a public launch, switch to self-hosted vector tiles (Protomaps PMTiles or OpenFreeMap) and a satellite source whose terms allow it. Place search uses Nominatim (max 1 request/second, no bulk use).

## Data credits

- Deep-sky catalogue: [OpenNGC](https://github.com/mattiaverga/OpenNGC) by Mattia Verga, CC BY-SA 4.0 (`data/dso.json` is a filtered extract).
- Terrain: AWS Terrain Tiles (Mapzen), various open sources.
- Weather: Open-Meteo (CC BY 4.0).
- Night lights: NASA Black Marble via GIBS.

## Accuracy notes

- Sun/Moon positions are topocentric and refracted; rise/set uses the upper limb at standard refraction.
- Golden hour = Sun from +6° to −4°; blue hour = −4° to −6°.
- Milky Way core = Sgr A* (RA 17h45m40s, Dec −29°00′28″), counted visible when above 0° in astronomical darkness.
- Terrain: AWS Terrain Tiles (Terrarium, ~30 m SRTM-based in most places). Horizon sampled 60 m–40 km out, 1° steps, with Earth curvature and standard refraction (k = 0.13). Buildings and trees are not in the terrain model.

## Still to do

- Drone mode (frame footprint on the ground for a drone's altitude and gimbal tilt)
- Eclipse path of totality drawn on the map
- Own light-pollution tiles with SQM/Bortle values (from VIIRS / World Atlas)
- Stars in the viewfinder, satellite (ISS/Starlink) passes, aurora forecast, seeing/transparency
- Best-site finder (darkest, clearest spot within a drive)

## Accounts (optional)

Sign in with Google (person icon at the top) to keep your Cesium token, plans, camera presets, custom gear and settings in your account and get them on every device. Without signing in, everything stays in the browser as before.

It uses Firebase Authentication and Cloud Firestore on the free Spark plan; no server of our own. Each user's data is one record at `planner_users/{uid}`, and `firestore.rules` lets only that user read or write it. Paste those rules into Firebase console → Firestore Database → Rules. The Firebase web config in `js/account.js` is not a secret. `vendor/firebase.js` is a bundle of the Firebase JS SDK 13.5.1 (auth + firestore/lite).

## Free 3D view (no account)

Without a Cesium token, 3D shows real terrain (AWS Terrain Tiles, fed to Cesium through a custom height provider) and OpenStreetMap buildings fetched from the Overpass API around the camera and along the line to the subject. Heights come from OSM `height` / `building:levels` tags, otherwise a typical value for the building type. Sun, Moon and Milky Way core labels say when a building or a hill hides them, and the frame warns when the subject is hidden. Idea suggested by Gavv000's 3D photo planner; the code here is written independently.
