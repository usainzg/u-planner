# u-planner

A route planner for trail running and hiking, live at <https://usainzg.github.io/u-planner/>. It runs entirely in the browser: no account, no API keys, no build step.

## Run it

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

Then open <http://localhost:8080>. Any static web server works. You need internet access and a browser with WebGL2.

## Use it

- **Click the map** to add points. They snap to trails unless you choose *Straight line*.
- **Search a place** by typing three letters or more. Peaks, passes, huts and villages near the map come first, and small typos are fine. Press Enter to look for streets and addresses too. Pick a result to start there or add it to the route.
- **Drag a point** to move it, or **click it** to delete it.
- **Drag the line** to add a point in between. On a phone, hold the line briefly first.
- **Suggest a loop** draws a round trip of about the distance you set. Press again for another direction. In narrow valleys the closest loop can be much longer or shorter than you asked for.
- **Near the route** shows water, huts, places to sleep, food and toilets within 300 m, on the map and as a list by kilometre. Click one to add it as a stop. With *Water* ticked it also tells the longest stretch without drinking water, leaving out springs and fountains that may not be safe. When the places service is busy the map's own data is used, which has no springs.
- **Add stop** marks a place on the route: an aid station, a peak, a water point, anything you want to remember. A box opens to type its name and choose its kind; tap the pin to change them later. Tapping a peak on the Outdoor or Organic map fills in its name. Names show on the map, on the profile, in the *Profile image* and in the forecast, and stops are exported as GPX waypoints. *Details* lists them with the time you will get there.
- **Details** has timing and daylight, stops, climbs, surfaces and kilometre splits. Click a climb to highlight it.
- **Race plan** in *Details* splits the route at your stops: distance, climb, time and arrival for each stage. Set a *Target time* to see how much faster or slower than your own pace that is; every arrival, the daylight and the forecast then follow it. Type a cut-off as hours and minutes after the start, such as 6:30, and it shows how much you have to spare, or warns when you arrive too late or your break runs past it. Under *Food and drink per hour* enter what you need, and each place where you can fill up shows how much to take to the next one. Drink is counted from aid stations, water, food and huts; carbs from the same without water points, so set the kind of your stops. It goes by the time on the move, not by the weather. *Save plan as image* makes a table to keep on your phone or print. The plan is saved with the route, and is in its share link and backup.
- **Dark** marks the part of the profile that you pass between sunset and sunrise, and *Timing* says from which kilometre to which. It follows the date, the start time, your pace and the breaks.
- **Weather** in *Details* is the forecast for when you reach each place: the start, stops, highest point and finish, and about every hour in between. It warns about storms, gusts, cold, heat, fog, ice, snow on the ground and strong sun. *Compare days* and *Compare start times* show the same route at other times; tap one to use it. Two other forecasts are checked as well, to tell you whether they agree.
- **Compare** holds the current version while you change the route, or compares with a saved one. The held line is dashed blue, and *Swap* switches between the two.
- **Steep slopes** shades terrain steeper than 30°. Zoom in to see it.
- **Colour by** switches the profile between gradient, surface and difficulty. *Colour the route line* does the same on the map.
- **Base map** has four worldwide maps (Outdoor, with hillshading, contours every 10 m and peak heights, is the default; *Organic style* shows the same data in the colours of [Organic Maps](https://github.com/organicmaps/organicmaps), adapted under the Apache License 2.0), three official ones for Spain (IGN topographic with contours and paths, aerial photo, LiDAR relief) and two for the Basque Country (geoEuskadi). Regional maps are blank elsewhere.
- **Offline maps** (*Saved* tab) keep the map 700 m around a route on the device. Maps are limited to 3,000 images and 50 MB each. OpenTopoMap and the newest Basque photo are not saved; the IGN map or Outdoor is used instead. The browser can still clear saved maps if the device runs out of space.
- **Save** turns into *Saved* while the route on screen is stored as it is. Saving a changed route replaces the earlier version; *Keep both*, in the message that follows, brings that one back as a route of its own.
- **Drop files** on the page to open them: a GPX route, a backup, or recordings. A single GPX counts as a recording while the *Recorded* tab is open.
- **Backup** (*Saved* tab) puts all saved routes in one file. It tells how many routes are not in a backup yet. Restoring adds missing routes and keeps the newer copy of any you already have.
- **Profile image** saves the route profile as a wide picture in the style of race infographics, with your stops, the highest point and the main climbs. It uses the colours chosen under *Colour by*, and leaves out your estimated time.
- **Avoid trails harder than** steers the route away from higher SAC grades. It is not a ban: a harder trail is still used when nothing else connects your points, so check *Trail difficulty* in the panel.
- **Share link** makes a link that holds the whole route: the exact line, stops and variants. It opens at once, without looking for the trails again. To move a route to your phone, scan the QR code. *Shorter link* holds only the points and stops, so the trails are looked up when it is opened and the line can differ a little; the QR code uses it when the full link is too long to scan. Anyone with the link can see the route, but the route itself is never sent to a server.
- **Marked trail** shows waymarked routes (GR, PR and local ones). Tap one to see its length and climb, then use all of it or tap where to start and finish. Climb is not shown for trails over 60 km, and only a part of those over 150 km can be used. Some trails have gaps in the map data, so they come in stretches.
- **Select section** shows the figures of a part of the route: distance, climb, time, pace, average gradient and heights. Drag across the profile with the mouse. On a touch screen press *Select section* first, then drag, or tap where it starts and ends. With the keyboard, go to the profile and hold `Shift` with the arrow keys. *Edit* opens the same part in *Edit section*. Clicking a climb under *Details* shows it the same way.
- **Edit section** works on a part of the route. Tap where it starts and ends, on the route or on the profile, to see its distance, climb and time. *Redraw* replaces it: the gap is joined by the best trail, and you tap the places it should go through. *Keep only this* drops the rest. *Cut out* removes the start or end of the route, or a detour that comes back to the same place. Where the route passes twice, tap the profile to choose which time.
- **Variants** are other ways between two places on the route, and **escape routes** leave it to end somewhere else, such as a village or a car park. Start both from *Edit section*. They show as dashed green lines with their difference in distance, climb and time under *Details*. Tap the dashed line to use that way; the original stays as the dashed line, so you can switch back. Exports follow the way in use. Links and backups keep all of them.
- **Recorded** compares outings on the same route, on different days or with different watches. Export each activity from the Suunto or COROS app as FIT or GPX (TCX works too) and add the files. Tick two to four: they are lined up place by place, so a late start, a detour or a longer GPS line does not spoil the comparison. You see the time gap, heart rate and elevation along the route, times per kilometre, and what each watch measured over the same stretch. FIT files also hold the watch's own distance and climb. Recordings stay in your browser: they are not uploaded, not in share links and not in backups.
- **Your pace** (*Recorded* tab) works out how fast you go on the flat, uphill and downhill from the recordings you tick, without stops, and sets it under *Plan* for time estimates. One outing with some climbing is enough to start; several give a steadier answer. It applies to trail runs or hikes, whichever is chosen under *Plan*.
- **On a Suunto watch**, exported stops appear as waypoints with an icon for their kind (set it under *Stops*), and junctions as turn alerts. Suunto only reads waypoints that lie on the route, so stops within 500 m are moved onto the line in the file. Turns come from the router: they are not known for imported files, and where two of your points meet, any sharp bend counts as one. Untick *Turn alerts in GPX* to leave them out.
- **Several days**: tick *Sleep here* on a stop, or enter the number of days and press *Suggest nights* to place them at huts, hostels, campsites or hotels near even shares of the walking time. *Details* then shows each day's distance, climb, hours and daylight, with a GPX file per day. Every day starts at the start time you set. Places come from OpenStreetMap, so check that they are open.
- **A dashed line** means the search is still going on. When a leg is mostly road and you prefer trails, a second, slower service is asked for something better. You can go on adding points meanwhile.
- **Undo** and **Redo** are on the map, under the zoom buttons.
- Shortcuts: `Ctrl+Z` undo, `Ctrl+Shift+Z` redo, `Ctrl+S` save.

Saved routes live in this browser only, and clearing site data deletes them. The app asks the browser to keep them (Firefox shows a question), but Safari can delete them after a week without a visit, unless the app is on the home screen. Export GPX files to back them up or to load them into Suunto, Strava or Garmin.

## On a phone

Open the hosted site, then choose *Install app* or *Add to Home screen* in the browser menu. The app then opens without a connection and shows your routes and their figures, but maps, routing, search and weather still need one. Carry the exported GPX on your watch or in an offline map app when heading out of coverage.

Tap the location button to see how far you have gone, what is left, the next stop, and whether you are off the route. This works while the app is open and the screen is on. It is not turn-by-turn navigation. Your position stays on the phone.

When you leave the route, the box turns red and says in which direction it is, and a dashed red line on the map leads back to it. That line is straight, so look at the ground before you follow it. The phone also sounds and buzzes once (iPhones only sound), but not at the finish or near a stop that lies off the route. Under *Options* in the box you can turn that off, and keep the screen on, which uses more battery. With the screen off or another app in front there is no warning.


Press *Start now* in that box when you set off. It then says whether you are ahead of the plan or behind, when you will be at the next stop and at the finish, and how much is left before the next cut-off. If you are behind, it expects you to stay as slow as you have been; if you are ahead, it goes on at the planned pace, so that it does not promise too much. During a planned break you count as on plan, and the times are for leaving now. While you are out the map does not change the route when you touch it; press *Unlock* in the message to change it anyway. Forgot to press *Start now*? Press it on the way, then correct the time under *Details → Timing*. It is kept when the page is closed, belongs to the route you started, and ends by itself 12 hours after the planned finish.

## How figures are worked out

- **Ascent and descent:** elevation is smoothed over about 60 m, and wobbles under 4 m are ignored. Other apps smooth differently, so expect small differences.
- **Hiking time:** your flat pace plus 400 m/h up and 800 m/h down (the larger of the two parts, plus half the smaller).
- **Running time:** your flat pace scaled by the energy cost of the gradient (Minetti et al., 2002), with little gain on descents. Technical ground is not included.
- **Pace by slope** replaces both models with your own paces at 10% and 20% up and down. Steeper than that, vertical speed stays constant.
- **Slower by the end** makes your pace drop evenly over the time on your feet. With 20%, the last kilometre takes 20% longer than it would fresh, and the whole route 10% longer. On a route of several days, each morning starts fresh.
- **Target time** covers the whole route with its breaks. The rest is your own estimate made faster or slower by the same share everywhere, so climbs stay slower than flats. *Compare* and variants always use your own pace. It is not used on routes of several days.
- **Breaks** are the minutes you set per stop. A stop more than 60 m from the line adds a detour there and back, measured in a straight line, so the real one is usually longer.
- **Climbs** gain at least 50 m at 3% or steeper, with short dips allowed.
- **Arrival times and daylight** use your device's time zone, and include the breaks and detours of your stops.
- **Places** come from OpenStreetMap, so some are missing or closed. Springs may not be drinkable.
- **Weather** comes from Open-Meteo, adjusted for altitude. It covers about two weeks, and mountain weather can differ sharply from any forecast.
- **Steep slopes** are computed from elevation data with pixels of 10–30 m, so cliffs and gullies are smoothed away and real slopes can be steeper. This is not an avalanche forecast: check your local avalanche bulletin.
- **Surface and difficulty** come from OpenStreetMap tags. Where the surface is not tagged, paths count as trail and tracks as gravel. Both are missing for straight lines and imported files.

Check conditions and trail difficulty locally before relying on a route.

## Services

| Service | Used for | What it receives |
|---|---|---|
| [Valhalla by FOSSGIS](https://valhalla1.openstreetmap.de) | trail routing | the points being connected |
| [BRouter](https://brouter.de) | trail routing where Valhalla finds no line or mostly road, loop ideas | route points |
| [Overpass](https://overpass-api.de) | water, huts, places to sleep, food, toilets (only if ticked, or when you ask for nights) | simplified route line. If it is busy, the map tiles around the route are read from OpenFreeMap instead |
| [Open-Meteo](https://open-meteo.com) | weather (when *Details* is open) | start, stops, highest point, finish and places about an hour apart, to about 100 m |
| [Photon](https://photon.komoot.io) | place search, while you type | search text, and the middle of the map to about 10 km |
| [Nominatim](https://nominatim.org) | streets and addresses, when you press Enter | the same |
| OpenTopoMap, OpenFreeMap | map images | area being viewed |
| [Waymarked Trails](https://hiking.waymarkedtrails.org) | marked trails | area being viewed, and where you tap with *Marked trail* |
| [IGN / SCNE](https://www.ign.es) | Spanish topographic map, aerial photo and LiDAR relief (when chosen) | area being viewed |
| [geoEuskadi](https://www.geo.euskadi.eus) | Basque map and aerial photo (when chosen) | area being viewed |
| Mapzen terrain tiles on AWS | hillshading, contours, steepness, straight-line elevation | area being viewed |

These are free, shared services with no uptime guarantee, suitable for personal use.

## Change the code

[CODE.md](CODE.md) is a guide to the code: how to find what you see on the screen, where to change what, and recipes for common changes. There is no build step: change a file and reload the page.

`js/` does the work, `js/ui/` is what you see, `index.html` has the page and `css/style.css` its looks. MapLibre GL JS 6.23.1 is bundled in `vendor/`. Run the tests with `tests/run.sh`, or open <http://localhost:8080/tests/> with the server running.
