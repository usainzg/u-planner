# Guide to the code

For finding your way and changing things yourself. The app is plain HTML, CSS and JavaScript: there is no build step and nothing to install. Change a file, reload the page, and you see the result.

- [Make your first change](#make-your-first-change)
- [Find the code for something you see](#find-the-code-for-something-you-see)
- [I want to change…](#i-want-to-change)
- [What happens after a tap](#what-happens-after-a-tap)
- [All the files](#all-the-files)
- [Recipes](#recipes)
- [Good to know](#good-to-know)
- [When something breaks](#when-something-breaks)

## Make your first change

1. Start the app on your computer, in the project folder:

   ```bash
   python3 -m http.server 8080 --bind 127.0.0.1
   ```

2. Open <http://localhost:8080>.
3. Open `js/map.js` and change the colour of the route, near the top: `const ROUTE = '#c2006b'`.
4. Reload the page and draw a route. It has the new colour.
5. Run the tests. They take a few seconds and need Google Chrome:

   ```bash
   tests/run.sh
   ```

6. To undo what you did to that file: `git restore js/map.js`.

**Publishing.** The live site is whatever is on the `main` branch, so nothing you try on your computer is public until it gets there. The safe way is a branch and a pull request:

```bash
git switch -c my-change
git commit -am "What I changed"
git push -u origin my-change
```

GitHub then runs the tests on it. Merging the pull request publishes it a minute or two later. Browsers that have opened the site before show *A new version is ready* on their next visit.

## Find the code for something you see

**By its words.** Search the project for the text on the screen. In VS Code that is `Ctrl+Shift+F`; in a terminal:

```bash
git grep -n "Suggest a loop"
```

Text that never changes is in `index.html`. Text that depends on the route is in `js/ui/`. If you find nothing, search for a shorter part: *Longest stretch without drinking water: 5.2 km* is put together from pieces, so look for `Longest stretch`.

**By its id.** Right-click the thing in the browser and choose *Inspect*. Nearly everything has an id, such as `id="loop-go"`. Search for that id to find all three places that matter:

```bash
git grep -n "loop-go"
```

- `index.html` has where it is and what it says
- `js/ui/…` has what it does, as `click('loop-go', …)` or `$('loop-go').addEventListener(…)`
- `css/style.css` has how it looks, as `#loop-go`, if it looks different from its neighbours

**By its name in the app.** Files in `js/ui/` are named after what they show: the forecast is `weather-view.js`, the list of stops is `stops-view.js`.

**By function.** To see where a function is made and who uses it, search for its name, or `Ctrl+click` it in VS Code.

## I want to change…

| What | Where |
|---|---|
| Any fixed text, button or field | `index.html` |
| Colours, sizes, spacing | `css/style.css`. The main colours are the first lines |
| What a new visitor starts with: pace, place on the map, base map | `prefs` in `js/ui/shared.js` |
| Colour of the route, the held route and variants | `ROUTE`, `HELD`, `VARIANT` in `js/map.js` |
| Base maps | `BASES` in `js/map.js`, see [Add a base map](#add-a-base-map) |
| Look of the Outdoor map: forests, paths, contours, icons | `js/outdoor.js` |
| Look of the Organic style | `js/organic.js` |
| Contour lines | `js/contours.js` |
| Colours and steps of the profile (gradient, surface, difficulty) | `js/colours.js` |
| How the profile is drawn | `js/profile.js` |
| The profile image | `js/poster.js` |
| The image of the race plan | `js/card.js` |
| Time estimates | `personalTime` in `js/geo.js` for the running and hiking models, `tire` for getting slower |
| How climb is counted | `climb` in `js/geo.js` |
| When you are late, how that carries over to the rest | `versusPlan` in `js/stages.js` |
| How far off the route is too far (50 m) | `strayLimit` in `js/stray.js` |
| Kinds of stop where you can fill up | `REFILL` in `js/stages.js` |
| What counts as a climb (50 m, 3%) | `climbs` in `js/geo.js` |
| Which trails the router prefers | `js/valhalla.js` for the fast router, `js/router.js` for when BRouter is asked too |
| Kinds of places near the route, and how near (300 m) | `KINDS` and `RADIUS` in `js/places.js` |
| Kinds of stops | `STOP_TYPES` in `js/gpx.js`. They are names that Suunto watches know |
| Weather warnings, such as gusts of 60 km/h | `hazards` in `js/weather.js` |
| The weather tables | `js/ui/weather-view.js` |
| What the GPX file holds | `js/gpx.js` |
| Turn names on the watch | `TURNS` in `js/turns.js` |
| Steepness colours | `SLOPES` in `js/slope.js` |
| Which places search shows first | `js/search.js` |
| Where nights are suggested | `chooseNights` in `js/days.js` |
| How recordings are lined up | `js/match.js` |
| Keyboard shortcuts | the `keydown` part of `js/ui/tools-view.js` |

## What happens after a tap

Say you tap the map to add a point.

1. `js/map.js` notices the tap and calls `on.add`. What that does is set in `js/ui/screen.js`: it depends on the chosen tool, and here it calls `planner.add`.
2. `js/planner.js` holds the route. It keeps the old version for *Undo*, stores the new point, and asks for the trail to it.
3. `js/router.js` finds the trail, with `js/valhalla.js`. This takes a moment, so the planner goes on without waiting.
4. Each time something changes, the planner sends a `change` event. `js/app.js` answers it with `render()`.
5. `render()` in `js/ui/render.js` works out the figures and then lets each part of the screen draw itself again.

So nothing on the screen is changed bit by bit. **Change the route or a setting, and everything is drawn again from it.** If you add something to the screen, draw it from `render()` and it will always be up to date.

There are two kinds of files:

- **`js/`** does the work: maths, files, services. Most of it knows nothing about the page, so it is easy to test.
- **`js/ui/`** is what you see and press. These files read from `js/` and fill in the page.

They often come in pairs: `js/weather.js` gets the forecast, and `js/ui/weather-view.js` shows it.

### The route

`planner.state` is the whole route:

```js
{
  id, name,
  points: [{ lng, lat, mode }],      // mode is 'route' (follows trails) or 'line' (straight)
  stops: [{ lng, lat, name, type, minutes, night, limit }],
  variants: [{ name, at, points, used, loose }],
  profile: 'trail',                  // the choice under "Route choice"
  maxSac: 3,                         // "Avoid trails harder than"
  target, limit,                     // target time and cut-off of the finish, in seconds, or null
}
```

A *leg* is the line from one point to the next. The trail found for it is kept apart from the points, in `planner.legs()`.

Never change `planner.state` yourself. Use the planner's functions (`add`, `move`, `remove`, `addStop`…), or `planner.commit({ … })` with the parts that are new. That is what makes *Undo* work.

`analysis`, in `js/ui/render.js`, is what is known about the route: distance, ascent, time, and `samples`, a list of places along the line with `d` (metres from the start), `ele` (elevation) and `time` (seconds from the start). It is `null` when there is no route.

## All the files

### The page

| File | What it is |
|---|---|
| `index.html` | everything on the page, with its fixed text |
| `css/style.css` | how it looks. The phone layout is at the end |
| `sw.js` | makes the app open without a connection, and holds the list of all its files |
| `manifest.webmanifest`, `icons/` | name and icon when installed on a phone |
| `vendor/` | MapLibre, the map library. Not ours, so leave it as it is |
| `tests/` | the tests |

### `js/ui/`: what you see

| File | What it shows |
|---|---|
| `js/app.js` | starts the app |
| `js/ui/shared.js` | settings, and small helpers: `$`, `toast`, `popup` |
| `js/ui/screen.js` | makes the three big parts: `planner`, `map` and `profile` |
| `js/ui/render.js` | brings everything up to date after a change |
| `js/ui/measure.js` | figures for a line, with your pace |
| `js/ui/tools-view.js` | tools below the map, undo, shortcuts |
| `js/ui/search-view.js` | the search box |
| `js/ui/section-view.js` | *Edit section* |
| `js/ui/stretch-view.js` | *Select section*: figures of a part of the profile |
| `js/ui/trails-view.js` | *Marked trail* |
| `js/ui/position-view.js` | how far you are, what is left, and whether you are on plan |
| `js/ui/tabs-view.js` | the four tabs, and hiding the profile |
| `js/ui/settings-view.js` | *Plan*: activity, pace, route choice, map |
| `js/ui/loops-view.js` | *Plan*: Suggest a loop |
| `js/ui/outing-view.js` | in the same box: keeping the screen on, and the warning when you leave the route |
| `js/ui/places-view.js` | *Plan*: Near the route, and all pins on the map |
| `js/ui/timing-view.js` | *Details*: start, finish, daylight. Also when you set off |
| `js/ui/stages-view.js` | *Details*: Race plan |
| `js/ui/days-view.js` | *Details*: several days |
| `js/ui/compare-view.js` | *Details*: Compare |
| `js/ui/variants-view.js` | *Details*: variants and escape routes |
| `js/ui/weather-view.js` | *Details*: Weather |
| `js/ui/stops-view.js` | the box to name a stop, and *Details*: Stops |
| `js/ui/breakdown-view.js` | *Details*: climbs, surface, difficulty, kilometres |
| `js/ui/saved-view.js` | *Saved*: routes and backup |
| `js/ui/offline-view.js` | *Saved*: offline maps |
| `js/ui/recordings-view.js` | *Recorded* |
| `js/ui/files-view.js` | Export GPX, Import GPX, Profile image |
| `js/ui/drop-view.js` | files dropped on the page |
| `js/ui/share-view.js` | Share link: the window, and opening a link |

### `js/`: what does the work

| File | What it does |
|---|---|
| **The route** | |
| `js/planner.js` | the route being edited, with undo |
| `js/geo.js` | the maths: distance, climb, time, splits, sunrise |
| `js/variants.js` | where variants meet the route |
| `js/days.js` | splits a route into days |
| `js/stages.js` | target time, the stages between stops, what to carry, and how an outing goes against the plan |
| `js/turns.js` | turns at junctions |
| `js/format.js` | numbers as text: `km`, `metres`, `duration` |
| **Services on the internet** | |
| `js/router.js` | finds a trail between two points, and decides who to ask |
| `js/valhalla.js` | the fast router |
| `js/elevation.js` | elevation |
| `js/places.js` | water, huts and food |
| `js/tile-places.js` | the same from the map itself, when the places service is busy |
| `js/trails.js` | marked trails |
| `js/search.js` | place search |
| `js/weather.js` | the forecast |
| **Drawing** | |
| `js/map.js` | the map, its layers, and dragging points |
| `js/outdoor.js`, `js/organic.js` | the two maps drawn here |
| `js/contours.js`, `js/contour-worker.js` | contour lines |
| `js/slope.js` | steep slopes |
| `js/colours.js` | gradient, surface and difficulty colours |
| `js/profile.js` | the profile below the map |
| `js/chart.js` | the charts under *Recorded* |
| `js/poster.js` | the profile image |
| `js/card.js` | the race plan as an image |
| **Files and storage** | |
| `js/store.js` | saved routes and recordings, in the browser |
| `js/stray.js` | noticing that you left the route, and which way it is |
| `js/backup.js` | the backup file |
| `js/offline.js` | saved maps |
| `js/gpx.js` | writes and reads GPX |
| `js/share.js` | the route inside a link |
| `js/qr.js` | draws a QR code |
| `js/recording.js` | reads activities from a watch: FIT, GPX, TCX |
| `js/match.js` | lines up recordings of the same route |
| `js/pace.js` | your own pace from recordings |

## Recipes

### Change what a new visitor starts with

In `js/ui/shared.js`, change `prefs`. Paces are in seconds per km, so 6:30 is 390.

You will not see the change in your own browser, because it remembers your settings. Try it in a private window.

### Add a kind of place

Say you want car parks near the route.

1. In `js/places.js`, add a line to `KINDS`. The filter is written as in [Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API/Overpass_QL):

   ```js
   parking: { label: 'Car parks', filters: ['["amenity"="parking"]'] },
   ```

2. Further down in that file, where `const kind =` is worked out, add `: type === 'parking' ? 'parking'` before the last line. `type` is the OpenStreetMap name.
3. In `js/ui/places-view.js`, add a drawing to `ICONS`, on a grid of 16 by 16. In `PLACE_TYPES` you can say what kind of stop it becomes.
4. In `css/style.css`, give the pin a colour, next to `.pin.food`.

The box to tick appears by itself.

### Add a base map

1. In `js/map.js`, add it to `BASES`. For a map made of images, copy one that is there:

   ```js
   mymap: { style: raster(['https://example.org/{z}/{x}/{y}.png'], '© Who made it', 18) },
   ```

   The last number is the closest zoom it has. Add `area` and `bounds` if it only covers a region.
2. In `index.html`, add it to the list in `<select id="base">`: `<option value="mymap">My map</option>`.

Check that the terms of the map allow using it, and show who made it.

### Add a button

1. In `index.html`, put it where you want it: `<button id="hello">Say hello</button>`.
2. In the file of `js/ui/` it belongs to, say what it does:

   ```js
   click('hello', () => toast('Hello!'));
   ```

   `click` and `toast` come from `shared.js`. Check that they are in the `import` at the top.

### Add a setting

1. Give it a value in `prefs`, in `js/ui/shared.js`.
2. Add the field to `index.html`.
3. In `js/ui/settings-view.js`, show it in `showPrefs()`, and listen for changes like its neighbours do: set `prefs.…`, then `keep()` to store it, and `render()` if it changes the figures.

### Add a file

1. Start it with a line that says what it is for.
2. Import it from the file that uses it. If nobody does, because it only listens to its own buttons, add it to `js/app.js`.
3. Add its name to `LOGIC` or `SCREEN` in `sw.js`, or the app will not open without a connection.
4. Add a line for it at the top of `index.html`, with the other `modulepreload` lines.
5. Add it to this guide.

The tests tell you if you forget step 3, 4 or 5.

### Add a test

Tests are in `tests/tests.js`. Each has a name and compares what you get with what you expect:

```js
test('distance is shown in kilometres', () => {
  eq(km(12345), '12.3');
});
```

You can also open <http://localhost:8080/tests/> to run them in your browser.

## Good to know

- **Positions are `[lng, lat]`**, longitude first, as the map wants them. Most other apps and websites say latitude first.
- **Inside the code, distances are metres and times are seconds.** They become text only at the end, with `km()`, `metres()` and `duration()`.
- **`$('name')`** is the element with `id="name"`.
- **`esc(…)`** goes around any name before it is put into HTML. Names come from people, files and services, and could hold code.
- **A value belongs to one file.** `export let days` in `render.js` can be read anywhere, but only `render.js` can change it. The browser stops you if you try from another file. That way you always know where to look.
- **Several answers can be on their way at once.** You will see `const run = ++placesRun` and later `if (run !== placesRun) return`. It means: if something newer was asked meanwhile, forget this answer.
- **The services are free and shared.** The app asks for as little as it can, at most one route per second for example. Please keep those limits.
- **Everything in this repository is public.** Never put a password, a key, an email address or your own recordings in it.

## When something breaks

- **The page is empty or a button does nothing.** Press `F12` and open *Console*. A red line names the file and the line with the mistake.
- **You do not see your change.** Reload with `Ctrl+Shift+R`. On the live site, wait for *A new version is ready*, or reload twice.
- **You are lost.** `git status` lists the files you changed and `git diff` shows how. `git restore <file>` brings back the last version you committed. What you had changed in that file is gone then.
- **Routes, search or weather do not work, but nothing changed.** One of the free services may be down. In `F12`, *Network* shows which one fails.
