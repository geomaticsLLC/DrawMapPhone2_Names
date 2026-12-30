# DrawMapPhone_Names

## Web addresses

| App | Address | Code |
|---|---|---|
| **DrawMapWeb**: Maine map, for a computer | https://geomaticsllc.github.io/DrawMapWeb/?data=maine | https://github.com/geomaticsLLC/DrawMapWeb |
| **DrawMapPhone**: Maine map, for a phone or tablet | https://geomaticsllc.github.io/DrawMapPhone/?data=maine | https://github.com/geomaticsLLC/DrawMapPhone |
| **DrawMapWeb_Names**: US first names, for a computer | https://geomaticsllc.github.io/DrawMapWeb_Names/?data=us | https://github.com/geomaticsLLC/DrawMapWeb_Names |
| **DrawMapPhone_Names** (this one): US first names, for a phone or tablet | https://geomaticsllc.github.io/DrawMapPhone_Names/?data=us | https://github.com/geomaticsLLC/DrawMapPhone_Names |

Keep the `?data=` part: it chooses the map. DrawMapPC and DrawMapPC_Names are Windows programs and have no web address.

## About DrawMapPhone_Names

DrawMapWeb_Names for phones and tablets: how popular a first name is, state by state, on a map of the US.
It has the same tools, laid out for fingers and a small screen.

- One row of buttons: **Names ▾**, **Full**, **+**, **−**, **◀ Prev**, **Next ▶** and **Tools ▾** (on narrow phones Prev and Next show only their arrows). **Names** is blue while one of its tools is on, and **Tools** while ID is on.
- **Names ▾** shows a list of check boxes, one tool to a line, over the upper left corner of the map; a tool's window opens below it (beside it when the phone is sideways). It stays until **Names** is tapped again. Only one box can be checked:
  checking another unchecks the one before and ends it. A tap on the checked one goes back to its window, or ends it when that is on the screen. **Name** then clears the name from the map, with its figures and chart, ready for another one.
- The list has **Name**, **Least popular**, **Most popular** and **Compare names**. After **Show**, or a tap on a
  name in a list, the map comes back with the name's figures and shades under it, then the trend chart.
  **◀ List** goes back to the list, and unchecking the tool in the Names list takes the name off the map.
- It also has **Rising / Falling**, the names that gained or lost the most between the two years, and **Top name by
  state**, each state colored by its first name. Its **Year** list, its slider for the year and its color key are under the map; tap a state
  for its first five names, and zoom in to see more of the names. Then come **Birth year**, when the people with a name
  were born and about how old they are, and **Starts / Ends with**, the names that start or end with the letters you type.
  Its **Show** puts all of them on the map, added together; `Mar*` or `*lyn` can be typed in Name, Compare names and Birth year too.
  **New / Vanished** lists the names that are in the file for the first, or the last, time in the years chosen.
- **Boys & Girls** is for a name given to both, such as Riley. Each state is colored by the girls' part of the babies with
  the name in the years chosen, in five steps from *90% or more girls* (orange) to *90% or more boys* (blue). Under the map are the
  figures for all the states, the key, and a chart of the girls and the boys of each year; tap a state for its own figures and chart, and
  tap it again for all the states. Fewer than 5 girls, or boys, in a state and year are not in the names file and count as none.
- The trend chart is kept low so the map stays large: its hint and **Clear**, **Save CSV…** and **Cancel** are on one
  line under it. The hint **Gap: under 5** means a year with fewer than 5 babies, which is not in the names file.
- The buttons are 32 pixels high, the rows of the Names list 24, and those of the Tools menu 38; the rows of the name lists are higher (40), for a finger.
- Drag with one finger to move the map; spread or pinch two fingers, or double-tap, to zoom.
- A tap on a state shows its MapTip and, when a name is on the map, puts the state in the chart or takes it off. Another name starts the chart anew, and a name that is not in the file clears the map.
- **Origin**, beside the name under the map, tells where the name comes from and its history: the start of Wikipedia's article about the
  name and its sections on origin and use, or the name's entry in Wiktionary. Only the name is sent there, and only when **Origin** is
  tapped. Rare names are often in neither.
- **Tools ▾** has **ID**, **Favorites**, **Save screen as PDF** and the help.
- **ID** shows the record of the state you tap; it stays on, with a check mark in the list, until you choose **ID** again.
- **Favorites** keeps the names you like, for girls and for boys. Tap the star ☆ beside a name in a list, or beside the name under the
  map, or type a name in the Favorites window and tap **Add**. There, a tap on a name shows it on the map, **✕** takes it out, and two
  checked names of the same sex go to **Compare**. They are kept in this browser (`localStorage`), where DrawMapWeb_Names has the same list, and sent nowhere; clearing the
  browser's data for the site removes them.
- **Save screen as PDF** saves the whole screen as it is, the map with the boxes open on it, as a one-page PDF file
  (`DrawMap_Names_` with the date and time) in the browser's downloads. It is made on the phone; nothing is sent.
- The map shows only the states: no roads, counties or legend. The key of a name's shades is under the map.
- The scale box shows feet to one inch of screen, or miles above 5,280 ft, for example `1" = 2.5 mi`.
- **Go to** in a list finds the first name that starts with the letters typed.

The settings and how the names are counted are described in the README of DrawMapWeb_Names.

## What differs from the web version

- No mouse: figures show after a tap, not when resting on a state. A MapTip and the chart use the same tap.
- No keyboard shortcuts and no pan buttons; the windows cannot be moved or resized.
- On a phone the lists, Compare, Birth year and Favorites cover the map. On a tablet the list is beside the map.
- **Open Folder…** needs a computer: phones cannot open folders.
- iPhone and iPad need iOS 16.4 or later.

## Data

This site has no map data of its own. `data/us/files.json` lists the files of DrawMapWeb_Names
(`/DrawMapWeb_Names/data/us/`), so both sites must be on the same address, and DrawMapWeb_Names must stay
published. After its data changes, run `tools/make-manifest.ps1` here and publish. The settings file is this site's
own, `data/us/DrawMap_Names.txt`: it has one layer, the states. `make-manifest.ps1` leaves the files
of the roads and counties, and of the lakes, rivers and small streams, out of the list.
After a new names file, first run `tools/make-names-packed.ps1` in DrawMapWeb_Names: it writes the compact copy
(`COMBINED-Sorted.txt.gz.namesz`, 9 MB) that this app reads instead of the 28 MB file. It holds the same figures. If it
is missing, or was made from another names file, the app reads the names file itself.

What is downloaded, in this order:

| What | Size | When |
|---|---|---|
| States | 1 MB | First. The map is then on the screen and every button works. |
| Names | 9 MB | The first time a names button is used. |

The files are kept in the browser (`js/keep.js`), so a later visit reads them from the phone. `data/us/files.json`, which
is always asked for again, has a hash of each file; a file whose hash has changed is downloaded again. The browser may
remove the kept files when the phone is short of room, and an iPhone's Safari removes them after about a week without a
visit; they are then downloaded again. Clearing the browser's data for the site removes them too.

## Publishing a new version

Run `tools/set-version.ps1` with the next number, then commit and push. `tools/devserver.ps1` serves the
page on this computer, with the data of the DrawMapWeb_Names folder beside this one.
